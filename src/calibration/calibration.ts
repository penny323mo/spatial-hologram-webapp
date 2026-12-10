/**
 * Spatial Calibration Engine — the single source of truth for physical parameters.
 * Persisted in localStorage (best-effort: iOS may evict storage; defaults always work).
 *
 * v4 (Addendum 01): hinge-provider settings + per-camera profiles (WP-HINGE / WP-UDC).
 * v3 data is migrated (old single camera block → every camera profile).
 */
import type { ImuModel } from '../hinge/angle-math';

export type DisplayMode = 'auto' | 'dual' | 'single';
export type HingeMode = 'auto' | 'direct' | 'imu' | 'manual' | 'fixed';
export type CameraRole = 'inner' | 'outer' | 'other';
export type ResolutionProfileId = 'A' | 'B' | 'C' | 'D';
export type FaceLightMode = 'off' | 'low' | 'medium' | 'auto';
export type KeepOutMode = 'none' | 'black' | 'dim';
export type PreprocessMode = 'off' | 'normalize';

export interface CameraProfile {
  /** which display plane the camera is embedded in */
  plane: 'upper' | 'lower';
  /** position on that plane, mm: x from horizontal centre (+right), y from the fold (−1 = device default) */
  xMm: number;
  yMm: number;
  pitchDeg: number;
  hfovDeg: number;
  rotation: 0 | 90 | 180 | 270;
  mirrorX: boolean;
  depthScale: number;
  /** radial distortion k1 on normalised image coords (0 = pinhole) */
  k1: number;
  /** true once the user has run a calibration step for this camera */
  calibrated: boolean;
  calibratedAt: string | null;
  version: 1;
}

export interface Calibration {
  version: 4;
  deviceProfile: DeviceProfileId;
  displayMode: DisplayMode;
  /** MANUAL interior hinge angle (P3), degrees: 0 closed, 180 flat */
  hingeAngleDeg: number;
  /** user explicitly set the manual angle (otherwise auto falls through to FIXED) */
  manualAngleSet: boolean;
  hingeMode: HingeMode;
  /** P4 fixed safe angle */
  fixedAngleDeg: number;
  imuModel: ImuModel | null;
  imuScreenOrientation: string | null;
  /** fold line position in CSS px; null = auto (segments API or estimate) */
  foldYCss: number | null;
  mmPerCssPx: number;
  hingeGapMm: number;
  cameraProfiles: Record<CameraRole, CameraProfile>;
  /** deviceId → role, assigned by the user after previewing the camera */
  cameraAssignments: Record<string, { role: CameraRole; label: string }>;
  /** preferred camera: 'auto' = facingMode:user */
  cameraSelection: 'auto' | CameraRole | `device:${string}`;
  resolutionProfile: ResolutionProfileId;
  faceLight: FaceLightMode;
  keepOut: KeepOutMode;
  preprocess: PreprocessMode;
  ipdMm: number;
  worldScale: number;
  smoothMinCutoff: number;
  smoothBeta: number;
}

export type DeviceProfileId = 'iphone-duo-inner' | 'generic-phone' | 'tablet' | 'desktop';

export interface DeviceProfile {
  id: DeviceProfileId;
  label: string;
  mmPerCssPx: number;
  cameraYmmFromTop: number;
  hfovDeg: number;
  defaultMode: DisplayMode;
  notes: string;
}

/**
 * iPhone Duo: inner panel 1878×2670 @ 430 ppi (Apple spec). DPR=3 is INFERRED (UNVERIFIED).
 * Inner under-display camera: Apple lists ƒ/1.8, 1080p, Center Stage — position and FOV
 * NOT published → defaults are guesses that must be calibrated.
 */
export const DEVICE_PROFILES: Record<DeviceProfileId, DeviceProfile> = {
  'iphone-duo-inner': { id: 'iphone-duo-inner', label: 'iPhone Duo (inner display, portrait, fold horizontal)', mmPerCssPx: 25.4 / (430 / 3), cameraYmmFromTop: 6, hfovDeg: 62, defaultMode: 'dual', notes: 'Camera location / FOV unverified — run calibration.' },
  'generic-phone': { id: 'generic-phone', label: 'Generic iPhone / phone', mmPerCssPx: 25.4 / (460 / 3), cameraYmmFromTop: 5, hfovDeg: 60, defaultMode: 'single', notes: 'Single-plane (window) mode.' },
  tablet: { id: 'tablet', label: 'iPad / tablet', mmPerCssPx: 25.4 / (264 / 2), cameraYmmFromTop: 8, hfovDeg: 70, defaultMode: 'single', notes: 'Single-plane (window) mode.' },
  desktop: { id: 'desktop', label: 'Desktop / laptop', mmPerCssPx: 25.4 / 96, cameraYmmFromTop: 8, hfovDeg: 65, defaultMode: 'single', notes: 'CSS reference pixel — calibrate with the ruler.' },
};

export const HINGE_PRESETS = [90, 105, 120, 135, 180] as const;
export const DEFAULT_FIXED_ANGLE = 110;

export function guessProfile(env: { hasSegmentsApi: boolean; segmentsCount: number; touch: boolean; screenShort: number; screenLong: number }): DeviceProfileId {
  if (env.segmentsCount === 2) return 'iphone-duo-inner';
  if (!env.touch) return 'desktop';
  const aspect = env.screenShort / env.screenLong;
  if (env.screenShort >= 600 && env.screenShort <= 680 && aspect > 0.66 && aspect < 0.74) return 'iphone-duo-inner';
  if (env.screenShort >= 740) return 'tablet';
  return 'generic-phone';
}

export function defaultCameraProfile(profileId: DeviceProfileId): CameraProfile {
  return {
    plane: 'upper', xMm: 0, yMm: -1, pitchDeg: 0, hfovDeg: DEVICE_PROFILES[profileId].hfovDeg, rotation: 0,
    mirrorX: true, depthScale: 1, k1: 0, calibrated: false, calibratedAt: null, version: 1,
  };
}

export function defaultCalibration(profileId: DeviceProfileId): Calibration {
  const p = DEVICE_PROFILES[profileId];
  const cam = defaultCameraProfile(profileId);
  return {
    version: 4,
    deviceProfile: profileId,
    displayMode: 'auto',
    hingeAngleDeg: DEFAULT_FIXED_ANGLE,
    manualAngleSet: false,
    hingeMode: 'auto',
    fixedAngleDeg: DEFAULT_FIXED_ANGLE,
    imuModel: null,
    imuScreenOrientation: null,
    foldYCss: null,
    mmPerCssPx: p.mmPerCssPx,
    hingeGapMm: 0,
    cameraProfiles: { inner: { ...cam }, outer: { ...cam }, other: { ...cam } },
    cameraAssignments: {},
    cameraSelection: 'auto',
    resolutionProfile: 'B',
    faceLight: 'off',
    keepOut: 'none',
    preprocess: 'off',
    ipdMm: 63,
    worldScale: 1,
    smoothMinCutoff: 1.2,
    smoothBeta: 0.04,
  };
}

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const pick = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);

function sanitizeCamera(raw: unknown, d: CameraProfile): CameraProfile {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    plane: pick(r.plane, ['upper', 'lower'] as const, d.plane),
    xMm: num(r.xMm, -200, 200, d.xMm),
    yMm: num(r.yMm, -1, 400, d.yMm),
    pitchDeg: num(r.pitchDeg, -45, 45, d.pitchDeg),
    hfovDeg: num(r.hfovDeg, 30, 120, d.hfovDeg),
    rotation: ([0, 90, 180, 270] as const).includes(r.rotation as 0) ? (r.rotation as 0 | 90 | 180 | 270) : d.rotation,
    mirrorX: typeof r.mirrorX === 'boolean' ? r.mirrorX : d.mirrorX,
    depthScale: num(r.depthScale, 0.25, 4, d.depthScale),
    k1: num(r.k1, -0.5, 0.5, d.k1),
    calibrated: r.calibrated === true,
    calibratedAt: typeof r.calibratedAt === 'string' ? r.calibratedAt : null,
    version: 1,
  };
}

function sanitizeImu(raw: unknown): ImuModel | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== 1 || ![r.slope, r.offset, r.refPitch].every((x) => typeof x === 'number' && Number.isFinite(x))) return null;
  return { slope: r.slope as number, offset: r.offset as number, refPitch: r.refPitch as number, validationErrorDeg: typeof r.validationErrorDeg === 'number' ? r.validationErrorDeg : null, version: 1 };
}

/** v3 → v4 migration: the single camera block becomes every camera profile. */
function migrate(r: Record<string, unknown>): Record<string, unknown> {
  if (r.version !== 3) return r;
  const cam = {
    plane: 'upper', xMm: r.cameraXmm, yMm: r.cameraYmm, pitchDeg: r.cameraPitchDeg, hfovDeg: r.cameraHfovDeg,
    rotation: r.cameraRotation, mirrorX: r.mirrorX, depthScale: r.depthScale, k1: 0, calibrated: false, calibratedAt: null, version: 1,
  };
  // v3 calibration belonged to the single (front) camera → only the INNER profile inherits it
  return { ...r, version: 4, manualAngleSet: true, cameraProfiles: { inner: cam } };
}

/** Validate untrusted (persisted) data, clamping every field to a sane range. */
export function sanitize(raw: unknown, fallbackProfile: DeviceProfileId): Calibration {
  const base = defaultCalibration(fallbackProfile);
  if (!raw || typeof raw !== 'object') return base;
  const r = migrate(raw as Record<string, unknown>);
  if (r.version !== 4) return base;
  const profile = pick(r.deviceProfile, Object.keys(DEVICE_PROFILES) as DeviceProfileId[], base.deviceProfile);
  const d = defaultCalibration(profile);
  const cps = (r.cameraProfiles ?? {}) as Record<string, unknown>;
  const assignments: Calibration['cameraAssignments'] = {};
  if (r.cameraAssignments && typeof r.cameraAssignments === 'object')
    for (const [id, v] of Object.entries(r.cameraAssignments as Record<string, { role?: unknown; label?: unknown }>))
      if (typeof id === 'string' && id.length < 256 && v && ['inner', 'outer', 'other'].includes(v.role as string))
        assignments[id] = { role: v.role as CameraRole, label: String(v.label ?? '').slice(0, 120) };
  const sel = r.cameraSelection;
  const cameraSelection: Calibration['cameraSelection'] =
    typeof sel === 'string' && (['auto', 'inner', 'outer', 'other'].includes(sel) || (sel.startsWith('device:') && sel.length < 270)) ? (sel as Calibration['cameraSelection']) : 'auto';
  const foldY = r.foldYCss === null || r.foldYCss === undefined ? null : num(r.foldYCss, 40, 4000, NaN);
  return {
    version: 4,
    deviceProfile: profile,
    displayMode: pick(r.displayMode, ['auto', 'dual', 'single'] as const, 'auto'),
    hingeAngleDeg: num(r.hingeAngleDeg, 0, 180, d.hingeAngleDeg),
    manualAngleSet: r.manualAngleSet === true,
    hingeMode: pick(r.hingeMode, ['auto', 'direct', 'imu', 'manual', 'fixed'] as const, 'auto'),
    fixedAngleDeg: num(r.fixedAngleDeg, 0, 180, DEFAULT_FIXED_ANGLE),
    imuModel: sanitizeImu(r.imuModel),
    imuScreenOrientation: typeof r.imuScreenOrientation === 'string' ? r.imuScreenOrientation : null,
    foldYCss: Number.isFinite(foldY as number) ? (foldY as number) : null,
    mmPerCssPx: num(r.mmPerCssPx, 0.05, 1, d.mmPerCssPx),
    hingeGapMm: num(r.hingeGapMm, 0, 20, 0),
    cameraProfiles: {
      inner: sanitizeCamera(cps.inner, d.cameraProfiles.inner),
      outer: sanitizeCamera(cps.outer, d.cameraProfiles.outer),
      other: sanitizeCamera(cps.other, d.cameraProfiles.other),
    },
    cameraAssignments: assignments,
    cameraSelection,
    resolutionProfile: pick(r.resolutionProfile, ['A', 'B', 'C', 'D'] as const, 'B'),
    faceLight: pick(r.faceLight, ['off', 'low', 'medium', 'auto'] as const, 'off'),
    keepOut: pick(r.keepOut, ['none', 'black', 'dim'] as const, 'none'),
    preprocess: pick(r.preprocess, ['off', 'normalize'] as const, 'off'),
    ipdMm: num(r.ipdMm, 45, 80, 63),
    worldScale: num(r.worldScale, 0.3, 3, 1),
    smoothMinCutoff: num(r.smoothMinCutoff, 0.05, 10, d.smoothMinCutoff),
    smoothBeta: num(r.smoothBeta, 0, 2, d.smoothBeta),
  };
}

const KEY = 'spatial-hologram.calibration';

export class CalibrationStore {
  private listeners = new Set<(c: Calibration) => void>();
  value: Calibration;
  readonly persisted: boolean;
  constructor(private fallbackProfile: DeviceProfileId) {
    let raw: unknown = null;
    try {
      const s = localStorage.getItem(KEY);
      raw = s ? JSON.parse(s) : null;
    } catch {
      raw = null;
    }
    this.value = sanitize(raw, fallbackProfile);
    this.persisted = raw !== null;
  }
  update(patch: Partial<Calibration>): void {
    this.value = sanitize({ ...this.value, ...patch }, this.fallbackProfile);
    this.save();
    this.listeners.forEach((l) => l(this.value));
  }
  updateCamera(role: CameraRole, patch: Partial<CameraProfile>, markCalibrated = true): void {
    const cur = this.value.cameraProfiles[role];
    const next = { ...cur, ...patch, ...(markCalibrated ? { calibrated: true, calibratedAt: new Date().toISOString() } : {}) };
    this.update({ cameraProfiles: { ...this.value.cameraProfiles, [role]: next } });
  }
  reset(profile?: DeviceProfileId): void {
    this.value = defaultCalibration(profile ?? this.value.deviceProfile);
    this.save();
    this.listeners.forEach((l) => l(this.value));
  }
  onChange(l: (c: Calibration) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.value));
    } catch {
      /* storage unavailable — calibration stays in memory */
    }
  }
}
