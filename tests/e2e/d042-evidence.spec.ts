/**
 * Directive 04.2 deliverable recordings (run with EVIDENCE=1, duo-chromium only):
 *   refs-{A,B,C}.png, test-{A..D}.webm (same scripted eye path), performance-F.webm, user-flow.webm,
 *   perf-presets.json  →  docs/evidence/d042/. The videos are committed as H.264 .mp4:
 *   ffmpeg -i X.webm -c:v libx264 -crf 28 -preset slow -pix_fmt yuv420p -movflags +faststart -an X.mp4
 * Every recording is labelled SIMULATED EYE: the viewpoint is a scripted path, NOT camera tracking.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { boot } from './helpers';

const OUT = 'docs/evidence/d042';
const VP = { width: 626, height: 860 };
test.skip(!process.env.EVIDENCE, 'evidence recordings only with EVIDENCE=1');
test.describe.configure({ mode: 'serial' });
test.skip(({ browserName }) => browserName !== 'chromium', 'recorded once (Chromium)');

async function record(browser: Browser, name: string, body: (page: Page) => Promise<void>) {
  const ctx = await browser.newContext({ viewport: VP, deviceScaleFactor: 1, hasTouch: true, recordVideo: { dir: 'test-results/d042-video', size: VP } });
  const page = await ctx.newPage();
  await body(page);
  const v = page.video()!;
  await ctx.close();
  mkdirSync(OUT, { recursive: true });
  copyFileSync(await v.path(), `${OUT}/${name}.webm`);
}

async function label(page: Page, text: string) {
  await page.evaluate((text) => {
    let d = document.getElementById('ev-label');
    if (!d) {
      d = document.createElement('div');
      d.id = 'ev-label';
      d.style.cssText = 'position:fixed;left:8px;top:8px;z-index:9999;font:600 13px system-ui;color:#fff;background:rgba(0,0,0,.6);padding:4px 8px;border-radius:6px;pointer-events:none';
      document.body.appendChild(d);
    }
    d.textContent = text;
  }, text);
}

/** deterministic eye sweep (identical for every recording): ±80 mm left-right at 420 mm, period 8 s */
async function scriptedEye(page: Page) {
  await page.evaluate(async () => {
    const a = (window as any).__spatial.app;
    await a.setTrackingMode('MANUAL SIMULATION');
    a.tracking.simAuto = false;
    const t0 = performance.now();
    (window as any).__eyeTimer = setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      a.tracking.simEye = [0.08 * Math.sin((t / 8) * Math.PI * 2), 0.25, 0.42];
    }, 16);
  });
}

async function dualProof(page: Page) {
  await boot(page);
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true });
    w.app.relayout();
    w.app.setScene('proof');
    w.app.scenes.proof.setHero('static');
    if (w.app.characterState === 'idle') void w.app.loadCharacter('characters/seed-san.vrm', 'Seed-san');
    w.ui.setHidden(true);
  });
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 30_000 });
}

test('reference posts A / B / C (same viewpoint, static eye)', async ({ page }) => {
  await page.setViewportSize(VP);
  await boot(page);
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true });
    w.app.relayout();
    w.app.setScene('proof');
    const ps = w.app.scenes.proof;
    ps.setHero('geometry');
    ps.setBackdrop('surface');
    ps.setDepthRefs(true);
    ps.setRefLayout('spread');
    w.ui.setHidden(true);
  });
  mkdirSync(OUT, { recursive: true });
  for (const p of ['A', 'B', 'C'] as const) {
    await page.evaluate((p) => (window as any).__spatial.app.scenes.proof.setRefPreset(p), p);
    await label(page, `Ref post ${p} — ${p === 'A' ? 'baseline (flat)' : p === 'B' ? 'lighting only' : 'volumetric'} · static eye`);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/refs-${p}.png` });
  }
});

for (const id of ['A', 'B', 'C', 'D'] as const) {
  test(`controlled test ${id} — same scripted eye path (simulation)`, async ({ browser }) => {
    test.setTimeout(90_000);
    await record(browser, `test-${id}`, async (page) => {
      await dualProof(page);
      await page.evaluate((id) => (window as any).__spatial.app.scenes.proof.applyPerceptualTest(id), id);
      await label(page, `Test ${id}: ${id === 'A' || id === 'B' ? 'static' : 'dance'} + ${id === 'B' || id === 'D' ? 'dots' : 'no dots'} · SIMULATED EYE (not camera)`);
      await scriptedEye(page);
      await page.waitForTimeout(8500);
    });
  });
}

test('full Signature performance F (simulation eye)', async ({ browser }) => {
  test.setTimeout(120_000);
  await record(browser, 'performance-F', async (page) => {
    await dualProof(page);
    await page.evaluate(() => (window as any).__spatial.app.scenes.proof.applyPerceptualTest('F'));
    await label(page, 'Test F: Signature performance · hybrid dots · volumetric refs · SIMULATED EYE (not camera)');
    await scriptedEye(page);
    await page.waitForTimeout(27_500);
    expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.perf?.t ?? 99)).toBeGreaterThan(20);
  });
});

test('user flow: show controls → motion → performance → pause → immersive → restore → exit (touch)', async ({ browser }) => {
  test.setTimeout(120_000);
  await record(browser, 'user-flow', async (page) => {
    await page.addInitScript(() => localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false })));
    await page.goto('./');
    await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
    await label(page, 'User flow (consumer mode) · SIMULATED EYE');
    await page.waitForTimeout(1200);
    await page.getByTestId('start-show').tap();
    // returning user without a camera in this recording environment: continue to the show
    await page.waitForTimeout(1500);
    if ((await page.evaluate(() => (window as any).__spatial.setup.step)) !== 'show') await page.evaluate(() => (window as any).__spatial.setup.go('show'));
    await page.waitForFunction(() => (window as any).__spatial.app.character.loaded, null, { timeout: 30_000 });
    await scriptedEye(page);
    const tap = async (id: string, wait = 1200) => {
      const b = (await page.getByTestId(id).boundingBox())!;
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      await page.waitForTimeout(wait);
    };
    await page.waitForTimeout(1500);
    await tap('show-motion');
    await tap('motion-Wave', 3000);
    await tap('show-dance');
    await tap('motion-DanceFullTurn', 3000);
    await tap('show-perform', 5000);
    await tap('show-pause', 1500);
    await tap('show-pause', 2000);
    await tap('show-hide', 2500);
    await page.touchscreen.tap(30, 200);
    await page.waitForTimeout(1500);
    await tap('show-exit', 2000);
  });
});

test('performance numbers: A / C / E / F presets, each from a fresh page (software GL in CI — NOT device numbers)', async ({ browser }) => {
  test.setTimeout(240_000);
  const out: Record<string, unknown> = {};
  for (const id of ['A', 'C', 'E', 'F']) {
    const ctx = await browser.newContext({ viewport: VP, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await dualProof(page);
    out[id] = await page.evaluate(async (id) => {
      const a = (window as any).__spatial.app;
      a.scenes.proof.applyPerceptualTest(id);
      await a.setTrackingMode('MANUAL SIMULATION');
      const ms: number[] = [];
      const f0 = a.frameId;
      const t0 = performance.now();
      for (let i = 0; i < 16; i++) { await new Promise((res) => setTimeout(res, 500)); ms.push(a.perf.frameMs); }
      const sorted = [...ms].sort((x, y) => x - y);
      const sec = (performance.now() - t0) / 1000;
      // frameMs is the monitor's moving average sampled every 0.5 s (16 samples → max, not a percentile)
      return { fpsAvg: +((a.frameId - f0) / sec).toFixed(1), frameMsMedian: +sorted[8].toFixed(1), frameMsMax: +sorted[15].toFixed(1), qualityLevel: a.perf.current.level, qualityTargetTrackingHz: a.perf.current.trackingHz, trackingHzMeasured: null, latencyMeasured: null };
    }, id);
    await ctx.close();
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/perf-presets.json`, JSON.stringify({ note: 'headless Chromium, software GL (SwiftShader), simulated eye, 626×860 @1x; relative comparison only, NOT iPhone Duo numbers. Tracking rate and latency are NOT measured here (no live camera): qualityTargetTrackingHz is the quality tier target', ...out }, null, 1));
  console.log(JSON.stringify(out));
});
