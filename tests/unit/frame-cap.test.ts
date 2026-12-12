import { describe, expect, it } from 'vitest';
import { FrameCap } from '../../src/perf/frame-cap';

/** deterministic rAF clock: `hz` with ±0.4 ms timestamp jitter; returns renders per second over the run */
function run(cap: FrameCap, segments: { hz: number; ms: number }[], target: number, t0 = 0): number[] {
  let t = t0;
  let seed = 7;
  const jitter = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.8;
  const out: number[] = [];
  for (const seg of segments) {
    const period = 1000 / seg.hz;
    const end = t + seg.ms;
    let n = 0;
    for (; t < end; t += period) if (cap.shouldRender(t + jitter(), 1000 / target, period)) n++;
    out.push((n * 1000) / seg.ms);
  }
  return out;
}

describe('T1-A-R03 frame cap keeps the remainder', () => {
  for (const target of [30, 60] as const) {
    for (const hz of [60, 75, 80, 90, 100, 120]) {
      it(`${hz} Hz display, target ${target} → 10 s average within [min − 2, min + 1]`, () => {
        const [fps] = run(new FrameCap(), [{ hz, ms: 10_000 }], target);
        const lim = Math.min(target, hz);
        expect(fps).toBeLessThanOrEqual(lim + 1);
        expect(fps).toBeGreaterThanOrEqual(lim - 2);
      });
    }
  }
  it('dynamic refresh (120 → 60 → 80 → 48 → 100 Hz): every 10 s segment within its limit', () => {
    for (const target of [30, 60] as const) {
      const hzs = [120, 60, 80, 48, 100];
      const fps = run(new FrameCap(), hzs.map((hz) => ({ hz, ms: 10_000 })), target);
      fps.forEach((f, i) => {
        const lim = Math.min(target, hzs[i]);
        expect(f, `${hzs[i]} Hz target ${target}`).toBeLessThanOrEqual(lim + 1);
        expect(f, `${hzs[i]} Hz target ${target}`).toBeGreaterThanOrEqual(lim - 2);
      });
    }
  });
  it('no catch-up burst after a stall: the frame after a 500 ms gap renders, the next waits a full budget', () => {
    const cap = new FrameCap();
    expect(cap.shouldRender(0, 1000 / 30, 1000 / 60)).toBe(true);
    expect(cap.shouldRender(500, 1000 / 30, 1000 / 60)).toBe(true);
    expect(cap.shouldRender(516.7, 1000 / 30, 1000 / 60)).toBe(false);
    expect(cap.shouldRender(533.4, 1000 / 30, 1000 / 60)).toBe(true);
  });
});
