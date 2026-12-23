/**
 * Directive 07 — round-3 conditions (docs/DIRECTIVE_07_SPEC.md §14) — deterministic unit acceptance for R45 (the camera
 * start never waits for an out-of-date camera-list request) and R46 (a session-only confirmation is bound to its
 * stream and its evidence class).
 * Production CameraEngine + TrackingManager + SetupController + CalibrationStore in node (the same harness as
 * tests/unit/d07-review3.test.ts): CONTROLLED INPUT — getUserMedia returns a fake stream of the live camera (with or
 * without a deviceId), `enumerateDevices` is held as a deferred promise the test settles / fails (or answers at once),
 * the CameraEngine's `devicechange` listener is captured and fired; FAKE TIMERS drive the list timeout. SEAMS
 * (labelled): the face-tracking loop is a no-op (not part of R45 / R46); `app.ts` is a stub exporting `mappingKey`;
 * the App shell's `setTrackingMode` = a new stream of the same camera (重試). The confirmation is the 「係同一個鏡頭」
 * button's handler (`confirmCamCheck`). The same file runs (and fails) on the Before source (`45b9e80`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D07_PHASE');

vi.mock('../../src/app', () => ({ mappingKey: () => 'unit-stub' }));

const PHASE = process.env.D07_PHASE ?? 'after';
const evidence: Record<string, unknown> = {};
const save = () => { mkdirSync(`${EV_ROOT}/d07/review4`, { recursive: true }); writeFileSync(`${EV_ROOT}/d07/review4/unit-${PHASE}.json`, JSON.stringify(evidence, null, 1)); };

const FX = JSON.parse(readFileSync('tests/e2e/fixtures/d07-storage.json', 'utf8')) as { calibration: any };
const CAL_KEY = 'spatial-hologram.calibration';
const LABEL = 'Front Camera';
type Cam = { id: string | null; label: string };
/** listed camera: browsers that hide ids list '' */
type Listed = { id: string; label: string };
const A = { id: 'dev-a', label: LABEL }, B = { id: 'dev-b', label: LABEL }, C = { id: 'dev-c', label: LABEL };
const N: Cam = { id: null, label: LABEL }; // a live camera WITHOUT a deviceId
const NL: Listed = { id: '', label: LABEL };
/** the list timeout registered in §14.1 (3000 ms) */
const TIMEOUT = 3000;
const infos = (ds: Listed[]) => ds.map((d) => ({ kind: 'videoinput', deviceId: d.id, label: d.label, groupId: '' }));
/** promise chains settle; fake time does not move */
const flush = async () => { for (let i = 0; i < 4; i++) { await vi.advanceTimersByTimeAsync(0); for (let j = 0; j < 20; j++) await Promise.resolve(); } };

async function rig(o: { bound: Cam | null; live: Cam; list?: Listed[]; assigned?: boolean }) {
  const mem = new Map<string, string>();
  const cal = structuredClone(FX.calibration);
  cal.cameraProfiles.inner = o.assigned ? { ...FX.calibration.cameraProfiles.other } : { ...FX.calibration.cameraProfiles.inner };
  cal.cameraProfiles.outer = { ...FX.calibration.cameraProfiles.inner };
  cal.cameraProfiles.other = o.bound ? { ...FX.calibration.cameraProfiles.other, boundDeviceId: o.bound.id, boundLabel: o.bound.label } : { ...FX.calibration.cameraProfiles.inner };
  cal.cameraAssignments = o.assigned && o.live.id ? { [o.live.id]: { role: 'inner', label: o.live.label } } : {};
  mem.set(CAL_KEY, JSON.stringify(cal));
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) });
  vi.stubGlobal('window', { innerWidth: 669, innerHeight: 951, devicePixelRatio: 1, matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('screen', { width: 669, height: 951 });
  vi.stubGlobal('document', { visibilityState: 'visible', createElement: () => ({ setAttribute() {}, muted: false, autoplay: false, srcObject: null, videoWidth: 640, videoHeight: 480, play: () => Promise.resolve() }), addEventListener() {} });
  const held: { res: (v: unknown[]) => void; rej: (e: unknown) => void }[] = [];
  const ctl = { hold: 0, calls: 0, list: o.list ?? [{ id: o.live.id ?? '', label: o.live.label }], devicechange: null as null | (() => void) };
  const newStream = () => {
    const tr = { readyState: 'live', label: o.live.label, addEventListener() {}, getSettings: () => ({ ...(o.live.id ? { deviceId: o.live.id } : {}), width: 640, height: 480, frameRate: 30 }), getCapabilities: () => ({}), stop() { tr.readyState = 'ended'; } };
    return { getTracks: () => [tr], getVideoTracks: () => [tr] };
  };
  vi.stubGlobal('navigator', {
    userAgent: 'unit', maxTouchPoints: 1,
    permissions: { query: () => Promise.resolve({ state: 'granted', onchange: null }) },
    mediaDevices: {
      addEventListener: (ev: string, cb: () => void) => { if (ev === 'devicechange') ctl.devicechange = cb; },
      getUserMedia: () => Promise.resolve(newStream()),
      enumerateDevices: () => {
        ctl.calls++;
        if (ctl.hold > 0) { ctl.hold--; return new Promise((res, rej) => held.push({ res, rej })); }
        return Promise.resolve(infos(ctl.list));
      },
    },
  });
  const { TrackingManager } = await import('../../src/tracking/tracking-manager');
  const { SetupController } = await import('../../src/setup/setup-controller');
  const { CalibrationStore } = await import('../../src/calibration/calibration');
  const store = new CalibrationStore('iphone-duo-inner');
  const t = new TrackingManager(() => store.value, (() => [0, 0, 0]) as never);
  const seam = t as unknown as Record<string, unknown>;
  seam.loop = () => {}; // SEAM: no face tracking in node
  seam.loadModelThenLoop = async () => {};
  const app = { tracking: t, calibration: store, get cal() { return store.value; }, layout: { mode: 'dual' }, markDirty() {}, cancelCharacterLoad() {}, setTrackingMode: async () => { await t.camera.start(t.camera.requested.deviceId, 'B'); } };
  const setup = new SetupController(app as never);
  await t.camera.start(null, 'B'); // the show entry's camera start (its list answers at once)
  t.mode = 'LIVE CAMERA';
  setup.purpose = 'show';
  setup.go('position');
  setup.beginCamCheck();
  setup.verifyCamBinding();
  const cam = t.camera as unknown as Record<string, unknown>;
  const timeline: Record<string, unknown>[] = [];
  const t0 = Date.now();
  const view = () => {
    const c = setup.camCheck;
    const st = JSON.parse(mem.get(CAL_KEY) ?? 'null')?.cameraProfiles?.other;
    return {
      ms: Date.now() - t0, camera: t.camera.state as string, serial: t.camera.streamSerial, request: cam.devicesGen as number, list: cam.devicesState as string,
      devices: t.camera.devices.map((d) => d.deviceId), camCheck: c ? { state: c.state as string, reason: (c.reason ?? null) as string | null, match: (c.match ?? null) as string | null } : null,
      memory: store.value.cameraProfiles.other.boundDeviceId, stored: (st?.boundDeviceId ?? null) as string | null, profileHold: t.profileHold, gate: t.profileGate === null ? null : t.profileGate === 'hold' ? 'hold' : 'bound',
      mode: t.mode as string, liveTracks: t.camera.liveTracks, enumerateCalls: ctl.calls,
    };
  };
  const log = (step: string) => { const v = { step, ...view() }; timeline.push(v); return v; };
  return {
    t, setup, timeline, log,
    fire: () => ctl.devicechange?.(),
    hold: (n: number) => { ctl.hold = n; },
    settle: (i: number, ds: Listed[] | 'fail') => (ds === 'fail' ? held[i].rej(new DOMException('enumeration failed (test)', 'NotReadableError')) : held[i].res(infos(ds))),
    tap: () => setup.confirmCamCheck(),
    wait: async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await flush(); },
    /** leave the show entry (Home) and enter it again — the same stream */
    reenter: () => { setup.go('home'); setup.go('position'); setup.beginCamCheck(); setup.verifyCamBinding(); },
    /** camCheck states the controller emits from now on */
    watch: () => { const seen: string[] = []; setup.onChange(() => seen.push(setup.camCheck?.state ?? 'null')); return () => seen; },
  };
}

const R: Record<string, unknown> = {};
const keep = (k: string, v: unknown) => { R[k] = v; evidence.cases = R; save(); };
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

// ------------------------------------------------------------------------------------------------ R45
describe('R45 — the camera start never waits for an out-of-date list request (spec §14.1)', () => {
  it('A (reviewer): restart of B, its request held; devicechange → the newer request succeeds → active at once, ok / exact; the old one never settles', async () => {
    const r = await rig({ bound: B, live: B });
    const first = r.log('start: stored B = live B');
    r.hold(1);
    void r.t.camera.start(null, 'B');
    await flush();
    const waiting = r.log('restart of the same camera: its request held');
    r.hold(1);
    r.fire();
    await flush();
    r.log('devicechange: a newer request held');
    r.settle(1, [B]);
    await flush();
    const newer = r.log('the newer request succeeded: B');
    await r.wait(10_000);
    const later = r.log('10 s later (the old request never settles)');
    keep('R45-A', r.timeline);
    expect(first.camCheck).toMatchObject({ state: 'ok', match: 'exact' });
    expect(waiting.camera).toBe('requesting');
    expect({ camera: newer.camera, list: newer.list, check: newer.camCheck?.state, match: newer.camCheck?.match, hold: newer.profileHold }).toEqual({ camera: 'active', list: 'fresh', check: 'ok', match: 'exact', hold: false });
    expect({ camera: later.camera, check: later.camCheck?.state, hold: later.profileHold }).toEqual({ camera: 'active', check: 'ok', hold: false });
  });

  it('B: the start\'s request never settles, no devicechange → active after 3000 ms, list failed; exact → ok', async () => {
    const r = await rig({ bound: B, live: B });
    r.hold(1);
    void r.t.camera.start(null, 'B');
    await flush();
    r.log('restart: request held');
    await r.wait(TIMEOUT - 1);
    const just = r.log('2999 ms');
    await r.wait(1);
    const at = r.log('3000 ms');
    await r.wait(7000);
    const later = r.log('10 s');
    keep('R45-B', r.timeline);
    expect(just.camera).toBe('requesting');
    expect({ camera: at.camera, list: at.list, check: at.camCheck?.state, match: at.camCheck?.match }).toEqual({ camera: 'active', list: 'failed', check: 'ok', match: 'exact' });
    expect(later.camCheck?.state).toBe('ok');
  });

  it('C: label identity, the start\'s request never settles → after 3000 ms active + 未能讀取鏡頭清單 (not confirmed, storage A, still LIVE); 重試 → asked again', async () => {
    const r = await rig({ bound: A, live: B });
    const first = r.log('start: stored A, live B (same label)');
    r.hold(1);
    void r.t.camera.start(null, 'B');
    await flush();
    r.log('restart: request held');
    await r.wait(TIMEOUT);
    const timedOut = r.log('3000 ms: no answer');
    r.tap();
    const tapped = r.log('confirm handler');
    r.setup.retryCamCheck();
    await flush();
    const retried = r.log('重試 (a new stream, a new request)');
    keep('R45-C', r.timeline);
    expect(first.camCheck).toMatchObject({ state: 'confirm', match: 'probable' });
    expect({ camera: timedOut.camera, check: timedOut.camCheck?.state, reason: timedOut.camCheck?.reason, mode: timedOut.mode, stored: timedOut.stored }).toEqual({ camera: 'active', check: 'unverified', reason: 'devices', mode: 'LIVE CAMERA', stored: A.id });
    expect(tapped.camCheck?.state).not.toBe('ok');
    expect([tapped.memory, tapped.stored]).toEqual([A.id, A.id]);
    expect(retried.camCheck).toMatchObject({ state: 'confirm', match: 'probable' });
    expect(retried.stored).toBe(A.id);
  });

  it('D (label): the newer request FAILS while the old one is pending → active, 未能讀取鏡頭清單', async () => {
    const r = await rig({ bound: A, live: B });
    r.hold(1);
    void r.t.camera.start(null, 'B');
    await flush();
    r.hold(1);
    r.fire();
    await flush();
    r.settle(1, 'fail');
    await flush();
    const failed = r.log('the newer request failed (the old one pending)');
    keep('R45-D-label', r.timeline);
    expect({ camera: failed.camera, check: failed.camCheck?.state, reason: failed.camCheck?.reason, stored: failed.stored }).toEqual({ camera: 'active', check: 'unverified', reason: 'devices', stored: A.id });
  });

  it('D (exact): the newer request FAILS while the old one is pending → active, ok / exact', async () => {
    const r = await rig({ bound: B, live: B });
    r.hold(1);
    void r.t.camera.start(null, 'B');
    await flush();
    r.hold(1);
    r.fire();
    await flush();
    r.settle(1, 'fail');
    await flush();
    const failed = r.log('the newer request failed (the old one pending)');
    keep('R45-D-exact', r.timeline);
    expect({ camera: failed.camera, check: failed.camCheck?.state, match: failed.camCheck?.match }).toEqual({ camera: 'active', check: 'ok', match: 'exact' });
  });

  it('E: the newer request settles (B + C), the old one (B) late → the list stays B + C; active; ok', async () => {
    const r = await rig({ bound: B, live: B });
    r.hold(1);
    void r.t.camera.start(null, 'B');
    await flush();
    r.hold(1);
    r.fire();
    await flush();
    r.settle(1, [B, C]);
    await flush();
    const newer = r.log('the newer request settled: B + C');
    r.settle(0, [B]);
    await flush();
    const late = r.log('the old request settled late: B');
    keep('R45-E', r.timeline);
    expect(newer.camera).toBe('active');
    expect(late.devices).toEqual([B.id, C.id]);
    expect({ camera: late.camera, check: late.camCheck?.state, match: late.camCheck?.match }).toEqual({ camera: 'active', check: 'ok', match: 'exact' });
  });

  it('F: leaving the flow (Home) while the start waits → no verdict, nothing written when the list settles', async () => {
    const r = await rig({ bound: A, live: B });
    r.hold(1);
    void r.t.camera.start(null, 'B');
    await flush();
    r.setup.go('home');
    const left = r.log('Home while the start waits');
    r.hold(1);
    r.fire();
    await flush();
    r.settle(1, [B]);
    await flush();
    const settled = r.log('the newer list settled');
    keep('R45-F', r.timeline);
    expect(left.camCheck).toBeNull();
    expect({ check: settled.camCheck, gate: settled.gate, memory: settled.memory, stored: settled.stored }).toEqual({ check: null, gate: null, memory: A.id, stored: A.id });
  });

  it('G: the camera is stopped while the start waits → never active, 0 live tracks', async () => {
    const r = await rig({ bound: B, live: B });
    r.hold(1);
    void r.t.camera.start(null, 'B');
    await flush();
    const states: string[] = [];
    r.t.camera.onChange((s) => states.push(s));
    r.t.camera.stop();
    const stopped = r.log('camera stopped while the start waits');
    r.hold(1);
    r.fire();
    await flush();
    r.settle(1, [B]);
    await flush();
    const newer = r.log('the newer list settled');
    r.settle(0, [B]);
    await r.wait(TIMEOUT);
    const late = r.log('the old request settled; 3 s later');
    keep('R45-G', { statesAfterStop: states, timeline: r.timeline });
    expect([stopped.camera, newer.camera, late.camera]).toEqual(['idle', 'idle', 'idle']);
    expect(states).not.toContain('active');
    expect(late.liveTracks).toBe(0);
  });

  it('H: timeout, then a late answer of the still-newest request → the label check is asked by itself', async () => {
    const r = await rig({ bound: A, live: B });
    r.hold(1);
    void r.t.camera.start(null, 'B');
    await flush();
    await r.wait(TIMEOUT);
    const timedOut = r.log('3000 ms: no answer');
    r.settle(0, [B]);
    await flush();
    const late = r.log('the same (still newest) request answers late: B');
    keep('R45-H', r.timeline);
    expect(timedOut.camCheck).toMatchObject({ state: 'unverified', reason: 'devices' });
    expect({ list: late.list, check: late.camCheck?.state, match: late.camCheck?.match, stored: late.stored }).toEqual({ list: 'fresh', check: 'confirm', match: 'probable', stored: A.id });
  });
});

// ------------------------------------------------------------------------------------------------ R46
describe('R46 — a session-only confirmation is bound to its stream and its evidence class (spec §14.2)', () => {
  it('A (reviewer): no deviceId, unique label → tap → session ok; a second camera with the same label (same stream) → unverified now and on re-entry', async () => {
    const r = await rig({ bound: A, live: N, list: [NL] });
    const first = r.log('start: no deviceId, unique label');
    r.tap();
    const confirmed = r.log('「係同一個鏡頭」 (session only)');
    r.hold(1);
    r.fire();
    await flush();
    r.log('devicechange (same stream): request held');
    r.settle(0, [NL, { id: '', label: LABEL }]);
    await flush();
    const dup = r.log('the list: a second camera with the same label');
    r.reenter();
    const re = r.log('re-entry on the same stream');
    keep('R46-A', r.timeline);
    expect(first.camCheck).toMatchObject({ state: 'confirm', match: 'probable' });
    expect(confirmed.camCheck).toMatchObject({ state: 'ok', match: 'probable' });
    expect(confirmed.stored).toBe(A.id);
    expect(dup.camCheck, 'the current flow').toMatchObject({ state: 'unverified', reason: 'other-device', match: 'different' });
    expect(re.camCheck, 're-entry').toMatchObject({ state: 'unverified', reason: 'other-device', match: 'different' });
    expect([dup.stored, re.stored]).toEqual([A.id, A.id]);
  });

  it('B: same stream, a devicechange that keeps the label unique → ok again without asking', async () => {
    const r = await rig({ bound: A, live: N, list: [NL] });
    r.tap();
    r.log('session ok');
    const seen = r.watch();
    r.hold(1);
    r.fire();
    await flush();
    const pending = r.log('devicechange: request held');
    r.settle(0, [NL, { id: '', label: 'Back Camera' }]);
    await flush();
    const after = r.log('the list: another camera with another label');
    keep('R46-B', { emitted: seen(), timeline: r.timeline });
    expect(pending.camCheck?.state).not.toBe('confirm');
    expect(after.camCheck).toMatchObject({ state: 'ok', match: 'probable' });
    expect(seen()).not.toContain('confirm');
    expect(after.stored).toBe(A.id);
  });

  it('C: stream replacement (the same camera restarted) → the confirmation is asked again; one tap → ok; nothing stored', async () => {
    const r = await rig({ bound: A, live: N, list: [NL] });
    r.tap();
    const ok = r.log('session ok');
    await r.t.camera.start(null, 'B');
    await flush();
    const replaced = r.log('stream replaced');
    r.tap();
    const again = r.log('one tap');
    keep('R46-C', r.timeline);
    expect(ok.camCheck?.state).toBe('ok');
    expect(replaced.serial).toBe((ok.serial as number) + 1);
    expect(replaced.camCheck, 'the old session confirmation is not applied to a new stream').toMatchObject({ state: 'confirm', match: 'probable' });
    expect(again.camCheck?.state).toBe('ok');
    expect([again.memory, again.stored]).toEqual([A.id, A.id]);
  });

  it('D: re-entry on the same stream with unchanged evidence → ok without asking', async () => {
    const r = await rig({ bound: A, live: N, list: [NL] });
    r.tap();
    r.log('session ok');
    const seen = r.watch();
    r.reenter();
    const re = r.log('re-entry on the same stream');
    keep('R46-D', { emitted: seen(), timeline: r.timeline });
    expect(re.camCheck).toMatchObject({ state: 'ok', match: 'probable' });
    expect(seen()).not.toContain('confirm');
  });

  it('E: exact (stored deviceId) + a second camera with the same label → stays ok (rule 7)', async () => {
    const r = await rig({ bound: B, live: B });
    const seen = r.watch();
    r.hold(1);
    r.fire();
    await flush();
    const pending = r.log('devicechange: request held');
    r.settle(0, [B, C]);
    await flush();
    const dup = r.log('the list: a second camera with B\'s label');
    keep('R46-E', { emitted: seen(), timeline: r.timeline });
    expect(pending.camCheck).toMatchObject({ state: 'ok', match: 'exact' });
    expect(dup.camCheck).toMatchObject({ state: 'ok', match: 'exact' });
    expect(seen().filter((s) => s !== 'ok')).toEqual([]);
  });

  it('F: assigned (inner by cameraAssignments) + devicechange → stays ok', async () => {
    const r = await rig({ bound: null, live: B, assigned: true });
    const first = r.log('start: B assigned as inner');
    r.hold(1);
    r.fire();
    await flush();
    r.settle(0, [B, C]);
    await flush();
    const after = r.log('devicechange: B + C');
    keep('R46-F', r.timeline);
    expect(first.camCheck).toMatchObject({ state: 'ok', match: 'assigned' });
    expect(after.camCheck).toMatchObject({ state: 'ok', match: 'assigned' });
  });
});
