import { describe, expect, it } from 'vitest';
import { defaultCalibration, guessProfile, sanitize } from '../../src/calibration/calibration';
import { cameraToWorld, computeLayout, estimateFoldY } from '../../src/core/geometry/layout';

describe('calibration sanitize', () => {
  it('rejects garbage and wrong versions', () => {
    expect(sanitize('x', 'desktop')).toEqual(defaultCalibration('desktop'));
    expect(sanitize({ version: 1 }, 'desktop')).toEqual(defaultCalibration('desktop'));
  });
  it('clamps out-of-range values', () => {
    const c = sanitize({ ...defaultCalibration('iphone-duo-inner'), hingeAngleDeg: 999, ipdMm: -3, cameraRotation: 45 }, 'desktop');
    expect(c.hingeAngleDeg).toBe(180);
    expect(c.ipdMm).toBe(45);
    expect(c.cameraRotation).toBe(0);
    expect(c.deviceProfile).toBe('iphone-duo-inner');
  });
});

describe('profile guess', () => {
  it('detects two segments as a foldable', () => {
    expect(guessProfile({ hasSegmentsApi: true, segmentsCount: 2, touch: true, screenShort: 400, screenLong: 800 })).toBe('iphone-duo-inner');
  });
  it('recognises iPhone Duo inner-panel CSS size, normal iPhones and desktops', () => {
    expect(guessProfile({ hasSegmentsApi: false, segmentsCount: 0, touch: true, screenShort: 626, screenLong: 890 })).toBe('iphone-duo-inner');
    expect(guessProfile({ hasSegmentsApi: false, segmentsCount: 0, touch: true, screenShort: 393, screenLong: 852 })).toBe('generic-phone');
    expect(guessProfile({ hasSegmentsApi: false, segmentsCount: 0, touch: false, screenShort: 900, screenLong: 1440 })).toBe('desktop');
  });
});

describe('layout', () => {
  const cal = { ...defaultCalibration('iphone-duo-inner'), hingeAngleDeg: 90 };
  it('uses viewport segments when present', () => {
    const l = computeLayout(cal, {
      viewportW: 626, viewportH: 860, estimatedFoldY: null,
      segments: [{ x: 0, y: 0, w: 626, h: 415 }, { x: 0, y: 415, w: 626, h: 445 }],
    });
    expect(l.mode).toBe('dual');
    expect(l.foldSource).toBe('viewport-segments');
    expect(l.planes[0].rect.h).toBe(415);
    // upper display height in metres = 415 css * 0.1772mm
    const up = l.dual!.upper;
    expect(up.pc[1] - up.pa[1]).toBeCloseTo(415 * cal.mmPerCssPx / 1000, 6);
  });
  it('calibrated fold overrides estimate; single mode on desktop', () => {
    const l = computeLayout({ ...cal, foldYCss: 300 }, { viewportW: 600, viewportH: 800, segments: [], estimatedFoldY: 400 });
    expect(l.foldSource).toBe('calibrated');
    expect(l.planes[1].rect.y).toBe(300);
    const d = computeLayout(defaultCalibration('desktop'), { viewportW: 1200, viewportH: 800, segments: [], estimatedFoldY: null });
    expect(d.mode).toBe('single');
    expect(d.planes).toHaveLength(1);
  });
  it('places the camera on the upper display and maps camera space to world', () => {
    const l = computeLayout({ ...cal, cameraYmm: 70, cameraXmm: 0 }, { viewportW: 600, viewportH: 800, segments: [], estimatedFoldY: 400 });
    expect(l.camera.position[1]).toBeCloseTo(0.07, 6);
    // at 90°, camera-out is world +Z
    const w = cameraToWorld(l, [0, 0, 0.3]);
    expect(w[2]).toBeCloseTo(0.3, 6);
    expect(w[1]).toBeCloseTo(0.07, 6);
  });
  it('fold estimate accounts for top toolbar', () => {
    expect(estimateFoldY(840, 890, false)).toBe(395);
    expect(estimateFoldY(890, 890, true)).toBe(445);
  });
});
