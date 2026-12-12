/** D06 §5.2 Character Protected Area: real ray/plane projection, union over time, reset on key change. */
import { describe, expect, it } from 'vitest';
import { CPA_EYES, ProtectedArea, projectToScreen } from '../../src/ui/protected-area';
import { computeLayout } from '../../src/core/geometry/layout';
import { defaultCalibration } from '../../src/calibration/calibration';
import type { Vec3 } from '../../src/core/math/vec3';

function layout() {
  const cal = { ...defaultCalibration('iphone-duo-inner'), displayMode: 'dual' as const, foldYCss: 475.5, foldBasisHCss: 951 };
  return computeLayout(cal, { viewportW: 669, viewportH: 951, segments: [], estimatedFoldY: 475.5, hingeAngleDeg: 115, orientationType: 'portrait-primary' });
}

describe('D06 Character Protected Area', () => {
  it('eye set: centre, left / right, low / high (spec §5.2)', () => {
    expect(CPA_EYES).toEqual([[0, 0.25, 0.42], [-0.08, 0.25, 0.42], [0.08, 0.25, 0.42], [0, 0.18, 0.35], [0, 0.32, 0.5]]);
  });
  it('a point on the lower panel maps into the lower rect; on the upper panel into the upper rect', () => {
    const L = layout();
    const anchor = L.stageAnchor;
    const floor = projectToScreen(anchor, [0, 0.25, 0.42], L.planes)!;
    expect(floor[1]).toBeGreaterThan(L.foldYCss!);
    expect(floor[0]).toBeCloseTo(669 / 2, 0);
    const high: Vec3 = [anchor[0], anchor[1] + 0.06, anchor[2]];
    const up = projectToScreen(high, [0, 0.25, 0.42], L.planes)!;
    expect(up[1]).toBeLessThan(floor[1]);
  });
  it('the rect is the union over eyes, padded, and only grows for one key', () => {
    const L = layout();
    const a = L.stageAnchor;
    const pts: Vec3[] = [[a[0], a[1], a[2]], [a[0], a[1] + 0.07, a[2]]];
    const pa = new ProtectedArea();
    pa.update('k1', pts, [0, 0.25, 0.42], L.planes);
    const r1 = pa.rect!;
    expect(r1.bottom).toBeGreaterThan(r1.top);
    // padding 12 px around the projected points
    const p = projectToScreen(pts[0], [0, 0.25, 0.42], L.planes)!;
    expect(r1.bottom).toBeGreaterThanOrEqual(p[1] + 12 - 1e-6);
    // a smaller pose under the same key never shrinks the rect
    pa.update('k1', [[a[0], a[1] + 0.03, a[2]]], [0, 0.25, 0.42], L.planes);
    expect(pa.rect).toEqual(r1);
    // a new key resets
    pa.update('k2', [[a[0], a[1] + 0.03, a[2]]], [0, 0.25, 0.42], L.planes);
    expect(pa.rect!.bottom - pa.rect!.top).toBeLessThan(r1.bottom - r1.top);
  });
  it('the current eye is included as well as the fixed set', () => {
    const L = layout();
    const a = L.stageAnchor;
    const pa = new ProtectedArea();
    pa.update('k', [[a[0], a[1], a[2]]], [0.2, 0.25, 0.42], L.planes);
    const far = projectToScreen([a[0], a[1], a[2]], [0.2, 0.25, 0.42], L.planes)!;
    expect(pa.rect!.left).toBeLessThanOrEqual(far[0] - 12 + 1e-6);
  });
});
