/**
 * Project review 2026-12-22 (docs/REVIEW_2026_12_22.md) — one test per defect, written to FAIL on the reviewed build
 * db544eb. Production modules throughout; the SetupController runs in tests/unit/helpers/vcal-harness.ts (labelled seams).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { AXIS_CAL_VERSION, defaultCalibration, sanitize, type Calibration, type DeviceProfileId } from '../../src/calibration/calibration';
import { computeLayout } from '../../src/core/geometry/layout';
import { CAL_KEY, vcalRig } from './helpers/vcal-harness';

vi.mock('../../src/app', () => ({ mappingKey: () => 'unit-stub' }));
beforeEach(() => { vi.restoreAllMocks(); vi.resetModules(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
type R = Awaited<ReturnType<typeof vcalRig>>;
const CALIBRATED = { axisCalibrated: true, axisVersion: AXIS_CAL_VERSION, directionConfirmed: true, centreCalibrated: true, xCorrectionMm: -12 };
const storedCal = (h: R) => JSON.parse(h.mem.get(CAL_KEY)!) as Calibration;
/** show the app at another viewport (what the resolver and the layout report there) */
function viewport(h: R, w: number, hgt: number, mm: number, status: 'PASS' | 'ADJUST' = 'PASS') {
  h.tracking.invalidate = () => { h.tracking.epoch++; }; // the harness's tracking object has none
  h.app.viewport = { w, h: hgt };
  h.app.scale = { status, layoutW: w, layoutH: hgt, mmPerCssPx: mm };
  h.app.layout = computeLayout({ ...h.store.value, mmPerCssPx: mm }, { viewportW: w, viewportH: hgt, segments: [], estimatedFoldY: hgt / 2, hingeAngleDeg: 120, cameraRole: 'inner' });
}
const PORTRAIT_MM = 110.93302325581395 / 669, LANDSCAPE_MM = 157.71627906976744 / 951;

describe('V01 — a stored calibration survives a viewport that is not the calibrated one', () => {
  async function calibrated() {
    const h = await vcalRig();
    viewport(h, 669, 951, PORTRAIT_MM);
    h.store.updateCamera('inner', { ...CALIBRATED, centreBasisWmm: h.app.layout.viewportM.w * 1000 }, false);
    h.setup.tick(h.clock.now);
    expect(storedCal(h).cameraProfiles.inner.centreCalibrated).toBe(true); // control: the calibrated viewport
    return h;
  }
  it.each([['landscape', 951, 669, LANDSCAPE_MM, 'PASS'], ['the outer display / a narrow window', 393, 852, PORTRAIT_MM, 'ADJUST']] as const)('%s: nothing is erased, and it is valid again afterwards', async (_n, w, hgt, mm, status) => {
    const h = await calibrated();
    viewport(h, w, hgt, mm, status);
    h.setup.tick(h.clock.now + 100);
    expect(storedCal(h).cameraProfiles.inner).toMatchObject({ centreCalibrated: true, directionConfirmed: true, xCorrectionMm: -12 });
    viewport(h, 669, 951, PORTRAIT_MM);
    h.setup.tick(h.clock.now + 200);
    expect(storedCal(h).cameraProfiles.inner).toMatchObject({ centreCalibrated: true, directionConfirmed: true, xCorrectionMm: -12 });
  });
  it('the full panel in portrait with another physical width (a new ruler scale) still makes it stale (D04 F3)', async () => {
    const h = await calibrated();
    viewport(h, 669, 951, PORTRAIT_MM * 1.02);
    h.setup.tick(h.clock.now + 100);
    expect(storedCal(h).cameraProfiles.inner).toMatchObject({ centreCalibrated: false, xCorrectionMm: 0 });
  });
  it('READY is blocked meanwhile, with the way back — not with 「再量一次」', async () => {
    const { ReadinessEngine } = await import('../../src/setup/readiness');
    const good = { faceTracked: true, trackingConfidence: 1, eyeRel: [0, 0.25, 0.4], distance: [0.3, 0.5], height: [0.1, 0.35], lateral: [-0.05, 0.05], scaleTrusted: true, lowLight: false, hinge: { status: 'PASS' }, device: 'PASS', cameraIdentity: 'PASS', projectionValid: true, fps: 60 };
    const st = new ReadinessEngine().evaluate(0, { ...good, cameraPosition: 'ADJUST', otherViewport: true } as never);
    expect(st.ready).toBe(false);
    expect(st.instruction).toContain('校準');
    expect(st.instruction).toContain('保留');
    expect(st.instruction).not.toContain('再量一次');
  });
});

describe('V02 — a recalibration started from the show panel is a calibration run', () => {
  it('the advanced result is committed and ends on 校準完成', async () => {
    const h = await vcalRig();
    viewport(h, 669, 951, PORTRAIT_MM);
    h.setup.purpose = 'show';
    h.setup.mode = 'advanced';
    h.setup.redoCamera('camera');
    h.store.updateCamera('inner', { ...CALIBRATED, xCorrectionMm: 7, centreBasisWmm: h.app.layout.viewportM.w * 1000 }, false);
    h.setup.updateVolume = () => {};
    h.setup.guidanceInput = () => ({});
    h.setup.readiness.evaluate = () => ({ ready: true, checks: [], kind: 'guided', instruction: null, stableForMs: 2000 });
    h.setup.go('position');
    h.setup.tick(h.clock.now + 200);
    expect(h.setup.step).toBe('done');
    expect(h.store.drafting).toBe(false);
    expect(storedCal(h).cameraProfiles.inner.xCorrectionMm).toBe(7);
  });
});

describe('V07 — an unconfirmed crease line is never stored', () => {
  async function atCrease(prev: { foldYCss: number | null; foldBasisHCss: number | null }) {
    const h = await vcalRig();
    viewport(h, 669, 951, PORTRAIT_MM);
    h.store.update(prev);
    h.setup.creaseNext = 'position';
    h.setup.go('crease');
    const drag = (y: number) => { h.setup.setCreaseY(y); viewport(h, 669, 951, PORTRAIT_MM); };
    return { h, drag, line: () => { const c = storedCal(h); return [c.foldYCss, c.foldBasisHCss]; } };
  }
  it('dragging shows the line but stores nothing; 對準咗 stores it with the viewport height', async () => {
    const { h, drag, line } = await atCrease({ foldYCss: null, foldBasisHCss: null });
    drag(500);
    expect(h.app.layout.foldYCss).toBe(500); // the preview is on screen
    expect(line()).toEqual([null, null]); // closing the app now would ask again
    h.setup.confirmCrease();
    expect(line()).toEqual([500, 951]);
    expect(h.setup.step).toBe('position');
    expect(h.store.drafting).toBe(false);
  });
  it.each(['skip', 'home'] as const)('%s keeps the previous line', async (how) => {
    const { h, drag, line } = await atCrease({ foldYCss: 470, foldBasisHCss: 951 });
    drag(520);
    if (how === 'skip') h.setup.skipCrease(); else h.setup.go('home');
    expect(line()).toEqual([470, 951]);
    expect(h.store.value.foldYCss).toBe(470);
    expect(h.store.drafting).toBe(false);
  });
});

describe('V20 — STEP 3 answers start from the angle in use and 重試 restores the hinge mode', () => {
  it('a sensor at 95° is trimmed from 95°, and 重試 gives the sensor mode back', async () => {
    const h = await vcalRig();
    viewport(h, 669, 951, PORTRAIT_MM);
    h.store.update({ hingeMode: 'imu', hingeAngleDeg: 110, manualAngleSet: false });
    h.app.angle = { angleDegrees: 95, source: 'ESTIMATED_ANGLE' };
    h.setup.purpose = 'calibrate';
    h.setup.mode = 'normal';
    h.setup.go('vcal');
    h.setup.vcalNext();
    h.setup.vcalConfirmLines();
    h.setup.vcalGround('bulge');
    expect(h.store.value).toMatchObject({ hingeMode: 'manual', hingeAngleDeg: 98 });
    h.setup.vcalRetry();
    expect(h.store.value).toMatchObject({ hingeMode: 'imu', hingeAngleDeg: 110, manualAngleSet: false });
  });
});

describe('V12 — exported diagnostics carry no camera deviceId', () => {
  it('only whether a camera is bound, and its label', async () => {
    const { calibrationForExport } = await import('../../src/calibration/calibration');
    const id = 'f00d'.repeat(16);
    const c = defaultCalibration('iphone-duo-inner');
    c.cameraProfiles.other = { ...c.cameraProfiles.other, boundDeviceId: id, boundLabel: 'Front Camera' };
    c.cameraAssignments = { [id]: { role: 'inner', label: 'Front Camera' } };
    c.cameraSelection = `device:${id}`;
    const out = calibrationForExport(c);
    expect(JSON.stringify(out)).not.toContain(id);
    expect(out.cameraProfiles.other).toMatchObject({ bound: true, boundLabel: 'Front Camera' });
    expect(out.cameraProfiles.inner.bound).toBe(false);
    expect(out.cameraSelection).toBe('device');
  });
});

describe('V17 / V18 — the measured correction is applied; a quick calibration leaves no old camera-half mark', () => {
  it.each([['generic-phone', 'single', 'model'], ['iphone-duo-inner', 'dual', 'custom']] as const)('%s (%s, %s mount): the camera moves by xCorrectionMm', (profile, mode, mount) => {
    const at = (x: number) => { const c = defaultCalibration(profile as DeviceProfileId); c.displayMode = mode; Object.assign(c.cameraProfiles.inner, { xCorrectionMm: x, mount }); return computeLayout(c, { viewportW: 400, viewportH: 800, segments: [], estimatedFoldY: 400, cameraRole: 'inner' }).camera.position[0]; };
    expect((at(30) - at(0)) * 1000).toBeCloseTo(30, 6);
  });
  it('writeVisual clears axisPanel', async () => {
    const { writeVisual } = await import('../../src/setup/visual-calibration');
    let patch: Record<string, unknown> = {};
    writeVisual({ update() {}, updateCamera: (_r: never, p: Record<string, unknown>) => { patch = p; } }, 'other', { outcome: 'unchanged' } as never, AXIS_CAL_VERSION, 110.9);
    expect(patch).toHaveProperty('axisPanel', null);
  });
});

describe('V19 — two hinge re-selections in one tick keep the IMU sensor', () => {
  it('the newer start keeps its samples', async () => {
    vi.stubGlobal('window', { DeviceMotionEvent: function () {}, addEventListener() {}, innerWidth: 669, innerHeight: 951 });
    const { HingeManager } = await import('../../src/hinge/hinge-manager');
    const cal = sanitize({ ...defaultCalibration('iphone-duo-inner'), hingeMode: 'imu', imuModel: { slope: 1, offset: 90, refPitch: 0, validationErrorDeg: 1, version: 1 } }, 'iphone-duo-inner');
    const m = new HingeManager(() => cal);
    m.providers.p2.permission = 'granted';
    void m.select('a');
    void m.select('b');
    await new Promise((r) => setTimeout(r, 10));
    expect(m.activeProvider?.id).toBe('P2-imu');
    expect((m.providers.p2 as unknown as { onSample: unknown }).onSample).not.toBeNull();
  });
});

describe('V21 — imported models: textures released, only their own data loaded', () => {
  it('unload() disposes the textures of a plain GLB', async () => {
    const { Character } = await import('../../src/character/character');
    const ch = new Character();
    const map = new THREE.Texture();
    let disposed = 0;
    map.addEventListener('dispose', () => disposed++);
    ch.gltfScene = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map })));
    ch.unload();
    expect(disposed).toBe(1);
  });
  it('an external address inside a model file is refused; blob, data and own-origin addresses pass', async () => {
    const { modelAssetUrl } = await import('../../src/character/character');
    const own = 'https://penny323mo.github.io';
    for (const ok of ['blob:https://penny323mo.github.io/1', 'data:image/png;base64,AA', `${own}/spatial-hologram-webapp/characters/x.vrm`, '/spatial-hologram-webapp/characters/x.vrm']) expect(modelAssetUrl(ok, own), ok).toBe(ok);
    for (const bad of ['https://example.com/t.png', '//example.com/t.png', 'http://penny323mo.github.io.example.com/t.png']) expect(modelAssetUrl(bad, own), bad).toMatch(/^data:/);
  });
});

describe('V22 — STEP 4 refusals name the main action', () => {
  it('no refusal asks for the 「已經係直線」 button', async () => {
    const { HOLD_NOTE } = await import('../../src/setup/visual-calibration');
    for (const [k, t] of Object.entries(HOLD_NOTE)) expect(t, k).not.toContain('撳「已經係直線」');
    expect(HOLD_NOTE.moving).toContain('輕觸畫面');
    expect(HOLD_NOTE.short).toContain('輕觸畫面');
  });
});

describe('V29 — an exported file stays available while the phone asks what to do with it', () => {
  it.each(['downloadJson', 'downloadReport', 'telemetry'] as const)('%s keeps the link for a minute', async (which) => {
    const run = { downloadJson: async () => { const m = await import('../../src/ui/dom'); return () => m.downloadJson('a.json', {}); }, downloadReport: async () => { const m = await import('../../src/diagnostics/spatial-report'); return () => m.downloadReport({}); }, telemetry: async () => { const m = await import('../../src/diagnostics/telemetry'); return () => new m.Telemetry().export({}); } };
    const go = await run[which]();
    vi.useFakeTimers();
    const revoked: string[] = [];
    vi.stubGlobal('document', { createElement: () => ({ click() {}, href: '', download: '' }) });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u) => void revoked.push(String(u)));
    go();
    vi.advanceTimersByTime(45_000);
    expect(revoked).toEqual([]);
    vi.advanceTimersByTime(20_000);
    expect(revoked).toEqual(['blob:x']);
  });
});

/** TrackingManager + CameraEngine in node: a fake video element, streams and page visibility; the face model is a stub */
async function trackingRig(profile: DeviceProfileId = 'generic-phone') {
  let visibility = 'visible';
  const onVis: (() => void)[] = [];
  const track = () => ({ readyState: 'live', label: 'Front Camera', stop() { this.readyState = 'ended'; }, addEventListener() {}, getSettings: () => ({ deviceId: 'd1' }), getCapabilities: () => ({}) });
  vi.stubGlobal('document', { get visibilityState() { return visibility; }, addEventListener: (e: string, f: () => void) => { if (e === 'visibilitychange') onVis.push(f); }, createElement: () => ({ setAttribute() {}, play: async () => {}, videoWidth: 640, videoHeight: 480, getContext: () => null }) });
  vi.stubGlobal('window', { setTimeout: () => 0 });
  vi.stubGlobal('navigator', { mediaDevices: { addEventListener() {}, getUserMedia: async () => { const t = track(); return { getTracks: () => [t], getVideoTracks: () => [t] }; }, enumerateDevices: async () => [] } });
  const { TrackingManager } = await import('../../src/tracking/tracking-manager');
  const cal = defaultCalibration(profile);
  const t = new TrackingManager(() => cal, (e) => ({ world: [e[0], e[1], e[2]], angleUsed: 120, skew: 0 }));
  const flush = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)); };
  const model = { lm: { detectForVideo: () => ({ faceLandmarks: [] }), close() {} } };
  return { t, cal, flush, model, setVisible: (v: boolean) => { visibility = v ? 'visible' : 'hidden'; onVis.forEach((f) => f()); } };
}
const face = (x: number, y: number, half = 0.05) => { const f = Array.from({ length: 478 }, () => ({ x, y })); f[468] = { x: x - half, y }; f[473] = { x: x + half, y }; return f; };

describe('V05 — every new camera stream is a new stream generation', () => {
  it('back from the background counts like a restart; the first start counts once', async () => {
    const { t, flush, model, setVisible } = await trackingRig();
    Object.assign(t.tracker, model);
    await t.setMode('LIVE CAMERA');
    await flush();
    expect(t.camera.streamSerial).toBe(1);
    const g = t.streamGeneration;
    expect(g).toBe(1);
    t.setHidden(true);
    t.camera.release();
    setVisible(false);
    setVisible(true);
    t.setHidden(false);
    await flush();
    expect(t.camera.streamSerial).toBe(2);
    expect(t.streamGeneration).toBe(g + 1);
  });
});

describe('V08 — two faces and a rotated camera profile', () => {
  // the second person stands exactly where the viewer's UPRIGHT position falls in the raw frame (the confusing place)
  it.each([[0, 0.3, 0.4], [90, 0.4, 0.7], [180, 0.3, 0.4], [270, 0.6, 0.3]] as const)('rotation %i: the tracker keeps the viewer it followed', async (rotation, ox, oy) => {
    const { t, cal } = await trackingRig();
    cal.cameraProfiles.inner.rotation = rotation;
    const viewer = face(0.7, 0.6), other = face(ox, oy);
    t.injectDetection([viewer], 640, 480, 1000);
    t.injectDetection([other, viewer], 640, 480, 1033);
    expect(t.rawFace!.eyeMid.x).toBeCloseTo(0.7, 6);
  });
});

describe('V27 — leaving LIVE while the face model loads', () => {
  it('a load that ends afterwards changes neither the status nor the loop', async () => {
    const { t, flush, model } = await trackingRig();
    let done: () => void = () => {};
    t.tracker.load = () => new Promise<void>((r) => { done = () => { Object.assign(t.tracker, model); r(); }; });
    void t.setMode('LIVE CAMERA');
    await flush();
    expect(t.stats.status).toBe('loading-model');
    await t.setMode('MANUAL SIMULATION');
    expect(t.stats.status).toBe('off');
    done();
    await flush();
    expect(t.stats.status).toBe('off');
  });
});

describe('V06 — the screen stays on while it is wanted', () => {
  function wakeRig() {
    let visibility = 'visible';
    const onVis: (() => void)[] = [];
    const locks: { released: boolean; release(): Promise<void> }[] = [];
    vi.stubGlobal('document', { get visibilityState() { return visibility; }, addEventListener: (_: string, f: () => void) => onVis.push(f) });
    vi.stubGlobal('navigator', { wakeLock: { request: async () => { const l = { released: false, async release() { this.released = true; }, addEventListener() {} }; locks.push(l); return l; } } });
    const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
    return { locks, flush, held: () => locks.filter((l) => !l.released).length, setVisible: (v: boolean) => { visibility = v ? 'visible' : 'hidden'; if (!v) locks.forEach((l) => (l.released = true)); onVis.forEach((f) => f()); } };
  }
  it('one lock while wanted, asked again after the page was hidden, released when no longer wanted', async () => {
    const w = wakeRig();
    const { ScreenWake } = await import('../../src/ui/screen-wake');
    const s = new ScreenWake();
    s.set(true); s.set(true);
    await w.flush();
    expect([w.locks.length, w.held()]).toEqual([1, 1]);
    w.setVisible(false); // the system releases the lock of a hidden page
    w.setVisible(true);
    await w.flush();
    expect([w.locks.length, w.held()]).toEqual([2, 1]);
    s.set(false);
    await w.flush();
    expect(w.held()).toBe(0);
  });
  it('no longer wanted while the request is pending → nothing stays held; no API / a refusal → no error', async () => {
    const w = wakeRig();
    const { ScreenWake } = await import('../../src/ui/screen-wake');
    const s = new ScreenWake();
    s.set(true); s.set(false);
    await w.flush();
    expect(w.held()).toBe(0);
    vi.stubGlobal('navigator', { wakeLock: { request: async () => { throw new Error('NotAllowedError'); } } });
    s.set(true);
    await w.flush();
    vi.stubGlobal('navigator', {});
    new ScreenWake().set(true);
    await w.flush();
  });
});

describe('W20 — an ordinary single-screen device has a viewing position and needs no fold angle', () => {
  const SIZES = [['phone', 390, 844, 0.1658], ['tablet', 820, 1180, 0.1924], ['computer', 1280, 800, 0.2646]] as const;
  const single = (w: number, h: number, mm: number) => {
    const c: Calibration = { ...defaultCalibration('generic-phone'), displayMode: 'single', mmPerCssPx: mm };
    const L = computeLayout(c, { viewportW: w, viewportH: h, segments: [], estimatedFoldY: null, hingeAngleDeg: 120, cameraRole: 'inner' } as never);
    const a = L.stageAnchor, H = L.viewportM.h * 0.62 / 1.05 * 0.8; // sceneUnit × PROOF_HEIGHT_FACTOR
    return { L, obj: { points: [0, H / 2, H].map((y) => [a[0], a[1] + y, a[2]]), topIndex: 2 } };
  };
  it.each(SIZES)('%s: good positions exist, and sitting in front of the screen is one of them', async (_n, w, h, mm) => {
    const V = await import('../../src/setup/viewing-volume');
    const { L, obj } = single(w, h, mm);
    expect(L.mode).toBe('single');
    const v = V.computeViewingVolume(L, obj as never, 62);
    expect(v.goodCount).toBeGreaterThan(0);
    const s = V.scoreEye(L, L.defaultEye, obj as never, 62, 4 / 3, L.stageAnchor);
    expect(s.crosses).toBe(true);
    expect(s.score).toBeGreaterThanOrEqual(V.GOOD_SCORE);
    const rel = L.defaultEye.map((x, i) => x - L.stageAnchor[i]);
    expect(Math.hypot(...rel)).toBeGreaterThanOrEqual(v.distance[0] - 0.04);
    expect(Math.hypot(...rel)).toBeLessThanOrEqual(v.distance[1] + 0.04);
    expect(rel[1]).toBeGreaterThanOrEqual(v.height[0] - 0.04);
    expect(rel[1]).toBeLessThanOrEqual(v.height[1] + 0.04);
  });
  it('a figure partly outside the window is not a good position', async () => {
    const V = await import('../../src/setup/viewing-volume');
    const { L, obj } = single(390, 844, 0.1658);
    const s = V.scoreEye(L, [0.4, L.defaultEye[1], 0.3], obj as never, 62, 4 / 3, L.stageAnchor);
    expect(s.crosses).toBe(false);
  });
});
