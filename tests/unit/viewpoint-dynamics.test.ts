/**
 * T1-R09 / R11 — dynamic viewpoint accuracy (DIRECTIVE_05_SPEC § T1 "R09 – R12").
 *
 * Deterministic geometry regression: ground-truth eye → independent camera model → the EXISTING estimator →
 * the eye filter → render eye (both planes, one eye, real Kooima) → what the TRUE eye sees (independent
 * observer). The reference is a fixed vertical line of the character's height (63.2 mm) at the stage anchor,
 * so the character's own pose (一直望住我 on / off) cannot enter these numbers: they are projection error only.
 * Synthetic: a model of the chain, NOT a device measurement.
 */
import { describe, expect, it } from 'vitest';
import { OneEuro, OneEuro3 } from '../../src/tracking/one-euro';
import { dynMetrics, move, simulate, stillJitter, type EyeFilter, type SimOpts, type Traj, type V } from './helpers/viewer-sim';

/** the pre-R11 filter, reproduced: three independent OneEuro(1.2, 0.04) on metres (speed in m/s) */
const baseline = (): EyeFilter => {
  const f = [new OneEuro(1.2, 0.04), new OneEuro(1.2, 0.04), new OneEuro(1.2, 0.04)];
  return { filter: (v, t) => [f[0].filter(v[0], t), f[1].filter(v[1], t), f[2].filter(v[2], t)] as V };
};
/** the app's filter with the default calibration values */
const current = (): EyeFilter => {
  const f = new OneEuro3();
  f.configure(1.2, 0.04);
  return f;
};
const Y = 0.25;
const Z = 0.42;
const both = (traj: Traj, dur: number, stop: number, o: SimOpts = {}) => ({ base: dynMetrics(simulate(baseline, traj, dur, o), stop), now: dynMetrics(simulate(current, traj, dur, o), stop) });
const reversal: Traj = (t) => {
  const a = Math.max(0, Math.min(0.4, t - 0.5));
  const b = Math.max(0, Math.min(0.4, t - 0.9));
  return [-0.03 + 0.15 * a - 0.15 * b, Y, Z];
};

describe('R09-1 still viewer: centre and ±50 / ±100 mm (the centre result is kept exactly)', () => {
  for (const side of ['left', 'right'] as const)
    for (const x of [0, -0.05, 0.05, -0.1, 0.1])
      it(`${side} camera, x = ${x * 1000} mm → render eye = true eye, axis upright`, () => {
        const m = dynMetrics(simulate(current, () => [x, Y, Z], 2, { side }));
        expect(m.errXmm).toBeLessThan(0.1);
        expect(m.tilt).toBeLessThan(0.01);
        expect(m.shin).toBeLessThan(0.01);
        expect(m.kink).toBeLessThan(0.01);
      });
});

describe('R09-2 / R11 lateral moves 50 / 100 / 200 mm/s (camera 30 fps, render 60 Hz)', () => {
  const limits: Record<number, { tilt: number; shin: number }> = { 50: { tilt: 0.5, shin: 1.4 }, 100: { tilt: 0.75, shin: 2.1 }, 200: { tilt: 1.15, shin: 3.3 } };
  for (const v of [50, 100, 200])
    it(`${v} mm/s: lag, tilt (overall / shin / upper) and fold kink ≤ 0.6 × the old filter, no overshoot, settles ≤ 100 ms`, () => {
      const stop = 0.5 + 100 / v;
      const r = both(move(-0.05, 0.05, v / 1000), stop + 1.5, stop);
      expect(r.now.errXmm).toBeLessThanOrEqual(0.6 * r.base.errXmm);
      expect(r.now.tilt).toBeLessThanOrEqual(Math.min(limits[v].tilt, 0.6 * r.base.tilt));
      expect(r.now.shin).toBeLessThanOrEqual(Math.min(limits[v].shin, 0.6 * r.base.shin));
      expect(r.now.upper).toBeLessThanOrEqual(0.6 * r.base.upper);
      expect(r.now.kink).toBeLessThanOrEqual(0.6 * r.base.kink);
      expect(r.now.overshootMm).toBeLessThanOrEqual(0.5);
      expect(r.now.settleMs).toBeLessThanOrEqual(100);
      expect(r.base.settleMs).toBeGreaterThan(250); // the old filter, for the record
    });
  it('the old filter reproduces the review figures (100 mm in 2 s → 6.6 mm behind; in 0.5 s → 25.1 mm)', () => {
    for (const [dur, lag] of [[2, 6.6], [0.5, 25.1]]) {
      const f = baseline();
      let worst = 0;
      for (let k = 0; k <= Math.round((dur + 1) * 30); k++) {
        const t = k / 30;
        const x = -0.05 + 0.1 * Math.min(1, t / dur);
        worst = Math.max(worst, Math.abs(f.filter([x, Y, Z], t)[0] - x) * 1000);
      }
      expect(worst).toBeCloseTo(lag, 1);
    }
  });
});

describe('R09-3 / 4 reversals and stops', () => {
  it('left → right → left (±50 mm, 0.5 Hz): tilt ≤ 0.6 × old, no overshoot past the true path', () => {
    const r = both((t) => [0.05 * Math.sin(Math.PI * Math.max(0, t - 0.5)), Y, Z], 4.5, Infinity);
    expect(r.now.tilt).toBeLessThanOrEqual(0.6 * r.base.tilt);
    expect(r.now.errXmm).toBeLessThanOrEqual(0.6 * r.base.errXmm);
  });
  for (const procMs of [0, 33])
    it(`sudden reversal at 150 mm/s (processing delay ${procMs} ms): tilt ≤ 0.7 × old, overshoot ≤ 0.5 mm, settles ≤ 100 ms`, () => {
      const r = both(reversal, 3, 1.3, { procMs });
      expect(r.now.tilt).toBeLessThanOrEqual(0.7 * r.base.tilt);
      expect(r.now.shin).toBeLessThanOrEqual(0.7 * r.base.shin);
      expect(r.now.overshootMm).toBeLessThanOrEqual(0.5);
      expect(r.now.settleMs).toBeLessThanOrEqual(100);
    });
  it('move then stop at the centre: no overshoot, upright again ≤ 100 ms (old ≈ 380 ms)', () => {
    const r = both(move(-0.1, 0, 0.1), 3, 1.5);
    expect(r.now.overshootMm).toBeLessThanOrEqual(0.5);
    expect(r.now.settleMs).toBeLessThanOrEqual(100);
  });
});

describe('R09-5 / 6 head turn only; height and distance', () => {
  it('head yaw ±30° with the eye fixed: the filter adds ≤ 15 % to the estimator error (that error is R10)', () => {
    const look = (t: number): V => {
      const a = ((30 * Math.PI) / 180) * Math.sin(Math.PI * t);
      return [0.05 + Math.sin(a), Y, Z - Math.cos(a)];
    };
    const r = both(() => [0.05, Y, Z], 3, Infinity, { lookAt: look });
    expect(r.now.errXmm).toBeLessThanOrEqual(1.15 * r.base.errXmm);
  });
  it('eye height 200 → 300 mm and distance 350 → 500 mm: no more tilt than the old filter', () => {
    const h = both((t) => [0.03, 0.2 + 0.1 * Math.max(0, Math.min(1, t - 0.5)), Z], 2.5, 1.5);
    const d = both((t) => [0.03, Y, 0.35 + 0.15 * Math.max(0, Math.min(1, t - 0.5))], 2.5, 1.5);
    expect(h.now.tilt).toBeLessThanOrEqual(h.base.tilt + 0.01);
    expect(d.now.tilt).toBeLessThanOrEqual(d.base.tilt + 0.01);
  });
});

describe('R09-7 right-hand camera is symmetric', () => {
  it('moves and a reversal: the same figures as the left camera (± 5 %)', () => {
    for (const [traj, dur, stop] of [[move(-0.05, 0.05, 0.1), 2.5, 1.5], [move(-0.05, 0.05, 0.2), 2, 1], [reversal, 3, 1.3]] as [Traj, number, number][]) {
      const l = dynMetrics(simulate(current, traj, dur, { side: 'left' }), stop);
      const r = dynMetrics(simulate(current, traj, dur, { side: 'right' }), stop);
      expect(Math.abs(r.tilt - l.tilt)).toBeLessThanOrEqual(0.05 * l.tilt + 0.005);
      expect(Math.abs(r.errXmm - l.errXmm)).toBeLessThanOrEqual(0.05 * l.errXmm + 0.05);
    }
  });
});

describe('R11 still-head jitter is not increased (iris landmark noise)', () => {
  const pts: [string, V, SimOpts][] = [
    ['centre', [0, Y, Z], {}],
    ['x −100', [-0.1, Y, Z], {}],
    ['x +100', [0.1, Y, Z], {}],
    ['near 300 mm', [0, 0.22, 0.3], {}],
    ['far 550 mm', [0, 0.28, 0.55], {}],
    ['x +100, right camera', [0.1, Y, Z], { side: 'right' }],
  ];
  for (const noisePx of [0.3, 0.6, 1.0, 1.5, 2.0])
    for (const [n, e, o] of pts)
      it(`${n}, σ = ${noisePx} px: sd / step p95 ≤ 1.02 × old, tilt p95 ≤ old + 0.002°`, () => {
        const b = stillJitter(baseline, e, { ...o, noisePx });
        const c = stillJitter(current, e, { ...o, noisePx });
        expect(c.sdXmm).toBeLessThanOrEqual(1.02 * b.sdXmm);
        expect(c.stepP95mm).toBeLessThanOrEqual(1.02 * b.stepP95mm);
        expect(c.tiltP95).toBeLessThanOrEqual(b.tiltP95 + 0.002);
      });
});

describe('R11 the speed-adaptive cutoff still opens under heavy tracking noise', () => {
  for (const noisePx of [1.0, 2.0])
    it(`σ = ${noisePx} px: a 100 mm/s move lags ≤ 0.7 × the old filter; the deadband rose with the noise`, () => {
      const b = dynMetrics(simulate(baseline, move(-0.05, 0.05, 0.1), 2.5, { noisePx, seed: 3 }), 1.5);
      const c = dynMetrics(simulate(current, move(-0.05, 0.05, 0.1), 2.5, { noisePx, seed: 3 }), 1.5);
      expect(c.errXmm).toBeLessThanOrEqual(0.7 * b.errXmm);
      const f = new OneEuro3();
      const low = new OneEuro3();
      const r = simulate(() => f, () => [0.1, Y, Z], 3, { noisePx });
      simulate(() => low, () => [0.1, Y, Z], 3, { noisePx: 0.3 });
      expect(r.rows.length).toBeGreaterThan(0);
      expect(f.deadband).toBeGreaterThan(low.deadband);
    });
});

describe('R11 → Phase C gate: a lower tracking rate must not visibly hurt motion parallax', () => {
  it('records 30 / 20 / 15 Hz (TrackGate on a 30 fps camera); 30 Hz stays the default', () => {
    const at = (hz: number) => ({
      move: dynMetrics(simulate(current, move(-0.05, 0.05, 0.1), 2.5, { trackHz: hz }), 1.5),
      rev: dynMetrics(simulate(current, reversal, 3, { trackHz: hz }), 1.3),
    });
    const r30 = at(30);
    const r20 = at(20);
    const r15 = at(15);
    // recorded for the Phase C decision (not a pass mark for a lower rate); none may overshoot
    for (const r of [r30, r20, r15]) expect(r.rev.overshootMm).toBeLessThanOrEqual(0.5);
    // written to the test output for the report
    const f = (r: typeof r30) => ({ moveTilt: +r.move.tilt.toFixed(2), moveShin: +r.move.shin.toFixed(2), revTilt: +r.rev.tilt.toFixed(2), revSettleMs: r.rev.settleMs });
    console.info('PHASE-C-GATE', JSON.stringify({ hz30: f(r30), hz20: f(r20), hz15: f(r15) }));
  });
});
