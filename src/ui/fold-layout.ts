/**
 * Directive 06 §5.1 / §5.2 — Hinge Exclusion Zone (HEZ) and the operations dock (docs/DIRECTIVE_06_SPEC.md).
 * Pure: inputs come from app.layout + the viewport + safe-area insets; the UI applies the result as CSS
 * variables on every layout event (no fixed 50vh anywhere).
 */
import type { CssRect, FoldSource } from '../core/geometry/layout';

/** half-width of the zone around the crease (CSS px) */
export const HEZ_BASE = 32;
/** extra margin on each side while the fold position is only estimated (no crease alignment, no segment API) */
export const HEZ_ESTIMATE = 24;
/** a dock shorter than this collapses (icon-only bar, one-row panels) */
export const DOCK_COMPACT_PX = 120;
/** a dock shorter than this has no room for the viewing-position panel at its normal size (a two-line message, the
 *  distance line and the actions take about 200 px) or for full-size scene cards in the builder (about 220 px) */
export const DOCK_SHORT_PX = 220;
/** below this even one row of names does not fit above the buttons: the builder puts them side by side */
export const DOCK_TINY_PX = 116;
/** gap between the character's padded soles / the screen bottom and the dock */
export const DOCK_MARGIN = 8;

export interface FoldInput {
  mode: 'dual' | 'single';
  foldYCss: number | null;
  foldSource: FoldSource;
  bendBand: { top: number; bottom: number } | null;
  upperRect: Pick<CssRect, 'y' | 'h'> | null;
  lowerRect: Pick<CssRect, 'y' | 'h'> | null;
  H: number;
  safeTop: number;
  safeBottom: number;
}

export interface FoldZones {
  fold: 'known' | 'estimated' | 'none';
  hezTop: number | null;
  hezBottom: number | null;
  /** [top, bottom] of the visual region */
  upper: [number, number];
  /** [top, bottom] of the operations region */
  lower: [number, number];
}

export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function foldZones(i: FoldInput): FoldZones {
  const lowEdge = i.H - i.safeBottom;
  if (i.mode !== 'dual' || i.foldYCss === null) {
    const mid = Math.round(i.H / 2);
    return { fold: 'none', hezTop: null, hezBottom: null, upper: [i.safeTop, mid], lower: [mid, lowEdge] };
  }
  let half = HEZ_BASE;
  if (i.bendBand) half = Math.max(half, (i.bendBand.bottom - i.bendBand.top) / 2 + 8);
  const estimated = i.foldSource === 'estimated';
  if (estimated) half += HEZ_ESTIMATE;
  let top = i.foldYCss - half;
  let bottom = i.foldYCss + half;
  if (i.foldSource === 'viewport-segments' && i.upperRect && i.lowerRect) {
    const gapTop = i.upperRect.y + i.upperRect.h;
    const gapBottom = i.lowerRect.y;
    if (gapBottom > gapTop) {
      top = Math.min(top, gapTop - half);
      bottom = Math.max(bottom, gapBottom + half);
    }
  }
  top = Math.max(0, top);
  bottom = Math.min(i.H, bottom);
  return { fold: estimated ? 'estimated' : 'known', hezTop: top, hezBottom: bottom, upper: [i.safeTop, top], lower: [bottom, lowEdge] };
}

/** a folded stage on a phone that is turned on its side: the real crease runs top to bottom, so wall and floor would be wrong.
 *  Touch screens only — a desktop window cannot be turned */
export function needsPortrait(mode: 'dual' | 'single', w: number, h: number, touch: boolean): boolean {
  return mode === 'dual' && touch && w > h;
}

/** where operations may live: below the zone AND below the character's protected rect */
export function dockBox(z: FoldZones, cpa: ScreenRect | null, H: number, safeBottom: number): { top: number; bottom: number; height: number; compact: boolean } {
  const bottom = H - safeBottom - DOCK_MARGIN;
  let top = z.hezBottom ?? z.lower[0];
  if (cpa) top = Math.max(top, Math.ceil(cpa.bottom + DOCK_MARGIN));
  const height = Math.max(0, bottom - top);
  return { top, bottom, height, compact: height < DOCK_COMPACT_PX };
}
