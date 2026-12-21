/**
 * Directive 07 addendum (docs/DIRECTIVE_07_SPEC.md §11) — production UI integration for the independent review of
 * PR #28: R38 a camera check bound to one stream of one camera (position / show / restart / hidden / revoked), R39 the
 * one-tap confirmation of a probable camera, R41 the character switched in the show, R33 the retry brought into view.
 * CONTROLLED SENSOR INPUT (labelled): Chromium fake camera; the DETERMINISTIC CAMERA SEAM is the production
 * CameraEngine's own fields (the track settings it reads — deviceId / label — and its own revoked / release paths), then
 * the production re-check (`recheckCamera` = the devicechange / posture path) and `setup.tick`; a landmarker stub for a
 * SIMULATED VIEWER. Not real face tracking. D07_BASE=<url> runs the same spec against the Before build.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D07_PHASE');

const PHASE = process.env.D07_PHASE ?? 'after';
const EV = `${EV_ROOT}/d07/review/e2e-${PHASE}`;
const FX = JSON.parse(readFileSync('tests/e2e/fixtures/d07-storage.json', 'utf8')) as { calibration: any };
const VIEW = { width: 669, height: 951 };
const CAL_KEY = 'spatial-hologram.calibration';
const CHAR_KEY = 'spatial-hologram.character';

test.skip(({ browserName }) => browserName !== 'chromium', 'one engine');
test.use({ viewport: VIEW, deviceScaleFactor: 1, hasTouch: true, permissions: ['camera'], launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });
if (process.env.D07_BASE) test.use({ baseURL: process.env.D07_BASE });

const evidence = (name: string, obj: unknown) => { mkdirSync(EV, { recursive: true }); writeFileSync(`${EV}/${name}.json`, JSON.stringify(obj, null, 1)); };
const shot = async (p: Page, name: string) => { mkdirSync(EV, { recursive: true }); await p.screenshot({ path: `${EV}/${name}.jpg`, quality: 80 }).catch(() => {}); };

const VALID = FX.calibration.cameraProfiles.other;
const FRESH = FX.calibration.cameraProfiles.inner;
/** valid `other` profile bound to `id` / `label` (the others fresh), or no valid profile */
function calOther(bound: { id: string; label: string } | null): any {
  const c = structuredClone(FX.calibration);
  c.cameraProfiles.inner = { ...FRESH };
  c.cameraProfiles.outer = { ...FRESH };
  c.cameraProfiles.other = bound ? { ...VALID, boundDeviceId: bound.id, boundLabel: bound.label } : { ...FRESH };
  c.cameraAssignments = {};
  return c;
}
async function seed(page: Page, store: Record<string, unknown>) {
  await page.addInitScript((store) => {
    if (sessionStorage.getItem('d07r-seeded')) return;
    for (const [k, v] of Object.entries(store)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    localStorage.setItem('spatial-hologram.welcomed', '1');
    sessionStorage.setItem('d07r-seeded', '1');
  }, store);
}
async function boot(page: Page) {
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.consumer);
}
/** CAMERA SEAM (labelled): the track reports device `id` (and `label` when given) */
const pinCamera = (p: Page, id: string, label?: string) => p.evaluate(([id, label]) => {
  const cam = (window as any).__spatial.app.tracking.camera;
  cam.__realRead ??= cam.readSettings.bind(cam);
  cam.readSettings = () => { const prev = cam.settings?.deviceId ?? null; const r = cam.__realRead(); if (!cam.settings) return r; cam.__liveLabel = cam.settings.label; cam.settings = { ...cam.settings, deviceId: id, ...(label ? { label } : {}) }; return prev !== null && prev !== id; };
  // the enumeration reports the SAME device as the track (a real browser lists the live camera under its own id)
  cam.__realRefresh ??= cam.refreshDevices.bind(cam);
  const pinList = () => { const real = cam.__liveLabel ?? 'fake_device_0'; cam.devices = cam.devices.map((d: any) => (d.label === real ? { ...d, deviceId: id, label: label ?? d.label } : d)); };
  cam.refreshDevices = async () => { await cam.__realRefresh(); pinList(); return cam.devices; };
  pinList();
}, [id, label] as const);
/** the camera changes under the running stream (devicechange / posture → the production re-check) */
const switchCamera = async (p: Page, id: string, label?: string) => {
  await pinCamera(p, id, label);
  await p.evaluate(() => (window as any).__spatial.app.tracking.recheckCamera('d07 review seam: camera changed'));
};

/** SIMULATED VIEWER (labelled): eye at x = 0 (or `__viewer.hold`), eased like a person */
async function installViewer(p: Page) {
  await p.evaluate(() => {
    const w = (window as any).__spatial;
    const IPD = 0.063, HFOV = 62, PANEL_W = 110.93, INSET = 6, FROM_FOLD = 18;
    const sim: any = { x: 0, y: 0.25, z: 0.42, from: 0, target: 0, t0: 0 };
    (window as any).__viewer = sim;
    w.app.tracking.tracker.detect = (video: HTMLVideoElement) => {
      if (!video || video.readyState < 2) return null;
      const now = performance.now();
      const tg = sim.hold ?? 0;
      if (Math.abs(tg - sim.target) > 0.0005) { sim.from = sim.x; sim.target = tg; sim.t0 = now + 100; }
      sim.x = sim.from + (sim.target - sim.from) * Math.min(1, Math.max(0, (now - sim.t0) / 500));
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
  });
}

async function tap(p: Page, id: string, timeout = 30_000) {
  const el = p.getByTestId(id);
  for (let attempt = 0; ; attempt++) {
    await el.waitFor({ state: 'visible', timeout });
    await expect(el).toBeEnabled({ timeout });
    await el.evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
    const b = await el.boundingBox();
    if (!b) { if (attempt < 3) continue; throw new Error(`${id}: no box`); }
    await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    return;
  }
}
const visible = (p: Page, id: string) => p.getByTestId(id).isVisible().catch(() => false);
async function until<T>(fn: () => Promise<T>, ok: (v: T) => boolean, ms: number): Promise<T> {
  const t0 = Date.now();
  let v = await fn();
  while (!ok(v) && Date.now() - t0 < ms) { await new Promise((r) => setTimeout(r, 150)); v = await fn(); }
  return v;
}
const state = (p: Page) => p.evaluate(() => {
  const w = (window as any).__spatial, a = w.app, t = a.tracking, c = w.setup.camCheck;
  return { step: w.setup.step as string, mode: t.mode as string, camera: t.camera.state as string, status: t.stats.status as string, frames: t.stats.processedFrames as number, role: t.identity.role as string, deviceId: t.identity.deviceId as string | null, eyeX: a.eye[0] as number, camCheck: c ? { state: c.state, reason: c.reason ?? null, match: c.match ?? null } : null, profileHold: t.profileHold ?? 'n/a (Before)', serial: t.camera.streamSerial ?? 'n/a (Before)' };
});
const stored = (p: Page, k: string) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), k);
const storedRaw = (p: Page, k: string) => p.evaluate((k) => localStorage.getItem(k), k);
const ui = async (p: Page) => ({ panel: (await visible(p, 'cam-verify')) ? await p.getByTestId('cam-verify-msg').textContent() : null, confirm: await visible(p, 'cam-confirm'), cont: await visible(p, 'hud-continue'), hint: await p.evaluate(() => document.querySelector('.show-hint.on')?.textContent ?? null) }); // never waits (no hint = null)

/** Home → builder → 開始展示 → the camera check (returns when it leaves `checking`) */
async function toCheck(p: Page) {
  await tap(p, 'home-start');
  await tap(p, 'builder-next');
  await tap(p, 'builder-next');
  await tap(p, 'builder-go');
  return until(() => state(p), (s) => s.step === 'show' || (!!s.camCheck && s.camCheck.state !== 'checking'), 30_000);
}
/** ok camera check in the viewing-position step → the user's 繼續展示 (headless never reaches READY) → show */
async function toShow(p: Page) {
  let s = await state(p);
  if (s.step === 'position') {
    await tap(p, 'hud-continue', 15_000).catch(async (e) => { if ((await state(p)).step !== 'show') throw e; });
    s = await until(() => state(p), (x) => x.step === 'show', 15_000);
  }
  return s;
}
/** live samples arrive and the eye follows a 60 mm head move */
async function liveCheck(p: Page) {
  const s0 = await state(p);
  await p.waitForTimeout(1500);
  const s1 = await state(p);
  await p.evaluate(() => { (window as any).__viewer.hold = 0.06; });
  await p.waitForTimeout(2000);
  const s2 = await state(p);
  await p.evaluate(() => { delete (window as any).__viewer.hold; });
  await p.waitForTimeout(1200);
  return { mode: s1.mode, status: s1.status, newFrames: s1.frames - s0.frames, eyeMoveMm: Math.round((s2.eyeX - s1.eyeX) * 1000) };
}
const LIVE_OK = (l: { mode: string; status: string; newFrames: number; eyeMoveMm: number }) => l.mode === 'LIVE CAMERA' && l.status === 'tracking' && l.newFrames >= 10 && l.eyeMoveMm >= 30;
const A = { id: 'dev-a-sim', label: 'fake_device_0' }; // Chromium's fake camera label
const B = { id: 'dev-b-sim', label: 'Other camera (test)' };

// ============================================================================================ R38
test.describe('D07 R38 — a camera check is bound to one stream of one camera', () => {
  test('R38 A→B during the viewing-position step: the old ok is dropped; 繼續展示 / READY never enter the show', async ({ page }) => {
    test.setTimeout(180_000);
    await seed(page, { [CAL_KEY]: calOther(A) });
    await boot(page);
    await pinCamera(page, A.id);
    await installViewer(page);
    const check = await toCheck(page);
    const before = { state: check, ui: await ui(page) };
    await switchCamera(page, B.id, B.label);
    await page.waitForTimeout(1500);
    const after = { state: await state(page), ui: await ui(page), verify: await page.evaluate(() => (window as any).__spatial.setup.verifyCamBinding?.() ?? 'n/a (Before)') };
    await shot(page, 'r38-position-a-to-b');
    // the user's 繼續展示 (if it is still offered — Before)
    let continued: unknown = null;
    if (after.ui.cont) {
      await tap(page, 'hud-continue', 5_000).catch(() => {});
      const s = await until(() => state(page), (x) => x.step === 'show', 10_000);
      continued = { step: s.step, mode: s.mode, role: s.role, deviceId: s.deviceId };
    }
    const out = { before, after, continued };
    evidence('r38-position', out);
    console.log('[R38 position]', JSON.stringify(out));
    expect(check.camCheck?.state).toBe('ok');
    expect(after.state.camCheck?.state, 'the ok of camera A no longer stands for camera B').toBe('unverified');
    expect(after.state.camCheck?.reason).toBe('other-device');
    expect(after.state.step).toBe('position');
    expect(after.ui.cont).toBe(false);
    expect(after.ui.panel).toContain('唔同');
    expect(after.verify).toBe(false);
    expect(after.state.profileHold).toBe(true);
    expect(continued).toBeNull();
  });

  test('R38 A→B during the show: the panel over the show, the eye of camera B is never used, no silent simulation', async ({ page }) => {
    test.setTimeout(180_000);
    await seed(page, { [CAL_KEY]: calOther(A) });
    await boot(page);
    await pinCamera(page, A.id);
    await installViewer(page);
    await toCheck(page);
    const inShow = await toShow(page);
    const liveA = await liveCheck(page);
    await switchCamera(page, B.id, B.label);
    await page.waitForTimeout(1500);
    const s1 = await state(page);
    const u1 = await ui(page);
    await shot(page, 'r38-show-a-to-b');
    // the viewer moves 60 mm: with camera B's frames the eye must not follow (held, eased to the default eye)
    await page.evaluate(() => { (window as any).__viewer.hold = 0.06; });
    await page.waitForTimeout(2000);
    const s2 = await state(page);
    await page.evaluate(() => { delete (window as any).__viewer.hold; });
    const out = { inShow: { step: inShow.step, mode: inShow.mode }, liveA, afterSwitch: { state: s1, ui: u1 }, eyeMoveWithBmm: Math.round((s2.eyeX - s1.eyeX) * 1000), modeAfter: s2.mode };
    evidence('r38-show', out);
    console.log('[R38 show]', JSON.stringify(out));
    expect(inShow.step).toBe('show');
    expect(LIVE_OK(liveA), JSON.stringify(liveA)).toBe(true);
    expect(s1.step).toBe('show');
    expect(s1.camCheck?.state).toBe('unverified');
    expect(s1.profileHold).toBe(true);
    expect(u1.panel).toContain('唔同');
    expect(Math.abs(out.eyeMoveWithBmm), 'the eye does not follow camera B').toBeLessThan(5);
    expect(s2.mode, 'never a silent switch to simulation').toBe('LIVE CAMERA');
  });

  test('R38 same camera: stream restart and hidden → visible re-verify without a panel; permission revoked → blocked', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, { [CAL_KEY]: calOther(A) });
    await boot(page);
    await pinCamera(page, A.id);
    await installViewer(page);
    await toCheck(page);
    await toShow(page);
    const trace = async (ms: number) => { const seen = new Set<string>(); let panel = false; const t0 = Date.now(); while (Date.now() - t0 < ms) { const s = await state(page); seen.add(s.camCheck?.state ?? 'null'); panel ||= await visible(page, 'cam-verify'); await page.waitForTimeout(100); } return { seen: [...seen], panel }; };
    // (1) stream restart of the same camera (the production startCamera = 重試 / settings change path)
    const serial0 = (await state(page)).serial;
    await page.evaluate(() => void (window as any).__spatial.app.tracking.startCamera());
    const restart = await trace(4000);
    const afterRestart = await state(page);
    const liveRestart = await liveCheck(page);
    // (2) hidden → released after the grace period → visible again
    await page.evaluate(() => (window as any).__spatial.app.tracking.setHidden(true));
    await page.waitForTimeout(3600);
    const hidden = { state: await state(page), ui: await ui(page) };
    await shot(page, 'r38-hidden-checking');
    await page.evaluate(() => (window as any).__spatial.app.tracking.setHidden(false));
    const resumed = await until(() => state(page), (s) => s.camera === 'active' && s.camCheck?.state === 'ok', 20_000);
    const resumeTrace = await trace(1500);
    const liveResume = await liveCheck(page);
    // (3) permission revoked while showing (the CameraEngine's own revoked handler)
    await page.evaluate(() => { const c = (window as any).__spatial.app.tracking.camera; c.startGen++; c.wantActive = false; c.stopTracks(); c.set('revoked', 'Camera permission was revoked.'); });
    await page.waitForTimeout(1200);
    const revoked = { state: await state(page), ui: await ui(page) };
    await shot(page, 'r38-revoked');
    const out = { serial0, restart, afterRestart, liveRestart, hidden, resumed: { step: resumed.step, camCheck: resumed.camCheck, serial: resumed.serial }, resumeTrace, liveResume, revoked };
    evidence('r38-same-camera', out);
    console.log('[R38 same camera]', JSON.stringify(out));
    expect(afterRestart.camCheck?.state).toBe('ok');
    expect(afterRestart.step).toBe('show');
    expect(restart.panel, 'a restart of the same camera never asks').toBe(false);
    expect(restart.seen, 'the restart was re-verified (checking → ok)').toContain('checking');
    expect(LIVE_OK(liveRestart), JSON.stringify(liveRestart)).toBe(true);
    expect(hidden.state.camCheck?.state, 'released camera = not verified').toBe('checking');
    expect(hidden.ui.hint).toBe('確認緊鏡頭…');
    expect(resumed.camCheck?.state).toBe('ok');
    expect(resumeTrace.panel).toBe(false);
    expect(LIVE_OK(liveResume), JSON.stringify(liveResume)).toBe(true);
    expect(revoked.state.camCheck).toMatchObject({ state: 'blocked', reason: 'denied' });
    expect(revoked.ui.panel).toContain('鏡頭權限被拒絕');
    expect(revoked.state.step).toBe('show');
  });
});

// ============================================================================================ R39
test.describe('D07 R39 — a probable camera is confirmed once, never re-bound silently', () => {
  test('R39 bound A, live B with the same unique label → 「係同一個鏡頭」 → LIVE; the binding moves to B only after the tap', async ({ page }) => {
    test.setTimeout(180_000);
    await seed(page, { [CAL_KEY]: calOther(A) });
    await boot(page);
    await pinCamera(page, 'dev-b-sim'); // the label stays Chromium's fake_device_0 = the bound label
    await installViewer(page);
    const check = await toCheck(page);
    const u = await ui(page);
    const boundBeforeTap = (await stored(page, CAL_KEY))?.cameraProfiles?.other?.boundDeviceId ?? null;
    await shot(page, 'r39-confirm-panel');
    let tapped = false;
    if (u.confirm) { tapped = true; await tap(page, 'cam-confirm'); await until(() => state(page), (s) => s.camCheck?.state === 'ok', 10_000); }
    const show = await toShow(page);
    const live = show.step === 'show' ? await liveCheck(page) : null;
    const boundAfter = (await stored(page, CAL_KEY))?.cameraProfiles?.other?.boundDeviceId ?? null;
    const out = { check, ui: u, boundBeforeTap, tapped, show: { step: show.step, mode: show.mode, camCheck: show.camCheck }, live, boundAfter };
    evidence('r39-confirm', out);
    console.log('[R39]', JSON.stringify(out));
    expect(check.camCheck).toMatchObject({ state: 'confirm', match: 'probable' });
    expect(u.confirm).toBe(true);
    expect(u.cont).toBe(false);
    expect(boundBeforeTap, 'nothing re-bound before the user confirms').toBe('dev-a-sim');
    expect(show.step).toBe('show');
    expect(live && LIVE_OK(live), JSON.stringify(live)).toBe(true);
    expect(boundAfter).toBe('dev-b-sim');
  });
});

// ============================================================================================ R41
const charState = (p: Page) => p.evaluate(() => {
  const a = (window as any).__spatial.app;
  let models = 0;
  for (const c of a.character.root.children) { let skinned = false; c.traverse((o: any) => { if (o.isSkinnedMesh) skinned = true; }); if (skinned) models++; }
  return { url: a.characterUrl as string, state: a.characterState as string, loadingUrl: a.loadingUrl as string, download: a.characterDownload ?? null, models };
});
const SEED = 'characters/seed-san.vrm';
const URL = { mint: 'characters/extra/mint.vrm', vivi: 'characters/extra/vivi.vrm' };
test.describe('D07 R41 — a character switched in the show is remembered once it is on stage', () => {
  // the held / failed download must reach page.route (a service worker answer is not routed) → SW blocked here
  test.use({ serviceWorkers: 'block' });
  /** simulation-only (no valid profile): 開始展示 opens the show without the camera */
  async function startShow(p: Page) {
    await tap(p, 'home-start');
    await tap(p, 'builder-next');
    await tap(p, 'builder-next');
    await tap(p, 'builder-go');
    await expect.poll(() => state(p).then((s) => s.step), { timeout: 30_000 }).toBe('show');
    await p.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready', null, { timeout: 90_000 });
  }
  async function switchTo(p: Page, id: 'mint' | 'vivi') {
    if (!(await visible(p, 'sw-tab-char'))) await tap(p, 'bar-switch');
    await tap(p, 'sw-tab-char');
    await tap(p, `sw-char-${id}`);
  }
  async function home(p: Page) {
    if (await visible(p, 'sheet-close')) await tap(p, 'sheet-close');
    await tap(p, 'bar-back');
    await expect(p.getByTestId('home')).toBeVisible();
  }
  async function resume(p: Page) {
    await p.reload();
    await p.waitForFunction(() => (window as any).__spatial?.consumer);
    await tap(p, 'home-resume');
    await expect.poll(() => state(p).then((s) => s.step), { timeout: 30_000 }).toBe('show');
    await until(() => charState(p), (c) => c.state === 'ready' && !c.loadingUrl, 90_000);
    return charState(p);
  }
  async function hold(p: Page, file: string) {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await p.route(`**/characters/extra/${file}`, async (route) => { await gate; await route.continue().catch(() => {}); });
    return release;
  }
  const lsChar = async (p: Page) => (await storedRaw(p, CHAR_KEY)) ?? SEED; // nothing stored = the built-in default

  test('R41 show A→B → Home → reload → 繼續上次展示 = B', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, { [CAL_KEY]: calOther(null) });
    await boot(page);
    await startShow(page);
    await switchTo(page, 'mint');
    await until(() => charState(page), (c) => c.url === URL.mint && c.state === 'ready' && !c.loadingUrl, 90_000);
    const storedInShow = await lsChar(page);
    await home(page);
    const r = await resume(page);
    const out = { storedInShow, resumed: r };
    evidence('r41-show-switch', out);
    console.log('[R41 show A→B]', JSON.stringify(out));
    expect(storedInShow).toBe(URL.mint);
    expect(r.url).toBe(URL.mint);
    expect(r.models).toBe(1);
  });

  test('R41 builder A→B → cancel → 繼續上次展示 = A (a preview is not committed)', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, { [CAL_KEY]: calOther(null) });
    await boot(page);
    await startShow(page);
    await home(page);
    await tap(page, 'home-start');
    await tap(page, 'builder-next');
    await tap(page, 'char-card-mint');
    await until(() => charState(page), (c) => c.url === URL.mint && c.state === 'ready' && !c.loadingUrl, 90_000);
    await tap(page, 'builder-back');
    await tap(page, 'builder-back');
    await expect(page.getByTestId('home')).toBeVisible();
    const storedAfterCancel = await lsChar(page);
    const r = await resume(page);
    evidence('r41-builder-cancel', { storedAfterCancel, resumed: r });
    expect(storedAfterCancel).toBe(SEED);
    expect(r.url).toBe(SEED);
  });

  test('R41 show A→B fails → 繼續上次展示 = A', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, { [CAL_KEY]: calOther(null) });
    await boot(page);
    await startShow(page);
    await page.route('**/characters/extra/mint.vrm', (route) => route.abort('internetdisconnected'));
    await switchTo(page, 'mint');
    const failed = await until(() => charState(page), (c) => c.download?.state === 'error' || (!c.loadingUrl && c.state === 'ready' && c.url === SEED && !!c.download), 60_000);
    const storedAfterFail = await lsChar(page);
    await page.unroute('**/characters/extra/mint.vrm');
    await home(page);
    const r = await resume(page);
    evidence('r41-show-fail', { failed, storedAfterFail, resumed: r });
    expect(failed.url).toBe(SEED);
    expect(storedAfterFail).toBe(SEED);
    expect(r.url).toBe(SEED);
  });

  test('R41 show A→B→C → 繼續上次展示 = C', async ({ page }) => {
    test.setTimeout(300_000);
    await seed(page, { [CAL_KEY]: calOther(null) });
    await boot(page);
    await startShow(page);
    await switchTo(page, 'mint');
    await until(() => charState(page), (c) => c.url === URL.mint && c.state === 'ready' && !c.loadingUrl, 90_000);
    await switchTo(page, 'vivi');
    await until(() => charState(page), (c) => c.url === URL.vivi && c.state === 'ready' && !c.loadingUrl, 90_000);
    const storedInShow = await lsChar(page);
    await home(page);
    const r = await resume(page);
    evidence('r41-show-abc', { storedInShow, resumed: r });
    expect(storedInShow).toBe(URL.vivi);
    expect(r.url).toBe(URL.vivi);
    expect(r.models).toBe(1);
  });

  test('R41 show A→B still downloading → 返回 → the late B never lands (stage or storage)', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, { [CAL_KEY]: calOther(null) });
    await boot(page);
    await startShow(page);
    const release = await hold(page, 'mint.vrm');
    await switchTo(page, 'mint');
    await expect.poll(() => charState(page).then((c) => c.loadingUrl)).toBe(URL.mint);
    await home(page);
    const atExit = await charState(page);
    release();
    await page.waitForTimeout(8000);
    const late = await charState(page);
    const storedLate = await lsChar(page);
    evidence('r41-pending-exit', { atExit, late, storedLate });
    console.log('[R41 pending exit]', JSON.stringify({ atExit, late, storedLate }));
    expect(late.url).toBe(SEED);
    expect(late.models).toBe(1);
    expect(storedLate).toBe(SEED);
  });
});

// ============================================================================================ R33 UI
test.describe('D07 R33 UI — the retry is brought into view', () => {
  test('R33 offline failure at 669×951: message + 再試一次 fully inside the builder body, touchable at centre / top / bottom', async ({ page, context }) => {
    test.setTimeout(300_000);
    await seed(page, { [CAL_KEY]: calOther(null) });
    await boot(page);
    await page.waitForFunction(() => (window as any).__spatial.app.offline.state.kind === 'ready', null, { timeout: 120_000 });
    await context.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => (window as any).__spatial?.consumer, null, { timeout: 60_000 });
    await tap(page, 'home-start');
    await tap(page, 'builder-next');
    await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready', null, { timeout: 90_000 });
    const builderTop0 = await page.getByTestId('builder').evaluate((e) => e.getBoundingClientRect().top);
    await tap(page, 'char-card-mint');
    await until(() => charState(page), (c) => c.download?.state === 'error', 30_000);
    await page.waitForTimeout(600);
    const geo = await page.evaluate(() => {
      const r = document.querySelector('[data-testid=char-retry]') as HTMLElement;
      const body = r.closest('.b-body') as HTMLElement;
      const rr = r.getBoundingClientRect(), br = body.getBoundingClientRect();
      const hit = (y: number) => { const e = document.elementFromPoint(rr.left + rr.width / 2, y); return !!e && (e === r || r.contains(e)); };
      const msg = (document.querySelector('[data-testid=char-state]') as HTMLElement).getBoundingClientRect();
      return { retry: { top: rr.top, bottom: rr.bottom, h: rr.height }, body: { top: br.top, bottom: br.bottom }, msg: { top: msg.top, bottom: msg.bottom }, inside: rr.top >= br.top - 0.5 && rr.bottom <= br.bottom + 0.5, hitCentre: hit(rr.top + rr.height / 2), hitTop: hit(rr.top + 2), hitBottom: hit(rr.bottom - 2), builderTop: (document.querySelector('[data-testid=builder]') as HTMLElement).getBoundingClientRect().top, scrollTop: body.scrollTop };
    });
    await shot(page, 'r33-ui-retry');
    await context.setOffline(false);
    const out = { builderTop0, ...geo };
    evidence('r33-ui', out);
    console.log('[R33 UI]', JSON.stringify(out));
    expect(geo.inside, JSON.stringify(geo)).toBe(true);
    expect([geo.hitCentre, geo.hitTop, geo.hitBottom]).toEqual([true, true, true]);
    expect(geo.msg.top, 'the message is visible too').toBeGreaterThanOrEqual(geo.body.top - 0.5);
    expect(geo.builderTop, 'the builder did not move').toBeCloseTo(builderTop0, 0);
  });
});
