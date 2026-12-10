/**
 * Directive 03 §7 — WP-READINESS-INTEGRITY regressions (independent audit F-01 … F-05) and
 * §4 axis-calibration versioning / migration.
 */
import { describe, expect, it } from 'vitest';
import { ReadinessEngine, type GuidanceInput } from '../../src/setup/readiness';
import { AXIS_CAL_VERSION, defaultCalibration, sanitize } from '../../src/calibration/calibration';

const good: GuidanceInput = {
  faceTracked: true, trackingConfidence: 0.9, eyeRel: [0, 0.2, 0.3], distance: [0.3, 0.45], height: [0.12, 0.3], lateral: [-0.04, 0.04],
  scaleTrusted: false, lowLight: false, hinge: { status: 'UNVERIFIED' }, device: 'UNVERIFIED', cameraPosition: 'UNVERIFIED', cameraIdentity: 'UNVERIFIED',
  projectionValid: true, fps: 60, visibility: 'PASS', position: { score: 0.4, good: 0.3, towardBest: [0, 0, 0] }, axis: 'UNVERIFIED', trackingHz: 30, latencyMs: 60, simulated: false,
};
function readyAfter(g: GuidanceInput, ms = 4000): boolean {
  const r = new ReadinessEngine();
  let st = r.evaluate(0, g);
  for (let t = 100; t <= ms; t += 100) st = r.evaluate(t, g);
  return st.ready;
}

describe('READY integrity (Directive 03 §7)', () => {
  it('baseline: all checks genuinely satisfied → READY', () => expect(readyAfter(good)).toBe(true));
  it('F-01: 5 fps render never READY', () => expect(readyAfter({ ...good, fps: 5 })).toBe(false));
  it('F-01: 5 Hz tracking never READY', () => expect(readyAfter({ ...good, trackingHz: 5 })).toBe(false));
  it('F-01: measured latency 300 ms never READY; unmeasured (null) never READY', () => {
    expect(readyAfter({ ...good, latencyMs: 300 })).toBe(false);
    expect(readyAfter({ ...good, latencyMs: null })).toBe(false);
  });
  it('F-02: low light (ADJUST) never READY', () => expect(readyAfter({ ...good, lowLight: true })).toBe(false));
  it('F-03: camera identity UNAVAILABLE never READY', () => expect(readyAfter({ ...good, cameraIdentity: 'UNAVAILABLE' })).toBe(false));
  it('F-04: simulation mode never READY even if every other input looks good', () => expect(readyAfter({ ...good, simulated: true })).toBe(false));
  it('F-05: combined 3D score 0.205 (< GOOD_SCORE 0.30) never READY although all three ranges pass', () => {
    expect(readyAfter({ ...good, position: { score: 0.205, good: 0.3, towardBest: [0.02, 0, 0] } })).toBe(false);
    expect(readyAfter({ ...good, position: { score: 0.299, good: 0.3, towardBest: [0.02, 0, 0] } })).toBe(false);
    expect(readyAfter({ ...good, position: { score: 0.3, good: 0.3, towardBest: null } })).toBe(true);
  });
  it('F-05: the instruction points toward the best eye position', () => {
    const r = new ReadinessEngine();
    const st = r.evaluate(0, { ...good, position: { score: 0.1, good: 0.3, towardBest: [-0.05, 0.01, 0] } });
    expect(st.instruction).toBe('請向左移少少');
  });
  it('axis calibration missing / not direction-checked never READY', () => expect(readyAfter({ ...good, axis: 'FAIL' })).toBe(false));
});

describe('axis calibration versioning (Directive 03 §4)', () => {
  const old = (() => {
    const c = JSON.parse(JSON.stringify(defaultCalibration('iphone-duo-inner')));
    c.deviceConfirmed = true;
    c.setupComplete = true;
    c.cameraSideWhenUp = 'right';
    c.hingeAngleDeg = 117;
    c.cameraProfiles.inner = { ...c.cameraProfiles.inner, axisCalibrated: true, mirrorX: false, rotation: 90, hfovDeg: 70, depthScale: 1.2 };
    delete c.cameraProfiles.inner.axisVersion; // stored by the Directive 02 build
    delete c.cameraProfiles.inner.directionConfirmed;
    return c;
  })();
  it('an old (time-phase) axis calibration is invalidated; every other setting is kept', () => {
    const c = sanitize(old, 'iphone-duo-inner');
    expect(c.cameraProfiles.inner.axisCalibrated).toBe(false);
    expect(c.cameraProfiles.inner.directionConfirmed).toBe(false);
    expect(c.cameraSideWhenUp).toBe('right');
    expect(c.hingeAngleDeg).toBe(117);
    expect(c.deviceConfirmed).toBe(true);
    expect(c.cameraProfiles.inner.hfovDeg).toBe(70);
    expect(c.cameraProfiles.inner.depthScale).toBe(1.2);
  });
  it('a current calibration survives reload (sanitize round-trip)', () => {
    const cur = { ...old, cameraProfiles: { ...old.cameraProfiles, inner: { ...old.cameraProfiles.inner, axisVersion: AXIS_CAL_VERSION, directionConfirmed: true } } };
    const c = sanitize(JSON.parse(JSON.stringify(sanitize(cur, 'iphone-duo-inner'))), 'iphone-duo-inner');
    expect(c.cameraProfiles.inner.axisCalibrated).toBe(true);
    expect(c.cameraProfiles.inner.directionConfirmed).toBe(true);
    expect(c.cameraProfiles.inner.mirrorX).toBe(false);
    expect(c.cameraProfiles.inner.rotation).toBe(90);
  });
  it('a direction confirmation without a current-version calibration is not trusted', () => {
    const forged = { ...old, cameraProfiles: { ...old.cameraProfiles, inner: { ...old.cameraProfiles.inner, directionConfirmed: true } } };
    expect(sanitize(forged, 'iphone-duo-inner').cameraProfiles.inner.directionConfirmed).toBe(false);
  });
});

const mem = new Map<string, string>();
(globalThis as any).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) };

describe('manual axis edits never keep a confirmed calibration (review H-2)', () => {
  it('changing mirror / rotation / panel by hand invalidates axisCalibrated + directionConfirmed', async () => {
    const { CalibrationStore } = await import('../../src/calibration/calibration');
    mem.clear();
    for (const patch of [{ mirrorX: true }, { rotation: 90 as const }, { plane: 'lower' as const }]) {
            const s = new CalibrationStore('iphone-duo-inner');
      const cur = s.value.cameraProfiles.inner;
      // a calibrator result (writes axisCalibrated itself) is kept
      s.updateCamera('inner', { mirrorX: !cur.mirrorX ? false : true, axisCalibrated: true, axisVersion: AXIS_CAL_VERSION, directionConfirmed: true }, false);
      expect(s.value.cameraProfiles.inner.directionConfirmed).toBe(true);
      // a manual edit of the mapping is not
      const before = s.value.cameraProfiles.inner;
      const p = { ...patch } as any;
      if ('mirrorX' in p) p.mirrorX = !before.mirrorX;
      s.updateCamera('inner', p);
      expect(s.value.cameraProfiles.inner.axisCalibrated, JSON.stringify(patch)).toBe(false);
      expect(s.value.cameraProfiles.inner.directionConfirmed, JSON.stringify(patch)).toBe(false);
    }
  });
  it('unrelated edits (depth scale) keep the calibration', async () => {
    const { CalibrationStore } = await import('../../src/calibration/calibration');
        mem.clear();
    const s = new CalibrationStore('iphone-duo-inner');
    s.updateCamera('inner', { axisCalibrated: true, axisVersion: AXIS_CAL_VERSION, directionConfirmed: true }, false);
    s.updateCamera('inner', { depthScale: 1.1 });
    expect(s.value.cameraProfiles.inner.directionConfirmed).toBe(true);
  });
});
