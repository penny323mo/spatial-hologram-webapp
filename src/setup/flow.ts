/** Directive 06 §2–§3: consumer routing rules (docs/DIRECTIVE_06_SPEC.md). Pure. */
export type Purpose = 'calibrate' | 'show';

/** the viewing-position check became READY: a calibration run ends on 校準完成, never in the show (AC-UX-06/07) */
export function afterReady(purpose: Purpose): 'done' | 'show' {
  return purpose === 'calibrate' ? 'done' : 'show';
}

/** skip / camera denied / demo: the content builder in simulation, never the show (AC-UX-09) */
export function afterSkip(): 'builder' {
  return 'builder';
}

/** cold start (AC-UX-08): calibrated users start on Home; never-set-up users see Welcome once */
export function initialStep(s: { calibrated: boolean; deviceConfirmed: boolean; welcomed: boolean }): 'home' | 'welcome' {
  return s.calibrated || s.deviceConfirmed || s.welcomed ? 'home' : 'welcome';
}
