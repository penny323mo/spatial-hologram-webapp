/**
 * Directive 04 WP-09 — end-to-end synthetic camera chain, validated against an INDEPENDENT model.
 *
 * Known viewer (world) → independent physical camera model (panel width, lens inset, distance from
 * the crease, hinge angle, true HFOV, raw rotation, non-mirrored front camera) → raw iris landmarks →
 * the EXISTING estimator (estimateEye) → camera-to-world (computeLayout + cameraToWorld) → world eye.
 *
 * The observations are generated WITHOUT worldToCamera / computeLayout (never validate geometry with
 * itself). The independent model ignores the ≈1–2 mm hinge gap / bend offset; tolerances include it.
 */
import { describe, expect, it } from 'vitest';
import { defaultCalibration, type Calibration } from '../../src/calibration/calibration';
import { cameraToWorld, computeLayout } from '../../src/core/geometry/layout';
import { estimateEye, type Landmark2D } from '../../src/tracking/head-estimator';
import { PANEL_MM } from '../../src/device/physical-viewport';
import { DirectionCheck } from '../../src/setup/direction-check';

type V = [number, number, number];
type Rot = 0 | 90 | 180 | 270;
const TRUE = { widthMm: PANEL_MM.w, insetMm: 6, fromFoldMm: 18, hfovDeg: 62, ipdM: 0.063 };
const VIEW = { W: 669, H: 951 }; // CSS viewport of the full inner panel (any equivalent size works)
const RAW = { w: 1280, h: 960 };

/** independent physical camera pose on the UPPER panel (fold line at y = 0, z = 0) */
function trueCamera(side: 'left' | 'right', hingeDeg: number) {
  const t = (hingeDeg * Math.PI) / 180;
  const up: V = [0, Math.sin(t), Math.cos(t)]; // along the upper panel, away from the crease
  const out: V = [0, -Math.cos(t), Math.sin(t)]; // screen normal toward the viewer
  const x = (side === 'left' ? -1 : 1) * (TRUE.widthMm / 2 - TRUE.insetMm) / 1000;
  const s = TRUE.fromFoldMm / 1000;
  return { pos: [x, up[1] * s, up[2] * s] as V, right: [1, 0, 0] as V, up, out };
}

/** raw frame landmarks of both irises for a viewer eye midpoint (world) */
function observe(eye: V, side: 'left' | 'right', hingeDeg: number, rot: Rot): Landmark2D[] {
  const c = trueCamera(side, hingeDeg);
  const upright = rot === 90 || rot === 270 ? { w: RAW.h, h: RAW.w } : { w: RAW.w, h: RAW.h };
  const f = upright.w / 2 / Math.tan((TRUE.hfovDeg * Math.PI) / 360);
  const proj = (p: V) => {
    const d = [p[0] - c.pos[0], p[1] - c.pos[1], p[2] - c.pos[2]];
    const X = d[0] * c.right[0] + d[1] * c.right[1] + d[2] * c.right[2];
    const Y = d[0] * c.up[0] + d[1] * c.up[1] + d[2] * c.up[2];
    const Z = d[0] * c.out[0] + d[1] * c.out[1] + d[2] * c.out[2];
    // non-mirrored front camera: the viewer's right appears on the image LEFT
    const u = upright.w / 2 - (f * X) / Z;
    const v = upright.h / 2 - (f * Y) / Z;
    return toRaw(u, v, rot);
  };
  const lms: Landmark2D[] = new Array(478).fill(0).map(() => ({ x: 0.5, y: 0.5 }));
  // subject's right iris (468) is at the viewer's right (+X), left iris (473) at −X
  lms[468] = proj([eye[0] + TRUE.ipdM / 2, eye[1], eye[2]]);
  lms[473] = proj([eye[0] - TRUE.ipdM / 2, eye[1], eye[2]]);
  return lms;
}

/** inverse of the upright rotation: upright pixel → normalised RAW landmark */
function toRaw(x: number, y: number, rot: Rot): Landmark2D {
  const { w, h } = RAW;
  switch (rot) {
    case 0:
      return { x: x / w, y: y / h };
    case 90: // upright (x, y) = (h − py, px)
      return { x: y / w, y: (h - x) / h };
    case 180:
      return { x: (w - x) / w, y: (h - y) / h };
    case 270: // upright (x, y) = (py, w − px)
      return { x: (w - y) / w, y: x / h };
  }
}

interface Model {
  side: 'left' | 'right' | 'unknown';
  hingeDeg: number;
  rot: Rot;
  mirrorX: boolean;
  xCorrectionMm: number;
  mmPerCssPx: number;
  viewW: number;
  viewH: number;
  foldYCss: number | null;
}

function cal(m: Model): Calibration {
  const c = defaultCalibration('iphone-duo-inner');
  return {
    ...c,
    deviceProfile: 'iphone-duo-inner',
    displayMode: 'dual',
    mmPerCssPx: m.mmPerCssPx,
    cameraSideWhenUp: m.side,
    cameraPanelMode: 'upper',
    cameraEdgeInsetMm: TRUE.insetMm,
    cameraFromFoldMm: TRUE.fromFoldMm,
    hingeGapMm: 0,
    bendRadiusMm: 0,
    foldYCss: m.foldYCss,
    ipdMm: TRUE.ipdM * 1000,
    cameraProfiles: { ...c.cameraProfiles, inner: { ...c.cameraProfiles.inner, mount: 'model', rotation: m.rot, mirrorX: m.mirrorX, hfovDeg: TRUE.hfovDeg, xCorrectionMm: m.xCorrectionMm, depthScale: 1, k1: 0, pitchDeg: 0 } },
  };
}

/** the system under test: raw landmarks → estimator → camera-to-world */
function measure(eye: V, truth: { side: 'left' | 'right'; hingeDeg: number; rot: Rot }, m: Model): V {
  const c = cal(m);
  const L = computeLayout(c, { viewportW: m.viewW, viewportH: m.viewH, segments: [], estimatedFoldY: m.viewH / 2, hingeAngleDeg: m.hingeDeg, cameraRole: 'inner' });
  const est = estimateEye(observe(eye, truth.side, truth.hingeDeg, truth.rot), RAW.w, RAW.h, { hfovDeg: TRUE.hfovDeg, ipdM: TRUE.ipdM, depthScale: 1, mirrorX: m.mirrorX, rotationDeg: m.rot });
  return cameraToWorld(L, est!.position) as V;
}

const MM = 1000;
const NOMINAL = TRUE.widthMm / VIEW.W;
const good = (side: 'left' | 'right', hingeDeg: number, rot: Rot): Model => ({ side, hingeDeg, rot, mirrorX: true, xCorrectionMm: 0, mmPerCssPx: NOMINAL, viewW: VIEW.W, viewH: VIEW.H, foldYCss: null });
const CENTRE: V = [0, 0.26, 0.3];

function metrics(truth: { side: 'left' | 'right'; hingeDeg: number; rot: Rot }, m: Model) {
  const c = measure(CENTRE, truth, m);
  const l = measure([-0.06, 0.26, 0.3], truth, m);
  const r = measure([0.06, 0.26, 0.3], truth, m);
  const near = measure([0, 0.22, 0.22], truth, m);
  return {
    centreErrMm: Math.abs(c[0]) * MM,
    centre3dErrMm: Math.hypot(c[0] - CENTRE[0], c[1] - CENTRE[1], c[2] - CENTRE[2]) * MM,
    lateralGain: (r[0] - l[0]) / 0.12, // 1 = exact; negative = reversed
    symmetryMm: Math.abs(r[0] + l[0] - 2 * c[0]) * MM,
    depthErrMm: Math.abs(near[2] - 0.22) * MM,
    parallaxMm: (r[0] - l[0]) * MM,
  };
}

describe('screen-centred chain — correct configuration (both sides, rotations, hinge angles)', () => {
  for (const side of ['left', 'right'] as const)
    for (const rot of [0, 90, 270] as Rot[])
      for (const hinge of [100, 115, 135]) {
        it(`${side} camera, raw rotation ${rot}°, hinge ${hinge}° → centred viewer measured at the screen centre`, () => {
          const truth = { side, hingeDeg: hinge, rot };
          const k = metrics(truth, good(side, hinge, rot));
          expect(k.centreErrMm).toBeLessThan(5);
          expect(k.centre3dErrMm).toBeLessThan(6);
          expect(Math.abs(k.lateralGain - 1)).toBeLessThan(0.05);
          expect(k.symmetryMm).toBeLessThan(2);
          expect(k.depthErrMm).toBeLessThan(6);
        });
      }
  it('physical equivalence across CSS resolutions (669 vs 787 full-panel CSS width)', () => {
    const truth = { side: 'left' as const, hingeDeg: 115, rot: 0 as Rot };
    const a = measure(CENTRE, truth, good('left', 115, 0));
    const b = measure(CENTRE, truth, { ...good('left', 115, 0), viewW: 787, viewH: 1119, mmPerCssPx: TRUE.widthMm / 787 });
    expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * MM).toBeLessThan(1);
  });
});

describe('screen-centred chain — camera half DOWN (phone rotated 180°: lens on the lower, flat panel)', () => {
  // independent model: the lens lies in the flat lower display, looking up (+Y); the 180° in-plane
  // rotation mirrors the side the viewer sees (sideWhenUp LEFT → lens now on the viewer's RIGHT)
  const lowerObserve = (eye: V, xLens: number): Landmark2D[] => {
    const pos: V = [xLens, 0, TRUE.fromFoldMm / 1000];
    const right: V = [1, 0, 0], up: V = [0, 0, -1], out: V = [0, 1, 0];
    const f = RAW.w / 2 / Math.tan((TRUE.hfovDeg * Math.PI) / 360);
    const proj = (p: V) => {
      const d = [p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]];
      const X = d[0] * right[0] + d[1] * right[1] + d[2] * right[2];
      const Y = d[0] * up[0] + d[1] * up[1] + d[2] * up[2];
      const Z = d[0] * out[0] + d[1] * out[1] + d[2] * out[2];
      return { x: (RAW.w / 2 - (f * X) / Z) / RAW.w, y: (RAW.h / 2 - (f * Y) / Z) / RAW.h };
    };
    const lms: Landmark2D[] = new Array(478).fill(0).map(() => ({ x: 0.5, y: 0.5 }));
    lms[468] = proj([eye[0] + TRUE.ipdM / 2, eye[1], eye[2]]);
    lms[473] = proj([eye[0] - TRUE.ipdM / 2, eye[1], eye[2]]);
    return lms;
  };
  const measureLower = (eye: V, sideWhenUp: 'left' | 'right' | 'unknown') => {
    const c = { ...cal({ ...good('left', 115, 0), side: sideWhenUp }), cameraPanelMode: 'lower' as const };
    const L = computeLayout(c, { viewportW: VIEW.W, viewportH: VIEW.H, segments: [], estimatedFoldY: VIEW.H / 2, hingeAngleDeg: 115, cameraRole: 'inner' });
    const xLens = (TRUE.widthMm / 2 - TRUE.insetMm) / 1000; // viewer's RIGHT after the rotation
    const est = estimateEye(lowerObserve(eye, xLens), RAW.w, RAW.h, { hfovDeg: TRUE.hfovDeg, ipdM: TRUE.ipdM, depthScale: 1, mirrorX: true, rotationDeg: 0 });
    return { w: cameraToWorld(L, est!.position) as V, side: L.cameraMount!.side };
  };
  it('sideWhenUp LEFT, half down → lens resolved on the RIGHT; centred viewer within 5 mm; symmetric', () => {
    const c = measureLower(CENTRE, 'left');
    expect(c.side).toBe('right');
    expect(Math.abs(c.w[0]) * MM).toBeLessThan(5);
    const l = measureLower([-0.06, 0.26, 0.3], 'left').w;
    const r = measureLower([0.06, 0.26, 0.3], 'left').w;
    expect(Math.abs((r[0] - l[0]) / 0.12 - 1)).toBeLessThan(0.05);
    expect(Math.abs(r[0] + l[0] - 2 * c.w[0]) * MM).toBeLessThan(2);
  });
  it('fault: side not mirrored for the lower half (sideWhenUp RIGHT) → ≈ 99 mm error detected', () => {
    expect(Math.abs(measureLower(CENTRE, 'right').w[0]) * MM).toBeGreaterThan(80);
  });
});

describe('screen-centred chain — fault injections are DETECTED by the independent metrics', () => {
  const truth = { side: 'left' as const, hingeDeg: 115, rot: 0 as Rot };
  const base = good('left', 115, 0);
  it('wrong side (model RIGHT, lens really LEFT) → ≈ 99 mm centre error', () => {
    expect(metrics(truth, { ...base, side: 'right' }).centreErrMm).toBeGreaterThan(80);
  });
  it('missing offset (side unknown → lens at centre) → ≈ 49 mm centre error', () => {
    const e = metrics(truth, { ...base, side: 'unknown' }).centreErrMm;
    expect(e).toBeGreaterThan(40);
    expect(e).toBeLessThan(60);
  });
  it('double offset (lens offset applied again as a correction) → detected', () => {
    expect(metrics(truth, { ...base, xCorrectionMm: -(TRUE.widthMm / 2 - TRUE.insetMm) }).centreErrMm).toBeGreaterThan(40);
  });
  it('wrong CSS scale (Directive 03 constant at 787 CSS) → physical width error 17.6 % and centre error', () => {
    const wrong = { ...base, viewW: 787, viewH: 1119, mmPerCssPx: NOMINAL };
    const L = computeLayout(cal(wrong), { viewportW: 787, viewportH: 1119, segments: [], estimatedFoldY: 1119 / 2, hingeAngleDeg: 115, cameraRole: 'inner' });
    expect(Math.abs(L.viewportM.w * MM - TRUE.widthMm) / TRUE.widthMm).toBeGreaterThan(0.15);
    expect(metrics(truth, wrong).centreErrMm).toBeGreaterThan(6);
  });
  it('stale direction origin (validation endpoint −55 mm) → not explored; centre origin → explored', () => {
    const xs = [-0.065, 0.065];
    const run = (origin: number) => {
      const d = new DirectionCheck(origin, 1);
      xs.forEach((x, i) => d.push({ frameTs: i * 100, epoch: 1, worldX: x }));
      return d.explored;
    };
    expect(run(-0.055)).toBe(false);
    expect(run(0)).toBe(true);
  });
  it('reversed tracking (mirror flipped) → negative lateral gain', () => {
    expect(metrics(truth, { ...base, mirrorX: false }).lateralGain).toBeLessThan(-0.5);
  });
  it('wrong hinge (model 135°, true 115°) → 3-D eye error > 15 mm', () => {
    expect(metrics(truth, { ...base, hingeDeg: 135 }).centre3dErrMm).toBeGreaterThan(15);
  });
  it('stale fold (fold row 60 CSS px off) → fold continuity broken: upper plane ≠ true half panel by > 5 mm', () => {
    // the lens is located relative to the crease row, so the EYE is unaffected (asserted); the
    // planes split at the wrong place → content crossing the fold is drawn on the wrong surface
    expect(metrics(truth, { ...base, foldYCss: VIEW.H / 2 - 60 }).centre3dErrMm).toBeLessThan(6);
    const upperH = (m: Model) => {
      const L = computeLayout(cal(m), { viewportW: m.viewW, viewportH: m.viewH, segments: [], estimatedFoldY: m.viewH / 2, hingeAngleDeg: 115, cameraRole: 'inner' });
      const u = L.dual!.upper;
      return Math.hypot(u.pc[0] - u.pa[0], u.pc[1] - u.pa[1], u.pc[2] - u.pa[2]) * MM;
    };
    const trueHalf = PANEL_MM.h / 2;
    expect(Math.abs(upperH(base) - trueHalf)).toBeLessThan(1.5);
    expect(Math.abs(upperH({ ...base, foldYCss: VIEW.H / 2 - 60 }) - trueHalf)).toBeGreaterThan(5);
  });
  it('static eye (estimator output frozen) → zero parallax magnitude', () => {
    // a frozen estimator returns the SAME camera-space eye for every frame: inject that into the chain
    const c = cal(base);
    const L = computeLayout(c, { viewportW: VIEW.W, viewportH: VIEW.H, segments: [], estimatedFoldY: VIEW.H / 2, hingeAngleDeg: 115, cameraRole: 'inner' });
    const frozenEst = estimateEye(observe(CENTRE, 'left', 115, 0), RAW.w, RAW.h, { hfovDeg: TRUE.hfovDeg, ipdM: TRUE.ipdM, depthScale: 1, mirrorX: true, rotationDeg: 0 })!;
    const atL = cameraToWorld(L, frozenEst.position); // viewer actually at −60 mm
    const atR = cameraToWorld(L, frozenEst.position); // viewer actually at +60 mm
    const frozenParallax = (atR[0] - atL[0]) * MM;
    const realParallax = metrics(truth, base).parallaxMm;
    expect(Math.abs(frozenParallax)).toBeLessThan(1); // detector: no parallax for 120 mm of head motion
    expect(realParallax).toBeGreaterThan(110); // the live pipeline: ≈ 120 mm
    expect(realParallax - frozenParallax).toBeGreaterThan(100);
  });
});
