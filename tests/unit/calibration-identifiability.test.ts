/**
 * D06-C §C2 / AC-VC-1…4 — which calibration parameter is visible from where, with which pattern
 * (docs/DIRECTIVE_06_SPEC.md). Rules are the spec's; this test only measures and classifies.
 * Observer reconstruction: production renders with its (faulty) layout and its estimated eye; the observer at the
 * TRUE eye sees each pixel where it physically is.
 */
import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { computeLayout, type SpatialLayout } from '../../src/core/geometry/layout';
import { cross, dot, sub, type Vec3 } from '../../src/core/math/vec3';
import { physical, render } from './helpers/observer';
import { calFor, estimate, layouts, type CalErr, type Truth } from './helpers/viewer-sim';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot();

const DEG = 180 / Math.PI;
const H = 951;
const truth: Truth = { side: 'left', hingeDeg: 110 };
const VIEWS: Record<string, Vec3> = { centre: [0, 0.25, 0.42], left: [-0.1, 0.25, 0.42], right: [0.1, 0.25, 0.42], low: [0, 0.18, 0.42], high: [0, 0.32, 0.42], near: [0, 0.25, 0.35], far: [0, 0.25, 0.5] };

type Fault = { name: string; app: SpatialLayout; phys: SpatialLayout; prodEye: (v: Vec3) => Vec3 };
function fault(name: string, e: CalErr = {}, post?: (p: Vec3, v: Vec3) => Vec3, appOverride?: (cal: ReturnType<typeof calFor>) => SpatialLayout): Fault {
  const l = layouts(truth, e);
  const app = appOverride ? appOverride(calFor(truth, e)) : l.app;
  return { name, app, phys: l.phys, prodEye: (v) => { const p = estimate(app, v as never, truth, e) as unknown as Vec3; return post ? post(p, v) : p; } };
}
const FAULTS: Fault[] = [
  fault('hinge 5°', { hingeErrDeg: 5 }),
  fault('crease 3 px', {}, undefined, (cal) => computeLayout({ ...cal, foldYCss: H / 2 + 3, foldBasisHCss: H }, { viewportW: 669, viewportH: H, segments: [], estimatedFoldY: H / 2, hingeAngleDeg: truth.hingeDeg, cameraRole: 'inner' })),
  fault('screen scale 2 %', { scaleErr: 0.02 }),
  fault('camera inset 5 mm', { insetErrMm: 5 }),
  fault('camera fold distance 5 mm', { fromFoldErrMm: 5 }),
  fault('HFOV 5°', { hfovErrDeg: 5 }),
  fault('IPD 5 mm (distance scale)', { ipdErrM: 0.005 }),
  fault('lateral gain 10 %', { xScale: 0.1 }),
  fault('lateral eye correction 5 mm', {}, (p) => [p[0] + 0.005, p[1], p[2]]),
  fault('mirror flip', {}, (p) => [-p[0], p[1], p[2]]),
  fault('camera side swap', {}, undefined, (cal) => computeLayout({ ...cal, cameraSideWhenUp: 'right' }, { viewportW: 669, viewportH: H, segments: [], estimatedFoldY: H / 2, hingeAngleDeg: truth.hingeDeg, cameraRole: 'inner' })),
];

/** independent true-world patterns (metres) around the stage anchor / crease */
function patterns(L: SpatialLayout): Record<string, Vec3[][]> {
  const A = L.stageAnchor;
  const fz = Math.min(L.dual!.lower.pa[2], L.dual!.lower.pc[2]);
  const line = (x: number) => { const out: Vec3[] = []; for (let z = fz + 0.04; z >= fz - 0.06; z -= 0.005) out.push([A[0] + x, 0, z]); return out; };
  const diag = (s: number) => { const out: Vec3[] = []; for (let t = -0.04; t <= 0.04; t += 0.005) out.push([A[0] + s * t, 0, fz - t]); return out; };
  const ring: Vec3[] = Array.from({ length: 48 }, (_, i) => [A[0] + 0.03 * Math.cos((i / 48) * Math.PI * 2), 0, A[2] + 0.03 * Math.sin((i / 48) * Math.PI * 2)] as Vec3);
  const crossPts: Vec3[] = []; for (let t = -0.03; t <= 0.03; t += 0.005) crossPts.push([A[0] + t, 0, A[2]], [A[0], 0, A[2] + t]);
  const lattice: Vec3[] = []; for (let x = -0.04; x <= 0.04; x += 0.01) for (let z = fz + 0.04; z >= fz - 0.06; z -= 0.01) lattice.push([A[0] + x, 0, z]);
  return {
    'A centre line': [line(0)],
    'B side lines': [line(-0.02), line(0.02)],
    'C diagonals': [diag(1), diag(-1)],
    'D ring + cross': [ring, crossPts],
    'E lattice': [lattice],
    'F star–ring': [[[A[0], 0.04, fz - 0.06]]],
  };
}

/** perceived 2D image-plane displacement (deg) of each point, plus cross-crease kink of each polyline */
function measure(f: Fault, view: Vec3, pts: Vec3[][], fz: number, lines: boolean) {
  const E = view;
  const pe = f.prodEye(view);
  const fwd = (() => { const d = sub(f.phys.stageAnchor, E); const l = Math.hypot(...d); return [d[0] / l, d[1] / l, d[2] / l] as Vec3; })();
  const r0 = cross(fwd, [0, 1, 0]); const rl = Math.hypot(...r0); const right: Vec3 = [r0[0] / rl, r0[1] / rl, r0[2] / rl];
  const up = cross(right, fwd);
  const img = (S: Vec3) => { const q = sub(S, E); const z = dot(q, fwd); return [Math.atan(dot(q, right) / z) * DEG, Math.atan(dot(q, up) / z) * DEG]; };
  const disp: number[][] = [];
  let max = 0, kink = 0;
  for (const poly of pts) {
    const seen: (number[] | null)[] = poly.map((W) => { const px = render(W, pe, f.app); const S = px && physical(px, f.phys); return S ? img(S) : null; });
    poly.forEach((W, i) => { const s = seen[i]; if (!s) return; const t = img(W); const d = [s[0] - t[0], s[1] - t[1]]; disp.push(d); max = Math.max(max, Math.hypot(d[0], d[1])); });
    if (lines && poly.length > 4) { // cross-crease kink only for the straight-line patterns (A, B, C)
      const front = poly.map((W, i) => [W, seen[i]] as const).filter(([W, s]) => s && W[2] > fz + 0.002).map(([, s]) => s!);
      const back = poly.map((W, i) => [W, seen[i]] as const).filter(([W, s]) => s && W[2] < fz - 0.002).map(([, s]) => s!);
      if (front.length >= 2 && back.length >= 2) {
        const dir = (p: number[][]) => Math.atan2(p[p.length - 1][1] - p[0][1], p[p.length - 1][0] - p[0][0]) * DEG;
        let k = Math.abs(dir(front) - dir(back)); if (k > 90) k = 180 - k;
        kink = Math.max(kink, k);
      }
    }
  }
  return { max, kink, disp };
}

const VIS = 0.1;
describe('D06-C identifiability (AC-VC-1…4)', () => {
  const base = layouts(truth);
  const fz = Math.min(base.phys.dual!.lower.pa[2], base.phys.dual!.lower.pc[2]);
  const P = patterns(base.phys);
  const table: Record<string, unknown>[] = [];
  const fields: Record<string, Record<string, number[][]>> = {};
  for (const f of FAULTS)
    it(f.name, () => {
      const row: Record<string, unknown> = { error: f.name };
      const visibleAt: Record<string, string[]> = {};
      fields[f.name] = {};
      for (const [vn, v] of Object.entries(VIEWS)) {
        visibleAt[vn] = [];
        for (const [pn, pts] of Object.entries(P)) {
          const m = measure(f, v, pts, fz, /^[ABC] /.test(pn));
          if (Math.max(m.max, m.kink) >= VIS) visibleAt[vn].push(pn);
          if (pn === 'E lattice') fields[f.name][vn] = m.disp;
          row[`${vn}|${pn}`] = +Math.max(m.max, m.kink).toFixed(3);
        }
      }
      const centre = visibleAt.centre.length > 0;
      const side = visibleAt.left.length > 0 || visibleAt.right.length > 0;
      const any = Object.values(visibleAt).some((a) => a.length);
      row.class = centre ? 'single-view' : side ? 'multi-view' : any ? 'multi-view (height / distance)' : 'estimate only';
      row.centrePatterns = visibleAt.centre;
      row.sidePatterns = [...new Set([...visibleAt.left, ...visibleAt.right])];
      table.push(row);
      console.log(`[C2] ${f.name}: ${row.class} · centre ${JSON.stringify(visibleAt.centre)} · sides ${JSON.stringify(row.sidePatterns)} · centre max ${Math.max(...Object.entries(row).filter(([k]) => k.startsWith('centre|')).map(([, v]) => v as number)).toFixed(3)}° · side max ${Math.max(...Object.entries(row).filter(([k]) => k.startsWith('left|') || k.startsWith('right|')).map(([, v]) => v as number)).toFixed(3)}°`);
      expect(row.class).toBeTruthy();
    });
  it('confounded pairs (correcting b removes ≥ 70 % of a at every viewpoint)', () => {
    const names = Object.keys(fields);
    const pairs: string[] = [];
    for (const a of names) for (const b of names) {
      if (a === b) continue;
      let ok = true, any = false;
      // one scalar k for all viewpoints (the same physical correction everywhere)
      let num = 0, den = 0;
      for (const vn of Object.keys(VIEWS)) { const A = fields[a][vn], B = fields[b][vn]; for (let i = 0; i < Math.min(A.length, B.length); i++) { num += A[i][0] * B[i][0] + A[i][1] * B[i][1]; den += B[i][0] ** 2 + B[i][1] ** 2; } }
      if (den < 1e-12) continue;
      const k = -num / den;
      for (const vn of Object.keys(VIEWS)) {
        const A = fields[a][vn], B = fields[b][vn];
        let ea = 0, er = 0;
        for (let i = 0; i < Math.min(A.length, B.length); i++) { ea += A[i][0] ** 2 + A[i][1] ** 2; er += (A[i][0] + k * B[i][0]) ** 2 + (A[i][1] + k * B[i][1]) ** 2; }
        if (ea < (VIS * VIS) * A.length * 0.01) continue; // a invisible here: nothing to cancel
        any = true;
        if (Math.sqrt(er / ea) > 0.3) ok = false;
      }
      if (ok && any) pairs.push(`${a} ⇄ ${b} (k=${k.toFixed(2)})`);
    }
    console.log('[C2 confounded]', JSON.stringify(pairs));
    mkdirSync(`${EV_ROOT}/d06c`, { recursive: true });
    writeFileSync(`${EV_ROOT}/d06c/identifiability.json`, JSON.stringify({ rule: 'visible ≥ 0.1° (deg) at a viewpoint', views: VIEWS, table, confounded: pairs }, null, 1));
    expect(Array.isArray(pairs)).toBe(true);
  });
});
