/**
 * Directive 06-C §C6 — STEP 4 multi-view alignment (docs/DIRECTIVE_06_SPEC.md), interactive-visual-calibration style:
 *  · the target is drawn for a FIXED nominal viewpoint N (not the tracked eye), so what is on the glass does not
 *    depend on the tracker at all;
 *  · it crosses the crease like a gun sight: a ground line from a ring on the lower glass (near) to a star far behind
 *    the crease (through the upper display). The displays are not coplanar, so the line looks straight and the star
 *    sits on it ONLY when the true eye is on the line of sight N was drawn for (laterally);
 *  · at the confirmation tap the app records the tracker reading; the true lateral eye position comes from geometry
 *    alone (where the line looks straight, at the tracked height / distance) → a tracker ↔ truth correspondence.
 * Two targets (left, right) give lateral gain + offset by least squares; a negative gain = mirrored tracking.
 * Earlier designs rejected by the tests (spec §C6): star above a ring, both drawn on the lower glass for the tracked
 * eye — circular (on one plane the images coincide whenever the TRACKER says so); a ring centred on the crease —
 * non-circular but too insensitive (0.018 mm of break per mm of eye offset).
 */
import type { RenderPlane } from '../core/geometry/layout';
import { cross, dot, sub, type Vec3 } from '../core/math/vec3';

export interface SightTarget {
  side: 'left' | 'right' | 'centre';
  /** the viewpoint the target is drawn for (metres, world) */
  nominal: Vec3;
  /** a ground line x = const from zFront (on the lower glass, a ring) to zBack (far behind the crease, a star) */
  x: number;
  zFront: number;
  zBack: number;
  /** crease z (front half / back half split) */
  fold: number;
}

export function sightTarget(side: SightTarget['side'], nominal: Vec3, x: number, fold: number, zFront = fold + 0.04, zBack = fold - 0.1): SightTarget {
  return { side, nominal, x, zFront, zBack, fold };
}

/** the ground line's points (front → back) */
export function sightPoints(t: SightTarget, step = 0.005): Vec3[] {
  const out: Vec3[] = [];
  for (let z = t.zFront; z >= t.zBack - 1e-9; z -= step) out.push([t.x, 0, z]);
  return out;
}

/** where on the physical display the point P is drawn for the eye E (a world point on the glass) */
export function drawnPoint(P: Vec3, E: Vec3, planes: readonly Pick<RenderPlane, 'plane'>[]): Vec3 | null {
  const d = sub(P, E);
  for (const p of planes) {
    const u = sub(p.plane.pb, p.plane.pa), v = sub(p.plane.pc, p.plane.pa), n = cross(u, v);
    const den = dot(n, d);
    if (Math.abs(den) < 1e-12) continue;
    const t = dot(n, sub(p.plane.pa, E)) / den;
    if (t <= 0) continue;
    const X: Vec3 = [E[0] + d[0] * t, E[1] + d[1] * t, E[2] + d[2] * t];
    const w = sub(X, p.plane.pa);
    const su = dot(w, u) / dot(u, u), sv = dot(w, v) / dot(v, v);
    if (su < -0.001 || su > 1.001 || sv < -0.001 || sv > 1.001) continue;
    return X;
  }
  return null;
}

/**
 * Lateral bend (m, on the ground) of the line's far part as seen from the TRUE eye E while it is drawn for N: every
 * drawn glass point is traced from E back to the ground; the front part on the lower glass stays put, the part seen
 * through the upper display shifts sideways in proportion to its depth. 0 = one straight line.
 */
export function sightBreak(t: SightTarget, E: Vec3, planes: readonly Pick<RenderPlane, 'plane'>[]): number {
  let sum = 0, wsum = 0;
  for (const W of sightPoints(t)) {
    if (W[2] >= t.fold - 1e-9) continue;
    const D = drawnPoint(W, t.nominal, planes);
    if (!D) continue;
    const dir = sub(D, E);
    if (Math.abs(dir[1]) < 1e-12) continue;
    const k = (W[1] - E[1]) / dir[1];
    const w = t.fold - W[2]; // far points weigh more (that is where the bend shows)
    sum += (E[0] + dir[0] * k - W[0]) * w;
    wsum += w;
  }
  return wsum ? sum / wsum : NaN;
}

/** the true lateral eye position where the line looks straight, at a given height / distance (bisection) */
export function straightX(t: SightTarget, y: number, z: number, planes: readonly Pick<RenderPlane, 'plane'>[]): number | null {
  const f = (x: number) => sightBreak(t, [x, y, z], planes);
  let lo = t.nominal[0] - 0.2, hi = t.nominal[0] + 0.2, flo = f(lo);
  const fhi = f(hi);
  if (!(flo * fhi < 0)) return null;
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2, fm = f(m);
    if (fm * flo < 0) hi = m;
    else { lo = m; flo = fm; }
  }
  return (lo + hi) / 2;
}

export interface LateralFit {
  /** true.x = gain · tracked.x + offset (world, metres) */
  gain: number;
  offset: number;
  rms: number;
  n: number;
  /** the tracked motion runs against the viewer's: mirror / side wrong → advanced mode */
  mirrored: boolean;
}
export function fitLateral(obs: readonly { tracked: number; truth: number }[]): LateralFit | null {
  const n = obs.length;
  if (n < 2) return null;
  const mx = obs.reduce((s, o) => s + o.tracked, 0) / n;
  const my = obs.reduce((s, o) => s + o.truth, 0) / n;
  let sxx = 0, sxy = 0;
  for (const o of obs) {
    sxx += (o.tracked - mx) ** 2;
    sxy += (o.tracked - mx) * (o.truth - my);
  }
  if (sxx < 1e-8) return null; // the viewer did not move between the alignments
  const gain = sxy / sxx;
  const offset = my - gain * mx;
  const rms = Math.sqrt(obs.reduce((s, o) => s + (gain * o.tracked + offset - o.truth) ** 2, 0) / n);
  return { gain, offset, rms, n, mirrored: gain < 0 };
}

/**
 * A world-space fit as camera-profile updates: the estimator's lateral output is scaled about the camera's own x
 * (xGain) and the mount shifts it (xCorrectionMm): true.x = camX + Δ + gain · (tracked.x − camX) ⇒ Δ = offset − camX(1 − gain).
 */
export function profileUpdate(fit: Pick<LateralFit, 'gain' | 'offset'>, camX: number, current: { xGain: number; xCorrectionMm: number }): { xGain: number; xCorrectionMm: number } {
  const delta = fit.offset - camX * (1 - fit.gain);
  return { xGain: current.xGain * fit.gain, xCorrectionMm: current.xCorrectionMm + delta * 1000 };
}

export function correctEye(tracked: Vec3, fit: Pick<LateralFit, 'gain' | 'offset'>): Vec3 {
  return [fit.gain * tracked[0] + fit.offset, tracked[1], tracked[2]];
}

/**
 * AC-VC-6 / 7 guard: accept a new model only if no alignment gets worse by more than `tolM` and its total residual is
 * not above the stored model's on the same data.
 */
export function acceptFit(obs: readonly { tracked: number; truth: number }[], next: Pick<LateralFit, 'gain' | 'offset'>, stored: Pick<LateralFit, 'gain' | 'offset'> = { gain: 1, offset: 0 }, tolM = 0.0005): { accept: boolean; worse: number[]; next: number; stored: number } {
  const errN = obs.map((o) => Math.abs(next.gain * o.tracked + next.offset - o.truth));
  const errS = obs.map((o) => Math.abs(stored.gain * o.tracked + stored.offset - o.truth));
  const worse = errN.map((e, i) => e - errS[i]).filter((d) => d > tolM);
  const sn = Math.hypot(...errN), ss = Math.hypot(...errS);
  return { accept: worse.length === 0 && sn <= ss + 1e-9, worse, next: sn, stored: ss };
}

/**
 * STEP 3 (spec §C5): a hinge angle set too LARGE makes the ground behind the crease look higher (the crease reads as
 * a dip); too small → a bulge. One answer moves the angle by this many degrees (bounded by HINGE_TRIM_MAX).
 */
export const HINGE_STEP_FOR_ANSWER = { dip: -3, bulge: 3 } as const;
export const HINGE_TRIM_MAX = 9;

/**
 * Where the sight line looks straight is a PLANE containing the line (x = t.x on the ground) and N: x = a + k·y —
 * it does not depend on the viewing distance. (a, k) from the true geometry at two heights.
 */
export function sightPlane(t: SightTarget, planes: readonly Pick<RenderPlane, 'plane'>[]): { a: number; k: number } | null {
  const y1 = t.nominal[1] - 0.05, y2 = t.nominal[1] + 0.05;
  const x1 = straightX(t, y1, t.nominal[2], planes), x2 = straightX(t, y2, t.nominal[2], planes);
  if (x1 === null || x2 === null) return null;
  const k = (x2 - x1) / (y2 - y1);
  return { a: x1 - k * y1, k };
}

export interface ScaleFit {
  /** tracked = cam + s · (true − cam) + (b, 0, 0): s = a uniform scale about the camera (an IPD / distance-scale
   *  error — people's IPD spans about ±15 %), b = a lateral mount offset (m) */
  s: number;
  b: number;
  /** RMS of the plane residuals (m) after the fit, and before (s = 1, b = 0) */
  rms: number;
  rmsBefore: number;
  n: number;
}
/** least squares over the alignments: each says "the true eye lies on its plane x = a + k·y" */
export function fitScaleOffset(obs: readonly { tracked: readonly number[]; plane: { a: number; k: number } }[], cam: readonly number[]): ScaleFit | null {
  if (obs.length < 2) return null;
  // s·(cam.x − a − k·cam.y) − b = −tracked.x + cam.x + k·(tracked.y − cam.y)
  let s11 = 0, s12 = 0, s22 = 0, r1 = 0, r2 = 0;
  for (const o of obs) {
    const c1 = cam[0] - o.plane.a - o.plane.k * cam[1], c2 = -1;
    const rhs = -o.tracked[0] + cam[0] + o.plane.k * (o.tracked[1] - cam[1]);
    s11 += c1 * c1; s12 += c1 * c2; s22 += c2 * c2; r1 += c1 * rhs; r2 += c2 * rhs;
  }
  const det = s11 * s22 - s12 * s12;
  if (Math.abs(det) < 1e-12) return null;
  const s = (r1 * s22 - r2 * s12) / det;
  const b = (s11 * r2 - s12 * r1) / det;
  const resid = (S: number, B: number) => Math.sqrt(obs.reduce((acc, o) => { const e = trueFrom(o.tracked, cam, S, B); return acc + (e[0] - (o.plane.a + o.plane.k * e[1])) ** 2; }, 0) / obs.length);
  return { s, b, rms: resid(s, b), rmsBefore: resid(1, 0), n: obs.length };
}
/** invert the model: the true eye from a tracked one */
export function trueFrom(tracked: readonly number[], cam: readonly number[], s: number, b: number): Vec3 {
  return [cam[0] + (tracked[0] - b - cam[0]) / s, cam[1] + (tracked[1] - cam[1]) / s, cam[2] + (tracked[2] - cam[2]) / s];
}
/** as calibration updates: the IPD assumption scales every estimate (ipd / s); the mount absorbs b */
export function scaleOffsetUpdate(fit: Pick<ScaleFit, 's' | 'b'>, current: { ipdMm: number; xCorrectionMm: number }): { ipdMm: number; xCorrectionMm: number } {
  return { ipdMm: current.ipdMm / fit.s, xCorrectionMm: current.xCorrectionMm - fit.b * 1000 };
}
