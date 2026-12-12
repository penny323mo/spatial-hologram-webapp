/**
 * T1-R11 tracking scheduler (DIRECTIVE_05_SPEC § T1 "R09 – R12"): 60 s simulated clocks.
 * The old rule (`now − last ≥ 1000 / targetHz − 2`) is reproduced to show the systematic drop it caused.
 */
import { describe, expect, it } from 'vitest';
import { TrackGate, videoFrameId } from '../../src/tracking/track-gate';

/** frame times (ms) of a camera at `fps` over `sec`, callback jitter alternating ±jitterMs */
const frames = (fps: number, sec: number, jitterMs = 0) => Array.from({ length: Math.floor(fps * sec) }, (_, i) => (i * 1000) / fps + (jitterMs ? (i % 2 ? jitterMs : -jitterMs) : 0) + 50);

function oldRule(ts: number[], targetHz: number) {
  let last = -Infinity;
  let n = 0;
  for (const t of ts)
    if (t - last >= 1000 / targetHz - 2) {
      last = t;
      n++;
    }
  return n;
}
function gate(ts: number[], targetHz: number | ((t: number) => number), periodMs: number) {
  const g = new TrackGate();
  const hits: number[] = [];
  for (const t of ts) if (g.accept(t, typeof targetHz === 'number' ? targetHz : targetHz(t), periodMs)) hits.push(t);
  return hits;
}

describe('R11 scheduler — 60 s, camera fps vs target rate', () => {
  const cases: [string, number, number, number, number, number][] = [
    // name, camera fps, jitter ±ms, target Hz, old rate (reproduced), expected new rate
    ['30 fps camera, target 20 Hz', 30, 0, 20, 15, 20],
    ['24 fps camera, target 20 Hz', 24, 0, 20, 12, 20],
    ['30 fps camera ±2 ms callback jitter, target 30 Hz', 30, 2, 30, 15, 30],
    ['30 fps camera, target 30 Hz', 30, 0, 30, 30, 30],
    ['24 fps camera, target 30 Hz', 24, 0, 30, 24, 24],
    ['30 fps camera ±2 ms, target 15 Hz', 30, 2, 15, 15, 15],
  ];
  for (const [name, fps, jit, hz, oldHz, newHz] of cases)
    it(`${name}: old ${oldHz} Hz → ${newHz} Hz`, () => {
      const ts = frames(fps, 60, jit);
      expect(oldRule(ts, hz) / 60).toBeCloseTo(oldHz, 0);
      const hits = gate(ts, hz, 1000 / fps);
      expect(Math.abs(hits.length / 60 - newHz)).toBeLessThanOrEqual(0.1);
      // never more than one result per frame, never above the target
      expect(new Set(hits).size).toBe(hits.length);
      expect(hits.length / 60).toBeLessThanOrEqual(hz + 0.05);
    });

  it('the same camera frame delivered twice is processed once', () => {
    const g = new TrackGate();
    expect(g.accept(1000, 30, 33.3)).toBe(true);
    expect(g.accept(1000, 30, 33.3)).toBe(false);
    expect(g.accept(999, 30, 33.3)).toBe(false);
    expect(g.accept(1033.3, 30, 33.3)).toBe(true);
  });

  it('a stall (camera paused 2 s) gives no catch-up burst', () => {
    const ts = [...frames(30, 1), ...frames(30, 1).map((t) => t + 3000)];
    const hits = gate(ts, 30, 1000 / 30);
    const after = hits.filter((t) => t >= 3000);
    for (let i = 1; i < after.length; i++) expect(after[i] - after[i - 1]).toBeGreaterThan(30);
  });

  it('adaptive rate 30 → 20 → 30 Hz: the new rate holds within the next second, both ways', () => {
    const ts = frames(30, 9);
    const hz = (t: number) => (t >= 3000 && t < 6000 ? 20 : 30);
    const hits = gate(ts, hz, 1000 / 30);
    const rate = (a: number, b: number) => hits.filter((t) => t >= a && t < b).length / ((b - a) / 1000);
    expect(rate(1000, 3000)).toBeCloseTo(30, 0);
    expect(rate(4000, 6000)).toBeCloseTo(20, 0);
    expect(rate(7000, 9000)).toBeCloseTo(30, 0);
  });
});

describe('R14 rate transitions: an upshift processes the next available camera frame', () => {
  const cam = frames(30, 3); // 30 fps, frames at 50 + k·33.3 ms
  function firstAfterSwitch(lowHz: number) {
    const g = new TrackGate();
    let last = -1;
    let switched = false;
    for (const t of cam) {
      const hz = switched ? 30 : lowHz;
      if (g.accept(t, hz, 1000 / 30)) {
        if (switched) return t - last;
        last = t;
        if (t > 1000) switched = true; // a low-rate frame was just processed, then 30 Hz is requested
      }
    }
    return NaN;
  }
  it('15 → 30 Hz: next processed frame one camera period later (was 66.7 ms)', () => expect(firstAfterSwitch(15)).toBeLessThanOrEqual(33.4));
  it('5 → 30 Hz: next processed frame one camera period later (was 200 ms)', () => expect(firstAfterSwitch(5)).toBeLessThanOrEqual(33.4));
  it('request mid-gap (5 Hz, 30 Hz asked 120 ms after the last frame): the very next camera frame', () => {
    const g = new TrackGate();
    const hits: number[] = [];
    for (const t of cam) if (g.accept(t, t < 1170 ? 5 : 30, 1000 / 30)) hits.push(t);
    const i = hits.findIndex((t) => t >= 1170);
    expect(hits[i]).toBeLessThanOrEqual(1170 + 33.4);
    // no burst: never two processed frames closer than half a camera period
    for (let k = 1; k < hits.length; k++) expect(hits[k] - hits[k - 1]).toBeGreaterThan(16.6);
  });
  it('downshift 30 → 15 Hz waits for the new budget; duplicates still refused', () => {
    const g = new TrackGate();
    expect(g.accept(50, 30, 33.3)).toBe(true);
    expect(g.accept(83.3, 15, 33.3)).toBe(true); // already due under the old budget
    expect(g.accept(116.7, 15, 33.3)).toBe(false);
    expect(g.accept(150, 15, 33.3)).toBe(true);
    expect(g.accept(150, 30, 33.3)).toBe(false);
  });
});

describe('R15 duplicate frames without requestVideoFrameCallback (timer fallback)', () => {
  /** 4 s: a 30 Hz timer (±2 ms) polls a camera that delivers `fps` frames; optional freeze after `freezeS` */
  function fallback(fps: number, freezeS = Infinity, useIdentity = true) {
    const g = new TrackGate();
    let inferences = 0;
    const seen = new Set<number>();
    for (let i = 0; i < 120; i++) {
      const now = 50 + i * (1000 / 30) + (i % 2 ? 2 : -2);
      const frame = Math.floor(Math.min(now / 1000, freezeS) * fps); // decoded frame counter of the video element
      const id = videoFrameId({ getVideoPlaybackQuality: () => ({ totalVideoFrames: frame }), currentTime: frame / fps });
      if (g.accept(now, 30, 1000 / 30, useIdentity ? id.id : undefined)) {
        inferences++;
        seen.add(frame);
      }
    }
    return { inferences, distinct: seen.size };
  }
  it('old behaviour reproduced: wall-clock stamps → 120 inferences for 60 frames', () => {
    expect(fallback(15, Infinity, false).inferences).toBe(120);
  });
  it('15 fps camera + 30 Hz timer, 4 s: 60 frames → 60 inferences', () => {
    const r = fallback(15);
    expect(r.inferences).toBe(r.distinct);
    expect(r.inferences).toBeGreaterThanOrEqual(59);
  });
  it('camera stops after 2 s: 61 → 61 (no inference on the frozen frame)', () => {
    const r = fallback(15, 2);
    expect(r.inferences).toBe(r.distinct);
    expect(r.distinct).toBeLessThanOrEqual(31);
  });
  it('camera restart (counter back to 0) is a new timeline: accepted at once', () => {
    const g = new TrackGate();
    expect(g.accept(1000, 30, 33.3, 500)).toBe(true);
    expect(g.accept(1040, 30, 33.3, 500)).toBe(false);
    expect(g.accept(1080, 30, 33.3, 0)).toBe(true);
    expect(g.accept(1120, 30, 33.3, 1)).toBe(true);
  });
  it('identity source: playback quality counter, else currentTime, else none (wall clock; reported)', () => {
    expect(videoFrameId({ getVideoPlaybackQuality: () => ({ totalVideoFrames: 7 }), currentTime: 1 })).toEqual({ id: 7, source: 'frames' });
    expect(videoFrameId({ currentTime: 1.25 })).toEqual({ id: 1.25, source: 'mediaTime' });
    expect(videoFrameId({})).toEqual({ id: undefined, source: 'none' });
  });
});
