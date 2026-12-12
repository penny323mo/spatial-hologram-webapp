/**
 * D06-S §S5 parameter study — which visual-calibration controls ship. Rule fixed in the spec BEFORE this ran:
 * a control ships only if ONE step changes what the viewer sees on the lattice by ≥ 0.1° (max position error
 * or cross-crease kink, centre eye) AND it maps to one bounded physical parameter.
 * Candidates (spec table): hinge-angle trim (1° step), crease position (1 px step), lateral eye/camera
 * correction (1 mm step). The study also records what one step costs at the ±100 mm viewpoints.
 */
import { describe, expect, it } from 'vitest';
import { computeLayout } from '../../src/core/geometry/layout';
import type { Vec3 } from '../../src/core/math/vec3';
import { frame } from './helpers/observer';
import { calFor, layouts, type Truth } from './helpers/viewer-sim';

const truth: Truth = { side: 'left', hingeDeg: 110 };
const E: Vec3 = [0, 0.25, 0.42];
const H = 951;

function hingeStep(deg: number, eye: Vec3) {
  const l = layouts(truth, { hingeErrDeg: deg });
  return frame(l.app, l.phys, eye, eye);
}
function foldStep(px: number, eye: Vec3) {
  const base = layouts(truth);
  const cal = { ...calFor(truth), foldYCss: H / 2 + px, foldBasisHCss: H };
  const app = computeLayout(cal, { viewportW: 669, viewportH: H, segments: [], estimatedFoldY: H / 2, hingeAngleDeg: truth.hingeDeg, cameraRole: 'inner' });
  return frame(app, base.phys, eye, eye);
}
function lateralStep(mm: number, eye: Vec3) {
  const base = layouts(truth);
  return frame(base.app, base.phys, [eye[0] + mm / 1000, eye[1], eye[2]], eye);
}

const effect = (m: ReturnType<typeof frame>) => Math.max(m.max, m.kink);
const rows: Record<string, unknown>[] = [];

describe('D06-S S5: observability of one adjustment step', () => {
  const cases: [string, (eye: Vec3) => ReturnType<typeof frame>, number][] = [
    ['前後傾斜 · hinge trim 1°', (e) => hingeStep(1, e), 1],
    ['前後傾斜 · hinge trim 2°', (e) => hingeStep(2, e), 2],
    ['摺痕對位 · crease 1 px', (e) => foldStep(1, e), 1],
    ['摺痕對位 · crease 3 px', (e) => foldStep(3, e), 3],
    ['水平偏差 · lateral 1 mm', (e) => lateralStep(1, e), 1],
    ['水平偏差 · lateral 3 mm', (e) => lateralStep(3, e), 3],
  ];
  for (const [name, run] of cases)
    it(name, () => {
      const c = run(E);
      const l = run([-0.1, 0.25, 0.42]);
      const r = run([0.1, 0.25, 0.42]);
      const row = { name, centre: { max: +c.max.toFixed(3), kink: +c.kink.toFixed(3), pitch: +(c.pitchErr * 100).toFixed(1) }, sides: +Math.max(effect(l), effect(r)).toFixed(3) };
      rows.push(row);
      console.log('[S5]', JSON.stringify(row));
      expect(Number.isFinite(c.max)).toBe(true);
    });
  it('decision recorded (rule: ≥ 0.1° per step at the centre eye)', () => {
    const ship = (name: string) => {
      const r = rows.find((x: any) => x.name === name) as any;
      return Math.max(r.centre.max, r.centre.kink) >= 0.1;
    };
    const decision = {
      hingeTrim1: ship('前後傾斜 · hinge trim 1°'), hingeTrim2: ship('前後傾斜 · hinge trim 2°'),
      crease1: ship('摺痕對位 · crease 1 px'), crease3: ship('摺痕對位 · crease 3 px'),
      lateral1: ship('水平偏差 · lateral 1 mm'), lateral3: ship('水平偏差 · lateral 3 mm'),
    };
    console.log('[S5 decision]', JSON.stringify(decision));
    expect(rows.length).toBe(6);
  });
});
