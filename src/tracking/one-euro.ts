/**
 * One Euro Filter (Casiez, Roussel, Vogel — CHI 2012): adaptive low-pass that removes
 * jitter at low speed while keeping latency low during fast motion.
 */
const alpha = (cutoff: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private tPrev = 0;
  constructor(
    public minCutoff = 1.2,
    public beta = 0.03,
    public dCutoff = 1.0,
  ) {}

  reset(): void {
    this.x = null;
    this.dx = 0;
  }

  filter(value: number, tSec: number): number {
    if (this.x === null) {
      this.x = value;
      this.tPrev = tSec;
      return value;
    }
    const dt = Math.max(1e-3, tSec - this.tPrev);
    this.tPrev = tSec;
    const dxRaw = (value - this.x) / dt;
    this.dx = this.dx + alpha(this.dCutoff, dt) * (dxRaw - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x = this.x + alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }
}

/**
 * Eye-position filter (T1-R11, R13). Positions in METRES; the speed that opens the cutoff is in MM/S, so β is
 * "Hz per mm/s". (Before R11 the speed was in m/s: β = 0.04 added ≤ 0.01 Hz at any real head speed, the
 * filter was a fixed 1.2 Hz low-pass and lagged ≈ 25 mm behind a 200 mm/s move.)
 *  - x and y share one speed (the head's lateral / vertical motion); z (distance, the noisiest axis: it comes
 *    from the iris spacing) is never opened — it stays the minCutoff low-pass it effectively was before;
 *  - a speed below the deadband never opens the cutoff, so a still head stays smoothed at minCutoff exactly as
 *    before. The deadband follows the tracking noise: per axis, the MEDIAN |second difference| of the raw
 *    positions over the last 1.5 s (zero for any constant-speed move; a single outlier or a few identical
 *    frames cannot move a median; old noise is gone from the window within 0.75 s) → σ; deadband =
 *    NOISE_K × the speed noise this σ produces (never below `deadbandMmS`).
 */
export class OneEuro3 {
  minCutoff = 1.2;
  beta = 0.04;
  dCutoff = 1.0;
  /** mm/s — the smallest deadband (low-noise tracking) */
  deadbandMmS = 30;
  static readonly NOISE_K = 4;
  /** noise window (s) */
  static readonly NOISE_WINDOW_S = 1.5;
  /** physical noise floor (σ, m): the estimate never reads below it */
  static readonly NOISE_FLOOR_M = 0.00005;
  private x: [number, number, number] | null = null;
  private dx: [number, number, number] = [0, 0, 0];
  private tPrev = 0;
  private raw: [number, number, number][] = [];
  /** second differences (x, y, z) with their time, last NOISE_WINDOW_S */
  private d2: { t: number; a: [number, number, number] }[] = [];
  /** robust noise σ (m): x, y, z, and the x / y covariance (m²) */
  private sigma: [number, number, number] | null = null;
  private covXY = 0;
  private dead = 30;
  configure(minCutoff: number, beta: number): void {
    this.minCutoff = minCutoff;
    this.beta = beta;
  }
  /** R13: forget everything, including the noise estimate (a new viewer / camera / mapping) */
  reset(): void {
    this.x = null;
    this.dx = [0, 0, 0];
    this.raw = [];
    this.d2 = [];
    this.sigma = null;
    this.covXY = 0;
    this.dead = this.deadbandMmS;
  }
  /** current deadband (mm/s) — diagnostics / tests */
  get deadband(): number {
    return this.dead;
  }
  /** measured position noise σ (mm): x and y combined (√(σx² + σy²)) and z; null until measured */
  get noiseMm(): { xy: number; z: number } | null {
    const s = this.sigma;
    return s ? { xy: Math.hypot(s[0], s[1]) * 1000, z: s[2] * 1000 } : null;
  }
  filter(v: readonly [number, number, number], tSec: number): [number, number, number] {
    if (!this.x) {
      this.x = [v[0], v[1], v[2]];
      this.tPrev = tSec;
      this.raw = [[v[0], v[1], v[2]]];
      return [...this.x];
    }
    const dt = Math.max(1e-3, tSec - this.tPrev);
    this.tPrev = tSec;
    const ad = alpha(this.dCutoff, dt);
    this.raw.push([v[0], v[1], v[2]]);
    if (this.raw.length > 3) this.raw.shift();
    if (this.raw.length === 3) {
      const [p2, p1, p0] = this.raw;
      this.d2.push({ t: tSec, a: [0, 1, 2].map((k) => p0[k] - 2 * p1[k] + p2[k]) as [number, number, number] });
      while (this.d2.length > 3 && tSec - this.d2[0].t > OneEuro3.NOISE_WINDOW_S) this.d2.shift();
      // robust σ along a direction: Gaussian median |d2| = 0.6745 × √6 σ
      const rs = (f: (a: [number, number, number]) => number) => {
        const m = this.d2.map((e) => Math.abs(f(e.a))).sort((a, b) => a - b);
        const med = m.length % 2 ? m[(m.length - 1) / 2] : (m[m.length / 2 - 1] + m[m.length / 2]) / 2;
        return Math.max(OneEuro3.NOISE_FLOOR_M, med / (0.6745 * Math.sqrt(6)));
      };
      const sx = rs((a) => a[0]);
      const sy = rs((a) => a[1]);
      // x / y noise is correlated (both inherit the depth noise): covariance from the 45° direction
      const s45 = rs((a) => (a[0] + a[1]) / Math.SQRT2);
      const lim = 0.95 * sx * sy;
      this.covXY = Math.max(-lim, Math.min(lim, s45 * s45 - (sx * sx + sy * sy) / 2));
      this.sigma = [sx, sy, rs((a) => a[2])];
    }
    // speed noise of the smoothed speed per axis (mm/s): σ / dt through the dCutoff EMA
    const k = (1000 / dt) * Math.sqrt(ad / (2 - ad));
    const nx = (this.sigma?.[0] ?? 0) * k;
    const ny = (this.sigma?.[1] ?? 0) * k;
    // isotropic-equivalent deadband (diagnostics): NOISE_K × the per-axis speed noise
    this.dead = Math.max(this.deadbandMmS, OneEuro3.NOISE_K * Math.hypot(nx, ny) / Math.SQRT2);
    for (let i = 0; i < 3; i++) this.dx[i] += ad * (((v[i] - this.x[i]) * 1000) / dt - this.dx[i]);
    const minC = this.minCutoff;
    // Mahalanobis significance of the x / y speed against the full x / y noise covariance: anisotropic and
    // correlated noise (far off-axis the x noise is several × y, both inherit the depth noise) can neither hide
    // a move nor open the filter. The deadband in the direction of motion = the speed where it reaches NOISE_K.
    const speed = Math.hypot(this.dx[0], this.dx[1]);
    const a = nx * nx;
    const b = ny * ny;
    const c = this.covXY * k * k;
    const det = Math.max(a * b - c * c, 1e-12);
    const sig = Math.sqrt(Math.max(0, (b * this.dx[0] ** 2 - 2 * c * this.dx[0] * this.dx[1] + a * this.dx[1] ** 2) / det));
    const deadDir = Math.max(this.deadbandMmS, sig > 0 ? (speed * OneEuro3.NOISE_K) / sig : Infinity);
    const cXY = minC + this.beta * Math.max(0, speed - deadDir);
    for (let i = 0; i < 3; i++) this.x[i] += alpha(i === 2 ? minC : cXY, dt) * (v[i] - this.x[i]);
    return [...this.x];
  }
}
