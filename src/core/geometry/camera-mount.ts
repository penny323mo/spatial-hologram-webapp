/**
 * Off-centre camera mount (Corrective Directive 02, §6).
 *
 * The inner under-display camera sits near a SIDE edge of one display half (Owner observation +
 * sources in DUO_MODEL). It is described physically — never as "x = 0" — and resolved per
 * placement:
 *
 *   camera-half UP   : camera on the upper (moving) plane, on side S as the viewer sees it
 *   camera-half DOWN : the phone was rotated 180° in its own plane → the camera is on the lower
 *                      (table) plane, on the OPPOSITE side, and the hinge is at the other end.
 *
 * Placement is derived from screen.orientation relative to the orientation recorded when the user
 * confirmed the side once ("camera-half up"); without the Orientation API the user confirms it.
 */
export type CameraSide = 'left' | 'right' | 'unknown';
export type Panel = 'upper' | 'lower';

export interface MountConfig {
  /** side as seen by the viewer while the CAMERA HALF IS UP */
  sideWhenUp: CameraSide;
  /** screen.orientation.type recorded when the camera half was up (null = unknown) */
  refOrientation: string | null;
  /** explicit override: 'auto' derives from orientation */
  panelMode: 'auto' | Panel;
  edgeInsetMm: number;
  fromFoldMm: number;
}

export interface ResolvedMount {
  panel: Panel;
  side: CameraSide;
  /** signed x of the lens on the display, metres (+ = viewer's right) */
  xM: number;
  /** distance from the crease along the display surface, metres */
  fromFoldM: number;
  /** true when the side came from a user confirmation (not a guess) */
  sideConfirmed: boolean;
  /** lateral uncertainty of xM, metres (0 when the side is confirmed; ±half-span when unknown) */
  xUncertaintyM: number;
  placementSource: 'orientation' | 'override' | 'assumed';
}

const OPPOSITE: Record<string, string> = {
  'portrait-primary': 'portrait-secondary',
  'portrait-secondary': 'portrait-primary',
  'landscape-primary': 'landscape-secondary',
  'landscape-secondary': 'landscape-primary',
};

export function resolveMount(cfg: MountConfig, orientationType: string | null, displayWidthM: number): ResolvedMount {
  let panel: Panel = 'upper';
  let source: ResolvedMount['placementSource'] = 'assumed';
  if (cfg.panelMode !== 'auto') {
    panel = cfg.panelMode;
    source = 'override';
  } else if (cfg.refOrientation && orientationType) {
    if (orientationType === cfg.refOrientation) {
      panel = 'upper';
      source = 'orientation';
    } else if (OPPOSITE[cfg.refOrientation] === orientationType) {
      panel = 'lower';
      source = 'orientation';
    }
  }
  // rotating the phone 180° in-plane mirrors left/right for the viewer
  let side: CameraSide = cfg.sideWhenUp;
  if (panel === 'lower' && side !== 'unknown') side = side === 'left' ? 'right' : 'left';
  const halfW = displayWidthM / 2;
  const inset = Math.min(halfW, Math.max(0, cfg.edgeInsetMm / 1000));
  // unknown side (Directive 04 WP-01, R1): NO silent right-side assumption. The lens is modelled at
  // the panel centre (symmetric: worst-case error ±(W/2 − inset) ≈ ±49 mm instead of 99 mm one-sided),
  // sideConfirmed=false keeps readiness FAIL, and the setup asks for the side BEFORE calibration.
  const sign = side === 'left' ? -1 : side === 'right' ? 1 : 0;
  return {
    panel,
    side,
    xM: sign * (halfW - inset),
    fromFoldM: Math.max(0, cfg.fromFoldMm / 1000),
    sideConfirmed: cfg.sideWhenUp !== 'unknown',
    xUncertaintyM: cfg.sideWhenUp === 'unknown' ? halfW - inset : 0,
    placementSource: source,
  };
}

/** Infer the camera side from where a roughly-centred viewer's face appears (camera space x). */
export function inferSideFromFace(meanEyeCamX: number, thresholdM = 0.03): CameraSide {
  // A viewer centred on the stage appears on the OPPOSITE side of the lens' offset:
  // lens on the right (x>0) → viewer is to the camera's left → eye x in camera space < 0.
  if (meanEyeCamX < -thresholdM) return 'right';
  if (meanEyeCamX > thresholdM) return 'left';
  return 'unknown';
}
