/**
 * Directive 04.2 WP-03 — reference-post geometry. Reproduces the Owner's independent model
 * (787×1119, 115°, eye height 250 mm, Z 420 mm, head +80 mm right) and checks the re-evaluated
 * 'spread' layout. Model computation only — not a device measurement.
 */
import { describe, expect, it } from 'vitest';
import { defaultCalibration } from '../../src/calibration/calibration';
import { computeLayout } from '../../src/core/geometry/layout';
import { sceneUnit } from '../../src/scenes/scene-types';
import { refPosts, type RefLayout } from '../../src/scenes/depth-refs';

const c = { ...defaultCalibration('iphone-duo-inner'), mmPerCssPx: 110.93 / 787, displayMode: 'dual' as const };
const L = computeLayout(c, { viewportW: 787, viewportH: 1119, segments: [], estimatedFoldY: 1119 / 2, hingeAngleDeg: 115, cameraRole: 'inner' });
const up = L.dual!.upper;
const lo = L.dual!.lower;
const U = (sceneUnit(L, 1) / 1.05) * 0.8;
const frame = (() => {
  const v = [up.pc[0] - up.pa[0], up.pc[1] - up.pa[1], up.pc[2] - up.pa[2]];
  return { x0: Math.min(up.pa[0], up.pb[0]), x1: Math.max(up.pa[0], up.pb[0]), foldZ: Math.min(lo.pa[2], lo.pc[2]), nearZ: Math.max(lo.pa[2], lo.pc[2]), U, tilt: Math.atan2(-v[2], v[1]) };
})();
type P = number[];
function hit(e: P, p: P) {
  for (const [id, pl] of [['upper', up], ['lower', lo]] as const) {
    const a = pl.pa;
    const u = [pl.pb[0] - a[0], pl.pb[1] - a[1], pl.pb[2] - a[2]];
    const w = [pl.pc[0] - a[0], pl.pc[1] - a[1], pl.pc[2] - a[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const d = [p[0] - e[0], p[1] - e[1], p[2] - e[2]];
    const t = (n[0] * (a[0] - e[0]) + n[1] * (a[1] - e[1]) + n[2] * (a[2] - e[2])) / (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]);
    const q = [e[0] + d[0] * t, e[1] + d[1] * t, e[2] + d[2] * t];
    const r = [q[0] - a[0], q[1] - a[1], q[2] - a[2]];
    const su = (r[0] * u[0] + r[1] * u[1] + r[2] * u[2]) / (u[0] ** 2 + u[1] ** 2 + u[2] ** 2);
    const sv = (r[0] * w[0] + r[1] * w[1] + r[2] * w[2]) / (w[0] ** 2 + w[1] ** 2 + w[2] ** 2);
    if (su >= 0 && su <= 1 && sv >= 0 && sv <= 1) return { id, x: q[0] };
  }
  return null;
}
const upperDist = (p: P) => {
  const a = up.pa;
  const u = [up.pb[0] - a[0], up.pb[1] - a[1], up.pb[2] - a[2]];
  const w = [up.pc[0] - a[0], up.pc[1] - a[1], up.pc[2] - a[2]];
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  return Math.abs((p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1] + (p[2] - a[2]) * n[2]) / Math.hypot(n[0], n[1], n[2]);
};
const EYE = [0, 0.25, 0.42];
const shift = (lay: RefLayout) => refPosts(frame, lay).map((p) => {
  const P = [p.x, p.h, p.z];
  const a = hit(EYE, P)!;
  const b = hit([0.08, 0.25, 0.42], P)!;
  return { name: p.name, mm: (b.x - a.x) * 1000, behindUpperMm: upperDist(P) * 1000, panels: [a.id, b.id] };
});

describe('WP-03 reference posts: parallax of the cap centres for an 80 mm head move', () => {
  const base = shift('baseline');
  const spread = shift('spread');
  it('baseline reproduces the Owner\'s independent model (−4.70 / +1.82 / +0.60 mm; right-back 3.7 mm from the glass)', () => {
    expect(base.map((r) => +r.mm.toFixed(2))).toEqual([-4.7, 1.82, 0.6]);
    expect(base[2].behindUpperMm).toBeCloseTo(3.7, 1);
  });
  it('spread layout: back caps ≥ 15 mm behind the upper glass, all three depths distinct', () => {
    for (const r of spread.slice(1)) expect(r.behindUpperMm).toBeGreaterThanOrEqual(15);
    const mm = spread.map((r) => r.mm).sort((a, b) => a - b);
    expect(mm[1] - mm[0]).toBeGreaterThan(2);
    expect(mm[2] - mm[1]).toBeGreaterThan(1.2);
  });
  it('spread layout increases the relative parallax between the nearest and farthest cap by ≥ 50 %', () => {
    const range = (r: typeof base) => Math.max(...r.map((x) => x.mm)) - Math.min(...r.map((x) => x.mm));
    expect(range(spread)).toBeGreaterThan(range(base) * 1.5);
  });
  it('every cap stays on a display for both eye positions (no post lost off-screen)', () => {
    for (const r of [...base, ...spread]) expect(r.panels.every(Boolean)).toBe(true);
  });
});
