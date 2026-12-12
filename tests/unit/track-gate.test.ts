/**
 * T1-R11 tracking scheduler (DIRECTIVE_05_SPEC § T1 "R09 – R12"): 60 s simulated clocks.
 * The old rule (`now − last ≥ 1000 / targetHz − 2`) is reproduced to show the systematic drop it caused.
 */
import { describe, expect, it } from 'vitest';
import { FrameIdentity, TrackGate, type FrameProbe } from '../../src/tracking/track-gate';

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
    const ident = new FrameIdentity();
    let inferences = 0;
    const seen = new Set<number>();
    for (let i = 0; i < 120; i++) {
      const now = 50 + i * (1000 / 30) + (i % 2 ? 2 : -2);
      const frame = Math.floor(Math.min(now / 1000, freezeS) * fps); // decoded frame counter of the video element
      const id = ident.next({ counter: frame, mediaTime: frame / fps, content: () => frame + 1 });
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
  it('camera stops after 2 s (timer from 50 ms, frames 0 – 30): 31 distinct frames → 31 inferences (no inference on the frozen frame)', () => {
    const r = fallback(15, 2);
    expect(r.inferences).toBe(r.distinct);
    expect(r.distinct).toBe(31);
  });
  it('camera restart (counter back to 0) is a new timeline: accepted at once', () => {
    const g = new TrackGate();
    expect(g.accept(1000, 30, 33.3, 500)).toBe(true);
    expect(g.accept(1040, 30, 33.3, 500)).toBe(false);
    expect(g.accept(1080, 30, 33.3, 0)).toBe(true);
    expect(g.accept(1120, 30, 33.3, 1)).toBe(true);
  });
});

describe('R16 timer-fallback frame identity reliability (15 fps camera, 30 Hz timer ± 2 ms, 4 s, no rVFC)', () => {
  type Scn = { counter?: (f: number, t: number) => number | undefined; time?: (f: number, t: number) => number; content?: boolean; freezeS?: number };
  /** the pre-R16 identity, reproduced: any finite counter wins */
  const oldId = (p: FrameProbe) => (p.counter !== undefined && Number.isFinite(p.counter) ? p.counter : p.mediaTime);
  function run(sc: Scn, useOld = false) {
    const g = new TrackGate();
    const ident = new FrameIdentity();
    const seen = new Set<number>();
    let inferences = 0;
    let twice = 0;
    let stallAt: number | null = null;
    const sources: string[] = [];
    for (let i = 0; i < 120; i++) {
      const now = 50 + i * (1000 / 30) + (i % 2 ? 2 : -2);
      const f = Math.floor(Math.min(now / 1000, sc.freezeS ?? Infinity) * 15); // the picture shown
      const probe: FrameProbe = { counter: sc.counter ? sc.counter(f, now) : f, mediaTime: sc.time ? sc.time(f, now) : f / 15, content: sc.content === false ? undefined : () => 7919 * (f + 1) };
      const id = useOld ? oldId(probe) : ident.next(probe).id;
      if (!useOld) sources.push(ident.source);
      if (!useOld && stallAt === null && ident.stalls > 0) stallAt = now;
      if (g.accept(now, 30, 1000 / 30, id)) {
        inferences++;
        if (seen.has(f)) twice++;
        seen.add(f);
      }
    }
    return { inferences, distinct: seen.size, twice, stallAt, ident, sources };
  }
  const stuck0 = () => 0;
  it('old identity reproduced: counter stuck at 0 with currentTime advancing → 1 inference in 4 s (tracking stops)', () => {
    expect(run({ counter: stuck0 }, true).inferences).toBe(1);
  });
  it('A: counter advances → every distinct picture once (61 in this window: frames 0 – 60), source frames, no transition', () => {
    const r = run({});
    expect(r.distinct).toBe(61);
    expect(r.inferences).toBe(61);
    expect(r.twice).toBe(0);
    expect(r.ident.source).toBe('frames');
    expect(r.ident.transitions).toBe(0);
  });
  it('B: no counter, currentTime advances (content available) → every distinct picture once (61) on the content signature', () => {
    const r = run({ counter: () => undefined });
    expect(r.inferences).toBe(61);
    expect(r.twice).toBe(0);
    expect(r.ident.source).toBe('content');
  });
  it('C: counter stuck at 0, currentTime advances → stall detected ≤ 250 ms after the first frame, ≥ 54 inferences, no frame twice', () => {
    const r = run({ counter: stuck0 });
    expect(r.inferences).toBeGreaterThanOrEqual(54);
    expect(r.twice).toBe(0);
    expect(r.stallAt! - 50).toBeLessThanOrEqual(250);
    expect(r.ident.stalls).toBe(1);
    expect(r.ident.source).toBe('content');
  });
  it('D: counter and currentTime frozen, picture frozen → 1', () => {
    expect(run({ counter: stuck0, time: () => 0, freezeS: 0 }).inferences).toBe(1);
  });
  it('frozen camera at 2 s, currentTime still advancing → no inference on the frozen picture (31 / 31)', () => {
    const r = run({ counter: (f) => f, time: (_f, now) => now / 1000, freezeS: 2 });
    expect(r.inferences).toBe(31);
    expect(r.twice).toBe(0);
  });
  it('not every timer tick: content unchanged → no inference even though currentTime moves every tick', () => {
    const r = run({ counter: stuck0, time: (_f, now) => now / 1000 });
    expect(r.inferences).toBeLessThanOrEqual(60); // 120 ticks, 60 pictures
    expect(r.twice).toBe(0);
  });
  it('counter recovery: stuck from 1 s to 2 s, then advancing → back on frames, ≥ 54, no frame twice; transitions counted', () => {
    const r = run({ counter: (f, now) => (now >= 1000 && now < 2000 ? 15 : f) });
    expect(r.inferences).toBeGreaterThanOrEqual(54);
    expect(r.twice).toBe(0);
    expect(r.ident.source).toBe('frames');
    expect(r.ident.stalls).toBe(1);
    expect(r.ident.transitions).toBe(2); // frames → content → frames
  });
  it('counter reset to 0 (camera restart) → a new frame at once; loop restart resets the identity', () => {
    const id = new FrameIdentity();
    const a = id.next({ counter: 500, mediaTime: 10, content: () => 1 }).id;
    expect(id.next({ counter: 500, mediaTime: 10, content: () => 1 }).id).toBe(a);
    expect(id.next({ counter: 0, mediaTime: 0, content: () => 2 }).id).not.toBe(a);
    id.reset();
    expect(id.source).toBe('none');
    expect(id.transitions).toBe(0);
    expect(id.stalls).toBe(0);
  });
  it('no content signature possible and counter stalled → mediaTime (limitation, reported); nothing at all → none (wall clock)', () => {
    const r = run({ counter: stuck0, content: false });
    expect(r.ident.source).toBe('mediaTime');
    expect(r.inferences).toBeGreaterThanOrEqual(54);
    const n = new FrameIdentity();
    const x = n.next({}).id;
    expect(n.source).toBe('none');
    expect(n.next({}).id).not.toBe(x);
  });
  it('recorded figures (not an extra acceptance)', () => {
    const fmt = (n: string, r: ReturnType<typeof run>) => `${n} ${r.inferences}/${r.distinct} twice ${r.twice} source ${r.ident.source} stalls ${r.ident.stalls} transitions ${r.ident.transitions}${r.stallAt !== null ? ` stall@${Math.round(r.stallAt - 50)}ms` : ''}`;
    console.info(`R16 old-C ${run({ counter: stuck0 }, true).inferences} · ${[fmt('A', run({})), fmt('B', run({ counter: () => undefined })), fmt('C', run({ counter: stuck0 })), fmt('D', run({ counter: stuck0, time: () => 0, freezeS: 0 })), fmt('frozen@2s', run({ counter: (f) => f, time: (_f, now) => now / 1000, freezeS: 2 })), fmt('recovery', run({ counter: (f, now) => (now >= 1000 && now < 2000 ? 15 : f) })), fmt('noContent', run({ counter: stuck0, content: false }))].join(' · ')}`);
  });
});
