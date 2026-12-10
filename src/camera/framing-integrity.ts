/**
 * Camera Framing Integrity (Addendum B5) — detects Center Stage / auto-framing / dynamic crop
 * objectively: with the PHONE still, the static BACKGROUND must not move in the image while the
 * viewer moves. If the background shifts or scales, the camera is re-framing and absolute
 * head-position estimates from this camera are unreliable.
 *
 * Pure image functions work on small grayscale frames (Float32Array, row-major) so they can be
 * unit-tested with synthetic images.
 */
export interface Gray {
  w: number;
  h: number;
  d: Float32Array;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** bilinear sample with edge clamping */
function sample(g: Gray, x: number, y: number): number {
  const xc = Math.min(g.w - 1.001, Math.max(0, x));
  const yc = Math.min(g.h - 1.001, Math.max(0, y));
  const x0 = Math.floor(xc);
  const y0 = Math.floor(yc);
  const fx = xc - x0;
  const fy = yc - y0;
  const i = y0 * g.w + x0;
  return g.d[i] * (1 - fx) * (1 - fy) + g.d[i + 1] * fx * (1 - fy) + g.d[i + g.w] * (1 - fx) * fy + g.d[i + g.w + 1] * fx * fy;
}

/**
 * Find the similarity transform (scale s about the centre + translation tx,ty) that best maps
 * `cur` onto `ref`, using only pixels OUTSIDE the masked (face/body) box. Coarse grid search —
 * frames are tiny (≈96×72) so this costs well under a millisecond per candidate set.
 */
export function estimateBackgroundMotion(ref: Gray, cur: Gray, mask: Box | null, maxShift = 6, scales = [0.9, 0.95, 1, 1.05, 1.1]): { tx: number; ty: number; s: number; sad: number; sadIdentity: number } {
  const cx = ref.w / 2;
  const cy = ref.h / 2;
  const pts: [number, number][] = [];
  for (let y = 2; y < ref.h - 2; y += 2)
    for (let x = 2; x < ref.w - 2; x += 2) if (!mask || x < mask.x0 || x > mask.x1 || y < mask.y0 || y > mask.y1) pts.push([x, y]);
  const cost = (tx: number, ty: number, s: number) => {
    let c = 0;
    for (const [x, y] of pts) c += Math.abs(ref.d[y * ref.w + x] - sample(cur, cx + (x - cx) * s + tx, cy + (y - cy) * s + ty));
    return c / Math.max(1, pts.length);
  };
  let best = { tx: 0, ty: 0, s: 1, sad: cost(0, 0, 1) };
  const sadIdentity = best.sad;
  for (const s of scales)
    for (let ty = -maxShift; ty <= maxShift; ty++)
      for (let tx = -maxShift; tx <= maxShift; tx++) {
        const c = cost(tx, ty, s);
        if (c < best.sad - 1e-9) best = { tx, ty, s, sad: c };
      }
  return { ...best, sadIdentity };
}

/** minimum mean gradient (luma units) for the background to be judgeable */
export const MIN_TEXTURE = 3;
/** minimum head travel in normalised frame width (Center Stage deadband is large) */
export const MIN_TRAVEL = 0.1;

/** mean absolute gradient outside the mask — low on plain walls (verdict must be INCONCLUSIVE) */
export function textureEnergy(g: Gray, mask: Box | null): number {
  let s = 0;
  let n = 0;
  for (let y = 1; y < g.h - 1; y++)
    for (let x = 1; x < g.w - 1; x++) {
      if (mask && x >= mask.x0 && x <= mask.x1 && y >= mask.y0 && y <= mask.y1) continue;
      s += Math.abs(g.d[y * g.w + x + 1] - g.d[y * g.w + x - 1]) + Math.abs(g.d[(y + 1) * g.w + x] - g.d[(y - 1) * g.w + x]);
      n++;
    }
  return n ? s / (2 * n) : 0;
}

export type FramingVerdict = 'NOT_RUN' | 'RUNNING' | 'PASS_FIXED_FOV' | 'DYNAMIC_CROP_DETECTED' | 'INCONCLUSIVE';

/**
 * Decide from background-motion estimates gathered while the viewer moved.
 * @param faceTravel head travel in NORMALISED frame width (0..1)
 * @param texture background texture energy of the reference frame
 */
export function framingVerdict(estimates: { tx: number; ty: number; s: number; sad: number; sadIdentity: number }[], faceTravel: number, texture = Infinity): FramingVerdict {
  if (estimates.length < 5) return 'INCONCLUSIVE';
  if (texture < MIN_TEXTURE) return 'INCONCLUSIVE'; // plain background: a PASS would be meaningless
  if (faceTravel < MIN_TRAVEL) return 'INCONCLUSIVE'; // viewer did not move enough to trigger re-framing
  const moved = estimates.filter((e) => (Math.hypot(e.tx, e.ty) >= 2 || Math.abs(e.s - 1) >= 0.05) && e.sad < e.sadIdentity * 0.85);
  return moved.length / estimates.length > 0.3 ? 'DYNAMIC_CROP_DETECTED' : 'PASS_FIXED_FOV';
}

/** Runtime helper: capture a small grayscale frame from a video (or canvas). */
export class GrayGrabber {
  private c = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D | null;
  constructor(readonly w = 96, readonly h = 72) {
    this.c.width = w;
    this.c.height = h;
    this.ctx = this.c.getContext('2d', { willReadFrequently: true });
  }
  grab(src: CanvasImageSource): Gray | null {
    if (!this.ctx) return null;
    try {
      this.ctx.drawImage(src, 0, 0, this.w, this.h);
      const px = this.ctx.getImageData(0, 0, this.w, this.h).data;
      const d = new Float32Array(this.w * this.h);
      for (let i = 0; i < d.length; i++) d[i] = 0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2];
      return { w: this.w, h: this.h, d };
    } catch {
      return null;
    }
  }
}
