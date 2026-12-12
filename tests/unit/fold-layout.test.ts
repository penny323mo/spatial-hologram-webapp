/** D06 §5.1 Hinge Exclusion Zone + §5.2 dock (docs/DIRECTIVE_06_SPEC.md). Numbers are the spec's, fixed before implementation. */
import { describe, expect, it } from 'vitest';
import { dockBox, foldZones, HEZ_BASE, HEZ_ESTIMATE } from '../../src/ui/fold-layout';

const base = { mode: 'dual' as const, foldYCss: 475.5, foldSource: 'estimated' as const, bendBand: null, upperRect: null, lowerRect: null, H: 951, safeTop: 0, safeBottom: 0 };

describe('D06 Hinge Exclusion Zone', () => {
  it('constants are the spec values', () => {
    expect(HEZ_BASE).toBe(32);
    expect(HEZ_ESTIMATE).toBe(24);
  });
  it('estimated fold: ±(32 + 24) around the estimate', () => {
    const z = foldZones(base);
    expect(z.fold).toBe('estimated');
    expect(z.hezTop).toBeCloseTo(475.5 - 56, 6);
    expect(z.hezBottom).toBeCloseTo(475.5 + 56, 6);
    expect(z.upper).toEqual([0, z.hezTop]);
    expect(z.lower).toEqual([z.hezBottom, 951]);
  });
  it('calibrated fold: ±32 only', () => {
    const z = foldZones({ ...base, foldSource: 'calibrated', foldYCss: 500 });
    expect(z.fold).toBe('known');
    expect([z.hezTop, z.hezBottom]).toEqual([468, 532]);
  });
  it('bend band wider than the base widens the zone (half band + 8)', () => {
    const z = foldZones({ ...base, foldSource: 'calibrated', foldYCss: 500, bendBand: { top: 470, bottom: 530 } });
    expect([z.hezTop, z.hezBottom]).toEqual([500 - 38, 500 + 38]);
    const narrow = foldZones({ ...base, foldSource: 'calibrated', foldYCss: 500, bendBand: { top: 493, bottom: 507 } });
    expect([narrow.hezTop, narrow.hezBottom]).toEqual([468, 532]); // 7 + 8 < 32 → base wins
  });
  it('viewport segments with a hardware gap: the gap plus the base on each side', () => {
    const z = foldZones({ ...base, foldSource: 'viewport-segments', foldYCss: 480, upperRect: { y: 0, h: 470 }, lowerRect: { y: 490, h: 461 } });
    expect(z.fold).toBe('known');
    expect([z.hezTop, z.hezBottom]).toEqual([470 - 32, 490 + 32]);
  });
  it('safe areas bound the regions', () => {
    const z = foldZones({ ...base, safeTop: 47, safeBottom: 34 });
    expect(z.upper[0]).toBe(47);
    expect(z.lower[1]).toBe(951 - 34);
  });
  it('single-screen phone: no zone, visual top half, operations below', () => {
    const z = foldZones({ ...base, mode: 'single', foldYCss: null, foldSource: 'none', H: 844, safeTop: 47, safeBottom: 34 });
    expect(z.fold).toBe('none');
    expect(z.hezTop).toBeNull();
    expect(z.hezBottom).toBeNull();
    expect(z.upper).toEqual([47, 422]);
    expect(z.lower).toEqual([422, 810]);
  });
  it('the zone never leaves the viewport', () => {
    const z = foldZones({ ...base, foldYCss: 40, H: 300 });
    expect(z.hezTop).toBeGreaterThanOrEqual(0);
    expect(z.hezBottom).toBeLessThanOrEqual(300);
  });
});

describe('D06 dock below the character', () => {
  const z = foldZones({ ...base, foldSource: 'calibrated' });
  it('no character → the dock is the lower region minus the 8 px margin', () => {
    const d = dockBox(z, null, 951, 0);
    expect(d).toMatchObject({ top: z.hezBottom, bottom: 943, compact: false });
  });
  it('character soles below the zone push the dock down (soles + 8)', () => {
    const d = dockBox(z, { left: 160, top: 120, right: 510, bottom: 690 }, 951, 0);
    expect(d.top).toBe(698);
    expect(d.height).toBe(943 - 698);
    expect(d.compact).toBe(false);
  });
  it('a character ending above the zone never pulls the dock into the zone', () => {
    const d = dockBox(z, { left: 160, top: 60, right: 510, bottom: 300 }, 951, 0);
    expect(d.top).toBe(z.hezBottom);
  });
  it('less than 120 px → compact (icon-only bar, one-row panels)', () => {
    expect(dockBox(z, { left: 0, top: 0, right: 10, bottom: 830 }, 951, 0).compact).toBe(true);
    expect(dockBox(z, { left: 0, top: 0, right: 10, bottom: 810 }, 951, 0).compact).toBe(false);
  });
});
