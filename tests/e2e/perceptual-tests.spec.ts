/**
 * Directive 04.2 WP-04 / WP-06 — controlled perceptual tests A–F (only the declared variable
 * changes) and the spatial dot matrix (layers, relative parallax, occlusion, surface fidelity).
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
  });
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 30_000 });
}

test('A–D hold every condition equal except character motion and dots; E adds hybrid dots + volumetric posts; F runs the performance', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(() => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    const eye0 = JSON.stringify(a.eye);
    const hinge0 = a.layout.hingeAngleDeg;
    const scale0 = a.scale.mmPerCssPx;
    const out: any = {};
    for (const id of ['A', 'B', 'C', 'D', 'E', 'F']) {
      ps.applyPerceptualTest(id);
      const dotsShown = ['surface', 'world', 'hybrid'].filter((k) => ps.dots[k].visible);
      out[id] = { snap: ps.perceptualSnapshot(), hero: ps.hero, motion: a.character.motion, dots: dotsShown.join(','), t: a.character.motionTime, perf: !!ps.perf };
    }
    return { out, same: JSON.stringify(a.eye) === eye0 && a.layout.hingeAngleDeg === hinge0 && a.scale.mmPerCssPx === scale0 };
  });
  const { A, B, C, D, E, F } = r.out;
  for (const x of [B, C, D]) expect(x.snap).toEqual(A.snap); // same character, root, yaw, scale, stage, lights, reflection, shadows, refs
  expect([A.hero, B.hero, C.hero, D.hero]).toEqual(['static', 'static', 'dance', 'dance']);
  expect([A.dots, B.dots, C.dots, D.dots]).toEqual(['', 'world', '', 'world']);
  expect(C.motion).toBe(D.motion);
  for (const x of [A, B, C, D]) expect(x.t).toBe(0); // identical start of the motion clock
  expect(A.snap.reflection).toBe(false);
  expect(E).toMatchObject({ hero: 'dance', dots: 'hybrid', snap: { refsVisible: true, refPreset: 'C', refLayout: 'spread' } });
  expect(F.perf).toBe(true);
  expect(r.same).toBe(true); // eye, hinge and physical scale untouched by the presets
});

test('spatial dots: ≥ 3 depth layers with distinct relative parallax, all from true 3-D positions', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(() => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    ps.setBackdrop('world');
    const L = a.layout;
    const planes = [L.dual.upper, L.dual.lower];
    const hitX = (e: number[], p: number[]) => {
      for (const pl of planes) {
        const A = pl.pa, u = [pl.pb[0] - A[0], pl.pb[1] - A[1], pl.pb[2] - A[2]], w = [pl.pc[0] - A[0], pl.pc[1] - A[1], pl.pc[2] - A[2]];
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const d = [p[0] - e[0], p[1] - e[1], p[2] - e[2]];
        const t = (n[0] * (A[0] - e[0]) + n[1] * (A[1] - e[1]) + n[2] * (A[2] - e[2])) / (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]);
        const q = [e[0] + d[0] * t, e[1] + d[1] * t, e[2] + d[2] * t];
        const rr = [q[0] - A[0], q[1] - A[1], q[2] - A[2]];
        const su = (rr[0] * u[0] + rr[1] * u[1] + rr[2] * u[2]) / (u[0] ** 2 + u[1] ** 2 + u[2] ** 2);
        const sv = (rr[0] * w[0] + rr[1] * w[1] + rr[2] * w[2]) / (w[0] ** 2 + w[1] ** 2 + w[2] ** 2);
        if (su >= 0 && su <= 1 && sv >= 0 && sv <= 1) return q[0];
      }
      return null;
    };
    const layers: Record<string, number> = {};
    for (const child of ps.dots.world.children) {
      const pos = child.geometry.attributes.position.array;
      const shifts: number[] = [];
      const stride = pos.length > 600 ? 3 * 7 : 3; // sparse layers: every point
      for (let i = 0; i < pos.length; i += stride) {
        const p = [pos[i], pos[i + 1], pos[i + 2]];
        const x0 = hitX([0, 0.25, 0.42], p), x1 = hitX([0.04, 0.25, 0.42], p);
        if (x0 !== null && x1 !== null) shifts.push((x1 - x0) * 1000);
      }
      shifts.sort((x, y) => x - y);
      if (shifts.length) layers[child.name] = +shifts[Math.floor(shifts.length / 2)].toFixed(2);
    }
    return layers;
  });
  test.info().annotations.push({ type: 'layer-parallax-mm', description: JSON.stringify(r) });
  expect(Object.keys(r)).toEqual(expect.arrayContaining(['world-floor', 'world-mid', 'world-wall', 'world-foreground']));
  const v = [r['world-foreground'], r['world-mid'], r['world-wall']];
  expect(v[0]).toBeLessThan(v[1] - 1); // foreground moves against the head, background with it
  expect(v[1]).toBeLessThan(v[2] - 0.5);
  // Directive 04.2A WP-00b: total relative-parallax spread across the layers for a 40 mm head move
  expect(Math.max(...Object.values(r)) - Math.min(...Object.values(r))).toBeGreaterThanOrEqual(8);
});

test('the character really occludes background dots (depth buffer), not drawn on top', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(() => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    ps.setBackdrop('world');
    a.playing = false;
    const gl = a.renderer.renderer.getContext() as WebGL2RenderingContext;
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    const grab = () => { a.renderer.render(a.scene, a.layout, a.eye, a.viewport.h, {}); const b = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
    // character mask: render once with dots hidden (character vs black)
    ps.dotsHidden = true;
    ps.setDepthRefs(false); // also re-applies the backdrop (dots hidden)
    const withChar = grab();
    ps.charHolder.visible = false;
    const empty = grab();
    ps.dotsHidden = false;
    ps.setDepthRefs(false);
    const dotsOnly = grab();
    ps.charHolder.visible = true;
    const both = grab();
    let inside = 0, dotInside = 0, dotShowsThrough = 0;
    for (let k = 0; k < W * H * 4; k += 4 * 3) {
      const charPx = Math.abs(withChar[k] - empty[k]) + Math.abs(withChar[k + 1] - empty[k + 1]) + Math.abs(withChar[k + 2] - empty[k + 2]) > 60;
      if (!charPx) continue;
      inside++;
      const dot = dotsOnly[k] + dotsOnly[k + 1] + dotsOnly[k + 2] > 240 && empty[k] + empty[k + 1] + empty[k + 2] < 60;
      if (!dot) continue;
      dotInside++;
      // where a bright dot lies behind the character, the final image shows the character, not the dot
      if (Math.abs(both[k] - dotsOnly[k]) + Math.abs(both[k + 1] - dotsOnly[k + 1]) + Math.abs(both[k + 2] - dotsOnly[k + 2]) < 20) dotShowsThrough++;
    }
    return { inside, dotInside, dotShowsThrough };
  });
  test.info().annotations.push({ type: 'occlusion', description: JSON.stringify(r) });
  expect(r.inside).toBeGreaterThan(1000);
  expect(r.dotInside).toBeGreaterThan(5);
  expect(r.dotShowsThrough / r.dotInside).toBeLessThan(0.1);
});

test('surface dots stay ON the glass after a live hinge-angle change (≤ 0.5 mm off the plane)', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(async () => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    ps.setBackdrop('surface');
    a.calibration.update({ hingeMode: 'manual', manualAngleSet: true, hingeAngleDeg: 100 });
    await new Promise((res) => setTimeout(res, 300));
    a.calibration.update({ hingeAngleDeg: 128 });
    await new Promise((res) => setTimeout(res, 500));
    const up = a.layout.dual.upper;
    const u = [up.pb[0] - up.pa[0], up.pb[1] - up.pa[1], up.pb[2] - up.pa[2]];
    const w = [up.pc[0] - up.pa[0], up.pc[1] - up.pa[1], up.pc[2] - up.pa[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const ln = Math.hypot(n[0], n[1], n[2]);
    const pts = ps.dots.surface.children[0].geometry.attributes.position.array;
    let onUpper = 0, worst = 0;
    for (let i = 0; i < pts.length; i += 3) {
      if (pts[i + 1] < 0.002) continue; // lower display (y ≈ 0)
      const d = Math.abs((pts[i] - up.pa[0]) * n[0] + (pts[i + 1] - up.pa[1]) * n[1] + (pts[i + 2] - up.pa[2]) * n[2]) / ln;
      worst = Math.max(worst, d);
      onUpper++;
    }
    return { angle: a.layout.hingeAngleDeg, onUpper, worstMm: worst * 1000 };
  });
  expect(r.angle).toBeGreaterThan(120); // the live hinge really changed (sensor-style smoothing may stop short of 128)
  expect(r.onUpper).toBeGreaterThan(100);
  expect(r.worstMm).toBeLessThanOrEqual(0.5);
});

/** fraction of the performance sphere's projected disc covered by something in front of it (pixels) */
async function sphereCover(page: Page, t: number) {
  return page.evaluate((t) => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    ps.setBackdrop('world');
    ps.dotsHidden = true;
    ps.setDepthRefs(false);
    a.playing = false;
    ps.setPerformanceTime(t);
    const s = ps.performanceSphereWorld as number[];
    const sph = ps.perfSphere;
    const r = sph.scale.x;
    const gl = a.renderer.renderer.getContext() as WebGL2RenderingContext;
    const ratio = gl.drawingBufferWidth / a.viewport.w;
    for (const pl of a.layout.planes) {
      const cam = a.renderer.cameras.get(pl.id);
      const proj = (x: number, y: number, z: number) => {
        const q = sph.position.clone().set(x, y, z).applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
        return { ok: Math.abs(q.x) < 0.95 && Math.abs(q.y) < 0.95, x: (pl.rect.x + ((q.x + 1) / 2) * pl.rect.w) * ratio, y: gl.drawingBufferHeight - (pl.rect.y + ((1 - q.y) / 2) * pl.rect.h) * ratio };
      };
      const c = proj(s[0], s[1], s[2]);
      if (!c.ok) continue;
      const e = proj(s[0] + r, s[1], s[2]);
      const n = Math.max(3, Math.floor(Math.hypot(e.x - c.x, e.y - c.y) * 0.85));
      const grab = () => {
        a.renderer.render(a.scene, a.layout, a.eye, a.viewport.h, {});
        const b = new Uint8Array((2 * n + 1) ** 2 * 4);
        gl.readPixels(Math.round(c.x) - n, Math.round(c.y) - n, 2 * n + 1, 2 * n + 1, gl.RGBA, gl.UNSIGNED_BYTE, b);
        return b;
      };
      const withS = grab();
      sph.material.visible = false; // the sphere's light stays on: only the surface is removed
      const without = grab();
      sph.material.visible = true;
      ps.charHolder.visible = false;
      const noChar = grab();
      ps.charHolder.visible = true;
      let disc = 0, covered = 0, byChar = 0, charBehind = 0;
      for (let j = 0; j <= 2 * n; j++) for (let i = 0; i <= 2 * n; i++) {
        if ((i - n) ** 2 + (j - n) ** 2 > n * n) continue;
        const k = (j * (2 * n + 1) + i) * 4;
        disc++;
        // the character is drawn here when the sphere is absent (it is in the disc, behind or in front)
        if (Math.abs(without[k] - noChar[k]) + Math.abs(without[k + 1] - noChar[k + 1]) + Math.abs(without[k + 2] - noChar[k + 2]) > 30) charBehind++;
        const same = Math.abs(withS[k] - without[k]) + Math.abs(withS[k + 1] - without[k + 1]) + Math.abs(withS[k + 2] - without[k + 2]) < 12;
        if (!same) continue;
        covered++;
        // what covers the sphere here is the character (it disappears without the character)
        if (Math.abs(noChar[k] - withS[k]) + Math.abs(noChar[k + 1] - withS[k + 1]) + Math.abs(noChar[k + 2] - withS[k + 2]) > 30) byChar++;
      }
      return { t, plane: pl.id, disc, cover: +(covered / disc).toFixed(3), byChar: +(byChar / disc).toFixed(3), charInDisc: +(charBehind / disc).toFixed(3) };
    }
    return null;
  }, t);
}

test('performance sphere: hidden behind the body, in front of the arm, partly behind the forearm (pixels)', async ({ page }) => {
  await open(page);
  const rows = [];
  for (const t of [10.5, 10.7, 12.5, 14.2]) rows.push(await sphereCover(page, t));
  test.info().annotations.push({ type: 'sphere-cover', description: JSON.stringify(rows) });
  const [back, back2, front, forearm] = rows.map((r) => r!);
  for (const r of [back, back2]) expect(r.byChar, `t=${r.t} behind the body`).toBeGreaterThanOrEqual(0.9); // occluded by the character
  expect(front.cover, 'in front of the arm').toBeLessThanOrEqual(0.02); // nothing in front of it …
  expect(front.charInDisc, 'the arm is really there, behind the sphere').toBeGreaterThanOrEqual(0.2); // … while the arm lies behind it
  expect(forearm.byChar, 'behind the forearm').toBeGreaterThanOrEqual(0.3); // the arm crosses in front of it
});

test('replay is identical whatever played before (no cross-fade from the previous motion)', async ({ page }) => {
  await open(page);
  const bones = (prep: string) => page.evaluate(async (prep) => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    a.playing = true;
    ps.playMotion(prep);
    for (let i = 0; i < 40; i++) a.character.update(0.05); // play the previous motion for a while
    ps.startPerformance();
    for (let i = 0; i < 4; i++) { ps.update(0.05); }
    return ['hips', 'spine', 'chest', 'rightUpperArm', 'leftUpperLeg', 'head'].map((b) => a.character.vrm.humanoid.getRawBoneNode(b).quaternion.toArray().map((v: number) => +v.toFixed(5))).flat();
  }, prep);
  const fromStatic = await bones('Static');
  const fromSpin = await bones('Dance: Full Turn');
  expect(fromSpin).toEqual(fromStatic);
});

test('a controlled test does not leak into normal use: A → choose a dance → replay keeps the dance with dots', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(() => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    ps.applyPerceptualTest('A');
    const inA = { dotsHidden: ps.dotsHidden, test: ps.perceptualTest };
    ps.playMotion('Dance: Groove'); // what the 舞蹈 panel does
    (window as any).__spatial.show.replay();
    const after = { test: ps.perceptualTest, dotsHidden: ps.dotsHidden, hero: ps.hero, motion: a.character.motion, worldDots: ps.dots.world.visible, reflection: ps.reflectionOverride };
    ps.applyPerceptualTest('C');
    ps.startPerformance();
    const perf = { test: ps.perceptualTest, dotsHidden: ps.dotsHidden };
    ps.stopPerformance();
    return { inA, after, perf };
  });
  expect(r.inA).toEqual({ dotsHidden: true, test: 'A' });
  expect(r.after).toEqual({ test: null, dotsHidden: false, hero: 'dance', motion: 'Dance: Groove', worldDots: true, reflection: null });
  expect(r.perf).toEqual({ test: null, dotsHidden: false });
});

/**
 * Directive 04.2A WP-00b (Owner O-2: "the dots on both screens join into one flat plane"): apart from the
 * declared glass reference, no world / hybrid dot layer may lie on either display glass, and the layers
 * must spread in relative parallax.
 */
test('depth-first dots: no layer on the glass (≤ 5 % of points within 3 mm), parallax spread ≥ 8 mm', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(() => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    const L = a.layout;
    const planes = [L.dual.upper, L.dual.lower].map((pl: any) => {
      const u = [pl.pb[0] - pl.pa[0], pl.pb[1] - pl.pa[1], pl.pb[2] - pl.pa[2]];
      const v = [pl.pc[0] - pl.pa[0], pl.pc[1] - pl.pa[1], pl.pc[2] - pl.pa[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const ln = Math.hypot(n[0], n[1], n[2]);
      return { pa: pl.pa, u, v, n: n.map((x) => x / ln) };
    });
    // distance to the glass RECTANGLE (only points over the panel count as "on the glass")
    const onGlass = (p: number[]) => planes.some((pl) => {
      const d = [p[0] - pl.pa[0], p[1] - pl.pa[1], p[2] - pl.pa[2]];
      const dist = Math.abs(d[0] * pl.n[0] + d[1] * pl.n[1] + d[2] * pl.n[2]);
      const su = (d[0] * pl.u[0] + d[1] * pl.u[1] + d[2] * pl.u[2]) / (pl.u[0] ** 2 + pl.u[1] ** 2 + pl.u[2] ** 2);
      const sv = (d[0] * pl.v[0] + d[1] * pl.v[1] + d[2] * pl.v[2]) / (pl.v[0] ** 2 + pl.v[1] ** 2 + pl.v[2] ** 2);
      return dist < 0.003 && su >= 0 && su <= 1 && sv >= 0 && sv <= 1;
    });
    const out: Record<string, { n: number; onGlassFrac: number }> = {};
    for (const g of [ps.dots.world, ps.dots.hybrid])
      for (const c of g.children) {
        const pos = c.geometry.attributes.position.array;
        let on = 0;
        for (let i = 0; i < pos.length; i += 3) if (onGlass([pos[i], pos[i + 1], pos[i + 2]])) on++;
        out[c.name] = { n: pos.length / 3, onGlassFrac: +(on / (pos.length / 3)).toFixed(3) };
      }
    return out;
  });
  test.info().annotations.push({ type: 'on-glass', description: JSON.stringify(r) });
  for (const [name, v] of Object.entries(r)) {
    if (name === 'hybrid-glass') continue; // the declared, sparse glass reference
    expect(v.onGlassFrac, name).toBeLessThanOrEqual(0.05);
  }
  expect(r['hybrid-glass'].n).toBeLessThan(r['world-floor'].n / 3); // the glass reference is sparse
});
