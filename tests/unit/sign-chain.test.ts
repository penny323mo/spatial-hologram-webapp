/**
 * Directive 03 §3 — full sign-convention chain, against an INDEPENDENT physical image model:
 *   viewer world position → physical lens (hand-derived pose) → image formation (selfie optics,
 *   sensor rotation, optional stream mirroring) → raw landmarks → motion-driven calibration →
 *   estimateEye (rotation + mirror) → camera mount → world eye.
 * Conventions under test: viewer LEFT ⇒ world X decreases; RIGHT ⇒ increases; UP ⇒ world Y increases.
 * The image model below never calls production code: lens pose is derived by hand (as in
 * camera-mount.test.ts), optics are written out explicitly.
 */
import { describe, expect, it } from 'vitest';
import { defaultCalibration } from '../../src/calibration/calibration';
import { cameraToWorld, computeLayout } from '../../src/core/geometry/layout';
import type { Vec3 } from '../../src/core/math/vec3';
import { DUO_MODEL } from '../../src/device/duo-model';
import { AxisCalibrator } from '../../src/setup/axis-calibrator';
import { estimateEye, uprightPoint } from '../../src/tracking/head-estimator';

type Rot = 0 | 90 | 180 | 270;
const W_CSS = 669;
const H_CSS = 951;
const D = (d: number) => (d * Math.PI) / 180;
const FW = 640;
const FH = 480;
const HFOV = 62;
const IPD = 0.063;

/** hand-derived lens pose (see camera-mount.test.ts truthPose), bend radius 0 */
function lens(theta: number, side: 'left' | 'right', panel: 'upper' | 'lower', insetMm: number, fromFoldMm: number) {
  const W = (W_CSS * DUO_MODEL.mmPerCssPx.value) / 1000;
  const phi = D(180 - theta);
  const xSide = side === 'right' ? W / 2 - insetMm / 1000 : -(W / 2 - insetMm / 1000);
  const s = fromFoldMm / 1000;
  if (panel === 'upper') {
    // upper display: direction up the panel û = (0, sinφ, −cosφ), normal n̂ = (0, cosφ, sinφ)
    return { C: [xSide, s * Math.sin(phi), -s * Math.cos(phi)] as Vec3, right: [1, 0, 0] as Vec3, up: [0, Math.sin(phi), -Math.cos(phi)] as Vec3, out: [0, Math.cos(phi), Math.sin(phi)] as Vec3 };
  }
  // camera half on the table: lens on the lower display, looking up (+Y); display-up toward the fold (−Z)
  return { C: [xSide, 0, s] as Vec3, right: [1, 0, 0] as Vec3, up: [0, 0, -1] as Vec3, out: [0, 1, 0] as Vec3 };
}

/** inverse of uprightPoint for normalised coordinates (sensor rotation) */
function rawFromUpright(u: number, v: number, rot: Rot): { x: number; y: number } {
  switch (rot) {
    case 0: return { x: u, y: v };
    case 90: return { x: v, y: 1 - u };
    case 180: return { x: 1 - u, y: 1 - v };
    case 270: return { x: 1 - v, y: u };
  }
}

/** physical image of a world point: selfie optics (viewer's right → image LEFT unless the stream is mirrored) */
function image(Lp: ReturnType<typeof lens>, P: Vec3, rot: Rot, streamMirrored: boolean): { x: number; y: number } {
  const d: Vec3 = [P[0] - Lp.C[0], P[1] - Lp.C[1], P[2] - Lp.C[2]];
  const xc = d[0] * Lp.right[0] + d[1] * Lp.right[1] + d[2] * Lp.right[2];
  const yc = d[0] * Lp.up[0] + d[1] * Lp.up[1] + d[2] * Lp.up[2];
  const zc = d[0] * Lp.out[0] + d[1] * Lp.out[1] + d[2] * Lp.out[2];
  // upright frame dimensions depend on the sensor rotation
  const Wu = rot === 90 || rot === 270 ? FH : FW;
  const Hu = rot === 90 || rot === 270 ? FW : FH;
  const f = Wu / 2 / Math.tan(D(HFOV / 2));
  const uPx = Wu / 2 + (streamMirrored ? 1 : -1) * (f * xc) / zc;
  const vPx = Hu / 2 - (f * yc) / zc;
  return rawFromUpright(uPx / Wu, vPx / Hu, rot);
}

function landmarks(Lp: ReturnType<typeof lens>, eye: Vec3, rot: Rot, mir: boolean) {
  // eyes separated along world X (viewer faces the phone); mouth 7 cm below
  const eR = image(Lp, [eye[0] - IPD / 2, eye[1], eye[2]], rot, mir); // subject's right eye
  const eL = image(Lp, [eye[0] + IPD / 2, eye[1], eye[2]], rot, mir);
  const mouth = image(Lp, [eye[0], eye[1] - 0.07, eye[2] + 0.01], rot, mir);
  const lms = Array.from({ length: 478 }, () => ({ ...mouth }));
  lms[468] = eR;
  lms[473] = eL;
  return { lms, eR, eL, mouth };
}

describe('uprightPoint inverse used by the image model', () => {
  it('round-trips for all rotations', () => {
    for (const rot of [0, 90, 180, 270] as Rot[]) {
      const raw = rawFromUpright(0.3, 0.7, rot);
      const W = rot === 90 || rot === 270 ? FH : FW;
      const H = rot === 90 || rot === 270 ? FW : FH;
      const u = uprightPoint(raw, FW, FH, rot);
      expect(u.w).toBe(W);
      expect(u.h).toBe(H);
      expect(u.x / u.w).toBeCloseTo(0.3, 9);
      expect(u.y / u.h).toBeCloseTo(0.7, 9);
    }
  });
});

describe('end-to-end sign chain (Directive 03 §3)', () => {
  const cases: { theta: number; side: 'left' | 'right'; panel: 'upper' | 'lower'; rot: Rot; mir: boolean }[] = [];
  for (const theta of [105, 120, 135]) for (const side of ['left', 'right'] as const) for (const panel of ['upper', 'lower'] as const) for (const rot of [0, 90, 180, 270] as Rot[]) for (const mir of [false, true]) cases.push({ theta, side, panel, rot, mir });

  it(`${cases.length} physical configurations: calibration from physical motion, then LEFT⇒X↓, RIGHT⇒X↑, UP⇒Y↑, and world eye ≈ truth`, () => {
    const failures: string[] = [];
    for (const c of cases) {
      const Lp = lens(c.theta, c.side, c.panel, 6, 18);
      // production layout for the same physical pose
      const cal = { ...defaultCalibration('iphone-duo-inner'), displayMode: 'dual' as const, cameraSideWhenUp: (c.panel === 'lower' ? (c.side === 'left' ? 'right' : 'left') : c.side) as 'left' | 'right', cameraRefOrientation: 'portrait-primary', cameraEdgeInsetMm: 6, cameraFromFoldMm: 18, bendRadiusMm: 0 };
      const L = computeLayout(cal, { viewportW: W_CSS, viewportH: H_CSS, segments: [], estimatedFoldY: H_CSS / 2, hingeAngleDeg: c.theta, orientationType: c.panel === 'lower' ? 'portrait-secondary' : 'portrait-primary' });
      // viewer home position: in front of the camera half, comfortable distance
      const home: Vec3 = c.panel === 'upper' ? [0, 0.22, 0.32] : [0, 0.34, 0.12];
      // ---- calibration from the viewer's PHYSICAL motion (world X), human timing --------------
      const calib = new AxisCalibrator();
      let pos = 0;
      let state = calib.state;
      let from = 0;
      let target = 0;
      let t0 = 0;
      const TGT: Record<string, number> = { CENTRE: 0, LEFT: -0.09, RETURN_1: 0, RIGHT: 0.09, RETURN_2: 0, VALIDATE: -0.05 };
      for (let t = 0; t < 60000 && calib.state !== 'DONE' && calib.state !== 'FAILED'; t += 1000 / 30) {
        if (calib.state !== state) {
          state = calib.state;
          from = pos;
          target = TGT[state] ?? 0;
          t0 = t + 900; // reaction delay
        }
        pos = from + (target - from) * Math.min(1, Math.max(0, (t - t0) / 700));
        const { eR, eL, mouth } = landmarks(Lp, [home[0] + pos, home[1], home[2]], c.rot, c.mir);
        calib.push({ frameTs: t, eye: { x: (eR.x + eL.x) / 2, y: (eR.y + eL.y) / 2 }, mouth, aspect: FW / FH, ipd: Math.hypot((eR.x - eL.x) * (FW / FH), eR.y - eL.y) });
      }
      const st = calib.status();
      const tag = `θ${c.theta}/${c.side}/${c.panel}/rot${c.rot}/mir${c.mir}`;
      if (st.state !== 'DONE') {
        failures.push(`${tag}: calibration ${st.state} ${st.failure ?? ''}`);
        continue;
      }
      const cfg = { hfovDeg: HFOV, ipdM: IPD, depthScale: 1, mirrorX: st.result!.mirrorX, rotationDeg: st.result!.rotation };
      const world = (E: Vec3) => {
        const est = estimateEye(landmarks(Lp, E, c.rot, c.mir).lms, FW, FH, cfg)!;
        return cameraToWorld(L, est.position);
      };
      const w0 = world(home);
      const wL = world([home[0] - 0.05, home[1], home[2]]);
      const wR = world([home[0] + 0.05, home[1], home[2]]);
      const wU = world([home[0], home[1] + 0.04, home[2]]);
      if (!(wL[0] < w0[0] - 0.03)) failures.push(`${tag}: LEFT did not decrease world X`);
      if (!(wR[0] > w0[0] + 0.03)) failures.push(`${tag}: RIGHT did not increase world X`);
      if (!(wU[1] > w0[1] + 0.02)) failures.push(`${tag}: UP did not increase world Y`);
      const err = Math.hypot(w0[0] - home[0], w0[1] - home[1], w0[2] - home[2]);
      if (err > 0.005) failures.push(`${tag}: world eye error ${(err * 1000).toFixed(1)} mm`);
    }
    expect(failures).toEqual([]);
  });
});
