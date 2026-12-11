/** Directive 04.2A WP-00 — user-aligned crease line: valid only for the viewport height it was measured in. */
import { describe, expect, it } from 'vitest';
import { defaultCalibration, sanitize } from '../../src/calibration/calibration';
import { computeLayout } from '../../src/core/geometry/layout';

const cal = { ...defaultCalibration('iphone-duo-inner'), displayMode: 'dual' as const };
const input = (H: number) => ({ viewportW: 626, viewportH: H, segments: [], estimatedFoldY: H / 2 });

describe('crease line (foldYCss + basis height)', () => {
  it('a user-aligned line is used for the viewport it was measured in (±2 px)', () => {
    for (const H of [860, 862, 858]) {
      const L = computeLayout({ ...cal, foldYCss: 437.5, foldBasisHCss: 860 }, input(H));
      expect(L.foldSource).toBe('calibrated');
      expect(L.foldYCss).toBe(437.5);
    }
  });
  it('a different viewport height (Safari ↔ PWA, bars) invalidates it → estimate, never a wrong line', () => {
    const L = computeLayout({ ...cal, foldYCss: 437.5, foldBasisHCss: 860 }, input(900));
    expect(L.foldSource).toBe('estimated');
    expect(L.foldYCss).toBe(450);
  });
  it('a line without a basis (developer panel) is always used (unchanged behaviour)', () => {
    expect(computeLayout({ ...cal, foldYCss: 300, foldBasisHCss: null }, input(800)).foldYCss).toBe(300);
  });
  it('the basis survives sanitize; garbage is dropped; no basis without a line', () => {
    expect(sanitize({ ...cal, foldYCss: 437.5, foldBasisHCss: 860 }, 'desktop')).toMatchObject({ foldYCss: 437.5, foldBasisHCss: 860 });
    expect(sanitize({ ...cal, foldYCss: 437.5, foldBasisHCss: 'x' }, 'desktop').foldBasisHCss).toBeNull();
    expect(sanitize({ ...cal, foldYCss: null, foldBasisHCss: 860 }, 'desktop').foldBasisHCss).toBeNull();
  });
});
