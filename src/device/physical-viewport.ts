/**
 * Physical viewport resolver (Directive 04 WP-03) — replaces the fixed `innerWidth = 669 ± 8` rule.
 *
 * The physical scale (mm per CSS px) is derived from the ACTUAL CSS span of the physical panel when
 * that span can be established; otherwise from a user measurement (ruler) or the nominal model, with
 * an explicit status. Never from screen.width, never from screenshot pixels. Pure: unit-tested.
 * See docs/VIEWPORT_PHYSICAL_SCALE.md.
 */
import { DUO_MODEL } from './duo-model';

export interface ViewportSnapshot {
  innerW: number;
  innerH: number;
  /** documentElement.clientWidth/Height (layout viewport); 0 when unavailable */
  clientW: number;
  clientH: number;
  vvW: number | null;
  vvH: number | null;
  vvScale: number | null;
  vvOffsetLeft: number | null;
  vvOffsetTop: number | null;
  standalone: boolean;
  dpr: number;
  orientation: string | null;
  segments: number;
}

export interface ScaleConfig {
  deviceProfile: string;
  /** profile / developer value (used for non-Duo profiles and 'manual') */
  mmPerCssPx: number;
  scaleMode: 'auto' | 'ruler' | 'manual';
  rulerMmPerCssPx: number | null;
  rulerRefCssW: number | null;
  fullPanelConfirmed: boolean;
}

export type ScaleSource = 'RULER' | 'MANUAL' | 'FULL_PANEL_INFERRED' | 'PANEL_WIDTH_INFERRED' | 'FULL_PANEL_CONFIRMED' | 'MODEL_NOMINAL' | 'PROFILE';
export type ScaleStatus = 'PASS' | 'UNVERIFIED' | 'ADJUST';

export interface ResolvedScale {
  mmPerCssPx: number;
  source: ScaleSource;
  status: ScaleStatus;
  /** CSS width/height the scale was derived from (layout viewport) */
  layoutW: number;
  layoutH: number;
  /** extent of the PHYSICAL panel in CSS px under this scale (Duo; else the viewport) */
  panelCssW: number;
  panelCssH: number;
  /** physical size of the viewport, mm */
  viewportMm: { w: number; h: number };
  warnings: string[];
  reason: string;
}

export const PANEL_MM = { w: DUO_MODEL.physicalDisplayWidthMm.value, h: DUO_MODEL.physicalDisplayHeightMm.value };
export const PANEL_ASPECT = PANEL_MM.h / PANEL_MM.w; // 2670 / 1878 = 1.4217
export const NOMINAL_DUO_MM_PER_CSS = DUO_MODEL.mmPerCssPx.value; // 110.93 / 669
/** plausible mm per CSS px for the Duo inner panel (444 … 1109 CSS px across the short side) */
const PLAUSIBLE: [number, number] = [0.1, 0.25];
/** aspect tolerance for "the viewport IS the whole panel" */
const ASPECT_TOL = 0.02;

export function readViewportSnapshot(standalone: boolean, segments: number): ViewportSnapshot {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  let orientation: string | null = null;
  try {
    orientation = screen.orientation?.type ?? null;
  } catch {
    orientation = null;
  }
  return {
    innerW: window.innerWidth,
    innerH: window.innerHeight,
    clientW: document.documentElement?.clientWidth ?? 0,
    clientH: document.documentElement?.clientHeight ?? 0,
    vvW: vv?.width ?? null,
    vvH: vv?.height ?? null,
    vvScale: vv?.scale ?? null,
    vvOffsetLeft: vv?.offsetLeft ?? null,
    vvOffsetTop: vv?.offsetTop ?? null,
    standalone,
    dpr: window.devicePixelRatio || 1,
    orientation,
    segments,
  };
}

export function resolveScale(s: ViewportSnapshot, c: ScaleConfig): ResolvedScale {
  // layout viewport: clientWidth is unaffected by pinch zoom; fall back to innerWidth
  const layoutW = s.clientW > 0 ? s.clientW : s.innerW;
  const layoutH = s.clientH > 0 ? s.clientH : s.innerH;
  const warnings: string[] = [];
  if (s.clientW > 0 && Math.abs(s.innerW - s.clientW) > 2) warnings.push(`innerWidth ${s.innerW} ≠ clientWidth ${s.clientW} (zoom or scrollbar)`);
  if (s.vvScale !== null && (s.vvScale < 0.98 || s.vvScale > 1.02)) warnings.push(`pinch zoom ${s.vvScale.toFixed(2)} — scale taken from the layout viewport`);
  const out = (mm: number, source: ScaleSource, status: ScaleStatus, reason: string, panel?: { w: number; h: number }): ResolvedScale => ({
    mmPerCssPx: mm,
    source,
    status,
    layoutW,
    layoutH,
    panelCssW: panel ? panel.w / mm : layoutW,
    panelCssH: panel ? panel.h / mm : layoutH,
    viewportMm: { w: layoutW * mm, h: layoutH * mm },
    warnings,
    reason,
  });
  const isDuo = c.deviceProfile === 'iphone-duo-inner';
  const portrait = layoutH >= layoutW;
  // panel extents in the CURRENT orientation (short side across in portrait)
  const panel = portrait ? PANEL_MM : { w: PANEL_MM.h, h: PANEL_MM.w };

  if (c.scaleMode === 'ruler' && c.rulerMmPerCssPx && c.rulerRefCssW !== null) {
    if (Math.abs(layoutW - c.rulerRefCssW) <= 2) return out(c.rulerMmPerCssPx, 'RULER', 'PASS', 'measured with the on-screen ruler', isDuo ? panel : undefined);
    warnings.push(`ruler measured at ${c.rulerRefCssW} CSS px wide, viewport is now ${layoutW} — ruler ignored`);
  }
  if (c.scaleMode === 'manual') return out(c.mmPerCssPx, 'MANUAL', 'UNVERIFIED', 'developer value', isDuo ? panel : undefined);
  if (!isDuo) return out(c.mmPerCssPx, 'PROFILE', 'UNVERIFIED', 'device profile value (calibrate with the ruler)');

  const nominal = () => out(NOMINAL_DUO_MM_PER_CSS, 'MODEL_NOMINAL', 'ADJUST', 'viewport span of the panel not established — nominal model', panel);
  const r = Math.max(layoutW, layoutH) / Math.max(1, Math.min(layoutW, layoutH));
  const R = PANEL_ASPECT;
  // the width (short side in portrait) spans the panel when the viewport is not NARROWER than the panel
  // aspect: browser chrome only shortens the long side; split view / slide-over narrows the short side
  const derived = panel.w / layoutW; // panel.w = the across-dimension in the current orientation
  const plausible = derived >= PLAUSIBLE[0] && derived <= PLAUSIBLE[1];
  if (!plausible) {
    warnings.push(`derived ${derived.toFixed(4)} mm/px is implausible for this panel`);
    return nominal();
  }
  if (r >= R * (1 - ASPECT_TOL) && r <= R * (1 + ASPECT_TOL))
    return out(derived, 'FULL_PANEL_INFERRED', 'PASS', `viewport ${layoutW}×${layoutH} has the panel aspect → it is the whole panel`, panel);
  if (r < R * (1 - ASPECT_TOL))
    return out(derived, 'PANEL_WIDTH_INFERRED', 'PASS', `viewport shorter than the panel (browser chrome) → width ${layoutW} spans the panel`, panel);
  // narrower than the panel: split view / partial viewport
  if (c.fullPanelConfirmed) {
    warnings.push('aspect suggests a partial viewport, but the user confirmed the full inner display');
    return out(derived, 'FULL_PANEL_CONFIRMED', 'UNVERIFIED', 'user confirmed the full inner display', panel);
  }
  warnings.push(`viewport ${layoutW}×${layoutH} is narrower than the panel aspect (split view or partial window?)`);
  return nominal();
}

/** stable key for caches: changes whenever any physical quantity would change */
export function scaleKey(s: ResolvedScale): string {
  return `${s.mmPerCssPx.toFixed(6)}|${s.source}|${Math.round(s.panelCssH)}`;
}
