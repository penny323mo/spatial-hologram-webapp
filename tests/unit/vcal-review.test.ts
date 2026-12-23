/**
 * D06-C §C11 — independent review R19 / R20 / R22 (docs/DIRECTIVE_06_SPEC.md §C11.3).
 * Everything here goes through the PRODUCTION pieces: the STEP 4 targets (sightTargetFor), the solver the controller
 * calls (solveVisual), the profile update (scaleOffsetUpdate), the CalibrationStore (write → a NEW store reads it back
 * = a reload), computeLayout and the existing estimator. Only the viewer is simulated: a TRUE eye that stops where the
 * sight line looks straight on the true geometry, plus a human aim error.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AXIS_CAL_VERSION, CalibrationStore, type Calibration } from '../../src/calibration/calibration';
import { cameraToWorld, computeLayout, type SpatialLayout } from '../../src/core/geometry/layout';
import { estimateEye } from '../../src/tracking/head-estimator';
import { fitScaleOffset, scaleOffsetUpdate, sightPlane, sightTargetFor, solveVisual, straightX, writeVisual, AIM_SIGMA_M, type SightObs, type VisualSolve } from '../../src/setup/visual-calibration';
import { calFor, observe, RAW, TRUE, type CalErr, type Truth, type V } from './helpers/viewer-sim';
import { mkdirSync, writeFileSync } from 'node:fs';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot();

// ---- a reloadable store (node has no localStorage) --------------------------------------------------------------
const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
const KEY = 'spatial-hologram.calibration';
beforeEach(() => mem.clear());

const truth: Truth = { side: 'left', hingeDeg: 120 }; // the reviewer's case: 669 × 951, hinge 120°, left camera
const VIEW_W = 669, VIEW_H = 951;
const EYE_Y = 0.25, EYE_Z = 0.42;
const VIEWS: V[] = [[-0.08, EYE_Y, EYE_Z], [0, EYE_Y, EYE_Z], [0.08, EYE_Y, EYE_Z]];

/** a stored, VALID calibration (returning user) for the app's belief `e` */
function storeWith(e: CalErr = {}, valid = true): CalibrationStore {
  const c = calFor(truth, e);
  const inner = { ...c.cameraProfiles.inner, ...(valid ? { axisCalibrated: true, axisVersion: AXIS_CAL_VERSION, directionConfirmed: true, centreCalibrated: true } : {}) };
  const cal: Calibration = { ...c, deviceConfirmed: true, setupComplete: valid, hingeAngleDeg: truth.hingeDeg, cameraProfiles: { ...c.cameraProfiles, inner } };
  mem.set(KEY, JSON.stringify(cal));
  return new CalibrationStore('iphone-duo-inner');
}
const reload = () => new CalibrationStore('iphone-duo-inner');
const layoutOf = (cal: Calibration): SpatialLayout => computeLayout(cal, { viewportW: VIEW_W, viewportH: VIEW_H, segments: [], estimatedFoldY: VIEW_H / 2, hingeAngleDeg: truth.hingeDeg, cameraRole: 'inner' });
/** what the app tracks for a TRUE eye with the STORED calibration (its IPD, HFOV, xGain, camera position) */
function tracked(cal: Calibration, eye: V, viewerIpdM: number): number[] {
  const cp = cal.cameraProfiles.inner;
  const o = observe(eye, truth, { ipdM: viewerIpdM });
  const est = estimateEye(o.lms, RAW.w, RAW.h, { hfovDeg: cp.hfovDeg, ipdM: cal.ipdMm / 1000, depthScale: cp.depthScale, mirrorX: cp.mirrorX, rotationDeg: cp.rotation, k1: cp.k1, xGain: cp.xGain }, o.yawCam);
  return [...cameraToWorld(layoutOf(cal), est!.position)];
}
const err3d = (cal: Calibration, viewerIpdM: number) => VIEWS.map((v) => { const t = tracked(cal, v, viewerIpdM); return Math.hypot(t[0] - v[0], t[1] - v[1], t[2] - v[2]) * 1000; });

/** STEP 4 as production runs it: target for each side from the app layout; the person stops where the line looks
 *  straight (TRUE geometry = the same display planes here) + aim error; the app records its tracked eye */
function alignments(cal: Calibration, viewerIpdM: number, aim: { left: number; right: number; centre: number }) {
  const L = layoutOf(cal);
  const one = (side: 'left' | 'right' | 'centre'): SightObs & { trueX: number } => {
    const t = sightTargetFor(L, side);
    const x = straightX(t, EYE_Y, EYE_Z, L.planes)! + aim[side];
    return { tracked: tracked(cal, [x, EYE_Y, EYE_Z], viewerIpdM), plane: sightPlane(t, L.planes)!, trueX: x };
  };
  return { left: one('left'), right: one('right'), centre: one('centre'), cam: [...L.camera.position] };
}

/** REPLICA of 5a0ff6b SetupController.vcalFinish (lines 286–317) — the code under review, kept for the BEFORE numbers */
function oldFinish(store: CalibrationStore, viewerIpdM: number, aim: { left: number; right: number }) {
  const a = alignments(store.value, viewerIpdM, { ...aim, centre: 0 });
  const obs = [a.left, a.right];
  const fit = fitScaleOffset(obs, a.cam)!;
  const motion = a.right.tracked[0] - a.left.tracked[0];
  const plausible = fit.s >= 0.75 && fit.s <= 1.3 && Math.abs(fit.b) <= 0.025;
  const better = fit.rms <= fit.rmsBefore + 1e-6;
  let applied = false;
  if (motion > 0 && plausible && better) {
    const ipdMm = store.value.ipdMm / fit.s, xCorrectionMm = store.value.cameraProfiles.inner.xCorrectionMm - fit.b * 1000; // the OLD offset formula (−b)
    store.update({ ipdMm });
    store.updateCamera('inner', { xCorrectionMm }, false);
    applied = true;
  }
  return { fit, applied, confidence: applied ? 'high' : 'kept' /* lines + ground confirmed in the reviewer's walk */ };
}

const R = (x: number, d = 2) => +x.toFixed(d);
const evidence: Record<string, unknown> = {};
const save = () => { mkdirSync(`${EV_ROOT}/d06c`, { recursive: true }); writeFileSync(`${EV_ROOT}/d06c/review-r19-r22.json`, JSON.stringify(evidence, null, 1)); };

describe('R19 BEFORE — the 5a0ff6b solve with a human aim error (replica of the reviewed code)', () => {
  it('AC-R19e: two alignments, two unknowns → the same-sample residual is always 0, so "better" always passes', () => {
    const rows: unknown[] = [];
    for (const eL of [-2, -1, 0, 1, 2]) for (const eR of [-2, -1, 0, 1, 2]) {
      const st = storeWith();
      const a = alignments(st.value, TRUE.ipdM, { left: eL / 1000, right: eR / 1000, centre: 0 });
      const f = fitScaleOffset([a.left, a.right], a.cam)!;
      expect(f.rms).toBeLessThan(1e-9);
      rows.push({ eL, eR, rmsMm: f.rms * 1000, rmsBeforeMm: R(f.rmsBefore * 1000, 3) });
    }
    evidence.R19e_sameSampleResidual = rows;
  });
  it('the reviewer\'s ±79 / ±78 mm cases (stopping 1 / 2 mm short on both sides) — written, reloaded, measured', () => {
    const out: Record<string, unknown> = {};
    for (const short of [1, 2]) {
      const st = storeWith();
      const before = err3d(st.value, TRUE.ipdM);
      const r = oldFinish(st, TRUE.ipdM, { left: short / 1000, right: -short / 1000 });
      const re = reload().value;
      const after = err3d(re, TRUE.ipdM);
      out[`short_${short}mm`] = { s: R(r.fit.s, 4), bMm: R(r.fit.b * 1000), applied: r.applied, confidence: r.confidence, ipdMm: R(re.ipdMm), errBeforeMm: before.map((x) => R(x)), errAfterMm_x_m80_0_p80: after.map((x) => R(x)) };
    }
    evidence.R19_before = out;
    console.log('[R19 BEFORE]', JSON.stringify(out));
    save();
  });
});

/** AFTER: production solve (solveVisual) + production write (writeVisual) → reload */
function newFinish(store: CalibrationStore, viewerIpdM: number, aim: { left: number; right: number; centre: number }) {
  const a = alignments(store.value, viewerIpdM, aim);
  const r = solveVisual([a.left, a.right], a.centre, a.cam, { ipdMm: store.value.ipdMm, xCorrectionMm: store.value.cameraProfiles.inner.xCorrectionMm });
  writeVisual(store, 'inner', r, AXIS_CAL_VERSION, 110);
  return r;
}
const summary = (r: VisualSolve) => ({ outcome: r.outcome, ipd: r.ipd, s: R(r.s, 4), bMm: R(r.b * 1000), sdS: r.sdS === null ? null : R(r.sdS, 4), sdBmm: r.sdB === null ? null : R(r.sdB * 1000), checkMm: r.validation && R(r.validation.residChosenMm) });

describe('R19 AFTER — tolerance + held-out centre check (production solveVisual / writeVisual, write → reload)', () => {
  it('the design: how well can two alignments separate scale from offset? (recorded)', () => {
    const st = storeWith();
    const a = alignments(st.value, TRUE.ipdM, { left: 0, right: 0, centre: 0 });
    const r = solveVisual([a.left, a.right], a.centre, a.cam, { ipdMm: 63, xCorrectionMm: 0 });
    const lever = Math.abs((a.cam[0] - a.left.plane.a - a.left.plane.k * a.cam[1]) - (a.cam[0] - a.right.plane.a - a.right.plane.k * a.cam[1]));
    evidence.R19_design = { scaleLeverMm: R(lever * 1000), aimSigmaMm: AIM_SIGMA_M * 1000, sdScale: R(r.sdS!, 4), ipdChangeNeededToBeSignificantMm: R(63 / (1 - 2 * r.sdS!) - 63), sdOffsetMm_sFixed: R(r.sdB! * 1000) };
    console.log('[R19 design]', JSON.stringify(evidence.R19_design));
  });
  it('AC-R19a / b: correct calibration, aim errors eL, eR ∈ {−2…2} mm → ≤ 5 mm at x −80 / 0 / +80 after reload', () => {
    const rows: unknown[] = [];
    let worst = 0;
    for (const eL of [-2, -1, 0, 1, 2]) for (const eR of [-2, -1, 0, 1, 2]) {
      const st = storeWith();
      const r = newFinish(st, TRUE.ipdM, { left: eL / 1000, right: eR / 1000, centre: 0 });
      const after = err3d(reload().value, TRUE.ipdM);
      worst = Math.max(worst, ...after);
      rows.push({ eL, eR, ...summary(r), errAfterMm: after.map((x) => R(x)) });
      for (const e of after) expect(e, `eL ${eL} eR ${eR}`).toBeLessThanOrEqual(5);
    }
    const pick = (eL: number, eR: number) => rows.find((x) => (x as { eL: number }).eL === eL && (x as { eR: number }).eR === eR);
    evidence.R19_after = { worstMm: R(worst), reviewer_79: pick(1, -1), reviewer_78: pick(2, -2), all: rows };
    console.log('[R19 AFTER] worst', R(worst), 'mm · ±79', JSON.stringify(pick(1, -1)), '· ±78', JSON.stringify(pick(2, -2)));
    save();
  });
  it('AC-R19c: real faults with aim errors {−2, 0, 2} mm — never worse than before (+1 mm); inset only → centre ≤ 3 mm', () => {
    const faults: [string, CalErr, number][] = [
      ['camera inset +5 mm', { insetErrMm: 5 }, TRUE.ipdM],
      ['viewer IPD 69 mm (app 63)', {}, 0.069],
      ['IPD 69 + inset +5 mm', { insetErrMm: 5 }, 0.069],
    ];
    const out: Record<string, unknown[]> = {};
    for (const [name, e, ipd] of faults) {
      out[name] = [];
      for (const eL of [-2, 0, 2]) for (const eR of [-2, 0, 2]) {
        const st = storeWith(e);
        const before = err3d(st.value, ipd);
        const r = newFinish(st, ipd, { left: eL / 1000, right: eR / 1000, centre: 0 });
        const after = err3d(reload().value, ipd);
        out[name].push({ eL, eR, ...summary(r), before: before.map((x) => R(x)), after: after.map((x) => R(x)) });
        after.forEach((x, i) => expect(x, `${name} eL ${eL} eR ${eR} view ${i}`).toBeLessThanOrEqual(before[i] + 1));
        if (name === 'camera inset +5 mm') expect(after[1], `${name} eL ${eL} eR ${eR} centre`).toBeLessThanOrEqual(3);
      }
    }
    evidence.R19c_faults = out;
    for (const [k, v] of Object.entries(out)) console.log('[R19c]', k, JSON.stringify(v.find((x) => (x as { eL: number }).eL === 0 && (x as { eR: number }).eR === 0)));
    save();
  });
  it('AC-R19d: the held-out centre alignment 6 mm off → nothing applied, the stored setting unchanged byte-for-byte', () => {
    const st = storeWith({ insetErrMm: 5 });
    const was = mem.get(KEY);
    const r = newFinish(st, TRUE.ipdM, { left: 0, right: 0, centre: 0.006 + 0.005 /* + the 5 mm fault the check already shows */ });
    expect(r.outcome).toBe('rejected');
    expect(mem.get(KEY)).toBe(was);
    evidence.R19d = summary(r);
  });
});

describe('R20: a rejected result writes nothing (first use: nothing becomes calibrated)', () => {
  it('first use (no valid setting) + rejected → axis / direction / centre flags stay false', () => {
    const st = storeWith({}, false);
    const r = newFinish(st, TRUE.ipdM, { left: 0.03, right: 0, centre: 0 });
    expect(['rejected', 'mirrored']).toContain(r.outcome);
    const cp = reload().value.cameraProfiles.inner;
    expect({ a: cp.axisCalibrated, d: cp.directionConfirmed, c: cp.centreCalibrated }).toEqual({ a: false, d: false, c: false });
  });
});

describe('R22: the offset written to the profile, reloaded, through the real estimator', () => {
  it('AC-R22: exact alignments, app IPD 69 vs viewer 63 and inset −5 mm — ungated update with −b/s vs the old −b', () => {
    const e: CalErr = { ipdErrM: 0.006, insetErrMm: -5 };
    const res: Record<string, unknown> = {};
    for (const [label, formula] of [['new −b/s', 'new'], ['old −b', 'old']] as const) {
      const st = storeWith(e);
      const before = err3d(st.value, TRUE.ipdM);
      const a = alignments(st.value, TRUE.ipdM, { left: 0, right: 0, centre: 0 });
      const f = fitScaleOffset([a.left, a.right], a.cam)!;
      const cur = { ipdMm: st.value.ipdMm, xCorrectionMm: st.value.cameraProfiles.inner.xCorrectionMm };
      const u = formula === 'new' ? scaleOffsetUpdate(f, cur) : { ipdMm: cur.ipdMm / f.s, xCorrectionMm: cur.xCorrectionMm - f.b * 1000 };
      st.update({ ipdMm: u.ipdMm });
      st.updateCamera('inner', { xCorrectionMm: u.xCorrectionMm }, false);
      const after = err3d(reload().value, TRUE.ipdM);
      res[label] = { s: R(f.s, 4), bMm: R(f.b * 1000), written: { ipdMm: R(u.ipdMm), xCorrectionMm: R(u.xCorrectionMm) }, before: before.map((x) => R(x)), afterReload: after.map((x) => R(x)) };
      if (formula === 'new') for (const x of after) expect(x).toBeLessThanOrEqual(1);
    }
    evidence.R22 = res;
    console.log('[R22]', JSON.stringify(res));
    save();
  });
});
