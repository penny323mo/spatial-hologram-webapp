/**
 * SpatialPoseFusion Engine (Addendum 01, C1).
 *
 * The under-display camera is embedded in a MOVING display plane, so its world pose depends on
 * the hinge angle. A face observation is only meaningful together with the camera pose at the
 * moment the frame was captured:
 *
 *   eye_world = CameraToWorld(pose(θ(t_capture))) · eye_camera(t_capture)
 *
 * Using θ interpolated at the capture timestamp (AngleHistory.at) means a hinge rotation with a
 * still head produces a moving eye_camera AND a matching moving camera pose → eye_world stays
 * put (FUSION-02). Head motion at a fixed angle changes only eye_camera (FUSION-01). Both
 * together compose correctly (FUSION-03). When tracking drops out, the last eye is held in WORLD
 * space, so hinge changes keep updating the display planes without moving the eye (FUSION-05).
 *
 * World frame is anchored to the LOWER display (the table half). Moving the whole phone moves the
 * world with it — exactly what the viewer sees, because the stage is attached to the phone.
 * Whole-device motion never enters the hinge angle unless the P2 IMU estimator is used (its
 * at-rest guard is the mitigation; see RISKS R-15).
 */
import type { Calibration, CameraRole } from '../calibration/calibration';
import { cameraToWorld, computeLayout, type LayoutInput, type SpatialLayout } from '../core/geometry/layout';
import type { Vec3 } from '../core/math/vec3';

export type BaseLayoutInput = Omit<LayoutInput, 'hingeAngleDeg' | 'cameraRole'>;

export class LayoutCache {
  private key = '';
  private value: SpatialLayout | null = null;
  computations = 0;
  get(cal: Calibration, base: BaseLayoutInput, angle: number, role: CameraRole, calVersion: number): SpatialLayout {
    const k = `${calVersion}|${base.viewportW}x${base.viewportH}|${JSON.stringify(base.segments)}|${base.estimatedFoldY}|${angle.toFixed(3)}|${role}`;
    if (k !== this.key || !this.value) {
      this.value = computeLayout(cal, { ...base, hingeAngleDeg: angle, cameraRole: role });
      this.key = k;
      this.computations++;
    }
    return this.value;
  }
}

export interface FusedEye {
  world: Vec3;
  angleUsedDeg: number;
  cameraPosition: Vec3;
  /** |θ(capture) − θ(now)| — how much the hinge moved between capture and use */
  angleSkewDeg: number;
}

/** Pure fusion step. `angleAtCapture` must come from the hinge history at the frame timestamp. */
export function fuseEye(
  cal: Calibration,
  base: BaseLayoutInput,
  role: CameraRole,
  eyeCamera: readonly [number, number, number],
  angleAtCapture: number,
  angleNow: number,
): FusedEye {
  const layout = computeLayout(cal, { ...base, hingeAngleDeg: angleAtCapture, cameraRole: role });
  return {
    world: cameraToWorld(layout, eyeCamera),
    angleUsedDeg: angleAtCapture,
    cameraPosition: layout.camera.position,
    angleSkewDeg: Math.abs(angleAtCapture - angleNow),
  };
}

/** One immutable per-frame snapshot shared by BOTH display planes (C1 / AC-F03). */
export interface FrameSnapshot {
  frameId: number;
  t: number;
  hingeAngleDeg: number;
  eye: Vec3;
  layout: SpatialLayout;
}
