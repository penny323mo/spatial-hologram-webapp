/**
 * T1 Phase C — motion-aware tracking rate (DIRECTIVE_05_SPEC § T1 Phase C). Rules first, then the model:
 * camera → TrackGate driven by TrackRatePolicy → estimator → filter → render; 640×480 and 1280×960, render 30 and
 * 60 Hz, fixed seeds. Compared with the same chain held at 30 Hz.
 */
import { describe, expect, it } from 'vitest';
import { OneEuro3 } from '../../src/tracking/one-euro';
import { TrackRatePolicy } from '../../src/tracking/track-rate';
import { dynMetrics, jitterOf, move, simulate, type SimOpts, type Traj, type V } from './helpers/viewer-sim';

const VGA = { w: 640, h: 480 };
const HD = { w: 1280, h: 960 };
const Y = 0.25;
const Z = 0.42;
const SEEDS = Array.from({ length: 20 }, (_, i) => 301 + i * 11);
const filt = () => {
  const f = new OneEuro3();
  f.configure(1.2, 0.04);
  return f;
};
const withPolicy = (traj: Traj, dur: number, o: SimOpts = {}, stillHz?: number) => {
  const policy = new TrackRatePolicy(stillHz);
  return { ...simulate(filt, traj, dur, { ...o, policy }), policy };
};
/** fraction of the time in [from, to] spent at `hz` (from the processed-frame log) */
function timeAt(processed: { t: number; hz: number }[], hz: number, from: number, to: number) {
  let at = 0;
  for (let i = 0; i < processed.length - 1; i++) {
    const a = Math.max(from, processed[i].t);
    const b = Math.min(to, processed[i + 1].t);
    if (b > a && processed[i + 1].hz === hz) at += b - a; // the rate in force for that interval
  }
  return at / (to - from);
}

describe('Phase C rules (TrackRatePolicy)', () => {
  const still: V = [0.02, Y, Z];
  it('default: moving and still both 30 Hz (the 15 Hz still rule is an Owner-decision option, see the 15 Hz suite)', () => {
    const p = new TrackRatePolicy();
    expect(p.stillHz).toBe(30);
    p.update(0, still, { xy: 0.2, z: 1 });
    expect(p.update(3000, still, { xy: 0.2, z: 1 })).toBe(30);
    expect(p.state).toBe('still');
  });
  it('15 Hz option: still for more than 2 s → 15 Hz; motion → 30 Hz on the same update', () => {
    const p = new TrackRatePolicy(15);
    const n = { xy: 0.2, z: 1 };
    expect(p.update(0, still, n)).toBe(30);
    expect(p.update(1990, still, n)).toBe(30);
    expect(p.update(2040, still, n)).toBe(15);
    expect(p.state).toBe('still');
    expect(p.update(2100, [0.026, Y, Z], n)).toBe(30); // 6 mm sideways
    expect(p.state).toBe('suspect');
  });
  it('noise-aware radius max(3 mm, 2.5 σ) laterally, 3 × in depth; one spike → 30 Hz then back, two → a move', () => {
    const p = new TrackRatePolicy(15);
    const n = { xy: 2, z: 5 }; // radius 5 mm, depth 3 × max(5, 12.5) = 37.5 mm
    p.update(0, still, n);
    p.update(2500, still, n);
    expect(p.update(2600, [0.024, Y, Z], n)).toBe(15); // 4 mm inside
    expect(p.update(2700, [0.02, Y, Z + 0.03], n)).toBe(15); // 30 mm in depth: inside
    expect(p.update(2800, [0.03, Y, Z], n)).toBe(30); // 10 mm: suspect → 30 Hz at once
    expect(p.state).toBe('suspect');
    expect(p.update(2866, still, n)).toBe(15); // back inside: still continues (no 2 s restart)
    expect(p.update(2900, [0.03, Y, Z], n)).toBe(30);
    expect(p.update(2933, [0.031, Y, Z], n)).toBe(30); // confirmed move
    expect(p.state).toBe('moving');
    expect(p.update(4900, [0.031, Y, Z], n)).toBe(30); // the still timer restarted at 2933
    expect(p.update(4960, [0.031, Y, Z], n)).toBe(15);
  });
  it('no face → 30 Hz for 1 s, then 5 Hz; a face found → 30 Hz at once', () => {
    const p = new TrackRatePolicy();
    p.update(0, still, null);
    expect(p.update(100, null, null)).toBe(30); // lost since 100
    expect(p.update(1050, null, null)).toBe(30);
    expect(p.update(1150, null, null)).toBe(5);
    expect(p.state).toBe('searching');
    expect(p.update(1300, still, null)).toBe(30);
  });
});

describe('Phase C model, default policy (640×480 camera, render 30 Hz — the combined check)', () => {
  it('still head, moving L→R→L, sudden reversal, still → 50 / 100 / 200 mm/s: identical to the 30 Hz chain (5 seeds)', () => {
    const lrl: Traj = (t) => [0.05 * Math.sin(Math.PI * Math.max(0, t - 0.5)), Y, Z];
    const rev: Traj = (t) => [-0.03 + 0.15 * Math.max(0, Math.min(0.4, t - 0.5)) - 0.15 * Math.max(0, Math.min(0.4, t - 0.9)), Y, Z];
    const cases: [Traj, number][] = [[() => [0.1, Y, Z], 8], [lrl, 4.5], [rev, 2], ...[50, 100, 200].map((v) => [move(0, 0.1, v / 1000, 3), 3 + 100 / v + 1] as [Traj, number])];
    for (const [traj, dur] of cases)
      for (const seed of SEEDS.slice(0, 5)) {
        const o: SimOpts = { res: VGA, renderHz: 30, noisePx: 1, seed };
        const a = simulate(filt, traj, dur, { ...o, trackHz: 30 });
        const b = withPolicy(traj, dur, o);
        expect(dynMetrics(b).tilt).toBeCloseTo(dynMetrics(a).tilt, 9);
        expect(jitterOf(b, 0).sdXmm).toBeCloseTo(jitterOf(a, 0).sdXmm, 9);
      }
  });
  it('face lost from 2 s: 30 Hz for the first second, then 5 Hz; face back at 20 phases of the 200 ms search period — detect wait ≤ 200 + 33.4 ms, extra wait to the next processed frame ≤ 33.4 ms (reported separately)', () => {
    const p = withPolicy(() => [0.02, Y, Z], 7, { res: VGA, noisePx: 1, seed: 9, faceAt: (t) => t < 2 || t >= 5 });
    expect(timeAt(p.processed, 30, 2.05, 2.95)).toBeGreaterThanOrEqual(0.99);
    expect(timeAt(p.processed, 5, 3.3, 4.9)).toBeGreaterThanOrEqual(0.99);
    const detect: number[] = [];
    const extra: number[] = [];
    for (let k = 0; k < 20; k++) {
      const back = 5 + k * 0.01; // 20 phases across one 5 Hz period
      const r = withPolicy(() => [0.02, Y, Z], back + 1, { res: VGA, noisePx: 1, seed: 9, faceAt: (t) => t < 2 || t >= back });
      const i = r.processed.findIndex((e) => e.t >= back);
      detect.push((r.processed[i].t - back) * 1000);
      extra.push((r.processed[i + 1].t - r.processed[i].t) * 1000);
    }
    const med = (a: number[]) => [...a].sort((x, y) => x - y)[10];
    console.info(`PHASE-C-REACQUIRE detectWaitMs max ${Math.max(...detect).toFixed(0)} median ${med(detect).toFixed(0)} · extraWaitMs max ${Math.max(...extra).toFixed(0)} median ${med(extra).toFixed(0)}`);
    expect(Math.max(...detect)).toBeLessThanOrEqual(200 + 33.4);
    expect(Math.max(...extra)).toBeLessThanOrEqual(33.4);
  });
});

/**
 * 15 Hz still option: DISABLED / ACCEPTANCE_FAILED / DEFERRED (Owner, 2026-12-12). These tests RECORD the failure
 * against the acceptance set before implementation; a pass here is NOT an acceptance of the 15 Hz feature.
 */
describe('Phase C model, 15 Hz still option — DISABLED / ACCEPTANCE_FAILED / DEFERRED (failure record, not a feature acceptance)', () => {
  it('still: ≥ 95 % of the time at 15 Hz after 2.5 s (640×480 / 1280×960, render 30 / 60, 0.3 – 2 px, 20 seeds) — measured', () => {
    const bad: string[] = [];
    let n = 0;
    for (const [res, renderHz] of [[VGA, 30], [VGA, 60], [HD, 60]] as const)
      for (const noisePx of [0.3, 1, 2])
        for (const seed of SEEDS) {
          n++;
          const f = timeAt(withPolicy(() => [0.1, Y, Z], 8, { res, renderHz, noisePx, seed }, 15).processed, 15, 2.5, 8);
          if (f < 0.95) bad.push(`${res.w}/${renderHz}Hz/${noisePx}px/seed ${seed}: ${(f * 100).toFixed(1)} %`);
        }
    console.info(`PHASE-C-15HZ still-time pass ${n - bad.length}/${n}; below 95 %: ${bad.join('; ') || 'none'}`);
    expect(bad.length).toBeLessThanOrEqual(2); // measured 178 / 180 (one seed, 2 px, 92.7 % at both render rates) — a record of a NOT enabled option, not an acceptance
  });
  it('KNOWN FAIL — still jitter ≤ 1.02 × the 30 Hz chain (20-seed mean): + ≈ 31 % (the filter runs half the updates)', () => {
    const agg = { a: 0, b: 0 };
    for (const seed of SEEDS) {
      const o: SimOpts = { res: VGA, renderHz: 30, noisePx: 1, seed };
      agg.a += jitterOf(simulate(filt, () => [0.1, Y, Z], 20, { ...o, trackHz: 30 }), 3).sdXmm;
      agg.b += jitterOf(withPolicy(() => [0.1, Y, Z], 20, o, 15), 3).sdXmm;
    }
    console.info(`PHASE-C-15HZ still σ ratio ${(agg.b / agg.a).toFixed(3)}`);
    expect(agg.b).toBeGreaterThan(1.02 * agg.a); // documents the failure; flips if a later fix makes it pass
  });
  it('KNOWN FAIL — still 3 s, then 50 / 100 / 200 mm/s: tilt ≤ 1.15 × the 30 Hz chain + 0.05° (5 seeds); extra wait ≤ 1 camera period passes', () => {
    let fails = 0;
    for (const v of [50, 100, 200])
      for (const seed of SEEDS.slice(0, 5)) {
        const o: SimOpts = { res: VGA, renderHz: 30, noisePx: 1, seed };
        const traj = move(0, 0.1, v / 1000, 3);
        const dur = 3 + 100 / v + 1;
        const p = withPolicy(traj, dur, o, 15);
        const ref = dynMetrics(simulate(filt, traj, dur, { ...o, trackHz: 30 })).tilt;
        const got = dynMetrics(p).tilt;
        if (got > 1.15 * ref + 0.05) fails++;
        const k2 = p.processed.findIndex((e) => e.t > 3 && e.hz === 30);
        const detected = p.processed[k2 - 1].t;
        const extra = (p.processed[k2].t - detected) * 1000;
        expect(extra).toBeLessThanOrEqual(33.4);
        console.info(`PHASE-C-15HZ ${v}mm/s seed ${seed} detectWaitMs=${Math.round((detected - 3) * 1000)} extraWaitMs=${Math.round(extra)} tilt=${got.toFixed(2)}° ref30=${ref.toFixed(2)}° ratio=${(got / ref).toFixed(2)}`);
      }
    console.info(`PHASE-C-15HZ restart fails ${fails}/15`);
    expect(fails).toBeGreaterThan(0); // documents the failure
  });
});
