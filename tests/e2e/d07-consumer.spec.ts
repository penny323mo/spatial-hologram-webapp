/**
 * Directive 07 — deterministic consumer regression (docs/DIRECTIVE_07_SPEC.md §5 / §7): cold start with each stored
 * camera-profile case, the show-entry camera identity check, the ACTUAL tracking mode, live camera samples and eye
 * movement in the show, back to Home; R29 upgrade recovery, R31 run result, R32 – R36 consumer findings.
 * CONTROLLED SENSOR INPUT (labelled): Chromium fake camera, the browser's camera deviceId pinned through the
 * camera-settings seam (Chromium's fake device gets a new id per page load), and a landmarker stub for a SIMULATED
 * VIEWER (same model as d06c-calibration). Not real face tracking. No GPU needed (no D06_JOURNEYS gate).
 * D07_BASE=<url> runs the same spec against another build (the Before build); D07_PHASE names the evidence.
 */
import { expect, test, webkit, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D07_PHASE');

const PHASE = process.env.D07_PHASE ?? 'after';
const EV = `${EV_ROOT}/d07/e2e-${PHASE}`;
const FX = JSON.parse(readFileSync('tests/e2e/fixtures/d07-storage.json', 'utf8')) as { calibration: any; visualRecordV2: any };
const VIEW = { width: 669, height: 951 };
const CAL_KEY = 'spatial-hologram.calibration';
const VCAL_KEY = 'spatial-hologram.visual-calibration';
const PREFS_KEY = 'spatial-hologram.experience';

test.skip(({ browserName }) => browserName !== 'chromium', 'one engine (the camera-denied case launches WebKit itself)');
// deviceScaleFactor 1: the calibration pattern at the project's ×3 is too heavy for software GL (rAF starves the
// actionability checks); the layout is the same CSS viewport
// D07 §12.8: D07_GPU=1 runs the same cases with the GPU (the readiness floor of 24 fps needs it locally) — harness only
test.use({ viewport: VIEW, deviceScaleFactor: 1, hasTouch: true, permissions: ['camera'], launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(process.env.D07_GPU ? ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] : [])] } });
if (process.env.D07_BASE) test.use({ baseURL: process.env.D07_BASE });

const evidence = (name: string, obj: unknown) => { mkdirSync(EV, { recursive: true }); writeFileSync(`${EV}/${name}.json`, JSON.stringify(obj, null, 1)); };
const shot = async (p: Page, name: string) => { mkdirSync(EV, { recursive: true }); await p.screenshot({ path: `${EV}/${name}.jpg`, quality: 80 }).catch(() => {}); };

// ---------------------------------------------------------------------------------------------- stored settings
const VALID = FX.calibration.cameraProfiles.other; // a real, valid profile (quick visual calibration, af7bc2f)
const FRESH = FX.calibration.cameraProfiles.inner; // a never-calibrated profile
type Role = 'inner' | 'outer' | 'other';
/** the stored calibration with the valid profile on `valid` roles, the others fresh */
function calWith(valid: Partial<Record<Role, Record<string, unknown>>>, assignments: Record<string, Role> = {}): any {
  const c = structuredClone(FX.calibration);
  for (const r of ['inner', 'outer', 'other'] as Role[]) c.cameraProfiles[r] = valid[r] ? { ...VALID, ...valid[r] } : { ...FRESH };
  c.cameraAssignments = Object.fromEntries(Object.entries(assignments).map(([id, role]) => [id, { role, label: `simulated ${role} camera (test)` }]));
  return c;
}
/** first load of the tab only (a reload keeps what the app stored) */
async function seed(page: Page, store: Record<string, unknown>) {
  await page.addInitScript((store) => {
    if (sessionStorage.getItem('d07-seeded')) return;
    for (const [k, v] of Object.entries(store)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    localStorage.setItem('spatial-hologram.welcomed', '1');
    sessionStorage.setItem('d07-seeded', '1');
  }, store);
}
async function boot(page: Page) {
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.consumer);
}
/** SENSOR SEAM (labelled): the camera reports device `id` */
const pinCamera = (p: Page, id: string) => p.evaluate((id) => {
  const cam = (window as any).__spatial.app.tracking.camera;
  cam.__realRead ??= cam.readSettings.bind(cam);
  cam.readSettings = () => { const prev = cam.settings?.deviceId ?? null; const r = cam.__realRead(); if (!cam.settings) return r; cam.settings = { ...cam.settings, deviceId: id }; return prev !== null && prev !== id; };
}, id);

/** SIMULATED VIEWER (labelled) — the d06c-calibration model: the true eye follows the prompts (STEP 4: the straight
 *  position on the TRUE geometry; advanced: the axis test states); `__viewer.hold = x` holds the eye at x */
async function installViewer(p: Page, fault: { aim?: Record<string, number> } = {}) {
  await p.evaluate((fault) => {
    const w = (window as any).__spatial;
    const IPD = 0.063, HFOV = 62, PANEL_W = 110.93, INSET = 6, FROM_FOLD = 18;
    const sim: any = { x: 0, y: 0.25, z: 0.42, from: 0, target: 0, t0: 0, key: '' };
    (window as any).__viewer = sim;
    const targetFor = (): [string, number] => {
      const s = w.setup;
      if (sim.hold !== undefined) return ['HOLD_TEST', sim.hold];
      if (s.step === 'vcal' && s.vcal && s.vcal.stage.startsWith('sight')) {
        const side = s.vcal.stage.slice(6);
        const x = w.vc.straightX(s.sightFor(side), sim.y, sim.z, w.app.layout.planes);
        return [s.vcal.stage, (x ?? 0) + (fault.aim?.[side] ?? 0)];
      }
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
        sim.cStart ||= performance.now();
        const t = (performance.now() - sim.cStart) / 1000;
        return t < 1.6 ? ['PLANE_LEFT', -0.06] : t < 3.4 ? ['PLANE_RIGHT', 0.06] : ['PLANE_BACK', 0];
      }
      sim.cStart = 0;
      return ['HOLD', 0];
    };
    w.app.tracking.tracker.detect = (video: HTMLVideoElement) => {
      if (!video || video.readyState < 2) return null;
      const now = performance.now();
      const [k, tg] = targetFor();
      if (k !== sim.key || Math.abs(tg - sim.target) > 0.0005) { sim.key = k; sim.from = sim.x; sim.target = tg; sim.t0 = now + 400; }
      sim.x = sim.from + (sim.target - sim.from) * Math.min(1, Math.max(0, (now - sim.t0) / 700));
      const W = video.videoWidth || 640, H = video.videoHeight || 480;
      const t = ((w.app.cal.hingeAngleDeg || 115) * Math.PI) / 180;
      const up = [0, Math.sin(t), Math.cos(t)], out = [0, -Math.cos(t), Math.sin(t)];
      const cam = [-(PANEL_W / 2 - INSET) / 1000, (up[1] * FROM_FOLD) / 1000, (up[2] * FROM_FOLD) / 1000];
      const f = W / 2 / Math.tan((HFOV * Math.PI) / 360);
      const proj = (q: number[]) => { const d = [q[0] - cam[0], q[1] - cam[1], q[2] - cam[2]]; const Y = d[1] * up[1] + d[2] * up[2], Z = d[1] * out[1] + d[2] * out[2]; return { x: (W / 2 - (f * d[0]) / Z) / W, y: (H / 2 - (f * Y) / Z) / H, z: 0 }; };
      const lms = new Array(478).fill(0).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
      lms[468] = proj([sim.x + IPD / 2, sim.y, sim.z]); lms[473] = proj([sim.x - IPD / 2, sim.y, sim.z]);
      const m = proj([sim.x, sim.y - 0.07, sim.z + 0.01]); lms[13] = m; lms[14] = m; lms[0] = m;
      return { faces: [lms], matrices: [undefined], inferenceMs: 4 };
    };
  }, fault);
}

async function tap(p: Page, id: string, timeout = 30_000) {
  const el = p.getByTestId(id);
  for (let attempt = 0; ; attempt++) {
    await el.waitFor({ state: 'visible', timeout });
    await expect(el).toBeEnabled({ timeout });
    // scrolled by the page itself (Playwright's scrollIntoViewIfNeeded waits for animation frames, which software GL
    // under load starves); then the touch goes to the element's box like a finger
    await el.evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
    const b = await el.boundingBox();
    // re-rendered between the visibility check and the read (software GL under load): look again
    if (!b) { if (attempt < 3) continue; throw new Error(`${id}: no box`); }
    await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    return;
  }
}
const visible = (p: Page, id: string) => p.getByTestId(id).isVisible().catch(() => false);
async function until<T>(fn: () => Promise<T>, ok: (v: T) => boolean, ms: number): Promise<T> {
  const t0 = Date.now();
  let v = await fn();
  while (!ok(v) && Date.now() - t0 < ms) { await new Promise((r) => setTimeout(r, 200)); v = await fn(); }
  return v;
}
const state = (p: Page) => p.evaluate(() => {
  const w = (window as any).__spatial, a = w.app, t = a.tracking;
  return { step: w.setup.step as string, mode: t.mode as string, camera: t.camera.state as string, status: t.stats.status as string, frames: t.stats.processedFrames as number, role: t.identity.role as string, deviceId: t.identity.deviceId as string | null, eyeX: a.eye[0] as number, camCheck: w.setup.camCheck ?? null, calibrated: w.setupUi.calibrated as boolean, running: a.running as boolean };
});
const homeStatus = (p: Page) => p.getByTestId('home-cal-status').textContent();
const stored = (p: Page, k: string) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), k);

/** Home: status, builder head-tracking switch, camera state (Home never opens it) */
async function atHome(p: Page) {
  await expect(p.getByTestId('home')).toBeVisible();
  await p.waitForTimeout(300);
  const s = await state(p);
  return { status: await homeStatus(p), calibrated: s.calibrated, camera: s.camera, mode: s.mode };
}
/** Home → builder → 開始展示; returns where the show entry ended (show / the camera-check panel / elsewhere) */
async function showEntry(p: Page) {
  await tap(p, 'home-start');
  await tap(p, 'builder-next');
  await tap(p, 'builder-next');
  const tracking = await p.evaluate(() => { const e = document.querySelector('[data-testid=opt-tracking]') as HTMLButtonElement | null; return e ? { disabled: e.disabled, on: e.getAttribute('aria-checked') } : null; });
  const sim = await visible(p, 'builder-sim');
  await tap(p, 'builder-go');
  let s = await until(() => state(p), (s) => s.step === 'show' || !!(s.camCheck && s.camCheck.state !== 'checking'), 30_000);
  // the viewing-position check: READY on a real device; headless / no GPU the tracking rate fails its latency check,
  // so the user's own 繼續展示 is used (shown only for a verified camera — or always on a pre-D07 build)
  let continued = false;
  if (s.step === 'position' && (!s.camCheck || s.camCheck.state === 'ok')) {
    s = await until(() => state(p), (x) => x.step === 'show', 8_000);
    if (s.step === 'position' && (await visible(p, 'hud-continue'))) {
      continued = true;
      // READY may land in the same moment (the button goes with the step): then the show is already open
      await tap(p, 'hud-continue', 5_000).catch(async (e) => { if ((await state(p)).step !== 'show') throw e; continued = false; });
      s = await until(() => state(p), (x) => x.step === 'show', 15_000);
    }
  }
  const panel = (await visible(p, 'cam-verify')) ? await p.getByTestId('cam-verify').textContent() : null;
  return { builder: { tracking, simLabel: sim }, ...s, panel, continued };
}
/** in the show: live samples arrive and the eye follows a 60 mm head move */
async function liveCheck(p: Page) {
  const s0 = await state(p);
  await p.waitForTimeout(1500);
  const s1 = await state(p);
  await p.evaluate(() => { (window as any).__viewer.hold = 0.06; });
  await p.waitForTimeout(2000);
  const s2 = await state(p);
  await p.evaluate(() => { delete (window as any).__viewer.hold; });
  return { mode: s1.mode, status: s1.status, role: s1.role, newFrames: s1.frames - s0.frames, eyeMoveMm: Math.round((s2.eyeX - s1.eyeX) * 1000) };
}
const LIVE_OK = (l: { mode: string; status: string; newFrames: number; eyeMoveMm: number }) => l.mode === 'LIVE CAMERA' && l.status === 'tracking' && l.newFrames >= 10 && l.eyeMoveMm >= 30;

// ============================================================================================ R28 cold start
test.describe('D07 R28 — cold start: stored availability vs the live camera identity', () => {
  const CASES: { name: string; cal: () => any; camera: string; expect: 'live' | 'confirm' | 'uncalibrated' | 'other-device' | 'sim'; home: boolean }[] = [
    { name: 'inner-valid', cal: () => calWith({ inner: {} }, { 'dev-inner-sim': 'inner' }), camera: 'dev-inner-sim', expect: 'live', home: true },
    { name: 'outer-valid', cal: () => calWith({ outer: {} }, { 'dev-outer-sim': 'outer' }), camera: 'dev-outer-sim', expect: 'live', home: true },
    { name: 'other-valid-bound', cal: () => calWith({ other: { boundDeviceId: 'dev-x-sim' } }), camera: 'dev-x-sim', expect: 'live', home: true },
    { name: 'other-valid-legacy-unbound', cal: () => calWith({ other: {} }), camera: 'dev-x-sim', expect: 'live', home: true },
    { name: 'unassigned-camera', cal: () => calWith({ inner: {} }, { 'dev-inner-sim': 'inner' }), camera: 'dev-new-sim', expect: 'uncalibrated', home: true },
    { name: 'changed-deviceId', cal: () => calWith({ other: { boundDeviceId: 'dev-a-sim' } }), camera: 'dev-b-sim', expect: 'other-device', home: true },
    // a new deviceId for the same camera: the label is supporting evidence only — the user confirms ONCE (spec §11.2,
    // review R39; superseded: automatic re-bind), then LIVE
    { name: 'changed-deviceId-same-label', cal: () => calWith({ other: { boundDeviceId: 'dev-a-sim', boundLabel: 'fake_device_0' } }), camera: 'dev-b-sim', expect: 'confirm', home: true },
    { name: 'no-valid-profile', cal: () => calWith({}), camera: 'dev-x-sim', expect: 'sim', home: false },
  ];
  for (const c of CASES) {
    test(`R28 ${c.name}`, async ({ page }) => {
      test.setTimeout(180_000);
      const t0 = Date.now();
      await seed(page, { [CAL_KEY]: c.cal() });
      await boot(page);
      await pinCamera(page, c.camera);
      await installViewer(page);
      const home = await atHome(page);
      if (c.name === 'other-valid-legacy-unbound' || c.name === 'no-valid-profile') await shot(page, `r28-${c.name}-home`);
      let entry = await showEntry(page);
      let confirmed: unknown = null;
      if (c.expect === 'confirm' && entry.camCheck?.state === 'confirm') {
        // the one 「係同一個鏡頭」 tap, then the viewing-position check → show
        const boundBeforeTap = (await stored(page, CAL_KEY))?.cameraProfiles?.other?.boundDeviceId ?? null;
        await shot(page, `r28-${c.name}-confirm`);
        await tap(page, 'cam-confirm');
        await until(() => state(page), (s) => s.camCheck?.state === 'ok', 10_000);
        if ((await state(page)).step === 'position' && (await visible(page, 'hud-continue'))) await tap(page, 'hud-continue', 5_000).catch(() => {});
        const s = await until(() => state(page), (x) => x.step === 'show', 20_000);
        confirmed = { boundBeforeTap, match: entry.camCheck?.match ?? null };
        entry = { ...entry, ...s, panel: null };
      }
      const live = entry.step === 'show' ? await liveCheck(page) : null;
      let choice: unknown = null;
      if (entry.panel !== null) {
        await shot(page, `r28-${c.name}-panel`);
        // the panel offers every exit; 用模擬模式繼續 → a labelled simulation
        choice = { retry: await visible(page, 'cam-retry'), recalibrate: await visible(page, 'cam-recalibrate'), sim: await visible(page, 'cam-sim') };
        await tap(page, 'cam-sim');
        const after = await until(() => state(page), (s) => s.step === 'show', 20_000);
        (choice as any).after = { step: after.step, mode: after.mode, chip: await page.getByTestId('mode-chip').textContent().catch(() => null) };
      }
      const bound = (await stored(page, CAL_KEY))?.cameraProfiles?.other?.boundDeviceId ?? null;
      const out = { case: c.name, camera: c.camera, home, entry, confirmed, live, choice, otherBoundAfter: bound, seconds: Math.round((Date.now() - t0) / 1000) };
      evidence(`r28-${c.name}`, out);
      console.log(`[R28 ${c.name}]`, JSON.stringify(out));
      // AC-R28h: Home never opens the camera
      expect(home.camera).not.toBe('active');
      expect(home.mode).not.toBe('LIVE CAMERA');
      expect(home.calibrated, 'Home status = stored availability').toBe(c.home);
      expect(home.status?.startsWith('●'), home.status ?? '').toBe(c.home);
      if (c.expect === 'confirm') {
        expect(confirmed, 'the 「係同一個鏡頭」 panel was shown').not.toBeNull();
        expect((confirmed as any).boundBeforeTap, 'nothing re-bound before the tap').toBe('dev-a-sim');
        expect(entry.step).toBe('show');
        expect(live && LIVE_OK(live), JSON.stringify(live)).toBe(true);
        expect(bound, 're-bound to the confirmed deviceId').toBe('dev-b-sim');
      } else if (c.expect === 'live') {
        expect(entry.builder.tracking?.disabled).toBe(false);
        expect(entry.step).toBe('show');
        expect(live && LIVE_OK(live), JSON.stringify(live)).toBe(true);
        if (c.name === 'other-valid-legacy-unbound') expect(bound, 'AC-R28g: the legacy profile is bound to the first verified camera').toBe('dev-x-sim');
      } else if (c.expect === 'sim') {
        expect(entry.builder.tracking?.disabled).toBe(true);
        expect(entry.builder.simLabel).toBe(true);
        expect(entry.mode).toBe('MANUAL SIMULATION');
      } else {
        // AC-R28b / c: an explicit choice, never a silent simulation, never this profile on an unverified camera
        expect(entry.step).not.toBe('show');
        expect(entry.mode).not.toBe('MANUAL SIMULATION');
        expect(entry.camCheck?.state).toBe('unverified');
        expect(entry.camCheck?.reason).toBe(c.expect);
        expect(choice).toMatchObject({ retry: true, recalibrate: true, sim: true, after: { step: 'show', mode: 'MANUAL SIMULATION' } });
      }
    });
  }

  test('R28 valid profile after a PWA reload (service worker) — Journey B with the actual tracking mode', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, { [CAL_KEY]: calWith({ other: {} }) });
    await boot(page);
    await page.waitForFunction(() => (window as any).__spatial.app.offline.state.kind === 'ready', null, { timeout: 120_000 });
    const runs: unknown[] = [];
    for (const pass of ['first', 'after-reload']) {
      if (pass === 'after-reload') { await page.reload(); await page.waitForFunction(() => (window as any).__spatial?.consumer); }
      await pinCamera(page, 'dev-x-sim');
      await installViewer(page);
      const home = await atHome(page);
      const entry = await showEntry(page);
      const live = entry.step === 'show' ? await liveCheck(page) : null;
      if (entry.step === 'show') await tap(page, 'bar-back');
      const back = await until(() => state(page), (s) => s.step === 'home', 10_000);
      runs.push({ pass, home, entry: { step: entry.step, mode: entry.mode, camCheck: entry.camCheck }, live, back: { step: back.step, camera: back.camera, mode: back.mode }, sw: await page.evaluate(() => !!navigator.serviceWorker.controller) });
    }
    evidence('r28-pwa-reload', runs);
    console.log('[R28 reload]', JSON.stringify(runs));
    for (const r of runs as any[]) {
      expect(r.home.calibrated).toBe(true);
      expect(r.entry.step).toBe('show');
      expect(r.live && LIVE_OK(r.live), JSON.stringify(r.live)).toBe(true);
      expect(r.back.step).toBe('home');
      expect(r.back.camera).not.toBe('active');
    }
    expect((runs as any[])[1].sw).toBe(true);
  });

  test('R28 camera permission denied (WebKit, real NotAllowedError)', async ({ baseURL }) => {
    test.setTimeout(180_000);
    const b = await webkit.launch({ args: [] }); // not this file's Chromium switches: WebKit on Linux refuses to start with them
    // camera permission NOT granted — explicitly: the runner applies this file's `use` defaults (permissions: camera)
    // to every context in the worker, a manually launched browser's too
    const ctx = await b.newContext({ viewport: VIEW, hasTouch: true, baseURL, permissions: [] });
    const page = await ctx.newPage();
    await seed(page, { [CAL_KEY]: calWith({ other: {} }) });
    await boot(page);
    const home = await atHome(page);
    const entry = await showEntry(page);
    let after = null;
    await shot(page, 'r28-denied-panel');
    if (await visible(page, 'cam-sim')) { await tap(page, 'cam-sim'); after = await until(() => state(page), (s) => s.step === 'show', 20_000); }
    const out = { home, entry, after: after && { step: after.step, mode: after.mode } };
    evidence('r28-denied-webkit', out);
    console.log('[R28 denied]', JSON.stringify(out));
    await b.close();
    expect(home.calibrated).toBe(true);
    expect(entry.camCheck?.state).toBe('blocked');
    expect(entry.camCheck?.reason).toBe('denied');
    expect(entry.panel ?? '').toContain('權限');
    expect(after).toMatchObject({ step: 'show', mode: 'MANUAL SIMULATION' });
  });
});

// ============================================================================================ R29 / R31 / R36
/** STEP 1 – 4 of the quick visual calibration from wherever the vcal step is open */
async function quickVisual(p: Page, aim?: Record<string, number>) {
  if (aim) await installViewer(p, { aim });
  // the camera may go live by itself between the look and the tap (the button goes): then 下一步 is there
  if (await visible(p, 'vc-camera')) await tap(p, 'vc-camera', 3_000).catch(async (e) => { if (!(await visible(p, 'vc-next'))) throw e; });
  await tap(p, 'vc-next', 60_000);
  await tap(p, 'vc-lines-ok');
  await tap(p, 'vc-flat');
  const refusals: { side: string; note: string; hz: number }[] = [];
  for (const side of ['centre', 'left', 'right']) {
    await expect.poll(() => p.evaluate(() => (window as any).__spatial.setup.vcal?.stage), { timeout: 15_000 }).toBe(`sight-${side}`);
    await p.waitForFunction((side) => { const v = (window as any).__viewer; return v.key === `sight-${side}` && Math.abs(v.x - v.target) < 0.0005; }, side, { timeout: 30_000 });
    await p.waitForTimeout(700);
    // like a person: a refused tap shows a note (hold still / tracking interrupted) → wait a moment, tap again
    const where = () => p.evaluate(() => { const w = (window as any).__spatial; return w.setup.step === 'vcal' ? w.setup.vcal?.stage ?? '' : w.setup.step; });
    for (let attempt = 0; attempt < 5; attempt++) {
      if ((await where()) !== `sight-${side}`) break; // accepted (the finish can take a moment under load)
      await tap(p, 'vc-aligned');
      const moved = await until(where, (st) => st !== `sight-${side}`, 4_000);
      if (moved !== `sight-${side}`) break;
      refusals.push(await p.evaluate((side) => ({ side, note: (window as any).__spatial.setup.vcal?.note ?? '', hz: (window as any).__spatial.app.tracking.stats.hz }), side));
      await p.waitForTimeout(800);
    }
  }
  return refusals;
}
const upgradeState = (p: Page) => p.evaluate(() => { const c = (window as any).__spatial.app.calibration; return { flag: c.axisInvalidatedByUpgrade, roles: c.upgradeInvalidated ? [...c.upgradeInvalidated] : null }; });
const LEGACY = { axisVersion: 2 }; // a profile calibrated with the defective older method

test.describe('D07 R29 / R31 / R36 — recovery after an upgrade, one run result, the stored diagnostic record', () => {
  test('R29a + R36: an upgraded (v2) profile recalibrated with the quick visual steps is calibrated in session and after reload; the record is minimal', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, { [CAL_KEY]: calWith({ other: LEGACY }), [VCAL_KEY]: FX.visualRecordV2 });
    await boot(page);
    const migrated = await stored(page, VCAL_KEY);
    await pinCamera(page, 'dev-x-sim');
    await installViewer(page);
    const before = { home: await atHome(page), upgrade: await upgradeState(page) };
    await tap(page, 'home-cal-status'); // 未校準 → calibrate
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 30_000 }).toBe('vcal');
    const refusals = await quickVisual(page);
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 30_000 }).toBe('done');
    const done = { title: await page.getByTestId('done-title').textContent(), upgrade: await upgradeState(page), calibrated: (await state(page)).calibrated };
    const record = await stored(page, VCAL_KEY);
    await tap(page, 'done-home');
    const session = await atHome(page);
    await page.reload();
    await page.waitForFunction(() => (window as any).__spatial?.consumer);
    const reload = { home: await atHome(page), upgrade: await upgradeState(page) };
    const out = { before, migratedV2: migrated, refusals, done, session, reload, record };
    evidence('r29a-r36', out);
    console.log('[R29a]', JSON.stringify({ before, done, session, reload }));
    expect(before.home.calibrated).toBe(false);
    expect(before.upgrade.flag).toBe(true);
    expect(done.calibrated, 'AC-R29a in session').toBe(true);
    expect(session.status?.startsWith('●')).toBe(true);
    expect(reload.home.calibrated, 'AC-R29a after reload').toBe(true);
    expect(reload.upgrade.flag).toBe(false);
    // AC-R36: success record and the migrated v2 record carry no identifier / raw eye data
    for (const [what, r] of [['success', record], ['migrated', migrated]] as const) {
      const s = JSON.stringify(r);
      expect(r?.version, what).toBe(3);
      for (const bad of ['deviceId', 'eyeMid', '"raw"', '"filtered"', '"ipd"', 'dev-legacy-sim', '"stream"']) expect(s.includes(bad), `${what} contains ${bad}`).toBe(false);
    }
  });

  test('R29b: one old (v2) profile does not block a valid one', async ({ page }) => {
    test.setTimeout(180_000);
    await seed(page, { [CAL_KEY]: calWith({ inner: {}, outer: LEGACY }, { 'dev-inner-sim': 'inner', 'dev-outer-sim': 'outer' }) });
    await boot(page);
    await pinCamera(page, 'dev-inner-sim');
    await installViewer(page);
    const home = await atHome(page);
    const upgrade = await upgradeState(page);
    const entry = await showEntry(page);
    const live = entry.step === 'show' ? await liveCheck(page) : null;
    evidence('r29b', { home, upgrade, entry, live });
    console.log('[R29b]', JSON.stringify({ home, upgrade, entry: { step: entry.step, mode: entry.mode }, live }));
    expect(home.calibrated).toBe(true);
    expect(upgrade.flag, 'the notice still knows the outer profile was invalidated').toBe(true);
    expect(live && LIVE_OK(live), JSON.stringify(live)).toBe(true);
  });

  test('R29c + R36: cancel / rejection / estimate never clear the upgrade state; the rejected record is minimal', async ({ page }) => {
    test.setTimeout(300_000);
    await seed(page, { [CAL_KEY]: calWith({ other: LEGACY }) });
    await boot(page);
    await pinCamera(page, 'dev-x-sim');
    await installViewer(page);
    const out: Record<string, unknown> = {};
    // cancel at STEP 1
    await tap(page, 'home-cal-status');
    await tap(page, 'vc-next', 60_000);
    await tap(page, 'vc-cancel');
    out.cancel = { home: await atHome(page), upgrade: await upgradeState(page) };
    // a rejected STEP 4 (opposite aim errors: the left / right alignments disagree)
    await tap(page, 'home-cal-status');
    // D08 §2.3 (docs/DIRECTIVE_08_SPEC.md): barely moving (±70 mm aim = 10 mm from the centre) is now stopped AT the left
    // target (never recorded), so the REJECTED result this case needs comes from a person who stops 30 mm short on the left
    out.sightRefusals = await quickVisual(page, { left: 0.03 });
    await expect.poll(() => page.evaluate(() => (window as any).__spatial.setup.vcal?.stage), { timeout: 30_000 }).toBe('review');
    const rejected = await stored(page, VCAL_KEY);
    await installViewer(page);
    await tap(page, 'vc-cancel');
    out.rejected = { home: await atHome(page), upgrade: await upgradeState(page), recordResult: rejected?.result, record: rejected };
    // 用估算值繼續 (first use: no valid profile)
    await tap(page, 'home-cal-status');
    await tap(page, 'vc-next', 60_000);
    await tap(page, 'vc-lines-ok');
    await tap(page, 'vc-estimate');
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 30_000 }).toBe('done');
    const doneOf = async () => ({ mark: await page.locator('.done-mark').textContent(), title: await page.getByTestId('done-title').textContent(), confidence: await page.getByTestId('cal-confidence').textContent() });
    out.estimate = { done: await doneOf() };
    await tap(page, 'done-home');
    (out.estimate as any).home = await atHome(page);
    (out.estimate as any).upgrade = await upgradeState(page);
    evidence('r29c', out);
    console.log('[R29c]', JSON.stringify(out, (k, v) => (k === 'record' ? undefined : v)));
    for (const k of ['cancel', 'rejected']) {
      expect((out as any)[k].home.calibrated, k).toBe(false);
      expect((out as any)[k].upgrade.flag, k).toBe(true);
    }
    expect((out as any).rejected.recordResult).toBe('rejected');
    for (const bad of ['deviceId', 'eyeMid', '"filtered"']) expect(JSON.stringify(rejected).includes(bad), `rejected record contains ${bad}`).toBe(false);
    const est = out.estimate as any;
    expect(est.done.mark).toBe('≈');
    expect(est.done.confidence).toContain('估算');
    expect(est.home.calibrated).toBe(false);
    expect(est.upgrade.flag, 'AC-R29c estimate').toBe(true);
  });

  const NO_AXIS = 'the axis test needs 4 camera samples in 350 ms; software GL on CI tracks at 7 – 9 Hz → NOT RUN there (local run)';
  test('R31: 用估算值繼續, then a successful advanced recalibration — ONE consistent result (title, mark, confidence, Home)', async ({ page }) => {
    test.skip(!!process.env.CI && !process.env.D07_GPU, NO_AXIS);
    test.setTimeout(420_000);
    await seed(page, { [CAL_KEY]: calWith({ other: LEGACY }) });
    await boot(page);
    await pinCamera(page, 'dev-x-sim');
    await installViewer(page);
    const out: Record<string, unknown> = {};
    const doneOf = async () => ({ mark: await page.locator('.done-mark').textContent(), title: await page.getByTestId('done-title').textContent(), confidence: await page.getByTestId('cal-confidence').textContent() });
    await tap(page, 'home-cal-status');
    await tap(page, 'vc-next', 60_000);
    await tap(page, 'vc-lines-ok');
    await tap(page, 'vc-estimate');
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 30_000 }).toBe('done');
    out.estimate = { done: await doneOf() };
    await tap(page, 'done-home');
    (out.estimate as any).home = await atHome(page);
    // advanced recalibration succeeds
    await tap(page, 'home-settings');
    await tap(page, 'set-advanced');
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 30_000 }).toBe('camera');
    if (await visible(page, 'enable-camera')) await tap(page, 'enable-camera');
    if (await visible(page, 'side-left')) await tap(page, 'side-left');
    await tap(page, 'axis-test', 60_000);
    await expect(page.getByTestId('dir-correct')).toBeEnabled({ timeout: 90_000 });
    await tap(page, 'dir-correct');
    if (await page.getByTestId('fold-ok').isVisible({ timeout: 5_000 }).catch(() => false)) await tap(page, 'fold-ok');
    await tap(page, 'to-position', 30_000);
    await tap(page, 'plane-ok');
    await tap(page, 'plane-consistent', 30_000);
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 90_000 }).toBe('done');
    out.advanced = { done: await doneOf(), calibrated: (await state(page)).calibrated };
    await tap(page, 'done-home');
    (out.advanced as any).home = await atHome(page);
    (out.advanced as any).upgrade = await upgradeState(page);
    evidence('r31', out);
    console.log('[R31]', JSON.stringify(out));
    const est = out.estimate as any, adv = out.advanced as any;
    expect(est.done.mark).toBe('≈');
    expect(est.home.calibrated).toBe(false);
    // AC-R31: one consistent result
    expect(adv.done.mark).toBe('✓');
    expect(adv.done.title).toBe('校準完成');
    expect(adv.done.confidence).toContain('高（進階校準）');
    expect(adv.calibrated).toBe(true);
    expect(adv.home.calibrated).toBe(true);
    expect(adv.upgrade.flag).toBe(false);
  });

  test('R36: 清除資料 removes the diagnostic record; camera pairing survives the migration', async ({ page }) => {
    test.setTimeout(120_000);
    await seed(page, { [CAL_KEY]: calWith({ inner: {} }, { 'dev-inner-sim': 'inner' }), [VCAL_KEY]: FX.visualRecordV2 });
    await boot(page);
    const after = { record: await stored(page, VCAL_KEY), assignments: (await stored(page, CAL_KEY))?.cameraAssignments };
    await tap(page, 'home-settings');
    await tap(page, 'set-clear');
    await tap(page, 'set-clear-confirm');
    await page.waitForTimeout(800);
    const cleared = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('spatial-hologram.')));
    evidence('r36-migrate-clear', { after, cleared });
    expect(after.record?.version).toBe(3);
    expect(after.assignments).toEqual({ 'dev-inner-sim': { role: 'inner', label: 'simulated inner camera (test)' } });
    expect(cleared).not.toContain(VCAL_KEY);
  });
});

// ============================================================================================ R32 – R35
const charState = (p: Page) => p.evaluate(() => {
  const a = (window as any).__spatial.app;
  let models = 0;
  for (const c of a.character.root.children) { let skinned = false; c.traverse((o: any) => { if (o.isSkinnedMesh) skinned = true; }); if (skinned) models++; }
  return { url: a.characterUrl as string, state: a.characterState as string, loadingUrl: a.loadingUrl as string, download: a.characterDownload ?? null, error: a.characterError as string, models };
});
/** hold the download of one character until released (a slow network, deterministic) */
async function holdDownload(p: Page, file: string) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await p.route(`**/characters/extra/${file}`, async (route) => { await gate; await route.continue().catch(() => {}); });
  return release;
}

test.describe('D07 R32 – R35 — characters, builder draft, diagnostics', () => {
  const CAL_NONE = () => calWith({});
  async function builderAt2(p: Page) {
    await tap(p, 'home-start');
    await tap(p, 'builder-next');
    await p.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready', null, { timeout: 90_000 });
  }

  for (const seq of [['mint', 'seed'], ['mint', 'vivi'], ['mint', 'leave']] as const) {
    // the held download must reach page.route: requests a service worker answers are not routed (Playwright), so the
    // SW is blocked here (a slow network without the offline cache); R33 keeps the real SW
    test.describe(() => { test.use({ serviceWorkers: 'block' }); test(`R32 A→${seq.join('→')}: the last choice wins`, async ({ page }) => {
      test.setTimeout(240_000);
      await seed(page, { [CAL_KEY]: CAL_NONE() });
      await boot(page);
      await builderAt2(page);
      const start = await charState(page);
      const relMint = await holdDownload(page, 'mint.vrm');
      await tap(page, 'char-card-mint');
      await expect.poll(() => charState(page).then((c) => c.loadingUrl)).toBe('characters/extra/mint.vrm');
      let relVivi: (() => void) | null = null;
      if (seq[1] === 'seed') await tap(page, 'char-card-seed-san');
      else if (seq[1] === 'vivi') { relVivi = await holdDownload(page, 'vivi.vrm'); await tap(page, 'char-card-vivi'); }
      else { await tap(page, 'builder-back'); await tap(page, 'builder-back'); await expect(page.getByTestId('home')).toBeVisible(); } // 2/3 → 1/3 → Home
      const mid = await charState(page);
      relMint();
      await page.waitForTimeout(6000);
      relVivi?.();
      const want = seq[1] === 'vivi' ? 'characters/extra/vivi.vrm' : start.url;
      const end = await until(() => charState(page), (c) => c.url === want && c.state === 'ready' && !c.loadingUrl, 90_000);
      await page.waitForTimeout(1500);
      const final = await charState(page);
      evidence(`r32-${seq.join('-')}`, { start, mid, final });
      console.log(`[R32 ${seq.join('→')}]`, JSON.stringify({ start, mid, final }));
      expect(final.url).toBe(want);
      expect(final.state).toBe('ready');
      expect(final.loadingUrl).toBe('');
      expect(final.models).toBe(1);
      expect(end.url).toBe(want);
    }); });
  }

  test('R33: offline, an un-downloaded character fails visibly with a retry and the current character stays', async ({ page, context }) => {
    test.setTimeout(300_000);
    await seed(page, { [CAL_KEY]: CAL_NONE() });
    await boot(page);
    await page.waitForFunction(() => (window as any).__spatial.app.offline.state.kind === 'ready', null, { timeout: 120_000 });
    await context.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => (window as any).__spatial?.consumer, null, { timeout: 60_000 });
    await builderAt2(page);
    const before = await charState(page);
    const cards = await page.evaluate(() => Object.fromEntries(['seed-san', 'mint'].map((id) => [id, document.querySelector(`[data-testid=char-card-${id}]`)?.textContent ?? ''])));
    await tap(page, 'char-card-mint');
    const failed = await until(() => charState(page), (c) => c.state !== 'loading' && !c.loadingUrl, 30_000);
    await page.waitForTimeout(500);
    await shot(page, 'r33-offline-builder');
    const ui = { text: await page.getByTestId('char-state').textContent(), retry: await visible(page, 'char-retry'), mintPressed: await page.getByTestId('char-card-mint').getAttribute('aria-pressed') };
    await context.setOffline(false);
    let retried = null;
    if (ui.retry) {
      await tap(page, 'char-retry');
      retried = await until(() => charState(page), (c) => c.url === 'characters/extra/mint.vrm' && c.state === 'ready', 120_000);
    }
    const out = { before, cards, failed, ui, retried };
    evidence('r33-offline', out);
    console.log('[R33]', JSON.stringify(out));
    expect(failed.url, 'the current character stays on stage').toBe(before.url);
    expect(failed.state).toBe('ready');
    expect(ui.text ?? '').toContain('未能下載');
    expect(ui.text ?? '').toContain('離線');
    expect(ui.retry).toBe(true);
    expect(ui.mintPressed).toBe('false');
    expect(cards['seed-san']).toContain('已下載');
    expect(cards.mint).toContain('需要連線');
    expect(retried?.url).toBe('characters/extra/mint.vrm');
  });

  test('R34: an abandoned builder preview never replaces the last show', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, { [CAL_KEY]: CAL_NONE() });
    await boot(page);
    const last = async () => page.evaluate(() => { const a = (window as any).__spatial.app, ps = a.scenes.proof; return { scene: ps.consumerScene, motion: ps.charMotion, url: a.characterUrl }; });
    // the show: dots + Wave
    await tap(page, 'home-start');
    await tap(page, 'scene-card-dots');
    await tap(page, 'builder-next');
    await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready', null, { timeout: 90_000 });
    await tap(page, 'motion-cat-interact');
    await tap(page, 'motion-Wave');
    await tap(page, 'builder-next');
    await tap(page, 'builder-go');
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 60_000 }).toBe('show');
    const shown = await last();
    await tap(page, 'bar-back');
    // a preview: meadow + another motion, then 上一步 back to Home
    await tap(page, 'home-start');
    await tap(page, 'scene-card-meadow');
    await tap(page, 'builder-next');
    await tap(page, 'motion-cat-stand');
    await tap(page, 'motion-Idle');
    await tap(page, 'builder-back');
    await tap(page, 'builder-back');
    await expect(page.getByTestId('home')).toBeVisible();
    const prefs = await stored(page, PREFS_KEY);
    await tap(page, 'home-resume');
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 60_000 }).toBe('show');
    const resumed = await last();
    evidence('r34', { shown, storedAfterPreview: prefs, resumed });
    console.log('[R34]', JSON.stringify({ shown, prefs, resumed }));
    expect(resumed).toEqual(shown);
    expect(prefs.scene).toBe(shown.scene);
    expect(prefs.motion).toBe(shown.motion);
  });

  test('R35: Home export carries the last show\'s history without starting the camera; no history → reason', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, { [CAL_KEY]: CAL_NONE() });
    await boot(page);
    const exportFromHome = async () => {
      await tap(page, 'home-settings');
      const dl = page.waitForEvent('download', { timeout: 20_000 });
      const t0 = Date.now();
      await tap(page, 'export-report');
      const watch: { camera: string; running: boolean }[] = [];
      const poll = (async () => { for (let i = 0; i < 40; i++) { watch.push(await page.evaluate(() => ({ camera: (window as any).__spatial.app.tracking.camera.state, running: (window as any).__spatial.app.running }))); await page.waitForTimeout(250); } })();
      const d = await dl.catch(() => null);
      const ms = Date.now() - t0;
      await poll;
      const json = d ? JSON.parse(readFileSync((await d.path())!, 'utf8')) : null;
      await page.keyboard.press('Escape').catch(() => {});
      return { ms, recordingLength: json?.recording?.length ?? null, source: json?.recordingSource ?? null, note: json?.recordingNote ?? null, cameraEverActive: watch.some((w) => w.camera === 'active'), loopEverRunning: watch.some((w) => w.running) };
    };
    const none = await exportFromHome();
    await page.reload();
    await page.waitForFunction(() => (window as any).__spatial?.consumer);
    await tap(page, 'home-start');
    await tap(page, 'builder-next');
    await tap(page, 'builder-next');
    await tap(page, 'builder-go');
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 60_000 }).toBe('show');
    await page.waitForTimeout(4000);
    await tap(page, 'bar-back');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.waitForTimeout(800);
    const withHistory = await exportFromHome();
    evidence('r35', { none, withHistory });
    console.log('[R35]', JSON.stringify({ none, withHistory }));
    expect(withHistory.recordingLength).toBeGreaterThan(10);
    expect(withHistory.source).toBe('last-show');
    expect(withHistory.cameraEverActive).toBe(false);
    expect(withHistory.loopEverRunning).toBe(false);
    expect(none.recordingLength).toBe(0);
    expect(none.source).toBe('none');
    expect(none.note ?? '').toContain('展示');
  });
});


