/**
 * Directive 04.2A WP-01 — butterfly flight controller (pure, deterministic, unit-testable).
 * Units: stage-local, character heights U (x right, y up from the glass-level stage, z toward the viewer).
 *
 * Behaviour: smooth, non-periodic wander (incommensurate per-insect frequencies) steered toward
 * waypoints that move from the far background to the foreground and back; obstacle avoidance
 * (vertical capsules: character, posts, flower stems); landing approach → landed (wing open/close,
 * follows a moving perch such as a fingertip) → take-off; a tap makes it flee and pick a new perch.
 */
export type V3 = [number, number, number];
export type FlightMode = 'cruise' | 'hover' | 'approach' | 'landed' | 'flee';

export interface Capsule {
  x: number;
  z: number;
  y0: number;
  y1: number;
  r: number;
}
export interface Perch {
  id: string;
  /** current position (may move every frame, e.g. a fingertip) */
  pos: V3;
}
export interface FlightWorld {
  /** flight volume */
  min: V3;
  max: V3;
  obstacles: Capsule[];
  perches: Perch[];
}

export interface FlightState {
  seed: number;
  pos: V3;
  vel: V3;
  mode: FlightMode;
  modeT: number;
  /** current waypoint (cruise) or perch id (approach / landed) */
  target: V3;
  perch: string | null;
  lastPerch: string | null;
  /** wing phase (cycles) and the wing angle output (rad, 0 = flat open, + = up) */
  phase: number;
  flapHz: number;
  wing: number;
  /** roll / pitch for rendering (rad) and heading (yaw, rad) */
  roll: number;
  pitch: number;
  yaw: number;
  t: number;
  /** waypoint counter → alternates back / front so the insect really travels in depth */
  leg: number;
  rnd: () => number;
  freq: number[];
}

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const clampLen = (a: V3, m: number): V3 => {
  const l = len(a);
  return l > m ? scale(a, m / l) : a;
};

export function seeded(seed: number): () => number {
  let r = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => (r = (r * 16807) % 2147483647) / 2147483647;
}

export const FLIGHT = {
  cruiseSpeed: 0.42, // U/s
  fleeSpeed: 1.1,
  maxAccel: 2.2, // U/s²
  approachRadius: 0.35,
  landDist: 0.012,
  landedMin: 3,
  landedMax: 7,
  clearance: 0.07, // extra distance kept from obstacles (U)
};

export function createFlight(seed: number, start: V3): FlightState {
  const rnd = seeded(seed * 7919 + 13);
  // incommensurate wander frequencies (Hz) per insect → no shared rhythm, no closed loop
  const freq = [0.31 + rnd() * 0.2, 0.47 + rnd() * 0.25, 0.23 + rnd() * 0.15, 0.71 + rnd() * 0.3, 0.53 + rnd() * 0.2, 0.19 + rnd() * 0.1];
  return {
    seed, pos: [...start], vel: [0, 0, 0], mode: 'cruise', modeT: 0, target: [...start], perch: null, lastPerch: null,
    phase: rnd(), flapHz: 7 + rnd() * 3, wing: 0, roll: 0, pitch: 0, yaw: rnd() * Math.PI * 2, t: rnd() * 100, leg: Math.floor(rnd() * 2), rnd, freq,
  };
}

/** next waypoint: alternately deep in the background and near the viewer, random across the width */
function pickWaypoint(s: FlightState, w: FlightWorld): V3 {
  const r = s.rnd;
  const front = s.leg % 2 === 1;
  s.leg++;
  const zr = front ? [0.72, 0.97] : [0.02, 0.3];
  return [
    w.min[0] + (w.max[0] - w.min[0]) * (0.1 + r() * 0.8),
    w.min[1] + (w.max[1] - w.min[1]) * (0.2 + r() * 0.65),
    w.min[2] + (w.max[2] - w.min[2]) * (zr[0] + r() * (zr[1] - zr[0])),
  ];
}

function perchById(w: FlightWorld, id: string | null): Perch | undefined {
  return id ? w.perches.find((p) => p.id === id) : undefined;
}

/** choose a perch different from the last one (and not taken by `taken`) */
export function choosePerch(s: FlightState, w: FlightWorld, taken: Set<string> = new Set()): Perch | null {
  const free = w.perches.filter((p) => p.id !== s.lastPerch && !taken.has(p.id));
  if (!free.length) return null;
  return free[Math.floor(s.rnd() * free.length)];
}

/** repulsion from capsules (horizontal distance to the axis within the capsule's height range) */
function avoid(p: V3, v: V3, obstacles: Capsule[]): V3 {
  let a: V3 = [0, 0, 0];
  for (const c of obstacles) {
    const y = Math.min(c.y1, Math.max(c.y0, p[1]));
    const d: V3 = [p[0] - c.x, p[1] - y, p[2] - c.z];
    const dist = len(d);
    const reach = c.r + FLIGHT.clearance + 0.16;
    if (dist < reach && dist > 1e-6) {
      const k = ((reach - dist) / reach) ** 2 * 14;
      a = add(a, scale(d, k / dist));
      // and steer sideways rather than straight back (fly AROUND)
      const side: V3 = [-d[2], 0, d[0]];
      const sgn = side[0] * v[0] + side[2] * v[2] >= 0 ? 1 : -1;
      a = add(a, scale(side, (sgn * k * 0.6) / Math.max(1e-6, dist)));
    }
  }
  return a;
}

export interface StepOptions {
  /** perches taken by other insects */
  taken?: Set<string>;
}

/** advance by dt (s). Pure apart from the state object and its seeded RNG. */
export function stepFlight(s: FlightState, w: FlightWorld, dt: number, o: StepOptions = {}): void {
  if (dt <= 0) return;
  s.t += dt;
  s.modeT += dt;
  const f = s.freq;
  const T = s.t;
  let flapHz = s.flapHz;
  let wingBase = 0.95;
  let wingAmp = 0.85;

  if (s.mode === 'landed') {
    const p = perchById(w, s.perch);
    if (p) s.pos = [...p.pos];
    s.vel = [0, 0, 0];
    // slow open / close while resting
    s.phase += dt * 0.45;
    s.wing = 0.55 + 0.75 * (0.5 + 0.5 * Math.sin(s.phase * Math.PI * 2));
    s.roll *= 0.9;
    s.pitch *= 0.9;
    if (!p || s.modeT > FLIGHT.landedMin + (s.seed % 5) * ((FLIGHT.landedMax - FLIGHT.landedMin) / 5)) takeOff(s, w);
    return;
  }

  // desired velocity
  let desired: V3;
  const speed = s.mode === 'flee' ? FLIGHT.fleeSpeed : FLIGHT.cruiseSpeed;
  if (s.mode === 'approach') {
    const p = perchById(w, s.perch);
    if (!p) {
      s.mode = 'cruise';
      s.target = pickWaypoint(s, w);
      desired = [0, 0, 0];
    } else {
      // arrive from slightly above
      const above: V3 = [p.pos[0], p.pos[1] + 0.03, p.pos[2]];
      const to = sub(above, s.pos);
      const d = len(to);
      const v = Math.min(speed, d * 1.8 + 0.04);
      desired = d > 1e-6 ? scale(to, v / d) : [0, 0, 0];
      if (d < 0.03 + FLIGHT.landDist) {
        s.mode = 'landed';
        s.modeT = 0;
        s.pos = [...p.pos];
        s.vel = [0, 0, 0];
        return;
      }
      flapHz *= 1.25;
      wingAmp = 0.7;
    }
  } else {
    const to = sub(s.target, s.pos);
    const d = len(to);
    if (d < 0.12 || (s.mode === 'flee' && s.modeT > 1.3)) {
      if (s.mode === 'flee') {
        s.mode = 'cruise';
        s.modeT = 0;
      }
      // after a few legs: look for a perch
      if (s.mode === 'cruise' && s.leg >= 3 && s.leg % 3 === 0) {
        const p = choosePerch(s, w, o.taken);
        if (p) {
          s.mode = 'approach';
          s.perch = p.id;
          s.modeT = 0;
        }
      }
      s.target = pickWaypoint(s, w);
    }
    desired = d > 1e-6 ? scale(to, speed / Math.max(d, 1e-6)) : [0, 0, 0];
    // non-periodic wander (sum of incommensurate sines)
    const wander: V3 = [
      0.22 * (Math.sin(T * f[0] * 6.283) + 0.6 * Math.sin(T * f[3] * 6.283 + 1.3)),
      0.16 * (Math.sin(T * f[1] * 6.283 + 0.7) + 0.5 * Math.sin(T * f[4] * 6.283 + 2.1)),
      0.2 * (Math.sin(T * f[2] * 6.283 + 2.4) + 0.5 * Math.sin(T * f[5] * 6.283 + 0.3)),
    ];
    desired = add(desired, wander);
  }
  // bounds: soft walls
  const b: V3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const m = 0.12;
    if (s.pos[i] < w.min[i] + m) b[i] += (w.min[i] + m - s.pos[i]) * 12;
    if (s.pos[i] > w.max[i] - m) b[i] -= (s.pos[i] - (w.max[i] - m)) * 12;
  }
  let acc = add(sub(desired, s.vel), b);
  acc = scale(acc, 3.2);
  // obstacle avoidance always, fading out only in the last stretch of a landing approach (the perch
  // itself may sit on an obstacle: a post cap, a fingertip next to the body)
  let avoidK = 1;
  if (s.mode === 'approach') {
    const p = perchById(w, s.perch);
    const d = p ? len(sub(p.pos, s.pos)) : 1;
    avoidK = Math.min(1, Math.max(0, (d - 0.12) / 0.2));
  }
  if (avoidK > 0) acc = add(acc, scale(avoid(s.pos, s.vel, w.obstacles), avoidK));
  acc = clampLen(acc, FLIGHT.maxAccel * (s.mode === 'flee' ? 2 : 1));
  s.vel = clampLen(add(s.vel, acc, dt), speed * 1.25);
  s.pos = add(s.pos, s.vel, dt);
  // never below the floor of the volume
  if (s.pos[1] < w.min[1]) {
    s.pos[1] = w.min[1];
    if (s.vel[1] < 0) s.vel[1] = 0;
  }

  // glide when descending gently in cruise: wings held up in a shallow V, little flapping
  const gliding = s.mode === 'cruise' && s.vel[1] < -0.05 && Math.sin(T * f[4] * 6.283) > 0.35;
  if (gliding) {
    flapHz *= 0.25;
    wingBase = 0.35;
    wingAmp = 0.12;
  }
  const hover = len([s.vel[0], 0, s.vel[2]]) < 0.08 && s.mode !== 'flee';
  if (hover) {
    flapHz *= 1.4;
    wingAmp = 0.75;
  }
  if (s.mode === 'flee') flapHz *= 1.5;
  s.phase += dt * flapHz;
  s.wing = wingBase + wingAmp * Math.sin(s.phase * Math.PI * 2);
  // attitude: heading from velocity, bank into the turn, pitch with the climb
  const hv = Math.hypot(s.vel[0], s.vel[2]);
  if (hv > 0.02) {
    const yaw = Math.atan2(s.vel[0], s.vel[2]);
    let dy = yaw - s.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    s.yaw += dy * Math.min(1, dt * 6);
    const lateral = dy / Math.max(dt, 1e-3);
    s.roll += (Math.max(-0.6, Math.min(0.6, -lateral * 0.08)) - s.roll) * Math.min(1, dt * 5);
  }
  s.pitch += (Math.max(-0.5, Math.min(0.5, Math.atan2(s.vel[1], Math.max(hv, 0.05)) * 0.6)) - s.pitch) * Math.min(1, dt * 4);
}

export function takeOff(s: FlightState, w: FlightWorld): void {
  s.lastPerch = s.perch;
  s.perch = null;
  s.mode = 'cruise';
  s.modeT = 0;
  s.vel = [0, 0.35, 0];
  s.target = pickWaypoint(s, w);
}

/** a tap: flee away from the viewer side it was touched from, upward; a new perch is chosen later */
export function scare(s: FlightState, w: FlightWorld, from: V3): void {
  s.lastPerch = s.perch ?? s.lastPerch;
  s.perch = null;
  s.mode = 'flee';
  s.modeT = 0;
  const away = sub(s.pos, from);
  const l = Math.max(1e-6, Math.hypot(away[0], away[2]));
  s.vel = [(away[0] / l) * 0.6, 0.7, (away[2] / l) * 0.6];
  s.target = add(s.pos, [(away[0] / l) * 0.6, 0.45, (away[2] / l) * 0.6]);
  s.target = [Math.min(w.max[0] - 0.15, Math.max(w.min[0] + 0.15, s.target[0])), Math.min(w.max[1] - 0.15, s.target[1]), Math.min(w.max[2] - 0.15, Math.max(w.min[2] + 0.15, s.target[2]))];
  s.leg = Math.ceil((s.leg + 1) / 3) * 3 - 1; // look for a NEW perch after the next leg
}
