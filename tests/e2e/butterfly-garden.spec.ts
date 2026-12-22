/**
 * Directive 04.2A WP-01 — Butterfly Garden in the shared stage (same lights, shadow map, depth buffer).
 */
import { expect, test, type Page } from '@playwright/test';
import { boot } from './helpers';

async function open(page: Page) {
  await boot(page);
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true });
    w.app.relayout();
    w.app.setScene('proof');
    w.app.scenes.proof.setHero('static');
    if (w.app.characterState === 'idle') void w.app.loadCharacter('characters/seed-san.vrm', 'Seed-san');
    w.ui.setHidden(true);
    w.app.scenes.proof.setBackdrop('world');
    w.app.scenes.proof.setGarden(true);
  });
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 30_000 });
}

/** CSS pixel of a world point as seen from the current eye (inverse of app.rayAt) */
const PROJECT = `(P) => {
  const a = window.__spatial.app;
  const E = a.eye;
  const sub = (x, y) => [x[0] - y[0], x[1] - y[1], x[2] - y[2]];
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const cross = (x, y) => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const d = sub(P, E);
  for (const p of a.layout.planes) {
    const u = sub(p.plane.pb, p.plane.pa), v = sub(p.plane.pc, p.plane.pa), n = cross(u, v);
    const den = dot(n, d);
    if (Math.abs(den) < 1e-12) continue;
    const t = dot(n, sub(p.plane.pa, E)) / den;
    if (t <= 0) continue;
    const X = [E[0] + d[0] * t, E[1] + d[1] * t, E[2] + d[2] * t];
    const w = sub(X, p.plane.pa);
    const su = dot(w, u) / dot(u, u), sv = dot(w, v) / dot(v, v);
    if (su < 0 || su > 1 || sv < 0 || sv > 1) continue;
    return [p.rect.x + su * p.rect.w, p.rect.y + (1 - sv) * p.rect.h];
  }
  return null;
}`;

test('flies in depth (behind the fold AND over the lower display), lands, shadow follows; never inside the character', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(() => {
    const ps = (window as any).__spatial.app.scenes.proof;
    const g = ps.garden;
    const f = g.frame;
    const per: { minZ: number; maxZ: number; landed: Set<string>; minCharDist: number; shadowErr: number }[] = [];
    for (let s = 0; s < 3; s++) per.push({ minZ: Infinity, maxZ: -Infinity, landed: new Set(), minCharDist: Infinity, shadowErr: 0 });
    for (let i = 0; i < 90 * 30; i++) {
      ps.update(1 / 30, 0, null);
      const snap = g.snapshot();
      snap.bugs.forEach((b: any, k: number) => {
        const q = per[k];
        q.minZ = Math.min(q.minZ, b.pos[2]);
        q.maxZ = Math.max(q.maxZ, b.pos[2]);
        if (b.mode === 'landed' && b.perch) q.landed.add(b.perch);
        if (b.mode !== 'landed' && b.pos[1] < 1.0) q.minCharDist = Math.min(q.minCharDist, Math.hypot(b.pos[0], b.pos[2]));
        const sh = g.bugs[k].shadow.position;
        q.shadowErr = Math.max(q.shadowErr, Math.hypot(sh.x - b.pos[0], sh.z - b.pos[2]));
      });
    }
    return { foldZ: f.foldZ, nearZ: f.nearZ, per: per.map((q) => ({ ...q, landed: [...q.landed] })) };
  });
  test.info().annotations.push({ type: 'garden-90s', description: JSON.stringify(r) });
  for (const q of r.per) {
    expect(q.minZ).toBeLessThan(r.foldZ - 0.3); // deep behind the fold (over the sunken meadow)
    expect(q.maxZ).toBeGreaterThan(r.foldZ + 0.3); // out over the lower display, toward the viewer
    expect(q.minCharDist).toBeGreaterThan(0.2); // around the character, not through it
    expect(q.shadowErr).toBeLessThan(1e-6); // the ground shadow is always directly under the insect
  }
  expect(r.per.reduce((n, q) => n + q.landed.length, 0)).toBeGreaterThanOrEqual(2);
});

test('occlusion: the same butterfly behind the character is hidden, in front of it visible (shared depth buffer)', async ({ page }) => {
  await open(page);
  // park = the butterfly is moved away but the SAME patch is measured: the baseline of orange-ish pixels
  // that are not the butterfly (e.g. the warm-lit brown belt of the character)
  const pick = async (side: number, park = false) => {
    const xy = await page.evaluate(([side, PROJECT, park]) => {
      const ps = (window as any).__spatial.app.scenes.proof;
      const g = ps.garden;
      const a = (window as any).__spatial.app;
      g.root.updateMatrixWorld(true);
      const E = g.root.worldToLocal(g.root.position.clone().set(...a.eye));
      const C = { x: 0, y: 0.62, z: 0 }; // chest, stage-local U
      const d = [C.x - E.x, C.y - E.y, C.z - E.z];
      const l = Math.hypot(...d);
      const P: [number, number, number] = [C.x + (d[0] / l) * 0.32 * (side as number), C.y + (d[1] / l) * 0.32 * (side as number), C.z + (d[2] / l) * 0.32 * (side as number)];
      // hold the monarch there (wings open, facing the viewer side), others far away
      g.setPerch('hold', P);
      const b = g.bugs[0];
      b.f.mode = 'landed'; b.f.perch = 'hold'; b.f.modeT = -1e9; b.f.yaw = 0; b.f.phase = 0;
      g.bugs.slice(1).forEach((o: any) => { o.f.pos = [g.frame.x1 - 0.1, 1.1, g.frame.backZ + 0.1]; o.f.mode = 'landed'; o.f.perch = null; });
      ps.paused = false;
      g.update(1 / 60);
      b.rig.wings.foreR.rotation.z = b.rig.wings.foreL.rotation.z = 0.1; // spread flat
      b.rig.wings.hindR.rotation.z = b.rig.wings.hindL.rotation.z = 0.1;
      b.rig.root.rotation.set(-1.2, 0, 0); // face the viewer with the wing surface
      ps.paused = true;
      const w = g.root.localToWorld(g.root.position.clone().set(...P));
      if (park) {
        g.setPerch('hold', [g.frame.x1 - 0.1, 1.1, g.frame.backZ + 0.1]);
        ps.paused = false;
        g.update(1 / 60);
        ps.paused = true;
      }
      return (new Function('return ' + PROJECT)())([w.x, w.y, w.z]);
    }, [side, PROJECT, park] as const);
    await page.waitForTimeout(300);
    const buf = await page.screenshot({ clip: { x: xy[0] - 30, y: xy[1] - 30, width: 60, height: 60 } });
    await page.screenshot({ path: test.info().outputPath(`occl-${side}.png`), clip: { x: xy[0] - 60, y: xy[1] - 60, width: 120, height: 120 } });
    return page.evaluate(async (b64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const x = c.getContext('2d')!;
      x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      let orange = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 100 && d[i] - d[i + 2] > 70 && d[i + 1] < d[i] * 0.78) orange++; // monarch orange (lit or shaded)
      return orange / (d.length / 4);
    }, buf.toString('base64'));
  };
  const front = await pick(-1);
  const behind = await pick(1);
  const base = await pick(1, true);
  test.info().annotations.push({ type: 'occlusion', description: JSON.stringify({ front, behind, base }) });
  // the original absolute limits (unchanged) …
  expect(front).toBeGreaterThan(0.05);
  expect(behind).toBeLessThan(0.005);
  // … and the differential form (what the butterfly itself adds over the same patch without it)
  expect(front - base).toBeGreaterThan(0.05);
  expect(behind - base).toBeLessThan(0.005);
  // NEGATIVE CONTROL: break occlusion on purpose (the butterfly ignores the depth buffer and draws last, i.e.
  // it shows through the character). The same differential measurement must then see it — proving the
  // check above would fail if occlusion regressed, and that the baseline does not mask a leak.
  await page.evaluate(() => {
    const b = (window as any).__spatial.app.scenes.proof.garden.bugs[0];
    b.rig.root.traverse((o: any) => {
      if (!o.material) return;
      for (const m of [].concat(o.material) as any[]) { m.userData.dt0 = m.depthTest; m.depthTest = false; m.needsUpdate = true; }
      o.userData.ro0 = o.renderOrder;
      o.renderOrder = 999;
    });
  });
  const leak = await pick(1);
  await page.evaluate(() => {
    const b = (window as any).__spatial.app.scenes.proof.garden.bugs[0];
    b.rig.root.traverse((o: any) => {
      if (!o.material) return;
      for (const m of [].concat(o.material) as any[]) { m.depthTest = m.userData.dt0; m.needsUpdate = true; }
      o.renderOrder = o.userData.ro0;
    });
  });
  test.info().annotations.push({ type: 'occlusion-negative-control', description: JSON.stringify({ leak, base }) });
  expect(leak - base, 'negative control: a butterfly drawn through the character must be detected').toBeGreaterThanOrEqual(0.005);
  expect(leak - base).toBeGreaterThan(0.05); // and clearly, not marginally
});

test('tap on a flying butterfly → it flees upward and later lands on a different perch', async ({ page }) => {
  await open(page);
  // let them settle into flight
  await page.evaluate(() => { const ps = (window as any).__spatial.app.scenes.proof; for (let i = 0; i < 120; i++) ps.update(1 / 30, 0, null); ps.paused = true; });
  const before = await page.evaluate(() => (window as any).__spatial.app.scenes.proof.garden.snapshot().bugs);
  const xy = await page.evaluate(([PROJECT]) => {
    const g = (window as any).__spatial.app.scenes.proof.garden;
    g.root.updateMatrixWorld(true);
    // the butterfly nearest the stage centre that is visible on a display
    const proj = new Function('return ' + PROJECT)();
    for (const b of g.bugs) {
      const w = g.root.localToWorld(g.root.position.clone().set(...b.f.pos));
      const p = proj([w.x, w.y, w.z]);
      if (p) return p;
    }
    return null;
  }, [PROJECT] as const);
  expect(xy).not.toBeNull();
  const consumed = await page.evaluate(([x, y]) => (window as any).__spatial.app.tap(x, y), xy!);
  expect(consumed).toBe(true);
  const r = await page.evaluate(() => {
    const ps = (window as any).__spatial.app.scenes.proof;
    const g = ps.garden;
    const k = g.bugs.findIndex((b: any) => b.f.mode === 'flee');
    const y0 = g.bugs[k].f.pos[1];
    const last = g.bugs[k].f.lastPerch;
    ps.paused = false;
    for (let i = 0; i < 24; i++) ps.update(1 / 30, 0, null);
    const y1 = g.bugs[k].f.pos[1];
    let next = null;
    for (let i = 0; i < 90 * 30 && !next; i++) {
      ps.update(1 / 30, 0, null);
      if (g.bugs[k].f.mode === 'landed') next = g.bugs[k].f.perch;
    }
    return { k, y0, y1, last, next };
  });
  test.info().annotations.push({ type: 'flee', description: JSON.stringify({ before, r }) });
  expect(r.k).toBeGreaterThanOrEqual(0);
  expect(r.y1).toBeGreaterThan(r.y0 + 0.1);
  expect(r.next).not.toBeNull();
  if (r.last) expect(r.next).not.toBe(r.last);
});

test('garden on/off: released when switched off; no growth on relayout; controlled tests switch it off', async ({ page }) => {
  await open(page);
  // a fixed quality: on a slow runner 自動 drops to the level without a shadow map in the middle of the count, which frees
  // its 2 textures (25 → 23, CI runs 2 and 3; measured per level) — not the garden's. 中 keeps the shadow map in the count.
  await page.evaluate(() => (window as any).__spatial.app.setQualityPreference('medium'));
  const count = () => page.evaluate(() => (window as any).__spatial.app.renderer.renderer.info.memory.geometries);
  await page.waitForTimeout(400);
  const g0 = await count();
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => (window as any).__spatial.app.relayout());
    await page.waitForTimeout(150);
  }
  const g1 = await count();
  expect(g1 - g0).toBeLessThanOrEqual(2);
  /** three frames really drawn (what a scene uses is created / released when it is drawn, not after a fixed time) */
  const drawn = async () => { const n = await page.evaluate(() => (window as any).__spatial.app.loopStats.renders as number); await page.waitForFunction((n) => { const a = (window as any).__spatial.app; a.markDirty(); return a.loopStats.renders >= n + 3; }, n); };
  // off → every garden geometry and texture is released (back to the count before it was switched on)
  const mem = () => page.evaluate(() => { const m = (window as any).__spatial.app.renderer.renderer.info.memory; return [m.geometries, m.textures]; });
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setGarden(false));
  await drawn();
  const off = await mem();
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setGarden(true));
  await drawn();
  const on = await mem();
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setGarden(false));
  await drawn();
  const off2 = await mem();
  test.info().annotations.push({ type: 'gpu-memory [geometries, textures]', description: JSON.stringify({ off, on, off2 }) });
  expect(on[0]).toBeGreaterThan(off[0]);
  expect(off2).toEqual(off);
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setGarden(true));
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.applyPerceptualTest('A'));
  expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.gardenActive)).toBe(false);
});

/** PR #7 review item 3: entering the garden from any controlled test A–F ends the test; replay keeps the
 *  garden; the 蝴蝶花園 / 關 buttons show the live state (also from the default hybrid backdrop). */
test('A–F → 蝴蝶花園 → 重新播放: the test is left, the garden stays, buttons show the state', async ({ page }) => {
  test.setTimeout(150_000);
  // the engineering show bar (since Directive 06 only in developer mode)
  await page.addInitScript(() => {
    if (!localStorage.getItem('spatial-hologram.calibration'))
      localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: true }));
  });
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  await page.evaluate(() => { const w = (window as any).__spatial; w.setup.go('show'); w.app.scenes.proof.setBackdrop('hybrid'); });
  await expect(page.getByTestId('show-bar')).toBeVisible();
  for (const t of ['A', 'B', 'C', 'D', 'E', 'F']) {
    await page.evaluate((t) => (window as any).__spatial.app.scenes.proof.applyPerceptualTest(t), t);
    if (!(await page.getByTestId('garden-on').isVisible().catch(() => false))) await page.getByTestId('show-scene').click();
    await page.getByTestId('garden-on').click();
    await expect(page.getByTestId('garden-on')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('garden-off')).toHaveAttribute('aria-pressed', 'false');
    const s = await page.evaluate(() => { const p = (window as any).__spatial.app.scenes.proof; return { test: p.perceptualTest, dotsHidden: p.dotsHidden, garden: p.gardenActive }; });
    expect(s, t).toEqual({ test: null, dotsHidden: false, garden: true });
    await page.getByTestId('show-replay').click();
    expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.gardenActive), `replay after ${t}`).toBe(true);
    if (!(await page.getByTestId('garden-off').isVisible().catch(() => false))) await page.getByTestId('show-scene').click();
    await page.getByTestId('garden-off').click();
    await expect(page.getByTestId('garden-off')).toHaveAttribute('aria-pressed', 'true');
  }
});

/** PR #7 review item 4: a butterfly hidden behind the character cannot take a tap; nearest visible first */
test('tap through the chest: hidden butterfly ignored, the front one (or the character) takes it — any array order', async ({ page }) => {
  await open(page);
  const run = async (layout: ('front' | 'behind' | 'away')[]) =>
    page.evaluate(([layout, PROJECT]) => {
      const a = (window as any).__spatial.app;
      const ps = a.scenes.proof;
      const g = ps.garden;
      ps.paused = true;
      a.character.reaction = null;
      g.root.updateMatrixWorld(true);
      const E = g.root.worldToLocal(g.root.position.clone().set(...a.eye));
      const C = [0, 0.62, 0];
      const d = [C[0] - E.x, C[1] - E.y, C[2] - E.z];
      const l = Math.hypot(d[0], d[1], d[2]);
      const at = (k: number) => [C[0] + (d[0] / l) * k, C[1] + (d[1] / l) * k, C[2] + (d[2] / l) * k];
      (layout as string[]).forEach((w, i) => {
        const b = g.bugs[i].f;
        b.mode = 'landed'; b.perch = null; b.modeT = 0;
        b.pos = w === 'front' ? at(-0.32) : w === 'behind' ? at(0.32) : [g.frame.x1 - 0.1, 1.1, g.frame.backZ + 0.1];
      });
      const w = g.root.localToWorld(g.root.position.clone().set(...C));
      const xy = (new Function('return ' + PROJECT)())([w.x, w.y, w.z]);
      const consumed = a.tap(xy[0], xy[1]);
      return { consumed, fled: g.bugs.map((b: any) => b.f.mode === 'flee'), reacted: !!a.character.reacting };
    }, [layout, PROJECT] as const);
  const onlyBehind = await run(['behind', 'away', 'away']);
  expect(onlyBehind).toEqual({ consumed: true, fled: [false, false, false], reacted: true });
  const behindFirst = await run(['behind', 'front', 'away']);
  expect(behindFirst.fled).toEqual([false, true, false]);
  const frontFirst = await run(['front', 'behind', 'away']);
  expect(frontFirst.fled).toEqual([true, false, false]);
  const onlyFront = await run(['away', 'front', 'away']);
  expect(onlyFront).toMatchObject({ consumed: true, fled: [false, true, false], reacted: false });
});
