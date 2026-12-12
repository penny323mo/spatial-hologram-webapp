/**
 * Directive 06-S §S3 — the reference ground lattice Λ: ONE world-space grid on the ground plane y = 0 (the lower
 * display surface continued behind the hinge), one origin (the stage anchor = ring centre), one physical pitch,
 * no jitter, no per-panel origin. Both displays draw the same buffer through their own off-axis camera.
 */
import type { Vec3 } from '../core/math/vec3';

/** physical pitch of the reference lattice (m) */
export const LATTICE_PITCH = 0.005;
/** how far the ground runs behind the crease (m) */
export const LATTICE_BACK_M = 0.45;

export interface LatticeExtent {
  x0: number;
  x1: number;
  /** nearest z (toward the viewer) */
  zNear: number;
  /** farthest z (behind the crease) */
  zFar: number;
}

/** lattice nodes (A.x + i·p, 0, A.z + j·p) inside the extent, row by row from near to far */
export function latticePoints(anchor: Vec3, e: LatticeExtent, pitch = LATTICE_PITCH): Vec3[] {
  const out: Vec3[] = [];
  const i0 = Math.ceil((e.x0 - anchor[0]) / pitch - 1e-9);
  const i1 = Math.floor((e.x1 - anchor[0]) / pitch + 1e-9);
  const j0 = Math.ceil((e.zFar - anchor[2]) / pitch - 1e-9);
  const j1 = Math.floor((e.zNear - anchor[2]) / pitch + 1e-9);
  for (let j = j1; j >= j0; j--) for (let i = i0; i <= i1; i++) out.push([anchor[0] + i * pitch, 0, anchor[2] + j * pitch]);
  return out;
}

/** brightness: a fixed function of world position only (fades with distance from the anchor) */
export function latticeBrightness(p: Vec3, anchor: Vec3, falloffM = 0.16): number {
  const d = Math.hypot(p[0] - anchor[0], p[2] - anchor[2]);
  return Math.max(0.18, Math.exp(-d / falloffM));
}
