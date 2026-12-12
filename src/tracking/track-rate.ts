import type { Vec3 } from '../core/math/vec3';

export type RateState = 'moving' | 'suspect' | 'still' | 'lost' | 'searching';

/**
 * T1 Phase C — motion-aware tracking rate (DIRECTIVE_05_SPEC § T1 Phase C). Used on the show stage with a live
 * camera only (setup / calibration always run at 30 Hz).
 *  - moving → 30 Hz (the camera may deliver fewer);
 *  - still: the raw eye stays inside a noise-aware radius around the mean of the still samples — max(3 mm,
 *    2.5 σ) laterally (σ = x / y noise combined), 3 × that in depth — for more than 2 s → `stillHz`.
 *    stillHz = 30 (no reduction). 15 Hz is DISABLED / ACCEPTANCE_FAILED / DEFERRED (Owner, 2026-12-12): restart
 *    tilt 10 / 15 over the limit (max 1.938 ×), still jitter 1.31 × — no further tuning before Phase D data;
 *  - ONE sample outside the radius → 30 Hz at once ('suspect'); a SECOND consecutive one confirms the move
 *    (the still timer restarts); a sample back inside → the still state continues (a noise spike costs one or
 *    two 30 Hz frames, not 2 s);
 *  - no face → 30 Hz for 1 s (blink, brief occlusion), then 5 Hz;
 *  - motion or a face found → 30 Hz on the same update (TrackGate R14 then processes the next camera frame).
 */
export class TrackRatePolicy {
  static readonly MOVING_HZ = 30;
  static readonly SEARCH_HZ = 5;
  static readonly STILL_AFTER_MS = 2000;
  static readonly LOST_GRACE_MS = 1000;
  static readonly MIN_RADIUS_MM = 3;
  static readonly NOISE_K = 2.5;
  static readonly DEPTH_FACTOR = 3;
  state: RateState = 'moving';
  /** rate while still (Hz): 30 = no reduction (default, see above); 15 = the measured Phase C option */
  constructor(readonly stillHz = TrackRatePolicy.MOVING_HZ) {}
  hz = TrackRatePolicy.MOVING_HZ;
  private sum: Vec3 = [0, 0, 0];
  private n = 0;
  private stillSince = 0;
  private lostSince: number | null = null;
  private suspect = false;

  reset(): void {
    this.state = 'moving';
    this.hz = TrackRatePolicy.MOVING_HZ;
    this.n = 0;
    this.lostSince = null;
    this.suspect = false;
  }

  /** one processed camera frame: raw world eye (m) or null when no face; noise σ (mm) from the eye filter */
  update(nowMs: number, eye: Vec3 | null, noise: { xy: number; z: number } | null): number {
    if (!eye) {
      this.n = 0;
      this.suspect = false;
      this.lostSince ??= nowMs;
      const searching = nowMs - this.lostSince >= TrackRatePolicy.LOST_GRACE_MS;
      return this.set(searching ? 'searching' : 'lost', searching ? TrackRatePolicy.SEARCH_HZ : TrackRatePolicy.MOVING_HZ);
    }
    this.lostSince = null;
    const r = Math.max(TrackRatePolicy.MIN_RADIUS_MM, TrackRatePolicy.NOISE_K * (noise?.xy ?? 0));
    const rz = TrackRatePolicy.DEPTH_FACTOR * Math.max(r, TrackRatePolicy.NOISE_K * (noise?.z ?? 0));
    let outside = false;
    if (this.n > 0) {
      const m = this.sum.map((v) => v / this.n);
      outside = Math.hypot(eye[0] - m[0], eye[1] - m[1]) * 1000 > r || Math.abs(eye[2] - m[2]) * 1000 > rz;
    }
    if (outside && !this.suspect) {
      // first sample outside: back to 30 Hz now, decide on the next sample (not added to the still mean)
      this.suspect = true;
      return this.set('suspect', TrackRatePolicy.MOVING_HZ);
    }
    if (outside) this.n = 0; // second consecutive sample outside: a real move — a new still candidate starts
    this.suspect = false;
    if (this.n === 0) {
      this.sum = [0, 0, 0];
      this.stillSince = nowMs;
    }
    this.sum = [this.sum[0] + eye[0], this.sum[1] + eye[1], this.sum[2] + eye[2]];
    this.n++;
    const still = nowMs - this.stillSince > TrackRatePolicy.STILL_AFTER_MS;
    return this.set(still ? 'still' : 'moving', still ? this.stillHz : TrackRatePolicy.MOVING_HZ);
  }

  private set(s: RateState, hz: number): number {
    this.state = s;
    this.hz = hz;
    return hz;
  }
}
