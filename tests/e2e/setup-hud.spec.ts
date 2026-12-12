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
    w.setup.purpose = 'show'; // Directive 06: the viewing-position check on the way into the show (繼續展示)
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

test('real touch taps: 查看問題 toggles the problem list; rapid double tap leaves it in a consistent state', async ({ page }) => {
  await boot(page);
  await toPosition(page);
  const btn = page.getByTestId('hud-problems');
  const b = (await btn.boundingBox())!;
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.getByTestId('hud-problem-list')).toBeVisible();
  await expect(page.getByTestId('hud-problem-list')).toContainText(/檢查/);
  // two rapid taps (no wait) while guidance updates keep arriving → net state unchanged, buttons alive
  await page.evaluate(() => (window as any).__spatial.setup.emit());
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.getByTestId('hud-problem-list')).toBeVisible();
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.getByTestId('hud-problem-list')).toBeHidden();
});

test('low frame rate (main thread busy) + delayed touch: 繼續展示 still works; 匯出 starts a local report', async ({ page }) => {
  await boot(page);
  await toPosition(page);
  // ~8 fps: block the main thread 110 ms out of every 125 ms
  await page.evaluate(() => {
    (window as any).__busy = setInterval(() => { const t = performance.now(); while (performance.now() - t < 110) { /* busy */ } }, 125);
  });
  const ex = (await page.getByTestId('hud-export').boundingBox())!;
  await page.touchscreen.tap(ex.x + ex.width / 2, ex.y + ex.height / 2);
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.recorder.active)).toBe(true);
  for (const id of ['hud-continue', 'hud-recalibrate', 'hud-problems', 'hud-export']) {
    const bb = (await page.getByTestId(id).boundingBox())!;
    expect(Math.min(bb.width, bb.height), id).toBeGreaterThanOrEqual(44);
  }
  const c = (await page.getByTestId('hud-continue').boundingBox())!;
  await page.waitForTimeout(700);
  await page.touchscreen.tap(c.x + c.width / 2, c.y + c.height / 2);
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.setup.step)).toBe('show');
  await page.evaluate(() => clearInterval((window as any).__busy));
  expect(await page.evaluate(() => (window as any).__spatial.app.cal.setupComplete)).toBe(false);
});

test('every setup step has a persistent exit: footer 略過 from a failed calibration never saves success', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ setupComplete: false, deviceConfirmed: true, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', cameraSideWhenUp: 'left' });
    w.app.tracking.mode = 'LIVE CAMERA';
    w.app.tracking.camera.state = 'active';
    w.app.tracking.stats.status = 'tracking';
    w.setup.axisStatus = { state: 'FAILED', failure: '測試：校正失敗', prompt: '', progress: 0, hint: null };
    w.setup.go('camera');
  });
  await expect(page.getByTestId('axis-failed')).toBeVisible();
  const skip = page.getByTestId('setup-skip');
  const before = await skip.elementHandle();
  for (let i = 0; i < 6; i++) await page.evaluate(() => (window as any).__spatial.setup.emit());
  await page.waitForTimeout(1100); // includes the 1 s camera-step refresh
  expect(await before!.evaluate((el) => el.isConnected)).toBe(true);
  const bb = (await skip.boundingBox())!;
  expect(bb.height).toBeGreaterThanOrEqual(44);
  // pinned footer: fully inside the viewport even when the step content scrolls (Owner: skip unusable)
  const vp = page.viewportSize()!;
  expect(bb.y + bb.height).toBeLessThanOrEqual(vp.height);
  expect(bb.y).toBeGreaterThanOrEqual(0);
  await page.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2);
  // Directive 06 AC-UX-09: skip → the content builder in simulation, never straight into the show
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.setup.step)).toBe('builder');
  const r = await page.evaluate(() => { const w = (window as any).__spatial; const cp = w.app.cal.cameraProfiles[w.app.tracking.identity.role]; return { done: w.app.cal.setupComplete, axis: cp.axisCalibrated, dir: cp.directionConfirmed }; });
  expect(r).toEqual({ done: false, axis: false, dir: false });
});

test('show-mode hint is dismissible by tap and never covers the dock controls', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.tracking.mode = 'LIVE CAMERA';
    w.setup.state = { ...(w.setup.state ?? {}), ready: false, instruction: '請稍微向後坐', checks: [] };
    w.setupUi.offSince = performance.now() - 5000;
    w.setupUi.render();
  });
  const hint = page.locator('.show-hint.on');
  await expect(hint).toBeVisible();
  const hb = (await hint.boundingBox())!;
  const db = (await page.locator('.dock').boundingBox())!;
  expect(hb.y + hb.height).toBeLessThanOrEqual(db.y); // strictly above the dock
  await hint.tap();
  await expect(page.locator('.show-hint.on')).toHaveCount(0);
  // the same instruction is not shown again right away
  await page.evaluate(() => { const w = (window as any).__spatial; w.setupUi.offSince = performance.now() - 5000; w.setupUi.render(); });
  await expect(page.locator('.show-hint.on')).toHaveCount(0);
});
