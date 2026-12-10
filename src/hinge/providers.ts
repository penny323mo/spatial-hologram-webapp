/**
 * Hinge angle providers P0–P4. Each probes REAL runtime capability; an API's name existing
 * is never treated as proof that it delivers data.
 */
import type { Calibration } from '../calibration/calibration';
import { applyImuModel, fromRadians, gravityPitchDeg, isAtRest, sanitizeAngle, type Gravity } from './angle-math';
import type { AngleSample, Availability, HingeAngleProvider } from './types';

const now = () => performance.now();

function sample(p: Omit<AngleSample, 'timestamp' | 'isStale'> & { timestamp?: number }): AngleSample {
  return { timestamp: now(), isStale: false, ...p };
}

// ---------------------------------------------------------------------------
// P0 — Web native hinge angle
// Research (2026-12): no shipping or specified Web API exposes a continuous hinge angle.
// Safari 27.1 Device Posture API = 'folded' | 'continuous' only (behind a flag).
// This provider therefore reports UNAVAILABLE; it exists so a future, verified API can be
// added in ONE place without touching the projection core.
// ---------------------------------------------------------------------------
export class WebNativeHingeProvider implements HingeAngleProvider {
  readonly id = 'P0-web' as const;
  readonly kind = 'DIRECT_SENSOR_READING' as const;
  readonly label = 'Web API (direct)';
  availability(): Availability {
    return { status: 'UNAVAILABLE', detail: 'No Web API provides a continuous hinge angle. Device Posture reports only folded/continuous.' };
  }
  async start(): Promise<void> {
    throw new Error('P0 unavailable');
  }
  stop(): void {}
}

// ---------------------------------------------------------------------------
// P1 — Native iOS via Capacitor bridge (UIHingeInteraction / UIHinge.angle, iOS 27.1+)
// Only exists inside the optional Capacitor wrapper (native/ios). Never in Safari/GitHub Pages.
// Bridge plugin: @erkamyaman/capacitor-foldable 9.1.1 — getHingeAngle() degrees (0 closed,
// 180 flat) + 'hingeAngleChange' events.
// ---------------------------------------------------------------------------
interface FoldablePluginLike {
  getHingeAngle(): Promise<{ angle: number | null; status: string | null }>;
  addListener(ev: 'hingeAngleChange', cb: (e: { angle: number }) => void): Promise<{ remove: () => Promise<void> }>;
}
interface CapacitorLike {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, unknown>;
  registerPlugin?: (name: string) => unknown;
}

let registered: FoldablePluginLike | null = null;
/**
 * Plugin access is UNVERIFIED until the wrapper is built (AUDIT-HINGE M7): Capacitor ≥3 exposes
 * native plugins through `registerPlugin(name)`; legacy `Capacitor.Plugins.X` is tried first.
 */
export function nativeFoldablePlugin(): FoldablePluginLike | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: CapacitorLike }).Capacitor;
  if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== 'ios') return null;
  let p = cap.Plugins?.Foldable as FoldablePluginLike | undefined;
  if (!p && cap.registerPlugin) p = registered ??= cap.registerPlugin('Foldable') as FoldablePluginLike;
  return p && typeof p.getHingeAngle === 'function' ? p : null;
}

export class NativeHingeProvider implements HingeAngleProvider {
  readonly id = 'P1-native' as const;
  readonly kind = 'DIRECT_SENSOR_READING' as const;
  readonly label = 'Native iOS hinge sensor';
  private handle: { remove: () => Promise<void> } | null = null;
  private poll = 0;
  /** set after the first real reading: null angle (iOS < 27.1, no hinge) means unavailable */
  verified: boolean | null = null;
  /** heartbeat period: 'hingeAngleChange' only fires on change, so a still hinge must not look dead */
  static readonly HEARTBEAT_MS = 500;
  availability(): Availability {
    if (!nativeFoldablePlugin()) return { status: 'UNAVAILABLE', detail: 'Only available inside the native iOS wrapper (Capacitor), not in Safari / PWA.' };
    if (this.verified === false) return { status: 'UNAVAILABLE', detail: 'Native plugin returned no hinge angle (iOS < 27.1 or no hinge).' };
    return this.verified ? { status: 'AVAILABLE' } : { status: 'UNVERIFIED', detail: 'Native plugin present; waiting for first reading.' };
  }
  async start(onSample: (s: AngleSample) => void): Promise<void> {
    const p = nativeFoldablePlugin();
    if (!p) throw new Error('native plugin missing');
    const emit = (raw: unknown) => {
      const a = sanitizeAngle(raw);
      if (a === null) return;
      onSample(sample({ angleDegrees: a, source: 'DIRECT_SENSOR_READING', provider: this.id, confidence: 0.95, isEstimated: false, isCalibrated: false, availabilityStatus: 'AVAILABLE' }));
    };
    const first = await p.getHingeAngle();
    this.verified = first.angle !== null && sanitizeAngle(first.angle) !== null;
    if (!this.verified) throw new Error('native hinge angle unavailable');
    emit(first.angle);
    this.handle = await p.addListener('hingeAngleChange', (e) => emit(e.angle));
    // Heartbeat poll: a failing/null poll stops the samples → HingeManager detects the failure.
    this.poll = window.setInterval(() => {
      p.getHingeAngle().then((r) => (r.angle === null ? undefined : emit(r.angle))).catch(() => {});
    }, NativeHingeProvider.HEARTBEAT_MS);
  }
  stop(): void {
    clearInterval(this.poll);
    void this.handle?.remove();
    this.handle = null;
  }
}
// (fromRadians is exported for a direct-UIKit bridge that sends radians.)
void fromRadians;

// ---------------------------------------------------------------------------
// P2 — Tabletop IMU estimation (DeviceMotion gravity). UNVERIFIED until validated on device.
// ---------------------------------------------------------------------------
type MotionPermissionHost = { requestPermission?: () => Promise<'granted' | 'denied'> };

export class ImuTabletopProvider implements HingeAngleProvider {
  readonly id = 'P2-imu' as const;
  readonly kind = 'ESTIMATED_ANGLE' as const;
  readonly label = 'Tabletop IMU estimate';
  permission: 'unknown' | 'granted' | 'denied' = 'unknown';
  /** latest raw gravity pitch (for the calibration wizard) + when it was measured */
  lastPitch: number | null = null;
  lastPitchAt = 0;
  lastAtRest = false;
  /** lateral tilt guard: hinge axis must stay level (|g.x| small) for the tabletop model */
  lastLevel = false;
  eventRate = 0;
  private listener: ((e: DeviceMotionEvent) => void) | null = null;
  private onSample: ((s: AngleSample) => void) | null = null;
  private evTimes: number[] = [];
  private acc = { y: 0, z: 0, n: 0, rest: true };
  private lastEmit = 0;
  static readonly MAX_VALIDATION_ERROR = 3;
  constructor(private getCal: () => Calibration) {}

  static supported(): boolean {
    return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  }
  availability(): Availability {
    if (!ImuTabletopProvider.supported()) return { status: 'UNAVAILABLE', detail: 'DeviceMotionEvent not supported.' };
    if (this.permission === 'denied') return { status: 'UNAVAILABLE', detail: 'Motion permission denied.' };
    const cal = this.getCal();
    if (!cal.imuModel) return { status: 'NEEDS_CALIBRATION', detail: 'Run the tabletop IMU calibration (flat → 90° → verify).' };
    if (cal.imuModel.validationErrorDeg === null) return { status: 'NEEDS_CALIBRATION', detail: 'IMU model not validated at a third angle.' };
    if (cal.imuModel.validationErrorDeg > ImuTabletopProvider.MAX_VALIDATION_ERROR)
      return { status: 'NEEDS_CALIBRATION', detail: `Validation error ${cal.imuModel.validationErrorDeg.toFixed(1)}° exceeds ${ImuTabletopProvider.MAX_VALIDATION_ERROR}° — recalibrate.` };
    if (cal.imuScreenOrientation && cal.imuScreenOrientation !== currentOrientation())
      return { status: 'NEEDS_CALIBRATION', detail: 'Screen orientation changed since IMU calibration.' };
    if (this.permission !== 'granted') return { status: 'NEEDS_PERMISSION', detail: 'Tap “Enable motion sensor”.' };
    return { status: 'UNVERIFIED', detail: `Estimated; validated error ${cal.imuModel.validationErrorDeg.toFixed(1)}° on this device. Lower half must stay flat & still.` };
  }

  /** must be called from a user gesture on iOS */
  async requestPermission(): Promise<boolean> {
    const host = (window as unknown as { DeviceMotionEvent?: MotionPermissionHost }).DeviceMotionEvent;
    try {
      if (host?.requestPermission) this.permission = (await host.requestPermission()) === 'granted' ? 'granted' : 'denied';
      else this.permission = ImuTabletopProvider.supported() ? 'granted' : 'denied';
    } catch {
      this.permission = 'denied';
    }
    if (this.permission === 'granted') this.listen();
    return this.permission === 'granted';
  }

  /** one passive listener for the session (wizard needs fresh raw data even when not selected) */
  private listen(): void {
    if (this.listener) return;
    this.listener = (e: DeviceMotionEvent) => {
      const g = e.accelerationIncludingGravity;
      if (!g || g.x === null || g.y === null || g.z === null) return;
      const t = now();
      this.evTimes.push(t);
      while (this.evTimes.length && t - this.evTimes[0] > 1000) this.evTimes.shift();
      this.eventRate = this.evTimes.length;
      const grav: Gravity = { x: g.x, y: g.y, z: g.z };
      const rr = e.rotationRate;
      const rot = rr ? Math.hypot(rr.alpha ?? 0, rr.beta ?? 0, rr.gamma ?? 0) : 0;
      const pitch = gravityPitchDeg(grav);
      const level = Math.abs(grav.x) < 0.15 * Math.hypot(grav.x, grav.y, grav.z);
      const rest = isAtRest(grav, rot) && level;
      this.lastPitch = pitch;
      this.lastPitchAt = t;
      this.lastAtRest = rest;
      this.lastLevel = level;
      // average the gravity VECTOR (not the angle) → no ±180° wrap error (AUDIT-HINGE M2)
      this.acc.y += grav.y;
      this.acc.z += grav.z;
      this.acc.n++;
      this.acc.rest &&= rest;
      if (t - this.lastEmit < 33) return; // ≤30 Hz output, averaged
      this.lastEmit = t;
      const avg = gravityPitchDeg({ x: 0, y: this.acc.y / this.acc.n, z: this.acc.z / this.acc.n });
      const allRest = this.acc.rest;
      this.acc = { y: 0, z: 0, n: 0, rest: true };
      const onSample = this.onSample;
      if (!onSample) return;
      const model = this.getCal().imuModel;
      if (!model) return;
      const a = applyImuModel(model, avg);
      if (a === null) return;
      const err = model.validationErrorDeg ?? 10;
      onSample(sample({
        angleDegrees: a, source: 'ESTIMATED_ANGLE', provider: this.id,
        // handled / tilted sideways → whole-body motion contaminates the estimate (cannot be
        // separated from folding with a single IMU — see RISKS R-15)
        confidence: allRest ? Math.max(0.2, Math.min(0.75, 1 - err / 10)) : 0.1,
        isEstimated: true, isCalibrated: true, availabilityStatus: 'UNVERIFIED',
      }));
    };
    window.addEventListener('devicemotion', this.listener);
  }

  /** wizard: is the latest raw reading fresh enough to capture? */
  freshPitch(maxAgeMs = 300): number | null {
    return this.lastPitch !== null && now() - this.lastPitchAt <= maxAgeMs ? this.lastPitch : null;
  }

  async start(onSample: (s: AngleSample) => void): Promise<void> {
    const av = this.availability();
    if (av.status !== 'UNVERIFIED' && av.status !== 'AVAILABLE') throw new Error(av.detail);
    this.listen();
    this.onSample = onSample;
  }
  stop(): void {
    this.onSample = null; // passive listener stays for the wizard; it emits nothing when stopped
  }
}

export function currentOrientation(): string {
  if (typeof window === 'undefined') return 'unknown';
  try {
    return screen.orientation?.type ?? (innerWidth > innerHeight ? 'landscape' : 'portrait');
  } catch {
    return 'unknown';
  }
}

// ---------------------------------------------------------------------------
// P3 — Manual calibration, P4 — fixed safe angle
// ---------------------------------------------------------------------------
export class ManualHingeProvider implements HingeAngleProvider {
  readonly id = 'P3-manual' as const;
  readonly kind = 'MANUALLY_CALIBRATED' as const;
  readonly label = 'Manual angle';
  constructor(private getCal: () => Calibration) {}
  availability(): Availability {
    return this.getCal().manualAngleSet ? { status: 'AVAILABLE' } : { status: 'NEEDS_CALIBRATION', detail: 'Set the angle in Calibrate.' };
  }
  current(): AngleSample {
    return sample({ angleDegrees: this.getCal().hingeAngleDeg, source: 'MANUALLY_CALIBRATED', provider: this.id, confidence: 0.6, isEstimated: false, isCalibrated: true, availabilityStatus: 'AVAILABLE' });
  }
  async start(onSample: (s: AngleSample) => void): Promise<void> {
    onSample(this.current());
  }
  stop(): void {}
}

export class FixedHingeProvider implements HingeAngleProvider {
  readonly id = 'P4-fixed' as const;
  readonly kind = 'FIXED_ANGLE' as const;
  readonly label = 'Fixed safe angle';
  constructor(private getCal: () => Calibration) {}
  availability(): Availability {
    return { status: 'AVAILABLE' };
  }
  current(): AngleSample {
    return sample({ angleDegrees: this.getCal().fixedAngleDeg, source: 'FIXED_ANGLE', provider: this.id, confidence: 0.3, isEstimated: false, isCalibrated: false, availabilityStatus: 'AVAILABLE' });
  }
  async start(onSample: (s: AngleSample) => void): Promise<void> {
    onSample(this.current());
  }
  stop(): void {}
}
