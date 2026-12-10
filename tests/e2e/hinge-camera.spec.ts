import { chromium, expect, test, type Page } from '@playwright/test';
import { boot, evidence, frameStats } from './helpers';
import { writeFileSync, mkdirSync } from 'node:fs';

/**
 * WP-HINGE / WP-UDC browser tests.
 * The P1 tests use a MOCK Capacitor bridge injected by the test harness. This verifies the
 * TypeScript bridge contract, fallback and geometry linkage ONLY — it is NOT evidence that the
 * native UIHinge sensor works on an iPhone Duo (that is DEVICE_VALIDATION_PENDING).
 */
async function installMockNativeHinge(page: Page) {
  await page.addInitScript(() => {
    const listeners: ((e: { angle: number }) => void)[] = [];
    const m: any = { current: 100, fail: false };
    m.emit = (angle: number) => { m.current = angle; listeners.forEach((l) => l({ angle })); };
    (window as any).__mockHinge = m;
    (window as any).Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'ios',
      Plugins: {
        Foldable: {
          // 30 ms bridge round-trip (H1 regression: a slow start must not be failed over)
          getHingeAngle: () => new Promise((res, rej) => setTimeout(() => (m.fail ? rej(new Error('bridge down')) : res({ angle: m.current, status: 'partiallyOpen' })), 30)),
          addListener: async (_ev: string, cb: (e: { angle: number }) => void) => { listeners.push(cb); return { remove: async () => {} }; },
        },
      },
    };
  });
}

const app = (page: Page) => page.evaluate(() => {
  const a = (window as any).__spatial.app;
  return { angle: a.angle?.angleDegrees, source: a.angle?.source, provider: a.angle?.provider, stale: a.angle?.isStale, layoutAngle: a.layout.hingeAngleDeg, upperTopY: a.layout.dual?.upper.pc[1] ?? null, camY: a.layout.camera.position[1] };
});

test.describe('WP-HINGE in the browser', () => {
  test('Safari/web path: P0 and P1 report UNAVAILABLE; auto falls back to FIXED, then MANUAL once set — always labelled', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => (window as any).__spatial.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual' }));
    await page.waitForTimeout(200);
    const table = await page.evaluate(() => (window as any).__spatial.app.hinge.availabilityTable().map((p: any) => [p.id, p.availability.status]));
    expect(Object.fromEntries(table)).toMatchObject({ 'P0-web': 'UNAVAILABLE', 'P1-native': 'UNAVAILABLE', 'P4-fixed': 'AVAILABLE' });
    let s = await app(page);
    expect(s.source).toBe('FIXED_ANGLE');
    await page.getByTestId('calibrate').click();
    await page.getByRole('button', { name: '135°', exact: true }).click();
    await page.waitForTimeout(1200); // includes smooth source blend
    s = await app(page);
    expect(s.source).toBe('MANUALLY_CALIBRATED');
    expect(s.angle).toBeCloseTo(135, 1);
    expect(s.layoutAngle).toBeCloseTo(135, 1);
    await expect(page.getByTestId('hinge-live')).toContainText('MANUALLY_CALIBRATED');
    await page.screenshot({ path: evidence('hinge-manual-panel') });
  });

  test('P1 bridge contract (MOCK): live angle drives planes AND camera pose; NaN/Infinity rejected; stale sensor → visible fallback', async ({ page }) => {
    await installMockNativeHinge(page);
    await boot(page);
    await page.evaluate(() => (window as any).__spatial.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual', hingeMode: 'auto' }));
    await page.waitForFunction(() => (window as any).__spatial.app.angle?.provider === 'P1-native');
    const pts: any[] = [];
    for (const a of [90, 105, 120, 135, 150, 165, 180]) {
      await page.evaluate((a) => (window as any).__mockHinge.emit(a), a);
      // smoothed output must CONVERGE to the sensor value (≤1.5°) — polled, not a fixed sleep
      await page.waitForFunction((a) => Math.abs((window as any).__spatial.app.angle.angleDegrees - a) < 1.5, a, { timeout: 5000 });
      pts.push({ set: a, ...(await app(page)) });
    }
    for (const p of pts) expect(p.source).toBe('DIRECT_SENSOR_READING');
    await page.waitForTimeout(800);
    const settled = await app(page);
    expect(settled.angle).toBeCloseTo(180, 0);
    // geometry linkage: upper display top height and camera height follow the hinge
    // scale-independent: at 90° the upper display stands (top height ≈ its own length), at 180° it lies flat
    const upperLen = await page.evaluate(() => { const u = (window as any).__spatial.app.layout.dual.upper; return Math.hypot(u.pc[0] - u.pa[0], u.pc[1] - u.pa[1], u.pc[2] - u.pa[2]); });
    expect(pts[0].upperTopY).toBeGreaterThan(0.9 * upperLen);
    expect(Math.abs(pts[pts.length - 1].upperTopY)).toBeLessThan(0.1 * upperLen);
    // off-centre lens ≈18 mm from the crease on the upper half: its height ∝ sin(180°−θ)
    expect(pts[0].camY).toBeGreaterThan(pts[pts.length - 1].camY + 0.012);
    expect(Math.abs(pts[pts.length - 1].camY)).toBeLessThan(0.002); // flat (180°): lens at table height
    // invalid samples are rejected, rendering stays finite
    await page.evaluate(() => { const m = (window as any).__mockHinge; m.emit(NaN); m.emit(Infinity); m.emit(-1e9); });
    await page.waitForTimeout(200);
    const after = await app(page);
    expect(Number.isFinite(after.angle)).toBe(true);
    expect((await frameStats(page)).nonBlack).toBeGreaterThan(20);
    // rapid changes: no NaN in camera matrices
    for (let i = 0; i < 40; i++) await page.evaluate((a) => (window as any).__mockHinge.emit(a), 60 + (i % 2) * 110);
    const finite = await page.evaluate(() => [...(window as any).__spatial.app.renderer.cameras.values()].every((c: any) => c.projectionMatrix.elements.every(Number.isFinite)));
    expect(finite).toBe(true);
    // a STILL hinge (no change events, heartbeat only) must NOT be declared failed (H2)
    await page.evaluate(() => (window as any).__mockHinge.emit(150));
    await page.waitForTimeout(4000);
    expect((await app(page)).provider).toBe('P1-native');
    expect((await app(page)).stale).toBe(false);
    // the bridge actually breaks → STALE, then visible fallback to P3/P4
    await page.evaluate(() => { (window as any).__mockHinge.fail = true; });
    await page.waitForTimeout(2000);
    expect((await app(page)).stale).toBe(true);
    await expect(page.locator('.toast.error')).toContainText('Hinge source P1-native failed', { timeout: 6000 });
    // the ACTIVE provider switched; the output may still show the held (STALE) P1 value for HOLD_MS,
    // then blends — so wait for the output to carry the fallback source too
    await page.waitForFunction(() => ['P3-manual', 'P4-fixed'].includes((window as any).__spatial.app.hinge.activeProvider?.id));
    await page.waitForFunction(() => ['P3-manual', 'P4-fixed'].includes((window as any).__spatial.app.angle.provider), null, { timeout: 5000 });
    await page.screenshot({ path: evidence('hinge-p1-mock-fallback') });
  });
});

test.describe('WP-UDC in the browser (synthetic camera — not the iPhone Duo camera)', () => {
  test('device list, actual settings per resolution profile A–D, role assignment switches profiles, framing test, face light', async ({ browserName }, info) => {
    test.skip(browserName !== 'chromium', 'fake media device flag is Chromium-only');
    const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
    const ctx = await browser.newContext({ viewport: { width: 626, height: 860 }, permissions: ['camera'], baseURL: info.project.use.baseURL });
    const page = await ctx.newPage();
    const errors = await boot(page);
    await page.evaluate(() => (window as any).__spatial.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual' }));
    await page.evaluate(() => (window as any).__spatial.app.setTrackingMode('LIVE CAMERA'));
    await page.waitForFunction(() => ['searching', 'tracking'].includes((window as any).__spatial.app.tracking.stats.status), null, { timeout: 60_000 });
    // unidentified on a Duo profile → 'other' profile, flagged
    expect(await page.evaluate(() => (window as any).__spatial.app.tracking.identity)).toMatchObject({ role: 'other', identified: false });
    const results: any[] = [];
    for (const p of ['A', 'B', 'C', 'D']) {
      await page.evaluate(async (p) => { const a = (window as any).__spatial.app; a.calibration.update({ resolutionProfile: p }); await a.tracking.startCamera(); }, p);
      await page.waitForTimeout(2500);
      results.push(await page.evaluate((p) => { const t = (window as any).__spatial.app.tracking; const s = t.camera.settings; return { profile: p, actualW: s.width, actualH: s.height, actualFps: s.frameRate, captureFps: t.stats.captureFps, trackingHz: t.stats.hz, inferenceMs: +t.stats.inferenceMs.toFixed(1), detectionRate: t.stats.detectionRate }; }, p));
    }
    mkdirSync('test-results/evidence', { recursive: true });
    writeFileSync('test-results/evidence/camera-profiles-synthetic.json', JSON.stringify({ note: 'Chromium synthetic camera on CI/dev machine — NOT iPhone Duo data', results }, null, 2));
    expect(results.find((r) => r.profile === 'A').actualW).toBe(320);
    expect(results.find((r) => r.profile === 'C').actualW).toBe(1280);
    // regression: a camera restart must not leave two tracking loops running
    for (const r of results) expect(r.captureFps).toBeLessThanOrEqual(Math.ceil(r.actualFps) + 2);
    // open the tracking sheet: device list + actual settings shown
    await page.getByTestId('tracking').click();
    await expect(page.getByTestId('camera-actual')).toContainText('actual');
    // assign the active camera as INNER → identity + profile switch
    await page.getByRole('button', { name: 'This is inner' }).click();
    await page.waitForFunction(() => (window as any).__spatial.app.tracking.identity.role === 'inner');
    expect(await page.evaluate(() => (window as any).__spatial.app.tracking.identity.identified)).toBe(true);
    // framing integrity test: synthetic stream has no face → must be INCONCLUSIVE (never a fake PASS)
    await page.evaluate(() => (window as any).__spatial.app.tracking.startFramingTest(3000));
    await page.waitForFunction(() => (window as any).__spatial.app.tracking.framing.verdict !== 'RUNNING', null, { timeout: 15_000 });
    expect(await page.evaluate(() => (window as any).__spatial.app.tracking.framing.verdict)).toBe('INCONCLUSIVE');
    // face light + keep-out
    await page.evaluate(() => (window as any).__spatial.app.calibration.update({ faceLight: 'medium', keepOut: 'black' }));
    await page.waitForTimeout(1500);
    expect(Number(await page.locator('.face-light').evaluate((e) => getComputedStyle(e).opacity))).toBeCloseTo(0.5, 1);
    await expect(page.locator('.keep-out')).toBeVisible();
    await page.screenshot({ path: evidence('udc-camera-sheet-synthetic') });
    expect(errors).toEqual([]);
    await browser.close();
  });

  test('diagnostics HINGE / CAMERA / FUSION sections + geometry visualization', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => (window as any).__spatial.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual' }));
    await page.getByTestId('settings').click();
    await page.getByTestId('toggle-diagnostics').click();
    await page.getByTestId('toggle-geometry-viz').click();
    await page.getByTestId('settings').click();
    await page.waitForTimeout(800);
    const text = await page.locator('.diag').innerText();
    for (const k of ['HINGE', 'CAMERA', 'FUSION', 'Angle source', 'Native API', 'Camera world pos', 'Timestamp sync', 'UNAVAILABLE']) expect(text).toContain(k);
    expect(await page.evaluate(() => (window as any).__spatial.app.geometryViz.enabled)).toBe(true);
    await page.screenshot({ path: evidence('diagnostics-hinge-camera-fusion') });
  });
});
