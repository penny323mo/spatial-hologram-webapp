import { expect, test, type Page } from '@playwright/test';

/**
 * T1 Phase B (docs/DIRECTIVE_05_SPEC.md § T1 Phase B): the quality ladder really changes the show stage's load
 * (grass LOD, shadow-map tiers, resolution) and the character's foot contact shadow survives every tier on the
 * REAL character-on-meadow stage. Device heat is not measured here (DEVICE_VALIDATION_PENDING).
 */
// the frame-cost comparison is CPU-bound on software GL: never run it beside this file's other heavy test
test.describe.configure({ mode: 'serial' });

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
  await page.waitForFunction(() => { const ps = (window as any).__spatial.app.scenes.proof; return ps.showingCharacter && !!ps.garden; }, null, { timeout: 120_000 });
  // one still pose, loop stopped: every measurement is a synchronous frame
  await page.evaluate(() => { const w = (window as any).__spatial; w.app.togglePlay(); w.app.suspend(); w.ui.setHidden(true); });
}

/** set a ladder level (manual preference = the same path as 設定 高 / 中 / 低) */
const setLevel = (page: Page, level: number) => page.evaluate((level) => {
  const a = (window as any).__spatial.app;
  a.perf.preference = 'manual';
  (a.perf as any).setLevel(level, performance.now(), `test level ${level}`);
  a.frame(performance.now());
  return a.perf.current.level;
}, level);

test('T1-3: levels 7 → 4 → 1 really lower the show-stage load (triangles both engines; frame cost on software GL)', async ({ page, browserName }, info) => {
  test.setTimeout(600_000);
  await toShow(page);
  const rows: Record<string, any> = {};
  const times: Record<number, number[]> = { 7: [], 4: [], 1: [] };
  // levels measured INTERLEAVED (7, 4, 1) × 3 rounds → median: a parallel test loads every level alike
  for (let round = 0; round < 3; round++) {
    for (const level of [7, 4, 1]) {
      expect(await setLevel(page, level)).toBe(level);
      const r = await page.evaluate((round) => {
        const a = (window as any).__spatial.app;
        const r = a.renderer.renderer;
        const gl = r.getContext() as WebGL2RenderingContext;
        const px = new Uint8Array(4);
        a.frame(performance.now());
        let tris = 0;
        let calls = 0;
        if (round === 0) {
          r.info.autoReset = false;
          r.info.reset();
          a.frame(performance.now()); // both planes + the shadow pass, counted together
          tris = r.info.render.triangles;
          calls = r.info.render.calls;
          r.info.autoReset = true;
        }
        const v: number[] = [];
        for (let i = 0; i < 7; i++) {
          const t = performance.now();
          a.frame(performance.now());
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // wait for the GPU work
          v.push(performance.now() - t);
        }
        v.sort((x, y) => x - y);
        const ps = a.scenes.proof;
        return { tris, calls, ms: v[3], grass: ps.garden.grassDrawn, shadowMap: r.shadowMap.enabled ? ps.key.shadow.mapSize.x : 'blob', buffer: `${gl.drawingBufferWidth}×${gl.drawingBufferHeight}` };
      }, round);
      times[level].push(r.ms);
      if (round === 0) rows[level] = r;
    }
  }
  for (const level of [7, 4, 1]) rows[level].ms = +[...times[level]].sort((x, y) => x - y)[1].toFixed(1);
  info.annotations.push({ type: 'ladder', description: JSON.stringify(rows) });
  console.log(`T1-QUALITY ${info.project.name} ${JSON.stringify(rows)}`);
  expect(rows[7].grass).toBe(2800);
  expect(rows[4]).toMatchObject({ grass: 700, shadowMap: 1024 });
  expect(rows[1]).toMatchObject({ grass: 700, shadowMap: 'blob' });
  expect(rows[4].tris).toBeLessThan(rows[7].tris);
  expect(rows[1].tris).toBeLessThan(rows[4].tris);
  if (browserName === 'chromium') {
    // software GL: frame time is the rendering load (CPU-bound proxy). Apple-GPU webkit frames are recorded only.
    expect(rows[4].ms).toBeLessThan(rows[7].ms);
    expect(rows[1].ms).toBeLessThan(rows[4].ms);
    expect(rows[1].ms).toBeLessThanOrEqual(rows[7].ms * 0.5);
  }
});

test('T1-5: the character foot contact shadow on the REAL meadow stage survives every tier (2048 / 1024 / 512 / blob)', async ({ page }, info) => {
  test.setTimeout(600_000);
  await toShow(page);
  const tiers: [number, string][] = [[7, '2048'], [4, '1024'], [3, '512'], [2, 'blob']];
  const out: Record<string, { on: number; off: number }> = {};
  for (const [level, name] of tiers) {
    await setLevel(page, level);
    const m = await page.evaluate(() => {
      const a = (window as any).__spatial.app;
      const ps = a.scenes.proof;
      const vrm = a.character.vrm;
      const gl = a.renderer.renderer.getContext() as WebGL2RenderingContext;
      const ratio = gl.drawingBufferWidth / a.viewport.w;
      const pl = a.layout.planes.find((p: any) => p.id === 'lower');
      const cam = a.renderer.cameras.get('lower');
      const U = ps.unit;
      // ground ring around each foot (stage-local), just outside the foot's own footprint
      const pts: any[] = [];
      for (const bone of ['leftFoot', 'rightFoot']) {
        const v = vrm.humanoid.getRawBoneNode(bone).getWorldPosition(ps.stage.position.clone());
        ps.stage.worldToLocal(v);
        for (let k = 0; k < 12; k++) {
          const t = (k / 12) * Math.PI * 2;
          pts.push(ps.stage.localToWorld(v.clone().set(v.x + Math.cos(t) * U * 0.09, 0.0006 + ps.pedH, v.z + Math.sin(t) * U * 0.09)));
        }
      }
      const mean = () => {
        a.frame(performance.now());
        let sum = 0;
        const px = new Uint8Array(4);
        for (const p of pts) {
          const q = p.clone().applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
          gl.readPixels(Math.round((pl.rect.x + ((q.x + 1) / 2) * pl.rect.w) * ratio), Math.round(gl.drawingBufferHeight - (pl.rect.y + ((1 - q.y) / 2) * pl.rect.h) * ratio), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          sum += 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2];
        }
        return sum / pts.length;
      };
      // ON: the character casts (shadow map) + its mesh contact shadows, but is not drawn itself (nothing in
      // front of the ground ring); OFF: no character, no contact shadows
      const mats: any[] = [];
      ps.charHolder.traverse((o: any) => { if (o.material) for (const mt of [].concat(o.material)) mats.push([mt, mt.colorWrite, mt.depthWrite]); });
      mats.forEach(([mt]) => { mt.colorWrite = false; mt.depthWrite = false; });
      const on = mean();
      mats.forEach(([mt, c, d]) => { mt.colorWrite = c; mt.depthWrite = d; });
      ps.charHolder.visible = false;
      const blobs = ps.blobGroup.visible;
      ps.blobGroup.visible = false;
      const origUpdate = ps.update;
      ps.update = function (...x: any[]) { const r = origUpdate.apply(this, x); this.blobGroup.visible = false; this.charHolder.visible = false; return r; };
      const off = mean();
      delete ps.update; // back to the prototype method
      ps.charHolder.visible = true;
      ps.blobGroup.visible = blobs;
      a.frame(performance.now());
      return { on: +on.toFixed(2), off: +off.toFixed(2) };
    });
    out[name] = m;
    await info.attach(`tier-${name}`, { body: await page.screenshot(), contentType: 'image/png' });
  }
  info.annotations.push({ type: 'contact', description: JSON.stringify(out) });
  console.log(`T1-CONTACT ${info.project.name} ${JSON.stringify(out)}`);
  for (const [, name] of tiers) expect(out[name].on, `tier ${name}`).toBeLessThan(out[name].off - 4);
});
