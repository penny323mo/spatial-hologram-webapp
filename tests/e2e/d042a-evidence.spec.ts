/**
 * Directive 04.2A WP-01 deliverable recordings (EVIDENCE=1, duo-chromium only) → docs/evidence/d042a/:
 *   garden-fixed.webm (eye fixed), garden-moving.webm (scripted ±80 mm sweep), garden-tap.webm (a tap
 *   scares a butterfly). Committed as H.264 .mp4 (same ffmpeg line as d042). Every recording is labelled
 *   SIMULATED EYE: the viewpoint is scripted, NOT camera tracking; software GL, not device performance.
 */
import { test, type Browser, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { boot } from './helpers';

const OUT = 'docs/evidence/d042a';
const VP = { width: 626, height: 860 };
test.skip(!process.env.EVIDENCE, 'evidence recordings only with EVIDENCE=1');
test.describe.configure({ mode: 'serial' });
test.skip(({ browserName }) => browserName !== 'chromium', 'recorded once (Chromium)');

async function record(browser: Browser, name: string, body: (page: Page) => Promise<void>) {
  const ctx = await browser.newContext({ viewport: VP, deviceScaleFactor: 1, hasTouch: true, recordVideo: { dir: 'test-results/d042a-video', size: VP } });
  const page = await ctx.newPage();
  await body(page);
  const v = page.video()!;
  await ctx.close();
  mkdirSync(OUT, { recursive: true });
  copyFileSync(await v.path(), `${OUT}/${name}.webm`);
}

async function garden(page: Page, labelText: string, moving: boolean) {
  await boot(page);
  await page.evaluate(async ([labelText, moving]) => {
    const w = (window as any).__spatial;
    const a = w.app;
    a.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true });
    a.relayout();
    a.setScene('proof');
    a.scenes.proof.setHero('static');
    if (a.characterState === 'idle') void a.loadCharacter('characters/seed-san.vrm', 'Seed-san');
    w.ui.setHidden(true);
    a.scenes.proof.setBackdrop('world');
    a.scenes.proof.setGarden(true);
    await a.setTrackingMode('MANUAL SIMULATION');
    a.tracking.simAuto = false;
    const t0 = performance.now();
    (window as any).__eyeTimer = setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      a.tracking.simEye = [moving ? 0.08 * Math.sin((t / 8) * Math.PI * 2) : 0, 0.25, 0.42];
    }, 16);
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:8px;top:8px;z-index:9999;font:600 13px system-ui;color:#fff;background:rgba(0,0,0,.6);padding:4px 8px;border-radius:6px;pointer-events:none';
    d.textContent = labelText as string;
    document.body.appendChild(d);
  }, [labelText, moving] as const);
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 30_000 });
}

test('garden-fixed', async ({ browser }) => {
  test.setTimeout(120_000);
  await record(browser, 'garden-fixed', async (page) => {
    await garden(page, 'D04.2A 蝴蝶花園 · 固定視點 · SIMULATED EYE (not camera tracking)', false);
    await page.waitForTimeout(24_000);
  });
});

test('garden-moving', async ({ browser }) => {
  test.setTimeout(120_000);
  await record(browser, 'garden-moving', async (page) => {
    await garden(page, 'D04.2A 蝴蝶花園 · 移動視點 ±80 mm · SIMULATED EYE', true);
    await page.waitForTimeout(24_000);
  });
});

test('garden-tap', async ({ browser }) => {
  test.setTimeout(120_000);
  const log: unknown[] = [];
  await record(browser, 'garden-tap', async (page) => {
    await garden(page, 'D04.2A 點擊蝴蝶 → 飛走 · SIMULATED EYE', false);
    for (let k = 0; k < 3; k++) {
      await page.waitForTimeout(4_000);
      const r = await page.evaluate(() => {
        const a = (window as any).__spatial.app;
        const g = a.scenes.proof.garden;
        g.root.updateMatrixWorld(true);
        // sample the display for a CSS point whose ray reaches a butterfly (as a finger tap would)
        for (let y = 20; y < innerHeight; y += 6)
          for (let x = 6; x < innerWidth; x += 6) {
            const ray = a.rayAt(x, y);
            if (!ray) continue;
            const r = ray.clone().applyMatrix4(g.root.matrixWorld.clone().invert());
            if (g.bugs.some((b: any) => r.distanceToPoint(r.origin.clone().set(...b.f.pos)) < 0.05)) return { x, y, consumed: a.tap(x, y), t: performance.now() };
          }
        return null;
      });
      log.push(r);
      if (r) {
        await page.evaluate(([x, y]) => {
          const d = document.createElement('div');
          d.style.cssText = `position:fixed;left:${x - 16}px;top:${y - 16}px;width:32px;height:32px;border:2px solid #fff;border-radius:50%;z-index:9999;pointer-events:none;transition:opacity .8s`;
          document.body.appendChild(d);
          setTimeout(() => (d.style.opacity = '0'), 600);
        }, [r.x, r.y]);
      }
    }
    await page.waitForTimeout(4_000);
  });
  writeFileSync(`${OUT}/garden-tap.json`, JSON.stringify(log, null, 1));
});
