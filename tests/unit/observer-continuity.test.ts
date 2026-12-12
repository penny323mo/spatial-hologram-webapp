/**
 * D06-S §S6 AC-SC-03 — observer reconstruction of the reference ground (docs/DIRECTIVE_06_SPEC.md).
 * Production renders world point W to a pixel with the PRODUCTION layout + eye; the observer at the TRUE eye sees
 * that pixel where it physically is (TRUE layout). Ground truth: the lattice FORMULA below (independent of the
 * scene buffer and of the production calibration). Negative controls must fail the same thresholds.
 */
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../src/core/math/vec3';
import { frame, P, pass } from './helpers/observer';
import { currentFilter } from './helpers/r09-lag';
import { estimate, layouts, move, simulate, type CalErr, type Traj, type Truth, type V } from './helpers/viewer-sim';

const EYES: V[] = [[0, 0.25, 0.42], [-0.1, 0.25, 0.42], [0.1, 0.25, 0.42], [0, 0.18, 0.42], [0, 0.32, 0.42], [0, 0.25, 0.35], [0, 0.25, 0.5]];

describe('AC-SC-03a: static observer reconstruction of the reference ground', () => {
  for (const hinge of [90, 110, 135])
    for (const side of ['left', 'right'] as const)
      it(`${hinge}° · camera ${side}: every viewpoint within the limits (production eye = the real estimator)`, () => {
        const truth: Truth = { side, hingeDeg: hinge };
        const { app, phys } = layouts(truth);
        const rows = EYES.map((e) => ({ e, m: frame(app, phys, estimate(app, e, truth) as Vec3, e) }));
        console.log(`[AC-SC-03a] ${hinge}° ${side}`, rows.map((r) => `${r.e.map((v) => v * 1000).join('/')}: max ${r.m.max.toFixed(4)}° p95 ${r.m.p95.toFixed(4)}° kink ${r.m.kink.toFixed(4)}° pitch ${(r.m.pitchErr * 100).toFixed(2)}% centre ${r.m.centre.toFixed(4)}° n=${r.m.n}`).join(' | '));
        for (const r of rows) {
          expect(r.m.n).toBeGreaterThan(20);
          expect(pass(r.m), JSON.stringify(r)).toBe(true);
        }
      });
});

describe('AC-SC-03c: negative controls are caught by the same limits', () => {
  const truth: Truth = { side: 'left', hingeDeg: 110 };
  const E: Vec3 = [0, 0.25, 0.42];
  const base = layouts(truth);
  const cases: [string, () => ReturnType<typeof frame>][] = [
    ['upper lattice shifted ½ pitch', () => frame(base.app, base.phys, E, E, { shiftBackX: P / 2 })],
    ['back ground lowered 19 mm', () => frame(base.app, base.phys, E, E, { backDropM: 0.019 })],
    ['hinge 110° rendered for a true 120°', () => { const t: Truth = { side: 'left', hingeDeg: 120 }; const l = layouts(t, { hingeErrDeg: -10 } as CalErr); return frame(l.app, l.phys, E, E); }],
    ['100 ms tracking delay at 100 mm/s', () => frame(base.app, base.phys, [E[0] - 0.01, E[1], E[2]], E)],
    ['character / ground sliding 2 mm', () => frame(base.app, base.phys, E, E, { slideM: 0.002 })],
  ];
  for (const [name, run] of cases)
    it(`${name} → FAIL`, () => {
      const m = run();
      console.log(`[AC-SC-03c] ${name}: max ${m.max.toFixed(3)}° p95 ${m.p95.toFixed(3)}° kink ${m.kink.toFixed(3)}° pitch ${(m.pitchErr * 100).toFixed(1)}% centre ${m.centre.toFixed(3)}°`);
      expect(pass(m)).toBe(false);
    });
  it('control: the defect-free frame at the same eye passes', () => {
    expect(pass(frame(base.app, base.phys, E, E))).toBe(true);
  });
});

describe('AC-SC-03b: moving / reversal / stop — recorded (max, p95, every excursion > 0.2°)', () => {
  const reversal: Traj = (t) => {
    const a = Math.max(0, Math.min(0.4, t - 0.5));
    const b = Math.max(0, Math.min(0.4, t - 0.9));
    return [-0.03 + 0.15 * a - 0.15 * b, 0.25, 0.42];
  };
  const runs: [string, Traj, number, 'left' | 'right'][] = [
    ['100 mm/s · left camera', move(-0.1, 0.1, 0.1), 3, 'left'],
    ['100 mm/s · right camera', move(-0.1, 0.1, 0.1), 3, 'right'],
    ['reversal 150 mm/s + stop', reversal, 3, 'left'],
  ];
  for (const [name, traj, dur, side] of runs)
    it(name, () => {
      const r = simulate(currentFilter, traj, dur, { side });
      const per = r.rows.map((w) => ({ t: w.t, m: frame(r.app, r.phys, w.render as Vec3, w.truth as Vec3) }));
      const mx = per.map((p) => p.m.max).sort((a, b) => a - b);
      const exc = per.filter((p) => p.m.max > 0.2).map((p) => `${(p.t * 1000).toFixed(0)}ms:${p.m.max.toFixed(2)}°`);
      console.log(`[AC-SC-03b] ${name}: frames ${per.length} max ${mx[mx.length - 1].toFixed(3)}° p95 ${mx[Math.floor(mx.length * 0.95)].toFixed(3)}° centre max ${Math.max(...per.map((p) => p.m.centre)).toFixed(4)}° excursions>0.2° ${exc.length}${exc.length ? ' [' + exc.slice(0, 12).join(' ') + (exc.length > 12 ? ' …' : '') + ']' : ''}`);
      expect(per.length).toBeGreaterThan(50);
    });
});
