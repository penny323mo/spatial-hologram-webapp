/**
 * Directive 04.2 WP-05: Signature 3D Performance (about 26 s, replayable, deterministic in t).
 *
 * Everything is real 3-D state in stage coordinates (units of the character height U):
 *   - the character root really translates and rotates on the stage (scale never changes)
 *   - the glowing sphere is a world object passing behind the body, beside it, in front of and
 *     behind the extended arm, and down to the stage (its contact shadow follows)
 * No pre-rendered video, no whole-character scaling, no auto-rotating camera.
 */
import type { ProceduralMotion } from '../character/procedural-motion';

export const PERFORMANCE_DURATION = 26;

export interface PerformanceBeat {
  t: number;
  label: string;
}
/** the nine beats of the directive's suggested script */
export const PERFORMANCE_BEATS: PerformanceBeat[] = [
  { t: 0, label: '01 自然站立及呼吸' },
  { t: 3, label: '02 向你揮手' },
  { t: 6, label: '03 由側面轉向正面' },
  { t: 9, label: '04 手臂伸向你' },
  { t: 10.5, label: '05 光球由背後繞到側面' },
  { t: 12.5, label: '06 光球經過手臂前後' },
  { t: 15, label: '07 踏前、轉身、跳舞' },
  { t: 21, label: '08 光球降落舞台' },
  { t: 24, label: '09 返回原位' },
];

export interface PerformanceState {
  motion: ProceduralMotion;
  /** character root position on the stage (units of U; y = 0 on the floor) */
  root: [number, number, number];
  /** character yaw (rad; 0 = facing the viewer) */
  yaw: number;
  /** sphere centre (units of U) or null when hidden */
  sphere: [number, number, number] | null;
  beat: string;
}

/** resting 3/4 turn used by the Reference Stage */
export const REST_YAW = -0.35;
export const PERF_SPHERE_RADIUS = 0.06; // units of U

const smooth = (a: number, b: number, t: number) => {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
type V3 = [number, number, number];
const lerp3 = (a: V3, b: V3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

/** sphere keyframes (time, stage position in U) — smooth between consecutive keys */
const SPHERE_KEYS: [number, V3][] = [
  [10.5, [0, 0.55, -0.42]], // hidden behind the back (character between the viewer and the sphere)
  // 11.5–14.2 s: placed from the measured Reach pose (right forearm ≈ (−0.16, 0.72, 0.21) U) and the
  // viewing direction from the default eye (≈ 39° down): ±0.2 / 0.12 U along that line of sight
  [11.5, [-0.42, 0.6, -0.1]], // round the side of the reaching arm
  [12.5, [-0.16, 0.85, 0.37]], // in front of the extended right forearm (between it and the viewer)
  [13.4, [-0.2, 0.56, 0.36]], // under the hand …
  [14.2, [-0.171, 0.641, 0.114]], // … and BEHIND the forearm as seen by the viewer (clear of arm and torso)
  [15, [-0.45, 0.85, 0.05]], // out to the left side
  [21, [-0.45, 0.85, 0.05]], // orbits slowly while the character dances (see below)
  [23, [-0.38, PERF_SPHERE_RADIUS + 0.012, 0.32]], // down onto the stage: the shadow tightens
  [26, [-0.38, PERF_SPHERE_RADIUS + 0.012, 0.32]],
];

function sphereAt(t: number): V3 | null {
  if (t < SPHERE_KEYS[0][0]) return null;
  if (t >= 15 && t < 21) {
    // slow orbit around the dancing character, radius 0.45 U
    // one full turn: left → in front → right → behind → left (continuous with the keys at 15 s and 21 s)
    const th = ((t - 15) / 6) * Math.PI * 2;
    return [-0.45 * Math.cos(th), 0.85 - 0.12 * Math.sin(th), 0.05 + 0.45 * Math.sin(th)];
  }
  for (let i = 0; i < SPHERE_KEYS.length - 1; i++) {
    const [t0, p0] = SPHERE_KEYS[i];
    const [t1, p1] = SPHERE_KEYS[i + 1];
    if (t >= t0 && t <= t1) return lerp3(p0, p1, smooth(t0, t1, t));
  }
  return SPHERE_KEYS[SPHERE_KEYS.length - 1][1];
}

export function performanceState(tIn: number): PerformanceState {
  const t = Math.min(PERFORMANCE_DURATION, Math.max(0, tIn));
  let motion: ProceduralMotion = 'Idle';
  if (t >= 3 && t < 6) motion = 'Wave';
  else if (t >= 6 && t < 9) motion = 'Idle';
  else if (t >= 9 && t < 15) motion = 'Reach';
  else if (t >= 15 && t < 17) motion = 'Step';
  else if (t >= 17 && t < 21) motion = 'Dance: Full Turn';
  // yaw: 3/4 rest → facing the viewer to wave → side (profile) → turn to the front → rest at the end
  let yaw = REST_YAW;
  if (t < 3) yaw = REST_YAW;
  else if (t < 6) yaw = lerp(REST_YAW, 0, smooth(3, 3.6, t));
  else if (t < 9) yaw = lerp(lerp(0, -1.35, smooth(6, 6.7, t)), 0, smooth(6.9, 8.8, t));
  else if (t < 24) yaw = 0;
  else yaw = lerp(0, REST_YAW, smooth(24, 25.5, t));
  // root: steps toward the viewer (real translation), then returns to the origin
  const fwd = 0.22 * smooth(15, 16.8, t) * (1 - smooth(24, 25.8, t));
  const beat = [...PERFORMANCE_BEATS].reverse().find((b) => t >= b.t)!.label;
  return { motion, root: [0, 0, fwd], yaw, sphere: sphereAt(t), beat };
}
