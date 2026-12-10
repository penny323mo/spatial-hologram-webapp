/**
 * WP-HINGE — unified hinge-angle data model.
 * Convention (all modules): 0° = fully closed, 90° = displays perpendicular, 180° = flat.
 */
export type AngleSourceKind =
  | 'DIRECT_SENSOR_READING' // P0 web-native or P1 native UIHinge
  | 'ESTIMATED_ANGLE' // P2 tabletop IMU
  | 'MANUALLY_CALIBRATED' // P3 user slider
  | 'FIXED_ANGLE' // P4 safe default
  | 'UNAVAILABLE';

export type ProviderId = 'P0-web' | 'P1-native' | 'P2-imu' | 'P3-manual' | 'P4-fixed';

export type Availability =
  | { status: 'AVAILABLE'; detail?: string }
  | { status: 'NEEDS_CALIBRATION'; detail: string }
  | { status: 'NEEDS_PERMISSION'; detail: string }
  | { status: 'UNVERIFIED'; detail: string }
  | { status: 'UNAVAILABLE'; detail: string };

export interface AngleSample {
  angleDegrees: number;
  source: AngleSourceKind;
  provider: ProviderId;
  /** performance.now() timestamp of the measurement (ms) */
  timestamp: number;
  /** 0..1 */
  confidence: number;
  isEstimated: boolean;
  isCalibrated: boolean;
  isStale: boolean;
  availabilityStatus: Availability['status'];
  /** true while the output is a hold/blend between two sources (value is not a single reading) */
  blending?: boolean;
}

export interface HingeAngleProvider {
  readonly id: ProviderId;
  readonly kind: AngleSourceKind;
  readonly label: string;
  /** probe runtime capability — must never assume an API works because its name exists */
  availability(): Availability;
  start(onSample: (s: AngleSample) => void): Promise<void>;
  stop(): void;
}

export const ANGLE_MIN = 0;
export const ANGLE_MAX = 180;
