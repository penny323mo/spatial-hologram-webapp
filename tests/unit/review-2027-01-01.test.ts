/** Review 2027-01-01: the folded stage on a turned phone, the fold-angle questions of the quick calibration, CI selection. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultCalibration } from '../../src/calibration/calibration';
import { computeLayout } from '../../src/core/geometry/layout';
import { needsPortrait } from '../../src/ui/fold-layout';
// @ts-expect-error plain .mjs script without types
import { plan } from '../../scripts/select-tests.mjs';
import { vcalRig } from './helpers/vcal-harness';

vi.mock('../../src/app', () => ({ mappingKey: () => 'k' }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('a phone turned on its side', () => {
  const side = [{ x: 0, y: 0, w: 475.5, h: 600 }, { x: 475.5, y: 0, w: 475.5, h: 600 }];
  const at = (segments: typeof side, w: number, h: number, profile: 'iphone-duo-inner' | 'generic-phone' = 'iphone-duo-inner') =>
    computeLayout(defaultCalibration(profile), { viewportW: w, viewportH: h, segments, estimatedFoldY: h / 2, hingeAngleDeg: 110 });
  it('segments side by side never become wall and floor (the character was cut in two)', () => {
    const L = at(side, 951, 600);
    for (const p of L.planes) expect(p.rect.w).toBe(951);
    expect(L.foldSource).toBe('estimated');
    expect(at(side, 951, 600, 'generic-phone').mode).toBe('single');
  });
  it('segments one above the other still do, with or without a gap', () => {
    for (const gap of [0, 20]) {
      const L = at([{ x: 0, y: 475 + gap, w: 669, h: 475 }, { x: 0, y: 0, w: 669, h: 475 }], 669, 950 + gap);
      expect(L.foldSource).toBe('viewport-segments');
      expect(L.planes.map((p) => p.rect.y)).toEqual([0, 475 + gap]);
    }
  });
  it('asks for portrait only for a folded stage on a touch screen that is wider than high', () => {
    expect(needsPortrait('dual', 951, 600, true)).toBe(true);
    expect(needsPortrait('dual', 669, 951, true)).toBe(false);
    expect(needsPortrait('single', 951, 600, true)).toBe(false);
    expect(needsPortrait('dual', 1280, 800, false)).toBe(false);
  });
});

describe('quick calibration, STEP 3 after going back', () => {
  async function atGround() {
    const rig = await vcalRig();
    rig.toStep4();
    rig.setup.vcalBack();
    expect(rig.stage()).toBe('ground');
    return rig;
  }
  it('back to STEP 1 and forward again: a correction is counted once', async () => {
    const { setup, store } = await atGround();
    const base = store.value.hingeAngleDeg;
    setup.vcalGround('bulge');
    const step = store.value.hingeAngleDeg - base;
    expect(step).not.toBe(0);
    setup.vcalBack(); // lines
    setup.vcalBack(); // natural
    setup.vcalNext();
    setup.vcalConfirmLines();
    setup.vcalGround('bulge');
    expect(store.value.hingeAngleDeg).toBeCloseTo(base + 2 * step, 9);
    setup.vcalGround('dip');
    expect(store.value.hingeAngleDeg).toBeCloseTo(base + step, 9);
  });
  it('after three corrections, going back shows the result of the next one again', async () => {
    const { setup, stage } = await atGround();
    for (let i = 0; i < 3; i++) setup.vcalGround('bulge');
    expect(stage()).toBe('sight-centre');
    setup.vcalBack();
    setup.vcalGround('dip');
    expect(stage()).toBe('ground');
  });
});

it('a replaced character file selects the test that compares its download size', () => {
  expect(plan(['public/characters/extra/vivi.vrm']).unit).toContain('tests/unit/u01-lighter-characters.test.ts');
});
