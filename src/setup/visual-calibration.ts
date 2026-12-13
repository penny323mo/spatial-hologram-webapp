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

/** §C12 R25: |1 − s| an unknown IPD may cause (the ±15 % IPD span stated in ScaleFit) — a bias of (1 − s)·c_i per alignment */
export const IPD_REL_TOL = 0.15;

/** D08 §2.4: 'model' = left / right agree only under a bounded camera depth-model error (the basic tier) */
export type VisualCode = 'ok' | 'insufficient' | 'mirrored' | 'span' | 'offset' | 'centre' | 'implausible' | 'model';
export interface VisualSolve {
  /** applied: a significant change passed every check · unchanged: the current setting agrees with every alignment
   *  within the tolerance · rejected: a check failed (nothing is changed) · mirrored: the tracked motion runs against
   *  the person's · insufficient: too few alignments · basic (D08 §2.4, only with a camera basis): left / right agree
   *  only under a depth-model error inside DEPTH_MODEL_RANGE and the held-out centre validates the offset — written
   *  only when the person accepts it, labelled 基本 (never HIGH) */
  outcome: 'applied' | 'unchanged' | 'rejected' | 'mirrored' | 'insufficient' | 'basic';
  /** why (§C12: each rejection reason has its own message) */
  code: VisualCode;
  s: number;
  b: number;
  sdS: number | null;
  sdB: number | null;
  /** IPD: always the estimate (§C11.4 — STEP 4 cannot check a distance change) */
  ipd: 'measured' | 'estimate';
  full: ScaleFit | null;
  /** pass = absPass && regressionPass; D08 R57: the absolute limit and the regression guard recorded apart */
  validation: { residCurrentMm: number; residChosenMm: number; pass: boolean; absLimitMm?: number; absPass?: boolean; regressionMm?: number; regressionLimitMm?: number; regressionPass?: boolean } | null;
  /** §C12 R25: every alignment against its OWN geometric expectation (mm) */
  consistency: { bLeftMm: number; bRightMm: number; residLeftMm: number; residRightMm: number; tolLRMm: number; spanTrackedMm: number; spanExpectedMm: number; bCentreMm?: number; tolLCMm?: number; tolRCMm?: number } | null;
  update: { ipdMm: number; xCorrectionMm: number } | null;
  reason: string;
  /** D08 §2.4: the depth-model reading of the left / right differential (null without a camera basis) */
  depth?: DepthModel | null;
  /** D08 §2.5 (R55): the targets the evidence points to for a partial retry (empty = none / not applicable) */
  redo?: SightTarget['side'][];
}

// ---- D08 (docs/DIRECTIVE_08_SPEC.md §1.1 / §2.4): the camera depth model behind a left / right differential --------
/**
 * The estimator's lateral / vertical camera coordinates do not depend on the focal length; its depth along the camera
 * axis does (z = IPD·f / ipdPx). A wrong HFOV therefore scales the eye along the camera's `out` axis only; on the tilted
 * upper panel that is a HEIGHT error, and the side targets (x = a + k·y, k = ±0.272) move in opposite directions.
 * d = the app's depth / the true depth (= tan(HFOV_true / 2) / tan(HFOV_app / 2) for an HFOV error). This range is the
 * assumption a basic result may make (front-camera HFOV ≈ 51° – 80° around the app's 62°); device value 未確認.
 */
export const DEPTH_MODEL_RANGE = [0.8, 1.4] as const;
export interface CameraBasis { out: readonly number[]; hfovDeg?: number }
export interface DepthModel {
  /** the depth scale under which left and right agree (null = not identifiable / non-physical) */
  dHat: number | null;
  /** the field of view that depth scale means for the app's HFOV (reported, never written) */
  impliedHfovDeg: number | null;
  /** mm of left − right differential per unit of (1 / d − 1) at these alignments */
  sensMm: number;
  inRange: boolean;
  /** the common lateral offset of left and right under dHat (mm) */
  bStarMm: number | null;
}
/** the corrected eye under 1 / d = u is tracked + out · Z · (u − 1) (Z = depth along `out`); each side's offset is linear
 *  in u: b_i(u) = b_i + B_i (u − 1), B_i = Z_i (out.x − k_i out.y) */
export function depthModel(left: SightObs, right: SightObs, cam: readonly number[], basis: CameraBasis, bL: number, bR: number): DepthModel {
  const o = basis.out;
  const Z = (x: SightObs) => (x.tracked[0] - cam[0]) * o[0] + (x.tracked[1] - cam[1]) * o[1] + (x.tracked[2] - cam[2]) * o[2];
  const B = (x: SightObs) => Z(x) * (o[0] - x.plane.k * o[1]);
  const BL = B(left), den = BL - B(right);
  if (!(Math.abs(den) > 1e-6)) return { dHat: null, impliedHfovDeg: null, sensMm: den * 1000, inRange: false, bStarMm: null };
  const u = 1 - (bL - bR) / den;
  const dHat = u > 0 ? 1 / u : null;
  const half = basis.hfovDeg ? (basis.hfovDeg * Math.PI) / 360 : null;
  return {
    dHat,
    impliedHfovDeg: dHat !== null && half !== null ? (360 / Math.PI) * Math.atan(dHat * Math.tan(half)) : null,
    sensMm: den * 1000,
    inRange: dHat !== null && dHat >= DEPTH_MODEL_RANGE[0] && dHat <= DEPTH_MODEL_RANGE[1],
    bStarMm: (bL + BL * (u - 1)) * 1000,
  };
}
/**
 * D08 review 1 R57 (spec §7.2): which target the evidence points to. q_X = the disagreement of the OTHER two (mm). X is
 * the culprit only if its other two agree within their pair tolerance AND q_X is smaller than every other q by more than
 * 2σ√2 (the noise of a difference of two aims); otherwise no target can be named.
 */
export function culpritOf(bL: number, bR: number, bC: number, tol: { LR: number; LC: number; RC: number }): { culprit: SightTarget['side'] | null; qMm: Record<SightTarget['side'], number> } {
  const q = { centre: Math.abs(bL - bR), left: Math.abs(bR - bC), right: Math.abs(bL - bC) };
  const agree = { centre: q.centre <= tol.LR, left: q.left <= tol.RC, right: q.right <= tol.LC };
  const order = (['centre', 'left', 'right'] as const).slice().sort((a, b) => q[a] - q[b]);
  const unique = agree[order[0]] && q[order[1]] - q[order[0]] > SIGNIFICANCE_K * AIM_SIGMA_M * Math.SQRT2;
  return { culprit: unique ? order[0] : null, qMm: { centre: q.centre * 1000, left: q.left * 1000, right: q.right * 1000 } };
}
/** D08 §2.5 (R55): the targets a partial retry measures again — the culprit, or left and right (the centre kept) */
export function redoOf(bL: number, bR: number, bC: number, tol: { LR: number; LC: number; RC: number }): SightTarget['side'][] {
  const c = culpritOf(bL, bR, bC, tol).culprit;
  return c ? [c] : ['left', 'right'];
}
/** the plane residual (m) of one alignment under the model (s, b) */
export function sightResidual(o: SightObs, cam: readonly number[], s: number, b: number): number {
  const e = trueFrom(o.tracked, cam, s, b);
  return e[0] - (o.plane.a + o.plane.k * e[1]);
}
/** where the geometry expects the eye at the tracked height (the target's own sight plane) */
const expectedX = (o: SightObs) => o.plane.a + o.plane.k * o.tracked[1];
/**
 * fitObs: [left, right] (the fit) · check: the centre alignment (held out — never used in the fit).
 * Two alignments determine (s, b) exactly, so their own residual says nothing about trust (R19). Trust comes from
 * (1) the design: a change smaller than SIGNIFICANCE_K · SD at AIM_SIGMA_M is not applied; (2) §C12 R25: EACH
 * alignment must agree with its own geometric expectation — left and right are compared with each other before they
 * are averaged, so opposite errors cannot cancel; (3) the independent centre check.
 */
export function solveVisual(fitObs: readonly SightObs[], check: SightObs | null, cam: readonly number[], current: { ipdMm: number; xCorrectionMm: number }, basis?: CameraBasis | null): VisualSolve {
  const none = (outcome: VisualSolve['outcome'], code: VisualCode, reason: string, extra: Partial<VisualSolve> = {}): VisualSolve => ({ outcome, code, s: 1, b: 0, sdS: null, sdB: null, ipd: 'estimate', full: null, validation: null, consistency: null, update: null, reason, depth: null, redo: [], ...extra });
  if (fitObs.length < 2 || !check) return none('insufficient', 'insufficient', 'need left, right and the centre check', { redo: ['centre', 'left', 'right'] });
  const [left, right] = [fitObs[0], fitObs[fitObs.length - 1]];
  if (![...fitObs, check].every((o) => o.tracked.every(Number.isFinite) && o.tracked[2] > 0)) return none('rejected', 'implausible', 'an alignment without a usable eye position', { redo: ['centre', 'left', 'right'] });
  // per alignment (s = 1): b_i = tracked.x − expected.x
  const bOf = (o: SightObs) => o.tracked[0] - expectedX(o);
  const bL = bOf(left), bR = bOf(right), bC = bOf(check);
  const cOf = (o: SightObs) => cam[0] - o.plane.a - o.plane.k * cam[1];
  const pairTol = (p: SightObs, q: SightObs) => SIGNIFICANCE_K * AIM_SIGMA_M * Math.SQRT2 + IPD_REL_TOL * Math.abs(cOf(p) - cOf(q));
  const tolLR = pairTol(left, right);
  const tolLC = pairTol(left, check), tolRC = pairTol(right, check);
  const spanT = right.tracked[0] - left.tracked[0], spanE = expectedX(right) - expectedX(left);
  const consistency = { bLeftMm: bL * 1000, bRightMm: bR * 1000, residLeftMm: ((bL - bR) / 2) * 1000, residRightMm: ((bR - bL) / 2) * 1000, tolLRMm: tolLR * 1000, spanTrackedMm: spanT * 1000, spanExpectedMm: spanE * 1000, bCentreMm: bC * 1000, tolLCMm: tolLC * 1000, tolRCMm: tolRC * 1000 };
  const full = fitScaleOffset(fitObs, cam);
  // D08 §2.4: reported with a camera basis (the decision below uses it only when the fine rule fails)
  const depth = basis ? depthModel(left, right, cam, basis, bL, bR) : null;
  const redo = redoOf(bL, bR, bC, { LR: tolLR, LC: tolLC, RC: tolRC });
  // a clearly reversed motion (at least half the expected span the wrong way) = mirrored; a person who did not move
  // (or moved the wrong amount) is not a mirrored camera → 'span' below
  if (spanT <= -0.5 * Math.abs(spanE)) return none('mirrored', 'mirrored', 'tracked motion against the person\'s', { full, consistency, depth });
  // fine tier: unchanged (§C12 R25). D08 basic tier: only a depth-model error inside DEPTH_MODEL_RANGE may explain a
  // larger differential, and the offset it implies must still pass every rule below (held-out centre included)
  let b = (bL + bR) / 2;
  const basic = Math.abs(bL - bR) > tolLR;
  if (basic) {
    if (!depth?.inRange || depth.bStarMm === null) return none('rejected', 'span', `left / right disagree by ${(Math.abs(bL - bR) * 1000).toFixed(1)} mm (tolerance ${(tolLR * 1000).toFixed(1)} mm)${depth?.dHat ? `; a depth model ×${depth.dHat.toFixed(2)} is outside ${DEPTH_MODEL_RANGE.join(' – ')}` : ''}`, { full, consistency, depth, redo });
    b = depth.bStarMm / 1000;
  }
  // design matrix rows [c1, −1]: s·c1 − b = rhs (see fitScaleOffset); covariance σ²(AᵀA)⁻¹ — reported only
  let s11 = 0, s12 = 0;
  for (const o of fitObs) {
    const c1 = cOf(o);
    s11 += c1 * c1;
    s12 -= c1;
  }
  const s22 = fitObs.length, det = s11 * s22 - s12 * s12;
  const sdS = det > 1e-12 ? AIM_SIGMA_M * Math.sqrt(s22 / det) : Infinity;
  // §C11.4: the scale (IPD) is NEVER written from STEP 4 (no alignment can check a distance change). s stays 1.
  const s = 1;
  const sdB = AIM_SIGMA_M / Math.sqrt(fitObs.length);
  if (Math.abs(b) > B_MAX_M) return none('rejected', 'offset', `offset ${(b * 1000).toFixed(1)} mm beyond ${B_MAX_M * 1000} mm`, { full, consistency, depth, b });
  const bSig = Math.abs(b) > SIGNIFICANCE_K * sdB;
  if (!bSig) b = 0;
  const rc = sightResidual(check, cam, 1, 0), rn = sightResidual(check, cam, s, b);
  // both guards unchanged: the absolute limit (5 mm) and "never worse than the current setting by more than σ (2 mm)"
  const absPass = Math.abs(rn) <= VALIDATE_TOL_M, regressionPass = Math.abs(rn) <= Math.abs(rc) + AIM_SIGMA_M;
  const pass = absPass && regressionPass;
  const validation = { residCurrentMm: rc * 1000, residChosenMm: rn * 1000, pass, absLimitMm: VALIDATE_TOL_M * 1000, absPass, regressionMm: (Math.abs(rn) - Math.abs(rc)) * 1000, regressionLimitMm: AIM_SIGMA_M * 1000, regressionPass };
  const base = { s, b, sdS, sdB, ipd: 'estimate' as VisualSolve['ipd'], full, validation, consistency, depth, redo: [] as SightTarget['side'][] };
  if (!pass) return { ...base, outcome: 'rejected', code: 'centre', update: null, redo, reason: `centre check ${(rn * 1000).toFixed(1)} mm (current ${(rc * 1000).toFixed(1)} mm)` };
  if (basic) return { ...base, outcome: 'basic', code: 'model', update: bSig ? scaleOffsetUpdate({ s, b }, current) : null, reason: `left / right disagree by ${(Math.abs(bL - bR) * 1000).toFixed(1)} mm (tolerance ${(tolLR * 1000).toFixed(1)} mm); a camera depth model ×${depth!.dHat!.toFixed(3)} explains it (basic)` };
  if (!bSig) return { ...base, outcome: 'unchanged', code: 'ok', update: null, reason: 'the current setting agrees within the aim tolerance' };
  return { ...base, outcome: 'applied', code: 'ok', update: scaleOffsetUpdate({ s, b }, current), reason: 'offset significant' };
}

// ---- §C12 R25-D + D07 R30: the tap gate — fresh, stable, never reused samples (docs/DIRECTIVE_07_SPEC.md §3) ------
/** the newest sample must be this recent (the existing per-frame "fresh" rule) */
export const FRESH_MS = 300;
/** the hold window: every sample of the last HOLD_MS, all after the target appeared / the last tracking loss */
export const HOLD_MS = 400;
export const HOLD_MIN_FRAMES = 4;
/** D07 R30: the window's samples must really span this long (3 frame intervals at 10 Hz, the lowest supported rate) */
export const HOLD_SPAN_MS = 300;
/** D07 R30: no gap between consecutive samples longer than this (2 frame intervals at 10 Hz) — a tracker freeze */
export const HOLD_GAP_MS = 200;
/** peak-to-peak of the ALIGNMENT RESIDUAL r = x − (a + k·y) inside the hold window (2 σ). Moving along the sight
 *  plane, in depth, or vertically where k = 0 leaves r unchanged; without a plane: the x spread (previous rule) */
export const HOLD_SPREAD_M = SIGNIFICANCE_K * AIM_SIGMA_M;
/** D07 R40A (§12.4): the decision parameter — a rate PROVEN below this (given the capture jitter) is refused. Not the
 *  acceptance boundary (§13.2): the supported minimum is 10 Hz; the accepted range is measured (grey zone just below 9.5) */
export const RATE_MIN_HZ = 9.5;
/** the registered capture-time jitter bound (± ms) the rate measurement tolerates */
export const RATE_JITTER_MS = 20;
/** the rate is measured over the newest continuous run inside this capture-time window. D07 R44 (§13.2): 2000 ms (was
 *  1000) — the jitter allowance is spread over twice the intervals; the history exists from STEP 2, so nothing waits at
 *  ≥ 10 Hz (after a slow patch the fast rate must be seen for longer) */
export const RATE_WINDOW_MS = 2000;
/**
 * One STEP 4 sample. `t` = the camera frame's CAPTURE time (ms, performance.now() clock: rVFC captureTime, else
 * presentationTime, else the callback time) — window, span, gaps and rate; `seenAt` = when the app first saw it (the
 * render time; default `t`) — freshness and "after the target appeared"; `frameTs` = the frame's identity (a frame never
 * counts twice); `source` = which clock `t` came from (a change is a new time base).
 */
export interface SightSample { t: number; frameTs: number; eye: readonly number[]; seenAt?: number; source?: string }
/** D07 R40A: THE production push (setup-controller vcalTick) — capture time + the render time it was seen at */
export function sightSampleOf(rw: { frameTs: number; source?: string | null }, eye: readonly number[], now: number): SightSample {
  return { t: rw.frameTs, frameTs: rw.frameTs, seenAt: now, eye, ...(rw.source ? { source: rw.source } : {}) };
}
export type SightRefusal = 'stale' | 'short' | 'gap' | 'rate' | 'moving';
/** an ok take carries the capture time (`lastT`) and the arrival time (`lastSeenAt`) of its NEWEST sample (D08 R59) and
 *  the capture time of its FIRST sample (`firstT`, D08 R63) */
export type SightTake = { ok: true; eye: Vec3; frames: number; spreadMm: number; spanMs: number; lastT: number; lastSeenAt: number; firstT: number } | { ok: false; reason: SightRefusal; frames: number };
/** the refusal note after a tap (R25-D / R30 texts; D07 R40 adds the real cause for a too-slow tracker) */
export const HOLD_NOTE: Record<SightRefusal, string> = {
  stale: '追蹤中斷咗，請望住手機再試一次。',
  gap: '追蹤中斷咗，請望住手機再試一次。',
  moving: '請對準之後停定唔郁，再撳「已經係直線」。',
  short: '請對準之後停一停（大約半秒），再撳「已經係直線」。',
  rate: '追蹤太慢（每秒少於約 10 格），請改善光線或者關閉其他 app，再試。',
};
/** D07 R40: the live hint while STEP 4 waits for the tap (the same gate the tap uses) */
export const HOLD_HINT: Record<'ok' | SightRefusal, string> = {
  // D07 R40B (§12.5): the gate measures STABILITY only — the alignment is the user's own judgement
  ok: '✓ 追蹤穩定。請確認光線經過摺痕時仍然係一條直線，然後撳「已經係直線」。',
  short: '對準之後停定唔郁半秒…',
  moving: '對準之後停定唔郁半秒…',
  stale: '追蹤中斷咗，請望住手機。',
  gap: '追蹤中斷咗，請望住手機。',
  rate: HOLD_NOTE.rate,
};
export class SightSampler {
  /** accepted samples in capture order (the rate history: kept across targets and tracking losses) */
  private buf: { t: number; frameTs: number; eye: readonly number[]; seenAt: number }[] = [];
  /** arrival time from which samples count for the hold (the target appeared / the last tracking loss) */
  private since = 0;
  /** D08 review 4 R63 (spec §10.2): the FRAME-TIME boundary of the last (re)start — a sample counts for the hold only when
   *  its frame time is at or after it (exact for 'captureTime'; for the fallback sources the same-clock presentation /
   *  callback time). Frames captured before a retry but arriving after it never enter the window. */
  private sinceT = -Infinity;
  private lastFrame = -Infinity;
  private lastT = -Infinity;
  private source: string | null = null;
  /** arrival time of the first sample of the current time base (a reset run is young, not slow) */
  private runFrom = -Infinity;
  /** a new target is shown (or an alignment was accepted, or the target is retried): only frames that arrive later AND
   *  were captured at or after `now` count for the hold (R25-D, D08 R63); the rate history stays */
  restart(now: number): void {
    this.since = now;
    this.sinceT = now;
  }
  /** the first index of the hold samples: arrived after `since` and framed at or after `sinceT` (take / progress alike) */
  private holdStart(): number {
    let h0 = this.buf.length;
    while (h0 > 0 && this.buf[h0 - 1].seenAt >= this.since && this.buf[h0 - 1].t >= this.sinceT) h0--;
    return h0;
  }
  /** tracking lost / not live: the hold restarts after the re-acquisition (no held or blended eye); the rate history
   *  stays (intervals across the loss are gaps and are never counted) */
  lost(now: number): void {
    this.since = now;
  }
  /** D07 R40A: another camera / stream — the rate history starts again */
  resetRate(): void {
    this.buf = [];
    this.lastT = -Infinity;
    this.source = null;
    this.runFrom = Infinity; // set by the next sample
  }
  /** one sample per NEW camera frame (D07 R40A time rules, spec §12.4) */
  push(s: SightSample): void {
    const seen = s.seenAt ?? s.t;
    // a new time base — another capture-time source, or a jump back of more than one gap: earlier samples are dropped
    const src = s.source ?? '';
    if ((this.source !== null && src !== this.source) || s.t < this.lastT - HOLD_GAP_MS) {
      this.buf = [];
      this.lastT = -Infinity;
      this.lastFrame = -Infinity;
      this.runFrom = seen;
    }
    this.source = src;
    if (this.runFrom === Infinity) this.runFrom = seen;
    // a capture time later than its arrival, or a frame delivered more than FRESH_MS after its capture, is no evidence of
    // where the eye is now: not used
    if (!(s.t <= seen) || seen - s.t > FRESH_MS) return;
    // the same frame again, or an out-of-order / late frame: ignored
    if (!(s.frameTs > this.lastFrame) || !(s.t > this.lastT)) return;
    this.lastFrame = s.frameTs;
    this.lastT = s.t;
    this.buf.push({ t: s.t, frameTs: s.frameTs, eye: s.eye, seenAt: seen });
    const keep = Math.max(RATE_WINDOW_MS, 2 * HOLD_MS);
    while (this.buf.length && this.buf[0].t < s.t - keep) this.buf.shift();
  }
  /**
   * D07 R40A: the newest continuous run (no gap > HOLD_GAP_MS) inside the last RATE_WINDOW_MS of capture time is
   * PROVABLY slower than RATE_MIN_HZ given ±RATE_JITTER_MS capture jitter: (span − 2·jitter) / Σk > 1000 / RATE_MIN_HZ,
   * kᵢ = max(1, round(Δᵢ / median Δ)) — a dropped frame counts as the frames it replaced.
   */
  private provablySlow(): boolean {
    const b = this.buf;
    const last = b[b.length - 1];
    let i = b.length - 1;
    while (i > 0 && b[i].t - b[i - 1].t <= HOLD_GAP_MS && b[i - 1].t >= last.t - RATE_WINDOW_MS) i--;
    if (b.length - i < 3) return false;
    const d: number[] = [];
    for (let j = i + 1; j < b.length; j++) d.push(b[j].t - b[j - 1].t);
    const med = [...d].sort((p, q) => p - q)[d.length >> 1];
    const k = d.reduce((a, x) => a + Math.max(1, Math.round(x / med)), 0);
    return (last.t - b[i].t - 2 * RATE_JITTER_MS) / k > 1000 / RATE_MIN_HZ;
  }
  /**
   * D08 §2.2: DISPLAY ONLY (the progress ring) — how far the current steady hold is, 0 … 1: the newest run of samples
   * after the target appeared / the last loss whose alignment residual stays within HOLD_SPREAD_M, as a fraction of
   * HOLD_SPAN_MS (and of HOLD_MS since the target appeared). take() alone decides.
   */
  progress(now: number, plane?: { a: number; k: number } | null): number {
    const buf = this.buf.slice(this.holdStart());
    const last = buf[buf.length - 1];
    if (!last) return 0; // display only: one late frame does not empty the ring (take() still requires freshness)
    const r = (x: { eye: readonly number[] }) => (plane ? x.eye[0] - (plane.a + plane.k * x.eye[1]) : x.eye[0]);
    let lo = r(last), hi = lo, i = buf.length - 1;
    while (i > 0 && buf[i].t - buf[i - 1].t <= HOLD_GAP_MS) {
      const v = r(buf[i - 1]);
      if (Math.max(hi, v) - Math.min(lo, v) > HOLD_SPREAD_M) break;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      i--;
    }
    return Math.max(0, Math.min(1, (last.t - buf[i].t) / HOLD_SPAN_MS, (now - this.since) / HOLD_MS));
  }
  /** D08 §2.7 diagnostics: the mean capture rate (Hz) of the newest continuous run inside RATE_WINDOW_MS; null = unknown */
  rateHz(): number | null {
    const b = this.buf;
    if (b.length < 3) return null;
    const last = b[b.length - 1];
    let i = b.length - 1;
    while (i > 0 && b[i].t - b[i - 1].t <= HOLD_GAP_MS && b[i - 1].t >= last.t - RATE_WINDOW_MS) i--;
    const n = b.length - 1 - i, span = last.t - b[i].t;
    return n >= 2 && span > 0 ? (n * 1000) / span : null;
  }
  /**
   * @param plane the shown target's sight plane x = a + k·y (sightPlane) — the residual the stability rule uses
   * D07 R40 / R40A (spec §11.3, §12.4): judged on the SAMPLES' capture times — the window is anchored on the newest
   * sample, so the verdict only changes when a new frame arrives or freshness runs out (no flicker between frames).
   */
  take(now: number, plane?: { a: number; k: number } | null): SightTake {
    const buf = this.buf.slice(this.holdStart());
    const last = buf[buf.length - 1];
    if (!last || now - last.seenAt > FRESH_MS) return { ok: false, reason: 'stale', frames: 0 };
    if (now - this.since < HOLD_MS) return { ok: false, reason: 'short', frames: buf.length };
    // anchored window [last.t − HOLD_MS, last.t] (capture time)
    let w0 = buf.length - 1;
    while (w0 > 0 && buf[w0 - 1].t >= last.t - HOLD_MS) w0--;
    for (let i = w0 + 1; i < buf.length; i++) if (buf[i].t - buf[i - 1].t > HOLD_GAP_MS) return { ok: false, reason: 'gap', frames: buf.length - w0 };
    // fewer than HOLD_MIN_FRAMES in a full window = the tracking is slower than supported (a window that still reaches
    // back before the target appeared / the last loss is only short)
    if (buf.length - w0 < HOLD_MIN_FRAMES) return { ok: false, reason: last.seenAt - HOLD_MS >= Math.max(this.since, this.runFrom) ? 'rate' : 'short', frames: buf.length - w0 };
    // D07 R40A: a sustained rate below the supported minimum (10 Hz target) is refused for what it is
    if (this.provablySlow()) return { ok: false, reason: 'rate', frames: buf.length - w0 };
    // evaluation set: the anchored window, extended back over the continuous run until it spans HOLD_SPAN_MS
    let e0 = w0;
    while (last.t - buf[e0].t < HOLD_SPAN_MS && e0 > 0 && buf[e0].t - buf[e0 - 1].t <= HOLD_GAP_MS) e0--;
    const win = buf.slice(e0);
    const spanMs = last.t - win[0].t;
    if (spanMs < HOLD_SPAN_MS) return { ok: false, reason: 'short', frames: win.length };
    const r = win.map((x) => (plane ? x.eye[0] - (plane.a + plane.k * x.eye[1]) : x.eye[0]));
    const spread = Math.max(...r) - Math.min(...r);
    if (spread > HOLD_SPREAD_M) return { ok: false, reason: 'moving', frames: win.length };
    const m = (i: number) => win.reduce((a, x) => a + x.eye[i], 0) / win.length;
    return { ok: true, eye: [m(0), m(1), m(2)], frames: win.length, spreadMm: spread * 1000, spanMs, lastT: last.t, lastSeenAt: last.seenAt, firstT: win[0].t };
  }
}

// ---- D08 (docs/DIRECTIVE_08_SPEC.md §2.1 – §2.3): ONE STEP 4 status, the kept sample, the movement check ----------
/** a stable sample stays usable this long after the hold (time to look down and tap) — assumption, device value 未確認 */
export const KEEP_MS = 1500;
/** a side target is confirmable only when the tracked eye moved at least this fraction of the expected displacement
 *  from the centre alignment (camera-model errors scale it by tens of %, never by 75 %) */
export const MOVE_MIN = 0.25;
/** after a side is recorded, a movement ratio outside this range is shown as a warning (never a verdict) */
export const MOVE_WARN = [0.6, 1.5] as const;
/** `move` / `wrong-way` longer than this offers the advanced calibration and the summary (no trap) */
export const STUCK_MS = 8000;
export const RECORDED_FLASH_MS = 1500;
export const REFUSAL_FLASH_MS = 2500;
export type SightStatusKind = 'lost' | 'rate' | 'move' | 'wrong-way' | 'tracking' | 'moving' | 'stable' | 'held' | 'realign';
export interface SightMove {
  /** moved / expected (1 = the whole expected displacement; negative = the other way) */
  ratio: number;
  movedMm: number;
  expectedMm: number;
}
/**
 * The lateral movement of an eye from the CENTRE alignment vs what the side target needs at that height (display
 * geometry only: the target's straight position minus the centre target's). A mount offset cancels (both are tracked).
 */
export function sightMove(eye: readonly number[], centreTracked: readonly number[], plane: { a: number; k: number }, centrePlane: { a: number; k: number }): SightMove {
  const y = eye[1];
  const E = plane.a + plane.k * y - (centrePlane.a + centrePlane.k * y);
  const D = eye[0] - centreTracked[0];
  return { ratio: Math.abs(E) > 1e-6 ? D / E : 0, movedMm: D * 1000, expectedMm: E * 1000 };
}
export interface MoveRef { side: SightTarget['side']; tracked: readonly number[]; plane: { a: number; k: number } }
export interface MoveCheck {
  /** 'short' = not (yet) away from every other recorded target by MOVE_MIN of the expected displacement — not
   *  confirmable; 'wrong' = moved since this target appeared, against the expected direction (a mirrored camera or the
   *  other side) — confirmable only with a live stable hold (the solve then decides), never from a kept sample */
  block: 'short' | 'wrong' | null;
  /** guidance only: which way and roughly how far (display geometry) */
  need: { dir: 'left' | 'right'; mm: number } | null;
  /** side targets: the movement from the centre alignment (diagnostics, the note after a side is recorded) */
  fromCentre: SightMove | null;
}
/**
 * R50 / R54: a target is confirmable only away from every OTHER recorded target (the centre for the left target; the
 * centre and the left for the right target; the kept ones in a partial retry) — so a person still standing where the
 * previous target was can never record it again for this one. Mount offsets cancel (tracked vs tracked).
 */
export function moveCheck(side: SightTarget['side'], eye: readonly number[], plane: { a: number; k: number }, refs: readonly MoveRef[], entry: readonly number[] | null): MoveCheck {
  const ms = refs.filter((r) => r.side !== side).map((r) => ({ r, m: sightMove(eye, r.tracked, plane, r.plane) }));
  if (!ms.length) return { block: null, need: null, fromCentre: null };
  const c = ms.find((x) => x.r.side === 'centre') ?? null;
  const short = ms.some((x) => Math.abs(x.m.ratio) < MOVE_MIN);
  const reversed = side !== 'centre' && !!c && c.m.ratio <= -MOVE_MIN;
  // a reversed reading counts as a wrong-way MOVE only if the eye moved that way after this target appeared
  const sinceEntry = reversed && entry && Math.abs(c!.m.expectedMm) > 1e-3 ? ((eye[0] - entry[0]) * 1000) / c!.m.expectedMm : 0;
  const block: MoveCheck['block'] = short ? 'short' : reversed ? (sinceEntry <= -MOVE_MIN ? 'wrong' : 'short') : null;
  // guidance from the centre (side targets) or from the other target still too close (the centre target)
  const g = side !== 'centre' && c ? c : ms.reduce((a, b) => (Math.abs(b.m.ratio) < Math.abs(a.m.ratio) ? b : a));
  const rem = g.m.expectedMm - g.m.movedMm;
  return { block, need: block ? { dir: rem < 0 ? 'left' : 'right', mm: Math.abs(rem) } : null, fromCentre: c?.m ?? null };
}
export interface KeptSample { take: Extract<SightTake, { ok: true }>; at: number; side: SightTarget['side']; bind: object; stream: number }
/** R51: a kept sample is used only for the SAME target, STEP 4 binding object (run, epoch, geometry) and stream, ≤ KEEP_MS */
export function keptUsable(k: KeptSample | null, now: number, side: SightTarget['side'], bind: object | null, stream: number): boolean {
  return !!k && !!bind && k.side === side && k.bind === bind && k.stream === stream && now >= k.at && now - k.at <= KEEP_MS;
}
/**
 * The ONE status of a STEP 4 target and whether 「已經係直線」 may be pressed (R50 / R51): confirmable = a stable hold
 * away from the other targets, or a usable kept sample. Stability is never called alignment (D07 R40B).
 */
export function sightStatus(i: { take: SightTake; kept: boolean; move: MoveCheck | null; tracking: boolean }): { kind: SightStatusKind; confirm: boolean } {
  const b = i.move?.block ?? null;
  if (i.take.ok && !b) return { kind: 'stable', confirm: true };
  if (i.take.ok && b === 'wrong') return { kind: 'wrong-way', confirm: true };
  if (i.kept) return { kind: 'held', confirm: true };
  // 搵唔到你個樣 only when the tracker has no face — a frame that is late (stale / gap) is still "tracking"
  if (!i.tracking) return { kind: 'lost', confirm: false };
  if (b === 'short') return { kind: 'move', confirm: false };
  if (b === 'wrong') return { kind: 'wrong-way', confirm: false };
  if (!i.take.ok && i.take.reason === 'rate') return { kind: 'rate', confirm: false };
  if (!i.take.ok && i.take.reason === 'moving') return { kind: 'moving', confirm: false };
  return { kind: 'tracking', confirm: false };
}

// ---- D08 review 1 R56 / R59 (spec §7.2): holds — which still head a confirmation may use --------------------------
/** a hold's later window means stay within this alignment residual / height of its first mean */
export const HOLD_R_TOL_M = 0.002;
export const HOLD_Y_TOL_M = 0.005;
type TakeOk = Extract<SightTake, { ok: true }>;
export interface SightHold {
  /** the hold's first window mean and its alignment residual */
  eye: Vec3;
  r0: number;
  /** the latest take inside the hold, and the arrival time of its newest NEW frame (R59: repeats never extend it) */
  take: TakeOk;
  lastSeenAt: number;
  /** reached from the last eligible hold by a downward, vertical, material move — looking down at the screen's edge */
  suspect: boolean;
  side: SightTarget['side'];
  bind: object;
  stream: number;
}
export type SightDecision = { ok: true; take: TakeOk; source: 'live' | 'kept'; ageMs: number } | { ok: false; reason: SightRefusal | 'not-moved' | 'realign' | 'adjusting' };
/**
 * R56 / R61 (spec §7.2, §8.2): consecutive eligible still takes form a HOLD. The TRUSTED ANCHOR is the target's first
 * eligible hold, or a later hold reached from the anchor by a move that is NOT downward-vertical (sideways, upward, back
 * to the anchor). Every hold and every sample a confirmation would use is measured against the anchor with the
 * CUMULATIVE displacement: downward (Δy ≤ −5 mm), vertical-dominant (|Δy| ≥ 2|Δx|) and material for this target
 * (|Δresidual| > 2σ) = SUSPECT (looking down) → re-align, nothing recorded. A downward-vertical move never moves the
 * anchor, so a slow descent cannot carry the reference down in sub-threshold steps (R61); the anchor is never frozen
 * either (it follows sideways / upward / returning moves), and a re-alignment at a lower height along the sight plane
 * brings the residual back and is eligible.
 */
export class SightHolds {
  cur: SightHold | null = null;
  anchor: SightHold | null = null;
  reset(): void {
    this.cur = null;
    this.anchor = null;
  }
  /** a downward, vertical, material change of an eye (window mean) from the anchor (R56 / R61) */
  private lookedDown(eye: readonly number[], plane: { a: number; k: number }, a: SightHold | null): boolean {
    if (!a) return false;
    const r = eye[0] - (plane.a + plane.k * eye[1]);
    const dy = eye[1] - a.eye[1], dx = eye[0] - a.eye[0];
    return dy <= -HOLD_Y_TOL_M && Math.abs(dy) >= 2 * Math.abs(dx) && Math.abs(r - a.r0) > HOLD_SPREAD_M;
  }
  private same(h: SightHold | null, ctx: { side: SightTarget['side']; bind: object; stream: number }): h is SightHold {
    return !!h && h.side === ctx.side && h.bind === ctx.bind && h.stream === ctx.stream;
  }
  /** one FULLY eligible still take of the shown target (stable, away from the other targets) */
  update(take: TakeOk, plane: { a: number; k: number }, ctx: { side: SightTarget['side']; bind: object; stream: number }): void {
    const e = take.eye, r = e[0] - (plane.a + plane.k * e[1]);
    const c = this.cur;
    if (this.same(c, ctx) && Math.abs(r - c.r0) <= HOLD_R_TOL_M && Math.abs(e[1] - c.eye[1]) <= HOLD_Y_TOL_M) {
      c.take = take;
      c.lastSeenAt = Math.max(c.lastSeenAt, take.lastSeenAt);
      return;
    }
    const a = this.same(this.anchor, ctx) ? this.anchor : null;
    const suspect = this.lookedDown(e, plane, a);
    this.cur = { eye: [e[0], e[1], e[2]], r0: r, take, lastSeenAt: take.lastSeenAt, suspect, side: ctx.side, bind: ctx.bind, stream: ctx.stream };
    // R61: only a move that is not downward-vertical moves the anchor (material or not)
    const dy = a ? e[1] - a.eye[1] : 0, dx = a ? e[0] - a.eye[0] : 0;
    const downVertical = !!a && dy < 0 && Math.abs(dy) >= 2 * Math.abs(dx);
    if (!a || !downVertical) this.anchor = this.cur;
  }
  /**
   * The sample a confirmation NOW would record (the same rule drives the button state, R51): a live eligible take of a
   * non-suspect hold; else the current hold's latest take while ≤ KEEP_MS old (counted from its newest NEW frame, R59)
   * and the eye has not moved SIDEWAYS from it by more than 2σ of residual (a downward move = looking down keeps it).
   */
  decide(now: number, live: SightTake, block: MoveCheck['block'] | null, eye: readonly number[] | null, plane: { a: number; k: number }, ctx: { side: SightTarget['side']; bind: object; stream: number }): SightDecision {
    if (live.ok && block === 'wrong') return { ok: true, take: live, source: 'live', ageMs: now - live.lastSeenAt };
    const c = this.same(this.cur, ctx) ? this.cur : null;
    const a = this.same(this.anchor, ctx) ? this.anchor : null;
    // R61: the SAMPLE itself is measured against the anchor too (a hold's latest take may have drifted inside the hold)
    if (live.ok && !block) return c?.suspect || this.lookedDown(live.eye, plane, a) ? { ok: false, reason: 'realign' } : { ok: true, take: live, source: 'live', ageMs: now - live.lastSeenAt };
    if (c && !c.suspect && this.lookedDown(c.take.eye, plane, a)) return { ok: false, reason: 'realign' };
    if (c && !c.suspect && now >= c.lastSeenAt && now - c.lastSeenAt <= KEEP_MS) {
      if (eye) {
        const r = eye[0] - (plane.a + plane.k * eye[1]);
        const dy = eye[1] - c.eye[1], dx = eye[0] - c.eye[0];
        if (Math.abs(r - c.r0) > HOLD_SPREAD_M && Math.abs(dy) < 2 * Math.abs(dx)) return { ok: false, reason: 'adjusting' };
      }
      return { ok: true, take: c.take, source: 'kept', ageMs: now - c.lastSeenAt };
    }
    if (c?.suspect) return { ok: false, reason: 'realign' };
    return { ok: false, reason: live.ok ? 'not-moved' : live.reason };
  }
}

// ---- D08 review 1 R57 / R60 (spec §7.2): ONE review plan — the reason, the main action and the buttons ---------------
export type ReviewAction = 'vc-use-basic' | 'vc-redo' | 'vc-pick-target' | 'vc-keep' | 'vc-retry-main' | 'vc-advanced' | 'vc-export' | 'vc-estimate' | 'vc-cancel';
export interface ReviewPlan { title: string; text: string; primary: ReviewAction; actions: ReviewAction[]; redo: SightTarget['side'][] }
const ZH: Record<SightTarget['side'], string> = { centre: '中間', left: '左邊', right: '右邊' };
const f1 = (x: number | undefined | null) => Math.abs(x ?? 0).toFixed(1);
/**
 * The result screen is decided ONCE from the final result: its text names only the actions in `actions`, and the screen
 * shows exactly those (R60). A regression-guard failure with an accurate centre never calls the centre wrong (R57).
 */
export function reviewPlan(r: VisualSolve, ctx: { hadValid: boolean; repeat: boolean; canEstimate: boolean; appHfovDeg: number }): ReviewPlan {
  const c = r.consistency, v = r.validation;
  const exitsActions: ReviewAction[] = ['vc-export', ...(ctx.hadValid ? (['vc-keep'] as ReviewAction[]) : [...(ctx.canEstimate ? (['vc-estimate'] as ReviewAction[]) : []), 'vc-cancel' as ReviewAction])];
  const tail = ctx.hadValid ? '原有設定會保留（「保留原有設定」）。' : ctx.canEstimate ? '亦可以先「用估算值繼續」（會標示為未校準）。' : '';
  if (r.outcome === 'basic' && c) {
    const hf = r.depth?.impliedHfovDeg;
    const why = `三個位置都記錄咗，中間位置已通過驗證。左右兩邊同鏡頭模型嘅預期差 ${f1(c.bLeftMm - c.bRightMm)} 毫米（精確校準容許 ${f1(c.tolLRMm)} 毫米）：可能係左右停嘅位置有少少偏差，亦可能係鏡頭視角同預設唔同${hf ? `——如果係鏡頭視角引起，相當於約 ${Math.round(hf)}°（條件式估算，唔係量度值；預設 ${Math.round(ctx.appHfovDeg)}°）` : ''}。`;
    const next = ctx.hadValid ? '原有設定會保留；如果想用今次結果，撳「改用基本校準」；亦可以「重新確認左右」、「揀位置重做」或者「由頭再做」。' : '可以「使用基本校準」繼續（會標示為「基本」）；或者「重新確認左右」、「揀位置重做」、「由頭再做」。';
    return { title: '基本校準可用', text: why + next, primary: ctx.hadValid ? 'vc-keep' : 'vc-use-basic', actions: ['vc-use-basic', 'vc-redo', 'vc-pick-target', 'vc-retry-main', ...exitsActions], redo: ['left', 'right'] };
  }
  if (r.outcome !== 'rejected' && r.outcome !== 'insufficient') return { title: '未能確認', text: `量度唔完整，請「由頭再做」。${tail}`, primary: 'vc-retry-main', actions: ['vc-retry-main', 'vc-advanced', ...exitsActions], redo: [] };
  if (r.code === 'offset') return { title: '未能完成交叉驗證', text: `鏡頭位置同預計差 ${f1(r.b * 1000)} 毫米（上限 ${B_MAX_M * 1000} 毫米），可能揀錯咗鏡頭位置。建議用「進階校準」，或者「由頭再做」。${tail}`, primary: 'vc-advanced', actions: ['vc-advanced', 'vc-retry-main', ...exitsActions], redo: [] };
  if (r.code === 'implausible' || r.code === 'insufficient' || !c) return { title: '未能確認', text: `量度唔完整，請「由頭再做」。${tail}`, primary: 'vc-retry-main', actions: ['vc-retry-main', 'vc-advanced', ...exitsActions], redo: [] };
  // the real reason, with its numbers
  let reason: string;
  if (r.code === 'centre' && v) {
    const accurate = Math.abs(v.residCurrentMm) <= AIM_SIGMA_M * 1000;
    reason = v.absPass === false
      ? `用左右計出嚟嘅修正之後，中間仍然差 ${f1(v.residChosenMm)} 毫米（上限 ${VALIDATE_TOL_M * 1000} 毫米）。`
      : `左右計出嚟嘅修正會令中間由 ${f1(v.residCurrentMm)} 毫米變成 ${f1(v.residChosenMm)} 毫米（最多只可以差多 ${AIM_SIGMA_M * 1000} 毫米）${accurate ? '；中間本身同現有設定一致' : ''}。`;
  } else reason = `左右兩邊未能交叉驗證：左右相距 ${(Math.abs(c.spanTrackedMm) / 10).toFixed(1)} 厘米，按畫面幾何預期大約 ${(Math.abs(c.spanExpectedMm) / 10).toFixed(1)} 厘米（差 ${f1(c.bLeftMm - c.bRightMm)} 毫米，容許 ${f1(c.tolLRMm)} 毫米）。`;
  if (ctx.repeat) return { title: '未能完成交叉驗證', text: `同一個問題再出現咗：${reason}建議「由頭再做」三個位置，或者用「進階校準」；亦可以「揀位置重做」。${tail}`, primary: 'vc-retry-main', actions: ['vc-retry-main', 'vc-pick-target', 'vc-advanced', ...exitsActions], redo: [] };
  const redo = r.redo?.length ? r.redo : (['left', 'right'] as SightTarget['side'][]);
  const named = redo.length === 1 ? redo[0] : null;
  const who = named === 'centre' ? '中間同左右唔一致（左右之間一致）。' : named ? `${ZH[named]}同其餘兩個位置唔一致（其餘兩個之間一致）。` : '分唔到係邊個位置出問題。';
  const next = named ? `只需要「重新確認${ZH[named]}」（其餘位置會保留）；亦可以「揀位置重做」或者「由頭再做」。` : '建議「重新確認左右」（中間會保留）；亦可以「揀位置重做」或者「由頭再做」。';
  return { title: '未能完成交叉驗證', text: reason + who + next + tail, primary: 'vc-redo', actions: ['vc-redo', 'vc-pick-target', 'vc-retry-main', 'vc-advanced', ...exitsActions], redo };
}

// ---- §C12 R26: the projection geometry STEP 4 samples belong to --------------------------------------------------
/** a geometry change that moves a target's straight position or the camera by more than σ / 2 drops the samples */
export const GEOMETRY_TOL_M = AIM_SIGMA_M / 2;
export interface SightGeometry { cam: number[]; xs: number[] }
/** the three targets' straight positions at the nominal eye height + the camera position (app layout only) */
export function sightGeometry(L: { stageAnchor: readonly number[]; dual: { lower: { pa: readonly number[]; pc: readonly number[] } } | null; planes: readonly Pick<RenderPlane, 'plane'>[]; camera: { position: readonly number[] } }): SightGeometry {
  const xs = (['centre', 'left', 'right'] as const).map((side) => {
    const t = sightTargetFor(L, side);
    const p = sightPlane(t, L.planes);
    return p ? p.a + p.k * t.nominal[1] : NaN;
  });
  return { cam: [...L.camera.position], xs };
}
export function geometryDriftM(a: SightGeometry, b: SightGeometry): number {
  const d = [Math.hypot(a.cam[0] - b.cam[0], a.cam[1] - b.cam[1], a.cam[2] - b.cam[2]), ...a.xs.map((x, i) => Math.abs(x - b.xs[i]))];
  return d.some((x) => !Number.isFinite(x)) ? Infinity : Math.max(...d);
}

/**
 * The ONE write path of a STEP 4 result (production vcalFinish and the tests): applied → IPD + mount correction and
 * the calibrated flags; unchanged → the flags only (the current values passed every alignment and the held-out check);
 * anything else writes nothing (R20: a rejected result never marks anything calibrated).
 */
export function writeVisual(store: { update(p: { ipdMm: number }): void; updateCamera(role: never, p: Record<string, unknown>, mark: boolean): void }, role: string, r: VisualSolve, axisVersion: number, centreBasisWmm: number, opts: { acceptBasic?: boolean } = {}): boolean {
  // D08 §2.5: a basic result is written only after the person chose it (使用基本校準 / 改用基本校準), labelled basic
  const basic = r.outcome === 'basic' && opts.acceptBasic === true;
  if (r.outcome !== 'applied' && r.outcome !== 'unchanged' && !basic) return false;
  if (r.update) store.update({ ipdMm: r.update.ipdMm });
  store.updateCamera(role as never, { ...(r.update ? { xCorrectionMm: r.update.xCorrectionMm } : {}), axisCalibrated: true, axisVersion, directionConfirmed: true, centreCalibrated: true, centreBasisWmm, calibrationLevel: basic ? 'basic' : null }, false);
  return true;
}

// ---- D07 R36: the stored visual-calibration diagnostic record — summary only (docs/DIRECTIVE_07_SPEC.md §4.5 / §6) ----
export const VISUAL_RECORD_VERSION = 3;
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const fin = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const str = (x: unknown): string | null => (typeof x === 'string' ? x.slice(0, 200) : null);
/** numbers of an object, one level (consistency / check residuals) */
const nums = (o: unknown): Obj | null => (isObj(o) ? Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'number' || typeof v === 'boolean').map(([k, v]) => [k, typeof v === 'number' ? fin(v) : v])) : null);
/**
 * The ONE shape that is stored: result, confidence, step confidences, plane key, reset reasons, the solver summary and
 * per alignment { side, role, residualMm, hold }. Never deviceIds, raw eye mid-points, IPD readings, filtered eye
 * positions or stream numbers. Accepts the current in-memory form or any older record (migration); null = unusable.
 */
export function migrateVisualRecord(raw: unknown): Obj | null {
  if (!isObj(raw)) return null;
  const solve = isObj(raw.solve) ? raw.solve : null;
  const recs = Array.isArray(raw.records) ? raw.records : [];
  return {
    version: VISUAL_RECORD_VERSION,
    key: str(raw.key),
    result: str(raw.result),
    confidence: str(raw.confidence),
    steps: isObj(raw.steps) ? Object.fromEntries(Object.entries(raw.steps).map(([k, v]) => [k, str(v)])) : null,
    resets: Array.isArray(raw.resets) ? raw.resets.filter((x): x is string => typeof x === 'string').slice(0, 20) : [],
    solve: solve && {
      outcome: str(solve.outcome), code: str(solve.code), consistency: nums(solve.consistency), offsetMm: fin(solve.offsetMm), sdOffsetMm: fin(solve.sdOffsetMm),
      check: nums(solve.check), fitScale: fin(solve.fitScale), sdScale: fin(solve.sdScale), reason: str(solve.reason),
      ...(isObj(solve.depth) ? { depth: nums(solve.depth) } : {}),
    },
    records: recs.filter(isObj).slice(0, 12).map((r) => ({
      side: str(r.side), role: str(r.role), at: fin(r.at), residualMm: fin(r.residualMm),
      hold: isObj(r.hold) ? { frames: fin(r.hold.frames), spreadMm: fin(r.hold.spreadMm), ...(fin(r.hold.spanMs) !== null ? { spanMs: fin(r.hold.spanMs) } : {}), ...(fin(r.hold.keptAgeMs) !== null ? { keptAgeMs: fin(r.hold.keptAgeMs) } : {}) } : null,
      ...(fin(r.moveRatio) !== null ? { moveRatio: fin(r.moveRatio) } : {}),
    })),
    at: fin(raw.at),
  };
}

// ---- D08 §2.7: the exportable calibration summary — an ALLOW-LIST of counts, residuals and parameters (R36) --------
export const SUMMARY_VERSION = 1;
const strs = (a: unknown, n = 40): string[] => (Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string').slice(0, n).map((x) => x.slice(0, 80)) : []);
const SUMMARY_PARAMS = ['hfovDeg', 'depthScale', 'xCorrectionMm', 'xGain', 'mirrorX', 'rotation', 'mount', 'ipdMm', 'hingeDeg', 'hingeMode', 'cameraSide', 'insetMm', 'fromFoldMm', 'viewportW', 'viewportH', 'profile', 'calibrationLevel'] as const;
const SUMMARY_TOLS = ['aimSigmaMm', 'validateMm', 'offsetMaxMm', 'moveWarn'] as const;
const pickOf = (o: unknown, keys: readonly string[]): Obj | null => (isObj(o) ? Object.fromEntries(keys.filter((k) => k in o).map((k) => {
  const v = o[k];
  return [k, typeof v === 'number' ? fin(v) : typeof v === 'boolean' ? v : typeof v === 'string' ? v.slice(0, 40) : Array.isArray(v) ? v.filter((x) => typeof x === 'number').slice(0, 4) : null];
})) : null);
/**
 * Only these fields leave the app: build, time, stage, camera role (never its deviceId), per target the attempts,
 * refusal counts, hold quality, kept-sample age and movement ratio, the solves (outcome / code / reason / offset /
 * residuals / depth-model reading / retry targets), tracking rates, parameters and tolerances. No image, landmark,
 * eye position or sequence can pass: anything not named here is dropped.
 */
export function calibrationSummary(i: Obj): Obj {
  const sol = isObj(i.solve) ? i.solve : null;
  return {
    kind: 'spatial-calibration-summary',
    version: SUMMARY_VERSION,
    build: str(i.build), at: str(i.at), stage: str(i.stage), step: str(i.step), role: str(i.role),
    targets: (Array.isArray(i.targets) ? i.targets : []).filter(isObj).slice(0, 3).map((t) => ({
      side: str(t.side), recordedNow: t.recordedNow === true, attempts: fin(t.attempts), recorded: fin(t.recorded),
      refusals: nums(t.refusals), hold: nums(t.hold), keptAgeMs: fin(t.keptAgeMs), moveRatio: fin(t.moveRatio), retries: fin(t.retries),
    })),
    solves: strs(i.solves), resets: strs(i.resets), partialTries: fin(i.partialTries),
    solve: sol && { outcome: str(sol.outcome), code: str(sol.code), reason: str(sol.reason), offsetMm: fin(sol.offsetMm), consistency: nums(sol.consistency), check: nums(sol.check), depth: nums(sol.depth), redo: strs(sol.redo, 3) },
    trackingHz: fin(i.trackingHz), trackerHz: fin(i.trackerHz), trackingStatus: str(i.trackingStatus), timeSource: str(i.timeSource),
    params: pickOf(i.params, SUMMARY_PARAMS),
    tolerances: pickOf(i.tolerances, SUMMARY_TOLS),
  };
}
