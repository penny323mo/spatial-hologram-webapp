/** Directive 04.2 WP-05 — Signature 3D Performance timeline (stage units of the character height U). */
import { describe, expect, it } from 'vitest';
import { PERF_SPHERE_RADIUS, PERFORMANCE_BEATS, PERFORMANCE_DURATION, performanceState } from '../../src/scenes/performance';

const T = (dt = 1 / 60) => Array.from({ length: Math.round(PERFORMANCE_DURATION / dt) + 1 }, (_, i) => i * dt);

describe('WP-05 performance timeline', () => {
  // (replay identity of the rendered character is an e2e test: perceptual-tests.spec.ts)
  it('lasts 20–30 s and has the nine scripted beats in order', () => {
    expect(PERFORMANCE_DURATION).toBeGreaterThanOrEqual(20);
    expect(PERFORMANCE_DURATION).toBeLessThanOrEqual(30);
    expect(PERFORMANCE_BEATS).toHaveLength(9);
    expect(PERFORMANCE_BEATS.map((b) => b.t)).toEqual([...PERFORMANCE_BEATS.map((b) => b.t)].sort((a, b) => a - b));
  });
  it('the character really moves on the stage: steps ≥ 0.15 U toward the viewer and returns to the origin', () => {
    expect(performanceState(18).root[2]).toBeGreaterThan(0.15);
    expect(performanceState(0).root).toEqual([0, 0, 0]);
    expect(performanceState(PERFORMANCE_DURATION).root[2]).toBeCloseTo(0, 6);
  });
  it('turns from the side (profile) to the front, and waves while facing the viewer', () => {
    const yaws = T().filter((t) => t >= 6 && t < 9).map((t) => performanceState(t).yaw);
    expect(Math.min(...yaws)).toBeLessThan(-1.2); // profile
    expect(performanceState(8.95).yaw).toBeCloseTo(0, 2); // front
    expect(performanceState(4.5)).toMatchObject({ motion: 'Wave', yaw: 0 });
    expect(performanceState(10).motion).toBe('Reach');
  });
  it('is continuous: per 1/60 s the root moves < 0.02 U, the yaw < 0.08 rad, the visible sphere < 0.06 U', () => {
    const ts = T();
    for (let i = 1; i < ts.length; i++) {
      const a = performanceState(ts[i - 1]);
      const b = performanceState(ts[i]);
      expect(Math.hypot(b.root[0] - a.root[0], b.root[2] - a.root[2])).toBeLessThan(0.02);
      expect(Math.abs(b.yaw - a.yaw)).toBeLessThan(0.08);
      if (a.sphere && b.sphere) expect(Math.hypot(b.sphere[0] - a.sphere[0], b.sphere[1] - a.sphere[1], b.sphere[2] - a.sphere[2]), `t=${ts[i].toFixed(2)}`).toBeLessThan(0.06);
    }
  });
  it('the sphere passes BEHIND the body, IN FRONT of the extended arm, behind the forearm, and lands on the stage', () => {
    const s = (t: number) => performanceState(t).sphere!;
    expect(performanceState(10).sphere).toBeNull();
    expect(s(10.5)[2]).toBeLessThan(-0.3); // behind the back
    expect(Math.abs(s(10.5)[0])).toBeLessThan(0.1);
    // reaching right hand ≈ (−0.18, 0.70, 0.27) U: in front of it, then under / behind the forearm
    expect(s(12.5)[2]).toBeGreaterThan(0.27 + PERF_SPHERE_RADIUS);
    expect(s(12.5)[0]).toBeLessThan(0); // on the reaching (right) arm's side
    expect(s(14.2)[2]).toBeGreaterThan(0.05);
    expect(s(14.2)[2]).toBeLessThan(0.25);
    expect(s(14.2)[0]).toBeLessThan(-0.1);
    // the pixel-level front/behind check is tests/e2e/perceptual-tests.spec.ts
    const land = s(24);
    expect(land[1] - PERF_SPHERE_RADIUS).toBeGreaterThan(0); // resting ON the stage, not through it
    expect(land[1] - PERF_SPHERE_RADIUS).toBeLessThan(0.03);
  });
  it('the sphere never goes through the floor', () => {
    for (const t of T()) {
      const sp = performanceState(t).sphere;
      if (sp) expect(sp[1] - PERF_SPHERE_RADIUS).toBeGreaterThanOrEqual(0);
    }
  });
});
