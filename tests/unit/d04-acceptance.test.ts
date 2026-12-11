/**
 * Directive 04 independent acceptance (2026-12-11) regressions F1, F3, F4 + sphere floor clearance.
 * F2 / F5 are UI-flow defects and are covered in tests/e2e/screen-centred-setup.spec.ts.
 */
import { describe, expect, it } from 'vitest';
import { ReadinessEngine, type GuidanceInput } from '../../src/setup/readiness';
import { AXIS_CAL_VERSION, defaultCalibration, sanitize } from '../../src/calibration/calibration';
import { SPHERE_FLOOR_CLEARANCE_H, SPHERE_RADIUS_H, spherePath } from '../../src/scenes/depth-paths';

const good: GuidanceInput = {
  faceTracked: true, trackingConfidence: 0.9, eyeRel: [0, 0.2, 0.3], distance: [0.3, 0.45], height: [0.12, 0.3], lateral: [-0.04, 0.04],
  scaleTrusted: false, lowLight: false, hinge: { status: 'UNVERIFIED' }, device: 'UNVERIFIED', cameraPosition: 'UNVERIFIED', cameraIdentity: 'UNVERIFIED',
  projectionValid: true, fps: 60, visibility: 'PASS', position: { score: 0.4, good: 0.3, towardBest: [0, 0, 0] }, axis: 'UNVERIFIED', trackingHz: 30, latencyMs: 60, simulated: false,
  geometry: 'PASS',
};
function run(g: GuidanceInput, ms = 6000) {
  const r = new ReadinessEngine();
  let st = r.evaluate(0, g);
  for (let t = 100; t <= ms; t += 100) st = r.evaluate(t, g);
  return st;
}

describe('F1: incomplete centre compensation never READY', () => {
  it('positive control: completed compensation (UNVERIFIED) → READY', () => expect(run(good).ready).toBe(true));
  it('cameraPosition ADJUST (skipped / rejected / clamped / stale) → never READY, with an instruction', () => {
    const st = run({ ...good, cameraPosition: 'ADJUST' }, 10000);
    expect(st.ready).toBe(false);
    expect(st.instruction).toContain('中央補償未完成');
  });
  it('negative control: simulation never READY', () => expect(run({ ...good, simulated: true }).ready).toBe(false));
  it('a READY state is lost when the compensation becomes incomplete (no carried-over READY)', () => {
    const r = new ReadinessEngine();
    let st = r.evaluate(0, good);
    for (let t = 100; t <= 3000; t += 100) st = r.evaluate(t, good);
    expect(st.ready).toBe(true);
    for (let t = 3100; t <= 5000; t += 100) st = r.evaluate(t, { ...good, cameraPosition: 'ADJUST' });
    expect(st.ready).toBe(false);
  });
});

describe('F4: an unverified physical size is actionable, never a silent "…"', () => {
  it('geometry UNVERIFIED → not READY and a ruler / estimate instruction', () => {
    const st = run({ ...good, geometry: 'UNVERIFIED' });
    expect(st.ready).toBe(false);
    expect(st.instruction).toContain('尺規');
  });
  it('any blocking check without its own text still yields an instruction', () => {
    const st = run({ ...good, visibility: 'UNAVAILABLE' });
    expect(st.ready).toBe(false);
    expect(st.instruction).toBeTruthy();
  });
});

describe('F3: the centre basis survives a restart (persisted), legacy profiles are not trusted', () => {
  it('round-trips through sanitize', () => {
    const c = defaultCalibration('iphone-duo-inner');
    const raw = JSON.parse(JSON.stringify({ ...c, cameraProfiles: { ...c.cameraProfiles, inner: { ...c.cameraProfiles.inner, axisVersion: AXIS_CAL_VERSION, axisCalibrated: true, centreCalibrated: true, xCorrectionMm: -12, centreBasisWmm: 100.35 } } }));
    const s = sanitize(raw, 'iphone-duo-inner');
    expect(s.cameraProfiles.inner.centreBasisWmm).toBeCloseTo(100.35, 6);
    expect(s.cameraProfiles.inner.xCorrectionMm).toBe(-12);
  });
  it('a profile saved without a basis loads with basis null (controller treats it as stale)', () => {
    const c = defaultCalibration('iphone-duo-inner');
    const inner: Record<string, unknown> = { ...c.cameraProfiles.inner, axisVersion: AXIS_CAL_VERSION, centreCalibrated: true };
    delete inner.centreBasisWmm;
    expect(sanitize(JSON.parse(JSON.stringify({ ...c, cameraProfiles: { ...c.cameraProfiles, inner } })), 'iphone-duo-inner').cameraProfiles.inner.centreBasisWmm).toBeNull();
  });
});

describe('光球路徑: the sphere bottom never goes below the stage floor', () => {
  it.each([[0.0631, 0], [0.0631, -0.03], [0.05, -0.02], [0.09, -0.05]])('H=%s m, fold z=%s: every point of the closed curve', (H, fz) => {
    const c = spherePath(H, fz);
    let minBottom = Infinity;
    for (let i = 0; i <= 4000; i++) minBottom = Math.min(minBottom, c.getPointAt(i / 4000).y - H * SPHERE_RADIUS_H);
    expect(minBottom).toBeGreaterThanOrEqual(0);
    expect(minBottom).toBeLessThan(H * (SPHERE_FLOOR_CLEARANCE_H + 0.05)); // still dips close to the floor (shadow cue)
  });
});
