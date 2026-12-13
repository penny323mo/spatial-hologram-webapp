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

export type VisualCode = 'ok' | 'insufficient' | 'mirrored' | 'span' | 'offset' | 'centre' | 'implausible';
export interface VisualSolve {
  /** applied: a significant change passed every check · unchanged: the current setting agrees with every alignment
   *  within the tolerance · rejected: a check failed (nothing is changed) · mirrored: the tracked motion runs against
   *  the person's · insufficient: too few alignments */
  outcome: 'applied' | 'unchanged' | 'rejected' | 'mirrored' | 'insufficient';
  /** why (§C12: each rejection reason has its own message) */
  code: VisualCode;
  s: number;
  b: number;
  sdS: number | null;
  sdB: number | null;
  /** IPD: always the estimate (§C11.4 — STEP 4 cannot check a distance change) */
  ipd: 'measured' | 'estimate';
  full: ScaleFit | null;
  validation: { residCurrentMm: number; residChosenMm: number; pass: boolean } | null;
  /** §C12 R25: every alignment against its OWN geometric expectation (mm) */
  consistency: { bLeftMm: number; bRightMm: number; residLeftMm: number; residRightMm: number; tolLRMm: number; spanTrackedMm: number; spanExpectedMm: number } | null;
  update: { ipdMm: number; xCorrectionMm: number } | null;
  reason: string;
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
export function solveVisual(fitObs: readonly SightObs[], check: SightObs | null, cam: readonly number[], current: { ipdMm: number; xCorrectionMm: number }): VisualSolve {
  const none = (outcome: VisualSolve['outcome'], code: VisualCode, reason: string, extra: Partial<VisualSolve> = {}): VisualSolve => ({ outcome, code, s: 1, b: 0, sdS: null, sdB: null, ipd: 'estimate', full: null, validation: null, consistency: null, update: null, reason, ...extra });
  if (fitObs.length < 2 || !check) return none('insufficient', 'insufficient', 'need left, right and the centre check');
  const [left, right] = [fitObs[0], fitObs[fitObs.length - 1]];
  if (![...fitObs, check].every((o) => o.tracked.every(Number.isFinite) && o.tracked[2] > 0)) return none('rejected', 'implausible', 'an alignment without a usable eye position');
  // per alignment (s = 1): b_i = tracked.x − expected.x
  const bOf = (o: SightObs) => o.tracked[0] - expectedX(o);
  const bL = bOf(left), bR = bOf(right);
  const cOf = (o: SightObs) => cam[0] - o.plane.a - o.plane.k * cam[1];
  const tolLR = SIGNIFICANCE_K * AIM_SIGMA_M * Math.SQRT2 + IPD_REL_TOL * Math.abs(cOf(left) - cOf(right));
  const spanT = right.tracked[0] - left.tracked[0], spanE = expectedX(right) - expectedX(left);
  const consistency = { bLeftMm: bL * 1000, bRightMm: bR * 1000, residLeftMm: ((bL - bR) / 2) * 1000, residRightMm: ((bR - bL) / 2) * 1000, tolLRMm: tolLR * 1000, spanTrackedMm: spanT * 1000, spanExpectedMm: spanE * 1000 };
  const full = fitScaleOffset(fitObs, cam);
  // a clearly reversed motion (at least half the expected span the wrong way) = mirrored; a person who did not move
  // (or moved the wrong amount) is not a mirrored camera → 'span' below
  if (spanT <= -0.5 * Math.abs(spanE)) return none('mirrored', 'mirrored', 'tracked motion against the person\'s', { full, consistency });
  if (Math.abs(bL - bR) > tolLR) return none('rejected', 'span', `left / right disagree by ${(Math.abs(bL - bR) * 1000).toFixed(1)} mm (tolerance ${(tolLR * 1000).toFixed(1)} mm)`, { full, consistency });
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
  let b = (bL + bR) / 2;
  const sdB = AIM_SIGMA_M / Math.sqrt(fitObs.length);
  if (Math.abs(b) > B_MAX_M) return none('rejected', 'offset', `offset ${(b * 1000).toFixed(1)} mm beyond ${B_MAX_M * 1000} mm`, { full, consistency });
  const bSig = Math.abs(b) > SIGNIFICANCE_K * sdB;
  if (!bSig) b = 0;
  const rc = sightResidual(check, cam, 1, 0), rn = sightResidual(check, cam, s, b);
  const pass = Math.abs(rn) <= VALIDATE_TOL_M && Math.abs(rn) <= Math.abs(rc) + AIM_SIGMA_M;
  const validation = { residCurrentMm: rc * 1000, residChosenMm: rn * 1000, pass };
  const base = { s, b, sdS, sdB, ipd: 'estimate' as VisualSolve['ipd'], full, validation, consistency };
  if (!pass) return { ...base, outcome: 'rejected', code: 'centre', update: null, reason: `centre check ${(rn * 1000).toFixed(1)} mm (current ${(rc * 1000).toFixed(1)} mm)` };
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
export type SightTake = { ok: true; eye: Vec3; frames: number; spreadMm: number; spanMs: number } | { ok: false; reason: SightRefusal; frames: number };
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
  private lastFrame = -Infinity;
  private lastT = -Infinity;
  private source: string | null = null;
  /** arrival time of the first sample of the current time base (a reset run is young, not slow) */
  private runFrom = -Infinity;
  /** a new target is shown (or an alignment was accepted): only frames that arrive later count for the hold */
  restart(now: number): void {
    this.since = now;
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
   * @param plane the shown target's sight plane x = a + k·y (sightPlane) — the residual the stability rule uses
   * D07 R40 / R40A (spec §11.3, §12.4): judged on the SAMPLES' capture times — the window is anchored on the newest
   * sample, so the verdict only changes when a new frame arrives or freshness runs out (no flicker between frames).
   */
  take(now: number, plane?: { a: number; k: number } | null): SightTake {
    let h0 = this.buf.length;
    while (h0 > 0 && this.buf[h0 - 1].seenAt >= this.since) h0--;
    const buf = this.buf.slice(h0);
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
    return { ok: true, eye: [m(0), m(1), m(2)], frames: win.length, spreadMm: spread * 1000, spanMs };
  }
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
export function writeVisual(store: { update(p: { ipdMm: number }): void; updateCamera(role: never, p: Record<string, unknown>, mark: boolean): void }, role: string, r: VisualSolve, axisVersion: number, centreBasisWmm: number): boolean {
  if (r.outcome !== 'applied' && r.outcome !== 'unchanged') return false;
  if (r.update) store.update({ ipdMm: r.update.ipdMm });
  store.updateCamera(role as never, { ...(r.update ? { xCorrectionMm: r.update.xCorrectionMm } : {}), axisCalibrated: true, axisVersion, directionConfirmed: true, centreCalibrated: true, centreBasisWmm }, false);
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
    },
    records: recs.filter(isObj).slice(0, 12).map((r) => ({
      side: str(r.side), role: str(r.role), at: fin(r.at), residualMm: fin(r.residualMm),
      hold: isObj(r.hold) ? { frames: fin(r.hold.frames), spreadMm: fin(r.hold.spreadMm), ...(fin(r.hold.spanMs) !== null ? { spanMs: fin(r.hold.spanMs) } : {}) } : null,
    })),
    at: fin(raw.at),
  };
}
