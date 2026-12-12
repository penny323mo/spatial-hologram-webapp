/**
 * Directive 06-S AC-SC-05 / 06 / 07 — foot planting. While a foot is in contact with the stage it stays where
 * it touched down (world position AND heading); the leg follows with an analytic two-bone IK (hip → knee →
 * ankle). A foot lifted by the motion is released with a short blend. When the body turns or travels too far
 * from a planted foot (一直望住我, spins, steps), the foot takes a quick step to its new place instead of sliding.
 * Breathing, weight shift and expressions stay; the character's scale and the projection are untouched.
 */
import * as THREE from 'three';

export interface LegBones {
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  foot: THREE.Object3D;
  toes: THREE.Object3D | null;
}

/** model-space thresholds (metres of the 1.6 m model; ×(character height / 1.6) on stage) */
export const PLANT = {
  /** sole within this height of its rest height = in contact */
  contact: 0.04,
  /** release / step blend time (s) */
  blend: 0.15,
  /** step duration (s) and lift (model m) */
  stepTime: 0.28,
  stepLift: 0.06,
  /** re-step when the leg's own (FK) foot is this far from the planted spot (model m) … */
  maxDrift: 0.12,
  /** … or turned this much (rad) */
  maxTurn: (30 * Math.PI) / 180,
};

interface FootState {
  planted: boolean;
  /** world target + heading while planted */
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  /** 0..1 IK weight (blends in / out) */
  w: number;
  /** active step: from → to over stepTime */
  step: { from: THREE.Vector3; fromQ: THREE.Quaternion; t: number; to?: THREE.Vector3; toQ?: THREE.Quaternion } | null;
}

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion();

/** rotate a bone by a WORLD-space rotation q (pre-multiplied), keeping its parent */
function rotateWorld(bone: THREE.Object3D, q: THREE.Quaternion): void {
  const parentQ = bone.parent ? bone.parent.getWorldQuaternion(q2) : q2.identity();
  const worldQ = bone.getWorldQuaternion(q3);
  worldQ.premultiply(q);
  bone.quaternion.copy(parentQ.invert().multiply(worldQ));
  bone.updateMatrixWorld(true);
}
/** set a bone's WORLD rotation */
function setWorldQuat(bone: THREE.Object3D, q: THREE.Quaternion): void {
  const parentQ = bone.parent ? bone.parent.getWorldQuaternion(q2) : q2.identity();
  bone.quaternion.copy(parentQ.invert().multiply(q));
  bone.updateMatrixWorld(true);
}

/** analytic two-bone IK: ankle → target (knee bends toward `fwd`), then the foot keeps world rotation `footQ` */
export function solveLeg(leg: LegBones, target: THREE.Vector3, fwd: THREE.Vector3, footQ: THREE.Quaternion | null): void {
  const H = leg.upper.getWorldPosition(v1.clone());
  const K = leg.lower.getWorldPosition(v2.clone());
  const A = leg.foot.getWorldPosition(v3.clone());
  const a = H.distanceTo(K), b = K.distanceTo(A);
  if (a < 1e-9 || b < 1e-9) return;
  const c = THREE.MathUtils.clamp(H.distanceTo(target), Math.abs(a - b) + 1e-6, a + b - 1e-6);
  const want = Math.acos(THREE.MathUtils.clamp((a * a + b * b - c * c) / (2 * a * b), -1, 1));
  const kh = H.clone().sub(K), ka = A.clone().sub(K);
  const cur = kh.angleTo(ka);
  // knee hinge axis: from the bend plane, or (straight leg) from the forward pole
  const axis = new THREE.Vector3().crossVectors(kh, ka);
  if (axis.lengthSq() < 1e-12 * a * a * b * b) {
    const Kp = K.clone().addScaledVector(fwd, 0.05 * a);
    axis.crossVectors(H.clone().sub(Kp), A.clone().sub(Kp));
  }
  axis.normalize();
  const d = cur - want; // >0: bend more
  if (Math.abs(d) > 1e-7) {
    // pick the sign that moves the interior angle toward `want`
    q1.setFromAxisAngle(axis, d);
    const test = ka.clone().applyQuaternion(q1);
    const s = Math.abs(kh.angleTo(test) - want) <= Math.abs(kh.angleTo(ka.clone().applyQuaternion(q1.setFromAxisAngle(axis, -d))) - want) ? 1 : -1;
    rotateWorld(leg.lower, q1.setFromAxisAngle(axis, s * d));
  }
  // aim the whole leg at the target
  const A2 = leg.foot.getWorldPosition(v4);
  const from = A2.clone().sub(H).normalize();
  const to = target.clone().sub(H).normalize();
  rotateWorld(leg.upper, q1.setFromUnitVectors(from, to));
  if (footQ) setWorldQuat(leg.foot, footQ);
}

export class FootPlanter {
  enabled = true;
  private st: Record<'left' | 'right', FootState> = {
    left: { planted: false, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), w: 0, step: null },
    right: { planted: false, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), w: 0, step: null },
  };
  /** forget every plant (new character, teleport, relayout) */
  reset(): void {
    for (const s of Object.values(this.st)) {
      s.planted = false;
      s.w = 0;
      s.step = null;
    }
  }
  /**
   * After the pose (FK) is applied. `soleHeight(side)` = the sole's height above its rest height in model metres;
   * `modelToWorld` = world metres per model metre.
   */
  update(dt: number, legs: Record<'left' | 'right', LegBones | null>, soleHeight: (side: 'left' | 'right') => number, modelToWorld: number, fwd: THREE.Vector3): void {
    if (!this.enabled) return;
    for (const side of ['left', 'right'] as const) {
      const leg = legs[side];
      const s = this.st[side];
      if (!leg) continue;
      const fkPos = leg.foot.getWorldPosition(new THREE.Vector3());
      const fkQ = leg.foot.getWorldQuaternion(new THREE.Quaternion());
      const hgt = soleHeight(side);
      const contact = hgt <= PLANT.contact;
      if (contact && !s.planted && !s.step) {
        // touch down where the foot is SHOWN (a foot still held from its last plant does not jump)
        s.planted = true;
        if (s.w > 0) {
          s.pos.lerpVectors(fkPos, s.pos, s.w);
          s.quat.copy(fkQ.clone().slerp(s.quat, s.w));
        } else {
          s.pos.copy(fkPos);
          s.quat.copy(fkQ);
        }
      } else if (!contact && s.planted && !s.step) s.planted = false;
      // the leg's own foot has wandered / turned too far from the planted spot → take a step
      if (s.planted && !s.step) {
        const drift = Math.hypot(fkPos.x - s.pos.x, fkPos.z - s.pos.z) / modelToWorld;
        const turn = 2 * Math.acos(Math.min(1, Math.abs(fkQ.dot(s.quat))));
        if (drift > PLANT.maxDrift || turn > PLANT.maxTurn) s.step = { from: s.pos.clone(), fromQ: s.quat.clone(), t: 0 };
      }
      let target: THREE.Vector3;
      let quat: THREE.Quaternion;
      if (s.step) {
        s.step.t += dt;
        const k = Math.min(1, s.step.t / PLANT.stepTime);
        // lift first, travel in the air, then put down: the foot never moves sideways while touching the stage
        const lift = k < 0.2 ? k / 0.2 : k > 0.8 ? (1 - k) / 0.2 : 1;
        const kh = THREE.MathUtils.clamp((k - 0.2) / 0.6, 0, 1);
        const e = kh * kh * (3 - 2 * kh);
        // the landing spot is fixed once the foot starts to come down (the body may keep turning meanwhile)
        if (k >= 0.8) {
          s.step.to ??= fkPos.clone();
          s.step.toQ ??= fkQ.clone();
        }
        const dest = s.step.to ?? fkPos;
        const destQ = s.step.toQ ?? fkQ;
        target = s.step.from.clone().lerp(dest, e);
        target.y = THREE.MathUtils.lerp(s.step.from.y, dest.y, e) + Math.sin((lift * Math.PI) / 2) * PLANT.stepLift * modelToWorld;
        quat = s.step.fromQ.clone().slerp(destQ, e);
        s.w = 1;
        if (k >= 1) {
          s.pos.copy(dest);
          s.quat.copy(destQ);
          s.step = null;
          s.planted = true; // it has just been put down
        }
      } else {
        // release by HEIGHT: the foot stays put until it is clearly off the stage (2 × the contact height), so it
        // never moves sideways while still touching it; then it follows the motion in the air
        s.w = s.planted ? 1 : Math.min(s.w, THREE.MathUtils.clamp(2 - hgt / PLANT.contact, 0, 1));
        target = s.pos.clone();
        quat = s.quat.clone();
        if (!s.planted && s.w <= 0) continue;
      }
      if (s.w < 1) {
        // released: the HEIGHT follows the motion at once (the foot visibly leaves the stage), the position on
        // the stage is let go only as the foot rises — no sideways motion while it is still low
        const y = fkPos.y;
        target.lerpVectors(fkPos, target, s.w);
        if (!s.step && !s.planted) target.y = y;
        quat = fkQ.clone().slerp(quat, s.w);
      }
      solveLeg(leg, target, fwd, quat);
    }
  }
  /** test / diagnostics */
  get state(): Record<'left' | 'right', { planted: boolean; stepping: boolean }> {
    return { left: { planted: this.st.left.planted, stepping: !!this.st.left.step }, right: { planted: this.st.right.planted, stepping: !!this.st.right.step } };
  }
}
