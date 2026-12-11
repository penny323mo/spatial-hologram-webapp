import { test, type Page } from '@playwright/test';

/**
 * Perf probe (RECORDED, NOT ASSERTED) — where the show stage spends its frame time on this runner.
 * Same stage as the consumer show (calibrated consumer, character + meadow decor), animation paused.
 * Each value = median of 7 synchronous frames (frame() + 1-pixel readPixels so the GPU work is included).
 * Evidence for classifying CI time-outs (rendering cost vs. the runner's software GL); no limits here.
 */
async function openShow(page: Page) {
  await page.addInitScript(() => localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false })));
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  await page.evaluate(async () => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ foldYCss: 430, foldBasisHCss: 860 });
    for (const r of ['inner', 'outer', 'other']) w.app.calibration.updateCamera(r, { axisCalibrated: true, axisVersion: 3, directionConfirmed: true, centreCalibrated: true, centreBasisWmm: w.app.layout.viewportM.w * 1000 }, false);
    w.setup.go('show');
    await w.app.setTrackingMode('MANUAL SIMULATION');
    w.app.tracking.simAuto = false;
  });
  await page.waitForFunction(() => { const ps = (window as any).__spatial.app.scenes.proof; return ps.showingCharacter && !!ps.garden; }, null, { timeout: 120_000 });
}

test('perf probe: show-stage frame cost by component (recorded, not asserted)', async ({ page }, info) => {
  test.setTimeout(600_000);
  await openShow(page);
  const out = await page.evaluate(async () => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    const r = a.renderer.renderer;
    const gl = r.getContext() as WebGL2RenderingContext;
    const px = new Uint8Array(4);
    a.suspend();
    ps.paused = true;
    const ms = () => {
      const v: number[] = [];
      for (let i = 0; i < 7; i++) {
        const t = performance.now();
        a.frame(performance.now());
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        v.push(performance.now() - t);
      }
      v.sort((x, y) => x - y);
      return Math.round(v[3]);
    };
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const res: Record<string, unknown> = {
      gl: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      buffer: `${gl.drawingBufferWidth}×${gl.drawingBufferHeight}`,
      pixelRatio: r.getPixelRatio(),
      quality: a.perf.current.level,
    };
    ms();
    res.show = ms();
    res.calls = r.info.render.calls;
    res.triangles = r.info.render.triangles;
    const g = ps.garden.root;
    g.visible = false;
    ms();
    res.noDecor = ms();
    g.visible = true;
    const ch = ps.charHolder;
    ch.visible = false;
    ms();
    res.noCharacter = ms();
    ch.visible = true;
    r.shadowMap.enabled = false;
    ps.root.traverse((o: any) => { if (o.material) [].concat(o.material).forEach((m: any) => (m.needsUpdate = true)); });
    ms();
    res.noShadows = ms();
    r.shadowMap.enabled = true;
    ps.root.traverse((o: any) => { if (o.material) [].concat(o.material).forEach((m: any) => (m.needsUpdate = true)); });
    const pr = r.getPixelRatio();
    a.renderer.resize(a.viewport.w, a.viewport.h, 1);
    ms();
    res.pixelRatio1 = ms();
    a.renderer.resize(a.viewport.w, a.viewport.h, pr);
    ms();
    res.showAgain = ms();
    return res;
  });
  console.log(`PERF-PROBE ${info.project.name} ${JSON.stringify(out)}`);
  info.annotations.push({ type: 'perf-probe', description: JSON.stringify(out) });
});
