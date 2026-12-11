/**
 * Directive 04 WP-06/07/08 — 立體感測試 scene, stage A/B switches, real depth occlusion.
 * Pixel evidence comes from the WebGL drawing buffer (not the scene graph alone).
 */
import { expect, test, type Page } from '@playwright/test';
import { boot, evidence } from './helpers';

async function toDepth(page: Page) {
  await boot(page);
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    // dual-plane Duo layout on every engine (WebKit's desktop UA is otherwise recognised as single-plane)
    w.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true });
    w.app.relayout();
    w.app.setScene('depth');
    const d = w.app.scenes.depth;
    d.setHero('geometry'); // deterministic silhouette (the licensed VRM is covered by reference-stage)
    d.setBackdrop('black');
    d.setDepthTest('sphere');
    d.paused = true;
    w.ui.setHidden(true);
  });
}

/** pixel at the projection of a world point on the plane that contains it; with / without the sphere */
async function sphereVisibility(page: Page, phase: number) {
  return page.evaluate((phase) => {
    const w = (window as any).__spatial;
    const a = w.app;
    const d = a.scenes.depth;
    d.setSpherePhase(phase);
    const p = d.sphereWorld as number[];
    const gl = a.renderer.renderer.getContext() as WebGL2RenderingContext;
    const ratio = gl.drawingBufferWidth / a.viewport.w;
    const sample = () => {
      a.renderer.render(a.scene, a.layout, a.eye, a.viewport.h, {});
      const out: number[][] = [];
      for (const pl of a.layout.planes) {
        const cam = a.renderer.cameras.get(pl.id);
        const v = [p[0], p[1], p[2], 1];
        const mul = (m: number[], x: number[]) => [0, 1, 2, 3].map((r) => m[r] * x[0] + m[4 + r] * x[1] + m[8 + r] * x[2] + m[12 + r] * x[3]);
        const c = mul(cam.projectionMatrix.elements, mul(cam.matrixWorldInverse.elements, v));
        const nx = c[0] / c[3], ny = c[1] / c[3];
        if (Math.abs(nx) > 0.95 || Math.abs(ny) > 0.95) continue;
        const cssX = pl.rect.x + ((nx + 1) / 2) * pl.rect.w;
        const cssY = pl.rect.y + ((1 - ny) / 2) * pl.rect.h;
        const px = new Uint8Array(4);
        gl.readPixels(Math.round(cssX * ratio), Math.round(gl.drawingBufferHeight - cssY * ratio), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        out.push([...px]);
      }
      return out;
    };
    const withS = sample();
    d.tests.visible = false;
    const without = sample();
    d.tests.visible = true;
    const diff = withS.map((c, i) => Math.abs(c[0] - without[i][0]) + Math.abs(c[1] - without[i][1]) + Math.abs(c[2] - without[i][2]));
    return { p, diff };
  }, phase);
}

/** evidence screenshot of ONE known sphere phase: animation paused, phase set, two presented frames
 *  awaited, and the phase re-checked after the capture (no stale / advanced frame) */
async function shotAt(page: Page, t: number, name: string) {
  const want = await page.evaluate(async (t) => {
    const d = (window as any).__spatial.app.scenes.depth;
    d.paused = true;
    d.setSpherePhase(t);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return [...d.sphereWorld];
  }, t);
  await page.screenshot({ path: evidence(name) });
  const got = await page.evaluate(() => [...(window as any).__spatial.app.scenes.depth.sphereWorld]);
  expect(Math.hypot(got[0] - want[0], got[1] - want[1], got[2] - want[2])).toBeLessThan(1e-9);
}

test('立體感測試: the sphere is a WORLD object — occluded behind the character, visible in front (real depth buffer)', async ({ page }, info) => {
  await toDepth(page);
  // find the path phases: most-behind (z min) and most-towards-the-viewer (z max) in stage coordinates
  const ph = await page.evaluate(() => {
    const a = (window as any).__spatial.app;
    const d = a.scenes.depth;
    const anchor = a.layout.stageAnchor;
    let back = { t: 0, z: Infinity }, front = { t: 0, z: -Infinity }, low = { t: 0, y: Infinity };
    for (let t = 0; t < 1; t += 0.005) {
      d.setSpherePhase(t);
      const p = d.sphereWorld;
      const z = p[2] - anchor[2];
      if (z < back.z && Math.abs(p[0] - anchor[0]) < 0.01) back = { t, z };
      if (z > front.z) front = { t, z };
      if (p[1] < low.y) low = { t, y: p[1] };
    }
    return { back, front, low };
  });
  expect(ph.back.z).toBeLessThan(0); // passes BEHIND the character
  expect(ph.front.z).toBeGreaterThan(0); // and towards the viewer
  const behind = await sphereVisibility(page, ph.back.t);
  const inFront = await sphereVisibility(page, ph.front.t);
  expect(inFront.diff.length).toBeGreaterThan(0);
  expect(Math.max(...inFront.diff)).toBeGreaterThan(60); // the sphere is drawn where it projects
  expect(behind.diff.length).toBeGreaterThan(0);
  expect(Math.max(...behind.diff)).toBeLessThan(25); // hidden by the character: depth test, not draw order
  await shotAt(page, ph.back.t, `d04-depth-sphere-behind-${info.project.name}`);
  await shotAt(page, ph.front.t, `d04-depth-sphere-front-${info.project.name}`);
  // the contact shadow responds to the sphere height (darker + smaller when close to the display)
  const blob = await page.evaluate((ph) => {
    const d = (window as any).__spatial.app.scenes.depth;
    const op = (t: number) => {
      d.setSpherePhase(t);
      const b = d.blobs[3];
      return { op: b.material.opacity, s: b.scale.x, vis: b.visible };
    };
    return { low: op(ph.low.t), high: op(ph.front.t) };
  }, ph);
  expect(blob.low.vis).toBe(true);
  expect(blob.low.op).toBeGreaterThan(blob.high.op);
  expect(blob.low.s).toBeLessThan(blob.high.s);
  await shotAt(page, ph.low.t, `d04-depth-sphere-low-${info.project.name}`);
});

test('pause freezes only the animation: head tracking / projection keep updating; no auto-rotating camera', async ({ page }) => {
  await toDepth(page);
  // deterministic: drive the scene update and the render directly (CI software GL runs very few
  // animation frames per second, so wall-clock waits are not a valid measure)
  const r = await page.evaluate(() => {
    const w = (window as any).__spatial;
    const a = w.app;
    const d = a.scenes.depth;
    a.playing = false; // stop the app loop from advancing the scene concurrently
    d.paused = false;
    const p0 = [...d.sphereWorld];
    d.update(0.6);
    const p1 = [...d.sphereWorld];
    d.paused = true;
    const p2 = [...d.sphereWorld];
    const render = (eye: number[]) => {
      a.renderer.render(a.scene, a.layout, eye, a.viewport.h, {});
      return [...a.renderer.cameras.get('upper').projectionMatrix.elements];
    };
    const m0 = render([0, 0.26, 0.3]);
    d.update(0.6); // time passes while paused…
    const m1 = render([0.05, 0.26, 0.3]); // …and the viewer moves
    const p3 = [...d.sphereWorld];
    return { moved: Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]), still: Math.hypot(p3[0] - p2[0], p3[1] - p2[1], p3[2] - p2[2]), matrixChanged: m0.some((v: number, i: number) => Math.abs(v - m1[i]) > 1e-9) };
  });
  expect(r.moved).toBeGreaterThan(0.001);
  expect(r.still).toBe(0);
  expect(r.matrixChanged).toBe(true); // projection still follows the head
  test.info().annotations.push({ type: 'pause', description: JSON.stringify(r) });
});

test('A/B switches change visibility only: eye, layout, stage anchor and calibration are identical', async ({ page }, info) => {
  await toDepth(page);
  const snap = () => page.evaluate(() => {
    const a = (window as any).__spatial.app;
    return JSON.stringify({ eye: a.eye, anchor: a.layout.stageAnchor, planes: a.layout.planes.map((p: any) => [p.plane.pa, p.plane.pb, p.plane.pc]), cam: a.layout.camera.position, cal: a.cal.cameraProfiles, scale: a.scale.mmPerCssPx });
  });
  // baseline only once start-up has settled (the eye moves from the boot default to the session eye;
  // slow CI WebKit can still be mid-way) — two identical snapshots 500 ms apart
  let base = await snap();
  await expect.poll(async () => {
    await page.waitForTimeout(500);
    const next = await snap();
    const same = next === base;
    base = next;
    return same;
  }, { timeout: 15_000 }).toBe(true);
  await page.evaluate(() => (window as any).__spatial.ui.setHidden(false));
  await page.getByTestId('scenes').click();
  for (const id of ['stage-pedestal', 'stage-rings', 'shadows-false', 'shadows-true', 'depthrefs-false', 'depthrefs-true', 'depthtests-rod', 'depthtests-cube', 'depthtests-three', 'depthtests-sphere', 'backdrop-surface', 'backdrop-hybrid', 'backdrop-world']) {
    await page.getByTestId(id).click();
    expect(await snap(), id).toBe(base);
  }
  await page.getByTestId('viewpoint-left').click();
  await expect(page.getByTestId('mono-note')).toContainText('單眼模式只供比較');
  await page.screenshot({ path: evidence(`d04-ab-switches-${info.project.name}`) });
  await page.getByTestId('viewpoint-centre').click();
  await expect(page.getByTestId('mono-note')).toHaveCount(0);
});

test('thin glow rings actually render (lower-display pixels), pedestal stage is the A/B alternative', async ({ page }, info) => {
  await toDepth(page);
  const lit = (style: string) => page.evaluate((style) => {
    const a = (window as any).__spatial.app;
    const d = a.scenes.depth;
    d.setStageStyle(style);
    d.setShadows(false);
    d.setDepthRefs(false);
    d.setBackdrop('black');
    d.setDepthTest('rod'); // keep the stage centre clear of the character
    d.tests.visible = false;
    a.renderer.render(a.scene, a.layout, a.eye, a.viewport.h, {});
    const gl = a.renderer.renderer.getContext() as WebGL2RenderingContext;
    const lo = a.layout.planes.find((p: any) => p.id === 'lower').rect;
    const ratio = gl.drawingBufferWidth / a.viewport.w;
    const x0 = Math.round(lo.x * ratio), y0 = Math.round(gl.drawingBufferHeight - (lo.y + lo.h) * ratio);
    const w = Math.round(lo.w * ratio), h = Math.round(lo.h * ratio);
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let blueish = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i + 2] > 120 && px[i + 2] >= px[i]) blueish++;
    d.tests.visible = true;
    return blueish;
  }, style);
  const rings = await lit('rings');
  await page.screenshot({ path: evidence(`d04-stage-rings-${info.project.name}`) });
  const ped = await lit('pedestal');
  await page.screenshot({ path: evidence(`d04-stage-pedestal-${info.project.name}`) });
  expect(rings).toBeGreaterThan(200);
  test.info().annotations.push({ type: 'ring pixels', description: `rings ${rings} vs pedestal ${ped}` });
});
