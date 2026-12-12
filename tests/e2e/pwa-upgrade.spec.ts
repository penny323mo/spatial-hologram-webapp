/**
 * Directive 04 §12 — installed-PWA upgrade from the PREVIOUS release to this build, through the real
 * service worker (no uninstall, no storage clearing).
 *
 * Fixtures (local; CI has a shallow checkout without the previous commit):
 *   UPGRADE_A = dist of the previous release (de08704), UPGRADE_B = dist of this build.
 * A tiny static server serves A, then B from the same origin + path, like GitHub Pages after deploy.
 */
import { expect, test } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const A = process.env.UPGRADE_A ?? '';
const B = process.env.UPGRADE_B ?? '';
const BASE = '/spatial-hologram-webapp/';
const PORT = 4199;
test.skip(!A || !B || !existsSync(A) || !existsSync(B), 'upgrade fixtures not built (set UPGRADE_A / UPGRADE_B)');
test.skip(({ browserName }) => browserName !== 'chromium', 'service-worker upgrade exercised once');

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.wasm': 'application/wasm', '.vrm': 'application/octet-stream', '.task': 'application/octet-stream', '.binarypb': 'application/octet-stream', '.tflite': 'application/octet-stream' };
let root = A;
let server: Server;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    if (!u.pathname.startsWith(BASE)) return void res.writeHead(404).end();
    let f = normalize(join(root, decodeURIComponent(u.pathname.slice(BASE.length)) || 'index.html'));
    if (!f.startsWith(root)) return void res.writeHead(403).end();
    if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
    if (!existsSync(f)) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(readFileSync(f));
  });
  await new Promise<void>((r) => server.listen(PORT, r));
});
test.afterAll(() => new Promise<void>((r) => (server ? server.close(() => r()) : r())));

test('installed PWA: previous release → this build via the service worker; prefs kept, old calibration explicitly invalidated', async ({ page }) => {
  test.setTimeout(120_000);
  const url = `http://localhost:${PORT}${BASE}`;
  const buildA = JSON.parse(readFileSync(join(A, 'build-info.json'), 'utf8'));
  const buildB = JSON.parse(readFileSync(join(B, 'build-info.json'), 'utf8'));
  root = A;
  await page.goto(url);
  await page.waitForFunction(() => (window as any).__spatial?.app?.offline?.state?.kind === 'ready', null, { timeout: 60_000 });
  expect(await page.evaluate(() => document.documentElement.dataset.build)).toBe(buildA.sha);
  // a user of the previous release: Duo, Directive 03 calibration (method v2), own preferences
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, hingeAngleDeg: 120, manualAngleSet: true, cameraSideWhenUp: 'left', faceLight: 'low' });
    w.app.calibration.updateCamera(w.app.tracking.identity.role, { axisCalibrated: true, axisVersion: 2, directionConfirmed: true, rotation: 0, mirrorX: true }, false);
  });
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('spatial-hologram.calibration')!));
  expect(Object.values(before.cameraProfiles).some((p: any) => p.axisCalibrated && p.axisVersion === 2)).toBe(true);
  // deploy B on the same origin/path; the installed app checks for an update
  root = B;
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
  await page.waitForFunction(() => (window as any).__spatial.app.offline.updateAvailable === true, null, { timeout: 60_000 });
  // the user taps 「Update available — reload」 (same code path)
  await Promise.all([page.waitForEvent('load', { timeout: 60_000 }), page.evaluate(() => (window as any).__spatial.app.offline.applyUpdate())]);
  await page.waitForFunction(() => (window as any).__spatial?.app?.offline?.state?.kind === 'ready', null, { timeout: 60_000 });
  const after = await page.evaluate(() => {
    const w = (window as any).__spatial;
    const c = w.app.cal;
    return { build: document.documentElement.dataset.build, sw: w.app.offline.state.version, invalidated: w.app.calibration.axisInvalidatedByUpgrade, hinge: c.hingeAngleDeg, side: c.cameraSideWhenUp, faceLight: c.faceLight, device: c.deviceProfile, setupComplete: c.setupComplete, anyAxis: Object.values(c.cameraProfiles).some((p: any) => p.axisCalibrated), anyDir: Object.values(c.cameraProfiles).some((p: any) => p.directionConfirmed) };
  });
  expect(after.build).toBe(buildB.sha);
  expect(after.sw).toBe(buildB.version);
  expect(after).toMatchObject({ invalidated: true, hinge: 120, side: 'left', faceLight: 'low', device: 'iphone-duo-inner', setupComplete: true, anyAxis: false, anyDir: false });
  // returning user: told once, sent to the camera step (never a silent HUD failure)
  await page.getByTestId('home-cal-status').click(); // Directive 06: 未校準 status → calibration
  await expect(page.locator('.toast, [role=status]').filter({ hasText: '校準方式已更新' }).first()).toBeVisible();
  expect(await page.evaluate(() => (window as any).__spatial.setup.step)).toBe('camera');
  test.info().annotations.push({ type: 'upgrade', description: `${buildA.sha.slice(0, 7)} (${buildA.version}) → ${buildB.sha} (${buildB.version})` });
});
