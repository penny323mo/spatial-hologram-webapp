/**
 * Directive 06 Journey E + layout / quality ACs (docs/DIRECTIVE_06_SPEC.md §7, §8 E; D06-S AC-SC-11).
 * Navigation by real taps (state set-up only through stored calibration / preferences, never setup.go()).
 * Character coverage uses an INDEPENDENT pixel truth: the character alone is rendered and every UI rect must
 * contain zero of its pixels (not the product's own protected-area estimate).
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

test.skip(({ browserName }) => browserName !== 'chromium', 'layout geometry: one engine (WebKit covered by the journeys)');

const EV = process.env.D06_EV_DIR ?? 'test-results/evidence/d06';
const CAL = (extra: Record<string, unknown> = {}) => ({ version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: false, cameraSideWhenUp: 'left', developerMode: false, ...extra });

async function open(page: Page, cal: Record<string, unknown>, prefs?: Record<string, unknown>) {
  await page.addInitScript(([cal, prefs]) => {
    localStorage.setItem('spatial-hologram.calibration', JSON.stringify(cal));
    localStorage.setItem('spatial-hologram.welcomed', '1');
    if (prefs) localStorage.setItem('spatial-hologram.experience', JSON.stringify(prefs));
  }, [cal, prefs ?? null] as const);
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.consumer);
}
async function tap(page: Page, id: string) {
  const el = page.getByTestId(id);
  await el.waitFor({ state: 'visible', timeout: 30_000 });
  await el.scrollIntoViewIfNeeded();
  const b = (await el.boundingBox())!;
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
}
/** Home → builder → show (simulation: no calibration in these layout runs) */
async function toShow(page: Page) {
  await tap(page, 'home-start');
  await tap(page, 'builder-next');
  await tap(page, 'builder-next');
  await tap(page, 'builder-go');
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.setup.step)).toBe('show');
  await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready' && (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 90_000 });
  await page.evaluate(() => { const a = (window as any).__spatial.app; a.tracking.simAuto = false; });
}

/** visible interactive / text elements crossing the Hinge Exclusion Zone */
async function hezViolations(page: Page) {
  return page.evaluate(() => {
    const z = (window as any).__spatial.consumer.state.zones;
    if (!z || z.hezTop === null) return [];
    const bad: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('button, [role=switch], input, .cs-text, .b-title, .b-note, .plane-card, h2, h3')) {
      if (el.closest('.crease, .calib-restore, .dock, .hud-top') || el.classList.contains('restore')) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || el.closest('[hidden]') || el.closest('.csheet:not(.open)')) continue;
      let p: HTMLElement | null = el;
      let shown = true;
      while (p) { const s = getComputedStyle(p); if (s.display === 'none' || s.opacity === '0') { shown = false; break; } p = p.parentElement; }
      if (!shown) continue;
      if (r.top < z.hezBottom && r.bottom > z.hezTop) bad.push(`${el.dataset.testid ?? el.tagName + '.' + el.className}@${Math.round(r.top)}-${Math.round(r.bottom)}`);
    }
    return bad;
  });
}

/** character pixels (character alone, current eye) inside the given CSS rects */
async function charPixelsUnder(page: Page, selectors: string[]) {
  return page.evaluate((selectors) => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    const hidden: any[] = [];
    for (const o of a.scene.children) if (o.visible) { hidden.push(o); o.visible = false; }
    // the character alone: its holder under the stage, nothing else of the stage
    ps.root.visible = true;
    ps.stage.visible = true;
    const stageKids: any[] = [];
    for (const o of ps.stage.children) if (o !== ps.charHolder && o.visible && !o.isLight) { stageKids.push(o); o.visible = false; }
    const rootKids: any[] = [];
    for (const o of ps.root.children) if (o !== ps.stage && o.visible && !o.isLight) { rootKids.push(o); o.visible = false; }
    a.renderer.render(a.scene, a.layout, a.eye, a.viewport.h);
    const gl = a.renderer.renderer.getContext() as WebGL2RenderingContext;
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, k = H / a.viewport.h;
    const px = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (const o of [...hidden, ...stageKids, ...rootKids]) o.visible = true;
    a.markDirty();
    let minY = Infinity, maxY = -Infinity, n = 0;
    const isChar = (x: number, y: number) => { const i = ((H - 1 - y) * W + x) * 4; return px[i] + px[i + 1] + px[i + 2] > 30; };
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (isChar(x, y)) { n++; minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const out: Record<string, number> = {};
    for (const sel of selectors) {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (!el || el.hidden || getComputedStyle(el).visibility === 'hidden' || getComputedStyle(el).opacity === '0') continue;
      const r = el.getBoundingClientRect();
      let c = 0;
      for (let y = Math.max(0, Math.floor(r.top * k)); y < Math.min(H, Math.ceil(r.bottom * k)); y++)
        for (let x = Math.max(0, Math.floor(r.left * k)); x < Math.min(W, Math.ceil(r.right * k)); x++) if (isChar(x, y)) c++;
      out[sel] = c;
    }
    return { under: out, charPx: n, charTopCss: minY / k, charBottomCss: maxY / k };
  }, selectors);
}

const EYES = [[0, 0.25, 0.42], [-0.1, 0.25, 0.42], [0.1, 0.25, 0.42], [0, 0.18, 0.42], [0, 0.32, 0.42]];
const report: Record<string, unknown>[] = [];
test.afterAll(() => { mkdirSync(EV, { recursive: true }); writeFileSync(`${EV}/journey-e.json`, JSON.stringify(report, null, 1)); });

for (const [label, vh, crease] of [['951 default crease', 951, null], ['951 crease +40', 951, 40], ['800 (Safari toolbar) default', 800, null], ['951 estimated fold (unknown)', 951, 'est']] as const)
  test(`Journey E · ${label}: HEZ on every screen; no character pixel under any control (6 characters × 2 motions × 5 viewpoints)`, async ({ page }) => {
    test.setTimeout(900_000);
    await page.setViewportSize({ width: 669, height: vh });
    const fold = crease === 'est' ? {} : { foldYCss: Math.round(vh / 2) + (crease ?? 0), foldBasisHCss: vh };
    await open(page, CAL(fold), { scene: 'dots', motion: 'Idle', tracking: true, controls: true, shown: false });
    expect(await hezViolations(page), 'home').toEqual([]);
    await tap(page, 'home-settings');
    expect(await hezViolations(page), 'home settings').toEqual([]);
    // the sheet is really on top (hit-test at a control), not hidden under the Home screen (AC-UX-13)
    // measured after its 220 ms slide-in: until then the button is still 10 px lower, below an 800 px screen
    await page.waitForFunction(() => document.querySelector('.csheet')!.getAnimations().length === 0);
    expect(await page.evaluate(() => { const b = document.querySelector<HTMLElement>('[data-testid=set-recalibrate]')!; const r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('[data-testid=set-recalibrate]') === b; }), 'Home 設定 sheet on top').toBe(true);
    await tap(page, 'sheet-close');
    await tap(page, 'home-start');
    for (let i = 0; i < 3; i++) {
      expect(await hezViolations(page), `builder ${i + 1}/3`).toEqual([]);
      if (i < 2) await tap(page, 'builder-next');
    }
    await tap(page, 'builder-go');
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.setup.step)).toBe('show');
    await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready' && (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 90_000 });
    await page.evaluate(() => { (window as any).__spatial.app.tracking.simAuto = false; });
    expect(await hezViolations(page), 'show bar').toEqual([]);
    const ids = ['seed-san', 'mint', 'shino', 'vivi', 'vita', 'shibu'];
    let worst = 0;
    for (const id of ids) {
      if ((await page.evaluate(() => (window as any).__spatial.consumer.state.sheet)) !== 'switch') await tap(page, 'bar-switch');
      await tap(page, 'sw-tab-char');
      await tap(page, `sw-char-${id}`);
      await page.waitForFunction((id) => { const a = (window as any).__spatial.app; return a.characterState === 'ready' && a.characterUrl.includes(id === 'seed-san' ? 'seed-san' : id === 'shibu' ? 'shibu' : id === 'shino' ? 'shino' : id); }, id, { timeout: 120_000 });
      for (const motion of ['Idle', 'DanceGroove']) {
        if ((await page.evaluate(() => (window as any).__spatial.consumer.state.sheet)) !== 'switch') await tap(page, 'bar-switch');
        await tap(page, 'sw-tab-motion');
        await tap(page, `sw-motion-${motion}`);
        for (const e of EYES) {
          await page.evaluate((e) => { const a = (window as any).__spatial.app; a.tracking.simEye = e; a.eye = e; a.markDirty(); }, e);
          await page.waitForTimeout(450);
          for (const sheet of ['switch', 'settings'] as const) {
            const open = await page.evaluate(() => (window as any).__spatial.consumer.state.sheet);
            if (open !== sheet) await tap(page, sheet === 'switch' ? 'bar-switch' : 'bar-more');
            await page.waitForTimeout(260); // sheet transition
            expect(await hezViolations(page), `${id} ${motion} ${sheet}`).toEqual([]);
            const m = await charPixelsUnder(page, ['.cbar', '.csheet.open', '.show-hint.on', '.toasts', '.hud-top', '.dev-badge']);
            const hit = Object.values(m.under).reduce((s, v) => s + v, 0);
            worst = Math.max(worst, hit);
            report.push({ label, id, motion, eye: e, sheet, ...m });
            expect(hit, `${label} ${id} ${motion} eye ${e} ${sheet}: ${JSON.stringify(m.under)}`).toBe(0);
          }
        }
      }
    }
    if (label === '951 default crease') await page.screenshot({ path: `${EV}/e-${label.replace(/\W+/g, '-')}.png` });
    console.log(`[Journey E] ${label}: worst character pixels under a control = ${worst}`);
  });

test('AC-UX-04: re-layout on viewport / crease change (no 50vh): zones and controls follow', async ({ page }) => {
  await page.setViewportSize({ width: 669, height: 951 });
  await page.setViewportSize({ width: 669, height: 951 });
  await open(page, CAL({ foldYCss: 475, foldBasisHCss: 951 }));
  const z1 = await page.evaluate(() => (window as any).__spatial.consumer.state.zones);
  await page.setViewportSize({ width: 669, height: 800 });
  await page.waitForTimeout(500);
  const z2 = await page.evaluate(() => (window as any).__spatial.consumer.state.zones);
  expect(z2.lower[1]).toBeLessThan(z1.lower[1]);
  expect(await hezViolations(page)).toEqual([]);
  await page.setViewportSize({ width: 669, height: 951 });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).__spatial.consumer.state.zones)).toEqual(z1);
  const css = await page.evaluate(async () => (await (await fetch(document.querySelector<HTMLLinkElement>('link[rel=stylesheet]')!.href)).text()));
  const consumerPart = css.slice(css.indexOf('Directive 06: consumer shell'));
  expect(consumerPart).not.toMatch(/50vh/);
});

test('AC-UX-05: an ordinary single-screen phone gets its own layout (all controls on screen, ≥ 44 px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { version: 5, deviceProfile: 'generic-phone', displayMode: 'single', deviceConfirmed: true, setupComplete: false, developerMode: false });
  const check = async (where: string) => {
    const r = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && !b.closest('[hidden]') && getComputedStyle(b).visibility !== 'hidden' && !b.closest('.csheet:not(.open), .dock, .hud-top') && !b.classList.contains('restore') && getComputedStyle(b).display !== 'none'; }).map((b) => { const r = b.getBoundingClientRect(); return { id: b.dataset.testid ?? b.textContent, l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }));
    for (const b of r) {
      expect(b.t, `${where} ${b.id} on screen`).toBeGreaterThanOrEqual(0);
      expect(b.b, `${where} ${b.id} on screen`).toBeLessThanOrEqual(844 + 1);
      expect(Math.min(b.w, b.h), `${where} ${b.id} ≥ 44 px`).toBeGreaterThanOrEqual(43.5);
    }
  };
  await expect(page.getByTestId('home')).toBeVisible();
  await check('home');
  await page.screenshot({ path: `${EV}/single-home.png` });
  await toShow(page);
  await check('show');
  await page.screenshot({ path: `${EV}/single-show.png` });
});

test('AC-UX-14 / Q1 / Q2 / Q4 / Q5: translucent panels, touch targets, transitions, ≤ 5 show controls, no engineering items, recalibrate ≠ clear', async ({ page }) => {
  await page.setViewportSize({ width: 669, height: 951 });
  await open(page, CAL({ foldYCss: 475, foldBasisHCss: 951 }));
  await toShow(page);
  const bar = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.cbar button')].map((b) => b.dataset.testid));
  expect(bar).toEqual(['bar-back', 'bar-play', 'bar-switch', 'bar-more', 'bar-hide']);
  // engineering items never visible to consumers
  for (const id of ['show-bar', 'show-scene', 'ptest-A', 'refs-A', 'scene-depth', 'crease-redo', 'open-dev']) await expect(page.getByTestId(id)).toBeHidden();
  await tap(page, 'bar-more');
  await page.waitForTimeout(300);
  const panels = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.cbar, .csheet.open, .builder')].filter((e) => !e.hidden).map((e) => {
    const cs = getComputedStyle(e);
    const alphas = [...cs.backgroundImage.matchAll(/rgba\([^)]*,\s*([\d.]+)\)/g)].map((m) => +m[1]);
    const blur = +(cs.backdropFilter || (cs as any).webkitBackdropFilter || '').replace(/[^\d.]/g, '') || 0;
    const kids = [...e.querySelectorAll<HTMLElement>('*')].filter((k) => { const s = getComputedStyle(k); return (s.backdropFilter && s.backdropFilter !== 'none'); }).length;
    return { cls: e.className, alphas, blur, opacity: +cs.opacity, kids, transition: cs.transitionDuration };
  }));
  const fallback = await page.evaluate(() => (window as any).__spatial.consumer.state.blurFallback && document.documentElement.dataset.blur === 'fallback');
  if (fallback) test.info().annotations.push({ type: 'AC-UX-14b', description: 'blur fallback active on this compositor (software raster)' });
  for (const p of panels) {
    expect(p.alphas.length, p.cls).toBeGreaterThan(0);
    for (const a of p.alphas) { expect(a, p.cls).toBeGreaterThanOrEqual(0.3); expect(a, p.cls).toBeLessThanOrEqual(0.5); }
    // AC-UX-14b: a compositor that cannot sustain the blur reports the fallback (blur 0, data-blur=fallback)
    if (fallback) expect(p.blur, `${p.cls} (blur fallback reported)`).toBe(0);
    else {
      expect(p.blur, p.cls).toBeGreaterThanOrEqual(6);
      expect(p.blur, p.cls).toBeLessThanOrEqual(12);
    }
    expect(p.opacity, p.cls).toBe(1);
    expect(p.kids, `${p.cls}: no stacked glass`).toBe(0);
    const ms = p.transition.split(',').map((d: string) => parseFloat(d) * (d.includes('ms') ? 1 : 1000));
    for (const d of ms) { expect(d, p.cls).toBeGreaterThanOrEqual(180); expect(d, p.cls).toBeLessThanOrEqual(280); }
  }
  const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.cbar button, .csheet.open button, .csheet.open [role=switch]')].map((b) => { const r = b.getBoundingClientRect(); return { id: b.dataset.testid ?? b.textContent, w: r.width, h: r.height }; }).filter((b) => b.w > 0 && Math.min(b.w, b.h) < 43.5));
  expect(small).toEqual([]);
  // recalibration and data clearing are separate controls; clearing needs an in-page confirm
  await expect(page.getByTestId('set-recalibrate')).toBeVisible();
  await expect(page.getByTestId('set-clear')).toBeVisible();
  await expect(page.getByTestId('set-clear-confirm')).toHaveCount(0);
  await tap(page, 'set-clear');
  await expect(page.getByTestId('set-clear-confirm')).toBeVisible();
  console.log('[AC-UX-14]', JSON.stringify(panels));
});

test('AC-UX-P1: Home draws no continuous frames; one loop; leaving the show stops rendering', async ({ page }) => {
  await page.setViewportSize({ width: 669, height: 951 });
  await open(page, CAL({ foldYCss: 475, foldBasisHCss: 951 }));
  await page.waitForTimeout(800);
  const r0 = await page.evaluate(() => (window as any).__spatial.app.loopStats.renders);
  await page.waitForTimeout(2000);
  const r1 = await page.evaluate(() => ({ renders: (window as any).__spatial.app.loopStats.renders, running: (window as any).__spatial.app.running }));
  expect(r1.renders - r0).toBeLessThanOrEqual(1);
  expect(r1.running).toBe(false);
  await toShow(page);
  const starts = await page.evaluate(() => (window as any).__spatial.app.loopStarts);
  await tap(page, 'bar-back');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => ({ running: (window as any).__spatial.app.running, starts: (window as any).__spatial.app.loopStarts }));
  expect(after.running).toBe(false);
  expect(after.starts).toBe(starts);
});

test('AC-SC-11: no engineering posts / test balls for consumers across first launch, scene switch, reload, developer on → off', async ({ page }) => {
  await page.setViewportSize({ width: 669, height: 951 });
  await open(page, CAL({ foldYCss: 475, foldBasisHCss: 951 }));
  const refs = () => page.evaluate(() => { const a = (window as any).__spatial.app; const ps = a.scenes.proof; return { refs: ps.refs.visible, scene: a.active.id, tests: ps.tests?.children?.length ?? 0 }; });
  await toShow(page);
  expect(await refs()).toEqual({ refs: false, scene: 'proof', tests: 0 });
  // developer on (explicit), then off again
  await tap(page, 'bar-more');
  await tap(page, 'toggle-dev');
  await expect(page.getByTestId('dev-badge')).toBeVisible();
  await page.evaluate(() => { const ps = (window as any).__spatial.app.scenes.proof; ps.applyPerceptualTest('E'); }); // an engineering test while in developer mode
  await tap(page, 'dev-badge');
  await page.waitForTimeout(300);
  expect(await refs()).toEqual({ refs: false, scene: 'proof', tests: 0 });
  // scene switches
  for (const s of ['garden', 'meadow', 'dots']) {
    await tap(page, 'bar-back');
    await tap(page, 'home-start');
    await tap(page, `scene-card-${s}`);
    expect(await refs(), s).toEqual({ refs: false, scene: 'proof', tests: 0 });
    await tap(page, 'builder-next');
    await tap(page, 'builder-next');
    await tap(page, 'builder-go');
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.setup.step)).toBe('show');
  }
  await page.reload();
  await page.waitForFunction(() => (window as any).__spatial?.consumer);
  expect(await refs()).toEqual({ refs: false, scene: 'proof', tests: 0 });
});

/** projected screen extent of world points (eye → display plane) */
const EXTENT = `(pts) => { const a = window.__spatial.app; const E = a.eye; const sub=(x,y)=>[x[0]-y[0],x[1]-y[1],x[2]-y[2]]; const dot=(x,y)=>x[0]*y[0]+x[1]*y[1]+x[2]*y[2]; const cross=(x,y)=>[x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]]; const out=[]; for (const P of pts) { const d=sub(P,E); for (const q of a.layout.planes){ const u=sub(q.plane.pb,q.plane.pa), v=sub(q.plane.pc,q.plane.pa), n=cross(u,v); const den=dot(n,d); if(Math.abs(den)<1e-12) continue; const t=dot(n,sub(q.plane.pa,E))/den; if(t<=0) continue; const X=[E[0]+d[0]*t,E[1]+d[1]*t,E[2]+d[2]*t]; const w=sub(X,q.plane.pa); const su=dot(w,u)/dot(u,u), sv=dot(w,v)/dot(v,v); if(su<-0.01||su>1.01||sv<-0.01||sv>1.01) continue; out.push([q.rect.x+su*q.rect.w, q.rect.y+(1-sv)*q.rect.h]); break; } } return { l: Math.min(...out.map((p)=>p[0])), t: Math.min(...out.map((p)=>p[1])), r: Math.max(...out.map((p)=>p[0])), b: Math.max(...out.map((p)=>p[1])), n: out.length }; }`;

test('AC-SC-12: the 直線對齊 column and the Stage B references are never covered; 隱藏介面 clears the UI', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 669, height: 951 });
  await open(page, CAL({ setupComplete: true, foldYCss: 476, foldBasisHCss: 951 }));
  // measurement set-up (not a journey): a calibration session at the fold-offset step, a face in view
  await page.evaluate(() => {
    const w = (window as any).__spatial, a = w.app;
    for (const role of ['inner', 'outer', 'other']) a.calibration.updateCamera(role, { axisCalibrated: true, axisVersion: 3, directionConfirmed: true, centreCalibrated: true, centreBasisWmm: a.layout.viewportM.w * 1000 }, false);
    a.calibration.update({ cameraFoldAligned: false });
    a.tracking.mode = 'LIVE CAMERA'; a.tracking.camera.state = 'active';
    setInterval(() => { const l = new Array(478).fill(0).map(() => ({ x: 0.5, y: 0.5 })); l[468] = { x: 0.47, y: 0.55 }; l[473] = { x: 0.53, y: 0.55 }; l[13] = l[14] = l[0] = { x: 0.5, y: 0.68 }; const n = performance.now(); a.tracking.injectDetection([l], 1280, 960, n, n); }, 33);
    w.setup.go('camera');
  });
  await expect(page.getByTestId('fold-ok')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1200);
  const uiRects = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.setup, .setup-stage-body > *, .setup-stage .setup-progress, .plane-card, .plane-bar, .hud-top, .dock, .toasts > *')].filter((e) => { const cs = getComputedStyle(e); let p: HTMLElement | null = e; while (p) { if (getComputedStyle(p).display === 'none') return false; p = p.parentElement; } return cs.visibility !== 'hidden' && e.getBoundingClientRect().height > 0; }).map((e) => { const r = e.getBoundingClientRect(); return { cls: e.className, l: r.left, t: r.top, r: r.right, b: r.bottom }; }));
  const overlap = (ref: any, ui: any[]) => ui.filter((u) => u.l < ref.r && u.r > ref.l && u.t < ref.b && u.b > ref.t).map((u) => u.cls);
  const column = await page.evaluate((EXTENT) => {
    const ps = (window as any).__spatial.app.scenes.proof;
    const pts: number[][] = [];
    ps.object.updateMatrixWorld(true);
    const V = ps.charHolder.position.constructor;
    ps.object.traverse((o: any) => { if (!o.geometry) return; o.geometry.computeBoundingBox(); const g = o.geometry.boundingBox; for (const x of [g.min.x, g.max.x]) for (const y of [g.min.y, g.max.y]) for (const z of [g.min.z, g.max.z]) { const v = new V(x, y, z).applyMatrix4(o.matrixWorld); pts.push([v.x, v.y, v.z]); } });
    return new Function('return ' + EXTENT)()(pts);
  }, EXTENT);
  expect(column.n).toBeGreaterThan(4);
  expect(overlap(column, await uiRects()), '直線對齊 column vs UI').toEqual([]);
  await page.getByTestId('calib-hide').click();
  expect(await uiRects()).toEqual([]);
  await page.getByTestId('calib-restore').click();
  await page.getByTestId('fold-ok').click();
  await page.getByTestId('to-position').click();
  await expect(page.getByTestId('plane-ok')).toBeVisible();
  await page.waitForTimeout(800);
  const refs = await page.evaluate((EXTENT) => new Function('return ' + EXTENT)()((window as any).__spatial.app.scenes.proof.planeRefPoints), EXTENT);
  expect(refs.n).toBeGreaterThan(8);
  expect(overlap(refs, await uiRects()), 'Stage B references vs UI').toEqual([]);
  await page.getByTestId('plane-hide').click();
  expect(await uiRects()).toEqual([]);
  await page.mouse.click(334, 470);
  await expect(page.getByTestId('plane-bar')).toBeVisible();
  await page.screenshot({ path: `${EV}/ac-sc-12-plane.png` });
});

test('AC-UX-Q3: selections never rebuild the builder (DOM identity), never reset, never download a character twice', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 669, height: 951 });
  await open(page, CAL({ foldYCss: 476, foldBasisHCss: 951 }));
  await page.evaluate(() => {
    const w = window as any;
    w.__vrmFetches = 0;
    const f = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => { const u = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url; if (u.includes('vivi.vrm')) w.__vrmFetches++; return f(input, init); };
  });
  await tap(page, 'home-start');
  const ids = await page.evaluate(() => { const w = window as any; w.__nodes = ['builder', 'scene-card-dots', 'builder-next'].map((id) => document.querySelector(`[data-testid="${id}"]`)); return w.__nodes.length; });
  expect(ids).toBe(3);
  await tap(page, 'scene-card-meadow');
  await tap(page, 'builder-next');
  await tap(page, 'char-card-vivi');
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.characterUrl), { timeout: 60_000 }).toBe('characters/extra/vivi.vrm');
  const chip = await page.evaluate(() => { (window as any).__chip = document.querySelector('[data-testid="motion-Wave"]') ?? document.querySelector('[data-testid="motion-Idle"]'); return !!(window as any).__chip; });
  expect(chip).toBe(true);
  await tap(page, 'motion-cat-interact');
  await tap(page, 'motion-Wave');
  await tap(page, 'char-card-vivi'); // the same character again: no new download
  await tap(page, 'builder-back');
  await tap(page, 'builder-next');
  const r = await page.evaluate(() => { const w = window as any; return { same: w.__nodes.every((n: Element) => n.isConnected && document.querySelector(`[data-testid="${n.getAttribute('data-testid')}"]`) === n), fetches: w.__vrmFetches, scene: w.__spatial.app.scenes.proof.consumerScene, motion: w.__spatial.app.scenes.proof.charMotion, url: w.__spatial.app.characterUrl }; });
  expect(r).toEqual({ same: true, fetches: 1, scene: 'meadow', motion: 'Wave', url: 'characters/extra/vivi.vrm' });
});
