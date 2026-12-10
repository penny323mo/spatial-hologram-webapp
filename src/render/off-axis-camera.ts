/**
 * Off-Axis Projection Engine (three.js binding). A plain THREE.Camera whose projection and
 * world matrices are set directly from the generalized perspective projection. Automatic
 * matrix updates are disabled so three.js can never overwrite them.
 */
import * as THREE from 'three';
import { generalizedPerspective, type OffAxisResult, type ScreenPlane } from '../core/math/kooima';
import type { Vec3 } from '../core/math/vec3';

export class OffAxisCamera extends THREE.Camera {
  last: OffAxisResult | null = null;
  constructor() {
    super();
    this.matrixAutoUpdate = false;
    this.matrixWorldAutoUpdate = false;
  }

  apply(plane: ScreenPlane, eye: Vec3, near: number, far: number): OffAxisResult {
    const r = generalizedPerspective(plane, eye, near, far);
    this.projectionMatrix.fromArray(r.projection);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
    this.matrix.fromArray(r.cameraWorld);
    this.matrixWorld.copy(this.matrix);
    this.matrixWorldInverse.fromArray(r.view);
    this.matrix.decompose(this.position, this.quaternion, this.scale);
    this.last = r;
    return r;
  }
}
