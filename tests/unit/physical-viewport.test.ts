/** Directive 04 WP-03 — physical viewport resolver (docs/VIEWPORT_PHYSICAL_SCALE.md). */
import { describe, expect, it } from 'vitest';
import { resolveScale, PANEL_MM, NOMINAL_DUO_MM_PER_CSS, type ViewportSnapshot, type ScaleConfig } from '../../src/device/physical-viewport';
import { computeLayout, estimateFoldY } from '../../src/core/geometry/layout';
import { defaultCalibration } from '../../src/calibration/calibration';

const snap = (w: number, h: number, o: Partial<ViewportSnapshot> = {}): ViewportSnapshot => ({
  innerW: w, innerH: h, clientW: w, clientH: h, vvW: w, vvH: h, vvScale: 1, vvOffsetLeft: 0, vvOffsetTop: 0, standalone: true, dpr: 3, orientation: h > w ? 'portrait-primary' : 'landscape-primary', segments: 0, ...o,
});
const duo: ScaleConfig = { deviceProfile: 'iphone-duo-inner', mmPerCssPx: NOMINAL_DUO_MM_PER_CSS, scaleMode: 'auto', rulerMmPerCssPx: null, rulerRefCssW: null, fullPanelConfirmed: false };
const full = (w: number) => [w, Math.round((w * 2670) / 1878)] as const;

describe('resolveScale — Duo inner panel', () => {
  for (const w of [669, 786, 787, 788, 700, 750, 820]) {
    it(`fullscreen ${w} CSS wide → panel width ${PANEL_MM.w.toFixed(2)} mm, PASS, no warning`, () => {
      const [W, H] = full(w);
      const r = resolveScale(snap(W, H), duo);
      expect(r.source).toBe('FULL_PANEL_INFERRED');
      expect(r.status).toBe('PASS');
      expect(Math.abs(r.viewportMm.w - PANEL_MM.w)).toBeLessThan(0.5);
      expect(Math.abs(r.viewportMm.h - PANEL_MM.h)).toBeLessThan(0.5);
    });
  }
  it('the Directive 03 rule would have warned at 787 (regression reference)', () => {
    expect(Math.abs(787 - 669) > 8).toBe(true);
    expect(resolveScale(snap(...full(787)), duo).status).toBe('PASS');
  });
  it('browser toolbars (shorter height) keep the width → PANEL_WIDTH_INFERRED, fold from the panel length', () => {
    const r = resolveScale(snap(787, 1000, { standalone: false }), duo);
    expect(r.source).toBe('PANEL_WIDTH_INFERRED');
    expect(r.status).toBe('PASS');
    expect(Math.abs(r.viewportMm.w - PANEL_MM.w)).toBeLessThan(0.5);
    expect(Math.abs(r.panelCssH - 1119)).toBeLessThan(2);
    // bottom-anchored viewport: fold = innerH − panel/2 (was the constant 951/2)
    expect(estimateFoldY(1000, r.panelCssH, false)).toBeCloseTo(1000 - r.panelCssH / 2, 6);
  });
  it('split view / partial width → ADJUST with nominal scale (never a silent full-panel claim)', () => {
    const r = resolveScale(snap(400, 1119), duo);
    expect(r.status).toBe('ADJUST');
    expect(r.source).toBe('MODEL_NOMINAL');
  });
  it('user confirmation 「我已經使用完整內屏」 overrides an ambiguous aspect (UNVERIFIED)', () => {
    const r = resolveScale(snap(700, 1119), { ...duo, fullPanelConfirmed: true });
    expect(r.source).toBe('FULL_PANEL_CONFIRMED');
    expect(r.status).toBe('UNVERIFIED');
    expect(r.mmPerCssPx).toBeCloseTo(PANEL_MM.w / 700, 9);
  });
  it('rotation (landscape): the long side spans the panel', () => {
    const r = resolveScale(snap(1119, 787), duo);
    expect(Math.abs(r.viewportMm.w - PANEL_MM.h)).toBeLessThan(0.6);
  });
  it('pinch zoom: scale from the LAYOUT viewport + warning', () => {
    const r = resolveScale(snap(787, 1119, { vvScale: 1.6, vvW: 492, vvH: 699, innerW: 492 }), duo);
    expect(r.mmPerCssPx).toBeCloseTo(PANEL_MM.w / 787, 9);
    expect(r.warnings.join(' ')).toMatch(/pinch zoom/);
  });
  it('ruler wins while the width matches; a different width voids it', () => {
    const cfg = { ...duo, scaleMode: 'ruler' as const, rulerMmPerCssPx: 0.142, rulerRefCssW: 787 };
    expect(resolveScale(snap(...full(787)), cfg)).toMatchObject({ source: 'RULER', status: 'PASS', mmPerCssPx: 0.142 });
    const r = resolveScale(snap(...full(669)), cfg);
    expect(r.source).toBe('FULL_PANEL_INFERRED');
    expect(r.warnings.join(' ')).toMatch(/ruler ignored/);
  });
  it('implausible spans fall back to nominal + ADJUST', () => {
    expect(resolveScale(snap(300, 427), duo).status).toBe('ADJUST');
  });
  it('other devices use the profile value (UNVERIFIED) — never the Duo panel', () => {
    const r = resolveScale(snap(390, 844), { ...duo, deviceProfile: 'generic-phone', mmPerCssPx: 0.1657 });
    expect(r).toMatchObject({ source: 'PROFILE', status: 'UNVERIFIED', mmPerCssPx: 0.1657 });
  });
});

describe('equivalent physical displays at different CSS resolutions → identical physical geometry', () => {
  const cal = { ...defaultCalibration('iphone-duo-inner'), displayMode: 'dual' as const, cameraSideWhenUp: 'left' as const };
  const layoutAt = (w: number) => {
    const [W, H] = full(w);
    const r = resolveScale(snap(W, H), duo);
    return computeLayout({ ...cal, mmPerCssPx: r.mmPerCssPx }, { viewportW: W, viewportH: H, segments: [], estimatedFoldY: H / 2, hingeAngleDeg: 115 });
  };
  const A = layoutAt(669);
  const B = layoutAt(787);
  const close = (a: readonly number[], b: readonly number[], tolM: number) => a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(tolM));
  it('planes, camera pose and stage anchor agree within 0.6 mm (pixel rounding of the panel height)', () => {
    for (const k of ['pa', 'pb', 'pc'] as const) {
      close(A.dual!.upper[k], B.dual!.upper[k], 0.0006);
      close(A.dual!.lower[k], B.dual!.lower[k], 0.0006);
    }
    close(A.camera.position, B.camera.position, 0.0006);
    close(A.stageAnchor, B.stageAnchor, 0.0006);
  });
  it('a world point projects to the same PHYSICAL position (mm) on the upper display at both resolutions', () => {
    const eye = [0, 0.26, 0.34];
    const P = [0.01, 0.05, 0.02];
    const onPlane = (L: typeof A) => {
      const p = L.dual!.upper;
      // ray eye→P intersected with the upper plane; returned in plane (u, v) metres
      const u = [p.pb[0] - p.pa[0], p.pb[1] - p.pa[1], p.pb[2] - p.pa[2]];
      const v = [p.pc[0] - p.pa[0], p.pc[1] - p.pa[1], p.pc[2] - p.pa[2]];
      const nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const d = [P[0] - eye[0], P[1] - eye[1], P[2] - eye[2]];
      const t = ((p.pa[0] - eye[0]) * nn[0] + (p.pa[1] - eye[1]) * nn[1] + (p.pa[2] - eye[2]) * nn[2]) / (d[0] * nn[0] + d[1] * nn[1] + d[2] * nn[2]);
      const X = [eye[0] + d[0] * t - p.pa[0], eye[1] + d[1] * t - p.pa[1], eye[2] + d[2] * t - p.pa[2]];
      const lu = Math.hypot(...u), lv = Math.hypot(...v);
      return [(X[0] * u[0] + X[1] * u[1] + X[2] * u[2]) / lu, (X[0] * v[0] + X[1] * v[1] + X[2] * v[2]) / lv];
    };
    close(onPlane(A), onPlane(B), 0.0006);
  });
  it('the OLD constant scale at 787 is detectably wrong (17.6 % — negative control)', () => {
    const [W, H] = full(787);
    const L = computeLayout({ ...cal, mmPerCssPx: NOMINAL_DUO_MM_PER_CSS }, { viewportW: W, viewportH: H, segments: [], estimatedFoldY: H / 2, hingeAngleDeg: 115 });
    expect(L.viewportM.w * 1000 / PANEL_MM.w - 1).toBeGreaterThan(0.17);
  });
});
