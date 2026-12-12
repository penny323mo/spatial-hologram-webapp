/**
 * D07 R28 — stored calibration AVAILABILITY (no camera needed) vs ACTIVE verification of the live camera
 * (docs/DIRECTIVE_07_SPEC.md §2.1). Pure functions: the UI, the setup controller and the tests use the same rules.
 */
import { profileValid, type Calibration, type CameraProfile, type CameraRole } from './calibration';

export { profileValid };
const ROLES: readonly CameraRole[] = ['inner', 'outer', 'other'];

/** the roles with a valid stored calibration (Home status, the builder's head-tracking switch, cold start) */
export function availableRoles(cal: Calibration, dual: boolean): CameraRole[] {
  if (!cal.deviceConfirmed || !cal.setupComplete) return [];
  return ROLES.filter((r) => profileValid(cal.cameraProfiles[r], dual));
}

export type Applies = { applies: true; adopt?: true; rebind?: true } | { applies: false; reason: 'uncalibrated' | 'other-device' };
/** the live camera's label and the labels of every available camera (enumerateDevices, after permission) */
export interface LiveCamera { label: string | null; labels: readonly string[] }

/**
 * Does the stored profile apply to the LIVE camera whose identity was resolved from the actual stream?
 * `other` (an unassigned device) needs the same device it was calibrated with; a profile stored before D07 has no
 * binding and is adopted by the first verified camera (spec §2.1 rule 6).
 */
export function profileApplies(cal: Calibration, identity: { role: CameraRole; identified: boolean; deviceId: string | null }, dual: boolean, cam?: LiveCamera): Applies {
  const p: CameraProfile = cal.cameraProfiles[identity.role];
  if (!profileValid(p, dual)) return { applies: false, reason: 'uncalibrated' };
  if (identity.role !== 'other') return { applies: true };
  if (p.boundDeviceId === null) return { applies: true, adopt: true };
  if (p.boundDeviceId === identity.deviceId) return { applies: true };
  // a browser may report a new deviceId for the same camera (site data / salt): the same label identifies it again
  // ONLY when no other available camera carries that label — two same-named cameras are never taken as one
  if (p.boundLabel && cam?.label === p.boundLabel && cam.labels.filter((l) => l === p.boundLabel).length === 1) return { applies: true, rebind: true };
  return { applies: false, reason: 'other-device' };
}

/** store the calibrated device on the `other` profile (inner / outer are bound by cameraAssignments) */
export function bindProfile(store: { value: Calibration; updateCamera(role: CameraRole, patch: Partial<CameraProfile>, markCalibrated?: boolean): void }, role: CameraRole, deviceId: string | null, label: string | null = null): void {
  if (role !== 'other' || !deviceId) return;
  const p = store.value.cameraProfiles.other;
  const boundLabel = label || null;
  if (p.boundDeviceId === deviceId && p.boundLabel === boundLabel) return;
  store.updateCamera('other', { boundDeviceId: deviceId, boundLabel }, false);
}
