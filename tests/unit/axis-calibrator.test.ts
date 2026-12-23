/**
 * Directive 03 §8 — regression matrix for the motion-driven axis calibrator.
 * A simulated viewer reacts to each prompt after a human reaction delay, moves over a given
 * duration, holds still (with jitter). Raw camera coordinates are generated from the PHYSICAL
 * movement, the camera mirror and the frame rotation — independently of the calibrator.
 */
import { describe, expect, it } from 'vitest';
import { AxisCalibrator, type CalState } from '../../src/setup/axis-calibrator';
import { mirrorFromRaw, type RawMotionSample } from '../../src/setup/axis-calibration';
import { estimateEye } from '../../src/tracking/head-estimator';

type Rot = 0 | 90 | 180 | 270;
/** inverse of uprightPoint for normalised coordinates */
function rawFromUpright(u: number, v: number, rot: Rot): { x: number; y: number } {
  switch (rot) {
    case 0: return { x: u, y: v };
    case 90: return { x: v, y: 1 - u };
    case 180: return { x: 1 - u, y: 1 - v };
    case 270: return { x: 1 - v, y: u };
  }
}

interface SimOpts {
  delayMs: number;
  durMs: number;
  fps: number;
  rot: Rot;
  cameraMirrored: boolean;
  placement: 'left' | 'right';
  /** viewer action per prompt (default: correct) */
  script?: Partial<Record<CalState, number>>;
  yawOnly?: boolean;
  dupFrames?: boolean;
  lossAtMs?: [number, number];
  maxMs?: number;
}

/** target lateral viewer position per state (world, + = viewer's RIGHT), in normalised image units */
const CORRECT: Record<CalState, number> = { CENTRE: 0, LEFT: -0.15, RETURN_1: 0, RIGHT: 0.15, RETURN_2: 0, VALIDATE: -0.07, DONE: 0, FAILED: 0 };

function simulate(o: SimOpts) {
  const cal = new AxisCalibrator();
  const aspect = 4 / 3;
  const base = o.placement === 'right' ? 0.62 : 0.38; // off-centre lens → face off-centre in the image
  let pos = 0;
  let from = 0;
  let target = 0;
  let moveStart = Infinity;
  let state: CalState = cal.state;
  let promptAt = 0;
  const step = 1000 / o.fps;
  let rnd = 12345;
  const jitter = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 0.004;
  for (let t = 0; t < (o.maxMs ?? 60000); t += step) {
    if (cal.state !== state) {
      state = cal.state;
      promptAt = t;
      from = pos;
      target = (o.script?.[state] ?? CORRECT[state]);
      moveStart = promptAt + o.delayMs;
    }
    if (state === 'DONE' || state === 'FAILED') break;
    const k = Math.min(1, Math.max(0, (t - moveStart) / o.durMs));
    pos = from + (target - from) * k;
    if (o.lossAtMs && t >= o.lossAtMs[0] && t < o.lossAtMs[1]) {
      cal.faceLost();
      continue;
    }
    // physical → image: un-mirrored front camera shows the viewer's LEFT on the image RIGHT
    const imgX = o.cameraMirrored ? base + pos : base - pos;
    const ex = (o.yawOnly ? base : imgX) + jitter();
    const ipd = o.yawOnly ? 0.1 * Math.cos(Math.min(1.2, Math.abs(pos) * 6)) : 0.1;
    const e = rawFromUpright(ex, 0.45 + jitter(), o.rot);
    const m = rawFromUpright(ex, 0.62, o.rot);
    const f = { frameTs: t, eye: e, mouth: m, aspect, ipd };
    cal.push(f);
    if (o.dupFrames) cal.push(f); // same camera frame seen again by a faster render tick
  }
  return cal.status();
}

const DELAYS = [0, 250, 500, 750, 1000, 1250, 1500, 1600, 2000, 3000];
const DURS = [300, 500, 800, 1200, 2000];
const FPS = [10, 15, 20, 25, 30, 60];
const ROTS: Rot[] = [0, 90, 180, 270];

describe('motion-driven axis calibrator — full regression matrix (4800 cases)', () => {
  it('every valid calibration yields the correct mirror AND rotation; never a confident wrong answer', () => {
    let done = 0;
    let failed = 0;
    const wrong: string[] = [];
    for (const delayMs of DELAYS)
      for (const durMs of DURS)
        for (const fps of FPS)
          for (const rot of ROTS)
            for (const cameraMirrored of [false, true])
              for (const placement of ['left', 'right'] as const) {
                const s = simulate({ delayMs, durMs, fps, rot, cameraMirrored, placement, dupFrames: true });
                if (s.state === 'DONE') {
                  done++;
                  const expectMirror = !cameraMirrored;
                  if (s.result!.mirrorX !== expectMirror || s.result!.rotation !== rot) wrong.push(`${delayMs}/${durMs}/${fps}/${rot}/${cameraMirrored}/${placement}`);
                } else failed++;
              }
    expect(wrong).toEqual([]); // ZERO wrong-direction calibrations
    expect(done + failed).toBe(4800);
    expect(done).toBe(4800); // normal human timing must succeed
  }, 120_000);

  it('the reviewer counterexample timing (1.6 s delay, 0.8 s move, 20 Hz) now calibrates correctly', () => {
    const s = simulate({ delayMs: 1600, durMs: 800, fps: 20, rot: 0, cameraMirrored: false, placement: 'right' });
    expect(s.state).toBe('DONE');
    expect(s.result!.mirrorX).toBe(true);
    // and the OLD method still fails on equivalent data (kept as a guard)
    expect(mirrorFromRaw(([...Array(48)] as unknown[]).map((_, i): RawMotionSample => ({ phase: 'left', x: 0.5 + 0.18 * Math.min(1, Math.max(0, (i / 20 - 1.6) / 0.8)), y: 0.5, aspect: 4 / 3 })).concat(([...Array(48)] as unknown[]).map((_, i): RawMotionSample => ({ phase: 'right', x: 0.68 - 0.36 * Math.min(1, Math.max(0, (i / 20 - 1.6) / 0.8)), y: 0.5, aspect: 4 / 3 }))), 0).mirrorX).toBe(false);
  });
});

describe('robustness cases', () => {
  const base = { delayMs: 500, durMs: 800, fps: 30, rot: 0 as Rot, cameraMirrored: false, placement: 'right' as const };
  it('duplicate camera frames are ignored (render FPS > camera FPS)', () => {
    const cal = new AxisCalibrator();
    const f = { frameTs: 1, eye: { x: 0.5, y: 0.45 }, mouth: { x: 0.5, y: 0.62 }, aspect: 4 / 3, ipd: 0.1 };
    cal.push(f);
    cal.push(f);
    cal.push(f);
    expect(cal.duplicates).toBe(2);
  });
  it('stationary face never completes (timeouts only hint)', () => {
    const s = simulate({ ...base, script: { LEFT: 0, RIGHT: 0, VALIDATE: 0 }, maxMs: 40000 });
    expect(s.state).toBe('LEFT');
    expect(s.hint).toBeTruthy();
  });
  it('moved far enough but not accepted yet: the hint names what is missing, not more movement (review 2026-12-22 W22)', () => {
    const run = (fps: number, wobble: number) => {
      const cal = new AxisCalibrator();
      let t = 0;
      const push = (x: number) => { t += 1000 / fps; return cal.push({ frameTs: t, eye: { x, y: 0.45 }, mouth: { x, y: 0.62 }, aspect: 4 / 3, ipd: 0.1 }); };
      for (let i = 0; i < 200 && cal.state === 'CENTRE'; i++) push(0.5);
      if (cal.state !== 'LEFT') (cal as any).enter('LEFT'); // a slow tracker cannot pass CENTRE either: entered by hand
      (cal as any).baseline ??= { cx: 0.5, cy: 0.45, ipd: 0.1 };
      (cal as any).rotation ??= 0;
      for (let i = 0; i < 12 * fps; i++) push(0.65 + (i % 2 ? wobble : -wobble));
      return cal.status();
    };
    const restless = run(30, 0.02);
    expect(restless).toMatchObject({ state: 'LEFT', progress: 1 });
    expect(restless.hint).toContain('停定');
    expect(restless.hint).not.toContain('未偵測到足夠移動');
    const slow = run(7, 0);
    expect(slow).toMatchObject({ state: 'LEFT', progress: 1 });
    expect(slow.hint).toContain('追蹤太慢');
  });
  it('head turn without translation never completes and shows a hint', () => {
    const s = simulate({ ...base, yawOnly: true, maxMs: 40000 });
    expect(s.state).not.toBe('DONE');
    expect(s.hint).toMatch(/轉頭|移動/);
  });
  it('incorrect direction input (left twice) is rejected', () => {
    const s = simulate({ ...base, script: { RIGHT: -0.15 } });
    expect(s.state).toBe('FAILED');
  });
  it('validation moving the WRONG way is rejected (calibration not saved)', () => {
    const s = simulate({ ...base, script: { VALIDATE: 0.07 } });
    expect(s.state).toBe('FAILED');
    expect(s.result).toBeNull();
  });
  it('overshoot then settle, partial movement, and lost tracking still calibrate correctly', () => {
    expect(simulate({ ...base, script: { LEFT: -0.3, RIGHT: 0.12 } }).result?.mirrorX).toBe(true);
    expect(simulate({ ...base, lossAtMs: [3000, 4500] }).result?.mirrorX).toBe(true);
  });
  it('tiny movements are not accepted (no confident result from noise)', () => {
    const s = simulate({ ...base, script: { LEFT: -0.03, RIGHT: 0.03 }, maxMs: 40000 });
    expect(s.state).not.toBe('DONE');
  });
  it('end-to-end sign convention: after calibration, viewer LEFT ⇒ camera-space X decreases; RIGHT ⇒ increases', () => {
    for (const rot of ROTS)
      for (const cameraMirrored of [false, true]) {
        const s = simulate({ ...base, rot, cameraMirrored });
        expect(s.state).toBe('DONE');
        const cfg = { hfovDeg: 60, ipdM: 0.063, depthScale: 1, mirrorX: s.result!.mirrorX, rotationDeg: s.result!.rotation };
        const face = (pos: number) => {
          const imgX = cameraMirrored ? 0.5 + pos : 0.5 - pos;
          const lms = Array.from({ length: 478 }, () => rawFromUpright(imgX, 0.45, rot));
          lms[468] = rawFromUpright(imgX - 0.04, 0.45, rot);
          lms[473] = rawFromUpright(imgX + 0.04, 0.45, rot);
          return estimateEye(lms, 640, 480, cfg)!.position[0];
        };
        expect(face(-0.1)).toBeLessThan(face(0)); // viewer moved LEFT
        expect(face(0.1)).toBeGreaterThan(face(0)); // viewer moved RIGHT
      }
  });
});
