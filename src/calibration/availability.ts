/**
 * D07 R28 — stored calibration AVAILABILITY (no camera needed) vs ACTIVE verification of the live camera
 * (docs/DIRECTIVE_07_SPEC.md §2.1); R38 / R39 — a verification is bound to one stream of one camera and is decided on
 * identity EVIDENCE classes (§11.1 / §11.2). Pure functions: the UI, the setup controller and the tests use the same rules.
 */
import { profileValid, type Calibration, type CameraProfile, type CameraRole } from './calibration';

export { profileValid };
const ROLES: readonly CameraRole[] = ['inner', 'outer', 'other'];

/** the roles with a valid stored calibration (Home status, the builder's head-tracking switch, cold start) */
export function availableRoles(cal: Calibration, dual: boolean): CameraRole[] {
  if (!cal.deviceConfirmed || !cal.setupComplete) return [];
  return ROLES.filter((r) => profileValid(cal.cameraProfiles[r], dual));
}

/**
 * The screen-centre correction belongs to the physical model width it was measured at (D04 F3; review 2026-12-22 V01):
 *  · 'stale' — the inner panel is shown in portrait at its full width and the model width still differs: the physical SCALE
 *    changed (e.g. a new ruler measurement), the lens moved in the model, the correction must be measured again;
 *  · 'other-viewport' — landscape, the outer display, a narrow window, another window size: not the calibrated view. The
 *    stored correction is not wrong; it applies again when that view is back, so it is never erased for this.
 */
export type CentreFit = 'ok' | 'other-viewport' | 'stale';
export function centreFit(p: Pick<CameraProfile, 'centreCalibrated' | 'centreBasisWmm'>, now: { widthMm: number; fullPanelPortrait: boolean }): CentreFit {
  if (!p.centreCalibrated || (p.centreBasisWmm !== null && Math.abs(now.widthMm - p.centreBasisWmm) <= 0.5)) return 'ok';
  return now.fullPanelPortrait ? 'stale' : 'other-viewport';
}

/**
 * R39 evidence classes. Applies without asking: `assigned` (inner / outer by the exact deviceId in cameraAssignments),
 * `exact` (the bound deviceId), `legacy` (a profile stored before D07, adopted by a camera WITH a deviceId).
 * Asks the user once (`confirm`): `probable` (same unique label, new or missing id) and `unknown` (no usable evidence).
 * `different` = another camera.
 */
export type CameraMatch = 'assigned' | 'exact' | 'legacy' | 'probable' | 'unknown' | 'different';
export type Applies =
  | { applies: true; match: 'assigned' | 'exact' }
  | { applies: true; match: 'legacy'; adopt: true }
  | { applies: false; reason: 'uncalibrated' }
  | { applies: false; reason: 'confirm'; match: 'probable' | 'unknown' }
  | { applies: false; reason: 'other-device'; match: 'different' };
/** the live camera's label and the cameras enumerated after permission (labels; deviceIds where reported) */
export interface LiveCamera { label: string | null; labels: readonly string[]; devices?: readonly { deviceId: string | null; label: string }[] }

/**
 * Does the stored profile apply to the LIVE camera whose identity was resolved from the actual stream?
 * The label is supporting evidence only: it never applies a profile by itself (spec §11.2).
 */
export function profileApplies(cal: Calibration, identity: { role: CameraRole; identified: boolean; deviceId: string | null }, dual: boolean, cam?: LiveCamera): Applies {
  const p: CameraProfile = cal.cameraProfiles[identity.role];
  if (!profileValid(p, dual)) return { applies: false, reason: 'uncalibrated' };
  if (identity.role !== 'other') return { applies: true, match: 'assigned' };
  const id = identity.deviceId;
  // stored before D07: no binding at all — adopted by a camera that HAS an id (migration); without an id: ask
  if (p.boundDeviceId === null && !p.boundLabel) return id ? { applies: true, match: 'legacy', adopt: true } : { applies: false, reason: 'confirm', match: 'unknown' };
  if (p.boundDeviceId !== null && id !== null && p.boundDeviceId === id) return { applies: true, match: 'exact' };
  const label = cam?.label || null;
  if (!p.boundLabel || !label || label !== p.boundLabel) {
    // no label evidence: a camera with another id is another camera; a camera without an id is unknown
    return id ? { applies: false, reason: 'other-device', match: 'different' } : { applies: false, reason: 'confirm', match: 'unknown' };
  }
  // the bound label: never two cameras taken as one; the enumeration must contain the live camera
  const sameLabel = cam!.labels.filter((l) => l === label).length;
  if (sameLabel > 1) return { applies: false, reason: 'other-device', match: 'different' };
  const listed = id ? !!cam!.devices?.some((d) => d.deviceId === id) : sameLabel === 1;
  return { applies: false, reason: 'confirm', match: listed ? 'probable' : 'unknown' };
}

/**
 * store the calibrated / confirmed device on the `other` profile (inner / outer are bound by cameraAssignments).
 * Returns whether a binding is stored: no deviceId → nothing is stored (never a binding that only pretends).
 */
export function bindProfile(store: { value: Calibration; updateCamera(role: CameraRole, patch: Partial<CameraProfile>, markCalibrated?: boolean): void }, role: CameraRole, deviceId: string | null, label: string | null = null): boolean {
  if (role !== 'other' || !deviceId) return false;
  const p = store.value.cameraProfiles.other;
  const boundLabel = label || null;
  if (p.boundDeviceId === deviceId && p.boundLabel === boundLabel) return true;
  store.updateCamera('other', { boundDeviceId: deviceId, boundLabel }, false);
  return true;
}

/** R38: what an ok camera check is bound to — the role, the camera's identity evidence and ONE stream */
export interface CamBinding { role: CameraRole; deviceId: string | null; label: string | null; serial: number }
/** R38: the ok check still describes the live camera (no enumeration, no restart — fields the app already holds) */
export function bindingHolds(b: CamBinding, now: CamBinding & { state: string }): boolean {
  return now.state === 'active' && now.serial === b.serial && now.role === b.role && now.deviceId === b.deviceId && now.label === b.label;
}
/** R39 (spec §12.3): the enumeration evidence a camera verdict was made on (the listed deviceId | label pairs) — a
 *  change (e.g. a second camera with the same label appears) makes an open confirmation stale */
export function enumerationKey(devices: readonly { deviceId: string | null; label: string }[]): string {
  return devices.map((d) => `${d.deviceId ?? ''}|${d.label}`).sort().join('\n');
}
