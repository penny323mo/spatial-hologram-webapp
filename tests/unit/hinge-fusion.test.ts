import { describe, expect, it } from 'vitest';
import { defaultCalibration } from '../../src/calibration/calibration';
import { computeLayout, worldToCamera } from '../../src/core/geometry/layout';
import { generalizedPerspective, projectToScreenUV } from '../../src/core/math/kooima';
import { type Vec3, lerp3 } from '../../src/core/math/vec3';
import { fuseEye, LayoutCache } from '../../src/fusion/spatial-pose-fusion';
import { AngleHistory, applyImuModel, fitImuModel, fromExterior, fromRadians, gravityPitchDeg, isAtRest, sanitizeAngle } from '../../src/hinge/angle-math';

// These tests exercise the explicit (custom) camera-coordinate path with a sharp fold; the
// physical off-centre mount model has its own ground-truth suite (camera-mount.test.ts).
const D0 = defaultCalibration('iphone-duo-inner');
const cal = { ...D0, bendRadiusMm: 0, cameraProfiles: { inner: { ...D0.cameraProfiles.inner, mount: 'custom' as const }, outer: { ...D0.cameraProfiles.outer, mount: 'custom' as const }, other: { ...D0.cameraProfiles.other, mount: 'custom' as const } } };
const base = { viewportW: 626, viewportH: 860, segments: [], estimatedFoldY: 430 };
const ANGLES = [30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180];

describe('angle convention & sanitising (A4)', () => {
  it('rejects NaN / Infinity / non-numbers / wildly out-of-range values', () => {
    for (const bad of [NaN, Infinity, -Infinity, undefined, null, '90', 500, -50]) expect(sanitizeAngle(bad as unknown)).toBeNull();
  });
  it('clamps slightly out-of-range readings into [0,180]', () => {
    expect(sanitizeAngle(-3)).toBe(0);
    expect(sanitizeAngle(184)).toBe(180);
  });
  it('adapters: UIKit radians and exterior-angle platforms map to the standard convention', () => {
    expect(fromRadians(Math.PI)).toBeCloseTo(180);
    expect(fromRadians(Math.PI / 2)).toBeCloseTo(90);
    expect(fromRadians(NaN)).toBeNull();
    expect(fromExterior(270)).toBeCloseTo(90);
  });
  it('every test angle 30°…180° yields finite matrices on both planes for many eyes (no projection explosion)', () => {
    for (const a of ANGLES) {
      const L = computeLayout(cal, { ...base, hingeAngleDeg: a });
      for (const eye of [[0, 0.26, 0.3], [0.2, 0.05, 0.1], [-0.3, 0.6, 0.8], [0, 0.001, 0.001]] as Vec3[])
        for (const p of L.planes) {
          const r = generalizedPerspective(p.plane, eye, 0.003, 30);
          expect(r.projection.every(Number.isFinite)).toBe(true);
          expect(r.view.every(Number.isFinite)).toBe(true);
        }
    }
  });
});

describe('angle history (timestamp synchronisation)', () => {
  it('interpolates between samples and holds outside the buffer (no extrapolation)', () => {
    const h = new AngleHistory();
    h.push(0, 90);
    h.push(100, 110);
    expect(h.at(50)).toBeCloseTo(100);
    expect(h.at(-10)).toBe(90);
    expect(h.at(500)).toBe(110);
    h.push(50, 999); // out of order → dropped
    expect(h.at(50)).toBeCloseTo(100);
  });
});

describe('SpatialPoseFusion (C1)', () => {
  // Simulate the physical world: a real eye at W, the camera rides the upper display.
  const observe = (eyeWorld: Vec3, angle: number) => worldToCamera(computeLayout(cal, { ...base, hingeAngleDeg: angle }), eyeWorld);

  it('FUSION-01: fixed hinge, head moves → world eye follows the head exactly, scene projection shows parallax', () => {
    const a = 110;
    const W1: Vec3 = [-0.08, 0.25, 0.3];
    const W2: Vec3 = [0.08, 0.25, 0.3];
    const e1 = fuseEye(cal, base, 'inner', observe(W1, a), a, a).world;
    const e2 = fuseEye(cal, base, 'inner', observe(W2, a), a, a).world;
    e1.forEach((v, i) => expect(v).toBeCloseTo(W1[i], 9));
    e2.forEach((v, i) => expect(v).toBeCloseTo(W2[i], 9));
    const L = computeLayout(cal, { ...base, hingeAngleDeg: a });
    const target: Vec3 = [0, 0.03, -0.02]; // fixed character point behind the upper display
    const u1 = projectToScreenUV(generalizedPerspective(L.planes[0].plane, e1, 0.003, 30), target);
    const u2 = projectToScreenUV(generalizedPerspective(L.planes[0].plane, e2, 0.003, 30), target);
    expect(u2[0]).toBeGreaterThan(u1[0]); // behind-screen point follows the eye (parallax)
  });

  it('FUSION-02: head still, ONLY the hinge moves → camera sees motion but fused eye does not move', () => {
    const W: Vec3 = [0.03, 0.27, 0.32];
    let maxErr = 0;
    let maxCamShift = 0;
    const first = observe(W, 90);
    for (const a of ANGLES) {
      const obs = observe(W, a);
      maxCamShift = Math.max(maxCamShift, Math.hypot(obs[0] - first[0], obs[1] - first[1], obs[2] - first[2]));
      const f = fuseEye(cal, base, 'inner', obs, a, a).world;
      maxErr = Math.max(maxErr, Math.hypot(f[0] - W[0], f[1] - W[1], f[2] - W[2]));
    }
    expect(maxCamShift).toBeGreaterThan(0.05); // the camera DID see large apparent head motion
    expect(maxErr).toBeLessThan(1e-9); // …and none of it became head motion
  });

  it('FUSION-02b: using the WRONG (current) angle for an old frame produces a measurable error; capture-time angle removes it', () => {
    const W: Vec3 = [0, 0.26, 0.3];
    const obsAt100 = observe(W, 100); // frame captured at 100°
    const wrong = fuseEye(cal, base, 'inner', obsAt100, 120, 120).world; // naive: angle at render time
    const right = fuseEye(cal, base, 'inner', obsAt100, 100, 120).world;
    expect(Math.hypot(wrong[0] - W[0], wrong[1] - W[1], wrong[2] - W[2])).toBeGreaterThan(0.01);
    expect(Math.hypot(right[0] - W[0], right[1] - W[1], right[2] - W[2])).toBeLessThan(1e-9);
  });

  it('FUSION-03: head and hinge move together → fused eye equals the true head path', () => {
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const W = lerp3([-0.1, 0.2, 0.35], [0.1, 0.3, 0.25], t);
      const a = 90 + 60 * t;
      const f = fuseEye(cal, base, 'inner', observe(W, a), a, a).world;
      f.forEach((v, k) => expect(v).toBeCloseTo(W[k], 9));
    }
  });

  it('FUSION-05: tracking lost while the hinge moves → held world eye stays put; planes still update', () => {
    const held: Vec3 = [0.02, 0.26, 0.3];
    const L1 = computeLayout(cal, { ...base, hingeAngleDeg: 100 });
    const L2 = computeLayout(cal, { ...base, hingeAngleDeg: 140 });
    expect(L1.planes[0].plane.pc).not.toEqual(L2.planes[0].plane.pc); // geometry updated
    // continuity at the hinge still holds with the held eye at the new angle
    const up = generalizedPerspective(L2.planes[0].plane, held, 0.003, 30);
    const lo = generalizedPerspective(L2.planes[1].plane, held, 0.003, 30);
    const p: Vec3 = [0.01, 0, 0];
    expect(projectToScreenUV(up, p)[0]).toBeCloseTo(projectToScreenUV(lo, p)[0], 9);
  });

  it('FUSION-07: a different camera role uses its own profile (no stale inner calibration)', () => {
    const c2 = { ...cal, cameraProfiles: { ...cal.cameraProfiles, outer: { ...cal.cameraProfiles.outer, xMm: 30, yMm: 10 } } };
    const inner = computeLayout(c2, { ...base, hingeAngleDeg: 90, cameraRole: 'inner' }).camera.position;
    const outer = computeLayout(c2, { ...base, hingeAngleDeg: 90, cameraRole: 'outer' }).camera.position;
    expect(outer[0]).toBeCloseTo(0.03);
    expect(inner[0]).toBeCloseTo(0);
  });

  it('camera on the LOWER plane does not move with the hinge', () => {
    const c3 = { ...cal, cameraProfiles: { ...cal.cameraProfiles, inner: { ...cal.cameraProfiles.inner, plane: 'lower' as const, yMm: 20 } } };
    const p1 = computeLayout(c3, { ...base, hingeAngleDeg: 90 }).camera.position;
    const p2 = computeLayout(c3, { ...base, hingeAngleDeg: 160 }).camera.position;
    expect(p1).toEqual(p2);
    expect(p1[1]).toBeCloseTo(0);
    expect(p1[2]).toBeCloseTo(0.02);
  });

  it('layout cache recomputes only when inputs change', () => {
    const c = new LayoutCache();
    c.get(cal, base, 110, 'inner', 1);
    c.get(cal, base, 110, 'inner', 1);
    c.get(cal, base, 110.5, 'inner', 1);
    expect(c.computations).toBe(2);
  });
});

describe('P2 tabletop IMU model (A5)', () => {
  // Synthetic sensor living in the UPPER half: with the lower half flat, gravity rotates about X
  // by (180 − θ) as the phone folds. Gravity reading convention: +g along +Z when flat face-up.
  const gravityForUpperHalf = (theta: number) => {
    const phi = ((180 - theta) * Math.PI) / 180;
    return { x: 0, y: 9.80665 * Math.sin(phi), z: 9.80665 * Math.cos(phi) };
  };
  it('fits from two angles and validates at a third within 3°', () => {
    const pts = [180, 90].map((a) => ({ angle: a, pitch: gravityPitchDeg(gravityForUpperHalf(a)) }));
    const r = fitImuModel(pts, { angle: 135, pitch: gravityPitchDeg(gravityForUpperHalf(135)) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.model.validationErrorDeg!).toBeLessThan(3);
    for (const a of ANGLES) expect(applyImuModel(r.model, gravityPitchDeg(gravityForUpperHalf(a)))!).toBeCloseTo(a, 6);
  });
  it('REFUSES when the sensor is in the lower (flat) half — gravity does not follow the fold', () => {
    const flat = { x: 0, y: 0.05, z: 9.8 };
    const r = fitImuModel([{ angle: 180, pitch: gravityPitchDeg(flat) }, { angle: 90, pitch: gravityPitchDeg({ ...flat, y: 0.1 }) }]);
    expect(r.ok).toBe(false);
  });
  it('requires a sufficiently large calibration span', () => {
    expect(fitImuModel([{ angle: 100, pitch: 1 }, { angle: 110, pitch: 12 }]).ok).toBe(false);
  });
  it('at-rest guard rejects moving / accelerating devices', () => {
    expect(isAtRest({ x: 0, y: 0, z: 9.8 }, 1)).toBe(true);
    expect(isAtRest({ x: 0, y: 0, z: 12 }, 1)).toBe(false);
    expect(isAtRest({ x: 0, y: 0, z: 9.8 }, 40)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Independent ground truth (AUDIT-FUSION #6): hand-computed coordinates, NOT the inverse function.
// ---------------------------------------------------------------------------
import { cameraToWorld } from '../../src/core/geometry/layout';
import { heldEye, reacquireEye, HOLD_MS, EASE_MS } from '../../src/tracking/eye-hold';

describe('fusion ground truth (hand-derived, independent of worldToCamera)', () => {
  const withCam = (patch: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ ...cal, ...extra, cameraProfiles: { ...cal.cameraProfiles, inner: { ...cal.cameraProfiles.inner, ...patch } } });
  it('θ=90°, camera 70 mm above the fold: a point 30 cm straight out of the camera is at (0, 0.07, 0.30)', () => {
    const L = computeLayout(withCam({ yMm: 70, xMm: 0 }), { ...base, hingeAngleDeg: 90 });
    const w = cameraToWorld(L, [0, 0, 0.3]);
    expect(w[0]).toBeCloseTo(0, 12); expect(w[1]).toBeCloseTo(0.07, 12); expect(w[2]).toBeCloseTo(0.3, 12);
  });
  it('θ=180° (flat): camera lies in y=0 at z=−0.07 and looks straight up', () => {
    const L = computeLayout(withCam({ yMm: 70 }), { ...base, hingeAngleDeg: 180 });
    const w = cameraToWorld(L, [0, 0, 0.3]);
    expect(w[0]).toBeCloseTo(0, 12); expect(w[1]).toBeCloseTo(0.3, 12); expect(w[2]).toBeCloseTo(-0.07, 12);
  });
  it('θ=120°: camera at 0.07·(0, sin60°, −cos60°); camera-up maps along the display', () => {
    const L = computeLayout(withCam({ yMm: 70 }), { ...base, hingeAngleDeg: 120 });
    const s60 = Math.sin(Math.PI / 3);
    expect(L.camera.position[1]).toBeCloseTo(0.07 * s60, 12);
    expect(L.camera.position[2]).toBeCloseTo(-0.035, 12);
    const up = cameraToWorld(L, [0, 0.01, 0]);
    expect(up[1] - L.camera.position[1]).toBeCloseTo(0.01 * s60, 12);
    expect(up[2] - L.camera.position[2]).toBeCloseTo(-0.005, 12);
    // out of the display = (0, cos60°, sin60°)
    const out = cameraToWorld(L, [0, 0, 0.1]);
    expect(out[1] - L.camera.position[1]).toBeCloseTo(0.05, 12);
    expect(out[2] - L.camera.position[2]).toBeCloseTo(0.1 * s60, 12);
  });
  it('hinge gap 8 mm + pitch +15° at θ=90°: camera at y = 4 mm + 70 mm, optical axis tilted up 15°', () => {
    const L = computeLayout(withCam({ yMm: 70, pitchDeg: 15 }, { hingeGapMm: 8 }), { ...base, hingeAngleDeg: 90 });
    expect(L.camera.position[1]).toBeCloseTo(0.074, 12);
    const o = cameraToWorld(L, [0, 0, 1]);
    expect(o[1] - 0.074).toBeCloseTo(Math.sin((15 * Math.PI) / 180), 12);
    expect(o[2]).toBeCloseTo(Math.cos((15 * Math.PI) / 180), 12);
  });
  it('mirroring sanity: camera +x is world +x (viewer right) for an upper-plane camera at every angle', () => {
    for (const a of ANGLES) {
      const L = computeLayout(withCam({ yMm: 50, xMm: 10 }), { ...base, hingeAngleDeg: a });
      expect(cameraToWorld(L, [0.02, 0, 0])[0]).toBeCloseTo(0.03, 12);
    }
  });
  it('lower-plane camera default sits near the FOLD (screen-top of the lower segment), looking up', () => {
    const c4 = { ...cal, cameraProfiles: { ...cal.cameraProfiles, inner: { ...cal.cameraProfiles.inner, plane: 'lower' as const, yMm: -1 } } };
    const L = computeLayout(c4, { ...base, hingeAngleDeg: 100 });
    expect(L.camera.position[2]).toBeCloseTo(0.006, 6); // cameraYmmFromTop = 6 mm from the fold
    const o = cameraToWorld(L, [0, 0, 0.2]);
    expect(o[1]).toBeCloseTo(0.2, 12);
  });
});

describe('eye continuity (AUDIT-FUSION MEDIUM-2)', () => {
  const last: Vec3 = [0.05, 0.3, 0.25];
  const def: Vec3 = [0, 0.26, 0.3];
  it('holds the last world eye for HOLD_MS, then eases to the default eye', () => {
    expect(heldEye(last, def, 0)).toEqual(last);
    expect(heldEye(last, def, HOLD_MS)).toEqual(last);
    const end = heldEye(last, def, HOLD_MS + EASE_MS);
    end.forEach((v, i) => expect(v).toBeCloseTo(def[i], 12));
    const mid = heldEye(last, def, HOLD_MS + EASE_MS / 2);
    expect(mid[0]).toBeGreaterThan(0); expect(mid[0]).toBeLessThan(0.05);
  });
  it('re-acquisition blends continuously (no jump) from the displayed eye', () => {
    const to: Vec3 = [-0.1, 0.2, 0.4];
    expect(reacquireEye(last, to, 0)).toEqual(last);
    reacquireEye(last, to, 1).forEach((v, i) => expect(v).toBeCloseTo(to[i], 12));
    let prev = reacquireEye(last, to, 0);
    for (let k = 0.05; k <= 1; k += 0.05) {
      const cur = reacquireEye(last, to, k);
      expect(Math.hypot(cur[0] - prev[0], cur[1] - prev[1], cur[2] - prev[2])).toBeLessThan(0.03);
      prev = cur;
    }
  });
});
