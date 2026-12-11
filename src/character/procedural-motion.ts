/**
 * Original procedural skeletal motions for VRM humanoids (normalized bone space).
 * Normalized rig conventions (VRM 1.0, character faces +Z, character-left = +X):
 *   upperArm rot.z: left −1.2 / right +1.2 lowers the arms from T-pose
 *   upperLeg rot.x negative = thigh forward; lowerLeg rot.x positive = knee bend
 *   lowerArm rot.y: left negative / right positive = elbow bends forward
 */
import type { VRMHumanBoneName } from '@pixiv/three-vrm';

export const PROCEDURAL_MOTIONS = [
  'Dance: Groove', 'Dance: Wave Arms', 'Dance: Step Spin', 'Dance: Full Turn',
  'Idle', 'Wave', 'Greeting', 'Turn', 'Step', 'Reach', 'Static',
] as const;
export type ProceduralMotion = (typeof PROCEDURAL_MOTIONS)[number];

/** consumer labels (Directive 04.2 WP-02) */
export const MOTION_LABEL: Record<ProceduralMotion, string> = {
  'Idle': '待機呼吸', 'Wave': '揮手', 'Greeting': '打招呼', 'Turn': '左右轉身', 'Step': '踏前退後', 'Reach': '伸手向你', 'Static': '靜止',
  'Dance: Groove': '律動舞', 'Dance: Wave Arms': '揮臂舞', 'Dance: Step Spin': '踏步轉圈', 'Dance: Full Turn': '完整轉身舞',
};
export const ACTION_MOTIONS: ProceduralMotion[] = ['Idle', 'Wave', 'Greeting', 'Turn', 'Step', 'Reach', 'Static'];
export const DANCE_MOTIONS: ProceduralMotion[] = ['Dance: Groove', 'Dance: Wave Arms', 'Dance: Step Spin', 'Dance: Full Turn'];
/** motions whose feet stay planted (foot-sliding acceptance applies) */
export const PLANTED_MOTIONS: ProceduralMotion[] = ['Idle', 'Wave', 'Greeting', 'Reach', 'Static', 'Turn'];

type Shift = Partial<Record<VRMHumanBoneName, Rot>>;
/**
 * Multiples of 2π to add to pose b so that every angle starts within ±π of pose a. Computed ONCE at
 * the start of a cross-fade and reused for its whole duration: the blend then stays continuous even
 * while both motions keep turning (motions are continuous in their raw angles, never wrapped).
 */
export function fadeShift(a: Pose, b: Pose): Shift {
  const out: Shift = {};
  for (const k of Object.keys(b.rot) as VRMHumanBoneName[]) {
    const x = a.rot[k] ?? [0, 0, 0];
    const y = b.rot[k]!;
    out[k] = [0, 1, 2].map((i) => -2 * Math.PI * Math.round((y[i] - x[i]) / (2 * Math.PI))) as Rot;
  }
  return out;
}

/** linear blend of two poses (cross-fade between motions); `shift` from fadeShift() */
export function blendPose(a: Pose, b: Pose, w: number, shift: Shift = {}): Pose {
  const out: Pose = { rot: {}, hips: [0, 0, 0], happy: a.happy + (b.happy - a.happy) * w };
  const keys = new Set([...Object.keys(a.rot), ...Object.keys(b.rot)] as VRMHumanBoneName[]);
  for (const k of keys) {
    const x = a.rot[k] ?? [0, 0, 0];
    const y = b.rot[k] ?? [0, 0, 0];
    const sh = shift[k] ?? [0, 0, 0];
    const d = (i: number) => y[i] + sh[i] - x[i];
    out.rot[k] = [x[0] + d(0) * w, x[1] + d(1) * w, x[2] + d(2) * w];
  }
  for (let i = 0; i < 3; i++) out.hips[i] = a.hips[i] + (b.hips[i] - a.hips[i]) * w;
  return out;
}

type Rot = [number, number, number];
export interface Pose {
  rot: Partial<Record<VRMHumanBoneName, Rot>>;
  /** hips offset in model metres (pre-scale) */
  hips: [number, number, number];
  happy: number;
}

const BPM = 118;

function base(): Pose {
  return {
    rot: {
      hips: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], upperChest: [0, 0, 0], neck: [0, 0, 0], head: [0, 0, 0],
      leftShoulder: [0, 0, 0], rightShoulder: [0, 0, 0],
      leftUpperArm: [0, 0, -1.2], rightUpperArm: [0, 0, 1.2],
      leftLowerArm: [0, -0.15, 0], rightLowerArm: [0, 0.15, 0],
      leftHand: [0, 0, 0], rightHand: [0, 0, 0],
      leftUpperLeg: [0, 0, 0], rightUpperLeg: [0, 0, 0],
      leftLowerLeg: [0, 0, 0], rightLowerLeg: [0, 0, 0],
      leftFoot: [0, 0, 0], rightFoot: [0, 0, 0],
    },
    hips: [0, 0, 0],
    happy: 0,
  };
}

const S = Math.sin;
const C = Math.cos;
/** bounce envelope: 1 at the bottom of each beat */
const bounce = (beat: number) => 0.5 - 0.5 * C(beat * Math.PI * 2);

function squat(p: Pose, b: number, depth: number) {
  p.hips[1] -= 0.05 * depth * b;
  p.rot.leftUpperLeg![0] -= 0.45 * depth * b;
  p.rot.rightUpperLeg![0] -= 0.45 * depth * b;
  p.rot.leftLowerLeg![0] += 0.9 * depth * b;
  p.rot.rightLowerLeg![0] += 0.9 * depth * b;
  p.rot.leftFoot![0] -= 0.45 * depth * b;
  p.rot.rightFoot![0] -= 0.45 * depth * b;
}

export function proceduralPose(m: ProceduralMotion, t: number, reactionT = 0): Pose {
  const p = base();
  const beat = (t * BPM) / 60;
  const ph = beat * Math.PI * 2;
  const bar = Math.floor(beat / 4) % 2 === 0 ? 1 : -1;
  const r = p.rot;
  switch (m) {
    case 'Static': {
      // Static Character Reference Mode (Directive 03 §6): a fixed, natural standing pose with a
      // clear facing direction. NO time terms at all — nothing moves; only the viewer does.
      r.leftUpperArm![2] = -1.22;
      r.rightUpperArm![2] = 1.22;
      r.leftUpperArm![1] = -0.12;
      r.rightUpperArm![1] = 0.12;
      r.leftLowerArm![1] = -0.25;
      r.rightLowerArm![1] = 0.25;
      r.leftUpperLeg![2] = 0.04;
      r.rightUpperLeg![2] = -0.04;
      p.happy = 0.25;
      break;
    }
    case 'Idle': {
      // natural breathing (≈ 16 breaths / min): chest + shoulders rise, slow weight shift, head drift
      const br = S(t * 1.7);
      r.chest![0] = 0.035 * br;
      r.upperChest![0] = 0.02 * br;
      r.leftShoulder![2] = 0.03 * br;
      r.rightShoulder![2] = -0.03 * br;
      r.spine![2] = 0.02 * S(t * 0.6);
      r.head![1] = 0.12 * S(t * 0.35);
      r.head![2] = 0.04 * S(t * 0.5);
      r.leftUpperArm![2] = -1.25 + 0.03 * br;
      r.rightUpperArm![2] = 1.25 - 0.03 * br;
      r.leftLowerArm![1] = -0.3;
      r.rightLowerArm![1] = 0.3;
      p.hips[0] = 0.01 * S(t * 0.6);
      r.leftUpperLeg![2] = 0.03;
      r.rightUpperLeg![2] = -0.03;
      p.happy = 0.2;
      break;
    }
    case 'Dance: Groove': {
      const b = bounce(beat);
      squat(p, b, 0.6);
      r.hips![1] = 0.28 * bar * S(ph / 4);
      r.spine![2] = 0.1 * S(ph / 2);
      r.chest![1] = -0.18 * bar * S(ph / 4);
      r.head![0] = 0.12 * b;
      r.head![2] = -0.08 * S(ph / 2);
      // pumping arms, elbows bent forward
      r.leftUpperArm![2] = -1.0 + 0.25 * S(ph);
      r.rightUpperArm![2] = 1.0 + 0.25 * S(ph);
      r.leftUpperArm![1] = -0.35; // forward (rot.y: left −, right + swings the arm towards +Z)
      r.rightUpperArm![1] = 0.35;
      r.leftLowerArm![1] = -1.3 - 0.3 * S(ph);
      r.rightLowerArm![1] = 1.3 - 0.3 * S(ph);
      p.hips[0] = 0.04 * S(ph / 2);
      p.happy = 0.7;
      break;
    }
    case 'Dance: Wave Arms': {
      const b = bounce(beat);
      squat(p, b, 0.35);
      const w = S(ph / 2);
      r.leftUpperArm![2] = 0.9 + 0.35 * w; // raised
      r.rightUpperArm![2] = -0.9 + 0.35 * w;
      r.leftLowerArm![2] = 0.4 * S(ph / 2 + 1.2);
      r.rightLowerArm![2] = 0.4 * S(ph / 2 + 1.2);
      r.leftHand![2] = 0.5 * S(ph / 2 + 2);
      r.rightHand![2] = 0.5 * S(ph / 2 + 2);
      r.spine![2] = 0.14 * w;
      r.chest![2] = 0.08 * w;
      r.head![2] = -0.1 * w;
      p.hips[0] = -0.05 * w;
      r.hips![2] = -0.06 * w;
      p.happy = 1;
      break;
    }
    case 'Dance: Step Spin': {
      const b = bounce(beat);
      const side = S(ph / 2);
      p.hips[0] = 0.07 * side;
      squat(p, b, 0.4);
      // alternating side steps
      r.leftUpperLeg![2] = 0.18 * Math.max(0, side);
      r.rightUpperLeg![2] = 0.18 * Math.min(0, side);
      // every 8 beats a full turn over 2 beats
      const cyc = beat % 8;
      // raw angle stays continuous across turns (k full turns so far + the current one)
      r.hips![1] = Math.floor(beat / 8) * Math.PI * 2 + (cyc > 6 ? (cyc - 6) * Math.PI : 0.2 * side);
      r.leftUpperArm![2] = -0.6 + 0.3 * side;
      r.rightUpperArm![2] = 0.6 + 0.3 * side;
      r.leftLowerArm![1] = -0.9;
      r.rightLowerArm![1] = 0.9;
      r.head![1] = -0.15 * side;
      p.happy = 0.8;
      break;
    }
    case 'Wave': {
      // right hand raised beside the head, forearm waving toward the viewer; body sways a little
      const w = S(t * 7);
      r.rightUpperArm![2] = -1.05;
      r.rightUpperArm![1] = 0.35; // slightly forward → the hand is nearer the viewer than the body
      r.rightLowerArm![2] = -0.55 + 0.4 * w;
      r.rightHand![2] = 0.25 * w;
      r.leftUpperArm![2] = -1.25;
      r.leftLowerArm![1] = -0.3;
      r.spine![2] = 0.04 * S(t * 3.5);
      r.head![2] = 0.1;
      r.head![1] = 0.06 * S(t * 1.2);
      r.chest![0] = 0.02 * S(t * 1.7);
      p.happy = 0.9;
      break;
    }
    case 'Turn': {
      // turn the whole body left / right on planted feet (shows the body's thickness)
      // the turn is carried by the torso (feet stay planted; only a little hip yaw, legs counter-rotate)
      const yaw = 0.8 * S(t * 0.9);
      r.hips![1] = 0.2 * yaw;
      r.leftUpperLeg![1] = -0.2 * yaw;
      r.rightUpperLeg![1] = -0.2 * yaw;
      r.spine![1] = 0.3 * yaw;
      r.chest![1] = 0.3 * yaw;
      r.upperChest![1] = 0.2 * yaw;
      r.head![1] = -0.15 * yaw; // the head lags, keeping a gaze toward the front
      r.leftUpperArm![2] = -1.2;
      r.rightUpperArm![2] = 1.2;
      r.leftLowerArm![1] = -0.35;
      r.rightLowerArm![1] = 0.35;
      r.chest![0] = 0.03 * S(t * 1.7);
      p.happy = 0.4;
      break;
    }
    case 'Step': {
      // step forward then back: the hips really travel toward the viewer, the leading leg lifts
      const c = S(t * 1.6);
      p.hips[2] = 0.09 * c;
      // the legs alternate smoothly: left lifts while stepping forward, right while stepping back
      const sw = S(t * 3.2);
      const liftL = Math.max(0, sw);
      const liftR = Math.max(0, -sw);
      r.leftUpperLeg![0] = -0.45 * liftL;
      r.leftLowerLeg![0] = 0.8 * liftL;
      r.rightUpperLeg![0] = -0.45 * liftR;
      r.rightLowerLeg![0] = 0.8 * liftR;
      r.leftUpperLeg![0] += -0.25 * c;
      r.rightUpperLeg![0] += 0.25 * c;
      r.leftUpperArm![2] = -1.2;
      r.rightUpperArm![2] = 1.2;
      r.leftUpperArm![1] = 0.3 * c; // counter-swing
      r.rightUpperArm![1] = 0.3 * c;
      r.spine![0] = 0.05 * c;
      p.happy = 0.6;
      break;
    }
    case 'Reach': {
      // right arm extends toward the viewer (hand clearly nearer than the torso), slow pulse
      const k = 0.5 - 0.5 * C(t * 1.4);
      r.rightUpperArm![2] = 0.25 - 0.1 * k;
      r.rightUpperArm![1] = 1.1 + 0.25 * k;
      r.rightLowerArm![1] = 0.35 - 0.3 * k;
      r.rightHand![2] = -0.2;
      r.leftUpperArm![2] = -1.2;
      r.leftLowerArm![1] = -0.3;
      r.spine![0] = 0.05 + 0.06 * k;
      r.chest![1] = -0.12 * k;
      r.head![0] = 0.05;
      p.happy = 0.8;
      break;
    }
    case 'Dance: Full Turn': {
      // a complete 360° turn every 8 beats with bounce and open arms
      const b = bounce(beat);
      squat(p, b, 0.35);
      r.hips![1] = (beat / 8) * Math.PI * 2; // continuous (never wrapped back to 0)
      r.leftUpperArm![2] = -0.45 + 0.2 * S(ph);
      r.rightUpperArm![2] = 0.45 - 0.2 * S(ph);
      r.leftLowerArm![1] = -0.6;
      r.rightLowerArm![1] = 0.6;
      r.head![2] = 0.08 * S(ph / 2);
      p.happy = 0.9;
      break;
    }
    case 'Greeting': {
      // raise right hand and wave, small bow at the start
      const bow = Math.max(0, 1 - reactionT / 0.6) * Math.min(1, reactionT / 0.2);
      r.spine![0] = 0.25 * bow;
      r.head![0] = 0.2 * bow;
      r.rightUpperArm![2] = -1.15;
      r.rightUpperArm![1] = 0.2;
      r.rightLowerArm![2] = -0.5 + 0.45 * S(t * 12);
      r.rightHand![2] = 0.2 * S(t * 12);
      r.head![2] = 0.12;
      p.hips[1] += 0.02 * Math.max(0, S(Math.min(1, reactionT / 0.4) * Math.PI));
      p.happy = 1;
      break;
    }
  }
  return p;
}
