/**
 * T1-R13 — the eye filter's adaptive noise estimate (DIRECTIVE_05_SPEC § T1 Phase C, R13).
 * 640×480 camera, 30 fps, eye at x = +100 mm, 20 fixed seeds. Still-jitter rule of R11: σ and step p95
 * ≤ 1.02 × the old filter, tilt p95 ≤ old + 0.002°.
 */
import { describe, expect, it } from 'vitest';
import { OneEuro, OneEuro3 } from '../../src/tracking/one-euro';
import { jitterOf, simulate, type EyeFilter, type SimOpts, type V } from './helpers/viewer-sim';

const VGA = { w: 640, h: 480 };
const EYE: V = [0.1, 0.25, 0.42];
const SEEDS = Array.from({ length: 20 }, (_, i) => 101 + i * 7);
const baseline = (): EyeFilter => {
  const f = [new OneEuro(1.2, 0.04), new OneEuro(1.2, 0.04), new OneEuro(1.2, 0.04)];
  return { filter: (v, t) => [f[0].filter(v[0], t), f[1].filter(v[1], t), f[2].filter(v[2], t)] as V, reset: () => f.forEach((x) => x.reset()) };
};
const current = (): OneEuro3 => {
  const f = new OneEuro3();
  f.configure(1.2, 0.04);
  return f;
};

/** jitter of the new filter vs the old one in the same run conditions, window [from, to] s */
function passes(o: SimOpts, durS: number, from: number, to = Infinity) {
  const b = jitterOf(simulate(baseline, () => EYE, durS, { res: VGA, ...o }), from, to);
  const c = jitterOf(simulate(current, () => EYE, durS, { res: VGA, ...o }), from, to);
  return { ok: c.sdXmm <= 1.02 * b.sdXmm && c.stepP95mm <= 1.02 * b.stepP95mm && c.tiltP95 <= b.tiltP95 + 0.002, ratio: c.sdXmm / b.sdXmm };
}
const count = (o: (seed: number) => SimOpts, durS: number, from: number) => SEEDS.map((seed) => passes(o(seed), durS, from)).filter((r) => r.ok).length;
const deadbandAt = (o: SimOpts, t: number) => (simulate(current, () => EYE, t, { res: VGA, ...o }).filter as OneEuro3).deadband;

describe('R13 initialisation, 640×480, 1 px, x = +100 mm, 20 seeds', () => {
  it('normal start: 20 / 20 within the R11 jitter rule', () => {
    expect(count((seed) => ({ noisePx: 1, seed }), 6, 1)).toBe(20);
  });
  it('three identical first positions (zero second difference): 20 / 20 — the estimate recovers', () => {
    expect(count((seed) => ({ noisePx: 1, seed, identicalFirst: 3 }), 6, 1.5)).toBe(20);
  });
  it('identical start, then reset(): 20 / 20 after the reset — no invalid state inherited', () => {
    expect(count((seed) => ({ noisePx: 1, seed, identicalFirst: 3, resetAt: [3] }), 9, 4.5)).toBe(20);
  });
  it('reset() clears the noise estimate and the deadband', () => {
    const f = simulate(current, () => EYE, 3, { res: VGA, noisePx: 2, seed: 5 }).filter as OneEuro3;
    expect(f.deadband).toBeGreaterThan(f.deadbandMmS);
    expect(f.noiseMm).not.toBeNull();
    f.reset();
    expect(f.deadband).toBe(f.deadbandMmS);
    expect(f.noiseMm).toBeNull();
  });
});

describe('R13 noise changes and outliers', () => {
  for (const [from, to] of [[0.3, 2], [2, 0.3]])
    it(`noise ${from} → ${to} px at 4 s: by 6 s the deadband is unbiased (median of 20 seeds within ± 30 % of the steady median); jitter rule holds from 6 s (20 / 20)`, () => {
      // a per-seed ± 30 % band is below the statistical floor of ANY σ estimate from ≈ 45 correlated second
      // differences (≈ ± 17 % per seed at 1σ) — the bias criterion is the meaningful one (spec § R13 note)
      const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
      const steady = med(SEEDS.map((seed) => deadbandAt({ seed: seed + 1, noisePx: to }, 6)));
      const after = med(SEEDS.map((seed) => deadbandAt({ seed, noiseAt: (t) => (t < 4 ? from : to) }, 6)));
      expect(Math.abs(after - steady)).toBeLessThanOrEqual(0.3 * steady);
      const ok = SEEDS.filter((seed) => passes({ seed, noiseAt: (t) => (t < 4 ? from : to) }, 10, 6).ok).length;
      expect(ok).toBe(20);
    });
  it('one 50 mm outlier at 3 s: by 6 s the deadband is within 10 % of the same run without it', () => {
    for (const seed of SEEDS.slice(0, 5)) {
      const clean = deadbandAt({ seed, noisePx: 1 }, 6);
      const after = deadbandAt({ seed, noisePx: 1, outlier: { t: 3, mm: 50 } }, 6);
      expect(Math.abs(after - clean)).toBeLessThanOrEqual(0.1 * clean);
    }
  });
});
