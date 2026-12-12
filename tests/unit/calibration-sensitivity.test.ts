/**
 * T1-R10 — calibration accuracy beyond the centre: sensitivity analysis (DIRECTIVE_05_SPEC § T1 "R09 – R12").
 *
 * One error source at a time, the centre baseline applied (the measured x at the screen centre is removed,
 * as the centre step does), still viewer at x = −100 … +100 mm, 250 mm high, 420 mm away; the vertical axis
 * tilt the TRUE eye sees. Synthetic model, not a device measurement. Recorded magnitudes are asserted loosely
 * (± 25 %) so the table in the report stays true.
 */
import { describe, expect, it } from 'vitest';
import { estimate, layouts, tilt, type CalErr, type V } from './helpers/viewer-sim';

const Y = 0.25;
const Z = 0.42;
function sideTilt(e: CalErr, side: 'left' | 'right' = 'left', lookAtStage = false) {
  const truth = { side, hingeDeg: 110 };
  const { app, phys } = layouts(truth, e);
  const look = (): V | undefined => (lookAtStage ? [0, 0.01, 0.03] : undefined);
  const off = estimate(app, [0, Y, Z], truth, e, { lookAt: look() })[0];
  const at = (x: number) => {
    const eye: V = [x, Y, Z];
    const est = estimate(app, eye, truth, e, { lookAt: look() });
    est[0] -= off;
    return { ...tilt(app, phys, est, eye), dx: (est[0] - x) * 1000, dz: (est[2] - Z) * 1000 };
  };
  return { centre: at(0), left: at(-0.1), right: at(0.1), mid: at(0.05) };
}

describe('R10 the centre hides every one of these errors (why a centre-only check passes)', () => {
  const sources: [string, CalErr][] = [['hinge +5°', { hingeErrDeg: 5 }], ['lateral scale +10 %', { xScale: 0.1 }], ['HFOV +6°', { hfovErrDeg: 6 }], ['IPD +4 mm', { ipdErrM: 0.004 }], ['screen size +3 %', { scaleErr: 0.03 }]];
  for (const [n, e] of sources)
    it(`${n}: upright at the centre (< 0.01°)`, () => {
      const r = sideTilt(e);
      expect(Math.abs(r.centre.overall)).toBeLessThan(0.01);
      expect(Math.abs(r.centre.shin)).toBeLessThan(0.01);
    });
});

describe('R10 tilt at ±100 mm per error source (ranked)', () => {
  // [name, error, overall tilt at +100 mm, shin tilt at +100 mm] — recorded, ± 25 %
  const table: [string, CalErr, number, number][] = [
    ['hinge angle +5°', { hingeErrDeg: 5 }, 1.53, 1.62],
    ['HFOV +6° (≈ 10 % depth)', { hfovErrDeg: 6 }, 1.28, 3.64],
    ['lateral scale +10 %', { xScale: 0.1 }, 0.9, 2.58],
    ['IPD +4 mm', { ipdErrM: 0.004 }, 0.04, 0.11],
    ['camera from-fold +5 mm', { fromFoldErrMm: 5 }, 0.04, 0.11],
  ];
  for (const [n, e, overall, shin] of table)
    it(`${n}: ≈ ${overall}° overall / ${shin}° shin at +100 mm; mirror-opposite at −100 mm; sign set by the SIDE (not by motion)`, () => {
      const r = sideTilt(e);
      expect(Math.abs(r.right.overall)).toBeGreaterThan(overall * 0.75);
      expect(Math.abs(r.right.overall)).toBeLessThan(overall * 1.25 + 0.01);
      expect(Math.abs(r.right.shin)).toBeGreaterThan(shin * 0.75);
      expect(Math.abs(r.right.shin)).toBeLessThan(shin * 1.25 + 0.01);
      expect(Math.sign(r.left.overall)).toBe(-Math.sign(r.right.overall));
      expect(Math.abs(Math.abs(r.left.overall) - Math.abs(r.right.overall))).toBeLessThan(0.25 * overall + 0.01);
    });
  it('lens inset error and screen size ±3 %: removed by the centre baseline / negligible (< 0.05°)', () => {
    for (const e of [{ insetErrMm: 3 }, { scaleErr: 0.03 }, { scaleErr: -0.03 }] as CalErr[]) {
      const r = sideTilt(e);
      expect(Math.abs(r.right.overall)).toBeLessThan(0.05);
      expect(Math.abs(r.left.overall)).toBeLessThan(0.05);
    }
  });
});

describe('R10 head yaw → single-camera depth', () => {
  it('turning the head to look at the stage from +100 mm: ≈ 11 mm lateral / 34 mm depth error, ≈ 0.3° / 0.8° shin (left camera)', () => {
    const r = sideTilt({}, 'left', true);
    expect(Math.abs(r.right.dx)).toBeGreaterThan(8);
    expect(Math.abs(r.right.dz)).toBeGreaterThan(25);
    expect(Math.abs(r.right.overall)).toBeGreaterThan(0.2);
    expect(Math.abs(r.right.overall)).toBeLessThan(0.4);
    expect(Math.abs(r.right.shin)).toBeLessThan(1.0);
  });
  it('the error is larger on the side AWAY from the camera (left camera: +100 worse than −100; right camera mirrored)', () => {
    const l = sideTilt({}, 'left', true);
    const r = sideTilt({}, 'right', true);
    expect(Math.abs(l.right.dx)).toBeGreaterThan(Math.abs(l.left.dx));
    expect(Math.abs(r.left.dx)).toBeGreaterThan(Math.abs(r.right.dx));
  });
});
