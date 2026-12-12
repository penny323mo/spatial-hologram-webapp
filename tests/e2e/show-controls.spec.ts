/**
 * Directive 04.2 WP-01 — post-calibration experience for ordinary users (developer mode OFF).
 * Taps are real touch input on both engines.
 */
import { chromium, expect, test, type Page } from '@playwright/test';
import { evidence } from './helpers';

const CONSUMER = { version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false };

/** Directive 06: the 12-control bar below is the DEVELOPER-mode engineering bar (consumers get a 5-control bar) */
async function toShow(page: Page, dev = false) {
  await page.addInitScript((c) => {
    if (!localStorage.getItem('spatial-hologram.calibration')) localStorage.setItem('spatial-hologram.calibration', JSON.stringify(c));
    // count camera opens (re-entry must not stack streams)
    const md = navigator.mediaDevices;
    if (md?.getUserMedia) {
      const orig = md.getUserMedia.bind(md);
      (window as any).__gum = { calls: 0, streams: [] as MediaStream[] };
      md.getUserMedia = async (cs?: MediaStreamConstraints) => {
        (window as any).__gum.calls++;
        const s = await orig(cs);
        (window as any).__gum.streams.push(s);
        return s;
      };
    }
  }, { ...CONSUMER, developerMode: dev });
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  // calibration finished (or 繼續展示): the setup hands over to the show step
  await page.evaluate(() => (window as any).__spatial.setup.go('show'));
  await expect(page.getByTestId(dev ? 'show-bar' : 'consumer-bar')).toBeVisible();
}
/** Directive 06 re-entry: Home → 開始體驗 → builder → 開始展示 */
async function reenter(page: Page) {
  for (const id of ['home-start', 'builder-next', 'builder-next', 'builder-go']) await page.getByTestId(id).click();
}

async function tap(page: Page, id: string) {
  const b = (await page.getByTestId(id).boundingBox())!;
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
}

const IDS = ['show-perform', 'show-pause', 'show-replay', 'show-hide', 'show-exit', 'show-character', 'show-motion', 'show-dance', 'show-scene', 'show-recalibrate', 'show-settings'];

test('after calibration: the character and every consumer control are visible (no auto-hide); targets ≥ 44×44 CSS px', async ({ page }, info) => {
  await toShow(page, true);
  expect(await page.evaluate(() => document.body.classList.contains('ui-hidden'))).toBe(false);
  await expect(page.locator('.dock')).toBeVisible(); // Directive 06: developer mode keeps the engineering dock (consumers: AC-UX-Q4)
  const vp = page.viewportSize()!;
  for (const id of IDS) {
    const b = (await page.getByTestId(id).boundingBox())!;
    expect(b.width, id).toBeGreaterThanOrEqual(44);
    expect(b.height, id).toBeGreaterThanOrEqual(44);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(vp.width + 0.5);
    expect(b.y + b.height).toBeLessThanOrEqual(vp.height + 0.5);
  }
  // no-camera path (模擬模式): the simulation pad must not cover any show control
  await page.evaluate(() => (window as any).__spatial.app.setTrackingMode('MANUAL SIMULATION'));
  const pad = (await page.locator('.simpad').boundingBox())!;
  expect(pad).not.toBeNull();
  for (const id of IDS) {
    const b = (await page.getByTestId(id).boundingBox())!;
    const overlap = b.x < pad.x + pad.width && pad.x < b.x + b.width && b.y < pad.y + pad.height && pad.y < b.y + b.height;
    expect(overlap, `simpad covers ${id}`).toBe(false);
  }
  await page.waitForFunction(() => (window as any).__spatial.app.character.loaded, null, { timeout: 30_000 });
  await page.screenshot({ path: evidence(`d042-show-controls-${info.project.name}`) });
});

test('panels open by touch and stay tappable while the app keeps updating (buttons are never rebuilt)', async ({ page }) => {
  await toShow(page, true);
  const node = await page.getByTestId('show-motion').elementHandle();
  await page.waitForTimeout(600); // ≥ 6 controller ticks
  expect(await node!.evaluate((n) => n.isConnected)).toBe(true);
  for (const [btn, item] of [['show-motion', 'motion-Wave'], ['show-dance', 'motion-DanceFullTurn'], ['show-character', 'character-builtin'], ['show-scene', 'ptest-E']] as const) {
    await tap(page, btn);
    await expect(page.getByTestId(item)).toBeVisible();
    const b = (await page.getByTestId(item).boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(44);
    await tap(page, btn); // close
  }
  await tap(page, 'show-motion');
  await page.waitForFunction(() => (window as any).__spatial.app.character.loaded, null, { timeout: 30_000 });
  await tap(page, 'motion-Reach');
  await expect.poll(() => page.evaluate(() => { const ps = (window as any).__spatial.app.scenes.proof; return `${ps.hero}|${ps.charMotion}|${(window as any).__spatial.app.character.motion}`; })).toBe('dance|Reach|Reach');
});

test('immersive mode: 隱藏介面 hides everything; a tap on empty space or the ≥ 44 px restore button brings it back', async ({ page }) => {
  await toShow(page, true);
  await tap(page, 'show-hide');
  await expect(page.getByTestId('show-bar')).toHaveCSS('opacity', '0');
  const r = (await page.getByTestId('restore-ui').boundingBox())!;
  expect(r.width).toBeGreaterThanOrEqual(44);
  expect(r.height).toBeGreaterThanOrEqual(44);
  await page.touchscreen.tap(30, 200); // empty space (upper display corner, no character)
  await expect(page.getByTestId('show-bar')).toHaveCSS('opacity', '1');
  await tap(page, 'show-hide');
  await tap(page, 'restore-ui');
  await expect(page.getByTestId('show-bar')).toHaveCSS('opacity', '1');
});

test('開始表演 / 暫停 / 繼續 / 重新播放 drive the Signature performance; pause freezes it', async ({ page }) => {
  await toShow(page, true);
  await page.waitForFunction(() => (window as any).__spatial.app.character.loaded, null, { timeout: 30_000 });
  await tap(page, 'show-perform');
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.scenes.proof.perf?.t ?? -1), { timeout: 10_000 }).toBeGreaterThan(0.3);
  await expect(page.getByTestId('show-perform')).toContainText('停止');
  await tap(page, 'show-pause');
  const t1 = await page.evaluate(() => (window as any).__spatial.app.scenes.proof.perf.t);
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.perf.t)).toBe(t1);
  await expect(page.getByTestId('show-pause')).toHaveAttribute('aria-label', '繼續');
  await tap(page, 'show-pause');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.perf.t)).toBeGreaterThan(t1);
  await tap(page, 'show-replay');
  expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.perf.t)).toBeLessThan(0.5);
});

test('退出展示: home, camera tracks stopped, render loop and tracking stopped, calibration kept; re-entry: one loop, one stream', async ({ page, browserName }) => {
  await toShow(page);
  const camOk = await page.evaluate(async () => {
    try {
      await (window as any).__spatial.app.setTrackingMode('LIVE CAMERA');
      return (window as any).__spatial.app.tracking.camera.state === 'active';
    } catch {
      return false;
    }
  });
  const before = await page.evaluate(() => { const a = (window as any).__spatial.app; return { cal: JSON.stringify(a.cal), loops: a.loopStarts }; });
  await tap(page, 'bar-back');
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.setup.step)).toBe('home');
  const ex = await page.evaluate(() => {
    const a = (window as any).__spatial.app;
    const g = (window as any).__gum;
    return { running: a.running, mode: a.tracking.mode, cam: a.tracking.camera.state, live: g ? g.streams.flatMap((s: MediaStream) => s.getTracks()).filter((t: MediaStreamTrack) => t.readyState === 'live').length : 0, cal: JSON.stringify(a.cal), frame: a.frameId };
  });
  expect(ex).toMatchObject({ running: false, mode: 'STATIC VIEW', live: 0 });
  expect(ex.cam).not.toBe('active');
  expect(ex.cal).toBe(before.cal); // the calibration is kept
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as any).__spatial.app.frameId)).toBe(ex.frame); // no per-frame work
  // re-enter
  await reenter(page);
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.running)).toBe(true);
  const re = await page.evaluate(() => ({ loops: (window as any).__spatial.app.loopStarts, f0: (window as any).__spatial.app.frameId }));
  expect(re.loops).toBe(before.loops + 1); // exactly one new loop
  // a second start-show path must not start another loop
  await page.evaluate(() => (window as any).__spatial.app.resume());
  expect(await page.evaluate(() => (window as any).__spatial.app.loopStarts)).toBe(re.loops);
  if (camOk) {
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.tracking.camera.state), { timeout: 15_000 }).toBe('active');
    const live = await page.evaluate(() => (window as any).__gum.streams.flatMap((s: MediaStream) => s.getTracks()).filter((t: MediaStreamTrack) => t.readyState === 'live').length);
    expect(live).toBeLessThanOrEqual(1);
  } else test.info().annotations.push({ type: 'note', description: `${browserName}: no camera device in this environment — stream-count part not exercised` });
});

test('退出展示 with a REAL (fake-device) camera stream: every original track ends; re-entry opens one live stream', async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', 'the fake media device flag is Chromium-only');
  test.setTimeout(120_000);
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 626, height: 860 }, hasTouch: true, permissions: ['camera'], baseURL: info.project.use.baseURL });
    const page = await ctx.newPage();
    await toShow(page);
    await page.evaluate(() => (window as any).__spatial.app.setTrackingMode('LIVE CAMERA'));
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.tracking.camera.state), { timeout: 30_000 }).toBe('active');
    const opened = await page.evaluate(() => (window as any).__gum.streams.flatMap((s: MediaStream) => s.getTracks()).filter((t: MediaStreamTrack) => t.readyState === 'live').length);
    expect(opened).toBeGreaterThanOrEqual(1); // the test really has a live camera track to stop
    await tap(page, 'bar-back');
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.setup.step)).toBe('home');
    const ended = await page.evaluate(() => (window as any).__gum.streams.flatMap((s: MediaStream) => s.getTracks()).map((t: MediaStreamTrack) => t.readyState));
    expect(ended.length).toBeGreaterThanOrEqual(1);
    expect(ended.every((s: string) => s === 'ended')).toBe(true);
    // re-entry through the consumer path and back to the camera
    await reenter(page);
    await page.evaluate(() => (window as any).__spatial.app.setTrackingMode('LIVE CAMERA'));
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.tracking.camera.state), { timeout: 30_000 }).toBe('active');
    const live = await page.evaluate(() => (window as any).__gum.streams.flatMap((s: MediaStream) => s.getTracks()).filter((t: MediaStreamTrack) => t.readyState === 'live').length);
    expect(live).toBe(1);
  } finally {
    await browser.close();
  }
});
