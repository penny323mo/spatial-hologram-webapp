/**
 * Directive 08 (docs/DIRECTIVE_08_SPEC.md) — the STEP 4 decision and status rules, deterministic.
 *
 * R53: INDEPENDENT true and app camera parameters. The true eye (where the line looks straight on the display
 * geometry, plus the person's aim error — never from tracking) → the viewer-sim physical camera with the TRUE HFOV /
 * IPD / lens position → raw iris landmarks → the PRODUCTION estimator with the APP's parameters (HFOV 62°, IPD 63 mm,
 * its own camera model) → cameraToWorld on the app layout → the PRODUCTION solveVisual. Without a camera basis the
 * solve is the 42a7cd2 decision (fine tier); with the basis (what vcalFinish passes since D08) the bounded depth-model
 * tier may answer `basic`.
 * The same file runs on the Before source (42a7cd2, D08_PHASE=before): the matrix records the Before outcomes; rules
 * that do not exist there are skipped (feature check), nothing else differs.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import * as VC from '../../src/setup/visual-calibration';
import { sightPlane, sightTargetFor, solveVisual, straightX, type SightObs, type VisualSolve } from '../../src/setup/visual-calibration';
import { estimate, layouts, type CalErr, type Truth, type V } from './helpers/viewer-sim';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D08_PHASE');

const PHASE = process.env.D08_PHASE ?? 'after';
const D08 = 'DEPTH_MODEL_RANGE' in VC; // the After source
const X = VC as unknown as Record<string, any>;
const evidence: Record<string, unknown> = { phase: PHASE, d08Source: D08 };
afterAll(() => { mkdirSync(`${EV_ROOT}/d08`, { recursive: true }); writeFileSync(`${EV_ROOT}/d08/unit-${PHASE}.json`, JSON.stringify(evidence, null, 1)); });
const R = (x: number | null | undefined, d = 2) => (x === null || x === undefined || !Number.isFinite(x) ? null : +x.toFixed(d));
const SIDES = ['centre', 'left', 'right'] as const;
/** the reviewer's set-up: 669 × 951, left camera, hinge 120°, eye height 250 mm, distance 420 mm, IPD 63, app HFOV 62° */
const REVIEWER: Truth = { side: 'left', hingeDeg: 120 };

interface Case { aimMm?: [number, number, number]; trueXMm?: [number, number, number]; trueHfovDeg?: number; trueIpdMm?: number; y?: number; z?: number; err?: CalErr; truth?: Truth }
/** one STEP 4 run through the production chain; returns the solve without and with the camera basis */
function run(c: Case) {
  const truth = c.truth ?? REVIEWER;
  const { app: L } = layouts(truth, c.err ?? {});
  const y = c.y ?? 0.25, z = c.z ?? 0.42;
  const tg = SIDES.map((sd) => sightTargetFor(L, sd));
  const planes = tg.map((t) => sightPlane(t, L.planes)!);
  // where the line looks straight for the TRUE eye: the display geometry only (camera parameters never enter it)
  const straight = tg.map((t) => straightX(t, y, z, L.planes)!);
  const xs = c.trueXMm ? c.trueXMm.map((x) => x / 1000) : straight.map((x, i) => x + (c.aimMm?.[i] ?? 0) / 1000);
  const tracked = xs.map((x) => estimate(L, [x, y, z] as V, truth, c.err ?? {}, { trueHfovDeg: c.trueHfovDeg, trueIpdM: c.trueIpdMm === undefined ? undefined : c.trueIpdMm / 1000, useYaw: false }));
  const obs: SightObs[] = tracked.map((t, i) => ({ tracked: t, plane: planes[i] }));
  const cur = { ipdMm: 63, xCorrectionMm: 0 };
  const cam = [...L.camera.position];
  const fine = solveVisual([obs[1], obs[2]], obs[0], cam, cur);
  const withBasis = (solveVisual as (...a: unknown[]) => VisualSolve)([obs[1], obs[2]], obs[0], cam, cur, { out: L.camera.out, hfovDeg: 62 });
  return { L, obs, tracked, straight, fine, withBasis };
}
const brief = (r: VisualSolve) => {
  const c = r.consistency;
  const d = (r as { depth?: { dHat: number | null; impliedHfovDeg: number | null; inRange: boolean; bStarMm: number | null } | null }).depth ?? null;
  return {
    outcome: r.outcome, code: r.code, offsetMm: R(r.b * 1000),
    lrDiffMm: c ? R(c.bLeftMm - c.bRightMm) : null, tolLRMm: c ? R(c.tolLRMm) : null,
    spanTrackedMm: c ? R(c.spanTrackedMm) : null, spanExpectedMm: c ? R(c.spanExpectedMm) : null,
    centreMm: r.validation ? R(r.validation.residChosenMm) : null,
    dHat: d ? R(d.dHat, 4) : null, impliedHfovDeg: d ? R(d.impliedHfovDeg, 1) : null, depthInRange: d ? d.inRange : null,
    redo: (r as { redo?: string[] }).redo ?? null,
  };
};
const ACCEPTED = ['applied', 'unchanged'];

describe('R53 — the reviewer matrix through the production estimator (true camera ≠ app assumptions)', () => {
  const A = run({});
  const B = run({ aimMm: [0, 6, -6] }); // ±74 mm: 6 mm short on both sides
  const C = run({ aimMm: [7, 0, 0] }); // the centre 7 mm off
  const D = run({ trueHfovDeg: 68 }); // exact positions, true HFOV 68° vs the app's 62°
  const N = run({ trueXMm: [0, 0, 0] }); // control: never moved from the centre
  const rows = { A: brief(A.withBasis), B: brief(B.withBasis), C: brief(C.withBasis), D: brief(D.withBasis), control: brief(N.withBasis) };
  const fineRows = { A: brief(A.fine), B: brief(B.fine), C: brief(C.fine), D: brief(D.fine), control: brief(N.fine) };
  it('the geometry: straight positions 0 / −80 / +80 mm at y 250 z 420 (the targets are drawn for them)', () => {
    evidence.straightMm = A.straight.map((x) => R(x * 1000, 3));
    evidence.trackedD = D.tracked.map((t) => t.map((v) => R(v * 1000, 1)));
    expect(A.straight.map((x) => R(x * 1000, 1))).toEqual([0, -80, 80]);
  });
  it('the reviewer numbers are reproduced (B 12.1 / 10.54, C 6.9, D 159.99 vs 176.34, control 160.1)', () => {
    evidence.R53_fine = fineRows;
    expect(fineRows.B.lrDiffMm!).toBeCloseTo(12.0, 0);
    expect(fineRows.B.tolLRMm!).toBeCloseTo(10.53, 1);
    expect(Math.abs(C.fine.consistency!.bCentreMm ?? C.fine.validation!.residChosenMm)).toBeCloseTo(7.0, 0);
    expect(fineRows.D.spanTrackedMm!).toBeCloseTo(160, 0);
    expect(fineRows.D.spanExpectedMm!).toBeCloseTo(176.3, 0);
    expect(fineRows.control.lrDiffMm!).toBeCloseTo(160, -1);
    // D: x exact, y / z inflated by tan 34° / tan 31° (the HFOV scales the depth only)
    expect(R(D.tracked[0][0] * 1000, 1)).toBe(0);
    expect(D.tracked[0][1] * 1000).toBeGreaterThan(275);
  });
  it('the FINE tier (no camera basis = the 42a7cd2 decision) is unchanged: A completes, B / C / D / control rejected', () => {
    expect(ACCEPTED).toContain(A.fine.outcome);
    expect(fineRows.B).toMatchObject({ outcome: 'rejected', code: 'span' });
    expect(fineRows.C).toMatchObject({ outcome: 'rejected', code: 'centre' });
    expect(fineRows.D).toMatchObject({ outcome: 'rejected', code: 'span' });
    expect(fineRows.control).toMatchObject({ outcome: 'rejected', code: 'span' });
  });
  it.skipIf(!D08)('AFTER (camera basis): A fine; B basic; C centre → redo centre; D basic at d̂ 1.12 / HFOV ≈ 68°; control rejected', () => {
    evidence.R53_after = rows;
    expect(ACCEPTED).toContain(A.withBasis.outcome);
    expect(rows.B).toMatchObject({ outcome: 'basic', code: 'model' });
    expect(rows.C).toMatchObject({ outcome: 'rejected', code: 'centre', redo: ['centre'] });
    expect(rows.D).toMatchObject({ outcome: 'basic', code: 'model', depthInRange: true });
    expect(rows.D.dHat!).toBeCloseTo(Math.tan((34 * Math.PI) / 180) / Math.tan((31 * Math.PI) / 180), 2);
    expect(rows.D.impliedHfovDeg!).toBeCloseTo(68, 0);
    expect(rows.control).toMatchObject({ outcome: 'rejected', code: 'span', redo: ['left', 'right'] });
    // nothing but the lateral offset can ever be written: s = 1 (no IPD), no HFOV / depth field in the update
    for (const r of [A, B, C, D].map((x) => x.withBasis)) if (r.update) expect(Object.keys(r.update).sort()).toEqual(['ipdMm', 'xCorrectionMm']);
    for (const r of [A, B, C, D].map((x) => x.withBasis)) if (r.update) expect(r.update.ipdMm).toBe(63);
  });
  it.skipIf(!D08)('AFTER: the partial retries recover — B re-confirms left / right exactly → fine; C re-confirms the centre exactly → fine', () => {
    const basis = { out: A.L.camera.out, hfovDeg: 62 };
    const cam = [...A.L.camera.position], cur = { ipdMm: 63, xCorrectionMm: 0 };
    const solve = (...a: unknown[]) => (solveVisual as (...x: unknown[]) => VisualSolve)(...a);
    const bRedo = solve([A.obs[1], A.obs[2]], B.obs[0], cam, cur, basis); // B's centre kept, left / right measured again
    const cRedo = solve([C.obs[1], C.obs[2]], A.obs[0], cam, cur, basis); // C's left / right kept, the centre measured again
    evidence.R55_partial = { B_sidesAgain: brief(bRedo), C_centreAgain: brief(cRedo) };
    expect(ACCEPTED).toContain(bRedo.outcome);
    expect(ACCEPTED).toContain(cRedo.outcome);
  });
  it.skipIf(!D08)('AFTER: a single wrong side is named (left 30 mm off → redo left; right 30 mm off → redo right)', () => {
    const l = run({ aimMm: [0, 30, 0] }).withBasis, r = run({ aimMm: [0, 0, -30] }).withBasis;
    evidence.R55_singleSide = { left30: brief(l), right30: brief(r) };
    expect(l).toMatchObject({ outcome: 'rejected', redo: ['left'] });
    expect(r).toMatchObject({ outcome: 'rejected', redo: ['right'] });
  });
});

describe('R53 — sensitivity (one parameter at a time, exact aim unless stated; data, recorded)', () => {
  it('HFOV, IPD, lens inset / crease distance (app belief wrong), eye height, aim errors', () => {
    const out: { group: string; value: string; lrDiffMm: number | null; tolLRMm: number | null; centreMm: number | null; fine: string; withBasis: string; dHat: number | null; impliedHfovDeg: number | null }[] = [];
    const add = (group: string, value: string, c: Case) => {
      const r = run(c);
      const f = brief(r.fine), w = brief(r.withBasis);
      out.push({ group, value, lrDiffMm: f.lrDiffMm, tolLRMm: f.tolLRMm, centreMm: f.centreMm, fine: `${f.outcome}:${f.code}`, withBasis: `${w.outcome}:${w.code}`, dHat: w.dHat, impliedHfovDeg: w.impliedHfovDeg });
    };
    for (const h of [52, 56, 59, 62, 65, 68, 71, 74, 78, 82]) add('true HFOV (app 62°)', `${h}°`, { trueHfovDeg: h });
    for (const ipd of [55, 59, 63, 67, 71]) add('true IPD (app 63 mm)', `${ipd} mm`, { trueIpdMm: ipd });
    for (const e of [-4, -2, 2, 4]) add('app lens inset error', `${e} mm`, { err: { insetErrMm: e } });
    for (const e of [-6, -3, 3, 6]) add('app lens-to-crease error', `${e} mm`, { err: { fromFoldErrMm: e } });
    for (const y of [0.2, 0.3]) add('eye height', `${y * 1000} mm`, { y });
    for (const z of [0.35, 0.55]) add('eye distance', `${z * 1000} mm`, { z });
    for (const a of [2, 4, 6, 8, 12]) add('aim: short on both sides', `${a} mm`, { aimMm: [0, a, -a] });
    for (const a of [2, 4, 6, 8, 12]) add('aim: overshoot on both sides', `${a} mm`, { aimMm: [0, -a, a] });
    for (const a of [3, 5, 8]) add('aim: same direction (all three)', `+${a} mm`, { aimMm: [a, a, a] });
    for (const a of [4, 6, 8]) add('aim: centre only', `+${a} mm`, { aimMm: [a, 0, 0] });
    add('combined: HFOV 68° + 4 mm short', '68° / 4', { trueHfovDeg: 68, aimMm: [0, 4, -4] });
    add('combined: HFOV 68° + IPD 59', '68° / 59', { trueHfovDeg: 68, trueIpdMm: 59 });
    evidence.sensitivity = out;
    console.log('[R53 sensitivity]\n' + out.map((o) => `${o.group} ${o.value}: LR ${o.lrDiffMm} / ${o.tolLRMm} centre ${o.centreMm} → fine ${o.fine} | basis ${o.withBasis} d̂ ${o.dHat} HFOV ${o.impliedHfovDeg}`).join('\n'));
    // the fine tier needs a true HFOV within about ±4° of 62° for a perfect person — the mechanism behind R53
    const hf = (h: number) => out.find((o) => o.group.startsWith('true HFOV') && o.value === `${h}°`)!;
    expect(hf(62).fine).toMatch(/^(applied|unchanged)/);
    expect(hf(68).fine).toBe('rejected:span');
  });
});

describe('R19 / R25 protections WITH the camera basis (the basic tier never accepts the wrong patterns)', () => {
  it.skipIf(!D08)('AC-R25a / b patterns at the reviewer geometry → rejected (no write path), [0,−80,80] completes', () => {
    const { app: L } = layouts(REVIEWER);
    const planes = SIDES.map((sd) => sightPlane(sightTargetFor(L, sd), L.planes)!);
    const solve = (xs: number[], cur = { ipdMm: 63, xCorrectionMm: 0 }) => {
      const o = (i: number): SightObs => ({ tracked: [xs[i] / 1000, 0.25, 0.42], plane: planes[i] });
      return (solveVisual as (...a: unknown[]) => VisualSolve)([o(1), o(2)], o(0), [...L.camera.position], cur, { out: L.camera.out, hfovDeg: 62 });
    };
    const res: Record<string, unknown> = {};
    for (const xs of [[0, -1, 1], [0, -5, 5], [0, -40, 40], [0, -150, 150], [0, -5, 7], [2, -10, 20]]) {
      const r = solve(xs, { ipdMm: 63, xCorrectionMm: xs[0] === 2 ? 4 : 0 });
      res[JSON.stringify(xs)] = brief(r);
      expect([...ACCEPTED, 'basic'], JSON.stringify(xs)).not.toContain(r.outcome);
    }
    res['[0,-80,80]'] = brief(solve([0, -80, 80]));
    evidence.R25_withBasis = res;
    expect(ACCEPTED).toContain((res['[0,-80,80]'] as { outcome: string }).outcome);
  });
  it.skipIf(!D08)('AC-R25d matrix (sides, hinge 100 / 120 / 140°, y 200 – 300, z 350 – 550): correct → fine; the wrong patterns → never accepted, never basic', () => {
    const fails: string[] = [];
    let n = 0, basicSeen = 0;
    for (const side of ['left', 'right'] as const) for (const hinge of [100, 120, 140]) for (const y of [0.2, 0.25, 0.3]) for (const z of [0.35, 0.42, 0.55]) {
      const truth: Truth = { side, hingeDeg: hinge };
      for (const [eL, eR] of [[-2, 2], [2, -2], [0, 0]]) {
        const r = run({ truth, y, z, aimMm: [0, eL, eR] }).withBasis;
        n++;
        if (!ACCEPTED.includes(r.outcome)) fails.push(`correct ${side} ${hinge}° y${y} z${z} ${eL}/${eR}: ${r.outcome}:${r.code}`);
      }
      const { app: L } = layouts(truth);
      const exp = SIDES.map((sd) => straightX(sightTargetFor(L, sd), y, z, L.planes)!);
      const planes = SIDES.map((sd) => sightPlane(sightTargetFor(L, sd), L.planes)!);
      const rel = (fL: number, fR: number, dC = 0) => [exp[0] * 1000 + dC, (exp[0] + fL * (exp[1] - exp[0])) * 1000, (exp[0] + fR * (exp[2] - exp[0])) * 1000];
      for (const [name, xs] of [['1/80', rel(1 / 80, 1 / 80)], ['5/80', rel(5 / 80, 5 / 80)], ['40/80', rel(0.5, 0.5)], ['150/80', rel(150 / 80, 150 / 80)], ['5,7/80', rel(5 / 80, 7 / 80)], ['2;10,20/80', rel(10 / 80, 20 / 80, 2)]] as [string, number[]][]) {
        const o = (i: number): SightObs => ({ tracked: [xs[i] / 1000, y, z], plane: planes[i] });
        const r = (solveVisual as (...a: unknown[]) => VisualSolve)([o(1), o(2)], o(0), [...L.camera.position], { ipdMm: 63, xCorrectionMm: 4 }, { out: L.camera.out, hfovDeg: 62 });
        if (r.outcome === 'basic') basicSeen++;
        if ([...ACCEPTED, 'basic'].includes(r.outcome)) fails.push(`wrong ${name} ${side} ${hinge}° y${y} z${z}: ${r.outcome} d̂ ${R((r as { depth?: { dHat: number | null } }).depth?.dHat ?? null, 3)}`);
      }
    }
    evidence.R25d_withBasis = { correctCases: n, wrongBasic: basicSeen, failures: fails };
    expect(fails).toEqual([]);
  });
});

describe('R50 / R51 / R52 — the status rules (pure functions the controller uses)', () => {
  it.skipIf(!D08)('confirmable only away from every other recorded target (a stable hold or a usable kept sample); never "aligned"', () => {
    const { app: L } = layouts(REVIEWER);
    const p = SIDES.map((sd) => sightPlane(sightTargetFor(L, sd), L.planes)!);
    const at = (x: number) => [x / 1000, 0.25, 0.42];
    const ref = (side: string, x: number) => ({ side, tracked: at(x), plane: p[SIDES.indexOf(side as 'centre')] });
    const mc = (side: string, x: number, refs: unknown[], entry: number | null = null) => X.moveCheck(side, at(x), p[SIDES.indexOf(side as 'centre')], refs, entry === null ? null : at(entry));
    const ok = { ok: true as const, eye: at(0), frames: 6, spreadMm: 1, spanMs: 400 };
    const moving = { ok: false, reason: 'moving', frames: 3 };
    const st = (take: unknown, kept: boolean, move: unknown, tracking = true) => X.sightStatus({ take, kept, move, tracking });
    const C = [ref('centre', 0)], CL = [ref('centre', 0), ref('left', -80)], LR = [ref('left', -80), ref('right', 80)];
    const checks = {
      centreFirst: mc('centre', 0, []),
      leftStillAtCentre: mc('left', 0, C, 0), // R50: holding the centre at the left target
      leftThere: mc('left', -80, C, 0),
      rightStillAtLeft: mc('right', -80, CL, -80), // entering the right target from the left position
      rightThere: mc('right', 80, CL, -80),
      mirroredLeft: mc('left', 80, C, 0), // a mirrored camera: the person went left, the tracker says right
      mirroredRight: mc('right', -80, [ref('centre', 0), ref('left', 80)], 80),
      redoLeftFromRight: mc('left', 80, C, 80), // partial retry of the sides, entered at the right position
      redoCentreFromRight: mc('centre', 80, LR, 80), // partial retry of the centre, entered at the right position
      redoCentreThere: mc('centre', 0, LR, 80),
    };
    const table = {
      centreStable: st(ok, false, checks.centreFirst),
      leftNotMoved: st(ok, false, checks.leftStillAtCentre),
      leftMoved: st(ok, false, checks.leftThere),
      rightStillAtLeft: st(ok, false, checks.rightStillAtLeft),
      rightMoved: st(ok, false, checks.rightThere),
      mirroredLeft: st(ok, false, checks.mirroredLeft),
      mirroredRight: st(ok, false, checks.mirroredRight),
      redoLeftFromRight: st(ok, false, checks.redoLeftFromRight),
      redoCentreFromRight: st(ok, false, checks.redoCentreFromRight),
      redoCentreThere: st(ok, false, checks.redoCentreThere),
      lookDownKept: st(moving, true, checks.leftThere), // R51: looking down to tap
      moving: st(moving, false, checks.leftThere),
      short: st({ ok: false, reason: 'short', frames: 2 }, false, checks.leftThere),
      lost: st({ ok: false, reason: 'stale', frames: 0 }, false, null, false),
      lostKept: st({ ok: false, reason: 'stale', frames: 0 }, true, null, false),
      lateFrame: st({ ok: false, reason: 'stale', frames: 0 }, false, null, true), // tracking, one frame late: not "lost"
      rate: st({ ok: false, reason: 'rate', frames: 2 }, false, null),
    };
    evidence.status = { checks, table };
    expect(checks.centreFirst.block).toBeNull();
    expect(table.centreStable).toEqual({ kind: 'stable', confirm: true });
    expect(table.leftNotMoved).toEqual({ kind: 'move', confirm: false });
    expect(checks.leftStillAtCentre.need).toMatchObject({ dir: 'left' });
    expect(table.leftMoved).toEqual({ kind: 'stable', confirm: true });
    expect(table.rightStillAtLeft).toEqual({ kind: 'move', confirm: false });
    expect(checks.rightStillAtLeft.need.dir).toBe('right');
    expect(checks.rightStillAtLeft.need.mm).toBeCloseTo(160, -1);
    expect(table.rightMoved).toEqual({ kind: 'stable', confirm: true });
    expect(table.mirroredLeft).toEqual({ kind: 'wrong-way', confirm: true });
    expect(table.mirroredRight).toEqual({ kind: 'wrong-way', confirm: true });
    expect(table.redoLeftFromRight).toEqual({ kind: 'move', confirm: false });
    expect(checks.redoLeftFromRight.need.dir).toBe('left');
    expect(table.redoCentreFromRight).toEqual({ kind: 'move', confirm: false });
    expect(checks.redoCentreFromRight.need.dir).toBe('left');
    expect(table.redoCentreThere).toEqual({ kind: 'stable', confirm: true });
    expect(table.lookDownKept).toEqual({ kind: 'held', confirm: true });
    expect(table.moving).toEqual({ kind: 'moving', confirm: false });
    expect(table.short).toEqual({ kind: 'tracking', confirm: false });
    expect(table.lost).toEqual({ kind: 'lost', confirm: false });
    expect(table.lostKept).toEqual({ kind: 'held', confirm: true });
    expect(table.lateFrame).toEqual({ kind: 'tracking', confirm: false });
    expect(table.rate).toEqual({ kind: 'rate', confirm: false });
  });
  it.skipIf(!D08)('R51: a kept sample is never used for another target, binding (run / epoch / geometry), stream, or after KEEP_MS', () => {
    const bind = {}, other = {};
    const k = { take: { ok: true, eye: [0, 0, 0], frames: 5, spreadMm: 1, spanMs: 400 }, at: 1000, side: 'left', bind, stream: 3 };
    const u = (now: number, side: string, b: object | null, stream: number) => X.keptUsable(k, now, side, b, stream);
    const res = { same: u(1000 + X.KEEP_MS, 'left', bind, 3), tooOld: u(1001 + X.KEEP_MS, 'left', bind, 3), otherTarget: u(1200, 'right', bind, 3), otherBinding: u(1200, 'left', other, 3), otherStream: u(1200, 'left', bind, 4), noBinding: u(1200, 'left', null, 3), beforeIt: u(999, 'left', bind, 3), none: X.keptUsable(null, 1200, 'left', bind, 3) };
    evidence.kept = { KEEP_MS: X.KEEP_MS, ...res };
    expect(res).toEqual({ same: true, tooOld: false, otherTarget: false, otherBinding: false, otherStream: false, noBinding: false, beforeIt: false, none: false });
  });
  it.skipIf(!D08)('the movement is measured from the centre alignment (a mount offset cancels) against the display geometry', () => {
    const { app: L } = layouts(REVIEWER);
    const p = SIDES.map((sd) => sightPlane(sightTargetFor(L, sd), L.planes)!);
    const off = 0.02; // a 20 mm mount offset on every tracked x
    const m = X.sightMove([-0.08 + off, 0.25, 0.42], [0 + off, 0.25, 0.42], p[1], p[0]);
    const none = X.sightMove([0 + off, 0.25, 0.42], [0 + off, 0.25, 0.42], p[1], p[0]);
    evidence.move = { full: m, none };
    expect(m.ratio).toBeCloseTo(1, 2);
    expect(none.ratio).toBeCloseTo(0, 6);
  });
  it.skipIf(!D08)('the progress ring (display only) rises with a steady hold and never decides', () => {
    const s = new X.SightSampler();
    s.restart(0);
    const seq: number[] = [];
    for (let t = 0; t <= 600; t += 50) { s.push({ t, frameTs: t, seenAt: t + 5, eye: [0, 0.25, 0.42] }); seq.push(R(s.progress(t + 5), 2)!); }
    evidence.progress = seq;
    expect(seq[0]).toBe(0);
    expect(seq[seq.length - 1]).toBe(1);
    for (let i = 1; i < seq.length; i++) expect(seq[i]).toBeGreaterThanOrEqual(seq[i - 1]);
  });
});

describe('§2.7 — the calibration summary keeps an allow-list (R36 data minimisation)', () => {
  it.skipIf(!D08)('deviceId, landmarks, images, eye positions / sequences never pass; the diagnostic fields do', () => {
    const leak = {
      build: 'abc', at: '2026-12-13T00:00:00Z', stage: 'review', step: 'vcal', role: 'other', deviceId: 'SECRET-DEVICE', landmarks: [[0.1, 0.2]], image: 'data:image/png;base64,AAAA',
      targets: [{ side: 'left', recordedNow: true, attempts: 2, recorded: 1, refusals: { moving: 1 }, hold: { frames: 6, spreadMm: 1.2, spanMs: 400 }, keptAgeMs: 520, moveRatio: 0.93, eye: [0.08, 0.25, 0.42], filtered: [1, 2, 3], raw: { eyeMid: { x: 1, y: 2 } }, deviceId: 'SECRET-DEVICE' }],
      solves: ['rejected:span'], resets: ['stream'], partialTries: 1,
      solve: { outcome: 'basic', code: 'model', reason: 'r', offsetMm: 1, consistency: { bLeftMm: 8, bRightMm: -8 }, check: { residChosenMm: 1, pass: true }, depth: { dHat: 1.12, impliedHfovDeg: 68, inRange: true }, redo: ['left', 'right'], tracked: [1, 2, 3] },
      trackingHz: 29.7, trackerHz: 30, trackingStatus: 'tracking',
      params: { hfovDeg: 62, ipdMm: 63, boundDeviceId: 'SECRET-DEVICE', viewportW: 669, eye: [1, 2, 3] },
      tolerances: { aimSigmaMm: 2, moveWarn: [0.6, 1.5] },
    };
    const out = X.calibrationSummary(leak);
    const text = JSON.stringify(out);
    evidence.summary = out;
    expect(text).not.toMatch(/SECRET-DEVICE|landmarks|data:image|"eye"|"filtered"|"raw"|"tracked"|deviceId/);
    expect(out).toMatchObject({ kind: 'spatial-calibration-summary', build: 'abc', trackingHz: 29.7, solves: ['rejected:span'], resets: ['stream'] });
    expect(out.targets[0]).toMatchObject({ side: 'left', attempts: 2, refusals: { moving: 1 }, keptAgeMs: 520, moveRatio: 0.93 });
    expect(out.solve.depth).toMatchObject({ dHat: 1.12, impliedHfovDeg: 68, inRange: true });
    expect(out.params).toEqual({ hfovDeg: 62, ipdMm: 63, viewportW: 669 });
  });
});
