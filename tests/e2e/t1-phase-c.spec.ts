/**
 * T1 Phase C (DIRECTIVE_05_SPEC § T1 Phase C): quality steps and the settings page never restart the camera;
 * the motion-aware tracking rate is on on the show stage only. Chromium fake camera (a synthetic picture — no
 * face, so the rate goes 30 Hz → 5 Hz searching). Not a device measurement.
 */
import { readFileSync } from 'node:fs';
import { chromium, expect, test, type Page } from '@playwright/test';

const CONSUMER = { version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false };

async function toShow(page: Page, init?: (w: Window) => void) {
  if (init) await page.addInitScript(init);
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

/** R16: a real browser on the timer fallback (rVFC removed), fake camera; the counter can be switched to "stuck at 0" */
test('R16: timer fallback in a real browser — counter stuck at 0 ↔ normal, interleaved in one page: content signature keeps tracking, recovery back to the counter', async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', 'the fake media device flag is Chromium-only');
  test.setTimeout(180_000);
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 626, height: 860 }, hasTouch: true, permissions: ['camera'], baseURL: info.project.use.baseURL });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      delete (HTMLVideoElement.prototype as any).requestVideoFrameCallback;
      const orig = HTMLVideoElement.prototype.getVideoPlaybackQuality;
      (window as any).__stuck = false;
      HTMLVideoElement.prototype.getVideoPlaybackQuality = function (this: HTMLVideoElement) {
        const q = orig.call(this);
        return (window as any).__stuck ? ({ totalVideoFrames: 0, droppedVideoFrames: 0 } as VideoPlaybackQuality) : q;
      };
    });
    await toShow(page);
    await page.evaluate(() => (window as any).__spatial.app.setTrackingMode('LIVE CAMERA'));
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.tracking.camera.state), { timeout: 30_000 }).toBe('active');
    await page.evaluate(() => (window as any).__spatial.setup.go('position')); // fixed 30 Hz (no face → no 5 Hz search)
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.tracking.stats.processedFrames), { timeout: 30_000 }).toBeGreaterThan(0);
    const per = { stuck: 0, normal: 0 };
    const sources: string[] = [];
    for (let round = 0; round < 3; round++)
      for (const mode of ['normal', 'stuck'] as const) {
        await page.evaluate((m) => ((window as any).__stuck = m === 'stuck'), mode);
        await page.waitForTimeout(500); // settle (stall detection / recovery)
        const p0 = await page.evaluate(() => (window as any).__spatial.app.tracking.stats.processedFrames);
        await page.waitForTimeout(2000);
        const r = await page.evaluate(() => { const s = (window as any).__spatial.app.tracking.stats; return { n: s.processedFrames, src: s.frameIdSource }; });
        per[mode] += r.n - p0;
        sources.push(`${mode}:${r.src}`);
      }
    const end = await page.evaluate(() => { const t = (window as any).__spatial.app.tracking; const s = t.stats; return { stalls: s.counterStalls, transitions: s.frameIdTransitions, fallbackFrames: s.fallbackFrames, renderFps: (window as any).__spatial.app.perf.fps, streams: (window as any).__gum.calls, live: t.camera.liveTracks }; });
    const stuckPerS = +(per.stuck / 6).toFixed(1);
    const normalPerS = +(per.normal / 6).toFixed(1);
    console.log(`T1-R16-FALLBACK ${JSON.stringify({ stuckPerS, normalPerS, sources, ...end })}`);
    // the identity follows the counter state: content while stuck, frames again after each recovery
    expect(sources).toEqual(['normal:frames', 'stuck:content', 'normal:frames', 'stuck:content', 'normal:frames', 'stuck:content']);
    expect(end.stalls).toBe(3);
    expect(end.transitions).toBe(5);
    // throughput paired in time with the normal counter (headless software GL starves the timer for both alike);
    // old identity with the stuck counter: ≤ 1 frame in total
    expect(stuckPerS).toBeGreaterThanOrEqual(0.8 * normalPerS);
    expect(stuckPerS).toBeGreaterThanOrEqual(2);
    expect(stuckPerS).toBeLessThanOrEqual(31);
    expect(end.streams).toBe(1);
    expect(end.live).toBe(1);
  } finally {
    await browser.close();
  }
});

test('R17: 「匯出空間診斷報告」 from the consumer settings (developer mode off) carries the tracking-rate / frame-identity fields', async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', 'the fake media device flag is Chromium-only');
  test.setTimeout(120_000);
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 626, height: 860 }, hasTouch: true, permissions: ['camera'], baseURL: info.project.use.baseURL, acceptDownloads: true });
    const page = await ctx.newPage();
    await toShow(page);
    await page.evaluate(() => (window as any).__spatial.app.setTrackingMode('LIVE CAMERA'));
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.tracking.camera.state), { timeout: 30_000 }).toBe('active');
    expect(await page.evaluate(() => (window as any).__spatial.app.cal.developerMode)).toBe(false);
    await page.getByTestId('show-settings').click();
    const dl = page.waitForEvent('download', { timeout: 30_000 });
    await page.getByTestId('export-report').click();
    const file = await (await dl).path();
    const rep = JSON.parse(readFileSync(file, 'utf8'));
    const r = rep.performance.thermal.trackingRate;
    console.log(`T1-R17-REPORT ${JSON.stringify(r)} history ${Object.keys(rep.performance.thermal.history)}`);
    for (const k of ['trackingTargetHz', 'effectiveTrackingHz', 'actualTrackingHz', 'rateState', 'frameIdSource', 'frameIdTransitions', 'counterStalls', 'fallbackFrames', 'lastProcessedFrameAgeMs']) expect(r, k).toHaveProperty(k);
    expect(r.trackingTargetHz).toBe(30);
    expect([30, 5]).toContain(r.effectiveTrackingHz);
    expect(r.actualTrackingHz).toBeGreaterThanOrEqual(0);
    expect(['moving', 'suspect', 'still', 'lost', 'searching']).toContain(r.rateState);
    expect(r.frameIdSource).toBe('rvfc');
    expect(r.lastProcessedFrameAgeMs).toBeGreaterThanOrEqual(0);
    expect(r.lastProcessedFrameAgeMs).toBeLessThan(1500);
    // existing per-lifecycle grouping kept
    for (const k of ['active', 'covered', 'home', 'background']) expect(rep.performance.thermal.history).toHaveProperty(k);
    // privacy: numbers only — no image data, no landmark arrays
    const txt = JSON.stringify(rep);
    expect(txt).not.toMatch(/data:image|"landmarks?"\s*:/i);
  } finally {
    await browser.close();
  }
});
