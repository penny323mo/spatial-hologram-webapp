import { expect, test } from '@playwright/test';
import { boot, evidence, noOverflow } from './helpers';

test('consumer first launch: home → device → placement → hinge (derived recommendation, USER_CONFIRMED) → camera step', async ({ page }, info) => {
  await boot(page, { fresh: true });
  await expect(page.getByTestId('start-show')).toBeVisible();
  await page.screenshot({ path: evidence(`consumer-1-home-${info.project.name}`) });
  await page.getByTestId('start-show').click();
  await page.screenshot({ path: evidence(`consumer-2-device-${info.project.name}`) });
  await page.getByTestId('choose-duo').click();
  // user confirmed Duo → dual plane is forced even if the viewport looks like a normal phone (RC-01)
  expect(await page.evaluate(() => (window as any).__spatial.app.layout.mode)).toBe('dual');
  await page.getByTestId('placement-done').click();
  const rec = await page.evaluate(() => (window as any).__spatial.setup.recommendedAngle);
  expect([90, 100, 105, 110, 115, 120, 135]).toContain(rec);
  await page.screenshot({ path: evidence(`consumer-3-hinge-${info.project.name}`) });
  await page.getByTestId(`angle-${rec}`).click();
  const a = await page.evaluate(() => (window as any).__spatial.app);
  void a;
  const src = await page.evaluate(async () => { await new Promise((r) => setTimeout(r, 1200)); return (window as any).__spatial.app.angle.source; });
  expect(src).toBe('MANUALLY_CALIBRATED'); // shown to the user as USER_CONFIRMED, never as a sensor reading
  await expect(page.getByTestId('enable-camera')).toBeVisible();
  await page.screenshot({ path: evidence(`consumer-4-camera-${info.project.name}`) });
  // no technical slider anywhere in the consumer flow
  expect(await page.locator('.setup input[type=range], .home input[type=range]').count()).toBe(0);
});

test('spatial diagnostics report: numbers only — no images, landmarks or device ids', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => (window as any).__spatial.report());
  const json = JSON.stringify({ ...r, privacy: undefined }); // the privacy statement itself names what is excluded
  expect(r.build.sha).toBeTruthy();
  for (const k of ['device', 'display', 'hinge', 'camera', 'tracking', 'projection', 'performance']) expect(r[k]).toBeTruthy();
  expect(json).not.toMatch(/data:image|base64|deviceId|landmark/i);
  expect(r.projection.anchors.length).toBeGreaterThan(0);
});

test('every sheet fits the viewport, dock stays on screen, UI can hide and restore', async ({ page }, info) => {
  await boot(page);
  const dock = await page.locator('.dock').boundingBox();
  const vp = page.viewportSize()!;
  expect(dock!.x).toBeGreaterThanOrEqual(0);
  expect(dock!.x + dock!.width).toBeLessThanOrEqual(vp.width);
  expect(dock!.y + dock!.height).toBeLessThanOrEqual(vp.height);
  for (const id of ['scenes', 'motion', 'tracking', 'calibrate', 'settings']) { // developer mode (boot default)
    await page.getByTestId(id).click();
    await page.waitForTimeout(300);
    const box = await page.locator('.sheet').boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width + 0.5);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    await noOverflow(page);
    await page.screenshot({ path: evidence(`sheet-${id}-${info.project.name}`) });
    await page.getByTestId(id).click();
  }
  await page.getByTestId('hide').click();
  await expect(page.locator('.dock')).toHaveCSS('opacity', '0');
  await page.screenshot({ path: evidence(`immersive-${info.project.name}`) });
  await page.getByRole('button', { name: 'Show controls' }).click();
  await expect(page.locator('.dock')).toHaveCSS('opacity', '1');
});
