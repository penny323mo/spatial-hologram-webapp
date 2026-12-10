import { describe, expect, it } from 'vitest';
import { estimateEye, fitDepthScale, LM, selectFace, undistort, uprightPoint, type Landmark2D } from '../../src/tracking/head-estimator';
import { OneEuro } from '../../src/tracking/one-euro';

function face(cx: number, cy: number, halfIpd: number): Landmark2D[] {
  const lms: Landmark2D[] = Array.from({ length: 478 }, () => ({ x: cx, y: cy }));
  lms[LM.irisRight] = { x: cx - halfIpd, y: cy };
  lms[LM.irisLeft] = { x: cx + halfIpd, y: cy };
  return lms;
}

const cfg = { hfovDeg: 60, ipdM: 0.063, depthScale: 1, mirrorX: true, rotationDeg: 0 as const };

describe('head estimator', () => {
  it('recovers a known distance with the pinhole model', () => {
    const W = 640;
    const f = W / 2 / Math.tan(Math.PI / 6);
    const Z = 0.4;
    const ipdPx = (0.063 * f) / Z;
    const e = estimateEye(face(0.5, 0.5, ipdPx / 2 / W), W, 480, cfg)!;
    expect(e.position[2]).toBeCloseTo(0.4, 6);
    expect(e.position[0]).toBeCloseTo(0, 9);
    expect(e.position[1]).toBeCloseTo(0, 9);
  });

  it('closer face → smaller Z', () => {
    const far = estimateEye(face(0.5, 0.5, 0.04), 640, 480, cfg)!;
    const near = estimateEye(face(0.5, 0.5, 0.08), 640, 480, cfg)!;
    expect(near.position[2]).toBeLessThan(far.position[2]);
    expect(near.position[2] * 2).toBeCloseTo(far.position[2], 6);
  });

  it('handles front-camera mirroring: viewer moving to their right appears on image left', () => {
    const e = estimateEye(face(0.3, 0.5, 0.05), 640, 480, cfg)!;
    expect(e.position[0]).toBeGreaterThan(0);
    const noMirror = estimateEye(face(0.3, 0.5, 0.05), 640, 480, { ...cfg, mirrorX: false })!;
    expect(noMirror.position[0]).toBeLessThan(0);
  });

  it('image-up means world-up', () => {
    const e = estimateEye(face(0.5, 0.2, 0.05), 640, 480, cfg)!;
    expect(e.position[1]).toBeGreaterThan(0);
  });

  it('rotation helpers keep frame dimensions consistent', () => {
    const r = uprightPoint({ x: 0, y: 0 }, 640, 480, 90);
    expect(r.w).toBe(480);
    expect(r.h).toBe(640);
    expect(r.x).toBe(480);
    expect(uprightPoint({ x: 1, y: 1 }, 640, 480, 180)).toMatchObject({ x: 0, y: 0 });
  });

  it('yaw correction prevents a head turn from reading as moving away', () => {
    const straight = estimateEye(face(0.5, 0.5, 0.05), 640, 480, cfg)!;
    const turnedFace = face(0.5, 0.5, 0.05 * Math.cos(0.5));
    const corrected = estimateEye(turnedFace, 640, 480, cfg, 0.5)!;
    expect(corrected.position[2]).toBeCloseTo(straight.position[2], 6);
  });

  it('radial undistortion: identity at centre and for k1=0; barrel distortion is corrected outward', () => {
    expect(undistort(320, 240, 640, 480, 0.1)).toEqual([320, 240]);
    expect(undistort(600, 240, 640, 480, 0)).toEqual([600, 240]);
    expect(undistort(600, 240, 640, 480, -0.1)[0]).toBeGreaterThan(600);
  });

  it('returns null for degenerate input', () => {
    expect(estimateEye([], 640, 480, cfg)).toBeNull();
    expect(estimateEye(face(0.5, 0.5, 0), 640, 480, cfg)).toBeNull();
  });

  it('selects the previous target among multiple faces, else the largest', () => {
    const a = face(0.2, 0.5, 0.03);
    const b = face(0.7, 0.5, 0.06);
    expect(selectFace([a, b], null)).toBe(1);
    expect(selectFace([a, b], [0.21, 0.5])).toBe(0);
    expect(selectFace([], null)).toBe(-1);
  });

  it('fits depth scale from a known distance and clamps', () => {
    expect(fitDepthScale(1, 0.5, 0.4)).toBeCloseTo(0.8);
    expect(fitDepthScale(1, 0.01, 10)).toBe(4);
  });
});

describe('one euro filter', () => {
  it('suppresses jitter on a static signal', () => {
    const f = new OneEuro(1, 0.0);
    let out = 0;
    let maxDev = 0;
    for (let i = 0; i < 200; i++) {
      out = f.filter(1 + (i % 2 ? 0.01 : -0.01), i / 30);
      if (i > 30) maxDev = Math.max(maxDev, Math.abs(out - 1));
    }
    expect(maxDev).toBeLessThan(0.005);
  });

  it('follows fast motion with bounded lag when beta > 0', () => {
    const f = new OneEuro(1, 0.5);
    let out = 0;
    for (let i = 0; i < 30; i++) out = f.filter(i * 0.1, i / 30);
    expect(Math.abs(out - 2.9)).toBeLessThan(0.3);
  });
});
