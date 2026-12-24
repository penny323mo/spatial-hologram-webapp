/**
 * Every consumer screen (docs/REVIEW_2026_12_22.md §3): an ordinary single-screen phone from the first step to the show,
 * readable text (WCAG contrast measured on real pixels), touch targets, and hints that never lie on a control.
 * Written to FAIL on the build before the second-pass fixes. CONTROLLED SENSOR INPUT (labelled): Chromium's fake camera
 * (no face), and where a test says so a landmarker stub for a SIMULATED viewer. Real taps for user actions.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { drawn } from './helpers';

const FX = JSON.parse(readFileSync('tests/e2e/fixtures/d07-storage.json', 'utf8'));
const INNER = { width: 669, height: 951 }, OUTER = { width: 382, height: 600 }, PHONE = { width: 390, height: 844 };
const GPU = !!process.env.D07_GPU; // the readiness floor of 24 fps needs a GPU: only then a calibration run can end on 校準完成
test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium: fake camera');
test.use({ viewport: INNER, deviceScaleFactor: 1, hasTouch: true, permissions: ['camera'], serviceWorkers: 'block', launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(GPU ? ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] : [])] } });

if (process.env.CS_BASE) test.use({ baseURL: process.env.CS_BASE }); // the same tests against another build

async function returning(p: Page, o: { cal?: object; prefs?: object } = {}) {
  await p.addInitScript(({ cal, prefs }) => {
    if (localStorage.getItem('cs-seeded')) return;
    localStorage.setItem('cs-seeded', '1');
    localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ ...cal, foldYCss: innerHeight / 2, foldBasisHCss: innerHeight }));
    localStorage.setItem('spatial-hologram.experience', JSON.stringify({ scene: 'meadow', motion: 'Idle', tracking: true, controls: true, shown: true, ...prefs }));
    localStorage.setItem('spatial-hologram.welcomed', '1');
  }, { cal: { ...FX.calibration, ...o.cal }, prefs: o.prefs ?? {} });
  await open(p);
}
async function open(p: Page) {
  await p.goto('./');
  await p.waitForFunction(() => (window as any).__spatial?.consumer && (window as any).__spatial.app.character.loaded, null, { timeout: 60_000 });
}
async function tap(p: Page, id: string) {
  const el = p.getByTestId(id);
  await el.waitFor({ state: 'visible', timeout: 30_000 });
  await expect(el).toBeEnabled({ timeout: 30_000 });
  await el.evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
  const b = (await el.boundingBox())!;
  await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
}
const step = (p: Page) => p.evaluate(() => (window as any).__spatial.setup.step as string);
const settle = (p: Page) => p.waitForTimeout(400);
const showEntry = async (p: Page) => { await tap(p, 'home-start'); await tap(p, 'builder-next'); await tap(p, 'builder-next'); await tap(p, 'builder-go'); };
const visible = (p: Page, id: string) => p.getByTestId(id).isVisible().catch(() => false);

/** RGB pixels of a page region (optionally the stage alone, without any interface) */
async function pixels(p: Page, clip: { x: number; y: number; width: number; height: number }, stageOnly = false): Promise<number[][]> {
  await drawn(p);
  const tag = stageOnly ? await p.addStyleTag({ content: 'body > *:not(#stage) { visibility: hidden !important; }' }) : null;
  await p.waitForTimeout(120);
  const png = (await p.screenshot({ clip, scale: 'css' })).toString('base64');
  await tag?.evaluate((e) => (e as HTMLElement).remove());
  return decode(p, png);
}
const decode = (p: Page, png: string) => p.evaluate(async (png) => {
  const i = new Image();
  i.src = `data:image/png;base64,${png}`;
  await i.decode();
  const c = document.createElement('canvas');
  c.width = i.width; c.height = i.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(i, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data, out: number[][] = [];
  for (let q = 0; q < d.length; q += 4) out.push([d[q], d[q + 1], d[q + 2]]);
  return out;
}, png);

const luminance = ([r, g, b]: number[]) => { const f = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
/** texts below WCAG AA: the text colour composited over what is really behind it (median of the pixels under the text) */
async function unreadable(p: Page, where: string): Promise<string[]> {
  const items = await p.evaluate(() => {
    const shown = (e: Element) => { for (let x: Element | null = e; x; x = x.parentElement) { const s = getComputedStyle(x); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.5) return false; } return true; };
    const out: { t: string; size: number; bold: boolean; c: number[]; x: number; y: number; w: number; h: number }[] = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const e = n.parentElement;
      if (!n.textContent!.trim() || !e || !shown(e) || e.closest('svg, [disabled]')) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      const b = r.getBoundingClientRect();
      if (b.width < 2 || b.height < 2 || b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight) continue;
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      if (top && top !== e && !e.contains(top) && !top.contains(e)) continue; // covered by another layer
      const s = getComputedStyle(e);
      const c = s.color.match(/[\d.]+/g)!.map(Number);
      let o = c[3] ?? 1;
      if (o === 0) continue; // gradient text
      for (let x: Element | null = e; x; x = x.parentElement) o *= +getComputedStyle(x).opacity;
      out.push({ t: n.textContent!.trim().slice(0, 24), size: parseFloat(s.fontSize), bold: +s.fontWeight >= 700, c: [c[0], c[1], c[2], o], x: Math.round(b.left), y: Math.round(b.top), w: Math.max(1, Math.round(b.width)), h: Math.max(1, Math.round(b.height)) });
    }
    return out;
  });
  const tag = await p.addStyleTag({ content: '* { color: transparent !important; text-shadow: none !important; -webkit-text-fill-color: transparent !important; }' });
  await p.waitForTimeout(120);
  const vp = p.viewportSize()!;
  const px = await decode(p, (await p.screenshot({ scale: 'css' })).toString('base64'));
  await tag.evaluate((e) => (e as HTMLElement).remove());
  const bad: string[] = [];
  for (const k of items) {
    const ratios: number[] = [];
    const skip = Math.max(1, Math.floor((k.w * k.h) / 300));
    for (let i = 0; i < k.w * k.h; i += skip) {
      const bg = px[(k.y + Math.floor(i / k.w)) * vp.width + k.x + (i % k.w)];
      if (!bg) continue;
      const T = luminance(bg.map((v, j) => k.c[j] * k.c[3] + v * (1 - k.c[3]))), B = luminance(bg);
      ratios.push((Math.max(T, B) + 0.05) / (Math.min(T, B) + 0.05));
    }
    const med = ratios.sort((a, b) => a - b)[ratios.length >> 1];
    const need = k.size >= 24 || (k.bold && k.size >= 18.66) ? 3 : 4.5;
    if (med < need) bad.push(`${where} 「${k.t}」 ${k.size}px ${med.toFixed(2)} : 1`);
  }
  return bad;
}
/**
 * A still picture to measure: this step's own stage is drawn (3 frames), then the render loop is held. On software GL
 * the meadow behind the panels takes ≈ 1 s per frame and every measurement waited for it; the next step starts the loop again.
 */
async function still(p: Page): Promise<void> {
  await settle(p);
  const running = await p.evaluate(() => { const a = (window as any).__spatial.app; if (a.lifecycle !== 'home') a.resume(); return a.running as boolean; });
  if (!running) return; // Home: already still
  await drawn(p);
  await p.evaluate(() => (window as any).__spatial.app.suspend());
}
/** buttons smaller than 44 × 44 CSS px (AC-UX-Q1) */
const small = (p: Page, where: string) => p.evaluate((where) => [...document.querySelectorAll<HTMLElement>('button, [role=switch]')].filter((b) => {
  const r = b.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden' && (r.width < 43.5 || r.height < 43.5);
}).map((b) => { const r = b.getBoundingClientRect(); return `${where} 「${b.textContent!.trim().slice(0, 14)}」 ${Math.round(r.width)} × ${Math.round(r.height)}`; }), where);

/** SIMULATED VIEWER (labelled) in front of ONE upright screen: the true eye follows the axis test / centre / direction prompts */
const installViewer = (p: Page) => p.evaluate(() => {
  const w = (window as any).__spatial, L = w.app.layout, h = L.viewportM.h as number;
  const IPD = 0.063, HFOV = 62, eye = { x: 0, y: h * 0.6, z: Math.max(0.3, h * 3) };
  const sim: any = ((window as any).__viewer = { x: 0, from: 0, to: 0, t0: 0, key: '' });
  const target = (): [string, number] => {
    const s = w.setup;
    if (s.axisActive) { const st = s.axisStatus?.state ?? 'CENTRE'; return [st, ({ LEFT: -0.08, RIGHT: 0.08, VALIDATE: -0.04 } as Record<string, number>)[st] ?? 0]; }
    if (s.direction && !s.direction.explored) { const left = s.direction.min !== undefined ? s.direction.min < -0.03 : sim.x < -0.05; return [left ? 'DIR_RIGHT' : 'DIR_LEFT', left ? 0.06 : -0.06]; }
    return ['HOLD', 0];
  };
  w.app.tracking.tracker.detect = (video: HTMLVideoElement) => {
    if (!video || video.readyState < 2) return null;
    const now = performance.now(), [k, to] = target();
    if (k !== sim.key || Math.abs(to - sim.to) > 0.0005) { sim.key = k; sim.from = sim.x; sim.to = to; sim.t0 = now + 400; }
    sim.x = sim.from + (sim.to - sim.from) * Math.min(1, Math.max(0, (now - sim.t0) / 700));
    const W = video.videoWidth || 640, H = video.videoHeight || 480, cam = L.camera.position as number[], f = W / 2 / Math.tan((HFOV * Math.PI) / 360);
    const proj = (q: number[]) => ({ x: (W / 2 - (f * (q[0] - cam[0])) / (q[2] - cam[2])) / W, y: (H / 2 - (f * (q[1] - cam[1])) / (q[2] - cam[2])) / H, z: 0 });
    const lms = new Array(478).fill(0).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
    lms[468] = proj([sim.x + IPD / 2, eye.y, eye.z]); lms[473] = proj([sim.x - IPD / 2, eye.y, eye.z]);
    lms[13] = lms[14] = lms[0] = proj([sim.x, eye.y - 0.07, eye.z + 0.01]);
    return { faces: [lms], matrices: [undefined], inferenceMs: 4 };
  };
});

test.describe('an ordinary single-screen phone', () => {
  test.use({ viewport: PHONE });
  const firstRun = async (p: Page) => { await open(p); await tap(p, 'welcome-start'); await tap(p, 'choose-phone'); };

  test('W01: 花園舞台 and 蝴蝶花園 have their garden, the butterflies their size', async ({ page }) => {
    await firstRun(page);
    await tap(page, 'setup-skip');
    await settle(page); // the builder takes its place under the character first
    for (const scene of ['meadow', 'garden']) {
      await tap(page, `scene-card-${scene}`);
      await page.waitForTimeout(900);
      const ground = await pixels(page, { x: 0, y: Math.round(PHONE.height * 0.78), width: PHONE.width, height: Math.round(PHONE.height * 0.2) }, true);
      const green = ground.filter(([r, g, b]) => g > 40 && g > r * 1.05 && g > b * 1.2).length / ground.length;
      expect(green, `${scene}: share of meadow in the lowest fifth of the screen`).toBeGreaterThan(0.6);
    }
    const spans = await page.evaluate(() => {
      const ps = (window as any).__spatial.app.scenes.proof;
      return ps.garden.bugs.map((b: any) => { b.rig.root.updateWorldMatrix(true, true); return b.rig.root.getWorldScale(b.rig.root.scale.clone()).x / ps.unit; }) as number[];
    });
    expect(spans.length).toBe(3);
    for (const s of spans) expect(s, 'butterfly scale in character heights').toBeLessThan(1.05);
  });

  test('W18: the simulated viewer always sees ground down to the edge of the screen', async ({ page }) => {
    await firstRun(page);
    await tap(page, 'setup-skip');
    await settle(page); // the builder takes its place under the character first
    await tap(page, 'scene-card-meadow');
    await page.waitForTimeout(600);
    const low = await page.evaluate(() => {
      const a = (window as any).__spatial.app, t = a.tracking;
      t.mode = 'MANUAL SIMULATION';
      t.simAuto = true;
      let eye = [0, Infinity, 0];
      for (let s = 0; s < 300; s++) { const e = [...t.sample(s * 1000, a.layout).world]; if (e[1] < eye[1]) eye = e; }
      t.simAuto = false; // hold the lowest view
      t.simEye = eye;
      a.markDirty();
      return { eye: eye[1], ground: a.layout.stageAnchor[1] as number };
    });
    expect(low.eye).toBeGreaterThan(low.ground);
    await page.waitForTimeout(600);
    const edge = await pixels(page, { x: 0, y: PHONE.height - 60, width: PHONE.width, height: 60 }, true);
    expect(edge.filter(([r, g, b]) => g > 40 && g > r * 1.05 && g > b * 1.2).length / edge.length).toBeGreaterThan(0.9);
  });

  test('W04: a card row in the builder and a settings row in the show are fully visible', async ({ page }) => {
    await firstRun(page);
    await tap(page, 'setup-skip');
    const share = (inner: string, outer: string) => page.evaluate(([i, o]) => { const a = document.querySelector(i)!.getBoundingClientRect(), b = document.querySelector(o)!.getBoundingClientRect(); return (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) / a.height; }, [inner, outer] as const);
    expect(await share('.scene-card', '.b-body'), 'scene card').toBeGreaterThan(0.99);
    await tap(page, 'builder-next');
    expect(await share('.char-card2', '.b-body'), 'character card').toBeGreaterThan(0.99);
    await tap(page, 'builder-next');
    await tap(page, 'builder-go');
    await expect.poll(() => step(page)).toBe('show');
    await tap(page, 'bar-more');
    await settle(page);
    expect(await share('[data-testid=set-home]', '.csheet'), '返回主畫面').toBeGreaterThan(0.99);
    // never over the character (Directive 06 §5.2)
    const cover = await page.evaluate(() => { const z = (window as any).__spatial.consumer.state; return { sheet: document.querySelector('.csheet')!.getBoundingClientRect().top, feet: z.cpa?.bottom ?? null }; });
    expect(cover.feet).not.toBeNull();
    expect(cover.sheet).toBeGreaterThanOrEqual(cover.feet!);
  });

  for (const [name, view] of [['Safari with its toolbars', { width: 393, height: 659 }], ['landscape', { width: 844, height: 390 }]] as const)
    test(`W21: ${name} — card names and the first settings row are visible without scrolling`, async ({ page }) => {
      await page.setViewportSize(view);
      await firstRun(page);
      await tap(page, 'setup-skip');
      await settle(page);
      const seen = (sel: string, box: string) => page.evaluate(([s, b]) => { const r = document.querySelector(s)!.getBoundingClientRect(), o = document.querySelector(b)!.getBoundingClientRect(); return r.height > 0 && r.top >= o.top - 1 && r.bottom <= o.bottom + 1; }, [sel, box] as const);
      expect(await seen('.scene-card b', '.b-body'), 'scene name').toBe(true);
      await tap(page, 'builder-next');
      expect(await seen('.char-card2 b', '.b-body'), 'character name').toBe(true);
      await tap(page, 'builder-next');
      await tap(page, 'builder-go');
      await expect.poll(() => step(page)).toBe('show');
      await tap(page, 'bar-more');
      await settle(page);
      expect(await seen('[data-testid=set-home]', '.csheet'), '返回主畫面').toBe(true);
      expect(await seen('[data-testid=sheet-close]', '.csheet'), 'close').toBe(true);
    });

  test('W03 / W05 / W09 / W13: the camera steps fit one screen', async ({ page }) => {
    await firstRun(page);
    await tap(page, 'enable-camera');
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.tracking.camera.state), { timeout: 60_000 }).toBe('active');
    /** the camera step as drawn for a tracking state (set and read in one go, before the next tracker result) */
    const drawn = (o: { status: string; axis?: boolean; noFaceMs?: number }) => page.evaluate((o) => {
      const w = (window as any).__spatial, ui = w.setupUi;
      w.app.tracking.stats.status = o.status;
      w.setup.axisActive = !!o.axis;
      if (o.noFaceMs) ui.noFaceSince = performance.now() - o.noFaceMs;
      ui.render();
      const q = (s: string) => document.querySelector<HTMLElement>(s)!;
      const target = w.app.scenes.proof.centreTarget;
      const r = {
        text: `${q('.setup-body').innerText} ${q('.setup-stage').textContent}`, side: !!q('[data-testid=change-side]'), diagram: !!q('.setup .stage-diagram, .setup-stage .stage-diagram'),
        mark: target.visible && target.children.length > 0,
        buttons: [...document.querySelectorAll<HTMLElement>('.setup button')].filter((b) => b.getBoundingClientRect().height > 0).map((b) => ({ t: b.textContent!.trim(), h: Math.round(b.getBoundingClientRect().height) })),
      };
      w.setup.axisActive = false;
      return r;
    }, o);
    const centre = await drawn({ status: 'tracking' });
    expect(centre.text).toContain('中央標記');
    expect(centre.mark, 'the mark the text names').toBe(true);
    expect(centre.side, 'a camera-side link (leads to the fold angle)').toBe(false);
    expect(centre.diagram, 'the folded-phone diagram').toBe(false);
    const moving = await drawn({ status: 'tracking', axis: true });
    for (const b of [...centre.buttons, ...moving.buttons]) expect(b.h, `「${b.t}」 height`).toBeGreaterThanOrEqual(44);
    const lost = await drawn({ status: 'searching', noFaceMs: 9000 });
    expect(lost.text).toContain('搵唔到你個樣');
    for (const s of [centre, moving, lost]) expect(s.text).not.toMatch(/摺|平放|鏡頭位置/);
    const labels = lost.buttons.map((b) => b.t);
    for (const [, name] of lost.text.matchAll(/「([^」]+)」/g)) expect(labels, `「${name}」 is on the screen`).toContain(name);
  });

  test('W02: 重新校準 opens the camera steps, not the ones for a fold', async ({ page }) => {
    await returning(page, { cal: { deviceProfile: 'generic-phone', displayMode: 'single' } });
    await tap(page, 'home-settings');
    await tap(page, 'set-recalibrate');
    await expect.poll(() => step(page)).toBe('camera');
  });

  test('W02 / W20: the first set-up and 重新校準 use the same camera steps (simulated viewer)', async ({ page }) => {
    test.skip(!!process.env.CI && !GPU, 'the axis test needs 4 camera samples in 350 ms; software GL on CI tracks at 7 – 9 Hz → NOT RUN there (local run)');
    test.setTimeout(240_000);
    await firstRun(page);
    const calibrate = async (what: string) => {
      expect(await step(page), what).toBe('camera');
      if (await visible(page, 'enable-camera')) await tap(page, 'enable-camera');
      await installViewer(page);
      await tap(page, 'axis-test');
      await expect(page.getByTestId('dir-correct')).toBeEnabled({ timeout: 90_000 });
      await tap(page, 'dir-correct');
      await tap(page, 'to-position');
      if (GPU) await expect.poll(() => step(page), { timeout: 60_000 }).toBe('done');
    };
    await calibrate('first set-up');
    if (GPU) await tap(page, 'done-home');
    else await tap(page, 'hud-continue'); // 稍後再試，返主畫面
    await expect(page.getByTestId('home')).toBeVisible();
    if (GPU) await expect(page.getByTestId('home-cal-status')).toHaveText('● 已校準 · 頭部追蹤可用');
    await tap(page, 'home-settings');
    await tap(page, 'set-recalibrate');
    await calibrate('重新校準');
    if (!GPU) return;
    await tap(page, 'done-home'); // W20: READY by itself, with the simulated viewer in front of the screen
    await showEntry(page);
    await expect.poll(() => step(page), { timeout: 60_000 }).toBe('show');
    expect(await page.evaluate(() => { const t = (window as any).__spatial.app.tracking; return `${t.mode}/${t.stats.status}`; })).toBe('LIVE CAMERA/tracking');
    await page.waitForTimeout(3000);
    await expect(page.locator('.show-hint.on')).toHaveCount(0);
  });
});

test.describe('every device', () => {
  test('W06: the position hint waits while a sheet is open and is not squeezed', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 393, height: 852 });
    await returning(page);
    await showEntry(page);
    await tap(page, 'hud-continue');
    const hint = page.locator('.show-hint.on');
    await expect(hint).toBeVisible({ timeout: 30_000 }); // no face for 2 s: one instruction
    const b = (await hint.boundingBox())!;
    const lines = await hint.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size; });
    expect(lines === 1 || b.width > 330, `${lines} lines at ${Math.round(b.width)} px`).toBe(true);
    await tap(page, 'bar-more');
    await settle(page);
    await expect(hint).toBeHidden();
    const at = (await page.getByTestId('set-home').boundingBox())!;
    expect(await page.evaluate(([x, y]) => (document.elementFromPoint(x, y) as HTMLElement).dataset.testid, [at.x + at.width / 2, at.y + at.height / 2] as const)).toBe('set-home');
    await tap(page, 'set-home');
    await expect.poll(() => step(page)).toBe('home');
  });

  test('W17: 重新校準 from 蝴蝶花園 shows the calibration picture on the plain stage, then the garden again', async ({ page }) => {
    await returning(page, { prefs: { scene: 'garden', tracking: false } });
    await showEntry(page);
    await expect.poll(() => step(page)).toBe('show');
    const decor = () => page.evaluate(() => { const s = (window as any).__spatial.app.scenes.proof; return { garden: !!s.garden, scene: s.consumerScene as string }; });
    expect(await decor()).toEqual({ garden: true, scene: 'garden' });
    await tap(page, 'bar-more');
    await tap(page, 'set-recalibrate');
    await expect.poll(() => step(page)).toBe('vcal');
    await settle(page);
    expect((await decor()).garden, 'garden over the calibration lines').toBe(false);
    const px = await pixels(page, { x: 0, y: 250, width: INNER.width, height: 550 }, true);
    expect(px.filter(([r, g, b]) => g > 60 && g > r * 1.15 && g > b * 1.4).length / px.length, 'share of green').toBeLessThan(0.02);
    await page.evaluate(() => (window as any).__spatial.setup.go('camera')); // the advanced steps too
    await settle(page);
    expect((await decor()).garden).toBe(false);
    await tap(page, 'setup-skip');
    await expect.poll(async () => (await decor()).garden).toBe(true);
  });

  test('W07: viewing position on the outer display — the actions are always visible', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(OUTER);
    await returning(page);
    await showEntry(page);
    await page.getByTestId('hud-continue').waitFor({ state: 'attached' });
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.setup.camCheck?.state), { timeout: 60_000 }).toBe('ok');
    await settle(page);
    const r = await page.evaluate(() => { const hud = document.querySelector('.guide-hud')!.getBoundingClientRect(); return { hud: [hud.top, hud.bottom], text: document.querySelector('[data-testid=guide-instruction]')!.textContent, buttons: [...document.querySelectorAll<HTMLElement>('.guide-hud > .hud-actions button')].filter((b) => !b.hidden).map((b) => { const q = b.getBoundingClientRect(); return { t: b.textContent, top: q.top, bottom: q.bottom }; }) }; });
    expect(r.text!.length).toBeGreaterThan(30); // control: the long message
    expect(r.buttons.length).toBeGreaterThanOrEqual(3);
    for (const b of r.buttons) {
      expect(b.top, `「${b.t}」`).toBeGreaterThanOrEqual(r.hud[0]);
      expect(b.bottom, `「${b.t}」`).toBeLessThanOrEqual(Math.min(r.hud[1], OUTER.height) + 0.5);
    }
  });

  test('W08 / W09: set-up on the inner display — readable text, touch targets ≥ 44 px', async ({ page }) => {
    test.setTimeout(180_000);
    const bad: string[] = [], tiny: string[] = [];
    const check = async (where: string) => { await still(page); bad.push(...(await unreadable(page, where))); tiny.push(...(await small(page, where))); };
    await open(page);
    await check('welcome');
    await tap(page, 'welcome-start');
    await check('device');
    await tap(page, 'choose-duo');
    await check('placement');
    await tap(page, 'placement-done');
    await check('side');
    await tap(page, 'side-left');
    await check('hinge');
    await page.locator('.setup .choice-card.suggest').first().tap();
    await check('crease');
    await tap(page, 'crease-ok');
    await check('visual calibration');
    expect(bad).toEqual([]);
    expect(tiny).toEqual([]);
  });

  test('W08 / W09: the screen-size step and the ruler in a cut view — readable text, touch targets ≥ 44 px', async ({ page }) => {
    test.setTimeout(180_000);
    const bad: string[] = [], tiny: string[] = [];
    const check = async (where: string) => { await still(page); bad.push(...(await unreadable(page, where))); tiny.push(...(await small(page, where))); };
    await page.setViewportSize(OUTER);
    await open(page);
    await tap(page, 'welcome-start');
    await tap(page, 'choose-duo');
    await page.evaluate(() => (window as any).__spatial.setup.go('scale'));
    await check('screen size');
    await tap(page, 'scale-ruler');
    await check('ruler');
    expect(bad).toEqual([]);
    expect(tiny).toEqual([]);
  });

  test('W08 / W09: Home, settings, builder — readable text, touch targets ≥ 44 px', async ({ page }) => {
    test.setTimeout(180_000);
    const bad: string[] = [], tiny: string[] = [];
    const check = async (where: string) => { await still(page); bad.push(...(await unreadable(page, where))); tiny.push(...(await small(page, where))); };
    await returning(page, { prefs: { tracking: false } });
    await check('home');
    await tap(page, 'home-settings');
    await check('settings');
    await tap(page, 'sheet-close');
    await tap(page, 'home-start');
    await check('scene');
    await tap(page, 'builder-next');
    await check('character');
    await tap(page, 'builder-next');
    await check('options');
    await tap(page, 'builder-go');
    await expect.poll(() => step(page)).toBe('show');
    await tap(page, 'bar-switch');
    await check('switch');
    expect(bad).toEqual([]);
    expect(tiny).toEqual([]);
  });

  test('U2: the texts stay readable on the bright 光之舞台', async ({ page }) => {
    test.setTimeout(180_000);
    const bad: string[] = [];
    await returning(page, { prefs: { scene: 'light', tracking: false } });
    await tap(page, 'home-start');
    await still(page);
    bad.push(...(await unreadable(page, 'scene')));
    await tap(page, 'builder-next');
    await tap(page, 'builder-next');
    await tap(page, 'builder-go');
    await expect.poll(() => step(page)).toBe('show');
    await still(page);
    expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.lightShown)).toBe(true);
    bad.push(...(await unreadable(page, 'show')));
    expect(bad).toEqual([]);
  });

  test('W10: three.js has nothing to warn about', async ({ page }) => {
    const warnings: string[] = [];
    page.on('console', (m) => { if (/THREE\./.test(m.text())) warnings.push(m.text()); });
    await returning(page, { prefs: { tracking: false } });
    await showEntry(page);
    await expect.poll(() => step(page)).toBe('show');
    await page.waitForTimeout(800);
    expect(warnings).toEqual([]);
  });

  test('W11: a damaged local file and a broken download are explained in Chinese', async ({ page, context }) => {
    await returning(page, { prefs: { tracking: false } });
    const broken = { name: 'broken.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from('not a gltf file at all') };
    const message = () => page.locator('.toast.error').last().textContent();
    const english = /Unexpected|not valid|JSON|Failed|fetch|error/i;
    for (const offline of [false, true]) {
      await context.setOffline(offline);
      await page.locator('input[type=file]').setInputFiles(broken);
      await expect(page.locator('.toast.error').last()).toContainText('broken');
      const t = await message();
      expect(t).toContain('未能開啟「broken」');
      expect(t).not.toMatch(english);
      expect(t).not.toContain('連線');
      await expect(page.locator('.toast.error')).toHaveCount(0, { timeout: 15_000 });
    }
    await context.setOffline(false);
    await page.route('**/characters/**/*.vrm', (r) => r.abort());
    await tap(page, 'home-start');
    await tap(page, 'builder-next');
    await tap(page, 'char-card-mint');
    await expect(page.locator('.toast.error').last()).toContainText('未能下載「Mint」');
    expect(await message()).not.toMatch(english);
    expect(await page.evaluate(() => (window as any).__spatial.app.character.info?.name)).toBe('Seed-san'); // the character on stage stays
  });

  test('W12: 查看問題 has no status codes', async ({ page }) => {
    test.setTimeout(120_000);
    await returning(page);
    await showEntry(page);
    await tap(page, 'hud-problems');
    const list = page.getByTestId('hud-problem-list');
    await expect(list).toContainText('未通過嘅檢查');
    expect(await list.textContent()).not.toMatch(/PASS|ADJUST|UNVERIFIED|UNAVAILABLE|FAIL/);
  });
});
