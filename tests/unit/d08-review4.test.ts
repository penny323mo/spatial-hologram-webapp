/**
 * Directive 08 — Independent Review Round 4 (docs/DIRECTIVE_08_SPEC.md §10): R63 — after a (re)start of a target, the
 * hold window may contain only frames CAPTURED at or after the retry. Deterministic: the PRODUCTION SetupController /
 * SightSampler / SightHolds / OneEuro3 driven by tests/unit/helpers/vcal-harness.ts (labelled seams; frames carry the
 * capture time, source 'captureTime', and arrive `latencyMs` later). Times are the harness's performance clock.
 * Phases: D08R4_PHASE=before (the reviewed 8377a00 — the defect is asserted as reproduced; it has no unrounded window
 * time, so the window start comes from the rounded record fields exactly as the reviewer computed it), default After.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { vcalRig, type Rig } from './helpers/vcal-harness';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D08R4_PHASE');

vi.mock('../../src/app', () => ({ mappingKey: () => 'unit-stub' }));

const PHASE = process.env.D08R4_PHASE ?? 'after';
const BEFORE = PHASE === 'before';
const evidence: Record<string, unknown> = { phase: PHASE };
afterAll(() => { mkdirSync(`${EV_ROOT}/d08/review4`, { recursive: true }); writeFileSync(`${EV_ROOT}/d08/review4/unit-${PHASE}.json`, JSON.stringify(evidence, null, 1)); });
beforeEach(() => { vi.restoreAllMocks(); vi.resetModules(); });
const R = (x: number | null | undefined, d = 3) => (x === null || x === undefined || !Number.isFinite(x) ? null : +x.toFixed(d));
type Hold = { spanMs: number; sampleAgeMs: number; captureToArrivalMs: number; frames: number; firstT?: number; lastT?: number; lastSeenAt?: number; confirmAt?: number };
const n = (h: Rig) => (h.setup.vcal?.records ?? []).length;

/** the reviewer's R62 input up to the realign state at the right target */
async function toRealign(o: { latencyMs: number; finalX?: (h: Rig) => number }) {
  const h = await vcalRig({ latencyMs: o.latencyMs });
  h.toStep4();
  h.alignAndTap('centre');
  h.alignAndTap('left');
  h.moveTo(0.074);
  h.run(h.clock.now + 1500);
  h.moveTo(o.finalX ? o.finalX(h) : h.straight('right', 0.225), 0.225, 0.42, 700);
  h.run(h.clock.now + 9600);
  return h;
}
/** a stage confirmation with its raw times; waits (and reports the wait) when there are not enough new frames yet */
function confirmAfter(h: Rig, retryAt: number, confirmAt: number) {
  h.run(retryAt + confirmAt);
  const confirmableAtPlan = !!h.status()?.confirm;
  let waitedMs = 0;
  if (!confirmableAtPlan) { const t0 = h.clock.now; h.untilConfirmable(6000); waitedMs = h.clock.now - t0; }
  const pointerdown = h.clock.now;
  const n0 = n(h);
  h.setup.vcalPointerDown('stage');
  h.run(h.clock.now + 85);
  const pointerup = h.clock.now;
  h.setup.vcalPointerUp(true);
  const rec = n(h) > n0 || h.setup.step !== 'vcal' ? (h.record('right') as { filtered: number[]; hold: Hold } | null) : null;
  const hd = rec?.hold;
  const rounded = hd ? pointerdown - hd.sampleAgeMs - hd.captureToArrivalMs - hd.spanMs - retryAt : null;
  const raw = hd && typeof hd.firstT === 'number' ? hd.firstT - retryAt : null;
  return {
    confirmableAtPlan, waitedMs: R(waitedMs, 1), recorded: !!rec,
    times: { retryAt: R(retryAt), pointerdown: R(pointerdown), pointerup: R(pointerup), firstCapture: hd?.firstT ?? null, lastCapture: hd?.lastT ?? null, lastArrival: hd?.lastSeenAt ?? null },
    window: hd && { frames: hd.frames, spanMs: hd.spanMs, sampleAgeMs: hd.sampleAgeMs, captureToArrivalMs: hd.captureToArrivalMs },
    windowStartRelMs: R(raw ?? rounded), windowStartFrom: raw !== null ? 'raw firstT' : 'rounded fields', windowStartRoundedRelMs: R(rounded, 0),
    recordedXmm: rec ? R(rec.filtered[0] * 1000, 2) : null, step: h.setup.step as string,
  };
}

describe('AC-R63-01 — latency 20 / 80 / 150 / 250 ms × a confirmation 410 / 500 / 600 ms after the retry', () => {
  for (const latencyMs of [20, 80, 150, 250]) {
    it(`latency ${latencyMs} ms`, async () => {
      const rows: Record<string, unknown>[] = [];
      for (const confirmAt of [410, 500, 600]) {
        vi.restoreAllMocks(); vi.resetModules();
        const h = await toRealign({ latencyMs });
        const retryAt = h.clock.now;
        h.setup.vcalRetryTarget();
        rows.push({ latencyMs, confirmAt, ...confirmAfter(h, retryAt, confirmAt) });
      }
      ((evidence.R63_01 ??= []) as unknown[]).push(...rows);
      for (const r of rows as { latencyMs: number; confirmAt: number; recorded: boolean; windowStartRelMs: number; step: string }[]) {
        const tag = `latency ${r.latencyMs} confirm ${r.confirmAt}`;
        expect(r.recorded, tag).toBe(true);
        if (BEFORE) { if (r.confirmAt === 410) expect(r.windowStartRelMs, tag).toBeLessThan(0); }
        else expect(r.windowStartRelMs, tag).toBeGreaterThanOrEqual(0);
      }
      if (BEFORE) expect((rows as { windowStartRelMs: number }[]).some((r) => r.windowStartRelMs < -latencyMs + 5)).toBe(true);
    });
  }
});

describe('AC-R63-02 — a different position before / after the retry (3 mm: inside the stability rule)', () => {
  it('no pre-retry frame in the new window; the filter lag is reported apart', async () => {
    const rows: Record<string, unknown>[] = [];
    for (const latencyMs of [80, 150, 250]) {
      vi.restoreAllMocks(); vi.resetModules();
      // before the retry the person is 3 mm off the plane (x +3 mm at y 225); after it, exactly on the plane
      const h = await toRealign({ latencyMs, finalX: (hh) => hh.straight('right', 0.225) + 0.003 });
      const p2 = h.straight('right', 0.225);
      const retryAt = h.clock.now;
      h.setup.vcalRetryTarget();
      h.moveTo(p2, 0.225, 0.42, 60); // moves at once onto the plane
      // the filter's own lag: the filtered eye at the first frames CAPTURED after the retry
      let firstPostRetryFilteredMm: number | null = null;
      for (let i = 0; i < 40 && firstPostRetryFilteredMm === null; i++) {
        h.run(h.clock.now + 16);
        const rw = h.tracking.rawWorld as { frameTs: number } | null;
        if (rw && rw.frameTs >= retryAt + 66) firstPostRetryFilteredMm = R((h.app.trackedEye[0] - p2) * 1000, 2);
      }
      const c = confirmAfter(h, retryAt, 600);
      rows.push({ latencyMs, ...c, recordedMinusP2mm: c.recordedXmm !== null ? R(c.recordedXmm - p2 * 1000, 2) : null, filterLagAtFirstPostRetryFrameMm: firstPostRetryFilteredMm });
    }
    evidence.R63_02 = rows;
    for (const r of rows as { latencyMs: number; recorded: boolean; windowStartRelMs: number }[]) {
      expect(r.recorded, `${r.latencyMs}`).toBe(true);
      if (!BEFORE) expect(r.windowStartRelMs, `${r.latencyMs}`).toBeGreaterThanOrEqual(0);
    }
    if (BEFORE) expect((rows as { windowStartRelMs: number }[]).some((r) => r.windowStartRelMs < 0)).toBe(true);
  });
});

describe('AC-R63-03 — old frames in flight, a short tracking stop, the same frame re-delivered', () => {
  it('none of them completes a confirmation; new frames then complete it', async () => {
    const rows: Record<string, unknown> = {};
    // (a) a short tracking stop right after the retry (300 ms no face), then back
    let h = await toRealign({ latencyMs: 150 });
    let retryAt = h.clock.now;
    h.setup.vcalRetryTarget();
    h.face(false); h.run(h.clock.now + 300);
    const duringStop = { confirm: h.status()?.confirm ?? null };
    let n0 = n(h); h.setup.vcalPointerDown('stage'); h.run(h.clock.now + 85); h.setup.vcalPointerUp(true);
    const stopTapRecorded = n(h) > n0;
    h.face(true);
    rows.trackingStop = { duringStop, stopTapRecorded, ...confirmAfter(h, retryAt, 900) };
    // (b) the same (last pre-retry) frame re-delivered: frames frozen for 700 ms after the retry
    vi.restoreAllMocks(); vi.resetModules();
    h = await toRealign({ latencyMs: 80 });
    retryAt = h.clock.now;
    h.freeze(true);
    h.setup.vcalRetryTarget();
    h.run(h.clock.now + 700);
    const frozen = { confirm: h.status()?.confirm ?? null, kind: h.status()?.kind ?? null };
    n0 = n(h); h.setup.vcalPointerDown('stage'); h.run(h.clock.now + 85); h.setup.vcalPointerUp(true); h.setup.vcalAligned();
    const frozenTapRecorded = n(h) > n0;
    h.freeze(false);
    rows.sameFrame = { frozen, frozenTapRecorded, ...confirmAfter(h, retryAt, 1400) };
    evidence.R63_03 = rows;
    const g = (k: string) => rows[k] as { stopTapRecorded?: boolean; frozenTapRecorded?: boolean; recorded: boolean; windowStartRelMs: number };
    expect(g('trackingStop').stopTapRecorded).toBe(false);
    expect(g('sameFrame').frozenTapRecorded).toBe(false);
    expect(g('trackingStop').recorded).toBe(true);
    expect(g('sameFrame').recorded).toBe(true);
    if (!BEFORE) { expect(g('trackingStop').windowStartRelMs).toBeGreaterThanOrEqual(0); expect(g('sameFrame').windowStartRelMs).toBeGreaterThanOrEqual(0); }
  });
});

describe('AC-R63-04 — the six R62 cases: still complete; the extra waiting time', () => {
  it('time from the retry to confirmable (latency 20 ms, the harness default)', async () => {
    const rows: Record<string, unknown>[] = [];
    for (const side of ['left', 'right'] as const) for (const off of [4, 6, 8]) {
      vi.restoreAllMocks(); vi.resetModules();
      const h = await vcalRig();
      h.toStep4(); h.alignAndTap('centre'); if (side === 'right') h.alignAndTap('left');
      h.moveTo(side === 'right' ? h.straight('right') - off / 1000 : h.straight('left') + off / 1000);
      h.run(h.clock.now + 1500);
      h.moveTo(h.straight(side, 0.225), 0.225, 0.42, 700);
      h.run(h.clock.now + 9600);
      const retryAt = h.clock.now;
      h.setup.vcalRetryTarget();
      h.untilConfirmable(6000);
      const toConfirmableMs = h.clock.now - retryAt;
      h.setup.vcalPointerDown('stage'); h.run(h.clock.now + 85); h.setup.vcalPointerUp(true);
      if (side === 'left') h.alignAndTap('right');
      h.run(h.clock.now + 300);
      rows.push({ side, off, toConfirmableMs: R(toConfirmableMs, 1), step: h.setup.step });
    }
    evidence.R63_04 = rows;
    for (const r of rows as { side: string; off: number; step: string }[]) expect(r.step, `${r.side} ${r.off}`).toBe('done');
  });
});
