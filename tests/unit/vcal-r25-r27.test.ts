/**
 * D06-C §C12 — independent review R25 / R26 / R27 (docs/DIRECTIVE_06_SPEC.md §C12.3).
 * Production pieces only: sightTargetFor / sightPlane / straightX (geometry), solveVisual + writeVisual (the decision
 * and the ONE write path vcalFinish uses), SightSampler (the tap gate the controller uses), sightGeometry /
 * geometryDriftM (the R26 binding), CalibrationStore (draft / commit; a NEW store = a reload), computeLayout and the
 * existing estimator. The viewer is simulated; the reviewer's cases inject the TRACKED eye directly (as reported).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AXIS_CAL_VERSION, CalibrationStore, type Calibration } from '../../src/calibration/calibration';
import { cameraToWorld, computeLayout, type SpatialLayout } from '../../src/core/geometry/layout';
import { estimateEye } from '../../src/tracking/head-estimator';
import * as VC from '../../src/setup/visual-calibration';
import { sightPlane, sightTargetFor, solveVisual, straightX, writeVisual, type SightObs, type VisualSolve } from '../../src/setup/visual-calibration';
import { calFor, observe, RAW, TRUE, type Truth, type V } from './helpers/viewer-sim';
import { mkdirSync, writeFileSync } from 'node:fs';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot();

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
const KEY = 'spatial-hologram.calibration';
beforeEach(() => mem.clear());
const VIEW_W = 669, VIEW_H = 951;
const R = (x: number, d = 2) => +x.toFixed(d);
const evidence: Record<string, unknown> = {};
const save = () => { mkdirSync(`${EV_ROOT}/d06c`, { recursive: true }); writeFileSync(`${EV_ROOT}/d06c/review-r25-r27.json`, JSON.stringify(evidence, null, 1)); };

/** a stored VALID calibration (returning user) for camera side / hinge, lateral correction xc (mm) */
function storeWith(truth: Truth, xc = 0): CalibrationStore {
  const c = calFor(truth);
  const inner = { ...c.cameraProfiles.inner, xCorrectionMm: xc, axisCalibrated: true, axisVersion: AXIS_CAL_VERSION, directionConfirmed: true, centreCalibrated: true };
  const cal: Calibration = { ...c, deviceConfirmed: true, setupComplete: true, hingeAngleDeg: truth.hingeDeg, cameraProfiles: { ...c.cameraProfiles, inner } };
  mem.set(KEY, JSON.stringify(cal));
  return new CalibrationStore('iphone-duo-inner');
}
const reload = () => new CalibrationStore('iphone-duo-inner');
const layoutOf = (cal: Calibration, hinge: number): SpatialLayout => computeLayout(cal, { viewportW: VIEW_W, viewportH: VIEW_H, segments: [], estimatedFoldY: VIEW_H / 2, hingeAngleDeg: hinge, cameraRole: 'inner' });
const SIDES = ['centre', 'left', 'right'] as const;

/** the reviewer's form: TRACKED eye x (mm) for centre / left / right at (y, z) → production solve + write */
function solveTracked(st: CalibrationStore, hinge: number, xs: number[], y = 0.25, z = 0.42): VisualSolve {
  const L = layoutOf(st.value, hinge);
  const o = (i: number): SightObs => ({ tracked: [xs[i] / 1000, y, z], plane: sightPlane(sightTargetFor(L, SIDES[i]), L.planes)! });
  const r = solveVisual([o(1), o(2)], o(0), [...L.camera.position], { ipdMm: st.value.ipdMm, xCorrectionMm: st.value.cameraProfiles.inner.xCorrectionMm });
  writeVisual(st, 'inner', r, AXIS_CAL_VERSION, 110);
  return r;
}
const profile = (c: Calibration) => { const p = c.cameraProfiles.inner; return { xCorrectionMm: R(p.xCorrectionMm, 3), axisCalibrated: p.axisCalibrated, directionConfirmed: p.directionConfirmed, centreCalibrated: p.centreCalibrated, setupComplete: c.setupComplete }; };
const HIGH = (r: VisualSolve) => r.outcome === 'applied' || r.outcome === 'unchanged';
const brief = (r: VisualSolve) => ({ outcome: r.outcome, code: (r as { code?: string }).code ?? null, bMm: R(r.b * 1000), check: r.validation && R(r.validation.residChosenMm), consistency: (r as { consistency?: unknown }).consistency ?? null });

describe('R25 — wrong left / right alignments (reviewer geometry: 669 × 951, hinge 120°, left camera, eye y 250 z 420)', () => {
  const truth: Truth = { side: 'left', hingeDeg: 120 };
  it('AC-R25a: [0,−80,80] completes; the reviewer\'s wrong patterns never get HIGH and change nothing (after reload)', () => {
    const rows: Record<string, unknown> = {};
    const control = solveTracked(storeWith(truth), 120, [0, -80, 80]);
    rows['[0,-80,80]'] = brief(control);
    for (const xs of [[0, -1, 1], [0, -5, 5], [0, -40, 40], [0, -150, 150], [0, -5, 7]]) {
      const st = storeWith(truth);
      const was = mem.get(KEY);
      const r = solveTracked(st, 120, xs);
      rows[JSON.stringify(xs)] = { ...brief(r), profileAfterReload: profile(reload().value), keyUnchanged: mem.get(KEY) === was };
    }
    evidence.R25a = rows;
    console.log('[R25a]', JSON.stringify(rows));
    save();
    expect(HIGH(control), 'normal control group completes').toBe(true);
    for (const [k, v] of Object.entries(rows)) {
      if (k === '[0,-80,80]') continue;
      expect((v as { outcome: string }).outcome, k).not.toMatch(/applied|unchanged/);
      expect((v as { keyUnchanged: boolean }).keyUnchanged, `${k} stored profile byte-identical`).toBe(true);
    }
  });
  it('AC-R25b: a valid 4 mm setting + [2, −10, 20] → rejected; 4 mm and the flags survive the reload', () => {
    const st = storeWith(truth, 4);
    const was = mem.get(KEY);
    const r = solveTracked(st, 120, [2, -10, 20]);
    const after = profile(reload().value);
    evidence.R25b = { ...brief(r), afterReload: after, keyUnchanged: mem.get(KEY) === was };
    console.log('[R25b]', JSON.stringify(evidence.R25b));
    save();
    expect(HIGH(r)).toBe(false);
    expect(after).toEqual({ xCorrectionMm: 4, axisCalibrated: true, directionConfirmed: true, centreCalibrated: true, setupComplete: true });
    expect(mem.get(KEY)).toBe(was);
  });
  it('rejection reasons are told apart (span / centre / offset / mirrored)', () => {
    const codes = {
      span: solveTracked(storeWith(truth), 120, [0, -5, 5]),
      centre: solveTracked(storeWith(truth), 120, [12, -80, 80]),
      offset: solveTracked(storeWith(truth), 120, [40, -40, 120]),
      mirrored: solveTracked(storeWith(truth), 120, [0, 80, -80]),
    };
    const got = Object.fromEntries(Object.entries(codes).map(([k, r]) => [k, (r as { code?: string }).code]));
    evidence.R25_codes = got;
    save();
    expect(got).toEqual({ span: 'span', centre: 'centre', offset: 'offset', mirrored: 'mirrored' });
  });
});

/** the true camera / estimator path for any geometry (camera side, hinge) — tracked eye for a TRUE eye */
function trackedFor(cal: Calibration, truth: Truth, eye: V): number[] {
  const cp = cal.cameraProfiles.inner;
  const o = observe(eye, truth, { ipdM: TRUE.ipdM });
  const est = estimateEye(o.lms, RAW.w, RAW.h, { hfovDeg: cp.hfovDeg, ipdM: cal.ipdMm / 1000, depthScale: cp.depthScale, mirrorX: cp.mirrorX, rotationDeg: cp.rotation, k1: cp.k1, xGain: cp.xGain }, o.yawCam);
  return [...cameraToWorld(layoutOf(cal, truth.hingeDeg), est!.position)];
}

describe('AC-R25d — other eye heights, distances, hinge angles and camera sides', () => {
  it('correct alignments (aim −2 / 0 / +2 mm) complete with ≤ 5 mm error; the wrong patterns scaled to each geometry are rejected', () => {
    const rows: unknown[] = [];
    const fails: string[] = [];
    for (const side of ['left', 'right'] as const) for (const hinge of [100, 120, 140]) for (const y of [0.2, 0.25, 0.3]) for (const z of [0.35, 0.42, 0.55]) {
      const truth: Truth = { side, hingeDeg: hinge };
      const L = layoutOf(storeWith(truth).value, hinge);
      const exp = SIDES.map((s) => straightX(sightTargetFor(L, s), y, z, L.planes)!); // the geometry's own expected positions
      // correct: the person aims with an error; the app tracks the TRUE eye through the real estimator
      for (const [eL, eR] of [[-2, 2], [2, -2], [0, 0]]) {
        const st = storeWith(truth);
        const aim = [0, eL / 1000, eR / 1000];
        const obs = SIDES.map((s, i) => ({ tracked: trackedFor(st.value, truth, [exp[i] + aim[i], y, z]), plane: sightPlane(sightTargetFor(L, s), L.planes)! }));
        const r = solveVisual([obs[1], obs[2]], obs[0], [...L.camera.position], { ipdMm: st.value.ipdMm, xCorrectionMm: 0 });
        writeVisual(st, 'inner', r, AXIS_CAL_VERSION, 110);
        const re = reload().value;
        const err = [-0.08, 0, 0.08].map((x) => { const t = trackedFor(re, truth, [x, y, z]); return Math.hypot(t[0] - x, t[1] - y, t[2] - z) * 1000; });
        if (!HIGH(r) || Math.max(...err) > 5) fails.push(`correct ${side} ${hinge}° y${y} z${z} aim ${eL}/${eR}: ${r.outcome} ${(r as { code?: string }).code} err ${err.map((e) => R(e)).join('/')}`);
        rows.push({ side, hinge, y, z, eL, eR, outcome: r.outcome, maxErrMm: R(Math.max(...err)) });
      }
      // wrong: the reviewer's patterns relative to this geometry's expected positions (tracked eye injected)
      const rel = (fL: number, fR: number, dC = 0) => [exp[0] * 1000 + dC, (exp[0] + fL * (exp[1] - exp[0])) * 1000, (exp[0] + fR * (exp[2] - exp[0])) * 1000];
      for (const [name, xs] of [['1/80', rel(1 / 80, 1 / 80)], ['5/80', rel(5 / 80, 5 / 80)], ['40/80', rel(0.5, 0.5)], ['150/80', rel(150 / 80, 150 / 80)], ['5,7/80', rel(5 / 80, 7 / 80)], ['2;10,20/80', rel(10 / 80, 20 / 80, 2)]] as [string, number[]][]) {
        const st = storeWith(truth, 4);
        const was = mem.get(KEY);
        const r = solveTracked(st, hinge, xs, y, z);
        if (HIGH(r) || mem.get(KEY) !== was) fails.push(`wrong ${name} ${side} ${hinge}° y${y} z${z}: ${r.outcome}`);
      }
    }
    evidence.R25d = { cases: rows.length, failures: fails, sample: rows.slice(0, 6) };
    console.log('[R25d] correct cases', rows.length, 'failures', fails.length, fails.slice(0, 8));
    save();
    expect(fails).toEqual([]);
  });
});

describe('AC-R25e — the tap gate (production SightSampler): fresh, stable, never reused', () => {
  const S = (VC as unknown as { SightSampler: new () => { restart(now: number): void; lost(now: number): void; push(s: { t: number; frameTs: number; eye: number[] }): void; take(now: number): { ok: boolean; reason?: string; eye?: number[]; frames?: number } } }).SightSampler;
  const feed = (s: InstanceType<typeof S>, from: number, to: number, x: (t: number) => number, dt = 33, f0 = { n: 0 }) => { for (let t = from; t <= to; t += dt) s.push({ t, frameTs: ++f0.n, eye: [x(t), 0.25, 0.42] }); };
  it('still head ≥ 400 ms → accepted (window mean); rapid tap / frozen / loss / moving / reuse → refused', () => {
    expect(typeof S, 'SightSampler exists').toBe('function');
    const out: Record<string, unknown> = {};
    const f = { n: 0 };
    { const s = new S(); s.restart(0); feed(s, 0, 600, () => -0.08, 33, f); const r = s.take(600); out.still = r; expect(r.ok).toBe(true); expect(r.eye![0]).toBeCloseTo(-0.08, 6); }
    { const s = new S(); s.restart(0); feed(s, 0, 150, () => 0, 33, f); const r = s.take(150); out.rapidTap = r; expect(r.ok).toBe(false); }
    { const s = new S(); s.restart(0); feed(s, 0, 500, () => 0, 33, f); const r = s.take(1200); out.frozen = r; expect(r.ok).toBe(false); }
    { const s = new S(); s.restart(0); feed(s, 0, 300, () => 0, 33, f); s.lost(320); feed(s, 340, 600, () => 0, 33, f); const r = s.take(600); out.lossInWindow = r; expect(r.ok).toBe(false); }
    { const s = new S(); s.restart(0); feed(s, 0, 600, (t) => 0.02 * (t / 600), 33, f); const r = s.take(600); out.moving = r; expect(r.ok).toBe(false); }
    { // reuse: the next target starts at the accepted tap; the same frames (frameTs) never count again
      const s = new S(); s.restart(0); const frames: { t: number; frameTs: number; eye: number[] }[] = [];
      for (let t = 0; t <= 600; t += 33) frames.push({ t, frameTs: ++f.n, eye: [0, 0.25, 0.42] });
      frames.forEach((x) => s.push(x)); expect(s.take(600).ok).toBe(true);
      s.restart(600); frames.forEach((x) => s.push({ ...x, t: x.t + 100 })); const r = s.take(700); out.reuse = r; expect(r.ok).toBe(false);
    }
    evidence.R25e = out;
    save();
  });
});

describe('R26 — the STEP 4 geometry binding (production sightGeometry / geometryDriftM)', () => {
  it('sensor-size hinge jitter does not reset; a real change (≥ 1 mm on any target or the camera) does', () => {
    const G = VC as unknown as { sightGeometry?: (L: SpatialLayout) => unknown; geometryDriftM?: (a: unknown, b: unknown) => number; GEOMETRY_TOL_M?: number };
    expect(typeof G.sightGeometry, 'sightGeometry exists').toBe('function');
    const cal = storeWith({ side: 'left', hingeDeg: 120 }).value;
    const g0 = G.sightGeometry!(layoutOf(cal, 120));
    const rows: Record<string, number> = {};
    for (const d of [0, 0.1, 0.3, 1, 3, 8]) rows[`hinge +${d}°`] = R(G.geometryDriftM!(g0, G.sightGeometry!(layoutOf(cal, 120 + d))) * 1000, 3);
    rows['camera x +2 mm'] = R(G.geometryDriftM!(g0, G.sightGeometry!(layoutOf({ ...cal, cameraProfiles: { ...cal.cameraProfiles, inner: { ...cal.cameraProfiles.inner, xCorrectionMm: 2 } } }, 120))) * 1000, 3);
    evidence.R26_geometryDriftMm = { tolMm: G.GEOMETRY_TOL_M! * 1000, ...rows };
    console.log('[R26 geometry drift mm]', JSON.stringify(evidence.R26_geometryDriftMm));
    save();
    expect(rows['hinge +0°']).toBe(0);
    expect(rows['hinge +8°']).toBeGreaterThan(G.GEOMETRY_TOL_M! * 1000);
    expect(rows['camera x +2 mm']).toBeGreaterThan(G.GEOMETRY_TOL_M! * 1000);
  });
});

describe('R27 — a single-camera run commits only that camera (CalibrationStore.commitDraft(role))', () => {
  const both = () => {
    const c = calFor({ side: 'left', hingeDeg: 120 });
    const ok = { axisCalibrated: true, axisVersion: AXIS_CAL_VERSION, directionConfirmed: true, centreCalibrated: true };
    const cal: Calibration = { ...c, deviceConfirmed: true, setupComplete: true, cameraProfiles: { ...c.cameraProfiles, inner: { ...c.cameraProfiles.inner, xCorrectionMm: 4, ...ok }, outer: { ...c.cameraProfiles.outer, xCorrectionMm: 9, ...ok } } };
    mem.set(KEY, JSON.stringify(cal));
    return new CalibrationStore('iphone-duo-inner');
  };
  const pick = (c: Calibration, r: 'inner' | 'outer') => ({ x: c.cameraProfiles[r].xCorrectionMm, valid: c.cameraProfiles[r].axisCalibrated && c.cameraProfiles[r].directionConfirmed && c.cameraProfiles[r].centreCalibrated });
  /** what 88fad57 redoCamera('camera') does inside the draft, then an inner success */
  const oldRedoThenInnerSuccess = (st: CalibrationStore) => {
    st.beginDraft();
    const cps = st.value.cameraProfiles;
    const reset = (k: keyof typeof cps) => ({ ...cps[k], axisCalibrated: false, directionConfirmed: false, centreCalibrated: false, centreBasisWmm: null, xCorrectionMm: 0, xGain: 1, axisPanel: null });
    st.update({ cameraProfiles: { inner: reset('inner'), outer: reset('outer'), other: reset('other') } });
    st.updateCamera('inner', { xCorrectionMm: 2, axisCalibrated: true, axisVersion: AXIS_CAL_VERSION, directionConfirmed: true, centreCalibrated: true }, false);
  };
  it('BEFORE (commitDraft()): outer 9 mm valid → 0 mm invalid (the reviewer\'s reproduction)', () => {
    const st = both();
    oldRedoThenInnerSuccess(st);
    st.commitDraft();
    evidence.R27_before = { inner: pick(reload().value, 'inner'), outer: pick(reload().value, 'outer') };
    save();
    expect(pick(reload().value, 'outer')).toEqual({ x: 0, valid: false });
  });
  it('AFTER commitDraft(\'inner\'): outer stays 9 mm valid (live and after reload); inner gets its new value', () => {
    const st = both();
    oldRedoThenInnerSuccess(st);
    (st.commitDraft as (r?: string) => void)('inner');
    const res = { live: { inner: pick(st.value, 'inner'), outer: pick(st.value, 'outer') }, reload: { inner: pick(reload().value, 'inner'), outer: pick(reload().value, 'outer') } };
    evidence.R27_after = res;
    save();
    expect(res.live.outer).toEqual({ x: 9, valid: true });
    expect(res.reload.outer).toEqual({ x: 9, valid: true });
    expect(res.reload.inner).toEqual({ x: 2, valid: true });
  });
  it('the documented shared dependency: the physical camera side changed → other profiles keep the invalidated state', () => {
    const st = both();
    st.beginDraft();
    const cps = st.value.cameraProfiles;
    const inval = (k: keyof typeof cps) => ({ ...cps[k], xCorrectionMm: 0, xGain: 1, centreCalibrated: false, centreResidualMm: null, centreBasisWmm: null, directionConfirmed: false });
    st.update({ cameraSideWhenUp: 'right', cameraProfiles: { inner: inval('inner'), outer: inval('outer'), other: inval('other') } }); // = invalidateCentre('camera side changed')
    st.updateCamera('inner', { xCorrectionMm: 1, directionConfirmed: true, centreCalibrated: true }, false);
    (st.commitDraft as (r?: string) => void)('inner');
    evidence.R27_sharedSide = { outer: pick(reload().value, 'outer') };
    save();
    expect(pick(reload().value, 'outer')).toEqual({ x: 0, valid: false });
  });
  it('cancel / failure / reload mid-draft: both profiles unchanged', () => {
    for (const end of ['rollback', 'reload'] as const) {
      const st = both();
      oldRedoThenInnerSuccess(st);
      if (end === 'rollback') st.rollbackDraft();
      const re = reload().value;
      expect({ end, inner: pick(re, 'inner'), outer: pick(re, 'outer') }).toEqual({ end, inner: { x: 4, valid: true }, outer: { x: 9, valid: true } });
    }
  });
});
