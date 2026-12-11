/**
 * Screen-centre baseline (Directive 04 WP-01/WP-02) — see docs/SCREEN_CENTRED_CALIBRATION.md.
 *
 * After the rotation/mirror mapping is established, the viewer returns to the PHYSICAL screen centre
 * (world X = 0). This acquires stable samples from independent camera frames computed with the NEW
 * mapping (current epoch only), checks they are where the viewer sat at the start of calibration,
 * and yields the lateral residual. The residual corrects the lens x ONCE (bounded); a residual the
 * size of the opposite lens position indicates the wrong camera side. Pure: unit-tested.
 */
export interface CentreSample {
  frameTs: number;
  /** mapping epoch the sample was computed in */
  epoch: number;
  /** unfiltered world eye, metres */
  world: readonly [number, number, number];
  /** eye midpoint x in the upright normalised camera frame */
  uprightCx: number;
}

export type CentreState = 'SETTLING' | 'COLLECTING' | 'DONE' | 'REJECTED' | 'SIDE_MISMATCH';

export interface CentreResult {
  /** median world eye of the stable window, metres */
  eye: [number, number, number];
  /** world X of the centred viewer BEFORE correction, metres (0 = perfect) */
  residualX: number;
  /** new lens x correction (mm) to apply: previous − residual, clamped */
  newCorrectionMm: number;
  frames: number;
  spreadXmm: number;
  /** side suggested by the residual (SIDE_MISMATCH): + residual ⇒ lens really on the viewer's LEFT */
  suggestedSide: 'left' | 'right' | null;
}

export const CENTRE_PARAMS = {
  settleMs: 250,
  minFrames: 6,
  windowMs: 500,
  maxSpreadX: 0.01,
  maxSpreadZ: 0.025,
  /** |uprightCx − calibrator CENTRE cx| must be within this (same place as at the start) */
  rawTol: 0.035,
  /** largest residual corrected automatically */
  maxCorrection: 0.035,
  /** total correction clamp (mm) */
  maxTotalCorrectionMm: 35,
};

export class CentreBaseline {
  state: CentreState = 'SETTLING';
  hint: string | null = null;
  result: CentreResult | null = null;
  reason: string | null = null;
  private samples: CentreSample[] = [];
  private startTs: number | null = null;
  private lastTs = -Infinity;
  duplicates = 0;
  stale = 0;

  /**
   * @param epoch      mapping epoch the baseline must be measured in
   * @param refCx      upright x where the viewer sat in the calibrator's CENTRE phase (null = skip check)
   * @param lensX      modelled lens x (metres, signed) — for the side-mismatch test
   * @param correctionMm current lateral correction already applied (mm)
   */
  constructor(
    readonly epoch: number,
    private readonly refCx: number | null,
    private readonly lensX: number,
    private readonly correctionMm: number,
    private readonly p = CENTRE_PARAMS,
  ) {}

  push(s: CentreSample): CentreState {
    if (this.state === 'DONE' || this.state === 'REJECTED' || this.state === 'SIDE_MISMATCH') return this.state;
    if (s.epoch !== this.epoch) {
      this.stale++; // computed with an older mapping / geometry — never used
      return this.state;
    }
    if (s.frameTs <= this.lastTs) {
      this.duplicates++;
      return this.state;
    }
    this.lastTs = s.frameTs;
    this.startTs ??= s.frameTs;
    if (s.frameTs - this.startTs < this.p.settleMs) return this.state;
    this.state = 'COLLECTING';
    if (this.refCx !== null && Math.abs(s.uprightCx - this.refCx) > this.p.rawTol) {
      this.hint = '請返去最開始坐嘅中央位置，望住中央標記';
      this.samples = [];
      return this.state;
    }
    this.samples.push(s);
    // keep only the trailing window
    while (this.samples.length && s.frameTs - this.samples[0].frameTs > this.p.windowMs * 1.6) this.samples.shift();
    const win = this.samples.filter((q) => s.frameTs - q.frameTs <= this.p.windowMs * 1.6);
    const span = win.length ? win[win.length - 1].frameTs - win[0].frameTs : 0;
    if (win.length < this.p.minFrames || span < this.p.windowMs) return this.state;
    const xs = win.map((q) => q.world[0]);
    const zs = win.map((q) => q.world[2]);
    const spreadX = Math.max(...xs) - Math.min(...xs);
    const spreadZ = Math.max(...zs) - Math.min(...zs);
    if (spreadX > this.p.maxSpreadX || spreadZ > this.p.maxSpreadZ) {
      this.hint = '請坐定唔好郁';
      return this.state;
    }
    const med = (a: number[]) => {
      const b = [...a].sort((x, y) => x - y);
      return b[b.length >> 1];
    };
    const eye: [number, number, number] = [med(xs), med(win.map((q) => q.world[1])), med(zs)];
    const residualX = eye[0]; // physical screen centre is world X = 0
    const lim = this.p.maxTotalCorrectionMm;
    const newCorrectionMm = Math.max(-lim, Math.min(lim, this.correctionMm - residualX * 1000));
    const suggestedSide = residualX > 0 ? 'left' : 'right';
    this.result = { eye, residualX, newCorrectionMm, frames: win.length, spreadXmm: spreadX * 1000, suggestedSide: null };
    if (Math.abs(residualX) <= this.p.maxCorrection) {
      this.state = 'DONE';
      return this.state;
    }
    // the wrong side shifts a centred viewer by ≈ 2·lensX (lens assumed on the other edge)
    const wrongSide = this.lensX !== 0 && Math.abs(residualX) >= 0.6 * 2 * Math.abs(this.lensX) && Math.sign(residualX) === Math.sign(this.lensX);
    // side UNKNOWN (lens modelled at the centre): a centred viewer appears ≈ |lens x| to one side
    const unknownSide = this.lensX === 0 && Math.abs(residualX) >= 0.025 && Math.abs(residualX) <= 0.09;
    if (wrongSide || unknownSide) {
      this.state = 'SIDE_MISMATCH';
      this.result.suggestedSide = suggestedSide;
      this.reason = `centred viewer measured at ${(residualX * 1000).toFixed(0)} mm — consistent with the camera on the viewer's ${suggestedSide.toUpperCase()}`;
      return this.state;
    }
    this.state = 'REJECTED';
    this.reason = `centre residual ${(residualX * 1000).toFixed(0)} mm exceeds the ${this.p.maxCorrection * 1000} mm correction limit`;
    return this.state;
  }
}
