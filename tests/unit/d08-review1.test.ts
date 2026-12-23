/**
 * Directive 08 — Independent Review Round 1 (docs/DIRECTIVE_08_SPEC.md §7): R56 – R60, A, B, R53 supplement.
 * Deterministic. The PRODUCTION SetupController / SightSampler / solveVisual / CalibrationStore and OneEuro3 (1.2 / 0.04)
 * are driven through STEP 4 by tests/unit/helpers/vcal-harness.ts (labelled seams: a minimal app object, tracked eyes
 * from the viewer-sim camera + the production estimator, 30 Hz frames, a manual clock). The reviewer's set-up: left
 * camera, 120°, HFOV 62°, IPD 63, eye y 250 z 420, targets 0 / −80 / +80 mm, look-down 250 ms (25 mm lower, 15 mm
 * closer). The same file runs on the reviewed HEAD `96506dd` (D08R_PHASE=before — the defects are asserted as
 * reproduced) and on the fix (After); After-only interfaces are feature-checked.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import * as VC0 from '../../src/setup/visual-calibration';
import { sightPlane, sightTargetFor, solveVisual, straightX, type SightObs, type VisualSolve } from '../../src/setup/visual-calibration';
import { vcalRig, CAL_KEY, SUMMARY_KEY, type Rig, type Side } from './helpers/vcal-harness';
import { estimate, layouts, type Truth, type V } from './helpers/viewer-sim';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D08R_PHASE');

vi.mock('../../src/app', () => ({ mappingKey: () => 'unit-stub' }));

const PHASE = process.env.D08R_PHASE ?? 'after';
const BEFORE = PHASE === 'before';
const VC = VC0 as unknown as Record<string, any>;
const evidence: Record<string, unknown> = { phase: PHASE };
afterAll(() => { mkdirSync(`${EV_ROOT}/d08/review1`, { recursive: true }); writeFileSync(`${EV_ROOT}/d08/review1/unit-${PHASE}.json`, JSON.stringify(evidence, null, 1)); });
beforeEach(() => { vi.restoreAllMocks(); vi.resetModules(); });
const R = (x: number | null | undefined, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? null : +x.toFixed(d));
const ACCEPTED = ['applied', 'unchanged'];

/** the person's confirmation: the stage tap (After) decides at pointerdown; the button (both builds) at the call */
function tap(r: Rig, how: 'button' | 'stage') {
  if (how === 'stage' && typeof r.setup.vcalPointerDown === 'function') {
    r.setup.vcalPointerDown('stage');
    r.run(r.clock.now + 80);
    r.setup.vcalPointerUp(true);
  } else r.setup.vcalAligned();
}
const nRec = (r: Rig) => (r.setup.vcal?.records ?? []).length;
/** plane residual (mm) of a recorded tracked eye */
function residualOf(r: Rig, side: Side): number | null {
  const rec = r.record(side);
  if (!rec) return null;
  const p = r.plane(side);
  return (rec.filtered[0] - (p.a + p.k * rec.filtered[1])) * 1000;
}
/**
 * one target like a person: move to the straight position (+ aim), wait until confirmable, stay 300 ms; optionally
 * look down (dy / dz mm over 250 ms) and tap T ms after it started. A refused tap → the person looks back at the picture,
 * re-aligns and taps the picture (After) / the button.
 */
function target(r: Rig, side: Side, o: { aimMm?: number; look?: { T: number; dy: number; dz?: number }; how?: 'button' | 'stage' } = {}) {
  const x = r.straight(side) + (o.aimMm ?? 0) / 1000;
  r.moveTo(x);
  r.run(r.clock.now + 1200);
  r.untilConfirmable();
  r.run(r.clock.now + 300);
  let atTap: unknown = null;
  if (o.look) {
    const t0 = r.clock.now;
    r.lookDown(o.look.dy, o.look.dz ?? 15);
    r.run(t0 + o.look.T);
    const s = r.status();
    atTap = { kind: s?.kind ?? null, confirm: s?.confirm ?? null, eyeY: R(r.eye()[1] * 1000) };
  }
  const before = nRec(r), stage0 = r.stage();
  tap(r, o.how ?? 'button');
  r.run(r.clock.now + 50);
  const first = nRec(r) > before || r.stage() !== stage0 || r.setup.step !== 'vcal';
  const refusal = first ? null : { kind: r.status()?.kind ?? null, text: r.status()?.text ?? null };
  if (!first) {
    r.moveTo(x);
    r.run(r.clock.now + 1500);
    r.untilConfirmable();
    r.run(r.clock.now + 200);
    tap(r, 'stage');
    r.run(r.clock.now + 50);
  }
  const rec = r.record(side);
  return { atTap, recordedAtFirstTap: first, refusal, eyeYmm: rec ? R(rec.filtered[1] * 1000) : null, residualMm: R(residualOf(r, side), 2), keptAgeMs: rec?.hold?.keptAgeMs ?? null, hold: rec?.hold ?? null };
}
const solveBrief = (r: Rig) => { const s = r.setup.vcal?.solve; return s ? { outcome: s.outcome, code: s.code, redo: s.redo ?? null, validation: s.validation, step: r.setup.step } : { step: r.setup.step, stage: r.stage() }; };

// ------------------------------------------------------------------------------------------------ R56
describe('R56 — looking down after a correct alignment (production controller + OneEuro3)', () => {
  it('reviewer timeline: right target, 25 mm drop, tap at 250 … 2000 ms after the look-down began', async () => {
    const rows: Record<string, unknown>[] = [];
    for (const T of [250, 450, 700, 900, 1200, 1500, 1600, 2000]) {
      vi.restoreAllMocks(); vi.resetModules();
      const r = await vcalRig();
      r.toStep4();
      target(r, 'centre');
      target(r, 'left');
      const right = target(r, 'right', { look: { T, dy: 25 } });
      r.run(r.clock.now + 300);
      rows.push({ T, ...right, result: solveBrief(r), note: r.setup.vcal?.note ?? '' });
    }
    evidence.R56_timeline = rows;
    for (const row of rows as { T: number; recordedAtFirstTap: boolean; eyeYmm: number; result: { outcome?: string; code?: string } ; atTap: { kind: string } }[]) {
      if (BEFORE) {
        if (row.T >= 700) { expect(row.eyeYmm, `T ${row.T}`).toBeLessThan(235); expect(row.result).toMatchObject({ outcome: 'rejected', code: 'centre' }); }
        else expect(row.eyeYmm, `T ${row.T}`).toBeGreaterThan(240);
      } else {
        // never the looked-down eye: either the aligned sample at once, or a refusal → re-aligned → recorded aligned
        expect(row.eyeYmm, `T ${row.T}`).toBeGreaterThan(246);
        expect(ACCEPTED, `T ${row.T}`).toContain(row.result.outcome);
        if (row.T >= 700) { expect(row.recordedAtFirstTap, `T ${row.T}`).toBe(false); expect(row.atTap.kind, `T ${row.T}`).toBe('realign'); }
        else expect(row.recordedAtFirstTap, `T ${row.T}`).toBe(true);
      }
    }
  });

  const matrix: Record<string, unknown>[] = [];
  for (const dy of [10, 20, 25, 30, 35]) {
    it(`drop ${dy} mm × left only / right only / both, tap at 450 and 900 ms`, async () => {
      const rows: Record<string, unknown>[] = [];
      for (const sides of [['left'], ['right'], ['left', 'right']] as Side[][]) for (const T of [450, 900]) {
        vi.restoreAllMocks(); vi.resetModules();
        const r = await vcalRig();
        r.toStep4();
        target(r, 'centre');
        const L = target(r, 'left', sides.includes('left') ? { look: { T, dy } } : {});
        const Rr = target(r, 'right', sides.includes('right') ? { look: { T, dy } } : {});
        r.run(r.clock.now + 300);
        rows.push({ dy, sides: sides.join('+'), T, left: { first: L.recordedAtFirstTap, residualMm: L.residualMm, eyeYmm: L.eyeYmm, hold: L.hold }, right: { first: Rr.recordedAtFirstTap, residualMm: Rr.residualMm, eyeYmm: Rr.eyeYmm, hold: Rr.hold }, result: solveBrief(r) });
      }
      matrix.push(...rows);
      evidence.R56_matrix = matrix;
      if (!BEFORE) {
        for (const row of rows as { dy: number; sides: string; T: number; left: { residualMm: number }; right: { residualMm: number }; result: { outcome: string } }[]) {
          const tag = `${row.dy} mm ${row.sides} ${row.T} ms`;
          expect(Math.abs(row.left.residualMm), tag).toBeLessThanOrEqual(4);
          expect(Math.abs(row.right.residualMm), tag).toBeLessThanOrEqual(4);
          expect(ACCEPTED, tag).toContain(row.result.outcome);
        }
      } else if (dy >= 20) {
        // the defect: the looked-down eye is recorded — more than 2σ (4 mm) off its straight line (rejected or not)
        const worst = Math.max(...(rows as { left: { residualMm: number }; right: { residualMm: number } }[]).map((x) => Math.max(Math.abs(x.left.residualMm), Math.abs(x.right.residualMm))));
        expect(worst, `${dy} mm`).toBeGreaterThan(4);
      }
    });
  }

  it('an intentional sideways re-adjustment is kept; a tap during a FAST sideways move records nothing; a slow drift stays within 2σ', async () => {
    // (a) aligned 4 mm off, then corrected sideways and held → the corrected position
    let r = await vcalRig();
    r.toStep4(); target(r, 'centre'); target(r, 'left');
    r.moveTo(r.straight('right') - 0.004); r.run(r.clock.now + 1200); r.untilConfirmable(); r.run(r.clock.now + 400);
    r.moveTo(r.straight('right'), 0.25, 0.42, 300); r.run(r.clock.now + 900);
    tap(r, 'button'); r.run(r.clock.now + 300);
    const corrected = { residualMm: R(residualOf(r, 'right'), 2), result: solveBrief(r) };
    // (b) aligned 8 mm off, corrects quickly (300 ms); the tap lands at 330 ms — the TRACKED (filtered) eye is then more
    // than 2σ sideways from the last still head and not still yet
    vi.restoreAllMocks(); vi.resetModules();
    r = await vcalRig();
    r.toStep4(); target(r, 'centre'); target(r, 'left');
    r.moveTo(r.straight('right') - 0.008); r.run(r.clock.now + 1200); r.untilConfirmable(); r.run(r.clock.now + 400);
    r.moveTo(r.straight('right'), 0.25, 0.42, 300); r.run(r.clock.now + 330);
    let st = r.status();
    let n0 = nRec(r);
    tap(r, 'button'); r.run(r.clock.now + 50);
    const fastMove = { status: st && { kind: st.kind, confirm: st.confirm }, recorded: nRec(r) > n0 || r.stage() !== 'sight-right', residualMm: R(residualOf(r, 'right'), 2) };
    // (c) the same correction as a slow drift (600 ms, 13 mm/s — "still" by the unchanged stability rule ≤ 4 mm / 300 ms)
    vi.restoreAllMocks(); vi.resetModules();
    r = await vcalRig();
    r.toStep4(); target(r, 'centre'); target(r, 'left');
    r.moveTo(r.straight('right') - 0.008); r.run(r.clock.now + 1200); r.untilConfirmable(); r.run(r.clock.now + 400);
    r.moveTo(r.straight('right'), 0.25, 0.42, 600); r.run(r.clock.now + 450);
    st = r.status();
    n0 = nRec(r);
    tap(r, 'button'); r.run(r.clock.now + 50);
    const slowDrift = { status: st && { kind: st.kind, confirm: st.confirm }, recorded: nRec(r) > n0 || r.stage() !== 'sight-right', residualMm: R(residualOf(r, 'right'), 2) };
    evidence.R56_readjust = { corrected, fastMove, slowDrift };
    expect(Math.abs(corrected.residualMm!)).toBeLessThan(1.5);
    if (BEFORE) expect(fastMove.recorded).toBe(true);
    else {
      expect(fastMove).toMatchObject({ recorded: false, status: { confirm: false } });
      // the slow drift: what is recorded stays within 2σ (4 mm) of the last still head (−8 mm)
      if (slowDrift.recorded) expect(Math.abs(slowDrift.residualMm! - -8)).toBeLessThanOrEqual(4);
    }
  });

  it.skipIf(BEFORE)('the stage tap decides at pointerdown: a look-down between down and up does not change the sample; drag / long press / no-gesture record nothing', async () => {
    const r = await vcalRig();
    r.toStep4(); target(r, 'centre'); target(r, 'left');
    r.moveTo(r.straight('right')); r.run(r.clock.now + 1200); r.untilConfirmable(); r.run(r.clock.now + 300);
    const n0 = nRec(r);
    r.setup.vcalPointerDown('stage');
    r.lookDown(25, 15); r.run(r.clock.now + 600); // the head moves before the finger lifts
    r.setup.vcalPointerUp(false); // a drag: nothing
    r.run(r.clock.now + 50);
    const drag = nRec(r) - n0;
    r.moveTo(r.straight('right')); r.run(r.clock.now + 1500); r.untilConfirmable(); r.run(r.clock.now + 200);
    r.setup.vcalPointerDown('stage'); r.run(r.clock.now + 800); r.setup.vcalPointerUp(true); r.run(r.clock.now + 50); // > 700 ms
    const longPress = nRec(r) - n0;
    r.run(r.clock.now + 300);
    r.setup.vcalPointerDown('stage');
    r.lookDown(25, 15); r.run(r.clock.now + 400);
    r.setup.vcalPointerUp(true); r.run(r.clock.now + 300);
    const rec = r.record('right');
    evidence.R56_stageTap = { drag, longPress, lockedEyeYmm: rec ? R(rec.filtered[1] * 1000) : null, residualMm: R(residualOf(r, 'right'), 2), result: solveBrief(r) };
    expect(drag).toBe(0);
    expect(longPress).toBe(0);
    expect(rec?.filtered[1] * 1000).toBeGreaterThan(246);
    expect(ACCEPTED).toContain(r.setup.vcal.solve?.outcome);
  });
});

// ------------------------------------------------------------------------------------------------ R57
/** the reviewer geometry, tracked eyes injected (mm) — the production solve with the camera basis */
function solveInjected(xs: (number | [number, number, number])[]): VisualSolve {
  const { app: L } = layouts({ side: 'left', hingeDeg: 120 });
  const sides = ['centre', 'left', 'right'] as const;
  const o = (i: number): SightObs => ({ tracked: Array.isArray(xs[i]) ? (xs[i] as number[]).map((v) => v / 1000) : [(xs[i] as number) / 1000, 0.25, 0.42], plane: sightPlane(sightTargetFor(L, sides[i]), L.planes)! });
  return (solveVisual as (...a: unknown[]) => VisualSolve)([o(1), o(2)], o(0), [...L.camera.position], { ipdMm: 63, xCorrectionMm: 0 }, { out: L.camera.out, hfovDeg: 62 });
}
describe('R57 — the centre check: the real reason, the culprit, a working path', () => {
  it('deterministic cases (centre / left / right / same direction / opposite / look-down bias)', () => {
    const cases: Record<string, (number | [number, number, number])[]> = {
      centreWrong7: [7, -80, 80], leftWrong8: [0, -72, 80], rightWrong8: [0, -80, 72], sameDirection5: [0, -75, 85],
      opposite3: [0, -77, 77], opposite6: [0, -74, 74], lookDownRight25: [0, -80, [80, 225, 405]], lookDownLeft25: [0, [-80, 225, 405], 80],
    };
    const rows: Record<string, unknown> = {};
    for (const [k, xs] of Object.entries(cases)) {
      const r = solveInjected(xs);
      const plan = typeof VC.reviewPlan === 'function' ? VC.reviewPlan(r, { hadValid: false, repeat: false, canEstimate: true, appHfovDeg: 62 }) : null;
      rows[k] = { outcome: r.outcome, code: r.code, redo: r.redo ?? null, validation: r.validation, culprit: (r as { culprit?: unknown }).culprit ?? null, plan: plan && { primary: plan.primary, actions: plan.actions, text: plan.text } };
    }
    evidence.R57_cases = rows;
    const g = (k: string) => rows[k] as { outcome: string; code: string; redo: string[]; validation: Record<string, unknown> | null; plan: { primary: string; actions: string[]; text: string } | null };
    if (BEFORE) {
      // the reviewer's look-down case: the regression guard fails, but the centre is named
      expect(g('lookDownRight25')).toMatchObject({ outcome: 'rejected', code: 'centre', redo: ['centre'] });
      return;
    }
    expect(g('centreWrong7')).toMatchObject({ outcome: 'rejected', code: 'centre', redo: ['centre'] });
    expect(g('leftWrong8').redo).toEqual(['left']);
    expect(g('rightWrong8').redo).toEqual(['right']);
    expect(g('lookDownRight25').redo).toEqual(['right']);
    expect(g('lookDownLeft25').redo).toEqual(['left']);
    expect(g('sameDirection5')).toMatchObject({ outcome: 'rejected', redo: ['left', 'right'] });
    expect(g('sameDirection5').plan!.actions).toEqual(expect.arrayContaining(['vc-redo', 'vc-pick-target']));
    expect(ACCEPTED).toContain(g('opposite3').outcome);
    expect(g('opposite6').outcome).toBe('basic');
    // the absolute limit and the regression guard are recorded apart
    const v = g('lookDownRight25').validation!;
    expect(v).toMatchObject({ absPass: true, regressionPass: false, absLimitMm: 5, regressionLimitMm: 2 });
    // an accurate centre is never called wrong
    expect(g('lookDownRight25').plan!.text).not.toMatch(/中間位置未通過|中間位置唔準/);
    expect(g('lookDownRight25').plan!.text).toMatch(/最多只可以差多 2 毫米/);
  });

  it('through the controller: the right stops 7 mm short → the named retry recovers (Before: the centre is named and the retry cannot recover)', async () => {
    const r = await vcalRig();
    r.toStep4(); target(r, 'centre'); target(r, 'left'); target(r, 'right', { aimMm: -7 });
    r.run(r.clock.now + 300);
    const first = { ...solveBrief(r), note: r.setup.vcal.note, plan: r.setup.vcal.plan ?? null, redoSides: r.setup.vcalRedoSides };
    r.setup.vcalRedo();
    r.run(r.clock.now + 200);
    const redoStage = r.stage();
    const side = (redoStage?.slice(6) ?? 'centre') as Side;
    target(r, side); // the person now aligns that target accurately
    r.run(r.clock.now + 300);
    const second = { ...solveBrief(r), note: r.setup.vcal?.note ?? '', redoSides: r.setup.vcalRedoSides ?? null, plan: r.setup.vcal?.plan ?? null };
    evidence.R57_controller = { first, redoStage, second };
    if (BEFORE) {
      expect(redoStage).toBe('sight-centre');
      expect(second).toMatchObject({ outcome: 'rejected', code: 'centre' });
    } else {
      expect(redoStage).toBe('sight-right');
      expect(second.step).toBe('done');
    }
  });
});

// ------------------------------------------------------------------------------------------------ R58
describe('R58 — 使用基本校準 only while the whole binding holds', () => {
  it('basic offer (true HFOV 68°) + stream / epoch / camera / geometry / stopped camera → nothing written (memory, localStorage, reload)', async () => {
    const rows: Record<string, unknown> = {};
    for (const change of ['none', 'stream', 'epoch', 'camera', 'geometry', 'stopped']) {
      vi.restoreAllMocks(); vi.resetModules();
      const r = await vcalRig({ trueHfovDeg: 68 });
      r.toStep4(); target(r, 'centre'); target(r, 'left'); target(r, 'right');
      r.run(r.clock.now + 300);
      const offered = r.setup.vcal?.solve?.outcome;
      const storedBefore = r.mem.get(CAL_KEY);
      if (change === 'stream') r.tracking.streamGeneration++;
      if (change === 'epoch') r.tracking.epoch++;
      if (change === 'camera') r.tracking.identity = { role: 'inner', deviceId: 'dev-2' };
      if (change === 'geometry') r.app.layout = r.layoutOf(128);
      if (change === 'stopped') { r.tracking.camera.state = 'idle'; r.tracking.mode = 'MANUAL SIMULATION'; }
      r.setup.vcalUseBasic();
      const { CalibrationStore } = await import('../../src/calibration/calibration');
      const reload = new CalibrationStore('iphone-duo-inner').value;
      rows[change] = {
        offered, step: r.setup.step, stage: r.stage() ?? null, resets: r.setup.vcal?.resets ?? null,
        memory: { setupComplete: r.store.value.setupComplete, level: r.store.value.cameraProfiles.inner.calibrationLevel ?? null },
        localStorageUnchanged: r.mem.get(CAL_KEY) === storedBefore,
        reload: { setupComplete: reload.setupComplete, level: reload.cameraProfiles.inner.calibrationLevel ?? null },
      };
    }
    evidence.R58 = rows;
    const g = (k: string) => rows[k] as { offered: string; step: string; memory: { setupComplete: boolean }; reload: { setupComplete: boolean }; localStorageUnchanged: boolean };
    expect(g('none').offered).toBe('basic');
    expect(g('none')).toMatchObject({ step: 'done', memory: { setupComplete: true }, reload: { setupComplete: true } });
    if (BEFORE) {
      expect(g('stream').memory.setupComplete).toBe(true); // the defect: written after the stream changed
      expect(g('epoch').memory.setupComplete).toBe(true);
    } else {
      for (const k of ['stream', 'epoch', 'camera', 'geometry', 'stopped']) {
        expect(g(k), k).toMatchObject({ memory: { setupComplete: false }, reload: { setupComplete: false }, localStorageUnchanged: true });
        expect(g(k).step, k).toBe('vcal');
      }
    }
  });
});

// ------------------------------------------------------------------------------------------------ R59
describe('R59 — the kept age counts from the last NEW frame (frozen camera, renders every 50 ms)', () => {
  it('confirmable at 1499 / 1500 ms after the last new frame, not at 1501 / 1750 / 1800; the recorded age is real', async () => {
    const rows: Record<string, unknown> = {};
    for (const d of [1499, 1500, 1501, 1750, 1800]) {
      vi.restoreAllMocks(); vi.resetModules();
      const r = await vcalRig({ renderHz: 20 });
      r.toStep4();
      r.moveTo(r.straight('centre')); r.run(r.clock.now + 1200); r.untilConfirmable(); r.run(r.clock.now + 500);
      r.freeze(true);
      r.run(r.clock.now + 60); // the last frame in flight lands
      const last = r.st.lastArrival;
      r.run(last + d);
      const s = r.status();
      const n0 = nRec(r);
      r.setup.vcalAligned();
      const rec = r.record('centre');
      rows[d] = { confirm: s?.confirm ?? null, kind: s?.kind ?? null, recorded: nRec(r) > n0 || r.stage() !== 'sight-centre', keptAgeMs: rec?.hold?.keptAgeMs ?? null, captureToArrivalMs: rec?.hold?.captureToArrivalMs ?? null };
    }
    evidence.R59 = rows;
    const g = (d: number) => rows[d] as { confirm: boolean; recorded: boolean; keptAgeMs: number | null };
    if (BEFORE) {
      // the defect: re-taking the same still-fresh frame renewed the kept time — confirmable 250 ms past KEEP_MS and the
      // reported age is not the real one (where the cut-off lands depends on the render phase: the reviewer saw 1800)
      expect(g(1750).confirm).toBe(true);
      expect(g(1750).keptAgeMs).toBeLessThan(1750);
    } else {
      expect([g(1499).confirm, g(1500).confirm, g(1501).confirm, g(1750).confirm, g(1800).confirm]).toEqual([true, true, false, false, false]);
      expect(g(1500).keptAgeMs).toBe(1500);
      expect(g(1501).recorded).toBe(false);
    }
  });
});

// ------------------------------------------------------------------------------------------------ R60 + A
const ACTION_WORDS: [RegExp, string][] = [[/重新確認中間/, 'vc-redo'], [/重新確認左邊/, 'vc-redo'], [/重新確認右邊/, 'vc-redo'], [/重新確認左右/, 'vc-redo'], [/揀位置重做|揀一個位置/, 'vc-pick-target'], [/由頭再做/, 'vc-retry-main'], [/進階校準/, 'vc-advanced'], [/用估算值繼續/, 'vc-estimate'], [/保留原有設定/, 'vc-keep'], [/使用基本校準|改用基本校準/, 'vc-use-basic']];
describe('R60 — one decision for the text, the main action and the buttons; A — colours', () => {
  it.skipIf(BEFORE)('every review plan names only actions it shows, and shows the actions it names', () => {
    const variants: Record<string, VisualSolve> = { centre: solveInjected([7, -80, 80]), right: solveInjected([0, -80, 72]), same: solveInjected([0, -75, 85]), basic: solveInjected([0, -74, 74]), offset: solveInjected([40, -40, 120]), control: solveInjected([0, 0, 0]) };
    const rows: Record<string, unknown> = {};
    for (const [k, r] of Object.entries(variants)) for (const ctx of [{ hadValid: false, repeat: false }, { hadValid: true, repeat: false }, { hadValid: false, repeat: true }]) {
      const plan = VC.reviewPlan(r, { ...ctx, canEstimate: !ctx.hadValid, appHfovDeg: 62 });
      const named = ACTION_WORDS.filter(([re]) => re.test(plan.text)).map(([, id]) => id);
      rows[`${k}/${ctx.hadValid ? 'valid' : 'first'}/${ctx.repeat ? 'repeat' : 'first'}`] = { primary: plan.primary, actions: plan.actions, named, text: plan.text };
      for (const id of named) expect(plan.actions, `${k} ${JSON.stringify(ctx)}: text names ${id}`).toContain(id);
      expect(plan.actions).toContain(plan.primary);
      // a repeated failure makes 由頭再做 the main action — except an offset (the camera position), which stays 進階校準
      if (ctx.repeat && r.outcome === 'rejected') expect(plan.primary, `${k} repeat`).toBe(r.code === 'offset' ? 'vc-advanced' : 'vc-retry-main');
      if (ctx.hadValid) expect(plan.actions).toContain('vc-keep');
      else if (r.outcome !== 'basic') expect(plan.actions).toContain('vc-estimate');
    }
    evidence.R60_plans = rows;
  });

  it('through the controller: first failure → the named retry repeats the same error → 由頭再做, never a missing action', async () => {
    const r = await vcalRig();
    r.toStep4(); target(r, 'centre'); target(r, 'left'); target(r, 'right', { aimMm: -7 });
    r.run(r.clock.now + 300);
    const first = { note: r.setup.vcal.note, redoSides: r.setup.vcalRedoSides, plan: r.setup.vcal.plan ?? null };
    r.setup.vcalRedo(); r.run(r.clock.now + 200);
    const side = (r.stage()?.slice(6) ?? 'centre') as Side;
    target(r, side, { aimMm: side === 'right' ? -7 : 0 }); // the same mistake again (After) / the centre again (Before)
    r.run(r.clock.now + 300);
    const second = { note: r.setup.vcal?.note ?? '', redoSides: r.setup.vcalRedoSides ?? null, plan: r.setup.vcal?.plan ?? null, solve: solveBrief(r) };
    evidence.R60_controller = { first, second };
    if (BEFORE) {
      // the defect: the repeated failure still says 只需要重新確認中間 while no partial retry is offered
      expect(second.note).toMatch(/同一個問題再出現咗/);
      expect(second.note).toMatch(/只需要重新確認中間/);
      expect(second.redoSides).toEqual([]);
    } else {
      expect(second.plan.primary).toBe('vc-retry-main');
      const named = ACTION_WORDS.filter(([re]) => re.test(second.note)).map(([, id]) => id);
      for (const id of named) expect(second.plan.actions).toContain(id);
    }
  });

  it('A: stable / held are neutral (no ✓); only a recorded target is ✓; the next target is not confirmable during the recorded message', async () => {
    const r = await vcalRig();
    r.toStep4();
    r.moveTo(r.straight('centre')); r.run(r.clock.now + 1200); r.untilConfirmable();
    const stable = r.status();
    r.setup.vcalAligned();
    const flash: { t: number; kind: string; confirm: boolean; text: string }[] = [];
    r.moveTo(r.straight('left') + 0.06); // a person who is already near the left target (eligible quickly)
    for (let i = 0; i < 30; i++) { r.run(r.clock.now + 50); const s = r.status(); if (s) flash.push({ t: i * 50, kind: s.kind, confirm: s.confirm, text: s.text.slice(0, 24) }); }
    evidence.A = { stableText: stable?.text, flash: flash.filter((f, i) => i === 0 || f.kind !== flash[i - 1].kind || f.confirm !== flash[i - 1].confirm) };
    if (BEFORE) { expect(stable?.text).toMatch(/^✓ 追蹤穩定/); return; }
    expect(stable?.text).not.toMatch(/✓/);
    const during = flash.filter((f) => f.kind === 'recorded');
    expect(during.length).toBeGreaterThan(0);
    expect(during.every((f) => !f.confirm)).toBe(true);
    expect(during[0].text).toMatch(/^✓/);
  });
});

// ------------------------------------------------------------------------------------------------ B
describe('B — the calibration summary in every STEP 4 state, after a reset, after 取消 (設定), R36', () => {
  it('stored at every end of a run; 設定 returns the last one; no deviceId / landmarks / eye positions', async () => {
    const r = await vcalRig();
    r.toStep4();
    r.moveTo(r.straight('centre')); r.run(r.clock.now + 1200); r.untilConfirmable(); r.setup.vcalAligned();
    r.face(false); r.run(r.clock.now + 2000); // lost at the left target
    const lostSummary = typeof r.setup.vcalSummary === 'function' ? r.setup.vcalSummary() : null;
    r.face(true); r.tracking.streamGeneration++; r.run(r.clock.now + 500); // a reset
    const afterReset = r.setup.vcal?.resets ?? null;
    r.setup.vcalCancel();
    const stored = r.mem.get(SUMMARY_KEY) ?? null;
    const fromSettings = typeof r.setup.vcalLastSummary === 'function' ? r.setup.vcalLastSummary() : null;
    evidence.B = { lostSummaryKeys: lostSummary && Object.keys(lostSummary), afterReset, storedAfterCancel: stored ? JSON.parse(stored) : null, fromSettings: !!fromSettings };
    if (BEFORE) { expect(stored).toBeNull(); return; }
    expect(lostSummary).toMatchObject({ kind: 'spatial-calibration-summary' });
    expect(stored).not.toBeNull();
    const text = stored!;
    expect(text).not.toMatch(/dev-1|deviceId|landmark|data:image|"eye"|"filtered"|"tracked"/);
    expect(JSON.parse(text).resets).toContain('stream');
    expect(fromSettings).toMatchObject({ kind: 'spatial-calibration-summary' });
    // after a reload the stored one is still returned
    vi.restoreAllMocks(); vi.resetModules();
    const r2 = await vcalRig({ mem: r.mem });
    expect(r2.setup.vcalLastSummary()).toMatchObject({ kind: 'spatial-calibration-summary', resets: expect.arrayContaining(['stream']) });
  });
});

// ------------------------------------------------------------------------------------------------ R53 supplement
describe('R53 supplement — the basic range over the hinge angle (data, no threshold change)', () => {
  it('symmetric short / over moves in 1 mm steps at hinge 90 – 140°; the geometry a basic result leaves', () => {
    const rows: Record<string, unknown>[] = [];
    for (let hinge = 90; hinge <= 140; hinge += 5) {
      const truth: Truth = { side: 'left', hingeDeg: hinge };
      const { app: L } = layouts(truth);
      const sides = ['centre', 'left', 'right'] as const;
      const planes = sides.map((sd) => sightPlane(sightTargetFor(L, sd), L.planes)!);
      const ex = sides.map((sd) => straightX(sightTargetFor(L, sd), 0.25, 0.42, L.planes)!);
      const run = (s: number) => {
        const obs = sides.map((_sd, i) => ({ tracked: estimate(L, [ex[i] + (i === 1 ? s : i === 2 ? -s : 0) / 1000, 0.25, 0.42] as V, truth, {}, { useYaw: false }), plane: planes[i] }));
        return (solveVisual as (...a: unknown[]) => VisualSolve)([obs[1], obs[2]], obs[0], [...L.camera.position], { ipdMm: 63, xCorrectionMm: 0 }, { out: L.camera.out, hfovDeg: 62 });
      };
      let maxFineShort = 0, maxBasicShort = -1, maxFineOver = 0, maxBasicOver = -1;
      for (let s = 1; s <= 45; s++) { const o = run(s).outcome; if (ACCEPTED.includes(o) && maxFineShort === s - 1) maxFineShort = s; if (o === 'basic') maxBasicShort = s; }
      for (let s = 1; s <= 45; s++) { const o = run(-s).outcome; if (ACCEPTED.includes(o) && maxFineOver === s - 1) maxFineOver = s; if (o === 'basic') maxBasicOver = s; }
      rows.push({ hinge, outY: R(L.camera.out[1], 3), maxFineShortMm: maxFineShort, maxBasicShortMm: maxBasicShort < 0 ? null : maxBasicShort, maxFineOverMm: maxFineOver, maxBasicOverMm: maxBasicOver < 0 ? null : maxBasicOver });
    }
    // what a basic result leaves in the show: the eye error after the calibration (x −80 / 0 / +80), true HFOV 68° vs a
    // symmetric 12 mm short move with a correct camera model (nothing but the lateral offset is ever written)
    const truth: Truth = { side: 'left', hingeDeg: 120 };
    const { app: L } = layouts(truth);
    const A = L.stageAnchor;
    const impact = (trueHfovDeg: number) => [-0.08, 0, 0.08].map((x) => {
      const e: V = [x, 0.25, 0.42];
      const t = estimate(L, e, truth, {}, { trueHfovDeg, useYaw: false });
      const d1 = [e[0] - A[0], e[1] - A[1], e[2] - A[2]], d2 = [t[0] - A[0], t[1] - A[1], t[2] - A[2]];
      const cos = (d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2]) / (Math.hypot(...d1) * Math.hypot(...d2));
      return { xMm: x * 1000, errMm: R(Math.hypot(t[0] - e[0], t[1] - e[1], t[2] - e[2]) * 1000), dyMm: R((t[1] - e[1]) * 1000), dzMm: R((t[2] - e[2]) * 1000), directionErrDeg: R((Math.acos(Math.min(1, cos)) * 180) / Math.PI, 2), distanceErrPct: R(((Math.hypot(...d2) - Math.hypot(...d1)) / Math.hypot(...d1)) * 100) };
    });
    evidence.R53_supplement = { basicRange: rows, impact: { trueHfov68: impact(68), symmetricShort12_correctCamera: impact(62) }, note: 'implied HFOV = a CONDITIONAL equivalent field of view (only if the camera model is the cause), never a measured HFOV' };
    const at = (h: number) => rows.find((x) => x.hinge === h) as { maxBasicShortMm: number | null };
    expect(at(120).maxBasicShortMm).toBeGreaterThanOrEqual(15);
  });
});
