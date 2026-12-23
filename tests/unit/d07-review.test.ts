/**
 * Directive 07 addendum (docs/DIRECTIVE_07_SPEC.md §11) — deterministic unit acceptance for the independent review of
 * PR #28: R38 the camera-check binding rule, R39 camera identity evidence classes, R40 STEP 4 hold sampling-phase
 * coverage (the reviewer's scan), R42 one diagnostic history session per show.
 * Production pieces only; new exports are looked up dynamically so the same file runs (and fails) on the Before build.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { AXIS_CAL_VERSION, CalibrationStore, type Calibration } from '../../src/calibration/calibration';
import * as AV from '../../src/calibration/availability';
import { SightSampler } from '../../src/setup/visual-calibration';
import * as VC from '../../src/setup/visual-calibration';
import { SpatialRecorder } from '../../src/diagnostics/spatial-report';
import { calFor } from './helpers/viewer-sim';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D07_PHASE');

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
const KEY = 'spatial-hologram.calibration';
beforeEach(() => mem.clear());
const PHASE = process.env.D07_PHASE ?? 'after';
const evidence: Record<string, unknown> = {};
const save = () => { mkdirSync(`${EV_ROOT}/d07/review`, { recursive: true }); writeFileSync(`${EV_ROOT}/d07/review/unit-${PHASE}.json`, JSON.stringify(evidence, null, 1)); };
const av = AV as unknown as Record<string, any>;

type Role = 'inner' | 'outer' | 'other';
const VALID = { axisCalibrated: true, axisVersion: AXIS_CAL_VERSION, directionConfirmed: true, centreCalibrated: true, centreBasisWmm: 110.93 };
function stored(profiles: Partial<Record<Role, Record<string, unknown>>>, extra: Partial<Calibration> = {}): CalibrationStore {
  const c = calFor({ side: 'left', hingeDeg: 120 });
  const cps = { ...c.cameraProfiles } as Record<string, unknown>;
  for (const [r, p] of Object.entries(profiles)) cps[r] = { ...c.cameraProfiles[r as Role], ...p };
  mem.set(KEY, JSON.stringify({ ...c, deviceConfirmed: true, setupComplete: true, ...extra, cameraProfiles: cps }));
  return new CalibrationStore('iphone-duo-inner');
}

// ------------------------------------------------------------------------------------------------ R38
describe('R38 — an ok camera check is bound to one stream of one camera (spec §11.1)', () => {
  const B = { role: 'other', deviceId: 'dev-a', label: 'Front Camera', serial: 3 };
  const live = (p: Record<string, unknown> = {}) => ({ state: 'active', role: 'other', deviceId: 'dev-a', label: 'Front Camera', serial: 3, ...p });
  const CASES: [string, Record<string, unknown>, boolean][] = [
    ['same camera, same stream', {}, true],
    ['A→B (other deviceId and label)', { deviceId: 'dev-b', label: 'Ultra Wide' }, false],
    ['same role, different deviceId', { deviceId: 'dev-b' }, false],
    ['inner→outer (role changed)', { role: 'outer', deviceId: 'dev-o' }, false],
    ['stream restart, same camera (serial)', { serial: 4 }, false],
    ['hidden → released (idle)', { state: 'idle' }, false],
    ['permission revoked', { state: 'revoked' }, false],
    ['identity unavailable (no deviceId)', { deviceId: null }, false],
    ['label changed only', { label: 'Back Camera' }, false],
  ];
  it.each(CASES)('%s', (name, p, holds) => {
    const fn = av.bindingHolds;
    (evidence.R38 ??= {} as Record<string, unknown>);
    (evidence.R38 as Record<string, unknown>)[name] = typeof fn === 'function' ? fn(B, live(p)) : 'Before: no binding rule (camCheck kept { state: ok } for any later camera)';
    save();
    expect(typeof fn, 'bindingHolds (Before: missing — an ok check was never re-validated)').toBe('function');
    expect(fn(B, live(p))).toBe(holds);
  });
});

// ------------------------------------------------------------------------------------------------ R39
describe('R39 — camera identity evidence classes (spec §11.2), production profileApplies / bindProfile', () => {
  const id = (deviceId: string | null) => ({ role: 'other' as const, identified: false, deviceId });
  const cam = (label: string | null, devices: [string | null, string][]) => ({ label, labels: devices.map(([, l]) => l), devices: devices.map(([d, l]) => ({ deviceId: d, label: l })) });
  const bound = () => stored({ other: { ...VALID, boundDeviceId: 'dev-a', boundLabel: 'Front Camera' } }).value;
  const legacy = () => stored({ other: VALID }).value;
  const CASES: { name: string; cal: () => Calibration; deviceId: string | null; live: ReturnType<typeof cam>; want: Record<string, unknown> }[] = [
    { name: 'null→null (legacy profile, live camera without id)', cal: legacy, deviceId: null, live: cam('Front Camera', [[null, 'Front Camera']]), want: { applies: false, reason: 'confirm', match: 'unknown' } },
    { name: 'A→null (bound, live camera without id, same unique label)', cal: bound, deviceId: null, live: cam('Front Camera', [[null, 'Front Camera']]), want: { applies: false, reason: 'confirm', match: 'probable' } },
    { name: 'null→B (legacy profile, first upgrade)', cal: legacy, deviceId: 'dev-b', live: cam('Front Camera', [['dev-b', 'Front Camera']]), want: { applies: true, match: 'legacy', adopt: true } },
    { name: 'A→B same unique label, B enumerated', cal: bound, deviceId: 'dev-b', live: cam('Front Camera', [['dev-b', 'Front Camera'], ['dev-r', 'Back Camera']]), want: { applies: false, reason: 'confirm', match: 'probable' } },
    { name: 'A→B duplicate label', cal: bound, deviceId: 'dev-b', live: cam('Front Camera', [['dev-b', 'Front Camera'], ['dev-c', 'Front Camera']]), want: { applies: false, reason: 'other-device', match: 'different' } },
    { name: 'A→B different label', cal: bound, deviceId: 'dev-b', live: cam('Ultra Wide', [['dev-b', 'Ultra Wide'], ['dev-r', 'Front Camera']]), want: { applies: false, reason: 'other-device', match: 'different' } },
    { name: 'A→B same label, B not in the (partial) enumeration', cal: bound, deviceId: 'dev-b', live: cam('Front Camera', [['dev-r', 'Back Camera']]), want: { applies: false, reason: 'confirm', match: 'unknown' } },
    { name: 'A→A exact', cal: bound, deviceId: 'dev-a', live: cam('Front Camera', [['dev-a', 'Front Camera']]), want: { applies: true, match: 'exact' } },
  ];
  it.each(CASES)('$name', ({ name, cal, deviceId, live, want }) => {
    const r = AV.profileApplies(cal(), id(deviceId), true, live as never);
    (evidence.R39 ??= {} as Record<string, unknown>);
    (evidence.R39 as Record<string, unknown>)[name] = r;
    save();
    expect(r).toEqual(want);
  });
  it('bindProfile: no deviceId → nothing stored and reported (false); confirmed B → bound; reopening B = exact', () => {
    const st = stored({ other: { ...VALID, boundDeviceId: 'dev-a', boundLabel: 'Front Camera' } });
    const noId = AV.bindProfile(st, 'other', null, 'Front Camera') as unknown;
    const afterNoId = st.value.cameraProfiles.other.boundDeviceId;
    const withId = AV.bindProfile(st, 'other', 'dev-b', 'Front Camera') as unknown;
    const reopen = AV.profileApplies(st.value, id('dev-b'), true, cam('Front Camera', [['dev-b', 'Front Camera']]) as never);
    const legacySt = stored({ other: VALID });
    const legacyNull = AV.bindProfile(legacySt, 'other', null, 'Front Camera') as unknown;
    const r = { noId, afterNoId, withId, bound: st.value.cameraProfiles.other.boundDeviceId, reopen, legacyNull, legacyStillUnbound: legacySt.value.cameraProfiles.other.boundDeviceId };
    (evidence.R39 as Record<string, unknown>).bindProfile = r;
    save();
    expect(r).toEqual({ noId: false, afterNoId: 'dev-a', withId: true, bound: 'dev-b', reopen: { applies: true, match: 'exact' }, legacyNull: false, legacyStillUnbound: null });
  });
});

// ------------------------------------------------------------------------------------------------ R40
/**
 * The production push: one sample per render tick that sees a NEW camera frame, t = that render tick (setup-controller
 * vcalTick). take() at every ms of 1000 – 3999 (the reviewer's scan). Stationary eye x 80 / y 250 / z 420 mm.
 */
function coverage(trackHz: number, renderHz: number, opts: { jitterMs?: number; drop?: (i: number) => boolean; phaseMs?: number; seed?: number } = {}) {
  const P = { a: 0.012, k: 0.272 };
  const s = new SightSampler();
  s.restart(0);
  let seed = opts.seed ?? 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const frames: number[] = [];
  for (let i = 0, last = -Infinity; ; i++) {
    let t = (opts.phaseMs ?? 0.37) + (i * 1000) / trackHz;
    if (opts.jitterMs) t += (rnd() * 2 - 1) * opts.jitterMs;
    if (t > 4100) break;
    if (opts.drop?.(i)) continue;
    t = Math.max(t, last + 1);
    frames.push(t);
    last = t;
  }
  const tick = 1000 / renderHz;
  let fi = 0, lastFrame = -1, nextTick = tick, ok = 0;
  const reasons: Record<string, number> = {};
  const refusedAt: number[] = [];
  for (let ms = 1; ms <= 3999; ms++) {
    while (nextTick <= ms) {
      while (fi < frames.length && frames[fi] <= nextTick) fi++;
      if (fi - 1 > lastFrame) {
        lastFrame = fi - 1;
        // the production push: since §12.4 the camera frame's capture time + the render time it was seen at
        // (1ee531b pushed the render time as the sample time — the reviewer's 7 Hz 166/3000)
        const push = (VC as unknown as { sightSampleOf?: (rw: { frameTs: number; source?: string }, eye: number[], now: number) => Parameters<SightSampler['push']>[0] }).sightSampleOf;
        s.push(push ? push({ frameTs: frames[lastFrame], source: 'captureTime' }, [0.08, 0.25, 0.42], nextTick) : { t: nextTick, frameTs: lastFrame + 1, eye: [0.08, 0.25, 0.42] });
      }
      nextTick += tick;
    }
    if (ms < 1000) continue;
    const r = (s.take as (n: number, p?: unknown) => ReturnType<SightSampler['take']>)(ms, P);
    if (r.ok) ok++;
    else { reasons[r.reason] = (reasons[r.reason] ?? 0) + 1; refusedAt.push(ms); }
  }
  return { ok, of: 3000, reasons, refusedAt };
}
describe('R40 — STEP 4 hold: acceptance-window coverage over the sampling phase (spec §11.3)', () => {
  const table: Record<string, unknown> = {};
  const rec = (k: string, v: ReturnType<typeof coverage>) => { table[k] = { ok: v.ok, of: v.of, reasons: v.reasons }; evidence.R40 = table; save(); };
  it('reviewer scan, render 30 Hz: 10 / 11 / 12 / 13 / 14 / 15 / 20 / 30 Hz → 3000/3000 each', () => {
    const got = [10, 11, 12, 13, 14, 15, 20, 30].map((f) => { const c = coverage(f, 30); rec(`${f} Hz @30`, c); return [f, c.ok] as const; });
    for (const f of [7, 8, 9]) rec(`${f} Hz @30`, coverage(f, 30)); // below the supported rate: recorded (asserted below)
    expect(Object.fromEntries(got)).toEqual({ 10: 3000, 11: 3000, 12: 3000, 13: 3000, 14: 3000, 15: 3000, 20: 3000, 30: 3000 });
  });
  it('render 60 / 120 Hz: 10 / 11 / 13 / 15 / 30 Hz → 3000/3000', () => {
    const got: Record<string, number> = {};
    for (const r of [60, 120]) for (const f of [10, 11, 13, 15, 30]) { const c = coverage(f, r); rec(`${f} Hz @${r}`, c); got[`${f}@${r}`] = c.ok; }
    expect(Object.values(got).every((v) => v === 3000), JSON.stringify(got)).toBe(true);
  });
  it('7 Hz (below the supported rate) → never ok, the refusal names the rate', () => {
    const c = coverage(7, 30);
    rec('7 Hz @30 (rate)', c);
    expect(c.ok).toBe(0);
    expect(Object.keys(c.reasons)).toEqual(['rate']);
  });
  it('jitter ±20 ms (seeded) at 10 and 15 Hz, render 30 Hz → 3000/3000', () => {
    const a = coverage(10, 30, { jitterMs: 20, seed: 7 }), b = coverage(15, 30, { jitterMs: 20, seed: 11 });
    rec('10 Hz ±20 ms @30', a);
    rec('15 Hz ±20 ms @30', b);
    expect([a.ok, b.ok]).toEqual([3000, 3000]);
  });
  it('dropped frames: 15 Hz every 7th dropped → 3000/3000; 10 Hz one drop → refused at most 400 ms after it', () => {
    const a = coverage(15, 30, { drop: (i) => i % 7 === 6 });
    rec('15 Hz drop 1/7 @30', a);
    const DROP = 20; // frame 20 ≈ 2000 ms
    const b = coverage(10, 30, { drop: (i) => i === DROP });
    rec('10 Hz one drop @30', b);
    const late = b.refusedAt.filter((ms) => ms < 2000 || ms > 2000 + 400 + 34);
    expect(a.ok).toBe(3000);
    expect(late, 'refusals outside the 400 ms after the drop').toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------ R42
describe('R42 — the Home export holds the LAST show only (spec §11.5), production SpatialRecorder', () => {
  let now = 0;
  beforeEach(() => { now = 1000; vi.spyOn(performance, 'now').mockImplementation(() => now); });
  const app = (x: number) => ({ eye: [x, 0.25, 0.42], angle: { angleDegrees: 120, source: 'FIXED_ANGLE' }, tracking: { stats: { confidence: 1, hz: 15, status: 'tracking' } }, perf: { fps: 60 } }) as never;
  const setup = (step: string) => ({ step, state: null }) as never;
  /** n drawn show frames 100 ms apart; the eye x marks the show */
  const show = (r: SpatialRecorder, n: number, x: number, step = 'show') => { for (let i = 0; i < n; i++) { now += 100; r.tick(app(x), setup(step)); } };
  const home = (r: SpatialRecorder) => { now += 100; r.tick(app(0), setup('home')); (r as unknown as { endShow?: () => void }).endShow?.(); now += 5000; };
  it('show 1 = 10 samples → Home → show 2 = 10 samples → useHistory = 10 samples, all from show 2', () => {
    const r = new SpatialRecorder();
    show(r, 10, 0.011);
    home(r);
    show(r, 10, 0.022);
    r.useHistory();
    const out = { source: r.source, samples: r.samples.length, fromShow1: r.samples.filter((s) => s.eye[0] === 0.011).length, session: (r as unknown as { session?: number }).session ?? null };
    evidence.R42 = { twoShows: out };
    save();
    expect(out).toMatchObject({ source: 'last-show', samples: 10, fromShow1: 0 });
  });
  it('one show with a pause, a sheet and a background resume stays ONE session; no show → none + note', () => {
    const r = new SpatialRecorder();
    show(r, 5, 0.033);
    now += 4000; // paused / hidden: no frames, the step stays show
    show(r, 5, 0.033);
    r.useHistory();
    const one = { source: r.source, samples: r.samples.length };
    const empty = new SpatialRecorder();
    empty.useHistory();
    evidence.R42 = { ...(evidence.R42 as object), oneShow: one, noShow: { source: empty.source, note: empty.note } };
    save();
    expect(one).toEqual({ source: 'last-show', samples: 10 });
    expect(empty.source).toBe('none');
    expect(empty.note).toBeTruthy();
  });
});
