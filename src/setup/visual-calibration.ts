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

/**
 * The STEP 4 targets from the app's display layout only (no tracking quantity): drawn for a fixed viewpoint N
 * (±80 mm, 250 mm up, 420 mm out); the ground line 12 mm off the stage anchor. 'centre' (§C11): the held-out
 * validation target straight in front of the stage.
 */
export function sightTargetFor(L: { stageAnchor: readonly number[]; dual: { lower: { pa: readonly number[]; pc: readonly number[] } } | null }, side: 'left' | 'right' | 'centre'): SightTarget {
  const A = L.stageAnchor;
  const fold = L.dual ? Math.min(L.dual.lower.pa[2], L.dual.lower.pc[2]) : A[2] - 0.05;
  const off = side === 'left' ? -1 : side === 'right' ? 1 : 0;
  const N: Vec3 = [side === 'centre' ? A[0] : off * 0.08, 0.25, 0.42];
  return sightTarget(side, N, A[0] + off * 0.012, fold);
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
  if (flo === 0) return lo;
  if (fhi === 0) return hi;
  if (!(flo * fhi < 0)) return null;
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2, fm = f(m);
    if (fm === 0) return m; // an exact root (e.g. the centre target, whose first midpoint IS the straight position)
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
export interface SightObs { tracked: readonly number[]; plane: { a: number; k: number } }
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
/**
 * As calibration updates (R22). The app's camera is C = C_true + δ (δ = mount error) and its estimate scales with the
 * IPD assumption: tracked = C + s·(true − C_true) = C + s·(true − C) + s·δ  ⇒  b = s·δ.
 * So the IPD becomes ipd / s and the camera moves by −δ = −b / s (not −b).
 */
export function scaleOffsetUpdate(fit: Pick<ScaleFit, 's' | 'b'>, current: { ipdMm: number; xCorrectionMm: number }): { ipdMm: number; xCorrectionMm: number } {
  return { ipdMm: current.ipdMm / fit.s, xCorrectionMm: current.xCorrectionMm - (fit.b / fit.s) * 1000 };
}

// ---- §C11 R19: the STEP 4 decision with a human aim tolerance and a held-out check ---------------------------------
/** a person's lateral aim error per alignment (1 σ, m) — an assumption; the device value is 未確認 */
export const AIM_SIGMA_M = 0.002;
/** a parameter changes only when its change exceeds this many standard deviations at AIM_SIGMA_M */
export const SIGNIFICANCE_K = 2;
/** the held-out centre alignment must agree with the chosen model within this (2.5 σ) */
export const VALIDATE_TOL_M = 0.005;
export const S_RANGE = [0.75, 1.3] as const;
export const B_MAX_M = 0.025;

export interface VisualSolve {
  /** applied: a significant change passed the held-out check · unchanged: the current setting agrees with every
   *  alignment within the tolerance and passed the check · rejected: implausible or the check failed (nothing is
   *  changed) · mirrored: the tracked motion runs against the person's · insufficient: too few alignments */
  outcome: 'applied' | 'unchanged' | 'rejected' | 'mirrored' | 'insufficient';
  s: number;
  b: number;
  sdS: number | null;
  sdB: number | null;
  /** IPD: always the estimate (§C11.4 — STEP 4 cannot check a distance change) */
  ipd: 'measured' | 'estimate';
  full: ScaleFit | null;
  validation: { residCurrentMm: number; residChosenMm: number; pass: boolean } | null;
  update: { ipdMm: number; xCorrectionMm: number } | null;
  reason: string;
}
/** the plane residual (m) of one alignment under the model (s, b) */
export function sightResidual(o: SightObs, cam: readonly number[], s: number, b: number): number {
  const e = trueFrom(o.tracked, cam, s, b);
  return e[0] - (o.plane.a + o.plane.k * e[1]);
}
/**
 * fitObs: [left, right] (the fit) · check: the centre alignment (held out — never used in the fit).
 * Two alignments determine (s, b) exactly, so their own residual says nothing about trust (R19). Trust comes from
 * (1) the design: SD(s), SD(b) at AIM_SIGMA_M — a change smaller than SIGNIFICANCE_K · SD is indistinguishable from
 * aim error and is not applied; (2) the independent check.
 */
export function solveVisual(fitObs: readonly SightObs[], check: SightObs | null, cam: readonly number[], current: { ipdMm: number; xCorrectionMm: number }): VisualSolve {
  const none = (outcome: VisualSolve['outcome'], reason: string, full: ScaleFit | null = null): VisualSolve => ({ outcome, s: 1, b: 0, sdS: null, sdB: null, ipd: 'estimate', full, validation: null, update: null, reason });
  if (fitObs.length < 2 || !check) return none('insufficient', 'need left, right and the centre check');
  if (fitObs[fitObs.length - 1].tracked[0] - fitObs[0].tracked[0] <= 0) return none('mirrored', 'tracked motion against the person\'s');
  const full = fitScaleOffset(fitObs, cam);
  // design matrix rows [c1, −1]: s·c1 − b = rhs (see fitScaleOffset); covariance σ²(AᵀA)⁻¹
  let s11 = 0, s12 = 0;
  for (const o of fitObs) {
    const c1 = cam[0] - o.plane.a - o.plane.k * cam[1];
    s11 += c1 * c1;
    s12 -= c1;
  }
  const s22 = fitObs.length, det = s11 * s22 - s12 * s12;
  const sdFullS = det > 1e-12 ? AIM_SIGMA_M * Math.sqrt(s22 / det) : Infinity;
  const sdFullB = det > 1e-12 ? AIM_SIGMA_M * Math.sqrt(s11 / det) : Infinity;
  // §C11.4: the scale (IPD) is NEVER written from STEP 4. Its main effect is the viewing DISTANCE, and every sight
  // target is distance-independent by design, so no alignment — not even the held-out one — can check a scale change.
  // With σh = 2 mm a 13 mm IPD change would be needed to be significant, and a gated scale still produced false
  // positives (aim error + a real scale error → 69 mm instead of 43 mm). s stays 1; the fit is reported only.
  const s = 1, sdS: number | null = sdFullS;
  const sSig = false;
  // s = 1: each alignment gives b directly; their mean
  let b = fitObs.reduce((acc, o) => acc + (o.tracked[0] - o.plane.a - o.plane.k * o.tracked[1]), 0) / fitObs.length;
  const sdB = AIM_SIGMA_M / Math.sqrt(fitObs.length);
  void sdFullB;
  if (Math.abs(b) > B_MAX_M) return none('rejected', `offset ${(b * 1000).toFixed(1)} mm beyond ${B_MAX_M * 1000} mm`, full);
  const bSig = Math.abs(b) > SIGNIFICANCE_K * sdB;
  if (!bSig) b = 0;
  const rc = sightResidual(check, cam, 1, 0), rn = sightResidual(check, cam, s, b);
  const pass = Math.abs(rn) <= VALIDATE_TOL_M && Math.abs(rn) <= Math.abs(rc) + AIM_SIGMA_M;
  const validation = { residCurrentMm: rc * 1000, residChosenMm: rn * 1000, pass };
  const base = { s, b, sdS, sdB, ipd: 'estimate' as VisualSolve['ipd'], full, validation };
  if (!pass) return { ...base, outcome: 'rejected', update: null, reason: `centre check ${(rn * 1000).toFixed(1)} mm (current ${(rc * 1000).toFixed(1)} mm)` };
  if (!bSig || sSig) return { ...base, outcome: 'unchanged', update: null, reason: 'the current setting agrees within the aim tolerance' };
  return { ...base, outcome: 'applied', update: scaleOffsetUpdate({ s, b }, current), reason: 'offset significant' };
}

/**
 * The ONE write path of a STEP 4 result (production vcalFinish and the tests): applied → IPD + mount correction and
 * the calibrated flags; unchanged → the flags only (the current values passed every alignment and the held-out check);
 * anything else writes nothing (R20: a rejected result never marks anything calibrated).
 */
export function writeVisual(store: { update(p: { ipdMm: number }): void; updateCamera(role: never, p: Record<string, unknown>, mark: boolean): void }, role: string, r: VisualSolve, axisVersion: number, centreBasisWmm: number): boolean {
  if (r.outcome !== 'applied' && r.outcome !== 'unchanged') return false;
  if (r.update) store.update({ ipdMm: r.update.ipdMm });
  store.updateCamera(role as never, { ...(r.update ? { xCorrectionMm: r.update.xCorrectionMm } : {}), axisCalibrated: true, axisVersion, directionConfirmed: true, centreCalibrated: true, centreBasisWmm }, false);
  return true;
}
