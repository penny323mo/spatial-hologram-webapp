/** Upgrade U2 (docs/UPGRADE_U2_SPEC.md): the light stage stands on the real glass; where a finger turns the character. */
import { describe, expect, it } from 'vitest';
import { defaultCalibration } from '../../src/calibration/calibration';
import { computeLayout } from '../../src/core/geometry/layout';
import type { Vec3 } from '../../src/core/math/vec3';
import { turnZone } from '../../src/ui/turn-zone';
import { lightStageQuads } from '../../src/world/light-stage';

const layout = (mode: 'dual' | 'single', w: number, h: number, hinge = 110) =>
  computeLayout({ ...defaultCalibration('iphone-duo-inner'), displayMode: mode }, { viewportW: w, viewportH: h, segments: [], estimatedFoldY: h / 2, hingeAngleDeg: hinge });
const U = 0.07;
const near = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const has = (pts: Vec3[], q: Vec3) => pts.some((p) => near(p, q) < 1e-9);

describe('light stage geometry', () => {
  for (const hinge of [90, 110, 135]) {
    it(`folded at ${hinge}°: the wall is the upper glass, the floor is the lower glass`, () => {
      const L = layout('dual', 669, 951, hinge);
      const q = lightStageQuads(L, U);
      for (const c of ['pa', 'pb', 'pc'] as const) {
        expect(has(q.wall.p, L.dual!.upper[c]), `upper ${c}`).toBe(true);
        expect(has(q.floor.p, L.dual!.lower[c]), `lower ${c}`).toBe(true);
      }
    });
  }
  it('both surfaces measure from the crease: 0 at the crease, real metres away from it, the same sideways origin', () => {
    const L = layout('dual', 669, 951);
    const q = lightStageQuads(L, U);
    for (const s of [q.wall, q.floor]) {
      const t = s.c.map((c) => c[1]).sort((a, b) => a - b);
      expect(t[0]).toBeCloseTo(0, 9);
      expect(t[1]).toBeCloseTo(0, 9);
      for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) // the pattern is not stretched
        expect(Math.hypot(s.c[i][0] - s.c[j][0], s.c[i][1] - s.c[j][1])).toBeCloseTo(near(s.p[i], s.p[j]), 9);
      s.p.forEach((p, i) => expect(s.c[i][0]).toBeCloseTo(p[0] - L.stageAnchor[0], 9));
    }
  });
  it('the ring lies around the character and wholly on the lower glass', () => {
    const L = layout('dual', 669, 951);
    const q = lightStageQuads(L, U);
    const t = q.floor.c.map((c) => c[1]), depth = Math.max(...t);
    expect(q.ringT - q.ringR).toBeGreaterThan(0);
    expect(q.ringT + q.ringR).toBeLessThan(depth);
    expect(q.ringR).toBeGreaterThan(U * 0.25);
  });
  it('one upright screen: the floor runs on towards the viewer, the wall stands behind the character', () => {
    const L = layout('single', 393, 852);
    const q = lightStageQuads(L, U);
    const A = L.stageAnchor, z = q.floor.p.map((p) => p[2]);
    for (const p of q.floor.p) expect(p[1]).toBeCloseTo(A[1], 9);
    expect(Math.min(...z)).toBeLessThan(A[2] - U * 0.5);
    expect(Math.max(...z)).toBeGreaterThan(0);
    for (const p of q.wall.p) expect(p[2]).toBeCloseTo(Math.min(...z), 9);
    expect(Math.max(...q.wall.p.map((p) => p[1]))).toBeGreaterThan(L.viewportM.h);
    expect(q.ringT - q.ringR).toBeGreaterThan(0);
  });
});

describe('where a finger turns the character', () => {
  it('folded: everywhere below the crease, nowhere above it', () => {
    const L = layout('dual', 669, 951);
    const y = L.dual ? L.planes[1].rect.y : 0;
    expect(turnZone(L, y + 1)).toBe(true);
    expect(turnZone(L, 950)).toBe(true);
    expect(turnZone(L, y - 1)).toBe(false);
  });
  it('one upright screen: the lower half', () => {
    const L = layout('single', 393, 852);
    expect(turnZone(L, 600)).toBe(true);
    expect(turnZone(L, 300)).toBe(false);
  });
});
