/**
 * D06-S §S6 AC-SC-03 — observer reconstruction of the reference ground (docs/DIRECTIVE_06_SPEC.md).
 * Production renders world point W to a pixel with the PRODUCTION layout + eye; the observer at the TRUE eye sees
 * that pixel where it physically is (TRUE layout). Ground truth: the lattice FORMULA below (independent of the
 * scene buffer and of the production calibration). Negative controls must fail the same thresholds.
 */
import { describe, expect, it } from 'vitest';
import type { SpatialLayout } from '../../src/core/geometry/layout';
import { cross, dot, sub, type Vec3 } from '../../src/core/math/vec3';
import { currentFilter } from './helpers/r09-lag';
import { estimate, layouts, move, simulate, type CalErr, type Traj, type Truth, type V } from './helpers/viewer-sim';

const P = 0.005; // reference pitch (spec S3)
const DEG = 180 / Math.PI;
const norm = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };
const angDeg = (a: Vec3, b: Vec3) => Math.acos(Math.min(1, Math.max(-1, dot(norm(a), norm(b))))) * DEG;

/** independent ground truth: lattice columns around the anchor, near the crease (where the two displays meet) */
function truthGrid(L: SpatialLayout): { pts: Vec3[]; cols: Vec3[][]; foldZ: number } {
  const A = L.stageAnchor;
  const lo = L.dual!.lower;
  const foldZ = Math.min(lo.pa[2], lo.pc[2]);
  const cols: Vec3[][] = [];
  for (const i of [-6, 0, 6]) {
    const col: Vec3[] = [];
    for (let j = Math.floor((foldZ + 0.04 - A[2]) / P); A[2] + j * P >= foldZ - 0.06; j--) col.push([A[0] + i * P, 0, A[2] + j * P]);
    cols.push(col);
  }
  return { pts: cols.flat(), cols, foldZ };
}

/** CSS pixel + plane id of W rendered from eye E with layout L (off-axis projection = ray / plane intersection) */
function render(W: Vec3, E: Vec3, L: SpatialLayout): { id: string; su: number; sv: number } | null {
  const d = sub(W, E);
  for (const p of L.planes) {
    const u = sub(p.plane.pb, p.plane.pa), v = sub(p.plane.pc, p.plane.pa), n = cross(u, v);
    const den = dot(n, d);
    if (Math.abs(den) < 1e-12) continue;
    const t = dot(n, sub(p.plane.pa, E)) / den;
    if (t <= 0) continue;
    const X: Vec3 = [E[0] + d[0] * t, E[1] + d[1] * t, E[2] + d[2] * t];
    const w = sub(X, p.plane.pa);
    const su = dot(w, u) / dot(u, u), sv = dot(w, v) / dot(v, v);
    if (su < 0 || su > 1 || sv < 0 || sv > 1) continue;
    // CSS position on the full viewport
    return { id: p.id, su: p.rect.x + su * p.rect.w, sv: p.rect.y + (1 - sv) * p.rect.h };
  }
  return null;
}
/** where that CSS pixel physically is (TRUE layout) */
function physical(px: { id: string; su: number; sv: number }, L: SpatialLayout): Vec3 | null {
  const p = L.planes.find((q) => q.id === px.id) ?? L.planes.find((q) => px.sv >= q.rect.y && px.sv <= q.rect.y + q.rect.h);
  if (!p) return null;
  const su = (px.su - p.rect.x) / p.rect.w, sv = 1 - (px.sv - p.rect.y) / p.rect.h;
  const u = sub(p.plane.pb, p.plane.pa), v = sub(p.plane.pc, p.plane.pa);
  return [p.plane.pa[0] + u[0] * su + v[0] * sv, p.plane.pa[1] + u[1] * su + v[1] * sv, p.plane.pa[2] + u[2] * su + v[2] * sv];
}

interface Defect { shiftBackX?: number; backDropM?: number; slideM?: number }
function perceive(W: Vec3, foldZ: number, d: Defect): Vec3 {
  let w: Vec3 = W;
  if (d.shiftBackX && W[2] < foldZ) w = [w[0] + d.shiftBackX, w[1], w[2]];
  if (d.backDropM && W[2] < foldZ) w = [w[0], w[1] - d.backDropM, w[2]];
  if (d.slideM) w = [w[0] + d.slideM, w[1], w[2]];
  return w;
}

/** metrics for one frame: production eye / layout vs truth */
function frame(app: SpatialLayout, phys: SpatialLayout, prodEye: Vec3, trueEye: Vec3, d: Defect = {}) {
  const g = truthGrid(phys);
  const errs: number[] = [];
  const seen = new Map<Vec3, Vec3>();
  for (const W of g.pts) {
    const px = render(perceive(W, g.foldZ, d), prodEye, app);
    if (!px) continue;
    const S = physical(px, phys);
    if (!S) continue;
    seen.set(W, S);
    errs.push(angDeg(sub(S, trueEye), sub(W, trueEye)));
  }
  // cross-crease kink of each column, in the observer's own perspective image (straight lines stay straight)
  const f = norm(sub(phys.stageAnchor, trueEye));
  const r = norm(cross(f, [0, 1, 0]));
  const up = cross(r, f);
  const img = (S: Vec3) => { const q = sub(S, trueEye); const z = dot(q, f); return [dot(q, r) / z, dot(q, up) / z]; };
  const dirOf = (pts: number[][]) => { const a = pts[0], b = pts[pts.length - 1]; return Math.atan2(b[1] - a[1], b[0] - a[0]) * DEG; };
  let kink = 0;
  let pitchErr = 0;
  for (const col of g.cols) {
    const front = col.filter((W) => W[2] > g.foldZ + 0.002 && seen.has(W)).map((W) => img(seen.get(W)!));
    const back = col.filter((W) => W[2] < g.foldZ - 0.002 && seen.has(W)).map((W) => img(seen.get(W)!));
    if (front.length < 2 || back.length < 2) continue;
    let k = Math.abs(dirOf(front) - dirOf(back));
    if (k > 90) k = 180 - k;
    kink = Math.max(kink, k);
    // adjacent pitch across the crease: the last front and the first back dot
    const lastF = col.filter((W) => W[2] > g.foldZ && seen.has(W)).pop()!;
    const firstB = col.find((W) => W[2] < g.foldZ && seen.has(W))!;
    const want = angDeg(sub(lastF, trueEye), sub(firstB, trueEye));
    const got = angDeg(sub(seen.get(lastF)!, trueEye), sub(seen.get(firstB)!, trueEye));
    pitchErr = Math.max(pitchErr, Math.abs(got - want) / want);
  }
  errs.sort((a, b) => a - b);
  // stage centre (ring) drift: the anchor rendered and re-seen
  const A = phys.stageAnchor;
  const pa = render(perceive(A, g.foldZ, d), prodEye, app);
  const centre = pa ? angDeg(sub(physical(pa, phys)!, trueEye), sub(A, trueEye)) : NaN;
  return { max: errs[errs.length - 1], p95: errs[Math.floor(errs.length * 0.95)], kink, pitchErr, centre, n: errs.length };
}

const pass = (m: ReturnType<typeof frame>) => m.max <= 0.05 && m.p95 <= 0.02 && m.kink <= 0.05 && m.pitchErr <= 0.05;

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
