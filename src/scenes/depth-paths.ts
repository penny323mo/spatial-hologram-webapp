import * as THREE from 'three';

/** sphere radius in units of the stage height H */
export const SPHERE_RADIUS_H = 0.07;
/** clearance between the sphere bottom and the stage floor (y = 0), units of H */
export const SPHERE_FLOOR_CLEARANCE_H = 0.01;

/**
 * 「光球路徑」 control points (world, units of H, stage origin). Every point and the whole
 * centripetal Catmull-Rom curve keeps the sphere bottom above the floor (no floor penetration).
 */
export function spherePath(H: number, foldRelZ: number): THREE.CatmullRomCurve3 {
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x * H, y * H, z * H);
  return new THREE.CatmullRomCurve3([
    P(0, 0.55, -0.45), // behind the character
    P(0.42, 0.55, -0.05), // past its side
    P(0.12, 0.5, 0.3), // in front of the torso
    P(0, 0.7, 0.75), // towards the viewer
    P(-0.2, SPHERE_RADIUS_H + SPHERE_FLOOR_CLEARANCE_H + 0.01, 0.55), // down to the lower display (shadow grows / darkens)
    new THREE.Vector3(-0.35 * H, 1.05 * H, Math.max(foldRelZ, -H * 0.6)), // up across the fold
    P(-0.25, 0.75, -0.4), // behind again
  ], true, 'centripetal');
}

/** lowest allowed sphere-centre height (runtime guard against spline undershoot) */
export const sphereMinCentreY = (H: number): number => H * (SPHERE_RADIUS_H + SPHERE_FLOOR_CLEARANCE_H);
