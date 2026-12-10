import { describe, expect, it } from 'vitest';
import { generalizedPerspective, projectToNdc, projectToScreenUV, screenBasis } from '../../src/core/math/kooima';
import { buildDualPlane, upperDirection, upperLocalToWorld } from '../../src/core/geometry/device-geometry';
import { type Vec3, add, lerp3, scale, sub } from '../../src/core/math/vec3';

const near = 0.01;
const far = 10;
const layout = (hingeAngleDeg: number, hingeGapM = 0) => ({
  hingeAngleDeg,
  widthM: 0.111,
  upperHeightM: 0.079,
  lowerDepthM: 0.079,
  hingeGapM,
});

describe('generalizedPerspective — single screen', () => {
  const screen = { pa: [-0.1, -0.05, 0] as Vec3, pb: [0.1, -0.05, 0] as Vec3, pc: [-0.1, 0.05, 0] as Vec3 };

  it('reduces to a symmetric frustum for a centred eye', () => {
    const r = generalizedPerspective(screen, [0, 0, 0.5], near, far);
    expect(r.left).toBeCloseTo(-r.right, 12);
    expect(r.bottom).toBeCloseTo(-r.top, 12);
    expect(r.right).toBeCloseTo((0.1 * near) / 0.5, 12);
    expect(r.eyeDistance).toBeCloseTo(0.5, 12);
  });

  it('produces an asymmetric frustum for an off-axis eye', () => {
    const r = generalizedPerspective(screen, [0.08, 0.03, 0.4], near, far);
    expect(r.left).toBeCloseTo(((-0.1 - 0.08) * near) / 0.4, 12);
    expect(r.right).toBeCloseTo(((0.1 - 0.08) * near) / 0.4, 12);
    expect(r.top).toBeCloseTo(((0.05 - 0.03) * near) / 0.4, 12);
  });

  it('maps the screen corners to the NDC corners for ANY eye position', () => {
    for (const eye of [[0, 0, 0.5], [0.3, -0.2, 0.25], [-0.4, 0.1, 1.2]] as Vec3[]) {
      const r = generalizedPerspective(screen, eye, near, far);
      const a = projectToNdc(r, screen.pa);
      const b = projectToNdc(r, screen.pb);
      const c = projectToNdc(r, screen.pc);
      expect(a[0]).toBeCloseTo(-1, 9); expect(a[1]).toBeCloseTo(-1, 9);
      expect(b[0]).toBeCloseTo(1, 9); expect(b[1]).toBeCloseTo(-1, 9);
      expect(c[0]).toBeCloseTo(-1, 9); expect(c[1]).toBeCloseTo(1, 9);
    }
  });

  it('a point in front of the screen shifts with the eye (motion parallax), a point on the screen does not', () => {
    const onPlane: Vec3 = [0.02, 0.01, 0];
    const popOut: Vec3 = [0, 0, 0.05];
    const sunk: Vec3 = [0, 0, -0.05];
    const e1 = generalizedPerspective(screen, [-0.1, 0, 0.4], near, far);
    const e2 = generalizedPerspective(screen, [0.1, 0, 0.4], near, far);
    expect(projectToScreenUV(e1, onPlane)[0]).toBeCloseTo(projectToScreenUV(e2, onPlane)[0], 9);
    // eye moves right: a point BEHIND the screen (window-like) slides right on the display,
    // a point popping OUT in front of the screen slides left — the ray eye→point crosses the plane.
    expect(projectToScreenUV(e2, popOut)[0]).toBeLessThan(projectToScreenUV(e1, popOut)[0]);
    expect(projectToScreenUV(e2, sunk)[0]).toBeGreaterThan(projectToScreenUV(e1, sunk)[0]);
  });

  it('matches the analytic ray–plane intersection for arbitrary points', () => {
    const eye: Vec3 = [0.05, 0.12, 0.33];
    const r = generalizedPerspective(screen, eye, near, far);
    const p: Vec3 = [-0.03, 0.02, -0.2];
    // intersection of ray eye→p with z=0
    const t = eye[2] / (eye[2] - p[2]);
    const hit = add(eye, scale(sub(p, eye), t));
    const uv = projectToScreenUV(r, p);
    expect(uv[0]).toBeCloseTo((hit[0] + 0.1) / 0.2, 9);
    expect(uv[1]).toBeCloseTo((hit[1] + 0.05) / 0.1, 9);
  });

  it('clamps an eye behind the screen instead of producing NaN', () => {
    const r = generalizedPerspective(screen, [0, 0, -0.1], near, far);
    expect(Number.isFinite(r.left) && Number.isFinite(r.top)).toBe(true);
  });
});

describe('dual-plane fold geometry', () => {
  it('defines hinge angle as the INTERIOR angle', () => {
    const d90 = upperDirection(90);
    expect(d90[0]).toBeCloseTo(0); expect(d90[1]).toBeCloseTo(1); expect(d90[2]).toBeCloseTo(0);
    const d180 = upperDirection(180);
    expect(d180[1]).toBeCloseTo(0); expect(d180[2]).toBeCloseTo(-1);
    const d120 = upperDirection(120);
    expect(d120[1]).toBeCloseTo(Math.sin(Math.PI / 3)); expect(d120[2]).toBeCloseTo(-0.5);
  });

  it('both screen normals face the viewer side', () => {
    for (const a of [90, 105, 120, 135, 180]) {
      const g = buildDualPlane(layout(a));
      expect(screenBasis(g.lower).vn[1]).toBeCloseTo(1, 12);
      const n = screenBasis(g.upper).vn;
      expect(n[2]).toBeGreaterThanOrEqual(-1e-12);
      expect(n[1] + n[2]).toBeGreaterThan(0.5);
    }
  });

  // The core continuity requirement: a point on the hinge line projects to the bottom
  // edge of the upper image and the top edge of the lower image, at the same horizontal
  // position, for every eye position and every fold angle.
  for (const angle of [90, 105, 120, 135, 180]) {
    it(`hinge-line continuity at ${angle}° for many eye positions`, () => {
      const g = buildDualPlane(layout(angle));
      const eyes: Vec3[] = [[0, 0.25, 0.3], [0.15, 0.35, 0.25], [-0.2, 0.18, 0.45], [0.05, 0.5, 0.1]];
      for (const eye of eyes) {
        const up = generalizedPerspective(g.upper, eye, near, far);
        const lo = generalizedPerspective(g.lower, eye, near, far);
        for (let i = 0; i <= 10; i++) {
          const p = lerp3(g.hingeLeft, g.hingeRight, i / 10);
          const uu = projectToScreenUV(up, p);
          const lu = projectToScreenUV(lo, p);
          expect(uu[1]).toBeCloseTo(0, 9); // bottom edge of upper image
          expect(lu[1]).toBeCloseTo(1, 9); // top edge of lower image
          expect(uu[0]).toBeCloseTo(lu[0], 9); // same horizontal position → continuous
        }
      }
    });
  }

  it('a straight 3-D line crossing the fold stays straight in the viewer’s eye (collinear rays)', () => {
    // Line from a point above the lower screen through the virtual space behind the upper screen.
    const g = buildDualPlane(layout(110));
    const eye: Vec3 = [0.07, 0.28, 0.32];
    const up = generalizedPerspective(g.upper, eye, near, far);
    const lo = generalizedPerspective(g.lower, eye, near, far);
    // A world point visible through the lower screen and its image on the physical display, then
    // reproject that physical display point: it must lie on the eye→point ray (pixel = ray).
    for (const [plane, res] of [[g.lower, lo], [g.upper, up]] as const) {
      const p: Vec3 = plane === g.lower ? [0.01, -0.03, 0.04] : [-0.02, 0.03, -0.06];
      const [u, v] = projectToScreenUV(res, p);
      const physical = add(add(plane.pa, scale(sub(plane.pb, plane.pa), u)), scale(sub(plane.pc, plane.pa), v));
      const d1 = sub(physical, eye);
      const d2 = sub(p, eye);
      const c = [d1[1] * d2[2] - d1[2] * d2[1], d1[2] * d2[0] - d1[0] * d2[2], d1[0] * d2[1] - d1[1] * d2[0]];
      expect(Math.hypot(c[0], c[1], c[2])).toBeLessThan(1e-12);
    }
  });

  it('places the camera on the upper display', () => {
    const g = buildDualPlane(layout(90));
    const cam = upperLocalToWorld(g, 0, 0.07);
    expect(cam[0]).toBeCloseTo(0); expect(cam[1]).toBeCloseTo(0.07); expect(cam[2]).toBeCloseTo(0);
  });

  it('hinge gap separates the planes symmetrically', () => {
    const g = buildDualPlane(layout(90, 0.004));
    expect(g.lower.pc[2]).toBeCloseTo(0.002);
    expect(g.upper.pa[1]).toBeCloseTo(0.002);
  });
});
