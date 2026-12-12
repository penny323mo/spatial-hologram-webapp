import { chromium, expect, test, type Page } from '@playwright/test';

/**
 * T1 Phase A (docs/DIRECTIVE_05_SPEC.md § T1): frame cap, paused-idle rendering with parallax kept,
 * page-hidden lifecycle. Rates are read separately: renders (loopStats) · projection updates (eye moved) ·
 * camera sampling (tracking processedFrames). Device heat is NOT measured here (DEVICE_VALIDATION_PENDING).
 */
const CAL = { version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false };

async function toShow(page: Page) {
  await page.addInitScript((cal) => localStorage.setItem('spatial-hologram.calibration', JSON.stringify(cal)), CAL);
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  await page.evaluate(async () => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ foldYCss: 430, foldBasisHCss: 860 });
    for (const r of ['inner', 'outer', 'other']) w.app.calibration.updateCamera(r, { axisCalibrated: true, axisVersion: 3, directionConfirmed: true, centreCalibrated: true, centreBasisWmm: w.app.layout.viewportM.w * 1000 }, false);
    w.setup.go('show');
    await w.app.setTrackingMode('MANUAL SIMULATION');
    w.app.tracking.simAuto = false;
    w.app.tracking.simEye = [0, 0.25, 0.42];
  });
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 60_000 });
}
const renders = (page: Page) => page.evaluate(() => (window as any).__spatial.app.loopStats.renders as number);
/** wait until drawing has stopped (settle window over; a quality change re-draws once more) */
async function settled(page: Page) {
  await expect.poll(async () => { const r = await renders(page); await page.waitForTimeout(1000); return (await renders(page)) - r; }, { timeout: 30_000, intervals: [0] }).toBe(0);
}
async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate((hidden) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

test('T1-1: render FPS never exceeds the target (30 default, 60 option); renders ≤ display frames', async ({ page }) => {
  test.setTimeout(120_000);
  await toShow(page);
  expect(await page.evaluate(() => (window as any).__spatial.app.targetFps)).toBe(30);
  for (const fps of [30, 60] as const) {
    await page.evaluate((f) => (window as any).__spatial.app.setTargetFps(f), fps);
    await page.waitForTimeout(500);
    // renders and display frames counted in the SAME window
    const { n, frames } = await page.evaluate(() => new Promise<{ n: number; frames: number }>((res) => {
      const a = (window as any).__spatial.app;
      let frames = 0;
      let r0 = -1;
      let t0 = 0;
      const f = (t: number) => {
        if (r0 < 0) { r0 = a.loopStats.renders; t0 = t; }
        else frames++;
        if (t - t0 < 2000) requestAnimationFrame(f);
        else res({ n: a.loopStats.renders - r0, frames });
      };
      requestAnimationFrame(f);
    }));
    expect(n).toBeLessThanOrEqual(fps * 2 + 2); // never above the cap (2 s window)
    expect(n).toBeLessThanOrEqual(frames + 1); // never above the display
    expect(n).toBeGreaterThan(0);
  }
  // the choice is remembered on this device
  expect(await page.evaluate(() => localStorage.getItem('spatial-hologram.fps'))).toBe('60');
});

test('T1-6: paused + still viewer → no redraw; a head movement redraws at once with the new projection; animation stays frozen', async ({ page }) => {
  test.setTimeout(120_000);
  await toShow(page);
  await page.getByTestId('show-pause').click();
  await settled(page); // the 2 s settle window after the last change
  const r0 = await renders(page);
  await page.waitForTimeout(2000);
  expect((await renders(page)) - r0).toBe(0); // still → nothing drawn
  const t0 = await page.evaluate(() => (window as any).__spatial.app.sceneTime);
  const p0 = await page.evaluate(() => (window as any).__spatial.app.thermalDiagnostics().history.paused.projectionUpdates as number);
  // the viewer moves: the next frame draws, from the NEW eye (parallax is never frozen)
  await page.evaluate(() => { (window as any).__spatial.app.tracking.simEye = [0.08, 0.25, 0.42]; });
  await page.waitForFunction(() => { const a = (window as any).__spatial.app; return a.snapshot.eye[0] === 0.08; }, null, { timeout: 10_000 });
  expect((await renders(page)) - r0).toBeGreaterThan(0);
  const st = await page.evaluate(() => { const a = (window as any).__spatial.app; return { sceneTime: a.sceneTime, playing: a.playing, proj: a.thermalDiagnostics().history.paused.projectionUpdates as number }; });
  expect(st.playing).toBe(false);
  expect(st.sceneTime).toBe(t0); // character animation stays frozen while paused
  expect(st.proj).toBeGreaterThan(p0); // a projection update was counted (paused state) for the real eye change
  // the same eye re-used is not a new projection update: still again → drawing stops again
  await settled(page);
  const r1 = await renders(page);
  await page.waitForTimeout(1500);
  expect((await renders(page)) - r1).toBe(0);
  // play again → animation and drawing resume
  await page.getByTestId('show-pause').click();
  await page.waitForTimeout(800);
  expect((await renders(page)) - r1).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as any).__spatial.app.sceneTime)).toBeGreaterThan(t0);
});

test('T1-7: page hidden → no rendering; visible → same single loop, no re-calibration, rapid switches leave one loop', async ({ page }) => {
  test.setTimeout(120_000);
  await toShow(page);
  const loops0 = await page.evaluate(() => (window as any).__spatial.app.loopStarts);
  await setHidden(page, true);
  await page.waitForTimeout(300);
  const r0 = await renders(page);
  await page.waitForTimeout(1500);
  expect((await renders(page)) - r0).toBe(0);
  expect(await page.evaluate(() => (window as any).__spatial.app.tracking.hidden)).toBe(true);
  await setHidden(page, false);
  await page.waitForTimeout(800);
  expect((await renders(page)) - r0).toBeGreaterThan(0);
  for (let i = 0; i < 5; i++) {
    await setHidden(page, true);
    await setHidden(page, false);
  }
  await page.waitForTimeout(500);
  const st = await page.evaluate(() => { const w = (window as any).__spatial; return { loops: w.app.loopStarts, running: w.app.running, step: w.setup.step, hidden: w.app.tracking.hidden }; });
  expect(st).toEqual({ loops: loops0, running: true, step: 'show', hidden: false });
});

test('T1-7 camera: hidden → detection stops, track released after 3 s; visible → ONE stream again, detection resumes (synthetic camera)', async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', 'fake media device flag is Chromium-only');
  test.setTimeout(180_000);
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 626, height: 860 }, permissions: ['camera'], baseURL: info.project.use.baseURL });
  const page = await ctx.newPage();
  await toShow(page);
  await page.evaluate(() => (window as any).__spatial.app.setTrackingMode('LIVE CAMERA'));
  await page.waitForFunction(() => ['searching', 'tracking'].includes((window as any).__spatial.app.tracking.stats.status), null, { timeout: 90_000 });
  const cam = () => page.evaluate(() => { const t = (window as any).__spatial.app.tracking; return { tracks: t.camera.liveTracks, state: t.camera.state, frames: t.stats.processedFrames as number, releases: t.camera.releases }; });
  await page.waitForTimeout(1500);
  const before = await cam();
  expect(before.tracks).toBe(1);
  await setHidden(page, true);
  await page.waitForTimeout(500);
  const f0 = (await cam()).frames;
  await page.waitForTimeout(1500);
  expect((await cam()).frames).toBe(f0); // no face detection while hidden
  await page.waitForTimeout(2000); // > 3 s hidden → track released
  expect(await cam()).toMatchObject({ tracks: 0, releases: before.releases + 1 });
  await setHidden(page, false);
  await page.waitForFunction(() => (window as any).__spatial.app.tracking.camera.state === 'active', null, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  const after = await cam();
  expect(after.tracks).toBe(1); // one stream, not two
  expect(after.frames).toBeGreaterThan(f0); // detection resumed
  // quick switches (< 3 s hidden) keep the same stream: no release, still one track
  for (let i = 0; i < 5; i++) {
    await setHidden(page, true);
    await page.waitForTimeout(100);
    await setHidden(page, false);
  }
  await page.waitForTimeout(3500);
  expect(await cam()).toMatchObject({ tracks: 1, releases: after.releases });
  expect(await page.evaluate(() => (window as any).__spatial.setup.step)).toBe('show'); // nothing re-asked
  await browser.close();
});

test('T1-9: diagnostic report carries target / actual FPS, frame time p50 / p95, rates, idle, quality history, camera state', async ({ page }) => {
  await toShow(page);
  await page.waitForTimeout(1500);
  const d = await page.evaluate(() => (window as any).__spatial.app.thermalDiagnostics());
  for (const k of ['targetFps', 'renderFps', 'frameMsMedian', 'frameMsP95', 'renders', 'idleMsTotal', 'projectionUpdateHz', 'cameraSamplingHz', 'trackingTargetHz', 'trackingStatus', 'cameraState', 'qualityLevel', 'qualityHistory']) expect(d).toHaveProperty(k);
  expect(d.targetFps).toBe(30);
});

// ---- T1 Phase A independent review corrections (DIRECTIVE_05_SPEC § T1-A-R01 … R05) ----

test('T1-A-R04: paused + still → instant render FPS / projection-update Hz / tracking Hz read 0 at query time; the query draws nothing', async ({ page }) => {
  test.setTimeout(120_000);
  await toShow(page);
  await page.getByTestId('show-pause').click();
  await settled(page);
  await page.waitForTimeout(1500); // > the 1 s instant window since the last render
  const r0 = await renders(page);
  const d = await page.evaluate(() => (window as any).__spatial.app.thermalDiagnostics());
  const d2 = await page.evaluate(() => (window as any).__spatial.report());
  expect(d).toMatchObject({ renderFps: 0, projectionUpdateHz: 0, cameraSamplingHz: 0 });
  expect((d2 as any).performance.thermal).toMatchObject({ renderFps: 0, projectionUpdateHz: 0 });
  expect(d.history.paused.renders).toBeGreaterThanOrEqual(0); // history kept apart from the instant values
  expect(await renders(page)).toBe(r0); // reading diagnostics never renders
});

test('T1-A-R05: cold start on home → first frame, then the loop stops (no camera); start show → the ONE loop resumes', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript((cal) => localStorage.setItem('spatial-hologram.calibration', JSON.stringify(cal)), CAL);
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.app?.frameId > 0);
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.running), { timeout: 10_000 }).toBe(false);
  const home = await page.evaluate(() => { const w = (window as any).__spatial; return { step: w.setup.step, loops: w.app.loopStarts, f: w.app.frameId, mode: w.app.tracking.mode, cam: w.app.tracking.camera.state }; });
  expect(home).toMatchObject({ step: 'home', mode: 'STATIC VIEW', cam: 'idle' });
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => (window as any).__spatial.app.frameId)).toBe(home.f); // home still → nothing drawn
  await page.evaluate(() => (window as any).__spatial.setup.go('show'));
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.running)).toBe(true);
  await page.waitForTimeout(500);
  const show = await page.evaluate(() => { const a = (window as any).__spatial.app; return { loops: a.loopStarts, f: a.frameId }; });
  expect(show.loops).toBe(home.loops + 1); // exactly one loop
  expect(show.f).toBeGreaterThan(home.f);
});

test('T1-A-R01: settings + export never enter the active-show figures; history per state is in the report', async ({ page }) => {
  test.setTimeout(120_000);
  await toShow(page);
  await page.waitForTimeout(3000);
  await page.getByTestId('show-settings').click(); // the sheet covers the stage from this tap on
  const before = await page.evaluate(() => (window as any).__spatial.app.thermalDiagnostics().history.active);
  await page.waitForTimeout(1500);
  const rep = await page.evaluate(() => (window as any).__spatial.report());
  const h = (rep as any).performance.thermal.history;
  expect(h.current).toBe('covered');
  expect(h.covered.durationS).toBeGreaterThan(1);
  expect(h.active.renders).toBe(before.renders); // nothing from the settings sheet / export
  expect(h.active.durationS).toBeLessThan(before.durationS + 0.2);
  expect(h.active.durationS).toBeGreaterThan(2.5);
  expect(h.home).toHaveProperty('durationS');
  expect(h.background).toHaveProperty('durationS');
  for (const k of ['renderFps', 'frameIntervalMsMedian', 'frameIntervalMsP95', 'trackingHz', 'qualityLevelSeconds']) expect(h.active).toHaveProperty(k);
});

test('T1-A-OBS: idle savings with small tracking noise while paused (diagnostic — recorded, not asserted)', async ({ page }) => {
  test.setTimeout(180_000);
  await toShow(page);
  await page.getByTestId('show-pause').click();
  await settled(page);
  const rows: Record<string, number> = {};
  for (const mm of [0, 0.02, 0.05, 0.1, 0.5]) {
    rows[`${mm}mm`] = await page.evaluate((mm) => new Promise<number>((res) => {
      const a = (window as any).__spatial.app;
      let k = 0;
      // 30 Hz camera-like samples alternating ±mm/2 around a still eye
      const id = setInterval(() => { k++; a.tracking.simEye = [((k % 2 ? 1 : -1) * mm) / 2000, 0.25, 0.42]; }, 1000 / 30);
      setTimeout(() => {
        const r0 = a.loopStats.renders;
        setTimeout(() => { clearInterval(id); res(+((a.loopStats.renders - r0) / 3).toFixed(1)); }, 3000);
      }, 2500);
    }), mm);
    await page.evaluate(() => { (window as any).__spatial.app.tracking.simEye = [0, 0.25, 0.42]; });
    await settled(page);
  }
  const d = await page.evaluate(() => (window as any).__spatial.app.thermalDiagnostics());
  console.log(`T1-JITTER ${test.info().project.name} paused renders/s by alternating noise: ${JSON.stringify(rows)} · paused idleRatio ${d.history.paused.idleRatio} · projHz ${d.history.paused.projectionUpdateHz} · eyeMotion ${JSON.stringify(d.eyeMotion)}`);
  test.info().annotations.push({ type: 'jitter', description: JSON.stringify(rows) });
});

test('T1-A-R08: paused — 0.1 mm once a second → about 1 render / s, each drawn; 一直望住我 easing draws until converged, then stops', async ({ page }) => {
  test.setTimeout(180_000);
  await toShow(page);
  await page.getByTestId('show-pause').click();
  await settled(page);
  // low-frequency micro-motion: one 0.1 mm change per second for 6 s
  const micro = await page.evaluate(() => new Promise<{ perS: number; drawnAll: boolean }>((res) => {
    const a = (window as any).__spatial.app;
    const r0 = a.loopStats.renders;
    let k = 0;
    let drawnAll = true;
    const id = setInterval(() => {
      // the previous change must be on screen by now (it is drawn on the next render frame)
      if (k > 0 && a.snapshot.eye[0] !== a.tracking.simEye[0]) drawnAll = false;
      k++;
      a.tracking.simEye = [k % 2 ? 0.0001 : 0, 0.25, 0.42];
      // status-only app events (service-worker precache / tracking status) arrive meanwhile — not stage changes
      if (k === 2 || k === 4) { a.emit('offline'); a.emit('tracking'); }
      if (k === 7) { clearInterval(id); res({ perS: (a.loopStats.renders - r0) / 6, drawnAll }); }
    }, 1000);
  }));
  test.info().annotations.push({ type: 'micro', description: JSON.stringify(micro) });
  expect(micro.drawnAll).toBe(true);
  expect(micro.perS).toBeLessThanOrEqual(3);
  // 一直望住我 while paused: one eye move → the body turns (wall-clock easing) to the end, then drawing stops
  await page.evaluate(() => { const a = (window as any).__spatial.app; a.tracking.simEye = [0, 0.25, 0.42]; a.scenes.proof.setWatchViewer(true); });
  await settled(page);
  const y0 = await page.evaluate(() => (window as any).__spatial.app.scenes.proof.charHolder.rotation.y);
  const r1 = await renders(page);
  await page.evaluate(() => { (window as any).__spatial.app.tracking.simEye = [0.15, 0.25, 0.42]; });
  await page.waitForTimeout(3000);
  const turned = await page.evaluate(() => (window as any).__spatial.app.scenes.proof.charHolder.rotation.y);
  expect(Math.abs(turned - y0)).toBeGreaterThan(0.1); // the body turned towards the viewer
  expect((await renders(page)) - r1).toBeGreaterThan(10); // drawn through the easing, not one frame
  await settled(page); // converged → drawing stops again
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setWatchViewer(false));
});
