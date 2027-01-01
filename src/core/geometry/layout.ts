/**
 * Converts on-screen (CSS) display segments + calibration into the physical dual-plane
 * geometry consumed by the projection engine, plus the GL viewport rectangles.
 */
import type { Calibration, CameraRole } from '../../calibration/calibration';
import { DEVICE_PROFILES } from '../../calibration/calibration';
import { buildDualPlane, clampHingeAngle, type DualPlaneGeometry, lowerLocalToWorld, upperLocalToWorld } from './device-geometry';
import type { ScreenPlane } from '../math/kooima';
import { type Vec3, v3 } from '../math/vec3';
import { bendGeometry } from '../../device/duo-model';
import { resolveMount, type ResolvedMount } from './camera-mount';

export interface CssRect {
  x: number;
  y: number; // from top
  w: number;
  h: number;
}

export type FoldSource = 'viewport-segments' | 'calibrated' | 'estimated' | 'none';

export interface RenderPlane {
  id: 'upper' | 'lower' | 'single';
  plane: ScreenPlane;
  rect: CssRect;
}

export interface SpatialLayout {
  mode: 'dual' | 'single';
  foldSource: FoldSource;
  foldYCss: number | null;
  planes: RenderPlane[];
  dual: DualPlaneGeometry | null;
  /** camera optical centre in world, and its orientation basis (right, up, out) */
  camera: { position: Vec3; right: Vec3; up: Vec3; out: Vec3 };
  /** world-space anchor for the stage centre (on the floor) */
  stageAnchor: Vec3;
  /** a comfortable default eye for STATIC view */
  defaultEye: Vec3;
  /** physical size of the full viewport, metres */
  viewportM: { w: number; h: number };
  /** hinge angle snapshot used to build THIS layout (degrees) */
  hingeAngleDeg: number;
  cameraRole: CameraRole;
  /** resolved off-centre camera mount (dual mode, model mount) */
  cameraMount: ResolvedMount | null;
  /** CSS band around the crease that lies on the bend arc (rendered black) */
  bendBand: { top: number; bottom: number } | null;
}

export interface LayoutInput {
  viewportW: number;
  viewportH: number;
  /** segments reported by window.viewport.segments (CSS px) — may be empty */
  segments: CssRect[];
  /** heuristic fold Y when segments are unavailable */
  estimatedFoldY: number | null;
  /** hinge angle snapshot from the HingeManager; defaults to the manual calibration angle */
  hingeAngleDeg?: number;
  /** which camera's profile defines the camera pose */
  cameraRole?: CameraRole;
  /** screen.orientation.type — decides camera-half up/down for the mount model */
  orientationType?: string | null;
}

/** two segments one above the other (the crease runs left to right). Side by side = the phone is turned: the stage cannot stand on them */
function stacked(segs: CssRect[]): boolean {
  if (segs.length !== 2) return false;
  const [a, b] = [...segs].sort((p, q) => p.y - q.y);
  return b.y >= a.y + a.h - 1;
}

export function resolveMode(cal: Calibration, input: LayoutInput): 'dual' | 'single' {
  if (cal.displayMode !== 'auto') return cal.displayMode;
  if (stacked(input.segments)) return 'dual';
  return DEVICE_PROFILES[cal.deviceProfile].defaultMode === 'dual' ? 'dual' : 'single';
}

export function computeLayout(cal: Calibration, input: LayoutInput): SpatialLayout {
  const mm = cal.mmPerCssPx / 1000; // metres per CSS px
  const W = input.viewportW;
  const H = input.viewportH;
  const mode = resolveMode(cal, input);
  const profile = DEVICE_PROFILES[cal.deviceProfile];
  const hingeAngleDeg = clampHingeAngle(input.hingeAngleDeg ?? cal.hingeAngleDeg);
  const cameraRole: CameraRole = input.cameraRole ?? 'inner';
  const cp = cal.cameraProfiles[cameraRole];

  if (mode === 'single') {
    // One upright window: bottom edge at y=0, z=0, centred on x.
    const wM = W * mm;
    const hM = H * mm;
    const plane: ScreenPlane = { pa: v3(-wM / 2, 0, 0), pb: v3(wM / 2, 0, 0), pc: v3(-wM / 2, hM, 0) };
    const camY = cp.yMm >= 0 ? cp.yMm / 1000 : hM + profile.cameraYmmFromTop / 1000;
    const position = v3((cp.xMm + cp.xCorrectionMm) / 1000, camY, 0); // the measured centre correction moves the lens, as in dual mode
    return {
      mode,
      foldSource: 'none',
      foldYCss: null,
      planes: [{ id: 'single', plane, rect: { x: 0, y: 0, w: W, h: H } }],
      dual: null,
      camera: { position, ...tiltedBasis(v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1), cp.pitchDeg) },
      // floor raised above the bottom edge: the builder and the sheets live under the character's feet (Directive 06 §5.2);
      // at 0.16 only about 130 px were left on a phone (review 2026-12-22 W04)
      stageAnchor: v3(0, hM * 0.33, -Math.min(0.05, hM * 0.35)),
      defaultEye: v3(0, hM * 0.6, Math.max(0.3, hM * 3)),
      viewportM: { w: wM, h: hM },
      hingeAngleDeg,
      cameraRole,
      cameraMount: null,
      bendBand: null,
    };
  }

  let foldY: number;
  let foldSource: FoldSource;
  let upperRect: CssRect;
  let lowerRect: CssRect;
  // a user-aligned crease line is only valid for the viewport height it was measured in
  const foldValid = cal.foldYCss !== null && (cal.foldBasisHCss == null || Math.abs(cal.foldBasisHCss - H) <= 2);
  if (foldValid && cal.foldYCss !== null) {
    foldY = Math.min(H - 40, Math.max(40, cal.foldYCss));
    foldSource = 'calibrated';
    upperRect = { x: 0, y: 0, w: W, h: foldY };
    lowerRect = { x: 0, y: foldY, w: W, h: H - foldY };
  } else if (stacked(input.segments)) {
    const [a, b] = [...input.segments].sort((p, q) => p.y - q.y);
    upperRect = a;
    lowerRect = b;
    foldY = (a.y + a.h + b.y) / 2;
    foldSource = 'viewport-segments';
  } else {
    foldY = Math.min(H - 40, Math.max(40, input.estimatedFoldY ?? H / 2));
    foldSource = 'estimated';
    upperRect = { x: 0, y: 0, w: W, h: foldY };
    lowerRect = { x: 0, y: foldY, w: W, h: H - foldY };
  }

  // A hardware-reported inactive band between segments adds to the calibrated gap.
  const segGapM = Math.max(0, lowerRect.y - (upperRect.y + upperRect.h)) * mm;
  // Flexible-panel bend: pixels on the arc (within arcHalf of the crease) are rendered as the
  // continuation of each plane (pixel displacement up to ~0.6 mm at 90 deg, ~0.4 mm at 110 deg for r = 2 mm; Reviewer A L1) instead of
  // a black band — the Virtual Observer showed a black band cutting through the object (see
  // SPATIAL_ILLUSION_ROOT_CAUSE.md). Each plane therefore starts (c − a) from the virtual corner.
  const bend = bendGeometry(hingeAngleDeg, cal.bendRadiusMm);
  const bendStartM = Math.max(0, bend.cornerOffsetMm - bend.arcHalfMm) / 1000;
  const arcPx = bend.arcHalfMm / cal.mmPerCssPx;
  const dual = buildDualPlane({
    hingeAngleDeg,
    widthM: W * mm,
    upperHeightM: upperRect.h * mm,
    lowerDepthM: lowerRect.h * mm,
    hingeGapM: cal.hingeGapMm / 1000 + segGapM + 2 * bendStartM,
  });
  // The camera rides on one of the moving display planes → its pose depends on the hinge angle.
  let position: Vec3;
  let basis: { right: Vec3; up: Vec3; out: Vec3 };
  let cameraMount: ResolvedMount | null = null;
  if (cp.mount === 'model') {
    // Off-centre physical mount (Directive 02 §6): side edge, inset, distance from the crease.
    const m = resolveMount(
      { sideWhenUp: cal.cameraSideWhenUp, refOrientation: cal.cameraRefOrientation, panelMode: cal.cameraPanelMode, edgeInsetMm: cal.cameraEdgeInsetMm, fromFoldMm: cal.cameraFromFoldMm },
      input.orientationType ?? null,
      W * mm,
    );
    cameraMount = m;
    const x = m.xM + cp.xCorrectionMm / 1000;
    const along = m.fromFoldM; // plane coordinates start at the crease pixel row
    if (m.panel === 'lower') {
      position = lowerLocalToWorld(dual, x, along);
      basis = tiltedBasis(v3(1, 0, 0), v3(0, 0, -1), v3(0, 1, 0), cp.pitchDeg);
    } else {
      position = upperLocalToWorld(dual, x, along);
      basis = tiltedBasis(v3(1, 0, 0), dual.upperUp, dual.upperNormal, cp.pitchDeg);
    }
  } else if (cp.plane === 'lower') {
    // the lower segment's screen-top edge IS the fold, so "from top" = from the fold (AUDIT L4)
    const t = cp.yMm >= 0 ? cp.yMm / 1000 : Math.min(lowerRect.h * mm, profile.cameraYmmFromTop / 1000);
    position = lowerLocalToWorld(dual, (cp.xMm + cp.xCorrectionMm) / 1000, t);
    // lower display: screen-up points towards the hinge (−Z), out of screen is +Y
    basis = tiltedBasis(v3(1, 0, 0), v3(0, 0, -1), v3(0, 1, 0), cp.pitchDeg);
  } else {
    const camY = cp.yMm >= 0 ? cp.yMm / 1000 : Math.max(0, upperRect.h * mm - profile.cameraYmmFromTop / 1000);
    position = upperLocalToWorld(dual, (cp.xMm + cp.xCorrectionMm) / 1000, camY);
    basis = tiltedBasis(v3(1, 0, 0), dual.upperUp, dual.upperNormal, cp.pitchDeg);
  }
  const lowerDepth = lowerRect.h * mm;
  return {
    mode,
    foldSource,
    foldYCss: foldY,
    planes: [
      { id: 'upper', plane: dual.upper, rect: upperRect },
      { id: 'lower', plane: dual.lower, rect: lowerRect },
    ],
    dual,
    camera: { position, ...basis },
    stageAnchor: v3(0, 0, lowerDepth * cal.stageDepthFraction),
    defaultEye: v3(0, 0.26, 0.3),
    viewportM: { w: W * mm, h: H * mm },
    hingeAngleDeg,
    cameraRole,
    cameraMount,
    bendBand: arcPx > 0.5 && foldY !== null ? { top: foldY - arcPx, bottom: foldY + arcPx } : null,
  };
}

function tiltedBasis(right: Vec3, up: Vec3, out: Vec3, pitchDeg: number) {
  const a = (pitchDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  // rotate up/out about right by pitch (+ = camera looks more upward)
  const nu: Vec3 = [up[0] * c - out[0] * s, up[1] * c - out[1] * s, up[2] * c - out[2] * s];
  const no: Vec3 = [out[0] * c + up[0] * s, out[1] * c + up[1] * s, out[2] * c + up[2] * s];
  return { right, up: nu, out: no };
}

/** World → camera-space (inverse of cameraToWorld; basis is orthonormal). */
export function worldToCamera(layout: SpatialLayout, w: readonly [number, number, number]): Vec3 {
  const { position: o, right: r, up: u, out: n } = layout.camera;
  const d: Vec3 = [w[0] - o[0], w[1] - o[1], w[2] - o[2]];
  return [d[0] * r[0] + d[1] * r[1] + d[2] * r[2], d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * n[0] + d[1] * n[1] + d[2] * n[2]];
}

/** Camera-space (x right, y up, z out) → world. */
export function cameraToWorld(layout: SpatialLayout, p: readonly [number, number, number]): Vec3 {
  const { position: o, right: r, up: u, out: n } = layout.camera;
  return [
    o[0] + r[0] * p[0] + u[0] * p[1] + n[0] * p[2],
    o[1] + r[1] * p[0] + u[1] * p[1] + n[1] * p[2],
    o[2] + r[2] * p[0] + u[2] * p[1] + n[2] * p[2],
  ];
}

/**
 * Heuristic fold estimate when no segment API exists. `panelLongCss` must be the KNOWN panel length
 * (Duo: 951 CSS) — never `screen.height`, which Safari reports stale on the Duo (Reviewer C H-1).
 * Safari's inner-display toolbar is at the TOP, so the layout viewport is bottom-anchored.
 */
export function estimateFoldY(innerHeight: number, panelLongCss: number, standalone: boolean): number {
  if (standalone || panelLongCss <= innerHeight + 2) return innerHeight / 2;
  return innerHeight - panelLongCss / 2;
}
