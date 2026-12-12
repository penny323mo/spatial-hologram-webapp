/**
 * Directive 04 WP-09 — screen-centred setup end-to-end in the browser.
 *
 * A simulated viewer (independent physical camera model: lens on the viewer's LEFT, 6 mm inset,
 * 18 mm from the crease, HFOV 62°, non-mirrored 1280×960 stream, hinge 115°) reacts to the on-screen
 * prompts like a person: sits at the SCREEN CENTRE, moves left / right / back, returns to the centre,
 * then checks the direction. Landmarks go through the REAL estimator → fusion → filter → setup via
 * tracking.injectDetection (flagged synthetic → never READY, never reported as real tracking).
 * All taps are real touch input.
 */
import { expect, test, type Page } from '@playwright/test';
import { boot, evidence } from './helpers';

test.skip(({ browserName }) => browserName !== 'chromium', 'timing-heavy simulation: run once (engine-independent logic; touch input covered in setup-hud on both engines)');

async function startSim(page: Page, trueSide: 'left' | 'right') {
  await page.evaluate((trueSide) => {
    const w = (window as any).__spatial;
    const W = 1280, H = 960, IPD = 0.063, HFOV = 62, PANEL_W = 110.93, INSET = 6, FROM_FOLD = 18, HINGE = 115;
    const t = (HINGE * Math.PI) / 180;
    const up = [0, Math.sin(t), Math.cos(t)];
    const out = [0, -Math.cos(t), Math.sin(t)];
    const cam = [(trueSide === 'left' ? -1 : 1) * (PANEL_W / 2 - INSET) / 1000, up[1] * FROM_FOLD / 1000, up[2] * FROM_FOLD / 1000];
    const f = W / 2 / Math.tan((HFOV * Math.PI) / 360);
    const proj = (p: number[]) => {
      const d = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]];
      const X = d[0];
      const Y = d[1] * up[1] + d[2] * up[2];
      const Z = d[1] * out[1] + d[2] * out[2];
      return { x: (W / 2 - (f * X) / Z) / W, y: (H / 2 - (f * Y) / Z) / H };
    };
    const sim = { x: 0, from: 0, target: 0, t0: 0, key: '', log: [] as string[], timer: 0, bias: 0 };
    const targetFor = (): [string, number] => {
      const s = w.setup;
      if (s.axisActive) {
        const st = s.axisStatus?.state ?? 'CENTRE';
        return [st, ({ CENTRE: 0, LEFT: -0.08, RETURN_1: 0, RIGHT: 0.08, RETURN_2: 0, VALIDATE: -0.04 } as Record<string, number>)[st] ?? 0];
      }
      if (s.centre && (s.centre.state === 'SETTLING' || s.centre.state === 'COLLECTING')) return ['RETURN_TO_CENTRE', sim.bias];
      if (s.direction && !s.direction.explored) {
        // explore: left first, then right (a person following the indicator)
        const seenLeft = s.direction.min !== undefined ? s.direction.min < -0.03 : sim.x < -0.05;
        return [seenLeft ? 'DIR_RIGHT' : 'DIR_LEFT', seenLeft ? 0.06 : -0.06];
      }
      return ['HOLD', sim.bias];
    };
    sim.timer = window.setInterval(() => {
      const now = performance.now();
      const [k, tg] = targetFor();
      if (k !== sim.key || tg !== sim.target) {
        sim.key = k;
        sim.log.push(k);
        sim.from = sim.x;
        sim.target = tg;
        sim.t0 = now + 500; // reaction time
      }
      if (k === sim.key && tg !== sim.target) { sim.from = sim.x; sim.target = tg; sim.t0 = now; }
      sim.x = sim.from + (sim.target - sim.from) * Math.min(1, Math.max(0, (now - sim.t0) / 700));
      const eye = [sim.x, 0.26, 0.3];
      const lms = new Array(478).fill(0).map(() => ({ x: 0.5, y: 0.5 }));
      lms[468] = proj([eye[0] + IPD / 2, eye[1], eye[2]]);
      lms[473] = proj([eye[0] - IPD / 2, eye[1], eye[2]]);
      const m = proj([eye[0], eye[1] - 0.07, eye[2] + 0.01]);
      lms[13] = m; lms[14] = m; lms[0] = m;
      w.app.tracking.injectDetection([lms], W, H, now, now);
    }, 33);
    (window as any).__sim = sim;
  }, trueSide);
}

async function toCamera(page: Page) {
  await boot(page, { fresh: true });
  await page.getByTestId('welcome-start').click();
  await page.getByTestId('choose-duo').click();
  await page.getByTestId('placement-done').click();
}

async function afterSide(page: Page) {
  if (await page.getByTestId('scale-full').isVisible().catch(() => false)) await page.getByTestId('scale-full').click();
  await page.getByTestId('angle-115').or(page.locator('.setup .choice-card.suggest')).first().click();
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ hingeAngleDeg: 115, manualAngleSet: true, hingeMode: 'manual' });
    // camera-less CI: present the stream as live (frames come from the simulation only)
    w.app.tracking.mode = 'LIVE CAMERA';
    w.app.tracking.camera.state = 'active';
    w.setup.go('camera');
  });
}

async function tap(page: Page, id: string) {
  await page.getByTestId(id).scrollIntoViewIfNeeded(); // a person scrolls the sheet if needed
  const b = (await page.getByTestId(id).boundingBox())!;
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
}

test('LEFT camera chosen up front → centre target → calibration → RETURN_TO_CENTRE → direction → done', async ({ page }, info) => {
  test.setTimeout(120_000);
  await toCamera(page);
  await expect(page.getByTestId('side-left')).toBeVisible();
  await tap(page, 'side-left');
  await afterSide(page);
  await startSim(page, 'left');
  await expect(page.getByTestId('centre-instruction')).toContainText('鏡頭位於左側，系統會自動補償，毋須移近鏡頭');
  await page.screenshot({ path: evidence(`d04-1-centre-instruction-${info.project.name}`) });
  await tap(page, 'axis-test');
  await expect.poll(() => page.evaluate(() => ((w) => w.app.cal.cameraProfiles[w.app.tracking.identity.role])((window as any).__spatial).axisCalibrated), { timeout: 60_000 }).toBe(true);
  // RETURN_TO_CENTRE is an explicit phase with its own prompt
  await expect(page.getByTestId('centre-prompt').or(page.getByTestId('dir-track'))).toBeVisible();
  await expect.poll(() => page.evaluate(() => ((w) => w.app.cal.cameraProfiles[w.app.tracking.identity.role])((window as any).__spatial).centreCalibrated), { timeout: 20_000 }).toBe(true);
  const c = await page.evaluate(() => { const w = (window as any).__spatial; const cp = w.app.cal.cameraProfiles[w.app.tracking.identity.role]; return { residual: cp.centreResidualMm, corr: cp.xCorrectionMm, mirrorX: cp.mirrorX, rotation: cp.rotation, origin: w.setup.direction?.origin, side: w.app.layout.cameraMount.side, lens: w.app.layout.cameraMount.xM }; });
  // centred viewer measured at the screen centre with the LEFT lens model (no compensation needed)
  expect(Math.abs(c.residual)).toBeLessThan(8);
  expect(Math.abs(c.corr)).toBeLessThan(8);
  expect(c).toMatchObject({ mirrorX: true, rotation: 0, side: 'left' });
  expect(c.lens).toBeLessThan(-0.04);
  expect(Math.abs(c.origin)).toBeLessThan(0.008);
  await expect(page.getByTestId('dir-track')).toBeVisible();
  await expect(page.getByTestId('dir-correct')).toBeEnabled({ timeout: 20_000 });
  await page.screenshot({ path: evidence(`d04-2-direction-explored-${info.project.name}`) });
  await tap(page, 'dir-correct');
  await expect.poll(() => page.evaluate(() => ((w) => w.app.cal.cameraProfiles[w.app.tracking.identity.role])((window as any).__spatial).directionConfirmed)).toBe(true);
  const r = await page.evaluate(() => { const w = (window as any).__spatial; return { log: (window as any).__sim.log, ready: w.setup.state?.ready, synthetic: w.app.tracking.synthetic, rep: w.report() }; });
  expect(r.log).toEqual(expect.arrayContaining(['CENTRE', 'LEFT', 'RIGHT', 'VALIDATE', 'RETURN_TO_CENTRE', 'DIR_LEFT', 'DIR_RIGHT']));
  expect(r.log.indexOf('RETURN_TO_CENTRE')).toBeGreaterThan(r.log.indexOf('VALIDATE'));
  expect(r.synthetic).toBe(true);
  expect(r.ready).not.toBe(true); // simulated input is never READY
  expect(r.rep.camera.centre.calibrated).toBe(true);
  expect(r.rep.camera.side).toMatchObject({ chosen: 'left', effective: 'left', confirmed: true });
  expect(r.rep.tracking.invalidations.length).toBeGreaterThan(0);
  // D04 acceptance F2: fold ▲ after the direction check, then the viewing-position step while the
  // viewer sits 17 mm off-centre → nothing is re-measured or written in the background
  const before = await page.evaluate(() => { const w = (window as any).__spatial; return w.app.cal.cameraProfiles[w.app.tracking.identity.role].xCorrectionMm; });
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    (window as any).__sim.bias = 0.017;
    w.setup.nudgeFold(1);
    w.setup.confirmFold(true);
    w.setup.go('position');
  });
  await page.waitForTimeout(3000);
  const f2c = await page.evaluate(() => { const w = (window as any).__spatial; const cp = w.app.cal.cameraProfiles[w.app.tracking.identity.role]; return { corr: cp.xCorrectionMm, centre: w.setup.centre, dir: w.setup.direction }; });
  expect(f2c).toEqual({ corr: before, centre: null, dir: null });
  // review H-2: compensation skipped / not complete → never READY (persisted flag, survives reload)
  const h2 = await page.evaluate(() => {
    const w = (window as any).__spatial;
    const role = w.app.tracking.identity.role;
    w.app.calibration.updateCamera(role, { centreCalibrated: false }, false);
    const g = w.setup.guidanceInput();
    return g.cameraPosition;
  });
  expect(h2).toBe('ADJUST');
  // review H-1: changing the side after calibration drops the old lateral correction + direction
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.updateCamera(w.app.tracking.identity.role, { centreCalibrated: true, xCorrectionMm: -12 }, false);
    w.setup.confirmSide('right', true);
  });
  const h1 = await page.evaluate(() => { const w = (window as any).__spatial; const cp = w.app.cal.cameraProfiles[w.app.tracking.identity.role]; return { side: w.app.cal.cameraSideWhenUp, corr: cp.xCorrectionMm, centre: cp.centreCalibrated, dir: cp.directionConfirmed, axis: cp.axisCalibrated }; });
  expect(h1).toEqual({ side: 'right', corr: 0, centre: false, dir: false, axis: true });
});

test('wrong side chosen (RIGHT, lens really LEFT) → centre baseline detects it → switch → re-acquired', async ({ page }, info) => {
  test.setTimeout(120_000);
  await toCamera(page);
  await tap(page, 'side-right');
  await afterSide(page);
  await startSim(page, 'left');
  await tap(page, 'axis-test');
  await expect(page.getByTestId('side-mismatch')).toBeVisible({ timeout: 70_000 });
  await expect(page.getByTestId('side-accept')).toContainText('左');
  await page.screenshot({ path: evidence(`d04-3-side-mismatch-${info.project.name}`) });
  // nothing is saved as compensation while the side contradicts the measurement
  expect(await page.evaluate(() => ((w) => w.app.cal.cameraProfiles[w.app.tracking.identity.role])((window as any).__spatial).centreCalibrated)).toBe(false);
  const epochBefore = await page.evaluate(() => (window as any).__spatial.app.tracking.epoch);
  await tap(page, 'side-accept');
  await expect.poll(() => page.evaluate(() => ((w) => w.app.cal.cameraProfiles[w.app.tracking.identity.role])((window as any).__spatial).centreCalibrated), { timeout: 20_000 }).toBe(true);
  const r = await page.evaluate(() => { const w = (window as any).__spatial; const cp = w.app.cal.cameraProfiles[w.app.tracking.identity.role]; return { side: w.app.cal.cameraSideWhenUp, residual: cp.centreResidualMm, epoch: w.app.tracking.epoch }; });
  expect(r.side).toBe('left');
  expect(Math.abs(r.residual)).toBeLessThan(8);
  expect(r.epoch).toBeGreaterThan(epochBefore); // stale samples of the wrong mapping were discarded
});

test('「唔肯定」: side detected automatically from the centre baseline (no calibration needed to choose)', async ({ page }) => {
  test.setTimeout(120_000);
  await toCamera(page);
  await tap(page, 'side-unsure');
  await afterSide(page);
  await startSim(page, 'left');
  await expect(page.getByTestId('centre-instruction')).toContainText('鏡頭位置未確定');
  await tap(page, 'axis-test');
  await expect(page.getByTestId('side-mismatch')).toContainText('偵測到鏡頭喺左側', { timeout: 70_000 });
  await tap(page, 'side-accept');
  await expect.poll(() => page.evaluate(() => ((w) => w.app.cal.cameraProfiles[w.app.tracking.identity.role])((window as any).__spatial).centreCalibrated), { timeout: 20_000 }).toBe(true);
  expect(await page.evaluate(() => (window as any).__spatial.app.cal.cameraSideWhenUp)).toBe('left');
});


test('D04 acceptance F2: global 略過 during the centre measurement stops it — late samples never write a correction', async ({ page }) => {
  test.setTimeout(120_000);
  await toCamera(page);
  await tap(page, 'side-left');
  await afterSide(page);
  await startSim(page, 'left');
  await page.evaluate(() => ((window as any).__sim.bias = 0.012)); // viewer sits 12 mm right of centre
  await tap(page, 'axis-test');
  // freeze the viewer the moment the centre phase starts (deterministic: no race with its completion)
  await page.waitForFunction(() => {
    const w = (window as any).__spatial;
    const c = w.setup.centre;
    if (c && (c.state === 'SETTLING' || c.state === 'COLLECTING')) { clearInterval((window as any).__sim.timer); return true; }
    return false;
  }, null, { timeout: 60_000, polling: 'raf' });
  await page.getByTestId('setup-skip').click();
  expect(await page.evaluate(() => (window as any).__spatial.setup.step)).toBe('builder'); // Directive 06 AC-UX-09
  await startSim(page, 'left'); // the face keeps arriving after the skip…
  await page.evaluate(() => ((window as any).__sim.bias = 0.012));
  await page.waitForTimeout(3000);
  const r = await page.evaluate(() => { const w = (window as any).__spatial; const cp = w.app.cal.cameraProfiles[w.app.tracking.identity.role]; return { corr: cp.xCorrectionMm, centreCal: cp.centreCalibrated, centre: w.setup.centre, setupComplete: w.app.cal.setupComplete }; });
  expect(r).toEqual({ corr: 0, centreCal: false, centre: null, setupComplete: false }); // …and writes nothing
});

test('D04 acceptance F2/F5: global 略過 during fold alignment restores the scene; toolbar 重新校準 really redoes the camera', async ({ page }) => {
  test.setTimeout(60_000);
  await toCamera(page);
  await tap(page, 'side-left');
  await afterSide(page);
  const prev = await page.evaluate(() => { const ps = (window as any).__spatial.app.scenes.proof; const p = { hero: ps.hero, variant: ps.variant }; (window as any).__spatial.setup.beginFoldAlign(); return p; });
  expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.hero)).toBe('geometry');
  await page.getByTestId('setup-skip').click();
  // the fold-alignment column is removed again (variant restored, session ended); Directive 06: 略過 then opens the
  // content builder, which applies the user's own motion choice to the preview (hero) — that is not a leftover
  const after = await page.evaluate(() => { const w = (window as any).__spatial; const ps = w.app.scenes.proof; return { variant: ps.variant, aligning: w.setup.foldAligning, step: w.setup.step }; });
  expect(after).toEqual({ variant: prev.variant, aligning: false, step: 'builder' });
  // everything done → the toolbar entry must not jump to "next" with the old result
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.updateCamera(w.app.tracking.identity.role, { axisCalibrated: true, axisVersion: 3, directionConfirmed: true, centreCalibrated: true, xCorrectionMm: -9, centreBasisWmm: w.app.layout.viewportM.w * 1000 }, false);
    w.ui.setHidden(false);
  });
  await startSim(page, 'left'); // a face in view (the camera step asks for one first)
  // Directive 06: 略過 → builder; 重新校準 lives in Settings (Home → 設定 → 重新校準)
  await page.getByTestId('builder-back').click();
  await page.getByTestId('home-settings').click();
  // Directive 06-C: Settings 進階校準 is the full camera redo (重新校準 = the quick visual steps, d06c-calibration)
  await page.getByTestId('set-advanced').click();
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.setup.step)).toBe('camera');
  // Home released the camera (Directive 06: no camera on still screens); camera-less CI: present the stream as live again
  await page.evaluate(() => { const w = (window as any).__spatial; w.app.tracking.mode = 'LIVE CAMERA'; w.app.tracking.camera.state = 'active'; w.setup.emit(); });
  // §C12 R27: the redo applies to the camera that is live — on the next frame once the stream is (presented as) live
  await expect.poll(() => page.evaluate(() => { const w = (window as any).__spatial; const c = w.app.cal.cameraProfiles[w.app.tracking.identity.role]; return { axis: c.axisCalibrated, dir: c.directionConfirmed, centre: c.centreCalibrated, corr: c.xCorrectionMm }; }), { timeout: 2_000 }).toEqual({ axis: false, dir: false, centre: false, corr: 0 });
  await expect(page.getByTestId('axis-test')).toBeVisible();
  await expect(page.getByTestId('change-side').first()).toBeVisible(); // the side can be re-chosen
});

test('D04 acceptance F1/F3: after a restart an incomplete or stale centre compensation routes to the camera step', async ({ page }) => {
  test.setTimeout(90_000);
  await toCamera(page);
  await tap(page, 'side-left');
  const W = await page.evaluate(() => (window as any).__spatial.app.layout.viewportM.w * 1000);
  const relaunch = async (patch: Record<string, unknown>) => {
    await page.evaluate((patch) => {
      const w = (window as any).__spatial;
      // a valid crease line for this viewport (Directive 04.2A WP-00), so the restart routing under test is
      // only about the centre compensation
      w.app.calibration.update({ setupComplete: true, foldYCss: Math.round(w.app.viewport.h / 2), foldBasisHCss: w.app.viewport.h });
      // the role resolved after a restart can differ before the camera starts: set every profile
      for (const role of ['inner', 'outer', 'other']) w.app.calibration.updateCamera(role, { axisCalibrated: true, axisVersion: 3, directionConfirmed: true, ...patch }, false);
    }, patch);
    await page.reload();
    await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
    // Directive 06: calibrated → 開始體驗 → builder → 開始展示 (viewing-position check); not calibrated → the
    // Home status 未校準 → the calibration (camera step) — never straight to position / READY
    await page.getByTestId('home').waitFor();
    if (await page.getByTestId('home-cal-status').evaluate((e) => e.classList.contains('ok'))) {
      await page.getByTestId('home-start').click();
      await page.getByTestId('builder-next').click();
      await page.getByTestId('builder-next').click();
      await page.getByTestId('builder-go').click();
    } else await page.getByTestId('home-cal-status').click();
    await page.waitForTimeout(500);
    return page.evaluate(() => { const w = (window as any).__spatial; const c = w.app.cal.cameraProfiles[w.app.tracking.identity.role]; return { step: w.setup.step, centre: c.centreCalibrated, corr: c.xCorrectionMm, complete: w.app.cal.setupComplete }; });
  };
  // positive control: complete compensation measured at THIS physical width → viewing position
  expect(await relaunch({ centreCalibrated: true, xCorrectionMm: -12, centreBasisWmm: W })).toMatchObject({ step: 'position', centre: true, corr: -12 });
  // F1: compensation skipped (centreCalibrated false) → the calibration, never straight to position / READY
  // (Directive 06-C: normal mode calibrates with the quick visual steps 'vcal'; advanced mode with 'camera')
  expect(await relaunch({ centreCalibrated: false, xCorrectionMm: 0, centreBasisWmm: null })).toMatchObject({ step: 'vcal', centre: false });
  // F3: measured under another physical width (e.g. an old ruler scale) → stale after the restart
  expect(await relaunch({ centreCalibrated: true, xCorrectionMm: -12, centreBasisWmm: 100.35 })).toMatchObject({ step: 'vcal', centre: false, corr: 0 });
});
