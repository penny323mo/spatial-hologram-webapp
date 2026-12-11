/** Directive 04 WP-02 — direction origin defect (R2) and the shared origin. */
import { describe, expect, it } from 'vitest';
import { DirectionCheck, originAfterCorrection } from '../../src/setup/direction-check';

const run = (origin: number, xs: number[], epoch = 1) => {
  const d = new DirectionCheck(origin, 1);
  xs.forEach((x, i) => d.push({ frameTs: i * 33, epoch, worldX: x }));
  return d;
};

describe('direction check', () => {
  it('R2: the OLD rule (origin = first sample = VALIDATE endpoint −55 mm) records −10/+120 and never passes', () => {
    const xs = [-0.055, -0.06, -0.065, -0.03, 0, 0.03, 0.065];
    const old = run(xs[0], xs);
    expect(Math.round(old.min * 1000)).toBe(-10);
    expect(Math.round(old.max * 1000)).toBe(120);
    expect(old.explored).toBe(false);
  });
  it('R2: with the documented centre-baseline origin (0) the same movement records −65/+65 and passes', () => {
    const d = run(0, [-0.055, -0.06, -0.065, -0.03, 0, 0.03, 0.065]);
    expect(Math.round(d.min * 1000)).toBe(-65);
    expect(Math.round(d.max * 1000)).toBe(65);
    expect(d.explored).toBe(true);
  });
  it('asymmetric start (viewer starts 40 mm right of centre): one-sided movement never passes', () => {
    expect(run(0, [0.04, 0.05, 0.08, 0.1]).explored).toBe(false);
  });
  it('wrong direction (only one side) never passes; delayed movement passes once both sides are seen', () => {
    expect(run(0, [0, -0.01, -0.04, -0.07]).explored).toBe(false);
    expect(run(0, [0, 0, 0, 0, 0, -0.04, -0.03, 0, 0.04]).explored).toBe(true);
  });
  it('indicator and logic share the origin: indicator is centred exactly at the origin', () => {
    const d = new DirectionCheck(0.012, 1);
    expect(d.indicator(0.012)).toBe(0.5);
    expect(d.indicator(0.012 - 0.12)).toBeCloseTo(0.05, 9);
    expect(d.offset(0.05)).toBeCloseTo(0.038, 9);
  });
  it('samples from a stale mapping epoch are ignored; duplicate frames are ignored', () => {
    const d = new DirectionCheck(0, 2);
    d.push({ frameTs: 1, epoch: 1, worldX: -0.1 });
    d.push({ frameTs: 2, epoch: 2, worldX: 0.05 });
    d.push({ frameTs: 2, epoch: 2, worldX: -0.1 });
    expect(d.min).toBe(0);
    expect(d.max).toBeCloseTo(0.05, 9);
  });
});

describe('direction origin after the centre correction (review M-3)', () => {
  it('baseline measured with the old correction is shifted by Δcorrection', () => {
    // baseline +20 mm (residual), old 0 → new −20: origin = 0.020 + (−20 − 0)/1000 = 0
    expect(originAfterCorrection(0.02, 0, -20)).toBeCloseTo(0, 9);
    expect(originAfterCorrection(-0.02, 0, 20)).toBeCloseTo(0, 9);
  });
  it('clamped correction leaves the uncorrected remainder in the origin (not hidden)', () => {
    // old −30, residual +30 → wanted −60, clamped to −35: origin = 0.030 + (−35 + 30)/1000 = +25 mm
    expect(originAfterCorrection(0.03, -30, -35)).toBeCloseTo(0.025, 9);
  });
});
