/**
 * Adaptive Performance Engine. Degrades in the order mandated by the spec:
 *   particles → shadow quality → reflections → render resolution → (post FX n/a) → tracking rate
 * Geometric correctness of the projection is never touched: only content/quality knobs change.
 */
export interface QualitySettings {
  level: number; // 0 (lowest) … 4 (highest)
  particles: number;
  shadows: 'map' | 'blob';
  reflection: boolean;
  pixelRatioCap: number;
  trackingHz: number;
}

export const QUALITY_LADDER: QualitySettings[] = [
  { level: 0, particles: 0, shadows: 'blob', reflection: false, pixelRatioCap: 1.0, trackingHz: 20 }, // 6. tracking rate
  { level: 1, particles: 0, shadows: 'blob', reflection: false, pixelRatioCap: 1.0, trackingHz: 30 }, // 4b. resolution
  { level: 2, particles: 0, shadows: 'blob', reflection: false, pixelRatioCap: 1.5, trackingHz: 30 }, // 4a. resolution
  { level: 3, particles: 0, shadows: 'blob', reflection: false, pixelRatioCap: 2.0, trackingHz: 30 }, // 3. reflections
  { level: 4, particles: 0, shadows: 'blob', reflection: true, pixelRatioCap: 2.0, trackingHz: 30 }, // 2. shadow quality
  { level: 5, particles: 0, shadows: 'map', reflection: true, pixelRatioCap: 2.0, trackingHz: 30 }, // 1b. particles off
  { level: 6, particles: 160, shadows: 'map', reflection: true, pixelRatioCap: 2.0, trackingHz: 30 }, // 1a. particles reduced
  { level: 7, particles: 600, shadows: 'map', reflection: true, pixelRatioCap: 2.0, trackingHz: 30 }, // full
];
// Degradation walks DOWN one level at a time; each step changes exactly ONE knob, in the
// mandated order: particles → shadow quality → reflections → render resolution → tracking rate.
// (No post-processing pass exists, so "non-essential post FX" is an empty step.)

export type QualityPreference = 'auto' | 'high' | 'medium' | 'low';

/**
 * T1-1b: quality is judged against the TARGET frame budget, from intervals between two WANTED renders only.
 * A frame skipped on purpose (frame cap, paused-and-still idle, hidden page) is not load: the app passes
 * `counted = false` for the first render after any such gap, so waiting never looks like a slow GPU.
 */
export class AdaptivePerformance {
  preference: QualityPreference = 'auto';
  current: QualitySettings = QUALITY_LADDER[6];
  /** rendered frames in the last second (actual render FPS) */
  fps = 0;
  /** smoothed interval between counted renders (ms) */
  frameMs = 0;
  /** frame budget of the target FPS (ms), set by the app's frame cap */
  budgetMs = 1000 / 60;
  /** shortest display period seen recently (ms): a platform that only delivers 30 Hz is a cap, not overload */
  displayMs = 1000 / 60;
  private emaMs = 1000 / 60;
  private slowFor = 0;
  private fastFor = 0;
  private frames: number[] = [];
  private intervals: number[] = [];
  private lastChangeAt = -Infinity;
  /** level → time it was LEFT because it was too slow: not retried for RETRY_MS (no oscillation) */
  private failedAt = new Map<number, number>();
  /** every automatic / manual level change, newest last (diagnostics) */
  readonly history: { t: number; level: number; why: string }[] = [];
  /** kept for compatibility: the next tick is not a perf signal */
  skipNext = false;
  private listeners = new Set<(q: QualitySettings) => void>();
  static readonly SLOW_FACTOR = 1.25;
  static readonly FAST_FACTOR = 1.05;
  /** upgrade only with spare frame time: the frame's own work below 60 % of the budget */
  static readonly SPARE_FACTOR = 0.6;
  /** smoothed CPU work per rendered frame (ms) */
  workEma = 0;
  static readonly RETRY_MS = 60_000;
  /** an UPGRADE waits ≥ 3 s after any change (anti-oscillation); downgrades are paced by 2 s of overload */
  static readonly MIN_GAP_MS = 3000;

  onChange(cb: (q: QualitySettings) => void): void {
    this.listeners.add(cb);
  }

  setPreference(p: QualityPreference): void {
    this.preference = p;
    const fixed = { high: 7, medium: 4, low: 1 } as const;
    if (p !== 'auto') this.setLevel(fixed[p], performance.now(), `manual ${p}`);
  }

  private setLevel(l: number, now: number, why: string): void {
    const q = QUALITY_LADDER[Math.max(0, Math.min(QUALITY_LADDER.length - 1, l))];
    if (q === this.current) return;
    this.current = q;
    this.slowFor = 0;
    this.fastFor = 0;
    this.lastChangeAt = now;
    this.history.push({ t: Math.round(now), level: q.level, why });
    if (this.history.length > 40) this.history.shift();
    this.listeners.forEach((cb) => cb(q));
  }

  /** the budget a render must meet: the target's, or the display's when the platform delivers fewer frames */
  get effectiveBudgetMs(): number {
    return Math.max(this.budgetMs, this.displayMs);
  }

  /** T1-A-R04: re-evaluate the 1 s render window at query time (no new render → falls to 0) */
  refresh(nowMs: number): void {
    while (this.frames.length && nowMs - this.frames[0] > 1000) this.frames.shift();
    this.fps = this.frames.length;
  }

  /** median / p95 of the recent counted render intervals (ms) */
  frameStats(): { median: number; p95: number; n: number } {
    const v = [...this.intervals].sort((x, y) => x - y);
    if (!v.length) return { median: 0, p95: 0, n: 0 };
    return { median: +v[Math.floor(v.length / 2)].toFixed(1), p95: +v[Math.min(v.length - 1, Math.floor(v.length * 0.95))].toFixed(1), n: v.length };
  }

  /**
   * feed one RENDERED frame. dtMs = time since the previous render; counted = false when anything other than
   * rendering (cap wait beyond one budget, idle, hidden, resume) separates the two renders.
   */
  tick(nowMs: number, dtMs: number, counted = true, workMs?: number): void {
    this.frames.push(nowMs);
    while (this.frames.length && nowMs - this.frames[0] > 1000) this.frames.shift();
    this.fps = this.frames.length;
    if (this.skipNext) {
      this.skipNext = false;
      return;
    }
    if (!counted || !(dtMs > 0) || dtMs >= 1000 * 5) return;
    this.intervals.push(dtMs);
    if (this.intervals.length > 240) this.intervals.shift();
    if (dtMs < 1000) this.emaMs = this.emaMs * 0.9 + dtMs * 0.1;
    if (workMs !== undefined) this.workEma = this.workEma * 0.9 + workMs * 0.1;
    this.frameMs = this.emaMs;
    if (this.preference !== 'auto') return;
    const budget = this.effectiveBudgetMs;
    const lvl = this.current.level;
    if (this.emaMs > budget * AdaptivePerformance.SLOW_FACTOR || dtMs > 250) {
      this.slowFor += Math.min(dtMs, 1000);
      this.fastFor = 0;
      // overload: step down every 2 s of sustained overload (a slow device must shed load fast — heat)
      if (this.slowFor > 2000 && lvl > 0) {
        this.failedAt.set(lvl, nowMs);
        this.setLevel(lvl - 1, nowMs, `slow: ${this.emaMs.toFixed(1)} ms > ${(budget * AdaptivePerformance.SLOW_FACTOR).toFixed(1)} ms budget`);
      }
    } else if (this.emaMs < budget * AdaptivePerformance.FAST_FACTOR && this.workEma < budget * AdaptivePerformance.SPARE_FACTOR) {
      this.fastFor += dtMs;
      this.slowFor = 0;
      const failed = this.failedAt.get(lvl + 1);
      const mayRetry = failed === undefined || nowMs - failed >= AdaptivePerformance.RETRY_MS;
      if (this.fastFor > 8000 && mayRetry && nowMs - this.lastChangeAt >= AdaptivePerformance.MIN_GAP_MS && lvl < QUALITY_LADDER.length - 1) {
        this.setLevel(lvl + 1, nowMs, `within budget ${this.emaMs.toFixed(1)} ms ≤ ${budget.toFixed(1)} ms for 8 s`);
      }
    } else {
      this.slowFor = 0;
      this.fastFor = 0;
    }
  }
}
