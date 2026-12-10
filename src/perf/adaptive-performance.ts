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
  { level: 1, particles: 0, shadows: 'blob', reflection: false, pixelRatioCap: 1.25, trackingHz: 30 }, // 4. resolution
  { level: 2, particles: 0, shadows: 'blob', reflection: false, pixelRatioCap: 2.0, trackingHz: 30 }, // 3. reflections
  { level: 3, particles: 0, shadows: 'blob', reflection: true, pixelRatioCap: 2.0, trackingHz: 30 }, // 2. shadow quality
  { level: 4, particles: 160, shadows: 'map', reflection: true, pixelRatioCap: 2.0, trackingHz: 30 }, // 1. particles (reduced)
  { level: 5, particles: 600, shadows: 'map', reflection: true, pixelRatioCap: 2.0, trackingHz: 30 }, // full
];
// Degradation walks DOWN the ladder; each step removes exactly the next item in the
// mandated order: particles → shadow quality → reflections → render resolution → tracking rate.
// (No post-processing pass exists, so step 5 is a no-op.)

export type QualityPreference = 'auto' | 'high' | 'medium' | 'low';

export class AdaptivePerformance {
  preference: QualityPreference = 'auto';
  current: QualitySettings = QUALITY_LADDER[4];
  fps = 0;
  frameMs = 0;
  private emaMs = 16.7;
  private slowFor = 0;
  private fastFor = 0;
  private frames: number[] = [];
  private listeners = new Set<(q: QualitySettings) => void>();

  onChange(cb: (q: QualitySettings) => void): void {
    this.listeners.add(cb);
  }

  setPreference(p: QualityPreference): void {
    this.preference = p;
    const fixed = { high: 5, medium: 3, low: 1 } as const;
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
    if (this.preference !== 'auto' || dtMs > 250) return; // ignore background resumes
    if (this.emaMs > 1000 / 45) {
      this.slowFor += dtMs;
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
