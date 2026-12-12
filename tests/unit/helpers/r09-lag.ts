/**
 * T1-R09 render check input: the worst lateral render-eye lag (mm) of the pre-R11 filter and of the CURRENT
 * OneEuro3, computed from the filters themselves (camera 30 fps, render 60 Hz, noiseless model) — the rendered
 * e2e check uses these instead of numbers copied by hand, so a filter change cannot leave it stale.
 */
import { OneEuro, OneEuro3 } from '../../../src/tracking/one-euro';
import { dynMetrics, move, simulate, type EyeFilter, type Traj, type V } from './viewer-sim';

export const baselineFilter = (): EyeFilter => {
  const f = [new OneEuro(1.2, 0.04), new OneEuro(1.2, 0.04), new OneEuro(1.2, 0.04)];
  return { filter: (v, t) => [f[0].filter(v[0], t), f[1].filter(v[1], t), f[2].filter(v[2], t)] as V };
};
export const currentFilter = (): EyeFilter => {
  const f = new OneEuro3();
  f.configure(1.2, 0.04);
  return f;
};
const reversal: Traj = (t) => {
  const a = Math.max(0, Math.min(0.4, t - 0.5));
  const b = Math.max(0, Math.min(0.4, t - 0.9));
  return [-0.03 + 0.15 * a - 0.15 * b, 0.25, 0.42];
};
const CASES: [string, Traj, number, number][] = [
  ['100 mm/s', move(-0.05, 0.05, 0.1), 2.5, 1.5],
  ['200 mm/s', move(-0.05, 0.05, 0.2), 2, 1],
  ['reversal 150 mm/s', reversal, 3, 1.3],
];

export function r09Lag(): Record<string, { old: number; now: number }> {
  const out: Record<string, { old: number; now: number }> = {};
  for (const [name, traj, dur, stop] of CASES)
    out[name] = {
      old: +dynMetrics(simulate(baselineFilter, traj, dur), stop).errXmm.toFixed(1),
      now: +dynMetrics(simulate(currentFilter, traj, dur), stop).errXmm.toFixed(1),
    };
  return out;
}
