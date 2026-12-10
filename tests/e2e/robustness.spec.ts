import { chromium, expect, test } from '@playwright/test';
import { boot, evidence, frameStats } from './helpers';

test('camera permission denied → explicit error, offers simulation fallback, app keeps running', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'permission denial is deterministic in headless Chromium');
  await boot(page);
  // Headless Chromium denies an ungranted camera prompt.
  await page.evaluate(() => (window as any).__spatial.app.setTrackingMode('LIVE CAMERA'));
  await page.waitForFunction(() => (window as any).__spatial.app.tracking.stats.status === 'error');
  await expect(page.locator('.toast.error')).toBeVisible();
  await page.getByRole('button', { name: 'Use simulation' }).click();
  await expect(page.getByTestId('mode-chip')).toContainText('MANUAL SIMULATION');
  expect((await frameStats(page)).nonBlack).toBeGreaterThan(20);
});

test('LIVE CAMERA pipeline with a synthetic camera: WASM + face model load on-device; no face → "no face" (never fake data)', async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', 'fake media device flag is Chromium-only');
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 626, height: 860 }, permissions: ['camera'], baseURL: info.project.use.baseURL });
  const page = await ctx.newPage();
  const errors = await boot(page);
  const external: string[] = [];
  page.on('request', (r) => { if (!r.url().startsWith('http://localhost:4173/')) external.push(r.url()); });
  await page.evaluate(() => (window as any).__spatial.app.setTrackingMode('LIVE CAMERA'));
  await page.waitForFunction(() => ['searching', 'tracking', 'error'].includes((window as any).__spatial.app.tracking.stats.status), null, { timeout: 60_000 });
  await page.waitForTimeout(2500);
  // UI must not be rebuilt every inference frame while no face is visible
  const emits = await page.evaluate(async () => { let n = 0; const off = (window as any).__spatial.app.on((w: string) => { if (w === 'tracking') n++; }); await new Promise((r) => setTimeout(r, 1500)); off(); return n; });
  expect(emits).toBeLessThan(3);
  const st = await page.evaluate(() => { const t = (window as any).__spatial.app.tracking; return { ...t.stats, ready: t.tracker.ready, mode: t.mode }; });
  expect(st.ready).toBe(true);
  expect(st.status).toBe('searching'); // synthetic pattern contains no face
  // AC-T2: the inference loop actually runs on real frames. Rate targets (≥20/25 Hz) are DEVICE
  // acceptance criteria; CI VMs use software rendering and are not a performance reference.
  expect(st.processedFrames).toBeGreaterThanOrEqual(10);
  await expect(page.getByTestId('mode-chip')).toContainText('no face');
  await page.getByTestId('settings').click();
  await page.getByTestId('toggle-diagnostics').click();
  await page.getByTestId('settings').click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: evidence('live-camera-synthetic-diagnostics') });
  // camera stops mid-session (track 'ended') → explicit error state
  await page.evaluate(() => { const s = (window as any).__spatial.app.tracking.camera.video.srcObject as MediaStream; s.getVideoTracks()[0].dispatchEvent(new Event('ended')); });
  await page.waitForFunction(() => (window as any).__spatial.app.tracking.stats.status === 'error');
  expect(external).toEqual([]); // no third-party requests (privacy)
  expect(errors).toEqual([]);
  await browser.close();
});

test('WebGL context loss is recovered', async ({ page }) => {
  const errors = await boot(page);
  const ok = await page.evaluate(() => (window as any).__spatial.app.renderer.simulateContextLoss(500));
  test.skip(!ok, 'WEBGL_lose_context unavailable');
  await page.waitForFunction(() => (window as any).__spatial.app.renderer.contextLost === true);
  await page.waitForFunction(() => (window as any).__spatial.app.renderer.contextLost === false, null, { timeout: 10_000 });
  await page.waitForTimeout(300);
  expect((await frameStats(page)).nonBlack).toBeGreaterThan(20);
  expect(await page.evaluate(() => (window as any).__spatial.app.renderer.contextLossCount)).toBe(1);
  expect(errors).toEqual([]);
});

test('background → foreground resumes without errors', async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(300);
  expect((await frameStats(page)).nonBlack).toBeGreaterThan(20);
  expect(errors).toEqual([]);
});

test('resize / rotation recomputes the physical layout', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => (window as any).__spatial.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual' }));
  await page.evaluate(() => (window as any).__spatial.app.setScene('lab')); // dense reference scene for pixel checks
  const before = await page.evaluate(() => (window as any).__spatial.app.layout.foldYCss);
  expect(before).not.toBeNull();
  // another PORTRAIT size (e.g. Safari toolbar collapsing) → layout recomputed, still renders
  await page.setViewportSize({ width: 669, height: 951 });
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => (window as any).__spatial.app.layout.foldYCss);
  expect(after).not.toBe(before);
  expect((await frameStats(page)).nonBlack).toBeGreaterThan(20);
  // rotating a Duo to LANDSCAPE is a readiness FAIL by design (fold would be vertical)
  await page.setViewportSize({ width: 951, height: 620 });
  await page.waitForTimeout(300);
  const orient = await page.evaluate(() => { const w = (window as any).__spatial; return w.setup.guidanceInput().orientation; });
  expect(orient).toBe('FAIL');
});

test('calibration persists across reloads and can be reset', async ({ page }) => {
  await boot(page);
  await page.getByTestId('calibrate').click();
  await page.getByRole('button', { name: '135°', exact: true }).click();
  await page.reload();
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  expect(await page.evaluate(() => (window as any).__spatial.app.cal.hingeAngleDeg)).toBe(135);
  await page.evaluate(() => { const w = (window as any).__spatial; w.setup.go('show'); w.ui.setHidden(false); }); // reload shows the home screen
  await page.getByTestId('calibrate').click();
  await page.getByRole('button', { name: 'Restore defaults' }).click();
  expect(await page.evaluate(() => (window as any).__spatial.app.cal.hingeAngleDeg)).toBe(110);
});

test('offline: OFFLINE READY only after full precache, then cold restart offline works (incl. character)', async ({ page, context, browserName }, info) => {
  test.skip(browserName !== 'chromium', 'service-worker offline emulation is reliable in Chromium');
  // stale cache from an "older version" must be invalidated on activation
  await page.goto('./manifest.webmanifest');
  await page.evaluate(async () => { const c = await caches.open('spatial-hologram-OLDVERSION'); await c.put('/x', new Response('old')); });
  await boot(page);
  await expect(page.getByTestId('offline-chip')).toHaveText('OFFLINE READY', { timeout: 60_000 });
  const keys = await page.evaluate(() => caches.keys());
  expect(keys.some((k) => k.includes('OLDVERSION'))).toBe(false);
  expect(keys.filter((k) => k.startsWith('spatial-hologram-'))).toHaveLength(1);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  await page.evaluate(() => (window as any).__spatial.app.setScene('dancer'));
  await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready', null, { timeout: 30_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: evidence(`offline-dancer-${info.project.name}`) });
  await context.setOffline(false);
});
