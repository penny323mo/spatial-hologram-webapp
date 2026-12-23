/**
 * Project review 2026-12-22 (docs/REVIEW_2026_12_22.md) — browser reproductions, one test per defect, written to FAIL on
 * the reviewed build db544eb. CONTROLLED SENSOR INPUT (labelled): Chromium's fake camera (no face). Real taps for user
 * actions; app internals are only read, or named where a test has to call them.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';

const FX = JSON.parse(readFileSync('tests/e2e/fixtures/d07-storage.json', 'utf8'));
const VIEW = { width: 669, height: 951 };
test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium: fake camera, service worker, wake lock');
test.use({ viewport: VIEW, deviceScaleFactor: 1, hasTouch: true, permissions: ['camera'], launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });

const S = (p: Page) => p.evaluate(() => { const w = (window as any).__spatial; return { step: w.setup.step as string, camera: w.app.tracking.camera.state as string, role: w.app.tracking.identity.role as string }; });
async function returning(p: Page, o: { prefs?: object; character?: string } = {}) {
  await p.addInitScript(({ cal, prefs, character }) => {
    if (localStorage.getItem('rv-seeded')) return;
    localStorage.setItem('rv-seeded', '1');
    localStorage.setItem('spatial-hologram.calibration', JSON.stringify(cal));
    localStorage.setItem('spatial-hologram.experience', JSON.stringify({ scene: 'dots', motion: 'Static', tracking: true, controls: true, shown: true, ...prefs }));
    localStorage.setItem('spatial-hologram.welcomed', '1');
    if (character) localStorage.setItem('spatial-hologram.character', character);
  }, { cal: FX.calibration, prefs: o.prefs ?? {}, character: o.character ?? '' });
  await p.goto('./');
  await p.waitForFunction(() => (window as any).__spatial?.consumer);
}
async function tap(p: Page, id: string) {
  const el = p.getByTestId(id);
  await el.waitFor({ state: 'visible', timeout: 30_000 });
  await el.evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
  const b = (await el.boundingBox())!;
  await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
}
const toShowEntry = async (p: Page) => { await tap(p, 'home-start'); await tap(p, 'builder-next'); await tap(p, 'builder-next'); await tap(p, 'builder-go'); };
const cameraLive = (p: Page) => expect.poll(async () => { const s = await S(p); return `${s.camera}/${s.role}`; }, { timeout: 60_000 }).toBe('active/other');

test.describe('calibration and stage', () => {
  test.use({ serviceWorkers: 'block' });
  for (const [name, view] of [['landscape', { width: 951, height: 669 }], ['a narrow window', { width: 420, height: 951 }]] as const)
    test(`V01: ${name} while the camera is on keeps the stored calibration`, async ({ page }) => {
      test.setTimeout(120_000);
      await returning(page);
      await toShowEntry(page);
      await cameraLive(page);
      await page.setViewportSize(view);
      await page.waitForTimeout(1200);
      await page.setViewportSize(VIEW);
      await page.waitForTimeout(800);
      await page.reload();
      await page.waitForFunction(() => (window as any).__spatial?.consumer);
      await expect(page.getByTestId('home-cal-status')).toHaveText('● 已校準 · 頭部追蹤可用');
    });
  test('V01: opened on the outer display, then unfolded — still calibrated', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 393, height: 852 });
    await returning(page);
    await tap(page, 'home-resume');
    await cameraLive(page);
    await page.waitForTimeout(1200);
    await page.setViewportSize(VIEW);
    await page.reload();
    await page.waitForFunction(() => (window as any).__spatial?.consumer);
    await expect(page.getByTestId('home-cal-status')).toHaveText('● 已校準 · 頭部追蹤可用');
  });
  test('V03: a resize or a changed setting never changes the character\'s size', async ({ page }) => {
    await returning(page, { prefs: { tracking: false } });
    await page.waitForFunction(() => (window as any).__spatial.app.character.loaded, null, { timeout: 60_000 });
    await toShowEntry(page);
    await expect.poll(async () => (await S(page)).step).toBe('show');
    const scale = () => page.evaluate(() => (window as any).__spatial.app.character.root.scale.x as number);
    const before = await scale();
    await page.setViewportSize({ width: 669, height: 900 });
    await page.waitForTimeout(300);
    await page.setViewportSize(VIEW);
    await page.waitForTimeout(500);
    expect(await scale()).toBeCloseTo(before, 9);
    await tap(page, 'bar-more');
    await tap(page, 'set-light-low');
    await page.waitForTimeout(500);
    expect(await scale()).toBeCloseTo(before, 9);
  });
  test('V04: a first character download that was left behind starts again in the builder', async ({ page }) => {
    test.setTimeout(120_000);
    let requests = 0;
    const release: (() => void)[] = [];
    await page.route('**/characters/**/*.vrm', async (r) => {
      if (++requests === 1) await new Promise<void>((ok) => release.push(ok)); // the first download never gets through
      await r.continue().catch(() => {});
    });
    await returning(page, { character: 'characters/extra/vita.vrm' });
    await tap(page, 'home-resume');
    await cameraLive(page);
    await tap(page, 'hud-recalibrate');
    await tap(page, 'vc-cancel');
    await expect.poll(async () => (await S(page)).step).toBe('home');
    await tap(page, 'home-start');
    await tap(page, 'builder-next');
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.characterState), { timeout: 60_000 }).toBe('ready');
    expect(requests).toBe(2);
    release.forEach((f) => f());
  });
  test('V12: the developer diagnostics export does not contain the camera deviceId', async ({ page }) => {
    test.setTimeout(120_000);
    await returning(page);
    await toShowEntry(page);
    await cameraLive(page);
    await tap(page, 'hud-continue');
    const r = await page.evaluate(() => { const a = (window as any).__spatial.app; const id = a.tracking.identity.deviceId as string; return { id, bound: a.cal.cameraProfiles.other.boundDeviceId as string, text: JSON.stringify(a.diagnosticsSnapshot()) }; });
    expect(r.id.length).toBeGreaterThan(8);
    expect(r.bound).toBe(r.id); // control: the profile IS bound to this camera
    expect(r.text).not.toContain(r.id);
  });
  test('V19: a change of another setting does not restart the hinge source', async ({ page }) => {
    await returning(page);
    const n = await page.evaluate(() => {
      const a = (window as any).__spatial.app;
      a.calibration.update({ imuModel: { slope: 1, offset: 90, refPitch: 0, validationErrorDeg: 1, version: 1 } });
      let calls = 0;
      const real = a.hinge.select.bind(a.hinge);
      a.hinge.select = (why: string) => { calls++; return real(why); };
      a.calibration.update({ faceLight: 'low' });
      const unrelated = calls;
      a.calibration.update({ imuModel: { slope: 1.1, offset: 90, refPitch: 0, validationErrorDeg: 1, version: 1 } });
      return { unrelated, newModel: calls - unrelated };
    });
    expect(n).toEqual({ unrelated: 0, newModel: 1 });
  });
});

test.describe('screens', () => {
  test.use({ serviceWorkers: 'block' });
  test('V06: the show asks to keep the screen on and lets it go on the way back', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as any;
      w.__locks = [];
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const l = { released: false, addEventListener() {}, async release() { l.released = true; } }; w.__locks.push(l); return l; } } });
    });
    await returning(page, { prefs: { tracking: false } });
    const held = () => page.evaluate(() => (window as any).__locks.filter((l: any) => !l.released).length);
    expect(await held()).toBe(0);
    await toShowEntry(page);
    await expect.poll(held).toBe(1);
    await tap(page, 'bar-back');
    await expect.poll(held).toBe(0);
  });
  test('V13: the picker credits the chosen character; 設定 lists every credit', async ({ page }) => {
    await returning(page, { prefs: { tracking: false } });
    await page.waitForFunction(() => (window as any).__spatial.app.character.loaded, null, { timeout: 60_000 });
    await tap(page, 'home-start');
    await tap(page, 'builder-next');
    await expect(page.getByTestId('char-credit')).toContainText('VirtualCast, Inc.');
    await expect(page.getByTestId('char-credit')).toBeVisible();
    await tap(page, 'builder-back');
    await tap(page, 'builder-back');
    await tap(page, 'home-settings');
    const all = page.getByTestId('set-credits');
    for (const t of ['VirtualCast, Inc.', 'AvatarSample_B', '千駄ヶ谷 篠', 'Vivi', 'Vita', 'Darkness Shibu', 'MediaPipe']) await expect(all).toContainText(t);
  });
  test('V15: still screens run no animation loop (a device with a GPU)', async ({ page }) => {
    await page.addInitScript(() => {
      // SEAM: report a hardware renderer, so the blur watch behaves as on a phone (software GL switches it off)
      const get = WebGL2RenderingContext.prototype.getParameter;
      WebGL2RenderingContext.prototype.getParameter = function (k: number) { return k === 37446 || k === 7937 ? 'Apple GPU' : get.call(this, k); };
      const w = window as any, raf = window.requestAnimationFrame.bind(window);
      w.__raf = 0;
      window.requestAnimationFrame = (f) => { w.__raf++; return raf(f); };
    });
    await returning(page, { prefs: { tracking: false } });
    await page.waitForFunction(() => !(window as any).__spatial.app.running, null, { timeout: 60_000 });
    await page.waitForTimeout(1000);
    const perSecond = () => page.evaluate(async () => { const w = window as any, n = w.__raf; await new Promise((r) => setTimeout(r, 2000)); return (w.__raf - n) / 2; });
    expect(await perSecond()).toBeLessThan(2);
    const watching = () => page.evaluate(() => (window as any).__spatial.consumer.blurWatching as boolean);
    expect(await watching()).toBe(false);
    await tap(page, 'home-start'); // control: with a glass panel up the watch runs …
    // (software GL: the watch itself ends after its first slow second and drops the blur — that also shows it ran)
    await expect.poll(() => page.evaluate(() => { const c = (window as any).__spatial.consumer; return c.blurWatching || c.blurFallback; }), { intervals: [20, 50, 100], timeout: 20_000 }).toBe(true);
    await tap(page, 'builder-back'); // … and it ends with the panel
    await expect.poll(watching).toBe(false);
    await page.waitForFunction(() => !(window as any).__spatial.app.running, null, { timeout: 30_000 });
    expect(await perSecond()).toBeLessThan(2);
  });
  test('V15: a blur watch that ends on slow frames says that it ended', async ({ page }) => {
    await page.addInitScript(() => {
      // SEAM: a hardware renderer by name (the watch runs) that delivers a frame only every 450 ms (it must drop the blur)
      const get = WebGL2RenderingContext.prototype.getParameter;
      WebGL2RenderingContext.prototype.getParameter = function (k: number) { return k === 37446 || k === 7937 ? 'Apple GPU' : get.call(this, k); };
      window.requestAnimationFrame = (f) => window.setTimeout(() => f(performance.now()), 450);
      window.cancelAnimationFrame = (id) => window.clearTimeout(id);
    });
    await returning(page, { prefs: { tracking: false } });
    await tap(page, 'home-start');
    const blur = () => page.evaluate(() => { const c = (window as any).__spatial.consumer; return { why: c.blurFallbackWhy as string, watching: c.blurWatching as boolean }; });
    await expect.poll(async () => (await blur()).why, { timeout: 30_000 }).toBe('slow-frames');
    expect((await blur()).watching).toBe(false);
  });
  test('V16: 畫質 is remembered like 幀率', async ({ page }) => {
    await returning(page);
    await tap(page, 'home-settings');
    await tap(page, 'set-quality-low');
    await page.reload();
    await page.waitForFunction(() => (window as any).__spatial?.consumer);
    expect(await page.evaluate(() => ({ p: (window as any).__spatial.app.perf.preference, l: (window as any).__spatial.app.perf.current.level }))).toEqual({ p: 'low', l: 1 });
    await tap(page, 'home-settings');
    await expect(page.getByTestId('set-quality-low')).toHaveAttribute('aria-pressed', 'true');
  });
  test('V28: consumers read Traditional Chinese (low light, camera, graphics context)', async ({ page }) => {
    await returning(page, { prefs: { tracking: false } });
    await toShowEntry(page);
    await expect.poll(async () => (await S(page)).step).toBe('show');
    // app internals: the states a consumer meets, without a dark room or a lost GPU
    const seen = await page.evaluate(async () => {
      const w = (window as any).__spatial, t = w.app.tracking, chip = document.querySelector('.hud-top .chip.warn')!;
      const texts: string[] = [];
      t.mode = 'LIVE CAMERA'; t.stats.lowLight = true; w.app.emit('tracking'); texts.push(chip.textContent!);
      t.stats.lowLight = false; t.stats.status = 'error'; w.app.emit('tracking'); texts.push(chip.textContent!);
      t.mode = 'STATIC VIEW'; t.stats.status = 'off';
      w.app.emit('context-lost'); w.app.emit('context-restored');
      return [...texts, ...[...document.querySelectorAll('.toast')].map((e) => e.firstChild!.textContent!)];
    });
    expect(seen.length).toBeGreaterThanOrEqual(4);
    for (const t of seen) expect(t).not.toMatch(/[A-Za-z]{4,}/);
  });
});

// ------------------------------------------------------------------------------------------ service worker
const BASE = '/spatial-hologram-webapp/';
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.jpg': 'image/jpeg', '.png': 'image/png' };
test.describe('service worker: one version at a time', () => {
  test.describe.configure({ mode: 'default' }); // one server per worker; a failure does not skip the rest
  let server: Server, url = '', tmp = '', root = 'v1', nav: 'ok' | 'stall' | '503' = 'ok', heldVrm: (() => void) | null = null, holdVrm = false, log: string[] = [];
  /** a version of THIS build: only the files that differ are stored; everything else is served from dist/ */
  function version(name: string, id: string, files: Record<string, (s: string) => string>) {
    mkdirSync(join(tmp, name), { recursive: true });
    let sw = readFileSync('dist/sw.js', 'utf8').replace(/const VERSION = '[^']+'/, `const VERSION = '${id}'`);
    for (const [f, edit] of Object.entries(files)) {
      const t = edit(readFileSync(join('dist', f), 'utf8'));
      mkdirSync(dirname(join(tmp, name, f)), { recursive: true });
      writeFileSync(join(tmp, name, f), t);
      const hash = createHash('sha256').update(t).digest('hex').slice(0, 32);
      for (const k of f === 'index.html' ? ['./', f] : [f]) sw = sw.split(`"${k}":"`).map((part, i) => (i ? hash + part.slice(32) : part)).join(`"${k}":"`);
    }
    writeFileSync(join(tmp, name, 'sw.js'), sw);
  }
  const mark = (v: string) => ({ 'index.html': (s: string) => s.replace(/<html /, `<html data-ver="${v}" `), 'mediapipe/LICENSE.txt': (s: string) => `${v}\n${s}` });
  test.beforeAll(async () => {
    test.skip(!existsSync('dist/sw.js'), 'needs a production build in dist/');
    tmp = mkdtempSync(join(tmpdir(), 'rv-sw-'));
    version('v1', 'aaaaaaaaaaaa', mark('v1'));
    version('v2', 'bbbbbbbbbbbb', mark('v2'));
    server = createServer((q, r: ServerResponse) => {
      const path = decodeURIComponent((q.url ?? '/').split('?')[0]);
      if (!path.startsWith(BASE)) return void r.writeHead(404).end();
      const f = path.slice(BASE.length) || 'index.html';
      log.push(f);
      if (q.headers['sec-fetch-dest'] === 'document' || (f === 'index.html' && q.headers['sec-fetch-mode'] === 'navigate')) {
        if (nav === 'stall') return; // the network never answers
        if (nav === '503') return void r.writeHead(503, { 'content-type': 'text/html' }).end('<h1>503</h1>');
      }
      const own = join(tmp, root, f), file = existsSync(own) ? own : join('dist', f);
      if (!existsSync(file) || !statSync(file).isFile()) return void r.writeHead(404).end();
      const body = readFileSync(file);
      r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'content-length': body.length, 'cache-control': 'no-cache' });
      if (!(holdVrm && f.endsWith('.vrm'))) return void r.end(body);
      const half = body.length >> 1; // the first half, then nothing until the test lets it go on
      r.write(body.subarray(0, half));
      heldVrm = () => r.end(body.subarray(half));
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    url = `http://localhost:${(server.address() as { port: number }).port}${BASE}`;
  });
  test.afterAll(async () => { server?.closeAllConnections(); await new Promise<void>((ok) => (server ? server.close(() => ok()) : ok())); if (tmp) rmSync(tmp, { recursive: true, force: true }); });
  test.beforeEach(() => { root = 'v1'; nav = 'ok'; holdVrm = false; heldVrm = null; log = []; });
  const ready = (p: Page) => p.waitForFunction(() => (window as any).__spatial?.app?.offline?.state?.kind === 'ready', null, { timeout: 90_000 });
  const ver = (p: Page) => p.evaluate(async () => ({ page: document.documentElement.dataset.ver, file: (await (await fetch('mediapipe/LICENSE.txt')).text()).split('\n')[0], caches: (await caches.keys()).filter((k) => k.startsWith('spatial-hologram-')).length }));
  /** the installed app (v1), closed; the browser's own update checks have settled */
  async function installed(ctx: BrowserContext) {
    const p = await ctx.newPage();
    await p.goto(url);
    await ready(p);
    await p.reload();
    await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    await ready(p);
    await p.waitForTimeout(2500);
    await p.close();
    await new Promise((r) => setTimeout(r, 1500));
    log = [];
  }
  const offer = (p: Page) => p.locator('.toast button', { hasText: '重新載入' });

  test('V09 / V11: the page and its files are one version; the update re-uses unchanged files', async ({ context }) => {
    test.setTimeout(180_000);
    await installed(context);
    root = 'v2';
    const p = await context.newPage();
    await p.goto(url);
    await p.waitForFunction(() => (window as any).__spatial?.consumer);
    expect(await ver(p)).toMatchObject({ page: 'v1', file: 'v1' });
    await offer(p).waitFor({ timeout: 90_000 });
    expect(log.filter((f) => /\.(wasm|task|vrm)$/.test(f))).toEqual([]); // 29.6 MB of unchanged files: not downloaded again
    expect(log).toContain('mediapipe/LICENSE.txt'); // control: the changed file was
    await Promise.all([p.waitForEvent('load'), offer(p).click()]);
    await ready(p);
    expect(await ver(p)).toEqual({ page: 'v2', file: 'v2', caches: 1 });
  });
  test('V10: a network that never answers, or answers 503, does not stop the installed app', async ({ context }) => {
    test.setTimeout(180_000);
    await installed(context);
    for (const how of ['stall', '503'] as const) {
      nav = how;
      const p = await context.newPage();
      const r = await p.goto(url, { timeout: 15_000 });
      expect(r!.status(), how).toBe(200);
      await p.waitForFunction(() => (window as any).__spatial?.consumer, null, { timeout: 15_000 });
      await p.close();
    }
  });
  test('V25: a character download shows its progress and is stored for offline use', async ({ context }) => {
    test.setTimeout(180_000);
    await installed(context);
    holdVrm = true;
    const p = await context.newPage();
    await p.goto(url);
    await p.waitForFunction(() => (window as any).__spatial?.app?.character?.loaded, null, { timeout: 60_000 });
    await p.getByTestId('welcome-demo').click();
    await p.getByTestId('builder-next').click();
    await p.getByTestId('char-card-vita').click();
    // half of the file has been sent and the rest is held back: its share must be on screen now, not after the whole file
    const shown = () => p.evaluate(() => { const a = (window as any).__spatial.app; return a.loadingUrl ? (a.characterProgress as number) : -1; });
    await expect.poll(shown, { timeout: 60_000 }).toBeGreaterThan(0.3);
    expect(await shown()).toBeLessThan(0.9); // control: still loading
    heldVrm!();
    await expect.poll(() => p.evaluate(() => (window as any).__spatial.app.characterUrl), { timeout: 60_000 }).toBe('characters/extra/vita.vrm');
    await expect.poll(() => p.evaluate(async () => !!(await (await caches.open('spatial-characters-v1')).match(new URL('characters/extra/vita.vrm', location.href).href))), { timeout: 20_000 }).toBe(true);
    await expect(p.getByTestId('char-net-vita')).toHaveText('已下載', { timeout: 15_000 });
  });
  test('V26: a waiting version is offered again after a reload, and in 設定', async ({ context }) => {
    test.setTimeout(180_000);
    await installed(context);
    root = 'v2';
    const p = await context.newPage();
    await p.goto(url);
    await offer(p).waitFor({ timeout: 90_000 });
    await p.reload(); // the offer was not taken
    await p.waitForFunction(() => (window as any).__spatial?.consumer);
    await offer(p).waitFor({ timeout: 15_000 });
    await p.getByTestId('welcome-demo').click();
    await p.getByTestId('builder-back').click();
    await p.getByTestId('home-settings').click();
    await Promise.all([p.waitForEvent('load'), p.getByTestId('set-update').click()]);
    await ready(p);
    expect(await ver(p)).toMatchObject({ page: 'v2', file: 'v2' });
  });
  test('V26: an app that comes back after a long time looks for a new version', async ({ context }) => {
    test.setTimeout(180_000);
    await context.addInitScript(() => { const w = window as any, now = Date.now.bind(Date); w.__skew = 0; Date.now = () => now() + w.__skew; });
    await installed(context);
    const p = await context.newPage();
    await p.goto(url);
    await ready(p);
    await p.waitForTimeout(2500);
    root = 'v2';
    const back = () => p.evaluate(() => { for (const v of ['hidden', 'visible']) { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); } });
    await back(); // at once: no request
    await p.waitForTimeout(1500);
    await expect(offer(p)).toHaveCount(0);
    await p.evaluate(() => { (window as any).__skew = 2 * 3600_000; });
    await back();
    await offer(p).waitFor({ timeout: 90_000 });
  });
  test('V09: a damaged download is not installed', async ({ context }) => {
    test.setTimeout(180_000);
    await installed(context);
    version('v3', 'cccccccccccc', { ...mark('v3'), 'index.html': mark('v1')['index.html'] });
    writeFileSync(join(tmp, 'v3', 'mediapipe/LICENSE.txt'), 'not what the manifest says'); // e.g. an old copy from a CDN edge
    root = 'v3';
    const p = await context.newPage();
    await p.goto(url);
    await ready(p);
    await expect.poll(() => log.filter((f) => f === 'mediapipe/LICENSE.txt').length, { timeout: 60_000 }).toBeGreaterThan(0);
    await p.waitForTimeout(2500);
    await expect(offer(p)).toHaveCount(0);
    expect(await ver(p)).toMatchObject({ page: 'v1', file: 'v1' });
  });
});
