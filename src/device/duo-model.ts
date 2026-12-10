/**
 * WP-DEVICE-MODEL — versioned, source-traceable physical model of the iPhone Duo inner display.
 *
 * Status vocabulary per value: OFFICIAL · MEASURED · DERIVED · ESTIMATED · UNKNOWN.
 * Nothing here is "verified on the Owner's device" — every ESTIMATED/UNKNOWN value is designed to
 * be corrected by the Spatial Setup Assistant or the developer settings.
 */
export type Provenance = 'OFFICIAL' | 'MEASURED' | 'DERIVED' | 'ESTIMATED' | 'UNKNOWN';

export interface Sourced<T> {
  value: T;
  status: Provenance;
  /** ± uncertainty in the value's unit (null when not quantifiable) */
  uncertainty: number | null;
  source: string;
}

const S = <T,>(value: T, status: Provenance, uncertainty: number | null, source: string): Sourced<T> => ({ value, status, uncertainty, source });

const PANEL_PX_W = 1878; // short side
const PANEL_PX_H = 2670; // long side
const PPI = 430;
const PANEL_W_MM = (PANEL_PX_W / PPI) * 25.4; // 110.93
const PANEL_H_MM = (PANEL_PX_H / PPI) * 25.4; // 157.72
const CSS_SHORT = 669;
const CSS_LONG = 951;

export const DUO_MODEL = {
  deviceId: 'iphone-duo-inner-v2',
  deviceName: 'Apple iPhone Duo — inner display',
  modelVersion: '2.0.0 (2026-12-10)',
  nativePixelWidth: S(PANEL_PX_W, 'DERIVED', 0, 'Apple spec as reported by MacRumors iPhone Duo roundup (1878×2670 @ 430 ppi); Apple page not retrieved first-hand'),
  nativePixelHeight: S(PANEL_PX_H, 'DERIVED', 0, 'same'),
  pixelsPerInch: S(PPI, 'DERIVED', 0, 'same'),
  physicalDisplayWidthMm: S(PANEL_W_MM, 'DERIVED', 0.5, '1878 px / 430 ppi'),
  physicalDisplayHeightMm: S(PANEL_H_MM, 'DERIVED', 0.5, '2670 px / 430 ppi'),
  logicalScreenWidth: S(CSS_SHORT, 'MEASURED', 0, 'Third-party Safari probe in Xcode 27.1 simulator (dev.to/tyoukyou23) + WebKit Safari 27.1 notes (inner portrait width 669)'),
  logicalScreenHeight: S(CSS_LONG, 'MEASURED', 0, 'same (951 × 669 pt; rendered 2853 × 2007 px)'),
  devicePixelRatio: S(3, 'MEASURED', 0, '2853 / 951 (simulator); panel is downsampled from the rendered buffer'),
  /** physical size of one CSS px — 110.93 mm / 669 and 157.72 mm / 951 agree to 0.03 % */
  mmPerCssPx: S(PANEL_W_MM / CSS_SHORT, 'DERIVED', 0.0005, 'physical width / CSS width (cross-checked with height)'),
  /** tabletop pose: portrait (669 wide × 951 tall CSS), fold horizontal, two halves of equal height */
  hingeAxis: S('horizontal-in-portrait' as const, 'DERIVED', null, 'book-style fold (MacRumors, WebKit "held like a book" = side-by-side segments) rotated to portrait'),
  upperDisplayHeightMm: S(PANEL_H_MM / 2, 'ESTIMATED', 1, 'fold assumed at the panel centre'),
  lowerDisplayHeightMm: S(PANEL_H_MM / 2, 'ESTIMATED', 1, 'fold assumed at the panel centre'),
  hingeOffsetMm: S(0, 'ESTIMATED', 1, 'fold line assumed at the geometric centre of the long side'),
  /** flexible-OLED bend: pixels on the arc are not on either plane */
  bendRadiusMm: S(2, 'ESTIMATED', 1.5, 'typical waterdrop hinge of book foldables; Apple describes a "minimal crease" only'),
  hingeGapMm: S(0, 'DERIVED', null, 'continuous panel; the bend arc is modelled by bendRadiusMm instead of a gap'),
  // ---- inner under-display camera ----------------------------------------------------------
  cameraPlane: S('camera-half' as const, 'MEASURED', null, 'DuoPrompt guide: when half-folded "the upright half holds the camera"; Owner observation 2026-12-10'),
  /** which long edge (in tabletop portrait, camera-half UP) the camera sits on — NOT published */
  cameraSide: S('unknown' as 'left' | 'right' | 'unknown', 'UNKNOWN', null, 'Owner: camera is at the SIDE of the view when half-folded; which side depends on device rotation → confirmed once by the user'),
  /** inset of the lens centre from that side edge */
  cameraEdgeInsetMm: S(6, 'ESTIMATED', 4, 'Apple Support alt text: "near the top of the display" (book orientation) → near a long edge in tabletop portrait'),
  /** distance of the lens centre from the fold, measured on the camera half */
  cameraFromFoldMm: S(18, 'ESTIMATED', 25, 'Gotechtor (Weibo leak): "near the center … rather than the top-right corner" → near the fold line in tabletop portrait; large uncertainty'),
  cameraPhysicalZmm: S(0, 'DERIVED', 0.5, 'under the display surface'),
  cameraOrientation: S('display-normal' as const, 'ESTIMATED', 3, 'front camera optical axis ≈ display normal (degrees uncertainty)'),
  cameraHorizontalFov: S(62, 'ESTIMATED', 12, 'not published; typical 1080p FaceTime camera; Center Stage cameras are wider and crop'),
  cameraVerticalFov: S(null as number | null, 'UNKNOWN', null, 'derived from frame aspect at runtime'),
  principalPoint: S([0.5, 0.5] as [number, number], 'ESTIMATED', 0.03, 'assumed image centre'),
  activeCropRegion: S('unknown — Center Stage listed for this camera' as string, 'UNKNOWN', null, 'Apple spec lists Center Stage; Safari behaviour UNVERIFIED'),
  supportedOrientations: S(['portrait-primary', 'portrait-secondary'] as string[], 'ESTIMATED', null, 'tabletop mode uses either rotation; 180° swaps which half is on the table'),
  sourceReferences: [
    'https://www.macrumors.com/roundup/iphone-duo/',
    'https://webkit.org/blog/18486/webkit-features-for-safari-27-1/',
    'https://dev.to/tyoukyou23/i-measured-what-safari-actually-gives-your-web-page-on-iphone-duo-8jp',
    'https://viewport.al/guides/iphone-duo-viewport-size',
    'https://support.apple.com/en-md/guide/iphone/iphde2xz6efm/27/ios/27',
    'https://www.gotechtor.com/iphone-duo-under-screen-camera-position-explained/',
    'https://www.getduoprompt.com/guides/iphone-duo-camera',
    'https://www.apple.com/ca/iphone-duo/specs/',
  ],
  verificationStatus: 'NOT_DEVICE_VERIFIED' as const,
} as const;

/** CSS-pixel signature of the inner display (either orientation), tolerant of toolbars. */
export const DUO_INNER_CSS = { short: CSS_SHORT, long: CSS_LONG } as const;

/**
 * Bend geometry: a flexible panel folded by φ = 180° − θ around radius r.
 * Pixels within `arcHalfMm` of the crease (on each side) lie on the arc, not on a plane.
 * The planes' extensions meet at a virtual corner located `cornerOffsetMm` from each tangent point.
 */
export function bendGeometry(hingeAngleDeg: number, radiusMm: number): { arcHalfMm: number; cornerOffsetMm: number } {
  const phi = ((180 - Math.min(180, Math.max(0, hingeAngleDeg))) * Math.PI) / 180;
  const r = Math.max(0, radiusMm);
  return { arcHalfMm: (r * phi) / 2, cornerOffsetMm: r * Math.tan(Math.min(phi, 3.0) / 2) };
}
