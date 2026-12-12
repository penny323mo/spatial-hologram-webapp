/**
 * T1-R11 tracking scheduler (DIRECTIVE_05_SPEC § T1 "R09 – R12"): 60 s simulated clocks.
 * The old rule (`now − last ≥ 1000 / targetHz − 2`) is reproduced to show the systematic drop it caused.
 */
import { describe, expect, it } from 'vitest';
import { TrackGate } from '../../src/tracking/track-gate';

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
