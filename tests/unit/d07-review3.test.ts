/**
 * Directive 07 review round 3 (docs/DIRECTIVE_07_SPEC.md §13) — deterministic unit acceptance.
 * R43 (§13.1): the production CameraEngine + TrackingManager + SetupController + CalibrationStore run in node.
 * CONTROLLED INPUT: browser APIs are stubbed — getUserMedia returns a fake stream of the live camera, `enumerateDevices`
 * is a deferred promise the test settles (or a list returned at once), the `devicechange` listener the CameraEngine
 * registers is captured and fired. SEAMS (labelled): the face-tracking loop (model load / detection) is a no-op — not
 * part of R43; `app.ts` (the three.js shell) is replaced by a stub exporting `mappingKey` (unused by the camera check);
 * the App shell's `setTrackingMode` = a new stream of the same camera (the production retry path minus the face model).
 * The confirmation is the 「係同一個鏡頭」 button's handler (`confirmCamCheck`, setup-ui.ts). Fields added by the fix are
 * read dynamically, so the same file runs (and fails) on the Before source (`32083c9`).
 * R44 (§13.2): the reviewer's matrix with the production `SightSampler` + `sightSampleOf` and the §12 `scan()` (verbatim
 * copy of tests/unit/d07-review2.test.ts).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as VC from '../../src/setup/visual-calibration';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D07_PHASE');

vi.mock('../../src/app', () => ({ mappingKey: () => 'unit-stub' }));

const PHASE = process.env.D07_PHASE ?? 'after';
const evidence: Record<string, unknown> = {};
const save = () => { mkdirSync(`${EV_ROOT}/d07/review3`, { recursive: true }); writeFileSync(`${EV_ROOT}/d07/review3/unit-${PHASE}.json`, JSON.stringify(evidence, null, 1)); };

// ------------------------------------------------------------------------------------------------ R43
const FX = JSON.parse(readFileSync('tests/e2e/fixtures/d07-storage.json', 'utf8')) as { calibration: any };
const CAL_KEY = 'spatial-hologram.calibration';
type Dev = { id: string; label: string };
const LABEL = 'Front Camera';
const A: Dev = { id: 'dev-a', label: LABEL }, B: Dev = { id: 'dev-b', label: LABEL }, C: Dev = { id: 'dev-c', label: LABEL };
const infos = (ds: Dev[]) => ds.map((d) => ({ kind: 'videoinput', deviceId: d.id, label: d.label, groupId: '' }));
/** every pending promise chain (getUserMedia → play → enumerate → active; enumerate → publish → re-check) settles */
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };

/** stored `other` profile bound to `bound`; the live camera is `live`; the show entry's camera check has been evaluated */
async function rig(bound: Dev, live: Dev) {
  const mem = new Map<string, string>();
  const cal = structuredClone(FX.calibration);
  cal.cameraProfiles.inner = { ...FX.calibration.cameraProfiles.inner };
  cal.cameraProfiles.outer = { ...FX.calibration.cameraProfiles.inner };
  cal.cameraProfiles.other = { ...FX.calibration.cameraProfiles.other, boundDeviceId: bound.id, boundLabel: bound.label };
  cal.cameraAssignments = {};
  mem.set(CAL_KEY, JSON.stringify(cal));
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) });
  vi.stubGlobal('window', { innerWidth: 669, innerHeight: 951, devicePixelRatio: 1, matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('screen', { width: 669, height: 951 });
  vi.stubGlobal('document', { visibilityState: 'visible', createElement: () => ({ setAttribute() {}, muted: false, autoplay: false, srcObject: null, videoWidth: 640, videoHeight: 480, play: () => Promise.resolve() }), addEventListener() {} });
  const held: { res: (v: unknown[]) => void; rej: (e: unknown) => void }[] = [];
  const ctl = { hold: 0, calls: 0, list: [live] as Dev[], devicechange: null as null | (() => void) };
  const newStream = () => {
    const tr = { readyState: 'live', label: live.label, addEventListener() {}, getSettings: () => ({ deviceId: live.id, width: 640, height: 480, frameRate: 30 }), getCapabilities: () => ({}), stop() { tr.readyState = 'ended'; } };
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
  seam.loop = () => {}; // SEAM: no face tracking in node (not part of R43)
  seam.loadModelThenLoop = async () => {};
  const app = { tracking: t, calibration: store, get cal() { return store.value; }, layout: { mode: 'dual' }, markDirty() {}, cancelCharacterLoad() {}, setTrackingMode: async () => { await t.camera.start(t.camera.requested.deviceId, 'B'); } };
  const setup = new SetupController(app as never);
  await t.camera.start(null, 'B'); // the show entry's camera start (its enumeration lists the live camera)
  t.mode = 'LIVE CAMERA';
  setup.purpose = 'show';
  setup.go('position');
  setup.beginCamCheck();
  setup.verifyCamBinding(); // the first evaluation (the tick / camera events do the same)
  const cam = t.camera as unknown as Record<string, unknown>;
  const timeline: Record<string, unknown>[] = [];
  const view = () => {
    const c = setup.camCheck;
    const st = JSON.parse(mem.get(CAL_KEY) ?? 'null')?.cameraProfiles?.other;
    return {
      request: (cam.devicesGen ?? 'n/a (Before)') as number | string, list: (cam.devicesState ?? 'n/a (Before)') as string,
      devices: t.camera.devices.map((d) => d.deviceId), camCheck: c ? { state: c.state as string, reason: (c.reason ?? null) as string | null, match: (c.match ?? null) as string | null } : null,
      memory: store.value.cameraProfiles.other.boundDeviceId, stored: (st?.boundDeviceId ?? null) as string | null, profileHold: t.profileHold, enumerateCalls: ctl.calls,
    };
  };
  const log = (step: string) => { const v = { step, ...view() }; timeline.push(v); return v; };
  return {
    t, setup, ctl, timeline, log,
    /** a devicechange event (the production listener of the CameraEngine) */
    fire: () => ctl.devicechange?.(),
    /** hold the next n enumerateDevices() calls until settle() */
    hold: (n: number) => { ctl.hold = n; },
    settle: (i: number, ds: Dev[] | 'fail') => (ds === 'fail' ? held[i].rej(new DOMException('enumeration failed (test)', 'NotReadableError')) : held[i].res(infos(ds))),
    /** 「係同一個鏡頭」 — the button's onclick (setup-ui.ts) */
    tap: () => setup.confirmCamCheck(),
  };
}

describe('R43 — camera-list updates are asynchronous (spec §13.1): production CameraEngine + TrackingManager + SetupController', () => {
  afterEach(() => vi.unstubAllGlobals());
  const R43: Record<string, unknown> = {};
  const keep = (k: string, v: unknown) => { R43[k] = v; evidence.R43 = R43; save(); };

  it('A: devicechange (request pending) → 「係同一個鏡頭」 writes nothing; the list completes with B + C (same label) → A kept', async () => {
    const r = await rig(A, B);
    const first = r.log('start: stored A, live B (same label), listed B');
    r.hold(1);
    r.fire();
    r.log('devicechange: request held');
    r.tap();
    const atTap = r.log('「係同一個鏡頭」 while the request is pending');
    r.settle(0, [B, C]);
    await flush();
    const done = r.log('request completed: B + C (same label)');
    await flush();
    const later = r.log('later (nothing queued)');
    keep('A', r.timeline);
    expect(first.camCheck).toMatchObject({ state: 'confirm', match: 'probable' });
    expect({ memory: atTap.memory, stored: atTap.stored }, 'nothing written at the tap').toEqual({ memory: A.id, stored: A.id });
    expect(atTap.camCheck?.state).not.toBe('ok');
    expect(atTap.profileHold).toBe(true);
    expect(done.camCheck).toMatchObject({ state: 'unverified', reason: 'other-device', match: 'different' });
    expect([done.stored, later.stored, later.memory]).toEqual([A.id, A.id, A.id]);
  });

  it('B: the duplicate list completed before the tap → no confirmation offered, the handler writes nothing', async () => {
    const r = await rig(A, B);
    r.log('start');
    r.hold(1);
    r.fire();
    r.settle(0, [B, C]);
    await flush();
    const done = r.log('request completed: B + C (same label)');
    r.tap();
    const tapped = r.log('confirm handler');
    keep('B', r.timeline);
    expect(done.camCheck).toMatchObject({ state: 'unverified', reason: 'other-device', match: 'different' });
    expect(tapped.camCheck?.state).toBe('unverified');
    expect(tapped.stored).toBe(A.id);
  });

  it('C: two devicechanges, requests completing in reverse order → the newest list stands, no confirmation reappears', async () => {
    const r = await rig(A, B);
    r.log('start');
    r.hold(2);
    r.fire();
    r.fire();
    r.log('two devicechanges: requests 1 and 2 held');
    r.settle(1, [B, C]);
    await flush();
    const newer = r.log('request 2 (newer) completed: B + C');
    r.settle(0, [B]);
    await flush();
    const older = r.log('request 1 (older) completed late: B only');
    const reappeared = older.camCheck?.state === 'confirm';
    if (reappeared) { r.tap(); await flush(); }
    const fin = r.log(reappeared ? 'the confirmation came back → tapped' : 'final');
    keep('C', { reappeared, timeline: r.timeline });
    expect(newer.camCheck).toMatchObject({ state: 'unverified', match: 'different' });
    expect(older.devices, 'the late older result is never published').toEqual([B.id, C.id]);
    expect(reappeared).toBe(false);
    expect(fin.camCheck).toMatchObject({ state: 'unverified', match: 'different' });
    expect([fin.memory, fin.stored]).toEqual([A.id, A.id]);
  });

  it('D: a tap during the request is not queued; the list completes with B only → asked again; one tap stores B', async () => {
    const r = await rig(A, B);
    r.log('start');
    r.hold(1);
    r.fire();
    r.tap();
    const atTap = r.log('「係同一個鏡頭」 while the request is pending');
    r.settle(0, [B]);
    await flush();
    const done = r.log('request completed: B only');
    r.tap();
    const once = r.log('one tap on the confirmation asked on the new list');
    keep('D', r.timeline);
    expect(atTap.stored).toBe(A.id);
    expect(done.camCheck).toMatchObject({ state: 'confirm', match: 'probable' });
    expect(done.stored, 'the earlier tap was not queued').toBe(A.id);
    expect(once.camCheck?.state).toBe('ok');
    expect(once.stored).toBe(B.id);
  });

  it('E: the request fails → the profile is kept, no confirmation; 重試 enumerates again', async () => {
    const r = await rig(A, B);
    r.log('start');
    r.hold(1);
    r.fire();
    r.settle(0, 'fail');
    await flush();
    const failed = r.log('request failed');
    const offered = failed.camCheck?.state === 'confirm';
    if (offered) r.tap();
    const afterTap = r.log(offered ? 'the confirmation was offered → tapped' : 'no confirmation offered');
    r.setup.retryCamCheck();
    await flush();
    const retried = r.log('重試 (camera restarted, enumerated again)');
    keep('E', { offered, timeline: r.timeline });
    expect(failed.camCheck).toMatchObject({ state: 'unverified', reason: 'devices' });
    expect(offered).toBe(false);
    expect(afterTap.stored).toBe(A.id);
    expect(retried.camCheck).toMatchObject({ state: 'confirm', match: 'probable' });
    expect(retried.stored).toBe(A.id);
  });

  it('F: the same camera bound by deviceId — restart and devicechange ask nothing; enumerateDevices only per start / devicechange', async () => {
    const r = await rig(B, B);
    const seen = new Set<string>();
    r.setup.onChange(() => seen.add(r.setup.camCheck?.state ?? 'null'));
    const first = r.log('start: stored B = live B');
    const c0 = r.ctl.calls;
    for (let i = 0; i < 100; i++) r.setup.verifyCamBinding();
    const idle = r.log('100 verifications (READY / 繼續展示 / per-tick re-check)');
    await r.t.camera.start(null, 'B');
    await flush();
    const restart = r.log('stream restart (same camera)');
    r.hold(1);
    r.fire();
    const dc = r.log('devicechange while verified: request held');
    r.settle(0, [B]);
    await flush();
    const dcDone = r.log('request completed: B');
    keep('F', { statesSeen: [...seen], timeline: r.timeline });
    expect(first.camCheck).toMatchObject({ state: 'ok', match: 'exact' });
    expect(idle.enumerateCalls, 'no enumeration per verification').toBe(c0);
    expect(restart.camCheck).toMatchObject({ state: 'ok', match: 'exact' });
    expect(restart.enumerateCalls).toBe(c0 + 1);
    expect([...seen].filter((s) => s === 'confirm' || s === 'unverified' || s === 'blocked'), 'no panel').toEqual([]);
    expect(dc.camCheck?.state).toBe('ok');
    expect(dc.profileHold).toBe(false);
    expect(dcDone.camCheck?.state).toBe('ok');
    expect(dcDone.enumerateCalls).toBe(c0 + 2);
  });
});

// ------------------------------------------------------------------------------------------------ R44
type Sample = { t: number; frameTs: number; eye: readonly number[]; seenAt?: number; source?: string };
type Take = { ok: true; frames: number } | { ok: false; reason: string; frames: number };
const pushOf = (rw: { frameTs: number; source?: string }, eye: readonly number[], now: number): Sample => VC.sightSampleOf(rw, eye, now);
const P = { a: 0.012, k: 0.272 };
const EYE = [0.08, 0.25, 0.42];

/** verbatim copy of tests/unit/d07-review2.test.ts `scan()` (the reviewer's harness) */
function scan(trackHz: number, renderHz: number, o: { phase?: number; jitterMs?: number; seed?: number; drop?: (i: number) => boolean; preMs?: number; latencyMs?: number; renderPhase?: number } = {}) {
  const s = new VC.SightSampler();
  let seed = o.seed ?? 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const period = 1000 / trackHz;
  const pre = o.preMs ?? 0;
  const frames: number[] = [];
  for (let i = 0, last = -Infinity; ; i++) {
    let c = -pre + (o.phase ?? 0.37 / period) * period + i * period;
    if (o.jitterMs) c += (rnd() * 2 - 1) * o.jitterMs;
    if (c > 4100) break;
    if (o.drop?.(i)) continue;
    c = Math.max(c, last + 1);
    frames.push(c);
    last = c;
  }
  const lat = o.latencyMs ?? 5;
  const tick = 1000 / renderHz;
  let fi = 0, pushed = -1, nextTick = -pre + (o.renderPhase ?? 0) * tick + tick, ok = 0, restarted = pre === 0;
  if (restarted) s.restart(0);
  const reasons: Record<string, number> = {};
  const refusedAt: number[] = [];
  for (let ms = 1; ms <= 3999; ms++) {
    while (nextTick <= ms) {
      if (!restarted && nextTick >= 0) { s.restart(0); restarted = true; }
      while (fi < frames.length && frames[fi] + lat <= nextTick) fi++;
      if (fi - 1 > pushed) {
        pushed = fi - 1;
        s.push(pushOf({ frameTs: frames[pushed], source: 'captureTime' }, EYE, nextTick) as never);
      }
      nextTick += tick;
    }
    if (ms < 1000) continue;
    const r = (s.take as (n: number, p?: unknown) => Take)(ms, P);
    if (r.ok) ok++;
    else { reasons[r.reason] = (reasons[r.reason] ?? 0) + 1; refusedAt.push(ms); }
  }
  return { ok, of: 3000, reasons, refusedAt };
}
/** a tracker at `from` Hz that becomes `to` Hz at 2000 ms (2 s pre-history, render 30, seen 5 ms after capture at the
 *  next render tick, the production push): ms from the switch to the first accepted take (data — §13.2 known cost) */
function firstOkAfter(from: number, to: number): number | null {
  const s = new VC.SightSampler();
  const frames: number[] = [];
  for (let c = -2000 + 0.37; c <= 6100; c += 1000 / (c < 2000 ? from : to)) frames.push(c);
  const tick = 1000 / 30;
  let fi = 0, pushed = -1, nextTick = -2000 + tick, restarted = false;
  for (let ms = 1; ms <= 6000; ms++) {
    while (nextTick <= ms) {
      if (!restarted && nextTick >= 0) { s.restart(0); restarted = true; }
      while (fi < frames.length && frames[fi] + 5 <= nextTick) fi++;
      if (fi - 1 > pushed) { pushed = fi - 1; s.push(pushOf({ frameTs: frames[pushed], source: 'captureTime' }, EYE, nextTick) as never); }
      nextTick += tick;
    }
    if (ms >= 2000 && (s.take as (n: number, p?: unknown) => Take)(ms, P).ok) return ms - 2000;
  }
  return null;
}
const sum = (a: number, b: number, f: (i: number) => number) => { let x = 0; for (let i = a; i <= b; i++) x += f(i); return x; };
/** [fixed, ±20 ms seed 7, ±20 ms seed 99] accepted take points of 3000 */
const cells = (f: number, preMs: number) => [scan(f, 30, { preMs }).ok, scan(f, 30, { preMs, jitterMs: 20, seed: 7 }).ok, scan(f, 30, { preMs, jitterMs: 20, seed: 99 }).ok];

describe('R44 — the low-rate grey zone (spec §13.2): production SightSampler + sightSampleOf + the §12 scan()', () => {
  const R44: Record<string, unknown> = {};
  const put = (k: string, v: unknown) => { R44[k] = v; evidence.R44 = R44; save(); };
  it('data (recorded, not an AC): reviewer matrix, finer rows, no pre-history, recovery delays, 10 Hz jitter beyond ±20 ms', () => {
    put('parameters', { RATE_WINDOW_MS: VC.RATE_WINDOW_MS, RATE_MIN_HZ: VC.RATE_MIN_HZ, RATE_JITTER_MS: VC.RATE_JITTER_MS });
    put('reviewer matrix [fixed, seed 7, seed 99] — pre-history 2 s, render 30', Object.fromEntries([7, 8, 9, 9.2, 9.25, 9.4, 9.5, 10, 15].map((f) => [`${f} Hz`, cells(f, 2000)])));
    put('finer rows — pre-history 2 s, render 30', Object.fromEntries([8.5, 8.8, 9.1, 9.3, 9.6, 9.8].map((f) => [`${f} Hz`, cells(f, 2000)])));
    put('no pre-history (the first 2 s of a run), render 30', Object.fromEntries([9, 9.25, 9.4, 10].map((f) => [`${f} Hz`, cells(f, 0)])));
    put('recovery: ms from the switch to the first accepted take', Object.fromEntries(([[8, 10], [8, 12], [8, 15], [9, 10], [7, 30]] as const).map(([a, b]) => [`${a} → ${b} Hz`, firstOkAfter(a, b)])));
    put('10 Hz, jitter beyond ±20 ms, seeds 1 – 20, pre-history 2 s, render 30 (accepted of 60,000)', Object.fromEntries([30, 40, 50].map((j) => [`±${j} ms`, sum(1, 20, (sd) => scan(10, 30, { jitterMs: j, seed: sd, preMs: 2000 }).ok)])));
    put('9 Hz ±20 ms seeds 1 – 50 (accepted of 150,000), render 30', sum(1, 50, (sd) => scan(9, 30, { jitterMs: 20, seed: sd, preMs: 2000 }).ok));
    expect(Object.keys(R44)).toHaveLength(7);
  });
  it('AC-R44: 9 Hz, ±20 ms, pre-history 2 s, seeds 1 – 50, render 30 / 60 / 120 → 0 take points accepted', () => {
    const got = Object.fromEntries([30, 60, 120].map((r) => [`@${r}`, sum(1, 50, (sd) => scan(9, r, { jitterMs: 20, seed: sd, preMs: 2000 }).ok)]));
    put('AC 9 Hz ±20 ms seeds 1 – 50 (accepted of 150,000 per render rate)', got);
    expect(got).toEqual({ '@30': 0, '@60': 0, '@120': 0 });
  });
  it('AC-R44: fixed 9.25 Hz, pre-history 2 s, render 30 / 60 / 120 → 0/3000', () => {
    const got = Object.fromEntries([30, 60, 120].map((r) => [`@${r}`, scan(9.25, r, { preMs: 2000 }).ok]));
    put('AC fixed 9.25 Hz (accepted of 3000)', got);
    expect(got).toEqual({ '@30': 0, '@60': 0, '@120': 0 });
  });
  it('AC-R44: 10 Hz users — ±20 ms, seeds 1 – 50 × render 30 / 60 / 120 × pre-history 0 / 2 s (300 runs) → 3000/3000 each', () => {
    const below: Record<string, number> = {};
    for (let sd = 1; sd <= 50; sd++) for (const r of [30, 60, 120]) for (const pre of [0, 2000]) {
      const k = scan(10, r, { jitterMs: 20, seed: sd, preMs: pre }).ok;
      if (k !== 3000) below[`seed ${sd} @${r} pre ${pre}`] = k;
    }
    put('AC 10 Hz ±20 ms, 300 runs: runs below 3000', below);
    expect(below).toEqual({});
  });
});
