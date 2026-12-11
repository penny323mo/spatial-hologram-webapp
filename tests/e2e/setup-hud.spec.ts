/**
 * Directive 04 WP-04 — the guidance HUD's controls keep their DOM identity across guidance
 * refreshes (SetupController.tick emits every ~100 ms), so a real tap (pointerdown … several
 * updates … pointerup) lands. Real input (mouse / touchscreen), never element.click() alone.
 */
import { expect, test } from '@playwright/test';
import { boot } from './helpers';

async function toPosition(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ setupComplete: false });
    w.setup.go('position');
  });
  await expect(page.getByTestId('hud-continue')).toBeVisible();
}

test('HUD controls survive guidance updates (DOM identity)', async ({ page }) => {
  await boot(page);
  await toPosition(page);
  const ids = ['hud-continue', 'hud-recalibrate', 'hud-problems', 'hud-export'];
  const handles = await Promise.all(ids.map((id) => page.getByTestId(id).elementHandle()));
  for (let i = 0; i < 10; i++) await page.evaluate(() => (window as any).__spatial.setup.emit());
  await page.waitForTimeout(600); // ≥ 5 real tick() updates
  for (const [i, h] of handles.entries()) expect(await h!.evaluate((el) => el.isConnected), ids[i]).toBe(true);
});

test('pointerdown → several HUD updates → pointerup still activates 繼續展示 (no calibration success)', async ({ page }) => {
  await boot(page);
  await toPosition(page);
  const box = (await page.getByTestId('hud-continue').boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 0; i < 5; i++) {
    await page.evaluate(() => (window as any).__spatial.setup.emit());
    await page.waitForTimeout(120); // slow, low-frame-rate tap
  }
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.setup.step)).toBe('show');
  const cal = await page.evaluate(() => (window as any).__spatial.app.cal);
  expect(cal.setupComplete).toBe(false); // skipping never marks calibration as successful
});
