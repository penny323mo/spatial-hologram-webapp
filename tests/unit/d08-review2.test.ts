/**
 * Directive 08 — Independent Review Round 2 (docs/DIRECTIVE_08_SPEC.md §8): R61 slow look-down reference drift.
 * Deterministic: the PRODUCTION SetupController / SightSampler / SightHolds / OneEuro3 (1.2 / 0.04) / solveVisual
 * driven by tests/unit/helpers/vcal-harness.ts (labelled seams; vcalRig defaults: left camera, 120°, correct camera
 * model, eye 250 / 420 mm, no HFOV / IPD fault). Alignment error of a record = |filtered.x − truthX| × 1000 (§8.3).
 * The same file runs on the reviewed HEAD d433c19 (D08R2_PHASE=before: the defect is asserted as reproduced) and on
 * the fix (After).
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { vcalRig, type Rig, type Side } from './helpers/vcal-harness';
import type { V } from './helpers/viewer-sim';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D08R2_PHASE');

vi.mock('../../src/app', () => ({ mappingKey: () => 'unit-stub' }));

const PHASE = process.env.D08R2_PHASE ?? 'after';
const BEFORE = PHASE === 'before';
const evidence: Record<string, unknown> = { phase: PHASE };
afterAll(() => { mkdirSync(`${EV_ROOT}/d08/review2`, { recursive: true }); writeFileSync(`${EV_ROOT}/d08/review2/unit-${PHASE}.json`, JSON.stringify(evidence, null, 1)); });
beforeEach(() => { vi.restoreAllMocks(); vi.resetModules(); });
const R = (x: number | null | undefined, d = 2) => (x === null || x === undefined || !Number.isFinite(x) ? null : +x.toFixed(d));
const ACCEPTED = ['applied', 'unchanged'];
const LIMIT = 4; // mm — 2σ, the R56 / R61 materiality (AC-R61 B)

const alignErr = (rec: { filtered: number[]; truthX: number } | null) => (rec ? Math.abs(rec.filtered[0] - rec.truthX) * 1000 : null);
const recOf = (h: Rig, side: Side) => h.record(side) as ({ filtered: number[]; truthX: number; hold?: Record<string, unknown> } | null);
/** the trusted reference the next confirmation is measured from (After: the anchor; Before: the chained ref) */
function reference(h: Rig) {
  const hs = (h.setup as any).holds;
  const a = hs?.anchor ?? hs?.ref ?? null;
  const c = hs?.cur ?? null;
  return { refYmm: a ? R(a.eye[1] * 1000, 1) : null, refResidualMm: a ? R(a.r0 * 1000) : null, curYmm: c ? R(c.eye[1] * 1000, 1) : null, curSuspect: c?.suspect ?? null };
}
/** a confirmation: (A) the stage — pointerdown, 85 ms, pointerup; (B) the button — pointerdown, 85 ms, the click */
function confirm(h: Rig, path: 'stage' | 'button') {
  h.setup.vcalPointerDown(path);
  h.run(h.clock.now + 85);
  if (path === 'stage') h.setup.vcalPointerUp(true);
  else h.setup.vcalAligned();
}
const n = (h: Rig) => (h.setup.vcal?.records ?? []).length;
const result = (h: Rig) => { const s = h.setup.vcal?.solve; return { step: h.setup.step as string, outcome: s?.outcome ?? null, code: s?.code ?? null, bLRMm: s?.consistency ? R(s.consistency.bLeftMm - s.consistency.bRightMm, 1) : null }; };
/** the person looks back at the picture, re-aligns, and taps the picture (after a refused confirmation) */
function recover(h: Rig, side: Side) {
  h.moveTo(h.straight(side));
  h.run(h.clock.now + 1500);
  h.untilConfirmable();
  h.run(h.clock.now + 200);
  confirm(h, 'stage');
  h.run(h.clock.now + 100);
}
/** one side with a look-down: aligned (moveTo + 1500 ms), lookDown(dy, 15, d), status at tapAt, then a confirmation */
function sideWithLookDown(h: Rig, side: Side, o: { dy: number; d: number; tapAt: number; path: 'stage' | 'button' }) {
  h.moveTo(h.straight(side));
  h.run(h.clock.now + 1500);
  const t0 = h.clock.now;
  h.lookDown(o.dy, 15, o.d);
  const trace: Record<string, unknown>[] = [];
  while (h.clock.now < t0 + o.tapAt - 1e-6) {
    h.run(Math.min(t0 + o.tapAt, h.clock.now + 100));
    const st = h.status();
    trace.push({ t: Math.round(h.clock.now - t0), eyeYmm: R(h.eye()[1] * 1000, 1), ...reference(h), status: st?.kind ?? null, confirm: st?.confirm ?? null });
  }
  const st = h.status();
  const atTap = { status: st?.kind ?? null, confirm: st?.confirm ?? null, ...reference(h) };
  const before = n(h), stage0 = h.stage();
  confirm(h, o.path);
  h.run(h.clock.now + 300);
  const recorded = n(h) > before || h.stage() !== stage0 || h.setup.step !== 'vcal';
  const rec = recorded ? recOf(h, side) : null;
  return { atTap, trace, recorded, recordedYmm: rec ? R(rec.filtered[1] * 1000, 2) : null, alignErrMm: R(alignErr(rec)), source: rec?.hold?.source ?? null, sampleAgeMs: rec?.hold?.sampleAgeMs ?? null };
}

describe('AC-R61 A — the reviewer inputs (right target, 25 mm / 15 mm, tap 1200 ms after the start)', () => {
  for (const path of ['stage', 'button'] as const) {
    it(`path ${path}: durations 250 / 500 / 750 / 900 / 1200 ms`, async () => {
      const rows: Record<string, unknown>[] = [];
      for (const d of [250, 500, 750, 900, 1200]) {
        vi.restoreAllMocks(); vi.resetModules();
        const h = await vcalRig();
        h.toStep4();
        h.alignAndTap('centre');
        h.alignAndTap('left');
        const r = sideWithLookDown(h, 'right', { dy: 25, d, tapAt: 1200, path });
        rows.push({ d, path, ...r, result: result(h) });
      }
      (evidence.A ??= {} as Record<string, unknown>) && ((evidence.A as Record<string, unknown>)[path] = rows);
      for (const row of rows as { d: number; recorded: boolean; alignErrMm: number | null; result: { outcome: string | null } }[]) {
        if (BEFORE) {
          if (row.d >= 750) { expect(row.recorded, `${row.d}`).toBe(true); expect(row.alignErrMm!, `${row.d}`).toBeGreaterThan(LIMIT); }
          else expect(row.recorded, `${row.d}`).toBe(false);
        } else {
          // B: a recorded sample is within 4 mm, or nothing is recorded (realign)
          if (row.recorded) expect(row.alignErrMm!, `${row.d}`).toBeLessThanOrEqual(LIMIT);
          if (row.d >= 750) expect(row.recorded, `${row.d}`).toBe(false);
        }
      }
    });
  }
});

describe('AC-R61 C — both sides look down (centre normal)', () => {
  it('durations 750 / 900 / 1200: no basic, no HIGH from look-down samples > 4 mm', async () => {
    const rows: Record<string, unknown>[] = [];
    for (const d of [750, 900, 1200]) {
      vi.restoreAllMocks(); vi.resetModules();
      const h = await vcalRig();
      h.toStep4();
      h.alignAndTap('centre');
      const L = sideWithLookDown(h, 'left', { dy: 25, d, tapAt: 1200, path: 'stage' });
      if (!L.recorded) recover(h, 'left');
      const Rr = sideWithLookDown(h, 'right', { dy: 25, d, tapAt: 1200, path: 'stage' });
      if (!Rr.recorded) recover(h, 'right');
      h.run(h.clock.now + 300);
      const errs = { left: R(alignErr(recOf(h, 'left'))), right: R(alignErr(recOf(h, 'right'))) };
      rows.push({ d, left: { firstTap: L.recorded, alignErrMm: L.alignErrMm }, right: { firstTap: Rr.recorded, alignErrMm: Rr.alignErrMm }, finalAlignErrMm: errs, result: result(h) });
    }
    evidence.C = rows;
    const g = (d: number) => rows.find((x) => x.d === d) as { finalAlignErrMm: { left: number; right: number }; result: { outcome: string } };
    if (BEFORE) {
      expect(g(750).result.outcome).toBe('basic'); // contaminated by the look-down samples
      expect(g(1200).finalAlignErrMm.right).toBeGreaterThan(LIMIT);
    } else {
      for (const d of [750, 900, 1200]) {
        expect(g(d).result.outcome, `${d}`).not.toBe('basic');
        expect(g(d).finalAlignErrMm.left, `${d}`).toBeLessThanOrEqual(LIMIT);
        expect(g(d).finalAlignErrMm.right, `${d}`).toBeLessThanOrEqual(LIMIT);
        expect(ACCEPTED, `${d}`).toContain(g(d).result.outcome);
      }
    }
  });
});

// ------------------------------------------------------------------------------------------------ D: the matrix
const matrix: Record<string, unknown>[] = [];
describe('AC-R61 D — drops 10 / 20 / 25 / 35 × durations 250 – 2000 × left / right / both × during / after the drop', () => {
  for (const dy of [10, 20, 25, 35]) for (const sides of [['left'], ['right'], ['left', 'right']] as Side[][]) for (const when of ['during', 'after'] as const) {
    it(`${dy} mm · ${sides.join('+')} · tap ${when}`, async () => {
      const rows: Record<string, unknown>[] = [];
      for (const d of [250, 500, 750, 900, 1200, 1500, 2000]) {
        vi.restoreAllMocks(); vi.resetModules();
        const h = await vcalRig();
        h.toStep4();
        h.alignAndTap('centre');
        const per: Record<string, unknown> = {};
        for (const side of ['left', 'right'] as Side[]) {
          if (sides.includes(side)) {
            const r = sideWithLookDown(h, side, { dy, d, tapAt: when === 'during' ? Math.round(d / 2) : d + 400, path: 'stage' });
            if (!r.recorded) recover(h, side);
            per[side] = { firstTap: r.recorded, firstStatus: r.atTap.status, alignErrMm: R(alignErr(recOf(h, side))) };
          } else {
            h.alignAndTap(side);
            per[side] = { firstTap: true, alignErrMm: R(alignErr(recOf(h, side))) };
          }
        }
        h.run(h.clock.now + 300);
        rows.push({ dy, sides: sides.join('+'), when, d, ...per, result: result(h) });
      }
      matrix.push(...rows);
      evidence.D = matrix;
      if (!BEFORE) for (const row of rows as { d: number; left: { alignErrMm: number }; right: { alignErrMm: number }; result: { outcome: string } }[]) {
        const tag = `${dy} mm ${sides.join('+')} ${when} ${row.d} ms`;
        expect(row.left.alignErrMm, tag).toBeLessThanOrEqual(LIMIT);
        expect(row.right.alignErrMm, tag).toBeLessThanOrEqual(LIMIT);
        expect(ACCEPTED, tag).toContain(row.result.outcome);
      }
    });
  }
});

// ------------------------------------------------------------------------------------------------ E: no over-blocking
describe('AC-R61 E — normal use still completes (no permanent block)', () => {
  async function journey(o: { y?: number; right?: (h: Rig) => void; opts?: Parameters<typeof vcalRig>[0] } = {}) {
    const h = await vcalRig(o.opts);
    const y = o.y ?? 0.25;
    h.toStep4();
    let refusals = 0;
    for (const side of ['centre', 'left', 'right'] as Side[]) {
      if (side === 'right' && o.right) o.right(h);
      else { h.moveTo(h.straight(side, y), y); h.run(h.clock.now + 1500); }
      for (let attempt = 0; attempt < 4; attempt++) {
        h.untilConfirmable(3000);
        const b = n(h), st0 = h.stage();
        confirm(h, 'stage');
        h.run(h.clock.now + 150);
        if (n(h) > b || h.stage() !== st0 || h.setup.step !== 'vcal') break;
        refusals++;
        h.run(h.clock.now + 800);
      }
    }
    h.run(h.clock.now + 300);
    return { refusals, result: result(h), alignErrMm: { centre: R(alignErr(recOf(h, 'centre'))), left: R(alignErr(recOf(h, 'left'))), right: R(alignErr(recOf(h, 'right'))) } };
  }
  it('lower eye height, sideways re-alignment (4 / 6 / 8 mm), look-down then back, along the aiming plane', async () => {
    const rows: Record<string, unknown> = {};
    rows.lowerEyeHeight220 = await journey({ y: 0.22 });
    for (const off of [4, 6, 8]) rows[`sideways${off}`] = await journey({ right: (h) => { h.moveTo(h.straight('right') - off / 1000); h.run(h.clock.now + 1500); h.moveTo(h.straight('right'), 0.25, 0.42, 400); h.run(h.clock.now + 1200); } });
    rows.lookDownThenBack = await journey({ right: (h) => { h.moveTo(h.straight('right')); h.run(h.clock.now + 1500); h.lookDown(25, 15, 900); h.run(h.clock.now + 1500); h.moveTo(h.straight('right'), 0.25, 0.42, 700); h.run(h.clock.now + 1500); } });
    rows.alongAimingPlane = await journey({ right: (h) => { h.moveTo(h.straight('right')); h.run(h.clock.now + 1500); h.moveTo(h.straight('right', 0.23), 0.23, 0.42, 900); h.run(h.clock.now + 1500); } });
    evidence.E = rows;
    for (const [k, v] of Object.entries(rows) as [string, { result: { step: string; outcome: string | null }; alignErrMm: Record<string, number> }][]) {
      expect(v.result.step, k).toBe('done');
      for (const sd of ['centre', 'left', 'right']) expect(v.alignErrMm[sd], `${k} ${sd}`).toBeLessThanOrEqual(LIMIT);
    }
  });
  it('false-refusal rate over noisy normal sessions (0.25 px landmark noise, natural sway)', async () => {
    const sessions: Record<string, unknown>[] = [];
    let refusals = 0, confirms = 0, done = 0;
    for (let seed = 1; seed <= 16; seed++) {
      vi.restoreAllMocks(); vi.resetModules();
      const ph = seed * 0.7;
      const sway = (t: number): V => [0.0015 * Math.sin((2 * Math.PI * 0.13 * t) / 1000 + ph), 0.003 * Math.sin((2 * Math.PI * 0.2 * t) / 1000 + 2 * ph), 0.002 * Math.sin((2 * Math.PI * 0.11 * t) / 1000 + ph)];
      const r = await journey({ opts: { noisePx: 0.25, seed, sway } });
      refusals += r.refusals;
      confirms += 3 + r.refusals;
      if (r.result.step === 'done') done++;
      sessions.push({ seed, ...r });
    }
    evidence.falseRefusal = { sessions: sessions.length, completed: done, refusals, confirmationsAttempted: confirms, falseRefusalRate: R(refusals / confirms, 3), detail: sessions };
    expect(done).toBe(sessions.length);
  });
});
