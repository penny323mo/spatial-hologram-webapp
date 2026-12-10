import { expect, test } from '@playwright/test';
import { boot, evidence, noOverflow } from './helpers';

test('onboarding flow → static view', async ({ page }, info) => {
  await boot(page, { onboarded: false });
  const dlg = page.getByRole('dialog', { name: 'Welcome' });
  await expect(dlg).toBeVisible();
  await page.screenshot({ path: evidence(`onboarding-1-${info.project.name}`) });
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.screenshot({ path: evidence(`onboarding-2-${info.project.name}`) });
  await page.getByRole('button', { name: 'Static view' }).click();
  await page.screenshot({ path: evidence(`onboarding-3-${info.project.name}`) });
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.getByTestId('mode-chip')).toContainText('STATIC VIEW');
});

test('every sheet fits the viewport, dock stays on screen, UI can hide and restore', async ({ page }, info) => {
  await boot(page);
  const dock = await page.locator('.dock').boundingBox();
  const vp = page.viewportSize()!;
  expect(dock!.x).toBeGreaterThanOrEqual(0);
  expect(dock!.x + dock!.width).toBeLessThanOrEqual(vp.width);
  expect(dock!.y + dock!.height).toBeLessThanOrEqual(vp.height);
  for (const id of ['scenes', 'motion', 'tracking', 'calibrate', 'settings']) {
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
