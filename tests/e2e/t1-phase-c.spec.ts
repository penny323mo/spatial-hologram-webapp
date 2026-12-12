/**
 * T1 Phase C (DIRECTIVE_05_SPEC § T1 Phase C): quality steps and the settings page never restart the camera;
 * the motion-aware tracking rate is on on the show stage only. Chromium fake camera (a synthetic picture — no
 * face, so the rate goes 30 Hz → 5 Hz searching). Not a device measurement.
 */
import { chromium, expect, test, type Page } from '@playwright/test';

const CONSUMER = { version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false };

async function toShow(page: Page) {
  await page.addInitScript((c) => {
    localStorage.setItem('spatial-hologram.calibration', JSON.stringify(c));
    const md = navigator.mediaDevices;
    const orig = md.getUserMedia.bind(md);
    (window as any).__gum = { calls: 0, streams: [] as MediaStream[] };
    md.getUserMedia = async (cs?: MediaStreamConstraints) => {
      (window as any).__gum.calls++;
      const s = await orig(cs);
      (window as any).__gum.streams.push(s);
      return s;
    };
  }, CONSUMER);
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  await page.evaluate(() => (window as any).__spatial.setup.go('show'));
  await expect(page.getByTestId('show-bar')).toBeVisible();
}

test('Phase C: quality low / medium / high / auto and the settings page never restart the camera; adaptive rate on the show stage only', async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', 'the fake media device flag is Chromium-only');
  test.setTimeout(120_000);
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 626, height: 860 }, hasTouch: true, permissions: ['camera'], baseURL: info.project.use.baseURL });
    const page = await ctx.newPage();
    await toShow(page);
    await page.evaluate(() => (window as any).__spatial.app.setTrackingMode('LIVE CAMERA'));
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.tracking.camera.state), { timeout: 30_000 }).toBe('active');
    const cam = () => page.evaluate(() => {
      const g = (window as any).__gum;
      const t = (window as any).__spatial.app.tracking;
      return { calls: g.calls, live: g.streams.flatMap((s: MediaStream) => s.getTracks()).filter((k: MediaStreamTrack) => k.readyState === 'live').map((k: MediaStreamTrack) => k.id), state: t.camera.state, adaptive: t.adaptiveRate, rateState: t.stats.rateState, rateHz: t.stats.rateHz, frameIdSource: t.stats.frameIdSource };
    });
    const before = await cam();
    expect(before.live.length).toBe(1);
    expect(before.adaptive).toBe(true);
    const steps: unknown[] = [];
    for (const pref of ['low', 'medium', 'high', 'auto']) {
      await page.evaluate((p) => (window as any).__spatial.app.perf.setPreference(p), pref);
      await page.waitForTimeout(400);
      const now = await cam();
      steps.push({ pref, level: await page.evaluate(() => (window as any).__spatial.app.perf.current.level), ...now });
      expect(now.calls, `quality ${pref}`).toBe(before.calls);
      expect(now.live, `quality ${pref}`).toEqual(before.live);
      expect(now.state).toBe('active');
    }
    await page.getByTestId('show-settings').click();
    await page.waitForTimeout(600);
    const inSettings = await cam();
    await page.evaluate(() => (window as any).__spatial.app.ui?.closeSheet?.());
    await page.waitForTimeout(300);
    expect(inSettings.calls).toBe(before.calls);
    expect(inSettings.live).toEqual(before.live);
    // no face in the fake picture: 30 Hz for 1 s, then 5 Hz searching
    await expect.poll(async () => (await cam()).rateState, { timeout: 10_000 }).toBe('searching');
    const searching = await cam();
    expect(searching.rateHz).toBe(5);
    // back to calibration (position step): fixed 30 Hz
    await page.evaluate(() => (window as any).__spatial.setup.go('position'));
    await page.waitForTimeout(300);
    const setup = await cam();
    expect(setup.adaptive).toBe(false);
    console.log(`T1-PHASE-C-CAMERA ${JSON.stringify({ before, steps, inSettings, searching, setup })}`);
  } finally {
    await browser.close();
  }
});
