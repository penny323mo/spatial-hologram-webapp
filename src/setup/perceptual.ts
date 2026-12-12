/**
 * Directive 06-S §S5 — the visual (perceptual) calibration record: versioned, with the conditions it is valid
 * for. A record made for another device profile, viewport, orientation, camera or hinge-angle source is ignored
 * (状态 需要重新確認). Skipping is stored as 'skipped' — never as a validated plane.
 */
export const PERCEPTUAL_KEY = 'spatial-hologram.perceptual';
export const PERCEPTUAL_VERSION = 1;

export interface PerceptualRecord {
  version: number;
  status: 'confirmed' | 'skipped';
  /** lateral correction applied in Stage B relative to the automatic value (mm) */
  xDeltaMm: number;
  /** Stage C: the viewer moved left and right while confirming (mm, min / max of the eye x) */
  sweepMm: [number, number] | null;
  key: string;
  at: number;
}

export function perceptualKey(k: { profile: string; w: number; h: number; orientation: string; role: string; hingeSource: string }): string {
  return [k.profile, `${k.w}x${k.h}`, k.orientation, k.role, k.hingeSource].join('|');
}

export function loadPerceptual(): PerceptualRecord | null {
  try {
    const r = JSON.parse(localStorage.getItem(PERCEPTUAL_KEY) ?? 'null');
    return r && r.version === PERCEPTUAL_VERSION ? (r as PerceptualRecord) : null;
  } catch {
    return null;
  }
}
export function savePerceptual(r: Omit<PerceptualRecord, 'version' | 'at'>): PerceptualRecord {
  const rec = { ...r, version: PERCEPTUAL_VERSION, at: Date.now() };
  try {
    localStorage.setItem(PERCEPTUAL_KEY, JSON.stringify(rec));
  } catch { /* private mode */ }
  return rec;
}
/** 'confirmed' / 'skipped' for THIS configuration, 'stale' when made for another one, 'none' */
export function perceptualStatus(rec: PerceptualRecord | null, key: string): 'confirmed' | 'skipped' | 'stale' | 'none' {
  if (!rec) return 'none';
  if (rec.key !== key) return 'stale';
  return rec.status;
}
