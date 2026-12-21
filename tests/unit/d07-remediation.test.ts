/**
 * Directive 07 — deterministic unit acceptance (docs/DIRECTIVE_07_SPEC.md §7): R28 availability / profile binding,
 * R29 per-profile upgrade state through the production store + write path, R30 the STEP 4 tap gate on the sight-plane
 * residual (the reviewer's samples verbatim), R36 the minimal diagnostic record and its migration.
 * Production pieces only. New modules are loaded dynamically so the same file runs (and fails) on the Before build.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { AXIS_CAL_VERSION, CalibrationStore, type Calibration } from '../../src/calibration/calibration';
import { computeLayout } from '../../src/core/geometry/layout';
import * as VC from '../../src/setup/visual-calibration';
import { sightPlane, sightTargetFor, SightSampler, writeVisual, type VisualSolve } from '../../src/setup/visual-calibration';
import { calFor } from './helpers/viewer-sim';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D07_PHASE');

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
const KEY = 'spatial-hologram.calibration';
beforeEach(() => mem.clear());
const PHASE = process.env.D07_PHASE ?? 'after';
const evidence: Record<string, unknown> = {};
const save = () => { mkdirSync(`${EV_ROOT}/d07`, { recursive: true }); writeFileSync(`${EV_ROOT}/d07/unit-${PHASE}.json`, JSON.stringify(evidence, null, 1)); };
const availability = () => import('../../src/calibration/availability').catch(() => null);

type Role = 'inner' | 'outer' | 'other';
const VALID = { axisCalibrated: true, axisVersion: AXIS_CAL_VERSION, directionConfirmed: true, centreCalibrated: true, centreBasisWmm: 110.93 };
function stored(profiles: Partial<Record<Role, Record<string, unknown>>>, extra: Partial<Calibration> = {}): CalibrationStore {
  const c = calFor({ side: 'left', hingeDeg: 120 });
  const cps = { ...c.cameraProfiles } as Record<string, unknown>;
  for (const [r, p] of Object.entries(profiles)) cps[r] = { ...c.cameraProfiles[r as Role], ...p };
  mem.set(KEY, JSON.stringify({ ...c, deviceConfirmed: true, setupComplete: true, ...extra, cameraProfiles: cps }));
  return new CalibrationStore('iphone-duo-inner');
}
const reload = () => new CalibrationStore('iphone-duo-inner');
const UNCHANGED = { outcome: 'unchanged', code: 'ok', update: null } as unknown as VisualSolve;
/** the production quick-visual success path of vcalFinish for `role` (bind → writeVisual → setupComplete → commit) */
function visualSuccess(st: CalibrationStore, role: Role) {
  st.beginDraft();
  if (st.value.cameraProfiles[role].axisVersion !== AXIS_CAL_VERSION) st.updateCamera(role, { axisVersion: AXIS_CAL_VERSION }, false);
  writeVisual(st, role, UNCHANGED, AXIS_CAL_VERSION, 110.93);
  st.update({ setupComplete: true });
  st.commitDraft(role);
}
const roles = (st: CalibrationStore) => ((st as unknown as { upgradeInvalidated?: Set<string> }).upgradeInvalidated ? [...(st as unknown as { upgradeInvalidated: Set<string> }).upgradeInvalidated] : null);

// ------------------------------------------------------------------------------------------------ R28
describe('R28 — stored availability vs the live camera (availability.ts)', () => {
  it('availability is the set of valid profiles; an `other` profile applies only to its bound device (legacy null adopts)', async () => {
    const AV = await availability();
    evidence.R28 = { moduleExists: !!AV };
    save();
    expect(AV, 'src/calibration/availability.ts (Before: missing — Home used the default identity)').not.toBeNull();
    const st = stored({ other: { ...VALID, boundDeviceId: 'dev-a' } });
    const cal = st.value;
    const boundKeptAfterReload = reload().value.cameraProfiles.other.boundDeviceId; // before the next store() replaces the storage
    const r = {
      available: AV!.availableRoles(cal, true),
      sameDevice: AV!.profileApplies(cal, { role: 'other', identified: false, deviceId: 'dev-a' }, true),
      otherDevice: AV!.profileApplies(cal, { role: 'other', identified: false, deviceId: 'dev-b' }, true),
      innerFresh: AV!.profileApplies(cal, { role: 'inner', identified: true, deviceId: 'dev-a' }, true),
      legacy: AV!.profileApplies(stored({ other: VALID }).value, { role: 'other', identified: false, deviceId: 'dev-z' }, true),
      boundKeptAfterReload,
    };
    evidence.R28 = { moduleExists: true, ...r };
    save();
    // §11.2 (review R39) adds the evidence class to every result; the decisions are unchanged
    expect(r).toEqual({ available: ['other'], sameDevice: { applies: true, match: 'exact' }, otherDevice: { applies: false, reason: 'other-device', match: 'different' }, innerFresh: { applies: false, reason: 'uncalibrated' }, legacy: { applies: true, match: 'legacy', adopt: true }, boundKeptAfterReload: 'dev-a' });
  });
});

describe('R28 — a new deviceId for the same camera (spec §2.1 rule 5, superseded by §11.2)', () => {
  it('the bound label identifies the camera again only when no other available camera has that label', async () => {
    const AV = await availability();
    expect(AV).not.toBeNull();
    const cal = stored({ other: { ...VALID, boundDeviceId: 'dev-a', boundLabel: 'Front Camera' } }).value;
    const id = { role: 'other' as const, identified: false, deviceId: 'dev-new' };
    const r = {
      uniqueLabel: AV!.profileApplies(cal, id, true, { label: 'Front Camera', labels: ['Front Camera', 'Back Camera'], devices: [{ deviceId: 'dev-new', label: 'Front Camera' }, { deviceId: 'dev-r', label: 'Back Camera' }] } as never),
      sharedLabel: AV!.profileApplies(cal, id, true, { label: 'Front Camera', labels: ['Front Camera', 'Front Camera'] }),
      otherLabel: AV!.profileApplies(cal, id, true, { label: 'Back Camera', labels: ['Front Camera', 'Back Camera'] }),
      noLiveInfo: AV!.profileApplies(cal, id, true),
      unlabelledBinding: AV!.profileApplies(stored({ other: { ...VALID, boundDeviceId: 'dev-a' } }).value, id, true, { label: 'Front Camera', labels: ['Front Camera'] }),
    };
    evidence.R28label = r;
    save();
    // SUPERSEDED by §11.2 (review R39): a unique label is supporting evidence only — the user confirms once (no
    // automatic re-bind); the other decisions are unchanged
    expect(r).toEqual({ uniqueLabel: { applies: false, reason: 'confirm', match: 'probable' }, sharedLabel: { applies: false, reason: 'other-device', match: 'different' }, otherLabel: { applies: false, reason: 'other-device', match: 'different' }, noLiveInfo: { applies: false, reason: 'other-device', match: 'different' }, unlabelledBinding: { applies: false, reason: 'other-device', match: 'different' } });
  });
});

// ------------------------------------------------------------------------------------------------ R29
describe('R29 — upgrade state per profile, cleared only by a committed valid calibration', () => {
  it('reviewer: v2 profile → writeVisual (v3) → valid draft committed → no longer upgrade-invalidated; reload agrees', () => {
    const st = stored({ other: { ...VALID, axisVersion: 2 } });
    const start = { flag: st.axisInvalidatedByUpgrade, roles: roles(st), otherValid: st.value.cameraProfiles.other.axisCalibrated };
    visualSuccess(st, 'other');
    const after = { flag: st.axisInvalidatedByUpgrade, roles: roles(st), axisCalibrated: st.value.cameraProfiles.other.axisCalibrated, setupComplete: st.value.setupComplete };
    const re = reload();
    const afterReload = { flag: re.axisInvalidatedByUpgrade, roles: roles(re), axisCalibrated: re.value.cameraProfiles.other.axisCalibrated };
    evidence.R29a = { start, after, afterReload };
    save();
    expect(start).toEqual({ flag: true, roles: ['other'], otherValid: false });
    expect(after).toEqual({ flag: false, roles: [], axisCalibrated: true, setupComplete: true });
    expect(afterReload).toEqual({ flag: false, roles: [], axisCalibrated: true });
  });
  it('one old profile is tracked on its own (outer v2 + inner valid)', () => {
    const st = stored({ inner: VALID, outer: { ...VALID, axisVersion: 2 } });
    evidence.R29b = { flag: st.axisInvalidatedByUpgrade, roles: roles(st), innerValid: st.value.cameraProfiles.inner.axisCalibrated };
    save();
    expect(roles(st)).toEqual(['outer']);
    expect(st.value.cameraProfiles.inner.axisCalibrated).toBe(true);
  });
  it('cancel (rollback), estimate (flags false, committed) and a rejected result keep the upgrade state', () => {
    const st = stored({ other: { ...VALID, axisVersion: 2 } });
    st.beginDraft();
    st.updateCamera('other', { axisVersion: AXIS_CAL_VERSION }, false);
    st.rollbackDraft();
    const cancel = roles(st);
    st.beginDraft();
    writeVisual(st, 'other', { outcome: 'rejected', code: 'span', update: null } as unknown as VisualSolve, AXIS_CAL_VERSION, 110.93);
    st.rollbackDraft();
    const rejected = roles(st);
    st.beginDraft();
    st.updateCamera('other', { axisVersion: AXIS_CAL_VERSION, axisCalibrated: false, directionConfirmed: false, centreCalibrated: false }, false);
    st.commitDraft('other');
    const estimate = roles(st);
    evidence.R29c = { cancel, rejected, estimate, flag: st.axisInvalidatedByUpgrade };
    save();
    expect({ cancel, rejected, estimate, flag: st.axisInvalidatedByUpgrade }).toEqual({ cancel: ['other'], rejected: ['other'], estimate: ['other'], flag: true });
  });
  it('a calibration of `other` binds the live device (commit path stores boundDeviceId)', async () => {
    const AV = await availability();
    expect(AV).not.toBeNull();
    const st = stored({ other: { ...VALID, axisVersion: 2 } });
    st.beginDraft();
    AV!.bindProfile(st, 'other', 'dev-live');
    visualSuccess(st, 'other');
    expect(reload().value.cameraProfiles.other.boundDeviceId).toBe('dev-live');
  });
});

// ------------------------------------------------------------------------------------------------ R30
describe('R30 — STEP 4 tap gate on the sight-plane residual (spec §3)', () => {
  const cal = calFor({ side: 'left', hingeDeg: 120 });
  const L = computeLayout(cal, { viewportW: 669, viewportH: 951, segments: [], estimatedFoldY: 475.5, hingeAngleDeg: 120, cameraRole: 'inner' });
  const plane = (side: 'centre' | 'left' | 'right') => sightPlane(sightTargetFor(L, side), L.planes)!;
  type P = { a: number; k: number };
  /** samples: [t ms, x mm, y mm, z mm] → take(now) on the production sampler */
  const run = (pts: number[][], now: number, p: P | undefined, since = 0) => {
    const s = new SightSampler();
    s.restart(since);
    pts.forEach(([t, x, y, z], i) => s.push({ t, frameTs: i + 1, eye: [x / 1000, y / 1000, z / 1000] }));
    return (s.take as (now: number, p?: P) => ReturnType<SightSampler['take']>)(now, p);
  };
  const hz = (f: number, from: number, to: number, eye: (t: number) => number[]) => { const out: number[][] = []; for (let t = from; t <= to + 1e-9; t += 1000 / f) out.push([Math.round(t), ...eye(t)]); return out; };
  const R = plane('right'), C = plane('centre');
  const rx = (y: number) => (R.a + R.k * (y / 1000)) * 1000; // straight x (mm) on the right target's plane at height y

  const cases: { name: string; pts: number[][]; now: number; p: P | undefined; want: boolean; reason?: string }[] = [
    { name: 'reviewer burst: 300/333/366/399 ms, x 80, y 210→270, z 420, take(401)', pts: [[300, 80, 210, 420], [333, 80, 230, 420], [366, 80, 250, 420], [399, 80, 270, 420]], now: 401, p: R, want: false, reason: 'short' },
    { name: 'same eye path at 10 Hz (y 210→270 over the window)', pts: hz(10, 100, 800, (t) => [80, t < 400 ? 210 : 210 + ((t - 400) / 400) * 60, 420]), now: 800, p: R, want: false, reason: 'moving' },
    { name: 'burst of a still eye (4 frames inside 99 ms)', pts: [[300, 80, 250, 420], [333, 80, 250, 420], [366, 80, 250, 420], [399, 80, 250, 420]], now: 401, p: R, want: false, reason: 'short' },
    { name: 'tracker freeze (260 ms gap inside the window)', pts: [[610, 80, 250, 420], [640, 80, 250, 420], [900, 80, 250, 420], [950, 80, 250, 420], [1000, 80, 250, 420]], now: 1000, p: R, want: false, reason: 'gap' },
    { name: 'vertical move 60 mm at the RIGHT target (k = 0.272)', pts: hz(15, 0, 1000, (t) => [80, 210 + (t / 1000) * 60, 420]), now: 1000, p: R, want: false, reason: 'moving' },
    { name: 'vertical move 60 mm at the CENTRE target (k = 0)', pts: hz(15, 0, 1000, (t) => [0, 210 + (t / 1000) * 60, 420]), now: 1000, p: C, want: true },
    { name: 'moving ALONG the right plane (x = a + k·y, y 210→270)', pts: hz(15, 0, 1000, (t) => { const y = 210 + (t / 1000) * 60; return [rx(y), y, 420]; }), now: 1000, p: R, want: true },
    { name: 'depth move 80 mm at the right target (plane independent of z)', pts: hz(15, 0, 1000, (t) => [rx(250), 250, 400 + (t / 1000) * 80]), now: 1000, p: R, want: true },
    { name: 'normal 15 Hz, still', pts: hz(15, 0, 1000, () => [rx(250), 250, 420]), now: 1000, p: R, want: true },
    { name: 'normal 10 Hz, still (lowest supported rate)', pts: hz(10, 50, 950, () => [rx(250), 250, 420]), now: 960, p: R, want: true },
    { name: '30 Hz, still', pts: hz(30, 0, 1000, () => [rx(250), 250, 420]), now: 1000, p: R, want: true },
  ];
  it.each(cases)('$name', ({ pts, now, p, want, reason }) => {
    const r = run(pts, now, p);
    (evidence.R30 ??= {} as Record<string, unknown>);
    (evidence.R30 as Record<string, unknown>)[cases.find((c) => c.pts === pts)!.name] = r;
    save();
    expect(r.ok).toBe(want);
    if (!want) expect((r as { reason: string }).reason).toBe(reason);
  });
  it('plane facts the thresholds use (spec §3): side k = ±0.272, centre k = 0', () => {
    expect(+R.k.toFixed(3)).toBe(0.272);
    expect(+plane('left').k.toFixed(3)).toBe(-0.272);
    expect(C.k).toBe(0);
  });
});

// ------------------------------------------------------------------------------------------------ R36
describe('R36 — the visual-calibration diagnostic record keeps no identifier and no raw eye data', () => {
  const v2 = {
    version: 2, key: 'k', result: 'unchanged', confidence: 'high', steps: { lines: 'confirmed', ground: 'confirmed', sight: 'confirmed' },
    session: { role: 'other', deviceId: 'dev-secret', stream: 1 }, resets: ['geometry'],
    solve: { outcome: 'unchanged', code: 'ok', consistency: { bLeftMm: 0.1 }, offsetMm: 0, sdOffsetMm: 1.4, check: { residCurrentMm: 0.3, residChosenMm: 0.3, pass: true }, ipd: 'estimate', fitScale: 1, sdScale: 0.1, reason: 'x' },
    records: [{ side: 'left', role: 'fit', at: 1, raw: { eyeMid: { x: 0.4, y: 0.5 }, ipd: 0.14 }, filtered: [0.01, 0.25, 0.42], expected: { nominal: [0, 0.25, 0.42], x: 0, zFront: 0, zBack: 0 }, truthX: -0.08, residualMm: 0.4, hold: { frames: 9, spreadMm: 0.5 }, session: { role: 'other', deviceId: 'dev-secret', stream: 1, epoch: 3 } }],
    at: 2,
  };
  it('migration v2 → v3 drops deviceId / raw / filtered / ipd / stream and keeps the summary', () => {
    const fn = (VC as Record<string, unknown>).migrateVisualRecord as ((r: unknown) => Record<string, unknown> | null) | undefined;
    evidence.R36 = { migrateExists: !!fn };
    save();
    expect(fn, 'migrateVisualRecord (Before: missing — the record kept the raw fields)').toBeTypeOf('function');
    const m = fn!(v2)!;
    const s = JSON.stringify(m);
    evidence.R36 = { migrateExists: true, migrated: m };
    save();
    for (const bad of ['dev-secret', 'deviceId', 'eyeMid', '"raw"', '"filtered"', '"ipd"', '"stream"', 'truthX', 'expected']) expect(s.includes(bad), bad).toBe(false);
    expect(m).toMatchObject({ version: 3, result: 'unchanged', confidence: 'high', resets: ['geometry'], solve: { outcome: 'unchanged', code: 'ok', offsetMm: 0 }, records: [{ side: 'left', role: 'fit', residualMm: 0.4, hold: { frames: 9, spreadMm: 0.5 } }] });
    expect(fn!(m)).toEqual(m); // v3 is kept as is
    expect(fn!('garbage')).toBeNull();
  });
});
