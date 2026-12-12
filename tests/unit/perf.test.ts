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
  it('degrades in the mandated order: detail (particles + grass) → shadow quality → reflections → resolution (T1 Phase C: the ladder carries no tracking rate — TrackRatePolicy owns it; levels 1 – 7)', () => {
    expect(QUALITY_LADDER.map((q) => q.level)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(QUALITY_LADDER.every((q) => !('trackingHz' in q))).toBe(true);
    const L = [...QUALITY_LADDER].reverse();
    const changed = (a: (typeof L)[0], b: (typeof L)[0]) => (Object.keys(a) as (keyof typeof a)[]).filter((k) => k !== 'level' && a[k] !== b[k]).sort();
    const steps = L.slice(1).map((q, i) => changed(L[i], q));
    expect(steps).toEqual([
      ['grassBlades', 'particles'],
      ['grassBlades', 'particles'],
      ['shadowMapSize'],
      ['shadowMapSize'],
      ['reflection', 'shadowMapSize', 'shadows'],
      ['pixelRatioCap'],
    ]);
    // every knob only ever goes down
    for (let i = 1; i < L.length; i++) {
      expect(L[i].grassBlades).toBeLessThanOrEqual(L[i - 1].grassBlades);
      expect(L[i].shadowMapSize).toBeLessThanOrEqual(L[i - 1].shadowMapSize);
      expect(L[i].pixelRatioCap).toBeLessThanOrEqual(L[i - 1].pixelRatioCap);
    }
    expect(L.map((q) => q.shadowMapSize)).toEqual([2048, 2048, 2048, 1024, 512, 0, 0]);
    expect(L.map((q) => q.grassBlades)).toEqual([2800, 1400, 700, 700, 700, 700, 700]);
  });
  it('Phase C: sustained overload stops at level 1 (低); manual 低 = level 1', () => {
    const p = new AdaptivePerformance();
    let t = 0;
    for (let i = 0; i < 400; i++) p.tick((t += 800), 800);
    expect(p.current.level).toBe(1);
    const m = new AdaptivePerformance();
    m.setPreference('low');
    expect(m.current.level).toBe(1);
  });
  it('fixed preference never auto-changes', () => {
    const p = new AdaptivePerformance();
    p.setPreference('high');
    let t = 0;
    for (let i = 0; i < 20; i++) p.tick((t += 800), 800);
    expect(p.current.level).toBe(7);
  });
});

describe('T1-1b: quality judged against the target frame budget', () => {
  const run = (p: AdaptivePerformance, ms: number, intervalMs: number, opts: { counted?: boolean; work?: number; t0?: number } = {}) => {
    let t = opts.t0 ?? 0;
    for (let e = 0; e < ms; e += intervalMs) p.tick((t += intervalMs), intervalMs, opts.counted ?? true, opts.work ?? 4);
    return t;
  };
  it('a steady 30 fps cap never downgrades by itself (60 s at 33.3 ms, budget 33.3 ms)', () => {
    const p = new AdaptivePerformance();
    p.budgetMs = 1000 / 30;
    const start = p.current.level;
    run(p, 60_000, 1000 / 30, { work: 25 });
    expect(p.current.level).toBe(start);
  });
  it('real overload in 30 fps mode still downgrades (renders 60 ms apart)', () => {
    const p = new AdaptivePerformance();
    p.budgetMs = 1000 / 30;
    const start = p.current.level;
    run(p, 6000, 60);
    expect(p.current.level).toBeLessThan(start);
  });
  it('60 fps mode: steady 16.7 ms stays; 30 ms renders downgrade', () => {
    const ok = new AdaptivePerformance();
    ok.budgetMs = 1000 / 60;
    run(ok, 30_000, 1000 / 60, { work: 12 });
    expect(ok.current.level).toBe(6);
    const slow = new AdaptivePerformance();
    slow.budgetMs = 1000 / 60;
    run(slow, 6000, 30);
    expect(slow.current.level).toBeLessThan(6);
  });
  it('a platform that only delivers 30 Hz (display period 33 ms) is a cap, not overload, in 60 fps mode', () => {
    const p = new AdaptivePerformance();
    p.budgetMs = 1000 / 60;
    p.displayMs = 1000 / 30;
    run(p, 30_000, 1000 / 30, { work: 10 });
    expect(p.current.level).toBeGreaterThanOrEqual(6); // never downgraded (with spare time it may even upgrade)
    expect(p.history.some((h) => h.why.startsWith('slow'))).toBe(false);
  });
  it('waiting is not load: uncounted gaps (idle, hidden, cap) never downgrade', () => {
    const p = new AdaptivePerformance();
    p.budgetMs = 1000 / 30;
    run(p, 30_000, 2000, { counted: false });
    expect(p.current.level).toBe(6);
  });
  it('no oscillation: a level that failed is not retried for 60 s; an upgrade waits ≥ 3 s after a change', () => {
    const p = new AdaptivePerformance();
    p.budgetMs = 1000 / 30;
    let t = run(p, 3000, 60); // overload at level 6 → 5
    expect(p.current.level).toBe(5);
    t = run(p, 40_000, 1000 / 30, { work: 5, t0: t }); // plenty of spare time, but level 6 failed < 60 s ago
    expect(p.current.level).toBe(5);
    run(p, 30_000, 1000 / 30, { work: 5, t0: t }); // > 60 s after the failure → may retry
    expect(p.current.level).toBeGreaterThanOrEqual(6);
    // an upgrade never follows the previous change by < 3 s
    p.history.forEach((h, i) => { if (i > 0 && h.why.startsWith('within')) expect(h.t - p.history[i - 1].t).toBeGreaterThanOrEqual(3000); });
  });
  it('sustained overload sheds load fast: one step per 2 s of overload (not slowed by the anti-oscillation gap)', () => {
    const p = new AdaptivePerformance();
    p.budgetMs = 1000 / 30;
    run(p, 7000, 200); // 5 fps for 7 s
    expect(p.current.level).toBeLessThanOrEqual(3); // 6 → ≤ 3 in 7 s
  });
  it('upgrades only with spare frame time (work < 60 % of the budget)', () => {
    const p = new AdaptivePerformance();
    p.budgetMs = 1000 / 30;
    run(p, 30_000, 1000 / 30, { work: 30 }); // meets the cap but no headroom
    expect(p.current.level).toBe(6);
  });
  it('manual preference is kept and never auto-changes', () => {
    const p = new AdaptivePerformance();
    p.budgetMs = 1000 / 30;
    p.setPreference('medium');
    run(p, 10_000, 200);
    expect(p.current.level).toBe(4);
  });
});
