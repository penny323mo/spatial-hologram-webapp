/** Directive 04 WP-01 — screen-centre baseline (docs/SCREEN_CENTRED_CALIBRATION.md). */
import { describe, expect, it } from 'vitest';
import { CentreBaseline } from '../../src/setup/centre-baseline';

const feed = (b: CentreBaseline, xs: (number | [number, number])[], opts: { epoch?: number; dt?: number; cx?: number; t0?: number } = {}) => {
  let t = opts.t0 ?? 1000;
  for (const v of xs) {
    const [x, z] = Array.isArray(v) ? v : [v, 0.4];
    b.push({ frameTs: t, epoch: opts.epoch ?? 1, world: [x, 0.25, z], uprightCx: opts.cx ?? 0.5 });
    t += opts.dt ?? 33;
  }
  return b;
};
const still = (x: number, n = 40) => Array.from({ length: n }, (_, i) => x + ((i % 3) - 1) * 0.001);

describe('centre baseline', () => {
  it('small residual → DONE; correction = previous − residual (applied once, no double application)', () => {
    const b = feed(new CentreBaseline(1, 0.5, -0.0495, 0), still(0.012));
    expect(b.state).toBe('DONE');
    expect(b.result!.residualX).toBeCloseTo(0.012, 3);
    expect(b.result!.newCorrectionMm).toBeCloseTo(-12, 0);
    // re-measuring AFTER the correction (eye now ≈ 0) keeps it: −12 − 0 = −12 (not −24)
    const b2 = feed(new CentreBaseline(1, 0.5, -0.0495, -12), still(0));
    expect(b2.result!.newCorrectionMm).toBeCloseTo(-12, 0);
  });
  it('samples from an older mapping epoch are never used (stale filtered samples after a mapping change)', () => {
    const b = feed(new CentreBaseline(2, 0.5, -0.0495, 0), still(0.03), { epoch: 1 });
    expect(b.state).toBe('SETTLING');
    expect(b.stale).toBe(40);
  });
  it('duplicate frames are ignored', () => {
    const b = new CentreBaseline(1, 0.5, -0.0495, 0);
    for (let i = 0; i < 40; i++) b.push({ frameTs: 1000, epoch: 1, world: [0, 0.25, 0.4], uprightCx: 0.5 });
    expect(b.duplicates).toBe(39);
    expect(b.state).toBe('SETTLING');
  });
  it('moving viewer (spread > 10 mm) is not accepted', () => {
    const b = feed(new CentreBaseline(1, 0.5, -0.0495, 0), Array.from({ length: 40 }, (_, i) => (i % 2 ? 0.01 : -0.01)));
    expect(b.state).toBe('COLLECTING');
    expect(b.hint).toMatch(/坐定/);
  });
  it('viewer not back where they sat at the start (raw cx) → keeps waiting with a hint', () => {
    const b = feed(new CentreBaseline(1, 0.5, -0.0495, 0), still(0), { cx: 0.6 });
    expect(b.state).toBe('COLLECTING');
    expect(b.hint).toMatch(/中央/);
  });
  it('delayed return: settles only after the viewer stops', () => {
    const xs = [...Array.from({ length: 15 }, (_, i) => -0.055 + i * 0.004), ...still(0.004)];
    const b = feed(new CentreBaseline(1, null, -0.0495, 0), xs);
    expect(b.state).toBe('DONE');
    expect(Math.abs(b.result!.residualX)).toBeLessThan(0.006);
  });
  it('residual ≈ 2·lensX with the lens sign → SIDE_MISMATCH (camera on the other side)', () => {
    // modelled lens on the RIGHT (+49.5 mm), true lens LEFT: centred viewer appears at +99 mm
    const b = feed(new CentreBaseline(1, 0.5, 0.0495, 0), still(0.099));
    expect(b.state).toBe('SIDE_MISMATCH');
  });
  it('large residual not explained by the side → REJECTED (no forced compensation)', () => {
    const b = feed(new CentreBaseline(1, 0.5, 0.0495, 0), still(-0.06));
    expect(b.state).toBe('REJECTED');
  });
  it('total correction is clamped to ±35 mm', () => {
    const b = feed(new CentreBaseline(1, 0.5, -0.0495, -30), still(0.03));
    expect(b.result!.newCorrectionMm).toBe(-35);
  });
});

describe('centre baseline — automatic side verification', () => {
  it('modelled RIGHT, true LEFT: suggests LEFT', () => {
    const b = feed(new CentreBaseline(1, 0.5, 0.0495, 0), still(0.099));
    expect(b.result!.suggestedSide).toBe('left');
  });
  it('side UNKNOWN (lens at centre): a residual of ≈ +49 mm detects a LEFT camera, −49 mm a RIGHT camera', () => {
    expect(feed(new CentreBaseline(1, 0.5, 0, 0), still(0.0495)).result!.suggestedSide).toBe('left');
    const r = feed(new CentreBaseline(1, 0.5, 0, 0), still(-0.0495));
    expect(r.state).toBe('SIDE_MISMATCH');
    expect(r.result!.suggestedSide).toBe('right');
  });
});
