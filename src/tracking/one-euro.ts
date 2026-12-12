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
 * Eye-position filter (T1-R11). Positions in METRES; the speed that opens the cutoff is in MM/S, so β is
 * "Hz per mm/s". (Before R11 the speed was in m/s: β = 0.04 added ≤ 0.01 Hz at any real head speed, the
 * filter was a fixed 1.2 Hz low-pass and lagged ≈ 25 mm behind a 200 mm/s move.)
 *  - x and y share one speed (the head's lateral / vertical motion); z (distance, the noisiest axis: it comes
 *    from the iris spacing) is never opened — it stays the minCutoff low-pass it effectively was before;
 *  - a speed below the deadband never opens the cutoff, so a still head stays smoothed at minCutoff exactly as
 *    before. The deadband follows the tracking noise: noise is measured from the SECOND difference of the
 *    raw positions (zero for any constant-speed move, so real motion is not mistaken for noise), and the
 *    deadband is NOISE_K × the speed noise that this noise produces (never below `deadbandMmS`).
 */
export class OneEuro3 {
  minCutoff = 1.2;
  beta = 0.04;
  dCutoff = 1.0;
  /** mm/s — the smallest deadband (low-noise tracking) */
  deadbandMmS = 30;
  static readonly NOISE_K = 4;
  /** time constant of the noise estimate (s) */
  static readonly NOISE_TAU_S = 1;
  private x: [number, number, number] | null = null;
  private dx: [number, number, number] = [0, 0, 0];
  private tPrev = 0;
  private raw: [number, number][] = [];
  /** per-axis position noise variance of x / y (m²), null until measured */
  private noiseVar: number | null = null;
  configure(minCutoff: number, beta: number): void {
    this.minCutoff = minCutoff;
    this.beta = beta;
  }
  reset(): void {
    this.x = null;
    this.dx = [0, 0, 0];
    this.raw = [];
  }
  /** current deadband (mm/s) — diagnostics / tests */
  get deadband(): number {
    return this.dead;
  }
  private dead = 30;
  filter(v: readonly [number, number, number], tSec: number): [number, number, number] {
    if (!this.x) {
      this.x = [v[0], v[1], v[2]];
      this.tPrev = tSec;
      this.raw = [[v[0], v[1]]];
      return [...this.x];
    }
    const dt = Math.max(1e-3, tSec - this.tPrev);
    this.tPrev = tSec;
    const ad = alpha(this.dCutoff, dt);
    // noise from the second difference (x / y): var(d2) = 6 σ² for white noise, 0 for a constant-speed move.
    // A single large d2 (a start / stop) is clipped so it cannot inflate the estimate at once.
    this.raw.push([v[0], v[1]]);
    if (this.raw.length > 3) this.raw.shift();
    if (this.raw.length === 3) {
      const [p2, p1, p0] = this.raw;
      const e = ((p0[0] - 2 * p1[0] + p2[0]) ** 2 + (p0[1] - 2 * p1[1] + p2[1]) ** 2) / 12;
      const clip = this.noiseVar === null ? e : Math.min(e, 9 * this.noiseVar);
      this.noiseVar = this.noiseVar === null ? e : this.noiseVar + (dt / (OneEuro3.NOISE_TAU_S + dt)) * (clip - this.noiseVar);
    }
    // speed noise of the smoothed speed (mm/s): σ / dt through the dCutoff EMA; the x / y speed magnitude of
    // pure noise is Rayleigh → NOISE_K standard deviations leaves it below the deadband
    const sdv = this.noiseVar === null ? 0 : ((Math.sqrt(this.noiseVar) * 1000) / dt) * Math.sqrt(ad / (2 - ad));
    this.dead = Math.max(this.deadbandMmS, OneEuro3.NOISE_K * sdv);
    for (let i = 0; i < 3; i++) this.dx[i] += ad * (((v[i] - this.x[i]) * 1000) / dt - this.dx[i]);
    const cXY = this.minCutoff + this.beta * Math.max(0, Math.hypot(this.dx[0], this.dx[1]) - this.dead);
    for (let i = 0; i < 3; i++) this.x[i] += alpha(i === 2 ? this.minCutoff : cXY, dt) * (v[i] - this.x[i]);
    return [...this.x];
  }
}
