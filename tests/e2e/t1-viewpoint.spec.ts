import { expect, test } from '@playwright/test';

/**
 * T1-R09 rendered check (DIRECTIVE_05_SPEC § T1 "R09 – R12"): the real renderer draws both displays for the
 * RENDER eye while the virtual observer looks from the TRUE eye. Render-eye errors = the lateral lags the unit
 * model measured for the old and the new filter (camera 30 fps, render 60 Hz). Few viewpoints only.
 */
// worst lateral render-eye lag (mm) from tests/unit/viewpoint-dynamics (old → new)
const LAG = { '100 mm/s': { old: 14.7, now: 7.1 }, '200 mm/s': { old: 28.2, now: 10.9 }, 'reversal 150 mm/s': { old: 20.5, now: 11.6 } };

test('T1-R09: moving viewer, rendered — old vs new filter lag at centre and ±100 mm (both directions)', async ({ page }, info) => {
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 669, height: 951 });
  await page.addInitScript(() => localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left' })));
  await page.goto('./?hero=geometry&backdrop=black');
  await page.waitForFunction(() => (window as any).__spatial);
  await page.evaluate(() => { const a = (window as any).__spatial.app; a.homeIdle = false; a.resume(); });
  await page.waitForTimeout(500);
  const run = (eye: number[], errMm: number) => page.evaluate(async ({ eye, errMm }) => {
    const r = await (window as any).__spatial.observer().then((o: any) => o.run({ eye, angleDeg: 110, size: 384, opts: { eyeErr: [errMm / 1000, 0, 0] } }));
    return { iou: r.iou, top: r.topErrPx, bottom: r.bottomErrPx, deg: r.centroidErrDeg };
  }, { eye, errMm });
  const rows: any[] = [];
  for (const x of [-0.1, 0, 0.1]) {
    const eye = [x, 0.25, 0.42];
    const still = await run(eye, 0);
    rows.push({ x: x * 1000, case: 'still', ...still });
    expect(still.iou, `still @ ${x * 1000} mm`).toBeGreaterThanOrEqual(0.95);
    for (const [name, l] of Object.entries(LAG))
      for (const dir of [1, -1]) {
        // moving in +dir: the render eye trails behind (−dir × lag)
        const o = await run(eye, -dir * l.old);
        const n = await run(eye, -dir * l.now);
        rows.push({ x: x * 1000, case: `${name} ${dir > 0 ? '→' : '←'}`, old: o, now: n });
        expect(n.iou, `${name} ${dir} @ ${x * 1000}`).toBeGreaterThan(o.iou);
        expect(n.top + n.bottom).toBeLessThanOrEqual(o.top + o.bottom);
      }
  }
  console.log(`T1-R09-RENDER ${info.project.name} ${JSON.stringify(rows)}`);
  info.annotations.push({ type: 'r09-render', description: JSON.stringify(rows) });
});
