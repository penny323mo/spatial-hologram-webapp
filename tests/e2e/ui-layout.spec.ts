import { expect, test } from '@playwright/test';
import { boot, evidence, noOverflow } from './helpers';

test('consumer first launch: home → device → placement → camera side → hinge (derived recommendation, USER_CONFIRMED) → camera step', async ({ page }, info) => {
  await boot(page, { fresh: true });
  await expect(page.getByTestId('welcome-start')).toBeVisible();
  await page.screenshot({ path: evidence(`consumer-1-home-${info.project.name}`) });
  await page.getByTestId('welcome-start').click();
  await page.screenshot({ path: evidence(`consumer-2-device-${info.project.name}`) });
  await page.getByTestId('choose-duo').click();
  // user confirmed Duo → dual plane is forced even if the viewport looks like a normal phone (RC-01)
  expect(await page.evaluate(() => (window as any).__spatial.app.layout.mode)).toBe('dual');
  await page.getByTestId('placement-done').click();
  // Directive 04: camera side chosen BEFORE any calibration, as seen by the viewer
  await expect(page.getByTestId('side-left')).toBeVisible();
  await page.screenshot({ path: evidence(`consumer-3a-side-${info.project.name}`) });
  await page.getByTestId('side-left').click();
  expect(await page.evaluate(() => (window as any).__spatial.app.layout.cameraMount?.side)).toBe('left');
  // a viewport that is not the full Duo panel (phone / desktop projects) → physical-scale step first
  if (await page.getByTestId('scale-full').isVisible().catch(() => false)) {
    expect(await page.evaluate(() => (window as any).__spatial.app.scale.status)).toBe('ADJUST');
    await page.screenshot({ path: evidence(`consumer-3b-scale-${info.project.name}`) });
    await page.getByTestId('scale-full').click();
  }
  const rec = await page.evaluate(() => (window as any).__spatial.setup.recommendedAngle);
  expect([90, 100, 105, 110, 115, 120, 135]).toContain(rec);
  await page.screenshot({ path: evidence(`consumer-3-hinge-${info.project.name}`) });
  await page.getByTestId(`angle-${rec}`).click();
  // shown to the user as USER_CONFIRMED, never as a sensor reading
  await page.waitForFunction(() => (window as any).__spatial.app.angle.source === 'MANUALLY_CALIBRATED');
  // Directive 04.2A WP-00: a dual display without a measured crease line asks for it next (then camera)
  if (await page.evaluate(() => (window as any).__spatial.setup.step === 'crease')) {
    await expect(page.getByTestId('crease-overlay')).toBeVisible();
    await page.screenshot({ path: evidence(`consumer-3c-crease-${info.project.name}`) });
    await page.getByTestId('crease-ok').click();
  }
  // Directive 06-C: the consumer (normal mode) calibration continues with the quick visual steps — STEP 1 asks for the
  // camera there (the full camera step is the advanced mode)
  await expect(page.getByTestId('vcal-ui')).toBeVisible();
  await expect(page.getByTestId('vc-camera')).toBeVisible();
  await page.screenshot({ path: evidence(`consumer-4-camera-${info.project.name}`) });
  // no technical slider anywhere in the consumer flow
  expect(await page.locator('.setup input[type=range], .home input[type=range]').count()).toBe(0);
});

test('spatial diagnostics report: numbers only — no images, landmarks or device ids', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => (window as any).__spatial.report());
  const json = JSON.stringify({ ...r, privacy: undefined }); // the privacy statement itself names what is excluded
  expect(r.build.sha).toBeTruthy();
  for (const k of ['device', 'display', 'hinge', 'camera', 'tracking', 'projection', 'performance']) expect(r[k]).toBeTruthy();
  expect(json).not.toMatch(/data:image|base64|deviceId|landmark/i);
  expect(r.projection.anchors.length).toBeGreaterThan(0);
});

test('every sheet fits the viewport, dock stays on screen, UI can hide and restore', async ({ page }, info) => {
  await boot(page);
  const dock = await page.locator('.dock').boundingBox();
  const vp = page.viewportSize()!;
  expect(dock!.x).toBeGreaterThanOrEqual(0);
  expect(dock!.x + dock!.width).toBeLessThanOrEqual(vp.width);
  expect(dock!.y + dock!.height).toBeLessThanOrEqual(vp.height);
  for (const id of ['scenes', 'motion', 'tracking', 'calibrate', 'settings']) { // developer mode (boot default)
    await page.getByTestId(id).click();
    await page.waitForTimeout(300);
    const box = await page.locator('.sheet').boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width + 0.5);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    await noOverflow(page);
    await page.screenshot({ path: evidence(`sheet-${id}-${info.project.name}`) });
    await page.getByTestId(id).click();
  }
  await page.getByTestId('hide').click();
  await expect(page.locator('.dock')).toHaveCSS('opacity', '0');
  await page.screenshot({ path: evidence(`immersive-${info.project.name}`) });
  await page.getByRole('button', { name: 'Show controls' }).click();
  await expect(page.locator('.dock')).toHaveCSS('opacity', '1');
});

test('Round-2 N1 regression: camera setup always has an exit (redo + opposite-side confirmation)', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual', cameraSideWhenUp: 'right' });
    w.app.calibration.updateCamera('inner', { axisCalibrated: true, axisPanel: 'upper' }, false);
    // detection said LEFT, user picks RIGHT → needs an explicit confirmation, nothing stored yet
    w.setup.side = { collecting: false, xs: [1], until: 0, inferred: 'left' };
    w.app.calibration.update({ cameraSideWhenUp: 'unknown' });
    w.setup.confirmSide('right');
    const pending = w.setup.pendingOpposite;
    const storedBefore = w.app.cal.cameraSideWhenUp;
    w.setup.confirmSide('right', true);
    const storedAfter = w.app.cal.cameraSideWhenUp;
    w.setup.redoCamera('camera'); // the full camera redo (advanced); normal mode's redo is covered in d06c-calibration
    return { pending, storedBefore, storedAfter, side: w.app.cal.cameraSideWhenUp, axis: w.app.cal.cameraProfiles.inner.axisCalibrated, step: w.setup.step };
  });
  // Directive 04: the camera SIDE is a physical fact chosen up front → kept by 「重新校準」 (changed on
  // the side step); the axis calibration is still invalidated
  expect(r).toEqual({ pending: 'right', storedBefore: 'unknown', storedAfter: 'right', side: 'right', axis: false, step: 'camera' });
});

test('Directive 03: motion-driven calibration → direction check → persisted; old calibration invalidated on reload', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'state machine is engine-independent');
  await boot(page);
  const r = await page.evaluate(() => {
    const w = (window as any).__spatial;
    const s = w.setup;
    const t = w.app.tracking;
    w.app.calibration.update({ cameraSideWhenUp: 'left' });
    s.go('camera'); // measurements run only inside the camera step (D04 acceptance F2)
    s.startAxisTest();
    const out: string[] = [];
    // simulated viewer: un-mirrored stream, rotation 0; viewer LEFT appears on the image RIGHT
    const T: Record<string, number> = { CENTRE: 0, LEFT: -0.15, RETURN_1: 0, RIGHT: 0.15, RETURN_2: 0, VALIDATE: -0.07 };
    let pos = 0, from = 0, target = 0, t0 = 0, st = '';
    const base = 1e7;
    for (let k = 0; k < 2400 && s.axisActive; k++) {
      const ms = k * 33.3;
      const cur = s.axisStatus?.state ?? 'CENTRE';
      if (cur !== st) { st = cur; out.push(cur); from = pos; target = T[cur] ?? 0; t0 = ms + 800; }
      pos = from + (target - from) * Math.min(1, Math.max(0, (ms - t0) / 600));
      const x = 0.62 - pos;
      t.stats.status = 'tracking';
      t.rawFace = { eyeMid: { x, y: 0.45 }, mouth: { x, y: 0.62 }, aspect: 4 / 3, ipd: 0.13, uprightCx: x, t: base + ms, frameTs: base + ms };
      s.tick(base + ms);
      s.tick(base + ms + 5); // a second render tick on the SAME camera frame must be ignored
    }
    const cp = w.app.cal.cameraProfiles[t.identity.role];
    // Directive 04 WP-01/02: DONE → mapping invalidated → RETURN_TO_CENTRE with fresh samples only
    const epochAfterCal = t.epoch;
    const centreState = s.centre?.state;
    const stale = { world: [0.04, 0.3, 0.4], camera: [0, 0, 0.4], uprightCx: 0.62, frameTs: base + 90000, epoch: epochAfterCal - 1 };
    t.rawWorld = stale;
    s.tick(base + 90000);
    const staleRejected = s.centre?.stale ?? 0;
    for (let k = 0; k < 40 && s.centre?.state !== 'DONE'; k++) {
      t.rawWorld = { world: [0.001 * (k % 3), 0.3, 0.4], camera: [0, 0, 0.4], uprightCx: 0.62, frameTs: base + 91000 + k * 33, epoch: t.epoch };
      s.tick(base + 91000 + k * 33);
    }
    const cp2 = w.app.cal.cameraProfiles[t.identity.role];
    return { failure: s.axisStatus.failure, states: out, final: s.axisStatus.state, mirrorX: cp.mirrorX, axis: cp.axisCalibrated, version: cp.axisVersion, dir: cp.directionConfirmed, dups: s.calibrator.duplicates,
      centreState, staleRejected, centreDone: s.centre?.state, centreCal: cp2.centreCalibrated, origin: s.direction?.origin, dirEpoch: s.direction?.epoch, epochNow: t.epoch };
  });
  expect(r.final, String(r.failure)).toBe('DONE');
  expect(r.states).toEqual(['CENTRE', 'LEFT', 'RETURN_1', 'RIGHT', 'RETURN_2', 'VALIDATE']); // loop ends when DONE
  expect(r).toMatchObject({ mirrorX: true, axis: true, version: 3, dir: false });
  expect(r.centreState).toBe('SETTLING');
  expect(r.staleRejected).toBe(1);
  expect(r).toMatchObject({ centreDone: 'DONE', centreCal: true });
  // the direction check uses the centre baseline as its origin, in the post-correction epoch
  expect(Math.abs(r.origin)).toBeLessThan(0.003);
  expect(r.dirEpoch).toBe(r.epochNow);
  expect(r.dups).toBeGreaterThan(100);
  // camera step now shows the direction check; "correct" stays disabled until both sides were seen
  await page.evaluate(async () => {
    const w = (window as any).__spatial;
    // this project has no camera device: present the camera step as "live + face tracked" (UI state only)
    w.app.tracking.mode = 'LIVE CAMERA';
    w.app.tracking.camera.state = 'active';
    w.app.tracking.stats.status = 'tracking';
    w.ui.setHidden(true);
    w.setup.go('camera');
  });
  await expect(page.getByTestId('dir-track')).toBeVisible();
  await expect(page.getByTestId('dir-correct')).toBeDisabled();
  // "reversed" never flips a sign: it restarts the full calibration and invalidates the result
  await page.getByTestId('dir-reversed').click();
  const after = await page.evaluate(() => { const w = (window as any).__spatial; const cp = w.app.cal.cameraProfiles[w.app.tracking.identity.role]; return { active: w.setup.axisActive, axis: cp.axisCalibrated, reports: w.setup.reversedReports }; });
  expect(after).toEqual({ active: true, axis: false, reports: 1 });
  // persisted current-version calibration survives reload; an old (v1-method) one is invalidated
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.setup.axisActive = false;
    w.app.calibration.updateCamera('inner', { axisCalibrated: true, axisVersion: 3, directionConfirmed: true, mirrorX: false }, false);
  });
  await page.reload();
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  expect(await page.evaluate(() => (window as any).__spatial.app.cal.cameraProfiles.inner)).toMatchObject({ axisCalibrated: true, axisVersion: 3, directionConfirmed: true, mirrorX: false });
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('spatial-hologram.calibration')!);
    raw.cameraProfiles.inner.axisVersion = 2; // Directive 03 method (no screen-centre baseline) → invalidated
    localStorage.setItem('spatial-hologram.calibration', JSON.stringify(raw));
  });
  await page.reload();
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  expect(await page.evaluate(() => (window as any).__spatial.app.cal.cameraProfiles.inner)).toMatchObject({ axisCalibrated: false, directionConfirmed: false });
});

test('Directive 03 review M-4: a camera switch mid-calibration aborts the run and saves nothing', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'state machine is engine-independent');
  await boot(page);
  const r = await page.evaluate(() => {
    const w = (window as any).__spatial;
    const s = w.setup;
    const t = w.app.tracking;
    s.startAxisTest();
    const role = t.identity.role;
    const base = 1e7;
    for (let k = 0; k < 30; k++) {
      t.stats.status = 'tracking';
      t.rawFace = { eyeMid: { x: 0.62, y: 0.45 }, mouth: { x: 0.62, y: 0.62 }, aspect: 4 / 3, ipd: 0.13, uprightCx: 0.62, t: base + k * 33, frameTs: base + k * 33 };
      s.tick(base + k * 33);
    }
    const other = role === 'outer' ? 'inner' : 'outer';
    t.identity = { ...t.identity, role: other }; // a different physical camera became active
    s.tick(base + 2000);
    const cps = w.app.cal.cameraProfiles;
    return { state: s.axisStatus.state, failure: s.axisStatus.failure, active: s.axisActive, a: cps[role].axisCalibrated, b: cps[other].axisCalibrated };
  });
  expect(r).toEqual({ state: 'FAILED', failure: '校準途中轉咗鏡頭，結果作廢，請重新開始', active: false, a: false, b: false });
});

test('setup panel keeps the same buttons while nothing visible changes (taps are never swallowed)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'DOM behaviour is engine-independent');
  await boot(page);
  await page.evaluate(() => (window as any).__spatial.setup.go('camera'));
  const btn = page.locator('.setup button').first();
  await expect(btn).toBeVisible();
  const h = await btn.elementHandle();
  // the camera step re-renders every second and on tracking events
  await page.waitForTimeout(2600);
  expect(await h!.evaluate((el) => el.isConnected)).toBe(true);
});
