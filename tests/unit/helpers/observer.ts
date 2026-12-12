/** D06-S observer reconstruction helpers (shared by observer-continuity and perceptual-sensitivity tests). */
import type { SpatialLayout } from '../../../src/core/geometry/layout';
import { cross, dot, sub, type Vec3 } from '../../../src/core/math/vec3';

export const P = 0.005; // reference pitch (spec S3)
const DEG = 180 / Math.PI;
const norm = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };
const angDeg = (a: Vec3, b: Vec3) => Math.acos(Math.min(1, Math.max(-1, dot(norm(a), norm(b))))) * DEG;

/** independent ground truth: lattice columns around the anchor, near the crease (where the two displays meet) */
export function truthGrid(L: SpatialLayout): { pts: Vec3[]; cols: Vec3[][]; foldZ: number } {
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
export function render(W: Vec3, E: Vec3, L: SpatialLayout): { id: string; su: number; sv: number } | null {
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
export function physical(px: { id: string; su: number; sv: number }, L: SpatialLayout): Vec3 | null {
  const p = L.planes.find((q) => q.id === px.id) ?? L.planes.find((q) => px.sv >= q.rect.y && px.sv <= q.rect.y + q.rect.h);
  if (!p) return null;
  const su = (px.su - p.rect.x) / p.rect.w, sv = 1 - (px.sv - p.rect.y) / p.rect.h;
  const u = sub(p.plane.pb, p.plane.pa), v = sub(p.plane.pc, p.plane.pa);
  return [p.plane.pa[0] + u[0] * su + v[0] * sv, p.plane.pa[1] + u[1] * su + v[1] * sv, p.plane.pa[2] + u[2] * su + v[2] * sv];
}

export interface Defect { shiftBackX?: number; backDropM?: number; slideM?: number }
export function perceive(W: Vec3, foldZ: number, d: Defect): Vec3 {
  let w: Vec3 = W;
  if (d.shiftBackX && W[2] < foldZ) w = [w[0] + d.shiftBackX, w[1], w[2]];
  if (d.backDropM && W[2] < foldZ) w = [w[0], w[1] - d.backDropM, w[2]];
  if (d.slideM) w = [w[0] + d.slideM, w[1], w[2]];
  return w;
}

/** metrics for one frame: production eye / layout vs truth */
export function frame(app: SpatialLayout, phys: SpatialLayout, prodEye: Vec3, trueEye: Vec3, d: Defect = {}) {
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

export const pass = (m: ReturnType<typeof frame>) => m.max <= 0.05 && m.p95 <= 0.02 && m.kink <= 0.05 && m.pitchErr <= 0.05;

