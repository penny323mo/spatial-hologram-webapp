/**
 * Device Geometry Engine.
 *
 * WORLD COORDINATE SYSTEM (metres, right-handed):
 *   origin  = centre of the hinge line (the physical fold)
 *   +X      = viewer's right, along the hinge
 *   +Y      = up, perpendicular to the LOWER (table-resting) display
 *   +Z      = towards the viewer, across the lower display
 *
 * The LOWER display lies in the y = 0 plane, spanning z ∈ [hingeGap/2, hingeGap/2 + lowerDepth].
 * The UPPER display starts at the hinge and rises along
 *   u(φ) = (0, sin φ, −cos φ),  φ = 180° − hingeAngle
 * where hingeAngle is the INTERIOR angle between the two display surfaces
 * (180° = flat/fully open, 90° = upper display vertical, "laptop/L" pose).
 */
import { type Vec3, add, cross, scale, v3 } from '../math/vec3';
import type { ScreenPlane } from '../math/kooima';

export const DEG = Math.PI / 180;

export interface PhysicalLayout {
  /** interior hinge angle in degrees, 90..180 */
  hingeAngleDeg: number;
  /** physical width (along the hinge) of each display segment, metres */
  widthM: number;
  /** upper segment height (hinge → top edge), metres */
  upperHeightM: number;
  /** lower segment depth (hinge → near edge), metres */
  lowerDepthM: number;
  /** total inactive band across the fold (both sides combined), metres */
  hingeGapM: number;
}

export interface DualPlaneGeometry {
  upper: ScreenPlane;
  lower: ScreenPlane;
  /** unit vector up the upper display */
  upperUp: Vec3;
  /** outward normal of the upper display (towards viewer) */
  upperNormal: Vec3;
  /** hinge line end-points (world) */
  hingeLeft: Vec3;
  hingeRight: Vec3;
}

export function clampHingeAngle(deg: number): number {
  if (!Number.isFinite(deg)) return 120;
  return Math.min(180, Math.max(60, deg));
}

export function upperDirection(hingeAngleDeg: number): Vec3 {
  const phi = (180 - clampHingeAngle(hingeAngleDeg)) * DEG;
  return v3(0, Math.sin(phi), -Math.cos(phi));
}

export function buildDualPlane(l: PhysicalLayout): DualPlaneGeometry {
  const hw = l.widthM / 2;
  const g = l.hingeGapM / 2;
  const u = upperDirection(l.hingeAngleDeg);
  const x = v3(1, 0, 0);
  // Upper display: bottom edge sits g along the upper surface from the hinge.
  const upperBottomCentre = scale(u, g);
  const upperPa = add(upperBottomCentre, v3(-hw, 0, 0));
  const upper: ScreenPlane = {
    pa: upperPa,
    pb: add(upperBottomCentre, v3(hw, 0, 0)),
    pc: add(upperPa, scale(u, l.upperHeightM)),
  };
  // Lower display as seen by the viewer: "bottom" edge is the near edge (z max), "top" edge is the hinge.
  const lower: ScreenPlane = {
    pa: v3(-hw, 0, g + l.lowerDepthM),
    pb: v3(hw, 0, g + l.lowerDepthM),
    pc: v3(-hw, 0, g),
  };
  return {
    upper,
    lower,
    upperUp: u,
    upperNormal: cross(x, u),
    hingeLeft: v3(-hw, 0, 0),
    hingeRight: v3(hw, 0, 0),
  };
}

/**
 * Map a point given in upper-display-local coordinates (metres; s along +X from the
 * display's horizontal centre, t up the display from its bottom edge, n out of the display)
 * to world. Used to place the front camera which is embedded in the upper display.
 */
export function upperLocalToWorld(geo: DualPlaneGeometry, s: number, t: number, n = 0): Vec3 {
  const bottomCentre = scale(add(geo.upper.pa, geo.upper.pb), 0.5);
  return add(add(add(bottomCentre, v3(s, 0, 0)), scale(geo.upperUp, t)), scale(geo.upperNormal, n));
}
