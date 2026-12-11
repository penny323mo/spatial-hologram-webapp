/**
 * Directive 04 WP-03 — physical viewport scale in the running app (Owner: installed fullscreen PWA
 * showed a wrong 「屏幕大小」 warning). Viewports are CSS sizes; screen.width is never used.
 */
import { expect, test, type Page } from '@playwright/test';
import { boot, evidence } from './helpers';

test.skip(({ browserName }) => browserName !== 'chromium', 'viewport arithmetic is engine-independent; one engine is enough');

async function duoAt(page: Page, w: number, h: number) {
  await page.setViewportSize({ width: w, height: h });
  await boot(page);
  await page.evaluate(() => {
    const a = (window as any).__spatial.app;
    a.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true });
    a.resize();
  });
  return page.evaluate(() => {
    const w = (window as any).__spatial;
    const a = w.app;
    const geo = w.setup.state?.checks.find((c: any) => c.id === 'geometry');
    return { scale: a.scale, anchor: a.layout.stageAnchor, upper: a.layout.dual.upper, cam: a.layout.camera.position, geometry: geo?.status ?? null };
  });
}

test('fullscreen 669 and 787 CSS wide (same physical panel): PASS, no warning, identical physical geometry', async ({ page }) => {
  const a = await duoAt(page, 669, 951);
  const b = await duoAt(page, 787, 1119);
  for (const r of [a, b]) {
    expect(r.scale.status).toBe('PASS');
    expect(Math.abs(r.scale.viewportMm.w - 110.93)).toBeLessThan(0.5);
    expect(r.geometry === null || r.geometry === 'PASS').toBe(true);
  }
  const d = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) * 1000;
  expect(d(a.anchor, b.anchor)).toBeLessThan(0.6);
  expect(d(a.cam, b.cam)).toBeLessThan(0.6);
  expect(d(a.upper.pc, b.upper.pc)).toBeLessThan(0.6);
});

test('split view (partial width) → ADJUST + scale step offers 「我已經使用完整內屏」 and a ruler that fits on screen', async ({ page }, info) => {
  const r = await duoAt(page, 400, 1119);
  expect(r.scale.status).toBe('ADJUST');
  await page.evaluate(() => (window as any).__spatial.setup.go('scale'));
  await expect(page.getByTestId('scale-full')).toBeVisible();
  await page.screenshot({ path: evidence(`d04-scale-step-${info.project.name}`) });
  await page.getByTestId('scale-ruler').click();
  const bar = (await page.getByTestId('ruler-bar').boundingBox())!;
  const vp = page.viewportSize()!;
  expect(bar.x).toBeGreaterThanOrEqual(0);
  expect(bar.x + bar.width).toBeLessThanOrEqual(vp.width);
  await page.screenshot({ path: evidence(`d04-ruler-${info.project.name}`) });
  await page.getByTestId('ruler-plus').click();
  await page.getByTestId('ruler-ok').click();
  const after = await page.evaluate(() => (window as any).__spatial.app.scale);
  expect(after.source).toBe('RULER');
  expect(after.status).toBe('PASS');
});

test('「我已經使用完整內屏」 on an unusual aspect → user-confirmed full panel (UNVERIFIED, not a warning loop)', async ({ page }) => {
  await duoAt(page, 600, 1000); // taller than the panel aspect (r > 1.02·R): cannot be inferred
  await page.evaluate(() => (window as any).__spatial.setup.go('scale'));
  await page.getByTestId('scale-full').click();
  const s = await page.evaluate(() => (window as any).__spatial.app.scale);
  expect(s.source).toBe('FULL_PANEL_CONFIRMED');
  expect(s.status).not.toBe('ADJUST');
});
