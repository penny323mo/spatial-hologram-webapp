/**
 * Spatial Calibration Engine — the single source of truth for physical parameters.
 * Persisted in localStorage (best-effort: iOS may evict storage; defaults always work).
 */
export type DisplayMode = 'auto' | 'dual' | 'single';
export type HingeSource = 'manual' | 'preset';

export interface Calibration {
  version: 3;
  deviceProfile: DeviceProfileId;
  displayMode: DisplayMode;
  /** interior hinge angle, degrees */
  hingeAngleDeg: number;
  /** fold line position in CSS px from the top of the layout viewport; null = auto (segments API or estimate) */
  foldYCss: number | null;
  /** physical size of one CSS pixel, millimetres */
  mmPerCssPx: number;
  /** inactive band across the fold, millimetres */
  hingeGapMm: number;
  /** front camera position on the UPPER display, mm: x from horizontal centre (+right), y from the fold (+up) */
  cameraXmm: number;
  cameraYmm: number;
  /** extra camera tilt about X relative to the display normal (deg, +up) */
  cameraPitchDeg: number;
  cameraHfovDeg: number;
  cameraRotation: 0 | 90 | 180 | 270;
  mirrorX: boolean;
  ipdMm: number;
  depthScale: number;
  /** world scale applied to scene content (1 = authored size) */
  worldScale: number;
  /** smoothing */
  smoothMinCutoff: number;
  smoothBeta: number;
}

export type DeviceProfileId = 'iphone-duo-inner' | 'generic-phone' | 'tablet' | 'desktop';

export interface DeviceProfile {
  id: DeviceProfileId;
  label: string;
  mmPerCssPx: number;
  cameraYmmFromTop: number; // camera distance below the top edge of the upper segment
  hfovDeg: number;
  defaultMode: DisplayMode;
  notes: string;
}

/**
 * iPhone Duo numbers: inner panel 1878×2670 px @ 430 ppi (Apple spec via MacRumors roundup,
 * Dec 2026). Assuming devicePixelRatio = 3 → 143.33 CSS px per inch → 0.1772 mm per CSS px.
 * DPR=3 is INFERRED from WebKit's published inner-display viewport (669×902 CSS) and is UNVERIFIED.
 * Under-display camera position and FOV are NOT published → defaults are guesses to calibrate.
 */
export const DEVICE_PROFILES: Record<DeviceProfileId, DeviceProfile> = {
  'iphone-duo-inner': {
    id: 'iphone-duo-inner',
    label: 'iPhone Duo (inner display, portrait, fold horizontal)',
    mmPerCssPx: 25.4 / (430 / 3),
    cameraYmmFromTop: 6,
    hfovDeg: 62,
    defaultMode: 'dual',
    notes: 'Camera location / FOV unverified — run calibration.',
  },
  'generic-phone': {
    id: 'generic-phone',
    label: 'Generic iPhone / phone',
    mmPerCssPx: 25.4 / (460 / 3),
    cameraYmmFromTop: 5,
    hfovDeg: 60,
    defaultMode: 'single',
    notes: 'Single-plane (window) mode.',
  },
  tablet: {
    id: 'tablet',
    label: 'iPad / tablet',
    mmPerCssPx: 25.4 / (264 / 2),
    cameraYmmFromTop: 8,
    hfovDeg: 70,
    defaultMode: 'single',
    notes: 'Single-plane (window) mode.',
  },
  desktop: {
    id: 'desktop',
    label: 'Desktop / laptop',
    mmPerCssPx: 25.4 / 96,
    cameraYmmFromTop: 8,
    hfovDeg: 65,
    defaultMode: 'single',
    notes: 'CSS reference pixel (1/96 in) — real monitors differ; calibrate with the ruler.',
  },
};

export const HINGE_PRESETS = [90, 105, 120, 135, 180] as const;

export function guessProfile(env: {
  hasSegmentsApi: boolean;
  segmentsCount: number;
  touch: boolean;
  screenShort: number;
  screenLong: number;
}): DeviceProfileId {
  if (env.segmentsCount === 2) return 'iphone-duo-inner';
  if (!env.touch) return 'desktop';
  // iPhone Duo inner display ≈ 626×890 CSS (aspect ≈ 0.70, too wide for a phone, too small for an iPad)
  const aspect = env.screenShort / env.screenLong;
  if (env.screenShort >= 600 && env.screenShort <= 680 && aspect > 0.66 && aspect < 0.74) return 'iphone-duo-inner';
  if (env.screenShort >= 740) return 'tablet';
  return 'generic-phone';
}

export function defaultCalibration(profileId: DeviceProfileId): Calibration {
  const p = DEVICE_PROFILES[profileId];
  return {
    version: 3,
    deviceProfile: profileId,
    displayMode: 'auto',
    hingeAngleDeg: 110,
    foldYCss: null,
    mmPerCssPx: p.mmPerCssPx,
    hingeGapMm: 0,
    cameraXmm: 0,
    cameraYmm: -1, // sentinel → resolved from profile at layout time (top of upper segment − cameraYmmFromTop)
    cameraPitchDeg: 0,
    cameraHfovDeg: p.hfovDeg,
    cameraRotation: 0,
    mirrorX: true,
    ipdMm: 63,
    depthScale: 1,
    worldScale: 1,
    smoothMinCutoff: 1.2,
    smoothBeta: 0.04,
  };
}

const num = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

/** Validate untrusted (persisted) data, clamping every field to a sane range. */
export function sanitize(raw: unknown, fallbackProfile: DeviceProfileId): Calibration {
  const base = defaultCalibration(fallbackProfile);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  if (r.version !== 3) return base;
  const profile = (Object.keys(DEVICE_PROFILES) as DeviceProfileId[]).includes(r.deviceProfile as DeviceProfileId)
    ? (r.deviceProfile as DeviceProfileId)
    : base.deviceProfile;
  const d = defaultCalibration(profile);
  const rot = [0, 90, 180, 270].includes(r.cameraRotation as number) ? (r.cameraRotation as 0 | 90 | 180 | 270) : 0;
  return {
    version: 3,
    deviceProfile: profile,
    displayMode: (['auto', 'dual', 'single'] as const).includes(r.displayMode as DisplayMode)
      ? (r.displayMode as DisplayMode)
      : 'auto',
    hingeAngleDeg: num(r.hingeAngleDeg, 60, 180, d.hingeAngleDeg),
    foldYCss: r.foldYCss === null ? null : num(r.foldYCss, 40, 4000, NaN) || null,
    mmPerCssPx: num(r.mmPerCssPx, 0.05, 1, d.mmPerCssPx),
    hingeGapMm: num(r.hingeGapMm, 0, 20, 0),
    cameraXmm: num(r.cameraXmm, -200, 200, 0),
    cameraYmm: num(r.cameraYmm, -1, 400, -1),
    cameraPitchDeg: num(r.cameraPitchDeg, -45, 45, 0),
    cameraHfovDeg: num(r.cameraHfovDeg, 30, 120, d.cameraHfovDeg),
    cameraRotation: rot,
    mirrorX: typeof r.mirrorX === 'boolean' ? r.mirrorX : true,
    ipdMm: num(r.ipdMm, 45, 80, 63),
    depthScale: num(r.depthScale, 0.25, 4, 1),
    worldScale: num(r.worldScale, 0.3, 3, 1),
    smoothMinCutoff: num(r.smoothMinCutoff, 0.05, 10, d.smoothMinCutoff),
    smoothBeta: num(r.smoothBeta, 0, 2, d.smoothBeta),
  };
}

const KEY = 'spatial-hologram.calibration';

export class CalibrationStore {
  private listeners = new Set<(c: Calibration) => void>();
  value: Calibration;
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
  readonly persisted: boolean;
  update(patch: Partial<Calibration>): void {
    this.value = sanitize({ ...this.value, ...patch }, this.fallbackProfile);
    this.save();
    this.listeners.forEach((l) => l(this.value));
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
      /* storage unavailable (private mode / eviction) — calibration stays in memory */
    }
  }
}
