/**
 * Pure eye-continuity helpers (unit-tested): world-space hold after tracking loss, and the
 * blend used on re-acquisition so the eye never jumps (AUDIT-FUSION MEDIUM-2).
 */
import { type Vec3, lerp3 } from '../core/math/vec3';

export const HOLD_MS = 500;
export const EASE_MS = 1200;
export const REACQUIRE_MS = 300;

const smooth = (t: number) => t * t * (3 - 2 * t);

/** eye shown `sinceMs` after loss: held for HOLD_MS, then eased to the default eye */
export function heldEye(last: Vec3, defaultEye: Vec3, sinceMs: number): Vec3 {
  const t = Math.min(1, Math.max(0, (sinceMs - HOLD_MS) / EASE_MS));
  return lerp3(last, defaultEye, smooth(t));
}

/** blend from the displayed eye to the freshly tracked eye, k ∈ [0,1] */
export function reacquireEye(from: Vec3, to: Vec3, k: number): Vec3 {
  return lerp3(from, to, smooth(Math.min(1, Math.max(0, k))));
}
