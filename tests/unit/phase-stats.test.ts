import { describe, expect, it } from 'vitest';
import { PhaseStats, type PhaseId } from '../../src/diagnostics/telemetry';
import { FrameCap } from '../../src/perf/frame-cap';

/** drive PhaseStats like the app does: one update per 60 Hz rAF, renders through the frame cap */
function drive(ps: PhaseStats, cap: FrameCap, clock: { t: number; samples: number }, phase: PhaseId, ms: number, fps: number, trackHz: number, quality = 6) {
  const end = clock.t + ms;
  let nextSample = clock.t;
  for (; clock.t < end; clock.t += 1000 / 60) {
    while (trackHz && nextSample <= clock.t) { clock.samples++; nextSample += 1000 / trackHz; }
    ps.update(clock.t, phase, quality, clock.samples);
    if (cap.shouldRender(clock.t, 1000 / fps, 1000 / 60)) ps.render(clock.t, true, 4, true);
  }
}

describe('T1-A-R01 show-long statistics per lifecycle state', () => {
  for (const target of [30, 60] as const) {
    it(`${target} fps: 20 min active show, then settings (20 fps) + export → active figures unchanged and correct`, () => {
      const clock = { t: 0, samples: 0 };
      const ps = new PhaseStats(0);
      const cap = new FrameCap();
      drive(ps, cap, clock, 'home', 5_000, 60, 0);
      drive(ps, cap, clock, 'active', 20 * 60_000, target, 30);
      drive(ps, cap, clock, 'paused', 30_000, target, 30);
      drive(ps, cap, clock, 'covered', 15_000, 20, 30); // settings sheet open, export tapped
      const out = ps.summary(clock.t, 6, clock.samples) as Record<string, any>;
      const a = out.active;
      expect(a.durationS).toBeCloseTo(1200, 0);
      expect(a.renderFps).toBeGreaterThan(target - 0.5);
      expect(a.renderFps).toBeLessThanOrEqual(target + 0.1);
      expect(a.frameIntervalMsMedian).toBeCloseTo(1000 / target, 0);
      expect(a.frameIntervalMsP95).toBeLessThanOrEqual(1000 / target + 1);
      expect(a.trackingHz).toBeCloseTo(30, 0);
      expect(a.qualityLevelSeconds['6']).toBeCloseTo(1200, 0);
      // the settings / export time is its own state, never mixed into the active show
      expect(out.covered.durationS).toBeCloseTo(15, 0);
      expect(out.covered.frameIntervalMsMedian).toBeCloseTo(50, 0);
      expect(out.home.durationS).toBeCloseTo(5, 0);
      expect(out.current).toBe('covered');
    });
  }
  it('an interval never spans two states or an idle gap; background time is counted without renders', () => {
    const ps = new PhaseStats(0);
    ps.update(0, 'active', 6, 0);
    ps.render(0, true, 1, true);
    ps.update(10_000, 'background', 6, 0); // 10 s active without a render (e.g. stall) — no interval formed below
    ps.update(70_000, 'active', 6, 0); // 60 s in the background
    ps.render(70_000, true, 1, true);
    ps.gap();
    ps.render(70_500, true, 1, true);
    const out = ps.summary(70_500, 6, 0) as Record<string, any>;
    expect(out.background.durationS).toBe(60);
    expect(out.background.renders).toBe(0);
    expect(out.active.frameIntervalsCounted).toBe(0);
  });
  it('bounded memory: the state record does not grow with show length', () => {
    const ps = new PhaseStats(0);
    const cap = new FrameCap();
    const clock = { t: 0, samples: 0 };
    drive(ps, cap, clock, 'active', 60_000, 60, 30);
    const size1 = JSON.stringify(ps.summary(clock.t, 6, clock.samples)).length;
    drive(ps, cap, clock, 'active', 10 * 60_000, 60, 30);
    expect(ps.acc.active.hist.length).toBe(1001);
    expect(JSON.stringify(ps.summary(clock.t, 6, clock.samples)).length).toBeLessThan(size1 + 40);
  });
});
