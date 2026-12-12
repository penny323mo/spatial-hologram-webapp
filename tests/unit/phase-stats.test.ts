import { describe, expect, it } from 'vitest';
import { PhaseStats, type PhaseId } from '../../src/diagnostics/telemetry';
import { FrameCap } from '../../src/perf/frame-cap';

/** drive PhaseStats like the app does: one update per 60 Hz rAF, renders through the frame cap */
function drive(ps: PhaseStats, cap: FrameCap, clock: { t: number; samples: number }, phase: PhaseId, ms: number, fps: number, trackHz: number, quality = 6, target = fps) {
  const end = clock.t + ms;
  let nextSample = clock.t;
  for (; clock.t < end; clock.t += 1000 / 60) {
    while (trackHz && nextSample <= clock.t) { clock.samples++; nextSample += 1000 / trackHz; }
    ps.update(clock.t, phase, quality, clock.samples, target);
    if (phase !== 'background' && cap.shouldRender(clock.t, 1000 / fps, 1000 / 60)) ps.render(clock.t, true, 4, true);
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

describe('T1-A-R07 statistics per target FPS in one session', () => {
  it('30 → 60 → 30 fps (settings, background between): each group independent and correct; whole-session kept', () => {
    const clock = { t: 0, samples: 0 };
    const ps = new PhaseStats(0);
    const cap = new FrameCap();
    drive(ps, cap, clock, 'active', 20 * 60_000, 30, 30);
    drive(ps, cap, clock, 'covered', 30_000, 20, 30, 6, 30); // settings: switch to 60
    drive(ps, cap, clock, 'active', 20 * 60_000, 60, 30);
    drive(ps, cap, clock, 'background', 60_000, 60, 0, 6, 60);
    drive(ps, cap, clock, 'active', 10 * 60_000, 30, 15); // back to 30, tracking 15 Hz this stretch
    drive(ps, cap, clock, 'paused', 60_000, 30, 30);
    const out = ps.summary(clock.t, 6, clock.samples) as Record<string, any>;
    const g30 = out.byTargetFps['30'];
    const g60 = out.byTargetFps['60'];
    expect(g30.targetFps).toBe(30);
    expect(g30.active.durationS).toBeCloseTo(1800, 0);
    expect(g30.active.renderFps).toBeGreaterThan(29.5);
    expect(g30.active.renderFps).toBeLessThanOrEqual(30.1);
    expect(g30.active.frameIntervalMsMedian).toBeCloseTo(33.3, 0);
    expect(g30.active.trackingHz).toBeCloseTo((20 * 60 * 30 + 10 * 60 * 15) / 1800, 0); // 25 Hz over both 30 fps stretches
    expect(g60.active.durationS).toBeCloseTo(1200, 0);
    expect(g60.active.renderFps).toBeGreaterThan(59.5);
    expect(g60.active.renderFps).toBeLessThanOrEqual(60.1);
    expect(g60.active.frameIntervalMsMedian).toBeCloseTo(16.7, 0);
    expect(g60.active.frameIntervalMsP95).toBeLessThanOrEqual(17.7);
    expect(g60.active.trackingHz).toBeCloseTo(30, 0);
    expect(g30.paused.durationS).toBeCloseTo(60, 0);
    expect(g60.paused).toBeUndefined();
    // settings + background never inside any FPS group; the whole-session history is kept
    expect(out.covered.durationS).toBeCloseTo(30, 0);
    expect(out.background.durationS).toBeCloseTo(60, 0);
    expect(out.background.renders).toBe(0);
    expect(out.active.durationS).toBeCloseTo(3000, 0);
    expect(out.targetFps).toBe(30);
  });
});
