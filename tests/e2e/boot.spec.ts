import { expect, test } from '@playwright/test';
import { boot, evidence, frameStats } from './helpers';

test('boots, renders real WebGL frames, labels the tracking mode', async ({ page }, info) => {
  const errors = await boot(page);
  await expect(page.getByTestId('mode-chip')).toContainText('STATIC VIEW');
  // dense reference scene: SCENE 00 is pure black by design (one small object)
  await page.evaluate(() => (window as any).__spatial.app.setScene('lab'));
  const s = await frameStats(page);
  expect(s.nonBlack).toBeGreaterThan(20);
  await page.waitForTimeout(800);
  await page.screenshot({ path: evidence(`boot-${info.project.name}`) });
  expect(errors).toEqual([]);
});

test('manifest and service worker are served', async ({ page, request }) => {
  const m = await request.get('manifest.webmanifest');
  expect(m.ok()).toBe(true);
  expect((await m.json()).display).toBe('standalone');
  const sw = await request.get('sw.js');
  const body = await sw.text();
  expect(body).not.toContain('__PRECACHE_MANIFEST__');
  expect(body).toContain('mediapipe/vision_wasm_internal.wasm');
  expect(body).toContain('models/face_landmarker.task');
  await boot(page);
});
