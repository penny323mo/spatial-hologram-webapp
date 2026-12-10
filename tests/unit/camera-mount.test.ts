/**
 * Directive 02 §6 — off-centre camera compensation with INDEPENDENT ground truth.
 * Expected camera poses and camera-space observations are derived by hand below from the physical
 * description (θ, side, inset, distance from the crease, bend radius); the production code path
 * (computeLayout → resolveMount → *LocalToWorld → cameraToWorld) is only the system under test.
 */
import { describe, expect, it } from 'vitest';
import { defaultCalibration, guessProfile, sanitize, type Calibration } from '../../src/calibration/calibration';
import { inferSideFromFace, resolveMount } from '../../src/core/geometry/camera-mount';
import { computeLayout } from '../../src/core/geometry/layout';
import type { Vec3 } from '../../src/core/math/vec3';
import { bendGeometry, DUO_MODEL } from '../../src/device/duo-model';
import { recognizeDevice, type RecognitionSignals } from '../../src/device/device-recognition';
import { fuseEye } from '../../src/fusion/spatial-pose-fusion';

const ANGLES = [90, 105, 110, 120, 135, 180];
const W_CSS = 669;
const H_CSS = 951; // Home-Screen PWA: viewport = full panel, fold at the centre
const base = { viewportW: W_CSS, viewportH: H_CSS, segments: [], estimatedFoldY: H_CSS / 2 };
const D = (deg: number) => (deg * Math.PI) / 180;

function duoCal(patch: Partial<Calibration> = {}): Calibration {
  const c = defaultCalibration('iphone-duo-inner');
  return { ...c, displayMode: 'dual', ...patch };
}

/** Hand-derived pose. φ = 180° − θ; û = (0, sinφ, −cosφ); n̂ = (0, cosφ, sinφ). */
function truthPose(theta: number, side: 'left' | 'right', panel: 'upper' | 'lower', insetMm: number, fromFoldMm: number, rMm: number) {
  const W = W_CSS * DUO_MODEL.mmPerCssPx.value / 1000;
  const phi = D(180 - theta);
  const a = (rMm * phi) / 2 / 1000; // arc half-length
  // planes start (c − a) from the virtual corner; a surface distance f from the crease maps to
  // plane distance (c − a) + f  (arc pixels rendered as plane continuation)
  const c = (rMm * Math.tan(phi / 2)) / 1000 - a;
  const sideAsSeen = panel === 'lower' ? (side === 'left' ? 'right' : 'left') : side;
  const x = (sideAsSeen === 'right' ? 1 : -1) * (W / 2 - insetMm / 1000);
  const t = fromFoldMm / 1000;
  if (panel === 'upper') {
    const u: Vec3 = [0, Math.sin(phi), -Math.cos(phi)];
    const n: Vec3 = [0, Math.cos(phi), Math.sin(phi)];
    const d = c + t;
    return { C: [x, u[1] * d, u[2] * d] as Vec3, R: [[1, 0, 0], u, n] as Vec3[] };
  }
  return { C: [x, 0, c + t] as Vec3, R: [[1, 0, 0], [0, 0, -1], [0, 1, 0]] as Vec3[] };
}
/** camera-space observation of a world point, from the hand-derived pose */
function observe(E: Vec3, pose: ReturnType<typeof truthPose>): [number, number, number] {
  const d: Vec3 = [E[0] - pose.C[0], E[1] - pose.C[1], E[2] - pose.C[2]];
  const dot = (v: Vec3) => d[0] * v[0] + d[1] * v[1] + d[2] * v[2];
  return [dot(pose.R[0]), dot(pose.R[1]), dot(pose.R[2])];
}

describe('off-centre camera mount — ground truth poses', () => {
  for (const theta of ANGLES)
    for (const side of ['left', 'right'] as const)
      for (const r of [0, 2])
        it(`θ=${theta}°, camera ${side}, bend r=${r} mm: lens position matches hand derivation`, () => {
          const cal = duoCal({ cameraSideWhenUp: side, cameraEdgeInsetMm: 6, cameraFromFoldMm: 18, bendRadiusMm: r });
          const L = computeLayout(cal, { ...base, hingeAngleDeg: theta });
          const T = truthPose(theta, side, 'upper', 6, 18, r);
          L.camera.position.forEach((v, i) => expect(v).toBeCloseTo(T.C[i], 10));
          // optical axis = display normal of the camera half
          L.camera.out.forEach((v, i) => expect(v).toBeCloseTo(T.R[2][i], 10));
          expect(Math.abs(L.camera.position[0])).toBeGreaterThan(0.045); // never "x = 0"
        });

  it('180° in-plane rotation (camera half DOWN via orientation): lens moves to the lower plane, opposite side, looking up', () => {
    const cal = duoCal({ cameraSideWhenUp: 'right', cameraRefOrientation: 'portrait-primary', bendRadiusMm: 0 });
    for (const theta of ANGLES) {
      const L = computeLayout(cal, { ...base, hingeAngleDeg: theta, orientationType: 'portrait-secondary' });
      const T = truthPose(theta, 'right', 'lower', 6, 18, 0);
      expect(L.cameraMount?.panel).toBe('lower');
      expect(L.cameraMount?.side).toBe('left');
      L.camera.position.forEach((v, i) => expect(v).toBeCloseTo(T.C[i], 10));
      L.camera.out.forEach((v, i) => expect(v).toBeCloseTo(T.R[2][i], 10));
    }
  });

  it('same world eye, DIFFERENT lens positions (left / right / lower) → identical fused world eye', () => {
    const E: Vec3 = [0.0, 0.24, 0.33];
    for (const theta of ANGLES) {
      const results: Vec3[] = [];
      for (const [side, orient] of [['left', 'portrait-primary'], ['right', 'portrait-primary'], ['right', 'portrait-secondary']] as const) {
        const cal = duoCal({ cameraSideWhenUp: side, cameraRefOrientation: 'portrait-primary', bendRadiusMm: 2 });
        const panel = orient === 'portrait-secondary' ? 'lower' : 'upper';
        const obs = observe(E, truthPose(theta, side, panel, 6, 18, 2));
        results.push(fuseEye(cal, { ...base, orientationType: orient } as never, 'inner', obs, theta, theta).world);
      }
      for (const w of results) w.forEach((v, i) => expect(v).toBeCloseTo(E[i], 9));
    }
  });

  it('viewer centred on the stage appears OFF-centre in the camera image (no "face centre = screen centre")', () => {
    const E: Vec3 = [0, 0.25, 0.32];
    const obs = observe(E, truthPose(110, 'right', 'upper', 6, 18, 2));
    expect(obs[0]).toBeLessThan(-0.04); // ≈ −(W/2 − inset)
    expect(inferSideFromFace(obs[0])).toBe('right');
    expect(inferSideFromFace(observe(E, truthPose(110, 'left', 'upper', 6, 18, 2))[0])).toBe('left');
  });

  it('head fixed, only the hinge moves (off-centre lens): fused eye does not move', () => {
    const E: Vec3 = [0.03, 0.27, 0.3];
    const cal = duoCal({ cameraSideWhenUp: 'left' });
    for (const theta of [90, 100, 105, 110, 115, 120, 135]) {
      const obs = observe(E, truthPose(theta, 'left', 'upper', 6, 18, 2));
      const f = fuseEye(cal, base as never, 'inner', obs, theta, theta).world;
      f.forEach((v, i) => expect(v).toBeCloseTo(E[i], 9));
    }
  });

  it('head moves AND hinge moves together (off-centre lens): fused path equals true path', () => {
    const cal = duoCal({ cameraSideWhenUp: 'right' });
    for (let k = 0; k <= 10; k++) {
      const theta = 95 + 4 * k;
      const E: Vec3 = [-0.1 + 0.02 * k, 0.22 + 0.005 * k, 0.4 - 0.01 * k];
      const f = fuseEye(cal, base as never, 'inner', observe(E, truthPose(theta, 'right', 'upper', 6, 18, 2)), theta, theta).world;
      f.forEach((v, i) => expect(v).toBeCloseTo(E[i], 9));
    }
  });

  it('FAULT: assuming a centred lens for an off-centre camera produces a large world-eye error (> 4 cm)', () => {
    const E: Vec3 = [0, 0.25, 0.32];
    const obs = observe(E, truthPose(110, 'right', 'upper', 6, 18, 2));
    const centred = { ...duoCal(), cameraProfiles: { ...duoCal().cameraProfiles, inner: { ...duoCal().cameraProfiles.inner, mount: 'custom' as const, xMm: 0, yMm: 18 } } };
    const w = fuseEye(centred, base as never, 'inner', obs, 110, 110).world;
    expect(Math.abs(w[0] - E[0])).toBeGreaterThan(0.04);
  });
});

describe('mount resolution', () => {
  it('unknown side is reported as unconfirmed (readiness must stay AMBER)', () => {
    const m = resolveMount({ sideWhenUp: 'unknown', refOrientation: null, panelMode: 'auto', edgeInsetMm: 6, fromFoldMm: 18 }, 'portrait-primary', 0.11);
    expect(m.sideConfirmed).toBe(false);
    expect(m.placementSource).toBe('assumed');
  });
  it('explicit panel override wins over orientation', () => {
    const m = resolveMount({ sideWhenUp: 'left', refOrientation: 'portrait-primary', panelMode: 'lower', edgeInsetMm: 6, fromFoldMm: 18 }, 'portrait-primary', 0.11);
    expect(m.panel).toBe('lower');
    expect(m.side).toBe('right');
  });
});

describe('physical model & bend', () => {
  it('RC-05: CSS scale derived from panel width and height agree (0.1658 mm/px), old value was 7 % too large', () => {
    const w = DUO_MODEL.physicalDisplayWidthMm.value / 669;
    const h = DUO_MODEL.physicalDisplayHeightMm.value / 951;
    expect(Math.abs(w - h) / w).toBeLessThan(0.001);
    expect(w).toBeCloseTo(0.1658, 4);
    expect((25.4 / (430 / 3) - w) / w).toBeGreaterThan(0.06);
  });
  it('bend geometry: zero when flat, symmetric arc/corner offsets at 90°', () => {
    expect(bendGeometry(180, 2)).toEqual({ arcHalfMm: 0, cornerOffsetMm: 0 });
    const b = bendGeometry(90, 2);
    expect(b.arcHalfMm).toBeCloseTo(Math.PI / 2, 9); // r·φ/2 = 2·(π/2)/2
    expect(b.cornerOffsetMm).toBeCloseTo(2, 9); // r·tan(45°)
  });
  it('lower and upper image edges stay continuous at the hinge with a bend (both planes end on the virtual corner line extensions)', () => {
    const L = computeLayout(duoCal({ bendRadiusMm: 2 }), { ...base, hingeAngleDeg: 90 });
    expect(L.bendBand).not.toBeNull();
    const start = 0.002 - (0.002 * Math.PI) / 4; // r·tan45° − r·(π/2)/2
    expect(L.dual!.lower.pc[2]).toBeCloseTo(start, 9);
    expect(L.dual!.upper.pa[1]).toBeCloseTo(start, 9);
    // rects are NOT shrunk: no black band through the object
    expect(L.planes[0].rect.h + L.planes[1].rect.h).toBeCloseTo(951, 6);
  });
});

describe('RC-01 device recognition regression', () => {
  const sig = (p: Partial<RecognitionSignals>): RecognitionSignals => ({
    innerWidth: 669, innerHeight: 825, screenWidth: 466, screenHeight: 1010, visualViewportW: 669, visualViewportH: 825, dpr: 3, maxTouchPoints: 5,
    segments: 0, posture: 'unavailable', standalone: false, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_1 like Mac OS X)', orientationType: 'portrait-primary', ...p,
  });
  it('REPRODUCES the old bug: stale screen.width (466) → old guessProfile says generic-phone (single plane)', () => {
    expect(guessProfile({ hasSegmentsApi: false, segmentsCount: 0, touch: true, screenShort: 466, screenLong: 1010 })).toBe('generic-phone');
    expect(guessProfile({ hasSegmentsApi: false, segmentsCount: 0, touch: true, screenShort: 669, screenLong: 902 })).toBe('generic-phone');
  });
  it('new engine recognises the measured inner-display viewport despite stale screen.* values', () => {
    for (const [w, h] of [[669, 825], [669, 867], [669, 902], [669, 951], [951, 543], [951, 620]]) {
      const r = recognizeDevice(sig({ innerWidth: w, innerHeight: h, visualViewportW: w, visualViewportH: h }));
      expect(r.device).toBe('iphone-duo-inner');
    }
  });
  it('normal iPhone / desktop are not misdetected as Duo; phone result asks for one confirmation on Apple devices', () => {
    const phone = recognizeDevice(sig({ innerWidth: 393, innerHeight: 739, visualViewportW: 393, visualViewportH: 739 }));
    expect(phone.device).toBe('generic-phone');
    expect(phone.needsConfirmation).toBe(true);
    expect(recognizeDevice(sig({ maxTouchPoints: 0, innerWidth: 1440, innerHeight: 900, visualViewportW: 1440, visualViewportH: 900 })).device).toBe('desktop');
    expect(recognizeDevice(sig({ segments: 2 })).confidence).toBeGreaterThan(0.9);
  });
  it('v4 → v5 migration replaces the 7 %-wrong Duo scale and keeps user-set custom lens coordinates', () => {
    const v4 = { ...duoCal(), version: 4, mmPerCssPx: 25.4 / (430 / 3), cameraProfiles: { inner: { ...duoCal().cameraProfiles.inner, xMm: 12, yMm: 40 } } };
    const c = sanitize(v4, 'desktop');
    expect(c.version).toBe(5);
    expect(c.mmPerCssPx).toBeCloseTo(DUO_MODEL.mmPerCssPx.value, 9);
    expect(c.cameraProfiles.inner.mount).toBe('custom');
  });
});
