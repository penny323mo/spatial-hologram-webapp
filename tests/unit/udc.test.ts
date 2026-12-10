import { describe, expect, it } from 'vitest';
import { estimateBackgroundMotion, framingVerdict, textureEnergy, type Gray } from '../../src/camera/framing-integrity';
import { FACE_LIGHT_MAX, FaceLightController } from '../../src/ui/face-light';

// textured synthetic background
function scene(w: number, h: number, dx = 0, dy = 0, s = 1): Gray {
  const d = new Float32Array(w * h);
  const cx = w / 2;
  const cy = h / 2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // inverse map: pixel (x,y) in this frame shows world point ((x-cx)/s+cx-dx, …)
      const X = (x - cx) / s + cx - dx;
      const Y = (y - cy) / s + cy - dy;
      d[y * w + x] = 128 + 60 * Math.sin(X * 0.45) * Math.cos(Y * 0.37) + 40 * Math.sin((X + Y) * 0.21);
    }
  return { w, h, d };
}

describe('camera framing integrity (Center Stage / dynamic crop detection)', () => {
  it('fixed field of view: background does not move → identity transform', () => {
    const r = estimateBackgroundMotion(scene(96, 72), scene(96, 72), { x0: 30, y0: 10, x1: 66, y1: 60 });
    expect(r.tx).toBe(0);
    expect(r.ty).toBe(0);
    expect(r.s).toBe(1);
  });
  it('detects a re-framing pan (background shifted by 4 px)', () => {
    const r = estimateBackgroundMotion(scene(96, 72), scene(96, 72, 4, 0), null);
    expect(Math.abs(r.tx)).toBe(4);
    expect(r.sad).toBeLessThan(r.sadIdentity * 0.5);
  });
  it('detects a digital zoom (background scaled ~10 %)', () => {
    const r = estimateBackgroundMotion(scene(96, 72), scene(96, 72, 0, 0, 1.1), null);
    expect(Math.abs(r.s - 1)).toBeGreaterThanOrEqual(0.05);
  });
  it('verdicts: crop detected / fixed FOV / inconclusive', () => {
    const still = { tx: 0, ty: 0, s: 1, sad: 1, sadIdentity: 1 };
    const crop = { tx: 4, ty: 0, s: 1, sad: 1, sadIdentity: 5 };
    expect(framingVerdict(Array(10).fill(still), 0.4, 20)).toBe('PASS_FIXED_FOV');
    expect(framingVerdict([...Array(6).fill(crop), ...Array(4).fill(still)], 0.4, 20)).toBe('DYNAMIC_CROP_DETECTED');
    expect(framingVerdict(Array(10).fill(still), 0.02, 20)).toBe('INCONCLUSIVE'); // moved < 10 % of the frame (inside a Center-Stage deadband)
    expect(framingVerdict([still], 0.4, 20)).toBe('INCONCLUSIVE');
  });
  it('plain, textureless background → INCONCLUSIVE, never a PASS (AUDIT-UDC MED-1)', () => {
    const flat = { w: 96, h: 72, d: new Float32Array(96 * 72).fill(128) };
    expect(textureEnergy(flat, null)).toBe(0);
    expect(textureEnergy(scene(96, 72), null)).toBeGreaterThan(3);
    const still = { tx: 0, ty: 0, s: 1, sad: 0, sadIdentity: 0 };
    expect(framingVerdict(Array(10).fill(still), 0.4, textureEnergy(flat, null))).toBe('INCONCLUSIVE');
  });
});

describe('face light AUTO controller (B7)', () => {
  it('signal is detection rate + low light, NOT the combined confidence (no stuck light when only calibration is missing)', () => {
    const c = new FaceLightController();
    let t = 0;
    for (let i = 0; i < 20; i++) c.update((t += 500), 'auto', 0.95, false, true); // good detection, bright
    expect(c.level).toBe(0);
    for (let i = 0; i < 10; i++) c.update((t += 500), 'auto', 0.95, true, true); // dark room
    expect(c.level).toBeGreaterThan(0);
    for (let i = 0; i < 40; i++) c.update((t += 500), 'auto', 0.95, false, true); // light back on
    expect(c.level).toBe(0);
  });
  it('turns on only after sustained low confidence, respects min interval and max limit', () => {
    const c = new FaceLightController();
    let t = 0;
    expect(c.update(t, 'auto', 0.2, false, true)).toBe(0);
    t += 1000;
    expect(c.update(t, 'auto', 0.2, false, true)).toBe(0); // dwell not reached
    t += 600;
    expect(c.update(t, 'auto', 0.2, false, true)).toBeCloseTo(0.2);
    t += 1000;
    expect(c.update(t, 'auto', 0.2, false, true)).toBeCloseTo(0.2); // min interval
    for (let i = 0; i < 20; i++) c.update((t += 3500), 'auto', 0.1, true, true);
    expect(c.level).toBeLessThanOrEqual(FACE_LIGHT_MAX);
  });
  it('hysteresis: a confidence between thresholds causes no flicker', () => {
    const c = new FaceLightController();
    let t = 0;
    for (let i = 0; i < 50; i++) c.update((t += 200), 'auto', 0.6 + (i % 2) * 0.1, false, true);
    expect(c.level).toBe(0);
  });
  it('manual levels are applied directly; no tracking → no auto change', () => {
    const c = new FaceLightController();
    expect(c.update(0, 'medium', 1, false, true)).toBe(0.5);
    expect(c.update(0, 'off', 0, true, true)).toBe(0);
    const d = new FaceLightController();
    for (let t = 0; t < 20000; t += 500) d.update(t, 'auto', 0, true, false);
    expect(d.level).toBe(0);
  });
});
