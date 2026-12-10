/**
 * Generalized Perspective Projection (Robert Kooima, 2008/2009).
 *
 * Given a physical screen rectangle in world space (corners pa = lower-left,
 * pb = lower-right, pc = upper-left, as seen by the viewer) and an eye position pe,
 * build the asymmetric (off-axis) frustum whose image plane coincides exactly with
 * the screen. A world point that lies ON the screen plane projects to the screen
 * pixel at its physical location, independent of the eye position — this is what
 * makes two physically adjacent screens geometrically continuous at their shared edge.
 *
 * Matrices are column-major number[16] (OpenGL / three.js Matrix4.fromArray layout).
 */
import { type Vec3, cross, dot, normalize, sub } from './vec3';

export type Mat4 = number[]; // length 16, column-major

export interface ScreenPlane {
  /** lower-left corner (viewer's view) */
  pa: Vec3;
  /** lower-right corner */
  pb: Vec3;
  /** upper-left corner */
  pc: Vec3;
}

export interface OffAxisResult {
  /** frustum extents on the near plane */
  left: number;
  right: number;
  bottom: number;
  top: number;
  near: number;
  far: number;
  /** distance from eye to the screen plane along the screen normal (> 0 when eye is in front) */
  eyeDistance: number;
  /** screen orthonormal basis */
  vr: Vec3;
  vu: Vec3;
  vn: Vec3;
  /** projection-only matrix (glFrustum) */
  projection: Mat4;
  /** world → eye(screen-aligned) view matrix: M^T · T(-pe) */
  view: Mat4;
  /** camera world matrix (inverse of view): T(pe) · M */
  cameraWorld: Mat4;
}

export function screenBasis(s: ScreenPlane): { vr: Vec3; vu: Vec3; vn: Vec3 } {
  const vr = normalize(sub(s.pb, s.pa));
  const vu = normalize(sub(s.pc, s.pa));
  const vn = normalize(cross(vr, vu));
  return { vr, vu, vn };
}

export function frustum(l: number, r: number, b: number, t: number, n: number, f: number): Mat4 {
  // column-major glFrustum
  return [
    (2 * n) / (r - l), 0, 0, 0,
    0, (2 * n) / (t - b), 0, 0,
    (r + l) / (r - l), (t + b) / (t - b), -(f + n) / (f - n), -1,
    0, 0, (-2 * f * n) / (f - n), 0,
  ];
}

/** Minimum eye–plane distance (metres) used to keep the frustum finite when the eye approaches/crosses the plane. */
export const MIN_EYE_DISTANCE = 0.02;

export function generalizedPerspective(
  s: ScreenPlane,
  pe: Vec3,
  near: number,
  far: number,
): OffAxisResult {
  const { vr, vu, vn } = screenBasis(s);
  const va = sub(s.pa, pe);
  const vb = sub(s.pb, pe);
  const vc = sub(s.pc, pe);
  const rawD = -dot(va, vn);
  // An eye behind (or on) a display cannot see it; clamp to keep the math defined.
  const d = Math.max(rawD, MIN_EYE_DISTANCE);
  const k = near / d;
  const left = dot(vr, va) * k;
  const right = dot(vr, vb) * k;
  const bottom = dot(vu, va) * k;
  const top = dot(vu, vc) * k;
  const projection = frustum(left, right, bottom, top, near, far);
  // M^T (rows = basis) then translate by -pe
  const tx = -dot(vr, pe);
  const ty = -dot(vu, pe);
  const tz = -dot(vn, pe);
  const view: Mat4 = [
    vr[0], vu[0], vn[0], 0,
    vr[1], vu[1], vn[1], 0,
    vr[2], vu[2], vn[2], 0,
    tx, ty, tz, 1,
  ];
  const cameraWorld: Mat4 = [
    vr[0], vr[1], vr[2], 0,
    vu[0], vu[1], vu[2], 0,
    vn[0], vn[1], vn[2], 0,
    pe[0], pe[1], pe[2], 1,
  ];
  return { left, right, bottom, top, near, far, eyeDistance: rawD, vr, vu, vn, projection, view, cameraWorld };
}

export function mulMat4(a: Mat4, b: Mat4): Mat4 {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}

/** Transform a world point by (projection · view) and perspective-divide → NDC [-1,1]^3. */
export function projectToNdc(res: OffAxisResult, p: Vec3): Vec3 {
  const m = mulMat4(res.projection, res.view);
  const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  return [x / w, y / w, z / w];
}

/** Where on the physical screen (u,v ∈ [0,1], origin lower-left) a world point appears. */
export function projectToScreenUV(res: OffAxisResult, p: Vec3): [number, number] {
  const ndc = projectToNdc(res, p);
  return [(ndc[0] + 1) / 2, (ndc[1] + 1) / 2];
}
