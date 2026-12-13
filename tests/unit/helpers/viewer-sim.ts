/**
 * T1-R09 … R11 deterministic viewer simulation (test helper, no app code).
 *
 * ground-truth eye (trajectory) → INDEPENDENT physical camera model (same as screen-centred-chain.test.ts:
 * panel width, lens inset, distance from the crease, hinge angle, true HFOV, non-mirrored front camera)
 * → raw iris landmarks (+ optional pixel noise, head yaw) → the EXISTING estimator → camera-to-world →
 * the EXISTING filter (estimated → filtered eye) → render eye at the render frame → the image the app
 * draws (Kooima, both planes) → seen from the TRUE eye at display time (independent observer).
 */
import { defaultCalibration, type Calibration } from '../../../src/calibration/calibration';
import { cameraToWorld, computeLayout, type SpatialLayout } from '../../../src/core/geometry/layout';
import { generalizedPerspective, projectToScreenUV } from '../../../src/core/math/kooima';
import { estimateEye, type Landmark2D } from '../../../src/tracking/head-estimator';
import { PANEL_MM } from '../../../src/device/physical-viewport';
import { TrackGate } from '../../../src/tracking/track-gate';

export type V = [number, number, number];
export const TRUE = { widthMm: PANEL_MM.w, insetMm: 6, fromFoldMm: 18, hfovDeg: 62, ipdM: 0.063 };
const VIEW = { W: 669, H: 951 };
export const RAW = { w: 1280, h: 960 };
const NOMINAL = TRUE.widthMm / VIEW.W;

export interface Truth {
  side: 'left' | 'right';
  hingeDeg: number;
}

/** independent physical camera pose on the UPPER panel (fold line at y = 0, z = 0) */
function trueCamera(side: 'left' | 'right', hingeDeg: number) {
  const t = (hingeDeg * Math.PI) / 180;
  const up: V = [0, Math.sin(t), Math.cos(t)];
  const out: V = [0, -Math.cos(t), Math.sin(t)];
  const x = ((side === 'left' ? -1 : 1) * (TRUE.widthMm / 2 - TRUE.insetMm)) / 1000;
  const s = TRUE.fromFoldMm / 1000;
  return { pos: [x, up[1] * s, up[2] * s] as V, right: [1, 0, 0] as V, up, out };
}

/** deterministic Gaussian noise */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  const u = () => ((s = (s * 1664525 + 1013904223) >>> 0) + 0.5) / 4294967296;
  return () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
}

/**
 * raw landmarks for an eye midpoint; the head faces `lookAt` (world) — its yaw rotates the iris baseline.
 * Returns the landmarks and the head yaw IN CAMERA SPACE (what the face transform reports).
 */
export function observe(eye: V, truth: Truth, opts: { lookAt?: V; noisePx?: number; gauss?: () => number; ipdM?: number; res?: { w: number; h: number }; trueHfovDeg?: number } = {}) {
  const c = trueCamera(truth.side, truth.hingeDeg);
  const R = opts.res ?? RAW;
  // D08 R53: the REAL camera's field of view may differ from the app's assumption (independent parameters)
  const f = R.w / 2 / Math.tan(((opts.trueHfovDeg ?? TRUE.hfovDeg) * Math.PI) / 360);
  const ipd = opts.ipdM ?? TRUE.ipdM;
  // head yaw about world Y: the face normal points from the eye to lookAt (default: straight at −Z)
  const look = opts.lookAt ?? [eye[0], eye[1], eye[2] - 1];
  const fwd = [look[0] - eye[0], 0, look[2] - eye[2]];
  const n = Math.hypot(fwd[0], fwd[2]);
  const yawW = Math.atan2(fwd[0] / n, -fwd[2] / n); // 0 = facing −Z
  const half: V = [(Math.cos(yawW) * ipd) / 2, 0, (Math.sin(yawW) * ipd) / 2];
  const proj = (p: V) => {
    const d = [p[0] - c.pos[0], p[1] - c.pos[1], p[2] - c.pos[2]];
    const X = d[0] * c.right[0] + d[1] * c.right[1] + d[2] * c.right[2];
    const Y = d[0] * c.up[0] + d[1] * c.up[1] + d[2] * c.up[2];
    const Z = d[0] * c.out[0] + d[1] * c.out[1] + d[2] * c.out[2];
    const g = opts.gauss;
    const nx = g ? g() * (opts.noisePx ?? 0) : 0;
    const ny = g ? g() * (opts.noisePx ?? 0) : 0;
    return { x: (R.w / 2 - (f * X) / Z + nx) / R.w, y: (R.h / 2 - (f * Y) / Z + ny) / R.h };
  };
  const lms: Landmark2D[] = new Array(478).fill(0).map(() => ({ x: 0.5, y: 0.5 }));
  lms[468] = proj([eye[0] + half[0], eye[1], eye[2] + half[2]]);
  lms[473] = proj([eye[0] - half[0], eye[1], eye[2] - half[2]]);
  // head yaw in camera space: the face normal (−fwd in world) expressed in the camera frame
  const nW: V = [-fwd[0] / n, 0, -fwd[2] / n];
  const nX = nW[0] * c.right[0] + nW[1] * c.right[1] + nW[2] * c.right[2];
  const nZ = nW[0] * c.out[0] + nW[1] * c.out[1] + nW[2] * c.out[2];
  return { lms, yawCam: Math.atan2(nX, nZ) };
}

export interface CalErr {
  hingeErrDeg?: number;
  /** horizontal camera-space scale error (e.g. HFOV) as a fraction, +0.1 = reads 10 % wide */
  hfovErrDeg?: number;
  ipdErrM?: number;
  insetErrMm?: number;
  fromFoldErrMm?: number;
  /** physical screen size error (mm per CSS px) as a fraction */
  scaleErr?: number;
  /** lateral (camera X) scale error of the eye estimate as a fraction, +0.1 = reads 10 % wide */
  xScale?: number;
}

export function calFor(truth: Truth, e: CalErr = {}): Calibration {
  const c = defaultCalibration('iphone-duo-inner');
  return {
    ...c,
    deviceProfile: 'iphone-duo-inner',
    displayMode: 'dual',
    mmPerCssPx: NOMINAL * (1 + (e.scaleErr ?? 0)),
    cameraSideWhenUp: truth.side,
    cameraPanelMode: 'upper',
    cameraEdgeInsetMm: TRUE.insetMm + (e.insetErrMm ?? 0),
    cameraFromFoldMm: TRUE.fromFoldMm + (e.fromFoldErrMm ?? 0),
    hingeGapMm: 0,
    bendRadiusMm: 0,
    foldYCss: null,
    ipdMm: (TRUE.ipdM + (e.ipdErrM ?? 0)) * 1000,
    cameraProfiles: { ...c.cameraProfiles, inner: { ...c.cameraProfiles.inner, mount: 'model', rotation: 0, mirrorX: true, hfovDeg: TRUE.hfovDeg + (e.hfovErrDeg ?? 0), xCorrectionMm: 0, depthScale: 1, k1: 0, pitchDeg: 0 } },
  };
}

/** the layout the APP builds (its own belief: possibly wrong hinge / scale), and the TRUE physical layout */
export function layouts(truth: Truth, e: CalErr = {}) {
  const app = computeLayout(calFor(truth, e), { viewportW: VIEW.W, viewportH: VIEW.H, segments: [], estimatedFoldY: VIEW.H / 2, hingeAngleDeg: truth.hingeDeg + (e.hingeErrDeg ?? 0), cameraRole: 'inner' });
  const phys = computeLayout(calFor(truth), { viewportW: VIEW.W, viewportH: VIEW.H, segments: [], estimatedFoldY: VIEW.H / 2, hingeAngleDeg: truth.hingeDeg, cameraRole: 'inner' });
  return { app, phys };
}

/** estimated eye (world, app layout) for a true eye — the existing estimator + camera-to-world */
export function estimate(appLayout: SpatialLayout, eye: V, truth: Truth, e: CalErr = {}, opts: { lookAt?: V; noisePx?: number; gauss?: () => number; useYaw?: boolean; res?: { w: number; h: number }; trueHfovDeg?: number; trueIpdM?: number } = {}): V {
  const o = observe(eye, truth, { ...opts, ipdM: opts.trueIpdM ?? TRUE.ipdM });
  const R = opts.res ?? RAW;
  const est = estimateEye(o.lms, R.w, R.h, { hfovDeg: TRUE.hfovDeg + (e.hfovErrDeg ?? 0), ipdM: TRUE.ipdM + (e.ipdErrM ?? 0), depthScale: 1, mirrorX: true, rotationDeg: 0 }, opts.useYaw === false ? 0 : o.yawCam);
  const p = est!.position;
  return cameraToWorld(appLayout, [p[0] * (1 + (e.xScale ?? 0)), p[1], p[2]]) as V;
}

// ---- what the observer sees -------------------------------------------------------------------------

/** the physical screen point that shows world point P when the app renders for `renderEye` */
function displayed(app: SpatialLayout, phys: SpatialLayout, renderEye: V, P: V): { S: V; plane: string } | null {
  let best: { S: V; plane: string; d: number } | null = null;
  for (let i = 0; i < app.planes.length; i++) {
    const pl = app.planes[i];
    const res = generalizedPerspective(pl.plane, renderEye, 0.003, 30);
    const [u, v] = projectToScreenUV(res, P);
    if (u < -0.02 || u > 1.02 || v < -0.02 || v > 1.02) continue;
    // the PIXEL (u, v) sits on the PHYSICAL plane (true geometry)
    const ph = phys.planes[i].plane;
    const S: V = [0, 1, 2].map((k) => ph.pa[k] + u * (ph.pb[k] - ph.pa[k]) + v * (ph.pc[k] - ph.pa[k])) as V;
    const d = Math.hypot(S[0] - renderEye[0], S[1] - renderEye[1], S[2] - renderEye[2]);
    if (!best || d < best.d) best = { S, plane: pl.id, d };
  }
  return best;
}

/** observer pinhole at the TRUE eye, looking at `target`, world-up */
function observerProj(eye: V, target: V) {
  const f = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
  const fl = Math.hypot(...f);
  const fw = f.map((x) => x / fl);
  const r0 = [fw[2] * 1 - 0, 0, -fw[0]]; // fw × up(0,1,0) reversed → right
  const rl = Math.hypot(...r0);
  const rt = [-r0[0] / rl, 0, -r0[2] / rl];
  const up = [rt[1] * fw[2] - rt[2] * fw[1], rt[2] * fw[0] - rt[0] * fw[2], rt[0] * fw[1] - rt[1] * fw[0]];
  return (p: V): [number, number] => {
    const d = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
    const z = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2];
    return [(d[0] * rt[0] + d[1] * rt[1] + d[2] * rt[2]) / z, (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / z];
  };
}
const angle = (a: [number, number], b: [number, number]) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;

export const CHAR_H = 0.0632;

/**
 * Tilt of the character's vertical axis as the TRUE eye sees it (deg; 0 = upright as in reality).
 * overall: feet → head; shin: lowest 16 %; upper: 55 % → 100 %; kink: direction change across the fold.
 */
export function tilt(app: SpatialLayout, phys: SpatialLayout, renderEye: V, trueEye: V) {
  const A = phys.stageAnchor as unknown as V;
  const P = (k: number): V => [A[0], A[1] + CHAR_H * k, A[2]];
  const look = observerProj(trueEye, P(0.5));
  const seg = (k0: number, k1: number) => {
    const s0 = displayed(app, phys, renderEye, P(k0));
    const s1 = displayed(app, phys, renderEye, P(k1));
    if (!s0 || !s1) return NaN;
    return angle(look(s0.S), look(s1.S)) - angle(look(P(k0)), look(P(k1)));
  };
  // fold crossing: plane switch along the axis
  let kFold = -1;
  let prev = displayed(app, phys, renderEye, P(0))?.plane;
  for (let k = 0.01; k <= 1.0001; k += 0.01) {
    const pl = displayed(app, phys, renderEye, P(k))?.plane;
    if (pl !== prev) {
      kFold = k;
      break;
    }
    prev = pl;
  }
  let kink = 0;
  if (kFold > 0.06 && kFold < 0.94) kink = seg(kFold, Math.min(1, kFold + 0.05)) - seg(Math.max(0, kFold - 0.05), kFold - 0.005);
  return { overall: seg(0, 1), shin: seg(0, 0.16), upper: seg(0.55, 1), kink, kFold };
}

// ---- dynamic simulation -------------------------------------------------------------------------------

export type Traj = (t: number) => V;
export interface EyeFilter {
  filter(v: V, tSec: number): V;
  reset?(): void;
  /** position noise σ (mm) of x / y and z, if the filter measures it (OneEuro3) */
  noiseMm?: { xy: number; z: number } | null;
}
export interface SimOpts {
  side?: 'left' | 'right';
  cal?: CalErr;
  /** camera fps (frames at k / fps) */
  fps?: number;
  /** capture → result available (ms) */
  procMs?: number;
  noisePx?: number;
  seed?: number;
  /** head faces this world point (yaw) instead of straight ahead */
  lookAt?: (t: number) => V;
  /** centre baseline: subtract the measured x at the screen centre (what the centre step does) */
  centreBaseline?: boolean;
  /** tracking target rate: camera frames pass the app's TrackGate first (default: every frame) */
  trackHz?: number;
  /** camera resolution (default 1280×960) */
  res?: { w: number; h: number };
  /** render rate (default 60 Hz) */
  renderHz?: number;
  /** landmark noise that changes over time (px), overrides noisePx */
  noiseAt?: (t: number) => number;
  /** the first n processed frames carry the SAME (noise-free) position */
  identicalFirst?: number;
  /** call filter.reset() at these times (s) */
  resetAt?: number[];
  /** add `mm` to x of the frame processed at time t (s) once (a single outlier) */
  outlier?: { t: number; mm: number };
  /** Phase C: a TrackRatePolicy drives the gate; face visible per frame (default always) */
  policy?: RatePolicy;
  faceAt?: (t: number) => boolean;
}
/** the subset of TrackRatePolicy the simulation drives */
export interface RatePolicy {
  hz: number;
  update(nowMs: number, eye: V | null, noise: { xy: number; z: number } | null): number;
}
export interface Row {
  t: number;
  /** ground-truth eye at the render time */
  truth: V;
  /** estimated eye of the newest processed frame (before filtering) */
  est: V;
  /** filtered eye (= render eye: the app renders both planes from this one eye) */
  render: V;
}

/** camera 30 fps → estimator → filter; render at 60 Hz with the newest filtered eye */
export function simulate(mk: () => EyeFilter, traj: Traj, durS: number, o: SimOpts = {}): { rows: Row[]; app: SpatialLayout; phys: SpatialLayout; processed: { t: number; hz: number }[]; filter: EyeFilter } {
  const truth: Truth = { side: o.side ?? 'left', hingeDeg: 110 };
  const { app, phys } = layouts(truth, o.cal);
  const g = rng(o.seed ?? 7);
  const f = mk();
  const fps = o.fps ?? 30;
  const proc = (o.procMs ?? 0) / 1000;
  let off = 0;
  if (o.centreBaseline) off = estimate(app, [0, 0.25, 0.42], truth, o.cal)[0];
  const rows: Row[] = [];
  const processed: { t: number; hz: number }[] = [];
  let k = 0;
  let est: V | null = null;
  let render: V | null = null;
  const gate = new TrackGate();
  const renderHz = o.renderHz ?? 60;
  const resets = [...(o.resetAt ?? [])];
  let outlier = o.outlier ? { ...o.outlier } : null;
  let first: V | null = null;
  let n = 0;
  for (let i = 0; i <= Math.round(durS * renderHz); i++) {
    const t = i / renderHz;
    while (k / fps + proc <= t + 1e-9) {
      const tc = k / fps;
      k++;
      while (resets.length && resets[0] <= tc) {
        resets.shift();
        f.reset?.();
      }
      const hz = o.policy ? o.policy.hz : o.trackHz;
      if (hz && !gate.accept(tc * 1000, hz, 1000 / fps)) continue;
      processed.push({ t: tc, hz: hz ?? fps });
      if (o.faceAt && !o.faceAt(tc)) {
        // no face: the app resets the filter when tracking is lost (re-acquisition starts fresh)
        f.reset?.();
        est = null;
        render = null;
        o.policy?.update(tc * 1000, null, null);
        continue;
      }
      const noisePx = o.noiseAt ? o.noiseAt(tc) : (o.noisePx ?? 0);
      let e = estimate(app, traj(tc), truth, o.cal, { noisePx, gauss: g, lookAt: o.lookAt?.(tc), res: o.res });
      if (o.identicalFirst && n < o.identicalFirst) e = (first ??= estimate(app, traj(tc), truth, o.cal, { res: o.res }));
      n++;
      if (outlier && tc >= outlier.t) {
        e = [e[0] + outlier.mm / 1000, e[1], e[2]];
        outlier = null;
      }
      est = [e[0] - off, e[1], e[2]];
      render = f.filter(est, tc);
      o.policy?.update(tc * 1000, est, f.noiseMm ?? null);
    }
    if (est && render) rows.push({ t, truth: traj(t), est, render: [...render] as V });
  }
  return { rows, app, phys, processed, filter: f };
}

export interface DynMetrics {
  /** max |render − truth| along X (mm) */
  errXmm: number;
  /** max |overall vertical-axis tilt| as the true eye sees it (deg) */
  tilt: number;
  /** lowest 16 % (shin) */
  shin: number;
  /** 55 – 100 % (upper body) */
  upper: number;
  /** max direction change of the axis across the fold (deg) */
  kink: number;
  /** after `stopS`: max travel of the render eye PAST the final truth position (mm) */
  overshootMm: number;
  /** after `stopS`: time until |tilt| stays < 0.1° (ms) */
  settleMs: number;
}

export function dynMetrics(r: { rows: Row[]; app: SpatialLayout; phys: SpatialLayout }, stopS = Infinity): DynMetrics {
  const m: DynMetrics = { errXmm: 0, tilt: 0, shin: 0, upper: 0, kink: 0, overshootMm: 0, settleMs: 0 };
  const end = r.rows[r.rows.length - 1].truth[0];
  const before = r.rows.filter((w) => w.t < stopS - 0.05).pop();
  const dir = before ? Math.sign(end - before.truth[0]) : 0;
  for (const w of r.rows) {
    m.errXmm = Math.max(m.errXmm, Math.abs(w.render[0] - w.truth[0]) * 1000);
    const k = tilt(r.app, r.phys, w.render, w.truth);
    m.tilt = Math.max(m.tilt, Math.abs(k.overall));
    m.shin = Math.max(m.shin, Math.abs(k.shin));
    m.upper = Math.max(m.upper, Math.abs(k.upper));
    m.kink = Math.max(m.kink, Math.abs(k.kink));
    if (w.t >= stopS) {
      m.overshootMm = Math.max(m.overshootMm, dir * (w.render[0] - end) * 1000);
      if (Math.abs(k.overall) >= 0.1) m.settleMs = Math.round((w.t - stopS) * 1000);
    }
  }
  return m;
}

/** constant-speed move x0 → x1 starting at t0 (the worst case: instant start / stop) */
export const move = (x0: number, x1: number, speedMs: number, t0 = 0.5, y = 0.25, z = 0.42): Traj => (t) => {
  const d = Math.abs(x1 - x0) / speedMs;
  const k = Math.max(0, Math.min(1, (t - t0) / d));
  return [x0 + (x1 - x0) * k, y, z];
};

/** still-head jitter of the render eye (after `fromS` s, default 1) */
export function stillJitter(mk: () => EyeFilter, eye: V, o: SimOpts & { fromS?: number; durS?: number } = {}) {
  const r = simulate(mk, () => eye, o.durS ?? 6, { noisePx: 0.6, seed: 11, ...o });
  return jitterOf(r, o.fromS ?? 1);
}
export function jitterOf(r: { rows: Row[]; app: SpatialLayout; phys: SpatialLayout }, fromS: number, toS = Infinity) {
  const s = r.rows.filter((w) => w.t > fromS && w.t <= toS);
  const xs = s.map((w) => w.render[0] * 1000);
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
  const all = s.slice(1).map((w, i) => Math.hypot(...([0, 1, 2].map((k) => w.render[k] - s[i].render[k]) as V)) * 1000);
  const steps = [...all].sort((a, b) => a - b);
  // per UPDATE: only the steps where the render eye actually changed (independent of the tracking rate)
  const upd = all.filter((d) => d > 0).sort((a, b) => a - b);
  const tl = s.map((w) => Math.abs(tilt(r.app, r.phys, w.render, w.truth).overall)).sort((a, b) => a - b);
  const q = (a: number[], p: number) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : 0);
  return { sdXmm: sd, stepP95mm: q(steps, 0.95), stepUpdP95mm: q(upd, 0.95), tiltP95: q(tl, 0.95) };
}
