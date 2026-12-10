import { expect, test } from '@playwright/test';
import { boot, evidence, frameStats, waitCharacter } from './helpers';

test('scene switching through the UI, character loads, dance motions switch', async ({ page }, info) => {
  const errors = await boot(page);
  await page.getByTestId('scenes').click();
  await page.getByTestId('scene-dancer').click();
  await waitCharacter(page);
  await page.getByTestId('scenes').click(); // close
  await page.waitForTimeout(1200);
  expect((await frameStats(page)).nonBlack).toBeGreaterThan(50);
  await page.screenshot({ path: evidence(`dancer-${info.project.name}`) });
  await page.getByTestId('motion').click();
  await page.getByRole('button', { name: 'Dance: Wave Arms' }).click();
  expect(await page.evaluate(() => (window as any).__spatial.app.character.motion)).toBe('Dance: Wave Arms');
  await page.getByTestId('motion').click();
  // play / pause is functional
  await page.getByTestId('play').click();
  expect(await page.evaluate(() => (window as any).__spatial.app.playing)).toBe(false);
  await page.getByTestId('play').click();
  // companion
  await page.getByTestId('scenes').click();
  await page.getByTestId('scene-companion').click();
  await page.getByTestId('scenes').click();
  const headFollow = await page.evaluate(() => (window as any).__spatial.app.character.headFollow);
  expect(headFollow).toBe(1);
  // tapping the character triggers a reaction (ray from eye through the display)
  const reacted = await page.evaluate(() => {
    const a = (window as any).__spatial.app;
    for (let y = 10; y < a.viewport.h; y += 10) for (let x = 10; x < a.viewport.w; x += 10) if (a.tap(x, y)) return true;
    return false;
  });
  expect(reacted).toBe(true);
  await page.waitForTimeout(600);
  await page.screenshot({ path: evidence(`companion-${info.project.name}`) });
  expect(errors).toEqual([]);
});

test('model import: corrupt file fails gracefully, valid VRM loads', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => (window as any).__spatial.app.setScene('dancer'));
  await waitCharacter(page);
  await page.getByTestId('settings').click();
  const input = page.locator('input[type=file]');
  await input.setInputFiles({ name: 'broken.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from('not a gltf file at all') });
  await expect(page.locator('.toast.error')).toContainText('Model failed to load');
  expect(await page.evaluate(() => (window as any).__spatial.app.character.info?.name)).toBe('Seed-san'); // previous model kept
  await input.setInputFiles('public/characters/seed-san.vrm');
  await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready');
  expect(await page.evaluate(() => (window as any).__spatial.app.character.info?.kind)).toBe('vrm');
});
