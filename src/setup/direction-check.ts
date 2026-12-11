/**
 * Direction self-check (Directive 04 WP-02). ONE documented origin — the screen-centre baseline —
 * shared by the visible indicator and the acceptance logic. The origin is set EXPLICITLY; it is never
 * taken from the first sample after calibration (which is the displaced VALIDATE endpoint: R2).
 * Samples must come from the current mapping epoch. Pure: unit-tested.
 */
export const DIR_PARAMS = { needM: 0.025, indicatorRangeM: 0.12 };

export class DirectionCheck {
  min = 0;
  max = 0;
  private lastTs = -Infinity;
  constructor(
    /** world X of the documented origin (centre baseline after correction), metres */
    readonly origin: number,
    readonly epoch: number,
    private readonly p = DIR_PARAMS,
  ) {}

  /** offset used by BOTH the indicator and the logic */
  offset(worldX: number): number {
    return worldX - this.origin;
  }
  /** indicator position 0..1 (0.5 = origin) */
  indicator(worldX: number): number {
    const k = Math.max(-1, Math.min(1, this.offset(worldX) / this.p.indicatorRangeM));
    return 0.5 + k * 0.45;
  }
  push(s: { frameTs: number; epoch: number; worldX: number }): void {
    if (s.epoch !== this.epoch || s.frameTs <= this.lastTs) return;
    this.lastTs = s.frameTs;
    const x = this.offset(s.worldX);
    this.min = Math.min(this.min, x);
    this.max = Math.max(this.max, x);
  }
  get explored(): boolean {
    return this.min < -this.p.needM && this.max > this.p.needM;
  }
}
