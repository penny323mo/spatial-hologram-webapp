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

export class AdaptivePerformance {
  preference: QualityPreference = 'auto';
  current: QualitySettings = QUALITY_LADDER[6];
  fps = 0;
  frameMs = 0;
  private emaMs = 16.7;
  private slowFor = 0;
  private fastFor = 0;
  private frames: number[] = [];
  /** set when the page returns from the background: the next frame's dt is not a perf signal */
  skipNext = false;
  private listeners = new Set<(q: QualitySettings) => void>();

  onChange(cb: (q: QualitySettings) => void): void {
    this.listeners.add(cb);
  }

  setPreference(p: QualityPreference): void {
    this.preference = p;
    const fixed = { high: 7, medium: 4, low: 1 } as const;
    if (p !== 'auto') this.setLevel(fixed[p]);
  }

  private setLevel(l: number): void {
    const q = QUALITY_LADDER[Math.max(0, Math.min(QUALITY_LADDER.length - 1, l))];
    if (q === this.current) return;
    this.current = q;
    this.slowFor = 0;
    this.fastFor = 0;
    this.listeners.forEach((cb) => cb(q));
  }

  /** feed one frame; dtMs = time since previous frame */
  tick(nowMs: number, dtMs: number): void {
    this.frames.push(nowMs);
    while (this.frames.length && nowMs - this.frames[0] > 1000) this.frames.shift();
    this.fps = this.frames.length;
    if (dtMs > 0 && dtMs < 1000) this.emaMs = this.emaMs * 0.9 + dtMs * 0.1;
    this.frameMs = this.emaMs;
    // Only the first frame after a real visibility resume is ignored. Long frames are NOT ignored:
    // on a very slow device every frame is long, and that is exactly when we must degrade.
    if (this.skipNext) {
      this.skipNext = false;
      return;
    }
    if (this.preference !== 'auto') return;
    if (this.emaMs > 1000 / 45 || dtMs > 250) {
      this.slowFor += Math.min(dtMs, 1000);
      this.fastFor = 0;
      if (this.slowFor > 2000) this.setLevel(this.current.level - 1);
    } else if (this.emaMs < 1000 / 58) {
      this.fastFor += dtMs;
      this.slowFor = 0;
      if (this.fastFor > 8000) this.setLevel(this.current.level + 1);
    } else {
      this.slowFor = 0;
      this.fastFor = 0;
    }
  }
}
