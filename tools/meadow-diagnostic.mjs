#!/usr/bin/env node
/**
 * Meadow visual diagnostic (Directive 05 supplementary review, item 1).
 *
 * Renders the meadow (garden scene) of ANY build from one fixed viewpoint and one fixed lighting state and
 * writes measurements + the screenshot, so a before / after pair is comparable:
 *   - upper / lower display meadow: mean + median RGB, luminance mean / std / 8-bin histogram
 *   - abnormal black-blade ratio (meadow pixels with luminance < 35, sky excluded via the detected horizon)
 *   - tone continuity at the crease: median colour of a band just above vs just below the fold,
 *     per-channel delta, R/G delta and CIE76 ΔE (Lab)
 *   - frame stats: draw calls, triangles, ms per frame (software GL: relative only)
 *
 * Usage (a build must be served, e.g. `npx vite preview --port 4199 --strictPort`):
 *   node tools/meadow-diagnostic.mjs --url http://localhost:4199/spatial-hologram-webapp/ --label after --out docs/evidence/d05/meadow
 *
 * Not a pass / fail gate: the gate is the e2e test "meadow: same colour just above and just below the fold".
 * The aim is a natural, consistent meadow — not identical RGB on both displays (shading and shadows stay).
 */
import { chromium, webkit } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const URL_ = arg('url', 'http://localhost:4199/spatial-hologram-webapp/');
const LABEL = arg('label', 'run');
const OUT = arg('out', 'docs/evidence/d05/meadow');
// webkit = the device engine (colour measurements); chromium = software GL, slow enough that ms/frame
// differences between builds show (webkit headless sits at the 16.7 ms vsync cap)
const BROWSER = arg('browser', 'webkit');
const EYE = [0, 0.25, 0.42];
const CAL = { version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false };

mkdirSync(OUT, { recursive: true });
const browser = await (BROWSER === 'chromium' ? chromium : webkit).launch();
const page = await browser.newPage({ viewport: { width: 626, height: 860 }, deviceScaleFactor: BROWSER === 'chromium' ? 3 : 2, hasTouch: true });
await page.addInitScript((cal) => localStorage.setItem('spatial-hologram.calibration', JSON.stringify(cal)), CAL);
await page.goto(URL_);
await page.waitForFunction(() => window.__spatial?.app?.layout, null, { timeout: 30_000 });
const build = await page.evaluate(async (eye) => {
  const w = window.__spatial;
  w.app.calibration.update({ foldYCss: Math.round(w.app.viewport.h / 2), foldBasisHCss: w.app.viewport.h });
  for (const role of ['inner', 'outer', 'other']) w.app.calibration.updateCamera(role, { axisCalibrated: true, axisVersion: 3, directionConfirmed: true, centreCalibrated: true, centreBasisWmm: w.app.layout.viewportM.w * 1000 }, false);
  w.setup.go('show');
  await w.app.setTrackingMode('MANUAL SIMULATION');
  w.app.tracking.simAuto = false;
  w.app.tracking.simEye = eye;
  w.app.scenes.proof.setGarden(true);
  return await fetch('build-info.json').then((r) => r.json()).then((j) => j.sha).catch(() => null);
}, EYE);
await page.waitForFunction(() => window.__spatial.app.scenes.proof.showingCharacter, null, { timeout: 60_000 });
await page.evaluate(() => window.__spatial.ui.setHidden(true));
await page.waitForTimeout(2500);
// frame cost while the show runs (rAF count over 3 s), then freeze one frame for the measurements
const perf = await page.evaluate(async () => {
  let n = 0;
  let on = true;
  const tick = () => { n++; if (on) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  const t = performance.now();
  await new Promise((r) => setTimeout(r, 3000));
  on = false;
  const r = window.__spatial.app.renderer.renderer;
  return { msPerFrame: +((performance.now() - t) / Math.max(1, n)).toFixed(1), drawCalls: r.info.render.calls, triangles: r.info.render.triangles, gpuGeometries: r.info.memory.geometries, gpuTextures: r.info.memory.textures };
});
await page.evaluate(() => { window.__spatial.app.scenes.proof.paused = true; });
await page.waitForTimeout(600);
const shot = join(OUT, `meadow-${LABEL}${BROWSER === 'webkit' ? '' : '-' + BROWSER}.png`);
const png = await page.screenshot({ path: shot });
const fold = await page.evaluate(() => ({ y: window.__spatial.app.layout.foldYCss, w: window.__spatial.app.viewport.w, h: window.__spatial.app.viewport.h }));

const m = await page.evaluate(async ([b64, fold]) => {
  const img = new Image();
  img.src = 'data:image/png;base64,' + b64;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  const k = img.width / fold.w;
  const all = x.getImageData(0, 0, img.width, img.height).data;
  const W = img.width;
  const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // side columns only: the character stands in the middle
  const cols = [[0.03, 0.3], [0.7, 0.97]].map(([a, b]) => [Math.round(a * W), Math.round(b * W)]);
  const isMeadow = (i) => all[i + 1] > 40 && all[i + 1] >= all[i + 2];
  // horizon: first row (from the top) where most side pixels are meadow
  const foldPx = Math.round(fold.y * k);
  let horizon = 0;
  for (let y = 0; y < foldPx; y++) {
    let g = 0, n = 0;
    for (const [a, b] of cols) for (let xx = a; xx < b; xx += 2) { n++; if (isMeadow((y * W + xx) * 4)) g++; }
    if (g / n > 0.5) { horizon = y; break; }
  }
  const region = (y0, y1) => {
    const ch = [[], [], []];
    const hist = new Array(8).fill(0);
    let s = [0, 0, 0], L = 0, L2 = 0, dark = 0, n = 0;
    for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y++)
      for (const [a, b] of cols)
        for (let xx = a; xx < b; xx++) {
          const i = (y * W + xx) * 4;
          const r = all[i], g = all[i + 1], bb = all[i + 2];
          const l = lum(r, g, bb);
          ch[0].push(r); ch[1].push(g); ch[2].push(bb);
          s[0] += r; s[1] += g; s[2] += bb;
          L += l; L2 += l * l; n++;
          hist[Math.min(7, Math.floor(l / 32))]++;
          if (l < 35) dark++;
        }
    const med = ch.map((v) => v.sort((p, q) => p - q)[v.length >> 1]);
    const mean = s.map((v) => +(v / n).toFixed(1));
    const lm = L / n;
    return { rows: [y0, y1], mean, median: med, lumMean: +lm.toFixed(1), lumStd: +Math.sqrt(Math.max(0, L2 / n - lm * lm)).toFixed(1), lumHist8: hist.map((v) => +(v / n).toFixed(3)), darkRatio: +(dark / n).toFixed(4) };
  };
  const toLab = ([r, g, b]) => {
    const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const [R, G, B] = [lin(r), lin(g), lin(b)];
    const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
  };
  const band = Math.round(34 * k), gap = Math.round(6 * k);
  const upper = region(horizon + Math.round(8 * k), foldPx - gap);
  const lower = region(foldPx + gap, foldPx + Math.round((img.height - foldPx) * 0.45));
  const up = region(foldPx - gap - band, foldPx - gap);
  const lo = region(foldPx + gap, foldPx + gap + band);
  const a = toLab(up.median), b = toLab(lo.median);
  return {
    horizonCss: +(horizon / k).toFixed(0),
    upper,
    lower,
    fold: {
      upperBand: up.median,
      lowerBand: lo.median,
      delta: up.median.map((v, i) => v - lo.median[i]),
      rgRatioDelta: +(up.median[0] / up.median[1] - lo.median[0] / lo.median[1]).toFixed(3),
      deltaE76: +Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]).toFixed(1),
    },
  };
}, [png.toString('base64'), fold]);

const result = { label: LABEL, url: URL_, build, eye: EYE, browser: BROWSER, viewport: BROWSER === 'chromium' ? '626×860 @3x (duo-chromium)' : '626×860 @2x (duo-webkit)', scene: 'garden (setGarden(true)), show mode, paused', perf, ...m, screenshot: shot };
writeFileSync(join(OUT, `meadow-${LABEL}${BROWSER === 'webkit' ? '' : '-' + BROWSER}.json`), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ label: LABEL, upper: m.upper.mean, lower: m.lower.mean, darkUpper: m.upper.darkRatio, darkLower: m.lower.darkRatio, fold: m.fold, perf }));
await browser.close();
