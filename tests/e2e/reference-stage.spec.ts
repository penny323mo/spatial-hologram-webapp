/**
 * Directive 03 §5/§6 — Reference Stage. Switching backdrop / hero must keep the SAME object,
 * position, eye, calibration, hinge angle and physical scale; dots are real WebGL points.
 * Screenshots are evidence for the Owner (synthetic eye; not device acceptance).
 */
import { expect, test } from '@playwright/test';
import { boot, waitCharacter } from './helpers';

test('backdrops A–D and heroes switch instantly without moving the object, eye or calibration', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium' || info.project.name !== 'duo-chromium', 'one engine for the evidence screenshots');
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 669, height: 951 });
  await boot(page, { stage: 'hero=static&backdrop=hybrid' });
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual', hingeAngleDeg: 115, hingeMode: 'manual', manualAngleSet: true });
    w.ui.setHidden(true);
  });
  await waitCharacter(page);
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter === true);
  const snap = () => page.evaluate(async () => {
    const w = (window as any).__spatial;
    const a = w.app;
    await a.setTrackingMode('MANUAL SIMULATION');
    a.tracking.simAuto = false;
    a.tracking.simEye = [0.04, 0.24, 0.33];
    a.eye = a.tracking.simEye;
    const ps = a.scenes.proof;
    let dots = 0;
    ps.root.traverse((o: any) => { if (o.isPoints && o.visible && o.parent?.visible) dots += o.geometry.getAttribute('position').count; });
    return { pts: JSON.stringify(ps.proofPoints), eye: JSON.stringify(a.eye), cal: JSON.stringify({ ...a.cal }), angle: a.layout.hingeAngleDeg, mm: a.cal.mmPerCssPx, dots };
  });
  const rows: Record<string, any> = {};
  for (const bd of ['surface', 'black', 'world', 'hybrid']) {
    await page.evaluate((bd) => (window as any).__spatial.app.scenes.proof.setBackdrop(bd), bd);
    await page.waitForTimeout(300);
    rows[bd] = await snap();
    await page.screenshot({ path: `test-results/evidence/d03-stage-${bd}-static.png` });
  }
  for (const k of ['black', 'world', 'hybrid']) {
    // same object position to 1 nm (string compare would trip on 1e-17 m float noise from a relayout)
    const a = JSON.parse(rows[k].pts).flat();
    const b = JSON.parse(rows.surface.pts).flat();
    a.forEach((v: number, i: number) => expect(Math.abs(v - b[i]), k).toBeLessThan(1e-9));
    expect(rows[k].eye, k).toBe(rows.surface.eye);
    expect(rows[k].cal, k).toBe(rows.surface.cal);
    expect(rows[k].angle, k).toBe(rows.surface.angle);
    expect(rows[k].mm, k).toBe(rows.surface.mm);
  }
  expect(rows.black.dots).toBe(0);
  for (const k of ['surface', 'world', 'hybrid']) expect(rows[k].dots, k).toBeGreaterThan(500);
  // heroes
  for (const hero of ['dance', 'geometry', 'static']) {
    await page.evaluate((hero) => (window as any).__spatial.app.scenes.proof.setHero(hero), hero);
    await page.waitForTimeout(400);
    const r = await snap();
    expect(r.eye).toBe(rows.surface.eye);
    await page.screenshot({ path: `test-results/evidence/d03-stage-hybrid-${hero}.png` });
  }
  // static hero really is static: nothing in the character moves over time
  const still = await page.evaluate(async () => {
    const ch = (window as any).__spatial.app.character;
    const pose = () => JSON.stringify(ch.vrm.humanoid.getNormalizedPose());
    const p0 = pose();
    await new Promise((r) => setTimeout(r, 1200));
    return { same: p0 === pose(), staticMode: ch.staticMode, lookAtTarget: ch.vrm.lookAt?.target ?? null, headFollow: ch.headFollow };
  });
  expect(still).toEqual({ same: true, staticMode: true, lookAtTarget: null, headFollow: 0 });
});

test('leaving the Reference Stage un-freezes the shared character (review H-1)', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium' || info.project.name !== 'duo-chromium', 'one engine is enough');
  test.setTimeout(120_000);
  await boot(page, { stage: 'hero=static&backdrop=black' });
  await waitCharacter(page);
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter === true);
  expect(await page.evaluate(() => (window as any).__spatial.app.character.staticMode)).toBe(true);
  for (const id of ['dancer', 'companion']) {
    const r = await page.evaluate(async (id) => {
      const a = (window as any).__spatial.app;
      await a.setScene(id);
      const ch = a.character;
      const pose = () => JSON.stringify(ch.vrm.humanoid.getNormalizedPose());
      await new Promise((r) => setTimeout(r, 300));
      const p0 = pose();
      await new Promise((r) => setTimeout(r, 900));
      return { staticMode: ch.staticMode, moved: p0 !== pose() };
    }, id);
    expect(r, id).toEqual({ staticMode: false, moved: true });
  }
});
