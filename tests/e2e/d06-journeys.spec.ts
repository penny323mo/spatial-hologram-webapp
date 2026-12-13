/**
 * Directive 06 §8 — mandatory journeys A–D, operated like a user: real clicks / taps on visible elements only.
 * The test never writes setupComplete and never calls setup.go() / setLifecycle().
 * CONTROLLED SENSOR INPUT (labelled): Chromium's fake camera device gives a real MediaStream; the face landmarker
 * is replaced by a controlled stub that returns the landmarks of a simulated viewer who follows the on-screen
 * prompts (the physical camera model of screen-centred-setup.spec.ts). Estimator, fusion, filter, readiness and
 * frame identity are the real code. Runs on Chromium with the Metal GPU (SwiftShader cannot reach the 24 fps
 * readiness floor) — local evidence run (D06_JOURNEYS=1).
 */
import { chromium, expect, test, webkit, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

test.skip(!process.env.D06_JOURNEYS, 'local evidence run with GPU + fake camera: D06_JOURNEYS=1');
test.skip(({ browserName }) => browserName !== 'chromium', 'one engine');
test.describe.configure({ mode: 'serial' });

const EV = process.env.D06_EV_DIR ?? 'test-results/evidence/d06'; // durable copy: docs/evidence/d06 (test-results is emptied per run)
const VIEW = { width: 669, height: 951 };
let browser: Browser;
let ctx: BrowserContext;
let page: Page;
let base = '';

async function shot(name: string) {
  mkdirSync(EV, { recursive: true });
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${EV}/${name}.png` });
}

/** the simulated viewer: answers the prompts (axis test, centre, direction, plane sweep) through the landmarker */
async function installViewer(p: Page) {
  await p.evaluate(() => {
    const w = (window as any).__spatial;
    const IPD = 0.063, HFOV = 62, PANEL_W = 110.93, INSET = 6, FROM_FOLD = 18;
    const sim = { x: 0, from: 0, target: 0, t0: 0, key: '', log: [] as string[], cStart: 0, calls: 0, y: 0.26, z: 0.3, followed: [] as string[] };
    (window as any).__viewer = sim;
    const targetFor = (now: number): [string, number] => {
      if ((sim as any).hold !== undefined) return ['HOLD_TEST', (sim as any).hold]; // D07: a deliberate head move
      const s = w.setup;
      if (s.axisActive) {
        const st = s.axisStatus?.state ?? 'CENTRE';
        return [st, ({ CENTRE: 0, LEFT: -0.08, RETURN_1: 0, RIGHT: 0.08, RETURN_2: 0, VALIDATE: -0.04 } as Record<string, number>)[st] ?? 0];
      }
      if (s.centre && (s.centre.state === 'SETTLING' || s.centre.state === 'COLLECTING')) return ['CENTRE_HOLD', 0];
      if (s.direction && !s.direction.explored) {
        const seenLeft = s.direction.min !== undefined ? s.direction.min < -0.03 : sim.x < -0.05;
        return [seenLeft ? 'DIR_RIGHT' : 'DIR_LEFT', seenLeft ? 0.06 : -0.06];
      }
      if (s.step === 'plane' && s.plane?.stage === 'C') {
        if (!sim.cStart) sim.cStart = now;
        const t = (now - sim.cStart) / 1000;
        return t < 1.6 ? ['PLANE_LEFT', -0.06] : t < 3.4 ? ['PLANE_RIGHT', 0.06] : ['PLANE_BACK', 0];
      }
      sim.cStart = 0;
      return ['HOLD', 0];
    };
    w.app.tracking.tracker.detect = (video: HTMLVideoElement) => {
      if (!video || video.readyState < 2) return null;
      sim.calls++;
      const now = performance.now();
      const [k, tg] = targetFor(now);
      if (k !== sim.key) { sim.key = k; sim.log.push(k); sim.from = sim.x; sim.target = tg; sim.t0 = now + 400; }
      sim.x = sim.from + (sim.target - sim.from) * Math.min(1, Math.max(0, (now - sim.t0) / 700));
      const W = video.videoWidth || 640, H = video.videoHeight || 480;
      const HINGE = w.app.cal.hingeAngleDeg || 115;
      const t = (HINGE * Math.PI) / 180;
      const up = [0, Math.sin(t), Math.cos(t)], out = [0, -Math.cos(t), Math.sin(t)];
      const cam = [-(PANEL_W / 2 - INSET) / 1000, (up[1] * FROM_FOLD) / 1000, (up[2] * FROM_FOLD) / 1000];
      const f = W / 2 / Math.tan((HFOV * Math.PI) / 360);
      const proj = (p: number[]) => { const d = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]]; const X = d[0], Y = d[1] * up[1] + d[2] * up[2], Z = d[1] * out[1] + d[2] * out[2]; return { x: (W / 2 - (f * X) / Z) / W, y: (H / 2 - (f * Y) / Z) / H, z: 0 }; };
      // a person follows the viewing-position prompt (請向後移 / 靠近 / 提高 / 降低視線) at a few cm per second
      const ins: string = w.setup.state?.instruction ?? '';
      if ((w.setup.step === 'position' || w.setup.step === 'show') && k === 'HOLD' && ins) {
        const A = w.app.layout.stageAnchor;
        const k2 = ins.includes('向後移') ? 1.006 : ins.includes('靠近') ? 0.994 : 1;
        if (k2 !== 1) { sim.y = A[1] + (sim.y - A[1]) * k2; sim.z = A[2] + (sim.z - A[2]) * k2; }
        if (ins.includes('提高視線')) sim.y += 0.0015;
        if (ins.includes('降低視線')) sim.y -= 0.0015;
        if (sim.followed[sim.followed.length - 1] !== ins) sim.followed.push(ins);
      }
      const eye = [sim.x, sim.y, sim.z];
      const lms = new Array(478).fill(0).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
      lms[468] = proj([eye[0] + IPD / 2, eye[1], eye[2]]);
      lms[473] = proj([eye[0] - IPD / 2, eye[1], eye[2]]);
      const m = proj([eye[0], eye[1] - 0.07, eye[2] + 0.01]);
      lms[13] = m; lms[14] = m; lms[0] = m;
      return { faces: [lms], matrices: [undefined], inferenceMs: 4 };
    };
  });
}

async function tap(id: string, timeout = 30_000) {
  const el = page.getByTestId(id);
  await el.waitFor({ state: 'visible', timeout });
  await el.scrollIntoViewIfNeeded();
  const b = (await el.boundingBox())!;
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
}
const step = () => page.evaluate(() => (window as any).__spatial.setup.step as string);

/** AC-UX-01 / 02 / 03: visible controls vs the Hinge Exclusion Zone */
async function zoneViolations() {
  return page.evaluate(() => {
    const c = (window as any).__spatial.consumer.state;
    const z = c.zones;
    if (!z || z.hezTop === null) return [];
    const bad: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('button, [role=switch], input, .cs-text, .b-title')) {
      if (el.closest('.crease, .calib-restore') || el.classList.contains('restore')) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || el.closest('[hidden]') || !el.offsetParent && cs.position !== 'fixed') continue;
      if (r.bottom > r.top && r.top < z.hezBottom && r.bottom > z.hezTop && r.bottom > 0 && r.top < innerHeight) bad.push(`${el.dataset.testid ?? el.className}@${Math.round(r.top)}-${Math.round(r.bottom)}`);
    }
    return bad;
  });
}

/** walk the calibration steps by taps; returns when 校準完成 shows */
async function calibrate(from: 'welcome' | 'settings') {
  if (from === 'welcome') {
    await tap('choose-duo');
    await tap('placement-done');
    await tap('side-left');
    if (await page.getByTestId('scale-full').isVisible().catch(() => false)) await tap('scale-full');
    await page.getByTestId('angle-115').or(page.locator('.setup .choice-card.suggest')).first().click();
    if ((await step()) === 'crease') {
      await shot('02-calibration-crease');
      await tap('crease-ok');
    }
  }
  if (await page.getByTestId('enable-camera').isVisible().catch(() => false)) await tap('enable-camera');
  if (await page.getByTestId('side-left').isVisible().catch(() => false)) await tap('side-left');
  await tap('axis-test', 60_000);
  await shot('02-calibration');
  await expect(page.getByTestId('dir-correct')).toBeEnabled({ timeout: 60_000 });
  await tap('dir-correct');
  if (await page.getByTestId('fold-ok').isVisible({ timeout: 5_000 }).catch(() => false)) {
    await shot('02b-calibration-fold-align');
    await tap('fold-ok');
  }
  await tap('to-position', 30_000);
  // Stage B → C
  await tap('plane-ok');
  await shot('02c-calibration-plane');
  await expect(page.getByTestId('plane-consistent')).toBeEnabled({ timeout: 30_000 });
  await tap('plane-consistent');
  try {
    await expect.poll(step, { timeout: 60_000 }).toBe('done');
  } catch (e) {
    console.log('[readiness]', JSON.stringify(await page.evaluate(() => { const w = (window as any).__spatial; return { checks: w.setup.state?.checks.filter((c: any) => c.status !== 'PASS'), fps: w.app.perf.fps, st: w.app.tracking.stats.status, hz: w.app.tracking.stats.hz, lat: w.app.tracking.stats.latencyMs, eye: w.app.eye }; })));
    throw e;
  }
}

test.beforeAll(async ({}, info) => {
  base = info.project.use.baseURL as string;
  browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
  ctx = await browser.newContext({ viewport: VIEW, hasTouch: true, permissions: ['camera'], baseURL: base, recordVideo: { dir: `${EV}/video`, size: VIEW } });
  await ctx.addInitScript(() => {
    (window as any).__gum = 0;
    const g = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
    if (g) navigator.mediaDevices.getUserMedia = (c) => { (window as any).__gum++; return g(c); };
  });
  page = await ctx.newPage();
});
test.afterAll(async () => {
  await ctx?.close();
  await browser?.close();
});

test('Journey A: first launch → setup → left camera → calibrate → 校準完成 → Home → builder (蝴蝶花園 · Mint · dance · facing) → show → pause → change motion → Home', async () => {
  test.setTimeout(420_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.consumer);
  await installViewer(page);
  await expect(page.getByTestId('welcome')).toBeVisible();
  expect(await zoneViolations(), 'welcome: controls avoid the possible fold (AC-UX-01)').toEqual([]);
  await shot('01-welcome');
  // Directive 06-C: these D06 journeys walk the full camera steps = ADVANCED mode (the normal-mode quick visual
  // calibration has its own first-launch / recalibration journeys in d06c-calibration.spec.ts)
  await page.evaluate(() => { (window as any).__spatial.setup.mode = 'advanced'; });
  await tap('welcome-start');
  expect(await zoneViolations(), 'device step').toEqual([]);
  await calibrate('welcome');
  // AC-UX-06: calibration success → 校準完成, never the show
  await expect(page.getByTestId('cal-done')).toBeVisible();
  expect(await zoneViolations(), 'done').toEqual([]);
  await shot('03-calibration-complete');
  const cal = await page.evaluate(() => { const w = (window as any).__spatial; return { complete: w.app.cal.setupComplete, plane: w.setup.planeStatus, synthetic: w.app.tracking.synthetic, viewer: (window as any).__viewer.log }; });
  expect(cal).toMatchObject({ complete: true, plane: 'confirmed', synthetic: false });
  await tap('done-home');
  await expect(page.getByTestId('home')).toBeVisible();
  expect(await zoneViolations(), 'home').toEqual([]);
  await shot('04-home');
  const gumHome = await page.evaluate(() => ({ gum: (window as any).__gum, mode: (window as any).__spatial.app.tracking.mode }));
  expect(gumHome.mode).toBe('STATIC VIEW'); // a still screen holds no camera
  // builder
  await tap('home-start');
  await expect(page.getByTestId('builder')).toBeVisible();
  await tap('scene-card-garden');
  await page.waitForTimeout(1200);
  expect(await step()).toBe('builder'); // AC-UX-10: a preview, never the show
  expect(await zoneViolations(), 'builder 1/3').toEqual([]);
  await shot('05-scene-selection');
  await tap('builder-next');
  await tap('char-card-mint');
  await expect.poll(() => page.evaluate(() => { const a = (window as any).__spatial.app; return a.characterState === 'ready' && a.characterUrl; }), { timeout: 90_000 }).toBe('characters/extra/mint.vrm');
  await page.waitForTimeout(1200);
  await shot('06-character-selection');
  await tap('motion-cat-dance');
  await tap('motion-DanceGroove');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.charMotion)).toBe('Dance: Groove');
  await shot('07-motion-preview');
  await tap('builder-next');
  await tap('opt-watch');
  expect(await zoneViolations(), 'builder 3/3').toEqual([]);
  await shot('08-experience-settings');
  // AC-UX-11: back keeps every selection
  await tap('builder-back');
  await tap('builder-back');
  const kept = await page.evaluate(() => { const a = (window as any).__spatial.app; return { scene: a.scenes.proof.consumerScene, url: a.characterUrl, motion: a.scenes.proof.charMotion, watch: a.scenes.proof.watchViewer }; });
  expect(kept).toEqual({ scene: 'garden', url: 'characters/extra/mint.vrm', motion: 'Dance: Groove', watch: true });
  await tap('builder-next');
  await tap('builder-next');
  await tap('builder-go');
  await expect.poll(step, { timeout: 60_000 }).toBe('show');
  await page.waitForTimeout(1500);
  await shot('09-full-show');
  await tap('bar-play');
  expect(await page.evaluate(() => (window as any).__spatial.app.playing)).toBe(false);
  await tap('bar-switch');
  await shot('10-translucent-controls');
  await tap('sw-tab-motion');
  await tap('sw-motion-Wave');
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.charMotion)).toBe('Wave');
  await tap('bar-more');
  await shot('11-settings-open');
  await tap('sheet-close');
  await tap('bar-back');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.waitForTimeout(800);
  await shot('12-return-home');
  const after = await page.evaluate(() => { const a = (window as any).__spatial.app; return { mode: a.tracking.mode, running: a.running, tracks: a.tracking.camera.stream?.getTracks?.().map((t: MediaStreamTrack) => t.readyState) ?? [] }; });
  expect(after.mode).toBe('STATIC VIEW');
  expect(after.tracks.every((t: string) => t === 'ended')).toBe(true);
  expect(errors).toEqual([]);
});

test('Journey B: cold start (calibrated) → Home → another scene + character → show → exit', async () => {
  test.setTimeout(240_000);
  await page.reload();
  await page.waitForFunction(() => (window as any).__spatial?.consumer);
  await installViewer(page);
  await expect(page.getByTestId('home')).toBeVisible(); // AC-UX-08: no Welcome, no calibration
  await expect(page.getByTestId('welcome')).toBeHidden();
  await tap('home-start');
  await tap('scene-card-dots');
  await tap('builder-next');
  await tap('char-card-vivi');
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.characterUrl), { timeout: 90_000 }).toBe('characters/extra/vivi.vrm');
  await tap('builder-next');
  await tap('builder-go');
  // D07 §11.2 (review R39): Chromium's fake camera reports a new deviceId on every page load; its label is only
  // supporting evidence → the user's ONE 「係同一個鏡頭」 tap (recorded), never an automatic re-bind
  const confirm = page.getByTestId('cam-confirm');
  await expect.poll(async () => (await step()) === 'show' || (await confirm.isVisible().catch(() => false)), { timeout: 60_000 }).toBe(true);
  const confirmTapped = await confirm.isVisible().catch(() => false);
  if (confirmTapped) await tap('cam-confirm');
  console.log('[Journey B camera confirm]', JSON.stringify({ confirmTapped }));
  await expect.poll(step, { timeout: 60_000 }).toBe('show');
  await page.waitForTimeout(1000);
  await shot('b-show');
  // D07 R28: not only "the show is open" — the ACTUAL tracking mode, live camera samples and the eye following a
  // 60 mm head move (simulated viewer, labelled)
  const live = async () => page.evaluate(() => { const a = (window as any).__spatial.app; return { mode: a.tracking.mode, status: a.tracking.stats.status, frames: a.tracking.stats.processedFrames, eyeX: a.eye[0] }; });
  const l0 = await live();
  await page.waitForTimeout(1500);
  const l1 = await live();
  await page.evaluate(() => { (window as any).__viewer.hold = 0.06; });
  await page.waitForTimeout(2000);
  const l2 = await live();
  await page.evaluate(() => { delete (window as any).__viewer.hold; });
  console.log('[Journey B live]', JSON.stringify({ l0, l1, l2 }));
  expect(l1.mode).toBe('LIVE CAMERA');
  expect(l1.status).toBe('tracking');
  expect(l1.frames - l0.frames).toBeGreaterThanOrEqual(10);
  expect((l2.eyeX - l1.eyeX) * 1000).toBeGreaterThanOrEqual(30);
  await tap('bar-back');
  await expect(page.getByTestId('home')).toBeVisible();
});

test('Journey C: show → 更多 → 重新校準 → 校準完成 → Home (selections kept) → restart', async () => {
  test.setTimeout(360_000);
  await tap('home-resume');
  await expect.poll(step, { timeout: 60_000 }).toBe('show');
  const before = await page.evaluate(() => { const a = (window as any).__spatial.app; return { scene: a.scenes.proof.consumerScene, url: a.characterUrl, motion: a.scenes.proof.charMotion }; });
  await tap('bar-more');
  await tap('set-advanced'); // Directive 06-C: the full camera redo (重新校準 = the quick visual steps, d06c R21)
  await calibrate('settings');
  await expect(page.getByTestId('cal-done')).toBeVisible(); // AC-UX-07
  await tap('done-home');
  await expect(page.getByTestId('home')).toBeVisible();
  await tap('home-start');
  const kept = await page.evaluate(() => { const a = (window as any).__spatial.app; return { scene: a.scenes.proof.consumerScene, url: a.characterUrl, motion: a.scenes.proof.charMotion }; });
  expect(kept).toEqual(before);
  await tap('builder-next');
  await tap('builder-next');
  await tap('builder-go');
  await expect.poll(step, { timeout: 60_000 }).toBe('show');
  await tap('bar-back');
});

test('Journey D: camera denied → clear notice → 用模擬模式繼續 → builder (labelled) → scene → show (never calibrated)', async () => {
  test.setTimeout(240_000);
  // WebKit (the Safari engine) rejects an ungranted camera with a real NotAllowedError; headless Chromium can only
  // report NotSupportedError there, which is a different (error) path
  const b2 = await webkit.launch();
  const c2 = await b2.newContext({ viewport: VIEW, hasTouch: true, baseURL: base }); // no camera permission
  const p2 = await c2.newPage();
  const prev = page;
  page = p2;
  try {
    await page.goto('./');
    await page.waitForFunction(() => (window as any).__spatial?.consumer);
    await tap('welcome-start');
    await tap('choose-duo');
    await tap('placement-done');
    await tap('side-left');
    if (await page.getByTestId('scale-full').isVisible().catch(() => false)) await tap('scale-full');
    await page.getByTestId('angle-115').or(page.locator('.setup .choice-card.suggest')).first().click();
    if ((await step()) === 'crease') await tap('crease-ok');
    // Directive 06-C: the consumer (normal mode) asks for the camera on STEP 1 of the quick visual calibration
    await tap('vc-camera');
    await expect(page.getByTestId('camera-denied')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('camera-denied')).toContainText('鏡頭權限被拒絕');
    await shot('d-camera-denied');
    await tap('vc-sim');
    await expect(page.getByTestId('builder')).toBeVisible();
    await expect(page.getByTestId('builder-sim')).toBeVisible();
    expect(await step()).toBe('builder');
    await tap('scene-card-meadow');
    await tap('builder-next');
    await tap('builder-next');
    await expect(page.getByTestId('opt-tracking')).toBeDisabled();
    await tap('builder-go');
    await expect.poll(step, { timeout: 30_000 }).toBe('show');
    const st = await page.evaluate(() => { const a = (window as any).__spatial.app; return { mode: a.tracking.mode, complete: a.cal.setupComplete }; });
    expect(st).toEqual({ mode: 'MANUAL SIMULATION', complete: false });
    await shot('d-sim-show');
  } finally {
    page = prev;
    await c2.close();
    await b2.close();
  }
});
