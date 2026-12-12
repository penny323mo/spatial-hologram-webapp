import { describe, expect, it } from 'vitest';
import { FrameCap } from '../../src/perf/frame-cap';
import { RenderGate } from '../../src/perf/render-gate';

/**
 * T1-A-R08 (deterministic clock): a paused show at a 30 fps cap on a 60 Hz display. `eyeAt(t)` = the filtered
 * eye x (m) the tracker reports at time t; a projection update = moved ≥ 0.05 mm since the last DRAWN eye.
 */
function run(ms: number, eyeAt: (t: number) => number, opt: { animatingAt?: (t: number) => boolean; dirtyAt?: number[] } = {}) {
  const cap = new FrameCap();
  const gate = new RenderGate();
  let drawnEye = eyeAt(0);
  let renders = 0;
  let eyeUpdates = 0;
  let missed = 0; // frames that saw a new eye but did not draw it
  const dirty = new Set(opt.dirtyAt ?? []);
  for (let t = 0; t < ms; t += 1000 / 60) {
    if (!cap.shouldRender(t, 1000 / 30, 1000 / 60)) continue;
    const e = eyeAt(t);
    const eyeChanged = Math.abs(e - drawnEye) >= 5e-5;
    const isDirty = [...dirty].some((d) => d <= t) && (dirty.forEach((d) => d <= t && dirty.delete(d)), true);
    const draw = gate.decide(t, { force: false, animating: opt.animatingAt?.(t) ?? false, geometryChanged: false, dirty: isDirty, eyeChanged });
    if (eyeChanged) eyeUpdates++;
    if (eyeChanged && !draw) missed++;
    if (draw) {
      renders++;
      if (eyeChanged) drawnEye = e;
    }
  }
  return { renders, rendersPerS: renders / (ms / 1000), eyeUpdates, missed };
}

describe('T1-A-R08 paused rendering: causes kept apart', () => {
  it('still viewer for 120 s → no redraw', () => {
    expect(run(120_000, () => 0).renders).toBe(0);
  });
  it('one 0.1 mm eye change per second for 120 s → ≈ 1 render / s (not 30); every change drawn on the frame it is seen', () => {
    const r = run(120_000, (t) => (Math.floor(t / 1000) % 2 ? 0.0001 : 0));
    expect(r.rendersPerS).toBeLessThanOrEqual(1.05);
    expect(r.rendersPerS).toBeGreaterThanOrEqual(0.95);
    expect(r.missed).toBe(0);
  });
  it('continuous head movement (30 Hz samples, 2 mm/s … 50 mm/s) → a render on every frame whose eye changed', () => {
    for (const mmPerS of [2, 50]) {
      const r = run(10_000, (t) => (Math.floor((t / 1000) * 30) / 30) * (mmPerS / 1000));
      expect(r.missed).toBe(0);
      expect(r.rendersPerS).toBeGreaterThan(29); // full parallax at the cap
    }
  });
  it('一直望住我 / direction easing (busy for 0.5 s after one eye change) → drawn every frame until converged, then idle', () => {
    const r = run(5_000, (t) => (t >= 1000 ? 0.002 : 0), { animatingAt: (t) => t >= 1000 && t < 1500 });
    expect(r.renders).toBeGreaterThanOrEqual(14); // 0.5 s × 30 fps = 15 ± 1 frame of alignment
    expect(r.renders).toBeLessThanOrEqual(17);
    expect(r.missed).toBe(0);
  });
  it('UI dirty → the 2 s settle window is kept (≈ 60 renders), then idle', () => {
    const r = run(10_000, () => 0, { dirtyAt: [1000] });
    expect(r.renders).toBeGreaterThanOrEqual(59);
    expect(r.renders).toBeLessThanOrEqual(62);
  });
  it('before (c4833c0 rule: every eye change opened 2 s) for reference: 1 Hz micro-motion → full rate', () => {
    // the old rule, same clock: shown here so the before / after is measured on identical input
    const cap = new FrameCap();
    let until = -1, drawn = 0, n = 0;
    for (let t = 0; t < 120_000; t += 1000 / 60) {
      if (!cap.shouldRender(t, 1000 / 30, 1000 / 60)) continue;
      const e = Math.floor(t / 1000) % 2 ? 0.0001 : 0;
      if (Math.abs(e - drawn) >= 5e-5) { until = t + 2000; drawn = e; }
      if (t <= until) n++;
    }
    expect(n / 120).toBeGreaterThan(29);
  });
});
