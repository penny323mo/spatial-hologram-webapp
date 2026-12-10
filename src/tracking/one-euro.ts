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

export class OneEuro3 {
  private f = [new OneEuro(), new OneEuro(), new OneEuro()];
  configure(minCutoff: number, beta: number): void {
    for (const f of this.f) {
      f.minCutoff = minCutoff;
      f.beta = beta;
    }
  }
  reset(): void {
    this.f.forEach((f) => f.reset());
  }
  filter(v: readonly [number, number, number], tSec: number): [number, number, number] {
    return [this.f[0].filter(v[0], tSec), this.f[1].filter(v[1], tSec), this.f[2].filter(v[2], tSec)];
  }
}
