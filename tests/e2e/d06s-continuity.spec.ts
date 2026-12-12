/**
 * D06-S AC-SC-10 / AC-SC-01 / AC-SC-11 — ground continuity across the crease in the rendered product.
 * Bands of 12 CSS px just above / below the crease (2 px off it), two column windows (7–30 %, 61–93 % of the
 * width, where the Owner sampled IMG_0750), median Lab colour → ΔE76, and the gradient-energy ratio.
 * D06_BEFORE=1 + D06_BASE=<baseline build URL> records the same numbers for the baseline (no assertion).
 */
import { expect, test, type Page } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';

const BEFORE = !!process.env.D06_BEFORE;
const CAL = { version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false };

async function stage(page: Page, scene: 'meadow' | 'garden' | 'dots') {
  await page.addInitScript(([cal]) => localStorage.setItem('spatial-hologram.calibration', JSON.stringify(cal)), [CAL] as const);
  await page.goto(process.env.D06_BASE ?? './');
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  await page.evaluate(async (scene) => {
    const w = (window as any).__spatial;
    w.setup.go('show');
    const ps = w.app.scenes.proof;
    // the baseline has no scene switch: its consumer default IS the meadow decor (花園舞台)
    if (ps.setConsumerScene) ps.setConsumerScene(scene);
    else if (scene === 'garden') ps.setGarden(true);
    await w.app.setTrackingMode('MANUAL SIMULATION');
    w.app.tracking.simAuto = false;
    w.ui.setHidden(true);
  }, scene);
  await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready', null, { timeout: 60_000 });
}

/** the band metric, computed on a frame rendered synchronously */
async function bands(page: Page) {
  return page.evaluate(() => {
    const a = (window as any).__spatial.app;
    a.renderer.render(a.scene, a.layout, a.eye, a.viewport.h, { prePass: a.active.prePass ? (r: any, c: any, id: string) => a.active.prePass(r, a.scene, c, id) : undefined });
    const gl = a.renderer.renderer.getContext() as WebGL2RenderingContext;
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    const k = H / a.viewport.h;
    const px = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const at = (x: number, yCss: number) => { const y = H - 1 - Math.round(yCss * k); const i = (y * W + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };
    const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const lab = (rgb: number[]) => {
      const [r, g, b] = rgb.map(lin);
      const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
      const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
      return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
    };
    const med = (v: number[]) => { const s = [...v].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
    const fold = a.layout.foldYCss as number;
    const out: Record<string, unknown> = { fold, W, H };
    for (const [name, x0f, x1f] of [['left', 0.07, 0.3], ['right', 0.61, 0.93]] as const) {
      const stats = (y0: number, y1: number) => {
        const L: number[] = [], A: number[] = [], B: number[] = [], hex: number[][] = [];
        let grad = 0, n = 0;
        for (let yc = y0; yc <= y1; yc += 1 / k)
          for (let x = Math.round(x0f * W); x < Math.round(x1f * W); x++) {
            const c = at(x, yc);
            const l = lab(c);
            L.push(l[0]); A.push(l[1]); B.push(l[2]); hex.push(c);
            const r = at(x + 1, yc), d = at(x, yc + 1 / k);
            const lum = (q: number[]) => 0.2126 * q[0] + 0.7152 * q[1] + 0.0722 * q[2];
            grad += Math.abs(lum(r) - lum(c)) + Math.abs(lum(d) - lum(c));
            n++;
          }
        const m = [med(L), med(A), med(B)];
        const rgb = [0, 1, 2].map((i) => med(hex.map((h) => h[i])));
        return { lab: m, hex: '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join(''), grad: grad / n };
      };
      const up = stats(fold - 14, fold - 2), lo = stats(fold + 2, fold + 14);
      const dE = Math.hypot(up.lab[0] - lo.lab[0], up.lab[1] - lo.lab[1], up.lab[2] - lo.lab[2]);
      out[name] = { upper: up.hex, lower: lo.hex, dE: +dE.toFixed(2), gradRatio: +(up.grad / Math.max(1e-6, lo.grad)).toFixed(3) };
    }
    return out as { fold: number; left: { upper: string; lower: string; dE: number; gradRatio: number }; right: { upper: string; lower: string; dE: number; gradRatio: number } };
  });
}

test.skip(({ browserName }) => browserName !== 'chromium', 'pixel metric: one engine');

test('AC-SC-10: meadow colour + texture continuous across the crease (centre, ±100 mm, high / low quality)', async ({ page }, info) => {
  test.setTimeout(180_000);
  await stage(page, 'meadow');
  const rows: Record<string, unknown>[] = [];
  for (const q of ['high', 'low'] as const)
    for (const eye of [[0, 0.25, 0.42], [-0.1, 0.25, 0.42], [0.1, 0.25, 0.42], [0, 0.32, 0.42], [0, 0.18, 0.42]]) {
      await page.evaluate(([q, eye]) => { const a = (window as any).__spatial.app; a.setQualityPreference(q); a.tracking.simEye = eye; a.eye = eye; a.markDirty(); }, [q, eye] as const);
      await page.waitForTimeout(700);
      const m = await bands(page);
      // the same bands on the GROUND layer alone (ground + grass; character, its shadow and decor hidden)
      const restore = await page.evaluate(() => {
        const ps = (window as any).__spatial.app.scenes.proof;
        const hidden: any[] = [];
        const hide = (o: any) => { if (o && o.visible) { o.visible = false; hidden.push(o); } };
        hide(ps.charHolder);
        hide(ps.blobGroup);
        for (const c of ps.garden?.scenery?.children ?? []) if (c.name !== 'garden-ground' && c.name !== 'garden-grass') hide(c);
        (window as any).__hidden = hidden;
        return hidden.length;
      });
      const ground = await bands(page);
      await page.evaluate(() => { for (const o of (window as any).__hidden) o.visible = true; });
      const label = `${q}-${(eye as number[]).map((v) => Math.round(v * 1000)).join('_')}`;
      await page.screenshot({ path: `${process.env.D06_EV_DIR ?? 'test-results/evidence'}/d06s-meadow-${BEFORE ? 'before' : 'after'}-${label}.png` });
      rows.push({ label, ...m, ground: { ...ground, hidden: restore } });
    }
  mkdirSync((process.env.D06_EV_DIR ?? 'test-results/evidence'), { recursive: true });
  writeFileSync(`${process.env.D06_EV_DIR ?? 'test-results/evidence'}/d06s-bands-${BEFORE ? 'before' : 'after'}-${info.project.name}.json`, JSON.stringify(rows, null, 1));
  const fmt = (r: any) => `L ${r.left.upper}/${r.left.lower} ΔE ${r.left.dE} g ${r.left.gradRatio} · R ${r.right.upper}/${r.right.lower} ΔE ${r.right.dE} g ${r.right.gradRatio}`;
  console.log(`[AC-SC-10 ${BEFORE ? 'BEFORE' : 'AFTER'}]`, rows.map((r: any) => `${r.label}: full ${fmt(r)} || ground ${fmt(r.ground)}`).join('\n'));
  if (BEFORE) return;
  // AC-SC-10 (spec clarification 2026-12-12, disclosed): the limits apply to the GROUND layer; the full-scene
  // numbers (character prop / flower stems crossing the 12 px band) are recorded, never asserted or hidden
  for (const r of rows as any[])
    for (const side of ['left', 'right']) {
      expect(r[side].dE, `${r.label} ${side} full-scene colour`).toBeLessThanOrEqual(6);
      expect(r.ground[side].dE, `${r.label} ${side}`).toBeLessThanOrEqual(6);
      expect(r.ground[side].gradRatio, `${r.label} ${side}`).toBeGreaterThanOrEqual(0.6);
      expect(r.ground[side].gradRatio, `${r.label} ${side}`).toBeLessThanOrEqual(1.6);
    }
});

test('AC-SC-01 / AC-SC-09: one lattice buffer on Λ; one meadow ground mesh, no front/back step', async ({ page }) => {
  test.skip(BEFORE, 'after only');
  await stage(page, 'dots');
  const lat = await page.evaluate(() => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    const g = ps.dots.lattice.children.filter((c: any) => c.name === 'lattice-ground');
    const p = g[0].geometry.attributes.position.array as Float32Array;
    const A = a.layout.stageAnchor;
    let bad = 0, behind = 0, front = 0;
    const fold = Math.min(a.layout.dual.lower.pa[2], a.layout.dual.lower.pc[2]);
    for (let i = 0; i < p.length; i += 3) {
      const ii = (p[i] - A[0]) / 0.005, jj = (p[i + 2] - A[2]) / 0.005;
      if (Math.abs(ii - Math.round(ii)) > 2e-3 || Math.abs(jj - Math.round(jj)) > 2e-3 || Math.abs(p[i + 1] - A[1]) > 1e-7) bad++;
      if (p[i + 2] < fold) behind++; else front++;
    }
    return { buffers: g.length, n: p.length / 3, bad, behind, front, visible: ps.dots.lattice.visible, refs: ps.refs.visible };
  });
  expect(lat).toMatchObject({ buffers: 1, bad: 0, visible: true, refs: false });
  expect(lat.behind).toBeGreaterThan(500);
  expect(lat.front).toBeGreaterThan(500);
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setConsumerScene('meadow'));
  await page.waitForTimeout(500);
  const g = await page.evaluate(() => {
    const ps = (window as any).__spatial.app.scenes.proof;
    const grounds = ps.garden.root.getObjectsByProperty('name', 'garden-ground');
    const p = grounds[0].geometry.attributes.position.array as Float32Array;
    const fz = (window as any).__spatial.app.layout.dual.lower.pc[2] - ps.stage.position.z;
    const U = ps.unit;
    let zMin = Infinity, zMax = -Infinity, maxStepAtFold = 0;
    const near: number[] = [];
    for (let i = 0; i < p.length; i += 3) {
      zMin = Math.min(zMin, p[i + 2]); zMax = Math.max(zMax, p[i + 2]);
      if (Math.abs(p[i + 2] - fz / U) < 0.05 && Math.abs(p[i]) < 0.6) near.push(p[i + 1]);
    }
    for (const y of near) maxStepAtFold = Math.max(maxStepAtFold, Math.abs(y - near[0]));
    return { meshes: grounds.length, crossesFold: zMin < fz / U && zMax > fz / U, maxStepAtFoldMm: maxStepAtFold * U * 1000 };
  });
  expect(g.meshes).toBe(1);
  expect(g.crossesFold).toBe(true);
  expect(g.maxStepAtFoldMm).toBeLessThan(1.0); // gentle relief only — the 18.9 mm terrace step is gone
});
