/**
 * Pure hinge-angle utilities: validation, platform adapters, time-indexed history,
 * and the tabletop IMU model. No DOM access → fully unit-testable.
 */
import { ANGLE_MAX, ANGLE_MIN } from './types';

/** Reject NaN/±Infinity/non-numbers; clamp the rest into [0,180]. Returns null if unusable. */
export function sanitizeAngle(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  // values far outside the physical range indicate a broken sensor, not a clamp-able reading
  if (raw < ANGLE_MIN - 10 || raw > ANGLE_MAX + 10) return null;
  return Math.min(ANGLE_MAX, Math.max(ANGLE_MIN, raw));
}

/** Adapter: UIKit UIHinge.angle is CGFloat radians (0 = closed, π = flat). */
export const fromRadians = (rad: unknown): number | null =>
  typeof rad === 'number' && Number.isFinite(rad) ? sanitizeAngle((rad * 180) / Math.PI) : null;

/** Adapter: a platform reporting the EXTERIOR angle (360 − interior). */
export const fromExterior = (deg: unknown): number | null =>
  typeof deg === 'number' && Number.isFinite(deg) ? sanitizeAngle(360 - deg) : null;

export interface TimedAngle {
  t: number;
  a: number;
}

/** Ring buffer of timestamped angles with linear interpolation for camera-frame timestamps. */
export class AngleHistory {
  private buf: TimedAngle[] = [];
  constructor(private horizonMs = 2000) {}
  push(t: number, a: number): void {
    if (this.buf.length && t < this.buf[this.buf.length - 1].t) return; // drop out-of-order
    this.buf.push({ t, a });
    const cutoff = t - this.horizonMs;
    while (this.buf.length > 2 && this.buf[0].t < cutoff) this.buf.shift();
  }
  clear(): void {
    this.buf = [];
  }
  get latest(): TimedAngle | null {
    return this.buf[this.buf.length - 1] ?? null;
  }
  /** angle at time t: interpolated inside the buffer, held (not extrapolated) outside it */
  at(t: number): number | null {
    const b = this.buf;
    if (!b.length) return null;
    if (t <= b[0].t) return b[0].a;
    if (t >= b[b.length - 1].t) return b[b.length - 1].a;
    let lo = 0;
    let hi = b.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (b[m].t <= t) lo = m;
      else hi = m;
    }
    const k = (t - b[lo].t) / (b[hi].t - b[lo].t || 1);
    return b[lo].a + (b[hi].a - b[lo].a) * k;
  }
  /** samples per second over the last second */
  rate(now: number): number {
    return this.buf.filter((s) => now - s.t <= 1000).length;
  }
}

// ---------------------------------------------------------------------------
// P2 — tabletop IMU model
// ---------------------------------------------------------------------------
// Assumption under test: the sensor reporting DeviceMotion lives in ONE half of the body.
// With the LOWER half resting flat on a table, if that sensor is in the UPPER half, the
// gravity vector rotates about the device X axis (the hinge) as the phone folds, so the
// angle φ = atan2(g_y, g_z) is affine in the hinge angle. If the sensor is in the lower
// half, φ stays constant while folding → the model detects this (slope ≈ 0) and refuses.
// A whole-device tilt also changes φ — this model is ONLY valid with the lower half flat
// and still on a table, which is enforced by the motion/gravity checks below.

export interface Gravity {
  x: number;
  y: number;
  z: number;
}

/** rotation of gravity about the device X axis (degrees, unwrapped to (-180,180]) */
export function gravityPitchDeg(g: Gravity): number {
  return (Math.atan2(g.y, g.z) * 180) / Math.PI;
}

export const G = 9.80665;

/** true if the device is plausibly at rest (|g| ≈ 1 g and little rotation) */
export function isAtRest(g: Gravity, rotationRateDegS: number, tolG = 0.06, maxRot = 8): boolean {
  const m = Math.hypot(g.x, g.y, g.z);
  return Math.abs(m - G) / G < tolG && rotationRateDegS < maxRot;
}

export interface ImuCalibrationPoint {
  angle: number; // true physical angle set by the user
  pitch: number; // measured gravityPitchDeg
}

export interface ImuModel {
  slope: number; // degrees of hinge per degree of pitch
  offset: number;
  /** residual of the validation point, degrees (null if not validated) */
  validationErrorDeg: number | null;
  /** first calibration pitch — reference for angle unwrapping */
  refPitch: number;
  version: 1;
}

function unwrapNear(p: number, ref: number): number {
  let x = p;
  while (x - ref > 180) x -= 360;
  while (x - ref < -180) x += 360;
  return x;
}

export type ImuFitResult = { ok: true; model: ImuModel } | { ok: false; reason: string };

/** Fit θ = slope·φ + offset from ≥2 points; validate with an optional extra point. */
export function fitImuModel(points: ImuCalibrationPoint[], validation?: ImuCalibrationPoint): ImuFitResult {
  if (points.length < 2) return { ok: false, reason: 'Need at least two calibration angles.' };
  const ref = points[0].pitch;
  const ps = points.map((p) => ({ angle: p.angle, pitch: unwrapNear(p.pitch, ref) }));
  const da = Math.max(...ps.map((p) => p.angle)) - Math.min(...ps.map((p) => p.angle));
  const dp = Math.max(...ps.map((p) => p.pitch)) - Math.min(...ps.map((p) => p.pitch));
  if (da < 30) return { ok: false, reason: 'Calibration angles must differ by at least 30°.' };
  // If folding barely moves the gravity vector, the motion sensor is NOT in the moving half.
  if (dp < da * 0.25)
    return { ok: false, reason: `Motion sensor did not follow the upper display (pitch changed ${dp.toFixed(1)}° for a ${da.toFixed(0)}° fold). Tabletop IMU mode is not usable on this device.` };
  // least squares
  const n = ps.length;
  const mx = ps.reduce((s, p) => s + p.pitch, 0) / n;
  const my = ps.reduce((s, p) => s + p.angle, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (const p of ps) {
    sxy += (p.pitch - mx) * (p.angle - my);
    sxx += (p.pitch - mx) ** 2;
  }
  const slope = sxy / sxx;
  const offset = my - slope * mx;
  let validationErrorDeg: number | null = null;
  if (validation) {
    const pv = unwrapNear(validation.pitch, ref);
    validationErrorDeg = Math.abs(slope * pv + offset - validation.angle);
  }
  return { ok: true, model: { slope, offset, validationErrorDeg, refPitch: ref, version: 1 } };
}

export function applyImuModel(m: ImuModel, pitch: number): number | null {
  return sanitizeAngle(m.slope * unwrapNear(pitch, m.refPitch) + m.offset);
}
