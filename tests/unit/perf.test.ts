import { describe, expect, it } from 'vitest';
import { AdaptivePerformance, QUALITY_LADDER } from '../../src/perf/adaptive-performance';

describe('adaptive performance', () => {
  it('degrades on a VERY slow device (every frame > 250 ms) — regression for CI starvation bug', () => {
    const p = new AdaptivePerformance();
    const start = p.current.level;
    let t = 0;
    for (let i = 0; i < 20; i++) p.tick((t += 800), 800);
    expect(p.current.level).toBeLessThan(start);
  });
  it('ignores exactly one frame after a background resume', () => {
    const p = new AdaptivePerformance();
    const start = p.current.level;
    p.skipNext = true;
    p.tick(5000, 5000);
    expect(p.current.level).toBe(start);
  });
  it('degrades one knob per step in the mandated order: particles → shadows → reflection → resolution → tracking rate', () => {
    const L = [...QUALITY_LADDER].reverse();
    const changed = (a: (typeof L)[0], b: (typeof L)[0]) => (Object.keys(a) as (keyof typeof a)[]).filter((k) => k !== 'level' && a[k] !== b[k]);
    const steps = L.slice(1).map((q, i) => changed(L[i], q));
    expect(steps).toEqual([['particles'], ['particles'], ['shadows'], ['reflection'], ['pixelRatioCap'], ['pixelRatioCap'], ['trackingHz']]);
  });
  it('fixed preference never auto-changes', () => {
    const p = new AdaptivePerformance();
    p.setPreference('high');
    let t = 0;
    for (let i = 0; i < 20; i++) p.tick((t += 800), 800);
    expect(p.current.level).toBe(7);
  });
});
