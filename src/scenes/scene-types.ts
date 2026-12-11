import type * as THREE from 'three';
import type { SpatialLayout } from '../core/geometry/layout';
import type { Vec3 } from '../core/math/vec3';
import type { QualitySettings } from '../perf/adaptive-performance';
import type { OffAxisCamera } from '../render/off-axis-camera';

export interface SceneContext {
  layout: SpatialLayout;
  /** characteristic content size in metres (≈ character height), already × worldScale */
  unit: number;
  eye: Vec3;
  quality: QualitySettings;
}

export interface SpatialScene {
  readonly id: 'proof' | 'depth' | 'lab' | 'dancer' | 'companion';
  readonly title: string;
  readonly root: THREE.Group;
  /** names of selectable motions (may be empty) */
  motions(): string[];
  currentMotion(): string;
  setMotion(name: string): void;
  /** world-space layout changed (fold angle, viewport, calibration) */
  relayout(ctx: SceneContext): void;
  /** cheap per-frame geometry update when ONLY the hinge angle changed (no rebuild) */
  updateGeometry?(layout: SpatialLayout): void;
  update(dt: number, t: number, ctx: SceneContext): void;
  /** T1-6: something still moves while the show is paused (an easing, a reaction) → keep drawing */
  busy?(): boolean;
  setQuality(q: QualitySettings): void;
  /** a tap ray in world space; return true if consumed */
  onTap?(ray: THREE.Ray): boolean;
  /** optional reflection pre-pass for floor planes */
  prePass?(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: OffAxisCamera, planeId: string): void;
  activate?(): void;
  deactivate?(): void;
}

export function sceneUnit(layout: SpatialLayout, worldScale: number): number {
  if (layout.dual) {
    const up = layout.dual.upper;
    const h = Math.hypot(up.pc[0] - up.pa[0], up.pc[1] - up.pa[1], up.pc[2] - up.pa[2]);
    return Math.max(0.03, h * 1.05) * worldScale;
  }
  return Math.max(0.05, layout.viewportM.h * 0.62) * worldScale;
}
