/**
 * Directive 04.2 WP-03 — reference posts A / B / C: pixel evidence from the WebGL drawing buffer.
 * A must read as a flat disc (unlit); B and C must show shading and a specular highlight without
 * blowing out; C's contact shadow must really darken the floor.
 */
import { expect, test, type Page } from '@playwright/test';
import { boot, evidence } from './helpers';

async function open(page: Page) {
  await boot(page);
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true });
    w.app.relayout();
    w.app.setScene('proof');
    const ps = w.app.scenes.proof;
    ps.setHero('geometry');
    ps.setBackdrop('world');
    ps.dotsHidden = true; // pure black behind the cap ('black' itself hides the reference posts)
    ps.setDepthRefs(true);
    ps.setRefLayout('spread');
    w.ui.setHidden(true);
    w.app.playing = false;
  });
}

/** luminance statistics inside the projected disc of a post's cap (front post) */
async function capStats(page: Page, preset: 'A' | 'B' | 'C', backdrop = 'world') {
  return page.evaluate(({ preset, backdrop }) => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    ps.setBackdrop(backdrop);
    ps.dotsHidden = true;
    ps.setDepthRefs(true);
    ps.setRefPreset(preset);
    const post = ps.refs.children.find((g: any) => g.name === 'ref-front');
    const cap = post.children.find((m: any) => m.name === 'ref-cap');
    const c = cap.getWorldPosition(cap.position.clone());
    const r = cap.geometry.parameters.radius;
    a.renderer.render(a.scene, a.layout, a.eye, a.viewport.h, {});
    const gl = a.renderer.renderer.getContext() as WebGL2RenderingContext;
    const ratio = gl.drawingBufferWidth / a.viewport.w;
    for (const pl of a.layout.planes) {
      const cam = a.renderer.cameras.get(pl.id);
      const toCss = (p: any) => {
        const q = p.clone().applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
        return { x: pl.rect.x + ((q.x + 1) / 2) * pl.rect.w, y: pl.rect.y + ((1 - q.y) / 2) * pl.rect.h, ok: Math.abs(q.x) < 0.95 && Math.abs(q.y) < 0.95 };
      };
      const cc = toCss(c);
      if (!cc.ok) continue;
      const edge = toCss(c.clone().setX(c.x + r));
      const rPx = Math.abs(edge.x - cc.x) * ratio;
      const n = Math.max(2, Math.floor(rPx * 0.75));
      const x0 = Math.round(cc.x * ratio - n), y0 = Math.round(gl.drawingBufferHeight - cc.y * ratio - n);
      const buf = new Uint8Array((2 * n + 1) * (2 * n + 1) * 4);
      gl.readPixels(x0, y0, 2 * n + 1, 2 * n + 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      const L: number[] = [];
      let blown = 0;
      for (let j = 0; j <= 2 * n; j++) for (let i = 0; i <= 2 * n; i++) {
        if ((i - n) ** 2 + (j - n) ** 2 > n * n) continue;
        const k = (j * (2 * n + 1) + i) * 4;
        L.push(0.2126 * buf[k] + 0.7152 * buf[k + 1] + 0.0722 * buf[k + 2]);
        if (buf[k] >= 250 && buf[k + 1] >= 250 && buf[k + 2] >= 250) blown++;
      }
      L.sort((p, q) => p - q);
      const pct = (f: number) => L[Math.floor(f * (L.length - 1))];
      return { plane: pl.id, rPx: +rPx.toFixed(1), samples: L.length, p05: +pct(0.05).toFixed(1), p95: +pct(0.95).toFixed(1), spread: +(pct(0.95) - pct(0.05)).toFixed(1), max: +L[L.length - 1].toFixed(1), blownFrac: +(blown / L.length).toFixed(3) };
    }
    return null;
  }, { preset, backdrop });
}

test('A is a flat unlit disc; B and C show shading + highlight without blowing out', async ({ page }, info) => {
  await open(page);
  const A = (await capStats(page, 'A'))!;
  const B = (await capStats(page, 'B'))!;
  const C = (await capStats(page, 'C'))!;
  info.annotations.push({ type: 'cap-stats', description: JSON.stringify({ A, B, C }) });
  expect(A.samples).toBeGreaterThan(8);
  expect(A.spread).toBeLessThan(3); // MeshBasicMaterial: one flat colour (the Owner's "flat graphic")
  for (const s of [B, C]) {
    expect(s.spread).toBeGreaterThan(40); // light → dark gradient across the sphere
    expect(s.max - s.p05).toBeGreaterThan(60); // a highlight well above the shadowed side
    expect(s.blownFrac).toBeLessThan(0.3); // not a saturated glowing dot
  }
  expect(C.rPx).toBeGreaterThan(B.rPx * 1.4); // Ø6.0 mm vs Ø3.6 mm
});

test('A/B/C: only the switched property changes; material, size, base and shadow toggle independently', async ({ page }) => {
  await open(page);
  const desc = await page.evaluate(() => {
    const ps = (window as any).__spatial.app.scenes.proof;
    const d = () => ps.refs.children.map((g: any) => ({
      pos: g.position.toArray().map((v: number) => +v.toFixed(6)),
      names: g.children.map((m: any) => m.name).sort().join(','),
      capMat: g.children.find((m: any) => m.name === 'ref-cap').material.type,
      capR: g.children.find((m: any) => m.name === 'ref-cap').geometry.parameters.radius,
      rodMat: g.children.find((m: any) => m.name === 'ref-rod').material.type,
      cast: g.children.find((m: any) => m.name === 'ref-cap').castShadow,
    }));
    const out: any = {};
    ps.setRefPreset('A'); out.A = d();
    ps.setRefPreset('B'); out.B = d();
    ps.setRefPreset('C'); out.C = d();
    ps.setRefOptions({ base: false }); out.CnoBase = d();
    ps.setRefOptions({ base: true, shadow: false }); out.CnoShadow = d();
    return out;
  });
  for (let i = 0; i < 3; i++) {
    expect(desc.A[i].pos).toEqual(desc.C[i].pos); // positions independent of the design
    expect(desc.A[i]).toMatchObject({ capMat: 'MeshBasicMaterial', capR: 0.0018, names: 'ref-cap,ref-rod' });
    expect(desc.B[i]).toMatchObject({ capMat: 'MeshStandardMaterial', capR: 0.0018, names: 'ref-cap,ref-rod', rodMat: desc.A[i].rodMat }); // B = lighting only
    expect(desc.C[i]).toMatchObject({ capMat: 'MeshStandardMaterial', capR: 0.003, names: 'ref-base,ref-cap,ref-contact,ref-rod', cast: true });
    expect(desc.CnoBase[i].names).toBe('ref-cap,ref-contact,ref-rod');
    expect(desc.CnoShadow[i]).toMatchObject({ names: 'ref-base,ref-cap,ref-rod', cast: false });
  }
});

test('C contact shadow darkens the floor under the post; reference posts are depth-tested (real occlusion)', async ({ page }, info) => {
  await open(page);
  const floor = (shadow: boolean) => page.evaluate((shadow) => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    ps.setBackdrop('surface'); // grey floor on the lower display
    ps.setDepthRefs(true);
    ps.setRefPreset('C');
    ps.setRefOptions({ shadow });
    const post = ps.refs.children.find((g: any) => g.name === 'ref-front');
    const base = post.position.clone();
    // the stage was changed through the scene API with the show paused: run one full frame (scene update)
    // first — a paused, still show no longer redraws on its own (T1-6), so nothing else guarantees it
    a.frame(performance.now());
    a.renderer.render(a.scene, a.layout, a.eye, a.viewport.h, {});
    const gl = a.renderer.renderer.getContext() as WebGL2RenderingContext;
    const ratio = gl.drawingBufferWidth / a.viewport.w;
    const pl = a.layout.planes.find((p: any) => p.id === 'lower');
    const cam = a.renderer.cameras.get('lower');
    let sum = 0, n = 0;
    // ring just outside the base (base r ≈ 4.3 mm; sampled at 5.2 mm) where the soft shadow falls
    for (let k = 0; k < 16; k++) {
      const t = (k / 16) * Math.PI * 2;
      const p = base.clone().add({ x: Math.cos(t) * 0.0052, y: 0.0003, z: Math.sin(t) * 0.0052 } as any);
      const q = p.applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
      const px = new Uint8Array(4);
      gl.readPixels(Math.round((pl.rect.x + ((q.x + 1) / 2) * pl.rect.w) * ratio), Math.round(gl.drawingBufferHeight - (pl.rect.y + ((1 - q.y) / 2) * pl.rect.h) * ratio), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      sum += 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2];
      n++;
    }
    const mats = ps.refs.children.flatMap((g: any) => g.children.filter((m: any) => m.name !== 'ref-contact').map((m: any) => m.material.depthTest && m.material.depthWrite));
    return { mean: sum / n, depth: mats.every(Boolean) };
  }, shadow);
  const on = await floor(true);
  const off = await floor(false);
  info.annotations.push({ type: 'floor', description: JSON.stringify({ on, off }) });
  expect(on.mean).toBeLessThan(off.mean - 4);
  expect(on.depth && off.depth).toBe(true);
});

test('evidence: A / B / C close-up from the same viewpoint', async ({ page }, info) => {
  await open(page);
  for (const p of ['A', 'B', 'C'] as const) {
    await page.evaluate((p) => { const ps = (window as any).__spatial.app.scenes.proof; ps.setRefPreset(p); }, p);
    await page.waitForTimeout(250);
    await page.screenshot({ path: evidence(`d042-refs-${p}-${info.project.name}`) });
  }
});
