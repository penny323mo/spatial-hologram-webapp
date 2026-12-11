/** Directive 04.2A WP-01 — butterfly flight: smooth, non-periodic, deep, avoids obstacles, lands, flees. */
import { describe, expect, it } from 'vitest';
import { createFlight, scare, stepFlight, type FlightState, type FlightWorld, type V3 } from '../../src/world/flight';

const world = (perches: FlightWorld['perches'] = [{ id: 'flower-1', pos: [0.4, 0.3, 0.5] }, { id: 'post-cap', pos: [-0.5, 0.6, -0.6] }, { id: 'flower-2', pos: [-0.3, 0.25, 0.6] }]): FlightWorld => ({
  min: [-0.85, 0.08, -1.2],
  max: [0.85, 1.35, 0.85],
  // the character (a capsule at the stage centre) and a post
  obstacles: [{ x: 0, z: 0, y0: 0, y1: 1, r: 0.16 }, { x: -0.5, z: -0.6, y0: -0.3, y1: 0.55, r: 0.04 }],
  perches,
});

function run(s: FlightState, w: FlightWorld, seconds: number, dt = 1 / 60, each?: (s: FlightState, i: number) => void) {
  for (let i = 0; i < seconds / dt; i++) {
    stepFlight(s, w, dt);
    each?.(s, i);
  }
}

describe('butterfly flight', () => {
  it('is smooth: per-frame position step ≤ max speed·dt and no velocity jump beyond max accel', () => {
    const w = world();
    const s = createFlight(1, [0, 0.6, -0.8]);
    let prevP: V3 = [...s.pos];
    let prevV: V3 = [...s.vel];
    let worstStep = 0;
    let worstDv = 0;
    run(s, w, 60, 1 / 60, (st) => {
      if (st.mode !== 'landed' && st.modeT > 0.05) {
        worstStep = Math.max(worstStep, Math.hypot(st.pos[0] - prevP[0], st.pos[1] - prevP[1], st.pos[2] - prevP[2]));
        worstDv = Math.max(worstDv, Math.hypot(st.vel[0] - prevV[0], st.vel[1] - prevV[1], st.vel[2] - prevV[2]));
      }
      prevP = [...st.pos];
      prevV = [...st.vel];
    });
    expect(worstStep).toBeLessThan((1.1 * 1.25) / 60 + 1e-6); // ≤ flee max speed · dt
    expect(worstDv).toBeLessThan((2.2 * 2) / 60 + 1e-6);
  });

  it('travels in depth: background (behind the fold) AND foreground (near the viewer) within 40 s', () => {
    const s = createFlight(2, [0, 0.6, -0.8]);
    let minZ = Infinity, maxZ = -Infinity;
    run(s, world(), 40, 1 / 60, (st) => { minZ = Math.min(minZ, st.pos[2]); maxZ = Math.max(maxZ, st.pos[2]); });
    expect(minZ).toBeLessThan(-0.6);
    expect(maxZ).toBeGreaterThan(0.35);
  });

  it('is not periodic and not synchronised: two insects never share a path; one path never repeats', () => {
    const a = createFlight(3, [0, 0.6, -0.8]);
    const b = createFlight(4, [0, 0.6, -0.8]);
    const w = world();
    const pa: V3[] = [];
    const pb: V3[] = [];
    run(a, w, 30, 1 / 60, (st) => pa.push([...st.pos]));
    run(b, w, 30, 1 / 60, (st) => pb.push([...st.pos]));
    const meanDist = pa.reduce((m, p, i) => m + Math.hypot(p[0] - pb[i][0], p[1] - pb[i][1], p[2] - pb[i][2]), 0) / pa.length;
    expect(meanDist).toBeGreaterThan(0.2);
    expect(a.flapHz).not.toBeCloseTo(b.flapHz, 3);
    // autocorrelation: no lag between 2 and 12 s brings the path back onto itself
    for (let lag = 120; lag <= 720; lag += 30) {
      let d = 0;
      for (let i = 0; i + lag < pa.length; i++) d += Math.hypot(pa[i][0] - pa[i + lag][0], pa[i][1] - pa[i + lag][1], pa[i][2] - pa[i + lag][2]);
      expect(d / (pa.length - lag), `lag ${lag / 60}s`).toBeGreaterThan(0.12);
    }
  });

  it('flies around the character and posts: never inside an obstacle (+ body clearance)', () => {
    const w = world([]);
    for (let seed = 10; seed < 16; seed++) {
      const s = createFlight(seed, [0.6, 0.6, -0.9]);
      let worst = Infinity;
      run(s, w, 40, 1 / 60, (st) => {
        for (const c of w.obstacles) {
          const y = Math.min(c.y1, Math.max(c.y0, st.pos[1]));
          worst = Math.min(worst, Math.hypot(st.pos[0] - c.x, st.pos[1] - y, st.pos[2] - c.z) - c.r);
        }
      });
      expect(worst, `seed ${seed}`).toBeGreaterThan(0.02);
    }
  });

  it('stays in the flight volume and above its floor', () => {
    const w = world();
    const s = createFlight(5, [0, 0.6, -0.8]);
    run(s, w, 60, 1 / 60, (st) => {
      expect(st.pos[1]).toBeGreaterThanOrEqual(w.min[1] - 1e-9);
      for (let i = 0; i < 3; i++) {
        expect(st.pos[i]).toBeGreaterThan(w.min[i] - 0.1);
        expect(st.pos[i]).toBeLessThan(w.max[i] + 0.1);
      }
    });
  });

  it('lands on perches (including a moving one), rests with slow wing motion, then takes off', () => {
    const finger = { id: 'finger', pos: [0.25, 0.7, 0.3] as V3 };
    const w = world([finger]);
    const s = createFlight(6, [0, 0.6, -0.8]);
    let landedAt = -1;
    let followErr = 0;
    let tookOff = false;
    run(s, w, 90, 1 / 60, (st, i) => {
      finger.pos = [0.25 + 0.05 * Math.sin(i / 60), 0.7, 0.3]; // the hand moves
      if (st.mode === 'landed') {
        if (landedAt < 0) landedAt = i;
        followErr = Math.max(followErr, Math.hypot(st.pos[0] - finger.pos[0], st.pos[1] - finger.pos[1], st.pos[2] - finger.pos[2]));
      } else if (landedAt >= 0 && !tookOff) tookOff = true;
    });
    expect(landedAt).toBeGreaterThan(0);
    expect(followErr).toBeLessThan(0.06); // rides the moving fingertip (updated before it moves again)
    expect(tookOff).toBe(true);
  });

  it('a tap makes a landed butterfly flee upward and later choose a DIFFERENT perch', () => {
    const w = world();
    const s = createFlight(7, [0.4, 0.3, 0.5]);
    s.mode = 'landed';
    s.perch = 'flower-1';
    s.modeT = 0;
    stepFlight(s, w, 1 / 60);
    scare(s, w, [0.4, 0.3, 0.9]);
    expect(s.mode).toBe('flee');
    const y0 = s.pos[1];
    run(s, w, 0.8);
    expect(s.pos[1]).toBeGreaterThan(y0 + 0.15);
    let next: string | null = null;
    run(s, w, 60, 1 / 60, (st) => { if (st.mode === 'landed' && !next) next = st.perch; });
    expect(next).not.toBeNull();
    expect(next).not.toBe('flower-1');
  });

  it('is deterministic (replay identical)', () => {
    const a = createFlight(8, [0, 0.6, -0.8]);
    const b = createFlight(8, [0, 0.6, -0.8]);
    run(a, world(), 20);
    run(b, world(), 20);
    expect(a.pos).toEqual(b.pos);
    expect(a.wing).toEqual(b.wing);
  });
});
