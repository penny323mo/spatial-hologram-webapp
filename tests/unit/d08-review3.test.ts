/**
 * Directive 08 — Independent Review Round 3 (docs/DIRECTIVE_08_SPEC.md §9): R62 — a first still head that was not yet
 * aligned must not block a genuine re-alignment at a lower viewing height; an explicit, local recovery; retry of the
 * current target only. Deterministic: the PRODUCTION SetupController / SightSampler / SightHolds / OneEuro3 / solve driven
 * by tests/unit/helpers/vcal-harness.ts (labelled seams; vcalRig defaults: left camera, 120°, correct camera model, eye
 * 250 / 420 mm). Alignment error of a record = |filtered.x − truthX| × 1000.
 * Phases: D08R3_PHASE=before (the reviewed d2441d9: the defect is asserted as reproduced), =d433c19 (before R61: the
 * old build completes the same input — comparison only), default After.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { vcalRig, type Rig } from './helpers/vcal-harness';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D08R3_PHASE');

vi.mock('../../src/app', () => ({ mappingKey: () => 'unit-stub' }));

const PHASE = process.env.D08R3_PHASE ?? 'after';
const BEFORE = PHASE === 'before', OLD = PHASE === 'd433c19', AFTER = !BEFORE && !OLD;
const evidence: Record<string, unknown> = { phase: PHASE };
afterAll(() => { mkdirSync(`${EV_ROOT}/d08/review3`, { recursive: true }); writeFileSync(`${EV_ROOT}/d08/review3/unit-${PHASE}.json`, JSON.stringify(evidence, null, 1)); });
beforeEach(() => { vi.restoreAllMocks(); vi.resetModules(); });
const R = (x: number | null | undefined, d = 2) => (x === null || x === undefined || !Number.isFinite(x) ? null : +x.toFixed(d));
const ACCEPTED = ['applied', 'unchanged'];
const n = (h: Rig) => (h.setup.vcal?.records ?? []).length;
const alignErr = (rec: { filtered: number[]; truthX: number } | null) => (rec ? Math.abs(rec.filtered[0] - rec.truthX) * 1000 : null);
const result = (h: Rig) => { const s = h.setup.vcal?.solve; return { step: h.setup.step as string, stage: h.stage() ?? null, outcome: s?.outcome ?? null, code: s?.code ?? null }; };
const recordsJson = (h: Rig) => JSON.stringify((h.setup.vcal?.records ?? []).map((r: Record<string, unknown>) => ({ ...r, at: 0 })));
const bindJson = (h: Rig) => JSON.stringify({ bind: h.setup.vcal?.bind, epoch: h.setup.vcal?.sightBind?.epoch, check: h.setup.vcal?.check, obs: h.setup.vcal?.obs });
function stageTap(h: Rig) {
  if (typeof h.setup.vcalPointerDown !== 'function') return h.setup.vcalAligned();
  h.setup.vcalPointerDown('stage');
  h.run(h.clock.now + 85);
  h.setup.vcalPointerUp(true);
}
function anchorOf(h: Rig) {
  const a = (h.setup as any).holds?.anchor;
  return a ? { xMm: R(a.eye[0] * 1000), yMm: R(a.eye[1] * 1000, 1), residualMm: R(a.r0 * 1000) } : null;
}
/** the reviewer's R62 input: first stop `off` short of the straight position, then y 225 on the sight plane, 9.6 s */
function r62(h: Rig, side: 'left' | 'right', offMm: number) {
  const off = offMm / 1000;
  h.moveTo(side === 'right' ? h.straight('right') - off : h.straight('left') + off);
  h.run(h.clock.now + 1500);
  const anchor = anchorOf(h);
  h.moveTo(h.straight(side, 0.225), 0.225, 0.42, 700);
  h.run(h.clock.now + 9600);
  const st = h.status();
  const take = (h.setup as any).holds?.cur?.take;
  const p = h.plane(side);
  return {
    anchor,
    status: st && { kind: st.kind, confirm: st.confirm, progress: st.progress, stuck: st.stuck },
    trueEyeMm: h.eye().map((v) => R(v * 1000)),
    filteredMm: take ? take.eye.map((v: number) => R(v * 1000)) : null,
    filteredAlignErrMm: take ? R(Math.abs(take.eye[0] - (p.a + p.k * take.eye[1])) * 1000) : null,
    records: n(h), stage: h.stage(),
  };
}

describe('AC-R62-01 / 02 — the six reviewer cases (left / right × 4 / 6 / 8 mm first stop, then y 225 on the plane)', () => {
  for (const side of ['left', 'right'] as const) for (const off of [4, 6, 8]) {
    it(`${side} ${off} mm`, async () => {
      const h = await vcalRig();
      h.toStep4();
      h.alignAndTap('centre');
      if (side === 'right') h.alignAndTap('left');
      const kept = recordsJson(h);
      const at = r62(h, side, off);
      const row: Record<string, unknown> = { side, off, at9600: at };
      if (AFTER) {
        // the explicit local recovery: 【重新對準呢個位置】 (one extra tap), fresh samples, then the picture tap
        const retryAt = h.clock.now;
        h.setup.vcalRetryTarget();
        h.run(h.clock.now + 50);
        const afterRetry = { kind: h.status()?.kind, confirm: h.status()?.confirm, records: n(h), keptUnchanged: recordsJson(h) === kept };
        h.untilConfirmable(4000);
        const tapAt = h.clock.now;
        stageTap(h);
        h.run(h.clock.now + 100);
        const rec = h.record(side) as { filtered: number[]; truthX: number; hold: { spanMs: number; sampleAgeMs: number; captureToArrivalMs: number; firstT?: number } } | null;
        if (side === 'left') { h.alignAndTap('right'); }
        h.run(h.clock.now + 300);
        // D08 review 4 R64: sampleAgeMs is measured from POINTERDOWN (tapAt) — the earlier "+ 85" (pointerdown → pointerup)
        // was wrong. The unrounded first capture time of the window is used when the build records it (R63)
        const startRounded = rec ? tapAt - rec.hold.sampleAgeMs - rec.hold.captureToArrivalMs - rec.hold.spanMs - retryAt : null;
        const startRaw = rec && typeof rec.hold.firstT === 'number' ? rec.hold.firstT - retryAt : null;
        row.recovery = { extraTaps: 1, afterRetry, recordedAlignErrMm: R(alignErr(rec)), recordedYmm: rec ? R(rec.filtered[1] * 1000, 1) : null, windowStartAfterRetryMs: R(startRaw ?? startRounded, 3), windowStartFrom: startRaw !== null ? 'raw firstT' : 'rounded fields', windowStartRoundedMs: R(startRounded, 0), result: result(h) };
      } else {
        h.run(h.clock.now + 200);
        if (OLD) { stageTap(h); h.run(h.clock.now + 100); if (side === 'left') h.alignAndTap('right'); h.run(h.clock.now + 300); }
        row.result = result(h);
      }
      (evidence.cases ??= [] as unknown[]) && (evidence.cases as unknown[]).push(row);
      if (BEFORE) {
        expect(at.status).toMatchObject({ kind: 'realign', confirm: false, progress: 1, stuck: false });
        expect(at.filteredAlignErrMm!).toBeLessThan(1); // truly on the sight plane, yet refused
        expect(at.records).toBe(side === 'right' ? 2 : 1);
      } else if (OLD) {
        // comparison only (no assertion): d433c19 completes 4 / 6 mm, but the 8 mm first stop is refused there too
      } else {
        const rc = row.recovery as { afterRetry: { records: number; keptUnchanged: boolean }; recordedAlignErrMm: number; windowStartAfterRetryMs: number; result: { step: string; outcome: string } };
        expect(at.status!.kind).toBe('realign'); // the protection itself is unchanged
        expect(rc.afterRetry).toMatchObject({ records: side === 'right' ? 2 : 1, keptUnchanged: true });
        expect(rc.recordedAlignErrMm).toBeLessThanOrEqual(4);
        expect(rc.windowStartAfterRetryMs).toBeGreaterThanOrEqual(0);
        expect(rc.result.step).toBe('done');
        expect(ACCEPTED).toContain(rc.result.outcome);
      }
    });
  }
});

describe('AC-R62-01 controls — the reviewer\'s three completing variants', () => {
  it('directly to the low aligned position; pure sideways 74 → 80; back to 80 / 250 after the refusal', async () => {
    const rows: Record<string, unknown> = {};
    // (1) directly to x 73.2, y 225
    let h = await vcalRig();
    h.toStep4(); h.alignAndTap('centre'); h.alignAndTap('left');
    h.moveTo(h.straight('right', 0.225), 0.225); h.run(h.clock.now + 1500); h.untilConfirmable(); stageTap(h); h.run(h.clock.now + 300);
    rows.directLow = result(h);
    // (2) at y 250: 74 → 80 sideways
    vi.restoreAllMocks(); vi.resetModules();
    h = await vcalRig();
    h.toStep4(); h.alignAndTap('centre'); h.alignAndTap('left');
    h.moveTo(0.074); h.run(h.clock.now + 1500); h.moveTo(h.straight('right'), 0.25, 0.42, 400); h.run(h.clock.now + 1500); h.untilConfirmable(); stageTap(h); h.run(h.clock.now + 300);
    rows.sideways = result(h);
    // (3) the R62 refusal, then back to 80 / 250
    vi.restoreAllMocks(); vi.resetModules();
    h = await vcalRig();
    h.toStep4(); h.alignAndTap('centre'); h.alignAndTap('left');
    r62(h, 'right', 6);
    h.moveTo(h.straight('right'), 0.25, 0.42, 700); h.run(h.clock.now + 1500); h.untilConfirmable(); stageTap(h); h.run(h.clock.now + 300);
    rows.backToOriginal = result(h);
    evidence.controls = rows;
    for (const [k, v] of Object.entries(rows) as [string, { step: string }][]) expect(v.step, k).toBe('done');
  });
});

describe('AC-R62-03 / 04 / 05 — retry the current target', () => {
  it('right keeps 2 records, left keeps 1 (content and binding unchanged); taps right after the retry record nothing', async () => {
    const rows: Record<string, unknown> = {};
    for (const side of ['left', 'right'] as const) {
      vi.restoreAllMocks(); vi.resetModules();
      const h = await vcalRig();
      h.toStep4(); h.alignAndTap('centre'); if (side === 'right') h.alignAndTap('left');
      r62(h, side, 6);
      const before = { n: n(h), recs: recordsJson(h), bind: bindJson(h) };
      if (AFTER) h.setup.vcalRetryTarget(); else h.setup.vcalRetry();
      h.run(h.clock.now + 30);
      const after = { n: n(h), stage: h.stage(), recsSame: recordsJson(h) === before.recs, bindSame: bindJson(h) === before.bind };
      // immediate repeated taps (picture + button) — nothing may be recorded from before the retry
      const tapsRecorded: number[] = [];
      for (let i = 0; i < 3; i++) { stageTap(h); h.setup.vcalAligned(); h.run(h.clock.now + 40); tapsRecorded.push(n(h) - after.n); }
      rows[side] = { before: before.n, after, tapsRecorded };
    }
    evidence.retry = rows;
    const g = (s: string) => rows[s] as { before: number; after: { n: number; stage: string; recsSame: boolean; bindSame: boolean }; tapsRecorded: number[] };
    if (BEFORE) {
      // the reproduction: the only retry restarts all three targets
      expect(g('left')).toMatchObject({ before: 1, after: { n: 0, stage: 'sight-centre' } });
      expect(g('right')).toMatchObject({ before: 2, after: { n: 0, stage: 'sight-centre' } });
    } else if (AFTER) {
      expect(g('left')).toMatchObject({ before: 1, after: { n: 1, stage: 'sight-left', recsSame: true, bindSame: true } });
      expect(g('right')).toMatchObject({ before: 2, after: { n: 2, stage: 'sight-right', recsSame: true, bindSame: true } });
      expect(g('left').tapsRecorded).toEqual([0, 0, 0]);
      expect(g('right').tapsRecorded).toEqual([0, 0, 0]);
    }
  });
  it.skipIf(!AFTER)('a camera / stream / epoch / geometry change during the retry resets by the existing rule', async () => {
    const rows: Record<string, unknown> = {};
    for (const change of ['stream', 'epoch', 'geometry', 'camera', 'invalidAtRetry']) {
      vi.restoreAllMocks(); vi.resetModules();
      const h = await vcalRig();
      h.toStep4(); h.alignAndTap('centre'); h.alignAndTap('left');
      r62(h, 'right', 6);
      if (change === 'invalidAtRetry') { h.tracking.streamGeneration++; h.setup.vcalRetryTarget(); }
      else {
        h.setup.vcalRetryTarget();
        h.run(h.clock.now + 100);
        if (change === 'stream') h.tracking.streamGeneration++;
        if (change === 'epoch') h.tracking.epoch++;
        if (change === 'geometry') h.app.layout = h.layoutOf(128);
        if (change === 'camera') h.tracking.identity = { role: 'inner', deviceId: 'dev-2' };
      }
      h.run(h.clock.now + 200);
      rows[change] = { records: n(h), step: h.setup.step, stage: h.stage() ?? null, resets: h.setup.vcal?.resets ?? [] };
    }
    evidence.retryBinding = rows;
    for (const [k, v] of Object.entries(rows) as [string, { records: number; resets: string[] }][]) {
      expect(v.records, k).toBe(0);
      expect(v.resets.length, k).toBeGreaterThan(0);
    }
  });
});
