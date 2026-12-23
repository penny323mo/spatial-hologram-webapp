/**
 * Spatial Calibration Engine — the single source of truth for physical parameters.
 * Persisted in localStorage (best-effort: iOS may evict storage; defaults always work).
 *
 * v4 (Addendum 01): hinge-provider settings + per-camera profiles (WP-HINGE / WP-UDC).
 * v3 data is migrated (old single camera block → every camera profile).
 */
import type { ImuModel } from '../hinge/angle-math';
import { DUO_MODEL } from '../device/duo-model';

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
  /** 'model' = position from the physical mount model (side/inset/fold); 'custom' = xMm/yMm/plane */
  mount: 'model' | 'custom';
  /** mirror/rotation were determined by the guided head-motion test (not assumed) */
  axisCalibrated: boolean;
  /** lateral correction from the centring step, mm (added to the model x) */
  xCorrectionMm: number;
  /** Directive 06-C: lateral tracking gain (camera-space x multiplier) from the STEP 4 two-viewpoint alignment */
  xGain: number;
  /** panel ('upper'|'lower') the axis test was run on; rotation/mirror are only valid there */
  axisPanel: 'upper' | 'lower' | null;
  /** true ONLY after a known-distance capture (enables centimetre wording) */
  distanceCalibrated: boolean;
  /** version of the axis-calibration METHOD that produced rotation/mirror (Directive 03 §4).
   *  Anything below AXIS_CAL_VERSION came from the defective time-phase method and is invalid. */
  axisVersion: number;
  /** the user confirmed on the direction self-check that left/right move the indicator correctly */
  directionConfirmed: boolean;
  /** screen-centre baseline acquired after the mapping (Directive 04 WP-01); residual reported */
  centreCalibrated: boolean;
  /** last measured centre residual (world X of the centred viewer before correction), mm */
  centreResidualMm: number | null;
  /** physical model width (mm) the centre correction was measured under; a different width = stale (D04 F3) */
  centreBasisWmm: number | null;
  /** D07 R28: the device this profile was calibrated with, for the unassigned role `other` (two different devices
   *  that both resolve to `other` are not the same camera); null = not bound (stored before D07, or inner / outer,
   *  which cameraAssignments bind). Camera-pairing data, never exported. */
  boundDeviceId: string | null;
  /** D07 R28: the calibrated camera's label (e.g. "Front Camera"); identifies it again when the browser reports a
   *  new deviceId, but only while no other available camera has the same label (spec §2.1 rule 5) */
  boundLabel: string | null;
  /** D08 §2.5: 'basic' = the quick visual calibration was accepted at the basic tier (the left / right cross-check
   *  passed only under a camera depth-model assumption); null = full (fine / advanced / stored before D08) */
  calibrationLevel: 'basic' | null;
  version: 1;
}

/** 1 = time-phase average (Directive 02, defective — see tests/unit/axis-regression.test.ts);
 *  2 = motion-driven state machine + independent validation + user direction check (Directive 03);
 *  3 = side chosen BEFORE calibration, screen-centre baseline with fresh samples, direction origin =
 *      centre baseline (Directive 04). v2 results may have been made with the assumed-RIGHT side. */
export const AXIS_CAL_VERSION = 3;

/** a valid, current-method calibration of ONE camera profile (D07 R28 / R29: the one rule; docs/DIRECTIVE_07_SPEC.md §2) */
export function profileValid(p: CameraProfile, dual: boolean): boolean {
  return p.axisCalibrated && p.axisVersion === AXIS_CAL_VERSION && p.directionConfirmed && (p.centreCalibrated || p.mount === 'custom' || !dual);
}

export interface Calibration {
  version: 5;
  /** user confirmed the device type once (Setup Assistant) */
  deviceConfirmed: boolean;
  /** Spatial Setup Assistant completed at least once */
  setupComplete: boolean;
  /** shows engineering controls (sliders, Geometry Lab, diagnostics) */
  developerMode: boolean;
  /** camera mount (Directive 02 §6) */
  cameraSideWhenUp: 'left' | 'right' | 'unknown';
  cameraRefOrientation: string | null;
  cameraPanelMode: 'auto' | 'upper' | 'lower';
  cameraEdgeInsetMm: number;
  cameraFromFoldMm: number;
  /** cameraFromFoldMm was set by the straight-line alignment step (else: model ESTIMATE ±25 mm) */
  cameraFoldAligned: boolean;
  /** flexible-panel bend radius at the hinge, mm */
  bendRadiusMm: number;
  /** physical scale (Directive 04 WP-03): 'auto' = derived from the actual CSS span (resolver) */
  scaleMode: 'auto' | 'ruler' | 'manual';
  rulerMmPerCssPx: number | null;
  /** layout width (CSS px) at the time of the ruler measurement — a different width voids it */
  rulerRefCssW: number | null;
  /** user confirmed 「我已經使用完整內屏」 */
  fullPanelConfirmed: boolean;
  /** stage centre position as a fraction of the lower display depth (from the fold); small = less
   *  binocular conflict (see SPATIAL_ILLUSION_ROOT_CAUSE.md RC-09) */
  stageDepthFraction: number;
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
  /** viewport height (CSS px) when the user aligned foldYCss with the physical crease (Directive 04.2A WP-00).
   *  A different viewport height (Safari ↔ PWA, bars) makes the stored line invalid → re-align.
   *  null = set without a basis (developer panel): always used. */
  foldBasisHCss: number | null;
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
  'iphone-duo-inner': { id: 'iphone-duo-inner', label: 'iPhone Duo (inner display, portrait, fold horizontal)', mmPerCssPx: DUO_MODEL.mmPerCssPx.value, cameraYmmFromTop: 6, hfovDeg: 62, defaultMode: 'dual', notes: 'Camera location / FOV unverified — run calibration.' },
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
    mirrorX: true, depthScale: 1, k1: 0, calibrated: false, calibratedAt: null, mount: 'model', axisCalibrated: false, xCorrectionMm: 0, xGain: 1, axisPanel: null, distanceCalibrated: false, axisVersion: 0, directionConfirmed: false, centreCalibrated: false, centreResidualMm: null, centreBasisWmm: null, boundDeviceId: null, boundLabel: null, calibrationLevel: null, version: 1,
  };
}

export function defaultCalibration(profileId: DeviceProfileId): Calibration {
  const p = DEVICE_PROFILES[profileId];
  const cam = defaultCameraProfile(profileId);
  const duo = profileId === 'iphone-duo-inner';
  return {
    version: 5,
    deviceConfirmed: false,
    setupComplete: false,
    developerMode: false,
    cameraSideWhenUp: 'unknown',
    cameraRefOrientation: null,
    cameraPanelMode: 'auto',
    cameraEdgeInsetMm: duo ? DUO_MODEL.cameraEdgeInsetMm.value : 0,
    cameraFromFoldMm: duo ? DUO_MODEL.cameraFromFoldMm.value : 0,
    cameraFoldAligned: false,
    bendRadiusMm: duo ? DUO_MODEL.bendRadiusMm.value : 0,
    scaleMode: 'auto',
    rulerMmPerCssPx: null,
    rulerRefCssW: null,
    fullPanelConfirmed: false,
    stageDepthFraction: 0.28,
    deviceProfile: profileId,
    displayMode: 'auto',
    hingeAngleDeg: DEFAULT_FIXED_ANGLE,
    manualAngleSet: false,
    hingeMode: 'auto',
    fixedAngleDeg: DEFAULT_FIXED_ANGLE,
    imuModel: null,
    imuScreenOrientation: null,
    foldYCss: null,
    foldBasisHCss: null,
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
    mount: r.mount === 'custom' ? 'custom' : 'model',
    // an axis calibration from an older (defective) method is INVALID → must be redone;
    // every other camera setting is kept (Directive 03 §4)
    axisCalibrated: r.axisCalibrated === true && r.axisVersion === AXIS_CAL_VERSION,
    // the centre correction belongs to a current-method calibration only
    xCorrectionMm: r.axisVersion === AXIS_CAL_VERSION ? num(r.xCorrectionMm, -60, 60, 0) : 0,
    xGain: r.axisVersion === AXIS_CAL_VERSION ? num(r.xGain, 0.5, 1.5, 1) : 1,
    axisPanel: r.axisPanel === 'upper' || r.axisPanel === 'lower' ? r.axisPanel : null,
    distanceCalibrated: r.distanceCalibrated === true,
    axisVersion: r.axisVersion === AXIS_CAL_VERSION ? AXIS_CAL_VERSION : 0,
    directionConfirmed: r.directionConfirmed === true && r.axisVersion === AXIS_CAL_VERSION && r.axisCalibrated === true,
    centreCalibrated: r.centreCalibrated === true && r.axisVersion === AXIS_CAL_VERSION,
    centreResidualMm: r.axisVersion === AXIS_CAL_VERSION && typeof r.centreResidualMm === 'number' && Number.isFinite(r.centreResidualMm) ? r.centreResidualMm : null,
    centreBasisWmm: typeof r.centreBasisWmm === 'number' && Number.isFinite(r.centreBasisWmm) && r.centreBasisWmm > 0 ? r.centreBasisWmm : null,
    boundDeviceId: typeof r.boundDeviceId === 'string' && r.boundDeviceId.length > 0 && r.boundDeviceId.length <= 512 ? r.boundDeviceId : null,
    boundLabel: typeof r.boundLabel === 'string' && r.boundLabel.length > 0 && r.boundLabel.length <= 200 ? r.boundLabel : null,
    calibrationLevel: r.calibrationLevel === 'basic' ? 'basic' : null,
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
function migrate(r0: Record<string, unknown>): Record<string, unknown> {
  let r = r0;
  if (r.version === 3) r = migrate3(r);
  if (r.version === 4) {
    // v4 → v5: physical-model recovery. The old Duo scale (25.4/143.33 = 0.1772) was 7 % too large
    // (RC-05); replace it only when it is still the old default. Camera profiles with a user-set
    // xMm/yMm keep them as a CUSTOM mount; everything else uses the physical mount model.
    const OLD_DUO_SCALE = 25.4 / (430 / 3);
    const cps = (r.cameraProfiles ?? {}) as Record<string, Record<string, unknown>>;
    // v1/v4 never let the user move the lens sideways (x was always 0 = the RC-02 error), so only a
    // NON-ZERO x is a deliberate custom position; everything else uses the off-centre model (Reviewer B H-2)
    const conv = Object.fromEntries(Object.entries(cps).map(([k, v]) => [k, { ...v, mount: v && typeof v.xMm === 'number' && v.xMm !== 0 ? 'custom' : 'model' }]));
    r = {
      ...r,
      version: 5,
      cameraProfiles: conv,
      mmPerCssPx: r.deviceProfile === 'iphone-duo-inner' && Math.abs((r.mmPerCssPx as number) - OLD_DUO_SCALE) < 1e-6 ? DUO_MODEL.mmPerCssPx.value : r.mmPerCssPx,
    };
  }
  return r;
}

function migrate3(r: Record<string, unknown>): Record<string, unknown> {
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
  if (r.version !== 5) return base;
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
  const side = (v: unknown) => (v === 'left' || v === 'right' ? v : 'unknown');
  return {
    version: 5,
    deviceConfirmed: r.deviceConfirmed === true,
    setupComplete: r.setupComplete === true,
    developerMode: r.developerMode === true,
    cameraSideWhenUp: side(r.cameraSideWhenUp),
    cameraRefOrientation: typeof r.cameraRefOrientation === 'string' ? r.cameraRefOrientation.slice(0, 40) : null,
    cameraPanelMode: pick(r.cameraPanelMode, ['auto', 'upper', 'lower'] as const, 'auto'),
    cameraEdgeInsetMm: num(r.cameraEdgeInsetMm, 0, 60, d.cameraEdgeInsetMm),
    cameraFromFoldMm: num(r.cameraFromFoldMm, 0, 160, d.cameraFromFoldMm),
    cameraFoldAligned: r.cameraFoldAligned === true,
    bendRadiusMm: num(r.bendRadiusMm, 0, 8, d.bendRadiusMm),
    scaleMode: pick(r.scaleMode, ['auto', 'ruler', 'manual'] as const, 'auto'),
    rulerMmPerCssPx: r.rulerMmPerCssPx === null || r.rulerMmPerCssPx === undefined ? null : num(r.rulerMmPerCssPx, 0.05, 1, NaN) || null,
    rulerRefCssW: r.rulerRefCssW === null || r.rulerRefCssW === undefined ? null : num(r.rulerRefCssW, 100, 4000, NaN) || null,
    fullPanelConfirmed: r.fullPanelConfirmed === true,
    stageDepthFraction: num(r.stageDepthFraction, 0.05, 0.7, 0.28),
    deviceProfile: profile,
    displayMode: pick(r.displayMode, ['auto', 'dual', 'single'] as const, 'auto'),
    hingeAngleDeg: num(r.hingeAngleDeg, 0, 180, d.hingeAngleDeg),
    manualAngleSet: r.manualAngleSet === true,
    hingeMode: pick(r.hingeMode, ['auto', 'direct', 'imu', 'manual', 'fixed'] as const, 'auto'),
    fixedAngleDeg: num(r.fixedAngleDeg, 0, 180, DEFAULT_FIXED_ANGLE),
    imuModel: sanitizeImu(r.imuModel),
    imuScreenOrientation: typeof r.imuScreenOrientation === 'string' ? r.imuScreenOrientation : null,
    foldYCss: Number.isFinite(foldY as number) ? (foldY as number) : null,
    foldBasisHCss: Number.isFinite(foldY as number) && typeof r.foldBasisHCss === 'number' ? num(r.foldBasisHCss, 100, 6000, NaN) || null : null,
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

/** what a diagnostics file may say about the calibration: a camera deviceId is a persistent, fingerprint-like identifier and
 *  never leaves the app — only roles, labels and whether a profile is bound to a camera */
export function calibrationForExport(c: Calibration) {
  const cam = ({ boundDeviceId, ...p }: CameraProfile) => ({ ...p, bound: boundDeviceId !== null });
  const { inner, outer, other } = c.cameraProfiles;
  return {
    ...c,
    cameraProfiles: { inner: cam(inner), outer: cam(outer), other: cam(other) },
    cameraAssignments: Object.values(c.cameraAssignments),
    cameraSelection: c.cameraSelection.startsWith('device:') ? 'device' : c.cameraSelection,
  };
}

const KEY = 'spatial-hologram.calibration';

/** §C12 R27: settings that move EVERY camera's lens model (a change here legitimately invalidates other profiles) */
export const SHARED_LENS_KEYS = ['cameraSideWhenUp', 'mmPerCssPx', 'scaleMode', 'rulerMmPerCssPx', 'fullPanelConfirmed', 'deviceProfile'] as const;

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
    // upgrade: a stored axis calibration from an older METHOD is invalidated explicitly (preferences kept) — per
    // profile (D07 R29): the roles whose stored calibration this launch invalidated
    try {
      const cps = (raw as { cameraProfiles?: Record<string, { axisCalibrated?: unknown; axisVersion?: unknown }> } | null)?.cameraProfiles ?? {};
      for (const [role, p] of Object.entries(cps)) if ((role === 'inner' || role === 'outer' || role === 'other') && p?.axisCalibrated === true && Number(p.axisVersion ?? 0) < AXIS_CAL_VERSION) this.upgradeInvalidated.add(role);
    } catch {
      this.upgradeInvalidated.clear();
    }
  }
  /** D07 R29: roles whose older-method calibration was invalidated at load and not yet recalibrated (validity itself
   *  is profileValid(); this set only drives the one-time notice). Left only by a COMMITTED valid calibration. */
  readonly upgradeInvalidated = new Set<CameraRole>();
  /** the one-time upgrade notice (never part of the calibration validity — D07 R29) */
  get axisInvalidatedByUpgrade(): boolean {
    return this.upgradeInvalidated.size > 0;
  }
  /**
   * D06-C §C11 R21 — a calibration run is a DRAFT: every change is live in memory but NOT written to storage until
   * commitDraft(); rollbackDraft() (cancel / failure / leaving setup) restores the committed value, and a reload reads
   * the committed value because nothing else was stored.
   */
  private draftBase: Calibration | null = null;
  get drafting(): boolean {
    return this.draftBase !== null;
  }
  /** the setting that is stored (the draft's base while a draft is open) */
  get committed(): Calibration {
    return this.draftBase ?? this.value;
  }
  beginDraft(): void {
    if (!this.draftBase) this.draftBase = this.value;
  }
  /**
   * §C12 R27: `target` = the ONE camera this run calibrated — every other camera profile returns to its committed
   * value, unless a shared lens-model dependency changed in this draft (the physical camera side or scale: every
   * camera's lens position moves, and invalidateCentre already invalidated every profile for it — spec §C12.2).
   */
  commitDraft(target?: CameraRole): void {
    const base = this.draftBase;
    if (!base) return;
    if (target && !SHARED_LENS_KEYS.some((k) => base[k] !== this.value[k])) {
      const cps = { ...this.value.cameraProfiles };
      let changed = false;
      for (const k of Object.keys(cps) as CameraRole[]) {
        if (k === target || cps[k] === base.cameraProfiles[k]) continue;
        cps[k] = base.cameraProfiles[k];
        changed = true;
      }
      if (changed) this.update({ cameraProfiles: cps });
    }
    this.draftBase = null;
    this.save();
    // D07 R29: a role recalibrated with the current method and committed valid is no longer upgrade-invalidated
    const dual = this.value.displayMode !== 'single';
    for (const role of [...this.upgradeInvalidated]) if (profileValid(this.value.cameraProfiles[role], dual)) this.upgradeInvalidated.delete(role);
  }
  rollbackDraft(): void {
    if (!this.draftBase) return;
    this.value = this.draftBase;
    this.draftBase = null;
    this.listeners.forEach((l) => l(this.value));
  }
  update(patch: Partial<Calibration>): void {
    // switching the device profile brings that profile's PHYSICAL model (scale, bend, lens mount)
    // unless the same patch sets those fields explicitly
    let physical: Partial<Calibration> = {};
    if (patch.deviceProfile && patch.deviceProfile !== this.value.deviceProfile) {
      const d = defaultCalibration(patch.deviceProfile);
      physical = { mmPerCssPx: d.mmPerCssPx, bendRadiusMm: d.bendRadiusMm, cameraEdgeInsetMm: d.cameraEdgeInsetMm, cameraFromFoldMm: d.cameraFromFoldMm, cameraFoldAligned: false };
    }
    this.value = sanitize({ ...this.value, ...physical, ...patch }, this.fallbackProfile);
    this.save();
    this.listeners.forEach((l) => l(this.value));
  }
  updateCamera(role: CameraRole, patch: Partial<CameraProfile>, markCalibrated = true): void {
    const cur = this.value.cameraProfiles[role];
    // a manual change of rotation / mirror / camera panel is NOT a validated calibration (review H-2):
    // only the calibrator (which sets axisCalibrated itself) may write a confirmed mapping
    const touchesAxis = (['rotation', 'mirrorX', 'plane'] as const).some((k) => k in patch && patch[k] !== cur[k]);
    if (touchesAxis && !('axisCalibrated' in patch)) patch = { ...patch, axisCalibrated: false, directionConfirmed: false, centreCalibrated: false };
    const next = { ...cur, ...patch, ...(markCalibrated ? { calibrated: true, calibratedAt: new Date().toISOString() } : {}) };
    this.update({ cameraProfiles: { ...this.value.cameraProfiles, [role]: next } });
  }
  reset(profile?: DeviceProfileId): void {
    this.draftBase = null;
    this.upgradeInvalidated.clear();
    this.value = defaultCalibration(profile ?? this.value.deviceProfile);
    this.save();
    this.listeners.forEach((l) => l(this.value));
  }
  onChange(l: (c: Calibration) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  private save(): void {
    if (this.draftBase) return; // R21: a draft is never stored
    try {
      localStorage.setItem(KEY, JSON.stringify(this.value));
    } catch {
      /* storage unavailable — calibration stays in memory */
    }
  }
}
