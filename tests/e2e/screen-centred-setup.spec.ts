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
    const sim = { x: 0, from: 0, target: 0, t0: 0, key: '', log: [] as string[], timer: 0 };
    const targetFor = (): [string, number] => {
      const s = w.setup;
      if (s.axisActive) {
        const st = s.axisStatus?.state ?? 'CENTRE';
        return [st, ({ CENTRE: 0, LEFT: -0.08, RETURN_1: 0, RIGHT: 0.08, RETURN_2: 0, VALIDATE: -0.04 } as Record<string, number>)[st] ?? 0];
      }
      if (s.centre && (s.centre.state === 'SETTLING' || s.centre.state === 'COLLECTING')) return ['RETURN_TO_CENTRE', 0];
      if (s.direction && !s.direction.explored) {
        // explore: left first, then right (a person following the indicator)
        const seenLeft = s.direction.min !== undefined ? s.direction.min < -0.03 : sim.x < -0.05;
        return [seenLeft ? 'DIR_RIGHT' : 'DIR_LEFT', seenLeft ? 0.06 : -0.06];
      }
      return ['HOLD', 0];
    };
    sim.timer = window.setInterval(() => {
      const now = performance.now();
      const [k, tg] = targetFor();
      if (k !== sim.key) {
        sim.key = k;
        sim.log.push(k);
        sim.from = sim.x;
        sim.target = tg;
        sim.t0 = now + 500; // reaction time
      }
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
  await page.getByTestId('start-show').click();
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
