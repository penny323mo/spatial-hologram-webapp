import { test } from '@playwright/test';
import { CHARACTERS } from '../../src/app';

/**
 * THUMBS=1 npx playwright test tests/e2e/character-thumbs.spec.ts --project=duo-webkit
 * Renders the picker thumbnails from the real models in the real show (public/characters/thumbs/).
 */
test.skip(!process.env.THUMBS, 'asset build step, run with THUMBS=1');
test('render character thumbnails', async ({ page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(() => { localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false, foldYCss: 430, foldBasisHCss: 860 })); });
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  await page.evaluate(async () => { const w = (window as any).__spatial; w.setup.go('show'); w.ui.setHidden(true); await w.app.setTrackingMode('MANUAL SIMULATION'); w.app.tracking.simAuto = false; w.app.tracking.simEye = [0, 0.2, 0.36]; w.app.scenes.proof.setConsumerScene('meadow'); document.querySelectorAll('.toast, .badge, .simpad, .restore').forEach((e) => ((e as HTMLElement).style.visibility = 'hidden')); });
  for (const c of CHARACTERS) {
    await page.evaluate(([u, l]) => (window as any).__spatial.app.loadCharacter(u, l), [c.url, c.label]);
    await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready');
    await page.waitForTimeout(2500); // spring bones settle
    await page.evaluate(() => document.querySelectorAll('.toast, .badge, .simpad, .restore, .show-hint').forEach((e) => ((e as HTMLElement).style.visibility = 'hidden')));
    await page.screenshot({ path: `public/characters/thumbs/${c.id}.jpg`, type: 'jpeg', quality: 80, clip: { x: 178, y: 128, width: 270, height: 500 }, scale: 'css' });
  }
});

/** Directive 06: builder scene cards — the consumer scenes rendered from the real show (public/scenes/thumbs/) */
test('render scene thumbnails', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => { localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false, foldYCss: 430, foldBasisHCss: 860 })); });
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  await page.evaluate(async () => { const w = (window as any).__spatial; w.setup.go('show'); w.ui.setHidden(true); await w.app.setTrackingMode('MANUAL SIMULATION'); w.app.tracking.simAuto = false; w.app.tracking.simEye = [0, 0.24, 0.4]; });
  await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready');
  const { mkdirSync } = await import('node:fs');
  mkdirSync('public/scenes/thumbs', { recursive: true });
  for (const id of ['light', 'dots', 'meadow', 'garden']) {
    await page.evaluate((id) => (window as any).__spatial.app.scenes.proof.setConsumerScene(id), id);
    await page.waitForTimeout(2500);
    await page.evaluate(() => document.querySelectorAll('.toast, .badge, .simpad, .restore, .show-hint, .cbar, .dev-badge').forEach((e) => ((e as HTMLElement).style.visibility = 'hidden')));
    await page.screenshot({ path: `public/scenes/thumbs/${id}.jpg`, type: 'jpeg', quality: 78, clip: { x: 0, y: 150, width: 626, height: 470 }, scale: 'css' });
  }
});
