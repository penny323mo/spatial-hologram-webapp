/**
 * Directive 07 review round 2 (docs/DIRECTIVE_07_SPEC.md §12) — production UI integration: R38a the camera binding is
 * verified before a sample is used (first frame, idle), R38b a consumer LIVE entry is verified through the crease step
 * (+ the crease-only Home), R39 a confirmation is bound to the evidence it was asked on, R41 a late character after
 * 重新校準, R42 one diagnostic session per started show, R31 one run result (labelled PERFORMANCE SEAM).
 * CONTROLLED SENSOR INPUT (labelled): Chromium fake camera; the DETERMINISTIC CAMERA SEAM is the production
 * CameraEngine's own fields (track settings deviceId / label, its enumeration list, its stream serial) followed by the
 * production re-check (`recheckCamera` = the devicechange / posture path); a landmarker stub for a SIMULATED VIEWER.
 * Not real face tracking. D07_BASE=<url> runs the same spec against another build (the Before build).
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D07_PHASE');

const PHASE = process.env.D07_PHASE ?? 'after';
const EV = `${EV_ROOT}/d07/review2/e2e-${PHASE}`;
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
/** valid `other` profile bound to `bound` (others fresh); `other` = a patch over the valid profile (e.g. axisVersion 2) */
function calOther(bound: { id: string; label: string } | null, other: Record<string, unknown> | null = null): any {
  const c = structuredClone(FX.calibration);
  c.cameraProfiles.inner = { ...FRESH };
  c.cameraProfiles.outer = { ...FRESH };
  c.cameraProfiles.other = other ? { ...VALID, ...other } : bound ? { ...VALID, boundDeviceId: bound.id, boundLabel: bound.label } : { ...FRESH };
  c.cameraAssignments = {};
  return c;
}
async function seed(page: Page, store: Record<string, unknown>) {
  await page.addInitScript((store) => {
    if (sessionStorage.getItem('d07r2-seeded')) return;
    for (const [k, v] of Object.entries(store)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    localStorage.setItem('spatial-hologram.welcomed', '1');
    sessionStorage.setItem('d07r2-seeded', '1');
  }, store);
}
async function boot(page: Page) {
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.consumer);
}
/** CAMERA SEAM (labelled): the track reports device `id` / `label` (default: Chromium's own label); the enumeration
 *  lists the live camera under the same id + label (+ `__extra` devices). Applied by the next settings re-read. */
const setCamera = (p: Page, id: string, label: string | null = null) => p.evaluate(([id, label]) => {
  const cam = (window as any).__spatial.app.tracking.camera;
  cam.__pin = { id, label };
  if (cam.__seam) return cam.__pinList();
  cam.__seam = true;
  cam.__realRead = cam.readSettings.bind(cam);
  cam.__realRefresh = cam.refreshDevices.bind(cam);
  cam.readSettings = () => {
    const prev = cam.settings?.deviceId ?? null;
    const r = cam.__realRead();
    if (!cam.settings) return r;
    cam.__realLabel ??= cam.settings.label;
    cam.settings = { ...cam.settings, deviceId: cam.__pin.id, label: cam.__pin.label ?? cam.__realLabel };
    return prev !== null && prev !== cam.__pin.id;
  };
  cam.__pinList = () => {
    const real = cam.__realLabel ?? 'fake_device_0';
    cam.__realList ??= cam.devices.map((d: any) => ({ ...d }));
    cam.devices = cam.__realList.map((d: any) => (d.label === real ? { ...d, deviceId: cam.__pin.id, label: cam.__pin.label ?? d.label } : d)).concat(cam.__extra ?? []);
  };
  cam.refreshDevices = async () => { cam.__realList = null; await cam.__realRefresh(); cam.__pinList(); return cam.devices; };
  cam.__pinList();
}, [id, label] as const);
/** the camera changes under the running stream (devicechange / posture → the production re-check) */
const switchCamera = async (p: Page, id: string, label: string | null = null) => {
  await setCamera(p, id, label);
  await p.evaluate(() => (window as any).__spatial.app.tracking.recheckCamera('d07 review2 seam: camera changed'));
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

/** SIMULATED VIEWER that follows the calibration steps (copied from d07-consumer.spec.ts — the advanced axis test,
 *  direction check and plane sweep need head movement) */
async function installGuidedViewer(p: Page, fault: { aim?: Record<string, number> } = {}) {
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
  const w = (window as any).__spatial, a = w.app, t = a.tracking, c = w.setup.camCheck, cp = t.camera;
  return { step: w.setup.step as string, mode: t.mode as string, camera: cp.state as string, status: t.stats.status as string, frames: t.stats.processedFrames as number, role: t.identity.role as string, deviceId: t.identity.deviceId as string | null, eyeX: a.eye[0] as number, camCheck: c ? { state: c.state as string, reason: (c.reason ?? null) as string | null, match: (c.match ?? null) as string | null } : null, profileHold: t.profileHold ?? 'n/a', serial: cp.streamSerial, calibrated: w.setupUi.calibrated as boolean, bound: { id: a.cal.cameraProfiles.other.boundDeviceId as string | null, label: a.cal.cameraProfiles.other.boundLabel as string | null } };
});
const ui = async (p: Page) => ({ panel: (await visible(p, 'cam-verify')) ? await p.getByTestId('cam-verify-msg').textContent() : null, confirm: await visible(p, 'cam-confirm'), cont: await visible(p, 'hud-continue') });
const storedCal = (p: Page) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null')?.cameraProfiles?.other ?? null, CAL_KEY).then((o: any) => (o ? { id: o.boundDeviceId, label: o.boundLabel } : null));

/** Home → builder (scene / character / settings) → 開始展示 */
async function toBuilderStep3(p: Page) {
  await tap(p, 'home-start');
  await tap(p, 'builder-next');
  await tap(p, 'builder-next');
}
/** 繼續展示 after an ok check (headless never reaches READY) → show */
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
const A = { id: 'dev-a-sim', label: 'fake_device_0' }; // Chromium's fake camera label = the bound label
const B = { id: 'dev-b-sim', label: 'Other camera (test)' };

// ============================================================================================ R38a
test.describe('D07 §12.1 R38a — the binding is verified before a sample is used', () => {
  test('R38a A→B: no frame (incl. the first) shows camera B; idle: the check drops and the panel shows without a drawn frame', async ({ page }) => {
    test.setTimeout(180_000);
    await seed(page, { [CAL_KEY]: calOther(A) });
    await boot(page);
    await setCamera(page, A.id);
    await installViewer(page);
    await toBuilderStep3(page);
    await tap(page, 'builder-go');
    await until(() => state(page), (s) => s.step === 'show' || (!!s.camCheck && s.camCheck.state !== 'checking'), 30_000);
    const inShow = await toShow(page);
    const liveA = await liveCheck(page);
    await page.waitForTimeout(1500); // settled on x ≈ 0 with camera A
    const out = await page.evaluate(async (B) => {
      const w = (window as any).__spatial, a = w.app, t = a.tracking, cam = t.camera, v = (window as any).__viewer;
      const rec = (k: string) => ({ k, frameId: a.snapshot?.frameId ?? null, eyeXmm: a.snapshot ? +(a.snapshot.eye[0] * 1000).toFixed(3) : null, lastShownXmm: t.lastShown ? +(t.lastShown[0] * 1000).toFixed(3) : null, profileHeldXmm: t.profileHeld ? +(t.profileHeld.eye[0] * 1000).toFixed(3) : null, profileHold: t.profileHold ?? null, camCheck: w.setup.camCheck ? { state: w.setup.camCheck.state, reason: w.setup.camCheck.reason ?? null } : null, deviceId: cam.settings?.deviceId ?? null });
      // RENDER-LOOP SEAM (labelled): the loop is held — a UI render resumes it through setLifecycle → resume(), so resume is
      // a no-op until the end; the frames below run in the normal frame order (sample → render → emit 'frame' → tick)
      a.resume = () => {};
      a.suspend();
      const rows = [rec('A: last drawn frame')];
      const frameIdBefore = a.snapshot?.frameId ?? null;
      // the camera becomes B under the running stream (production re-check), camera B sees the viewer at +60 mm
      cam.__pin = { id: B.id, label: B.label };
      t.recheckCamera('d07 review2 seam: camera changed');
      v.hold = 0.06; v.x = v.from = v.target = 0.06; v.t0 = 0;
      await new Promise((r) => setTimeout(r, 600)); // idle (no drawn frame); also lets the tracking-loss blend end
      const idle = { framesDrawn: (a.snapshot?.frameId ?? null) === frameIdBefore ? 0 : 'some', camCheck: w.setup.camCheck ? { state: w.setup.camCheck.state, reason: w.setup.camCheck.reason ?? null } : null, panel: !!document.querySelector('[data-testid="cam-verify"]') && (document.querySelector('[data-testid="cam-verify"]') as HTMLElement).offsetParent !== null, profileHold: t.profileHold ?? null };
      // ONE task: camera B delivers a fresh +60 mm sample, then three frames
      const r = t.tracker.detect(cam.video);
      t.injectDetection(r.faces, cam.video.videoWidth, cam.video.videoHeight, performance.now());
      for (let i = 1; i <= 3; i++) { a.frame(performance.now()); rows.push(rec(`frame ${i} (camera B)`)); }
      delete a.resume;
      a.resume();
      return { rows, idle };
    }, B);
    await page.waitForTimeout(800);
    const panelAfter = await ui(page);
    await shot(page, 'r38a-after-frames');
    await page.evaluate(() => { delete (window as any).__viewer.hold; });
    const res = { inShow: { step: inShow.step, mode: inShow.mode }, liveA, ...out, panelAfter };
    evidence('r38a-first-frame', res);
    console.log('[R38a]', JSON.stringify(res));
    const a0 = out.rows[0];
    expect(a0.camCheck?.state).toBe('ok');
    for (const r of out.rows.slice(1)) {
      expect(Math.abs((r.eyeXmm as number) - (a0.eyeXmm as number)), `${r.k}: shown eye vs camera A's last (mm)`).toBeLessThan(1);
      expect(r.lastShownXmm, `${r.k}: lastShown`).toBe(a0.lastShownXmm);
      expect(r.profileHold, `${r.k}: profileHold`).toBe(true);
      expect(r.camCheck?.state, `${r.k}: camCheck`).not.toBe('ok');
    }
    expect(out.idle.framesDrawn).toBe(0);
    expect(out.idle.camCheck?.state, 'idle: the check dropped without a drawn frame').not.toBe('ok');
    expect(out.idle.panel, 'idle: the panel is shown without a drawn frame').toBe(true);
    expect(panelAfter.panel).toContain('唔同');
    expect(LIVE_OK(liveA), `precondition (checked last): camera A was live — ${JSON.stringify(liveA)}`).toBe(true);
  });
});

// ============================================================================================ R38b
test.describe('D07 §12.2 R38b — a consumer LIVE entry is verified through the crease step', () => {
  for (const kind of ['crease-ok', 'crease-skip'] as const) {
    test(`R38b camera B, viewport 951 → 931 in the builder, ${kind}: the panel, never 繼續展示 / the show`, async ({ page }) => {
      test.setTimeout(180_000);
      await seed(page, { [CAL_KEY]: calOther(A) });
      await boot(page);
      await setCamera(page, B.id, B.label);
      await installViewer(page);
      await toBuilderStep3(page);
      await page.setViewportSize({ width: 669, height: 931 });
      await page.waitForFunction(() => (window as any).__spatial.app.viewport.h === 931);
      const pre = await page.evaluate(() => ({ creaseNeeded: (window as any).__spatial.setup.creaseNeeded, simOnly: (window as any).__spatial.consumer.state?.simOnly ?? null }));
      await tap(page, 'builder-go');
      await expect.poll(() => state(page).then((s) => s.step), { timeout: 30_000 }).toBe('crease');
      await tap(page, kind);
      const s = await until(() => state(page), (x) => x.step === 'show' || (x.step === 'position' && !!x.camCheck && x.camCheck.state !== 'checking'), 30_000);
      await page.waitForTimeout(1500);
      const s2 = await state(page);
      const u = await ui(page);
      await shot(page, `r38b-${kind}`);
      let continued: unknown = null;
      if (u.cont) {
        await tap(page, 'hud-continue', 5_000).catch(() => {});
        const x = await until(() => state(page), (y) => y.step === 'show', 10_000);
        continued = { step: x.step, mode: x.mode, deviceId: x.deviceId, camCheck: x.camCheck };
      }
      const out = { pre, atPosition: s, later: s2, ui: u, continued, stored: await storedCal(page) };
      evidence(`r38b-${kind}`, out);
      console.log(`[R38b ${kind}]`, JSON.stringify(out));
      expect(pre.creaseNeeded).toBe(true);
      expect(s2.step).toBe('position');
      expect(s2.camCheck, 'the check survives the crease step').not.toBeNull();
      expect(s2.camCheck?.state).toBe('unverified');
      expect(s2.camCheck?.reason).toBe('other-device');
      expect(s2.profileHold).toBe(true);
      expect(u.cont).toBe(false);
      expect(u.panel).toContain('唔同');
      expect(continued).toBeNull();
      expect(out.stored).toEqual({ id: A.id, label: A.label });
    });
  }
  test('R38b camera A through the same crease path: ok → 繼續展示 → LIVE show (no recalibration)', async ({ page }) => {
    test.setTimeout(180_000);
    await seed(page, { [CAL_KEY]: calOther(A) });
    await boot(page);
    await setCamera(page, A.id);
    await installViewer(page);
    await toBuilderStep3(page);
    await page.setViewportSize({ width: 669, height: 931 });
    await page.waitForFunction(() => (window as any).__spatial.app.viewport.h === 931);
    await tap(page, 'builder-go');
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 30_000 }).toBe('crease');
    await tap(page, 'crease-ok');
    const s = await until(() => state(page), (x) => x.step === 'show' || (!!x.camCheck && x.camCheck.state !== 'checking'), 30_000);
    const inShow = await toShow(page);
    const live = await liveCheck(page);
    const out = { atPosition: s, inShow: { step: inShow.step, mode: inShow.mode, camCheck: inShow.camCheck }, live, stored: await storedCal(page) };
    evidence('r38b-camera-a', out);
    console.log('[R38b camera A]', JSON.stringify(out));
    expect(s.camCheck?.state).toBe('ok');
    expect(inShow.step).toBe('show');
    expect(LIVE_OK(live), JSON.stringify(live)).toBe(true);
    expect(out.stored).toEqual({ id: A.id, label: A.label });
  });
  test('R38b crease-only cold start (931, crease line of 951, camera A): Home not 未校準, builder not simulation-only, crease → check → LIVE', async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 669, height: 931 });
    await seed(page, { [CAL_KEY]: calOther(A) });
    await boot(page);
    await setCamera(page, A.id);
    await installViewer(page);
    await expect(page.getByTestId('home')).toBeVisible();
    await page.waitForTimeout(300);
    const home = { status: await page.getByTestId('home-cal-status').textContent(), camera: (await state(page)).camera };
    await toBuilderStep3(page);
    const builderSim = await visible(page, 'builder-sim');
    evidence('r38b-crease-only-home', { home, builderSim });
    await tap(page, 'builder-go');
    const atStart = await until(() => state(page), (x) => x.step === 'crease' || x.step === 'show', 30_000);
    evidence('r38b-crease-only-home', { home, builderSim, afterStart: { step: atStart.step, mode: atStart.mode } });
    expect(atStart.step, 'a crease-only profile goes through the crease step (not the simulation show)').toBe('crease');
    await tap(page, 'crease-ok');
    const s = await until(() => state(page), (x) => x.step === 'show' || (!!x.camCheck && x.camCheck.state !== 'checking'), 30_000);
    const inShow = await toShow(page);
    const live = await liveCheck(page);
    const out = { home, builderSim, atPosition: s, inShow: { step: inShow.step, mode: inShow.mode }, live, stored: await storedCal(page) };
    evidence('r38b-crease-only-home', out);
    console.log('[R38b crease-only]', JSON.stringify(out));
    expect(home.status).not.toContain('未校準');
    expect(home.status).toContain('摺痕');
    expect(home.camera, 'Home never opens the camera').not.toBe('active');
    expect(builderSim).toBe(false);
    expect(s.camCheck?.state).toBe('ok');
    expect(inShow.step).toBe('show');
    expect(LIVE_OK(live), JSON.stringify(live)).toBe(true);
  });
});

// ============================================================================================ R39
test.describe('D07 §12.3 R39 — a confirmation is bound to the evidence it was asked on', () => {
  test('R39 pending confirm → label / duplicate label / device / stream change: nothing written; unchanged → one tap stores B', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, { [CAL_KEY]: calOther(A) });
    await boot(page);
    await setCamera(page, 'dev-b-sim'); // same label as the bound A (fake_device_0), another id → probable
    await installViewer(page);
    await toBuilderStep3(page);
    await tap(page, 'builder-go');
    const confirmShown = async () => until(() => state(page), (x) => x.camCheck?.state === 'confirm', 15_000);
    const first = await confirmShown();
    const rows: Record<string, unknown> = { first: { camCheck: first.camCheck, ui: await ui(page) } };
    /** ONE task: change the evidence, then the 「係同一個鏡頭」 handler (no tick in between) */
    const tapAfter = (change: string) => page.evaluate((change) => {
      const w = (window as any).__spatial, t = w.app.tracking, cam = t.camera;
      if (change === 'label') { cam.__pin = { id: 'dev-b-sim', label: 'Other camera (test)' }; t.recheckCamera('d07 review2 seam: label changed'); }
      if (change === 'duplicate') { cam.__extra = [{ deviceId: 'dev-c-sim', label: 'fake_device_0', groupId: '', kind: 'videoinput' }]; cam.__pinList(); }
      if (change === 'device') { cam.__pin = { id: 'dev-d-sim', label: null }; cam.__pinList(); cam.settings = { ...cam.settings, deviceId: 'dev-d-sim' }; }
      if (change === 'stream') { cam.streamSerial = (cam.streamSerial ?? 0) + 1; }
      w.setup.confirmCamCheck();
      const c = w.setup.camCheck;
      return { camCheck: c ? { state: c.state, reason: c.reason ?? null, match: c.match ?? null } : null, bound: { id: w.app.cal.cameraProfiles.other.boundDeviceId, label: w.app.cal.cameraProfiles.other.boundLabel } };
    }, change);
    const restore = async () => {
      await page.evaluate(() => { const cam = (window as any).__spatial.app.tracking.camera; cam.__extra = []; });
      await switchCamera(page, 'dev-b-sim');
      await page.evaluate(() => { const cam = (window as any).__spatial.app.tracking.camera; cam.__pinList(); });
      return confirmShown();
    };
    for (const change of ['label', 'duplicate', 'device'] as const) {
      const r = await tapAfter(change);
      await page.waitForTimeout(800);
      rows[change] = { atTap: r, later: { camCheck: (await state(page)).camCheck, ui: await ui(page) }, stored: await storedCal(page) };
      evidence('r39-stale-confirm', rows);
      await shot(page, `r39-${change}`);
      const back = await restore();
      (rows[change] as any).restored = back.camCheck;
    }
    // stream restart while the panel is up: not written; the confirmation is asked again for the new stream
    const st = await tapAfter('stream');
    await page.waitForTimeout(800);
    rows.stream = { atTap: st, later: { camCheck: (await state(page)).camCheck, ui: await ui(page) }, stored: await storedCal(page) };
    evidence('r39-stale-confirm', rows);
    // unchanged evidence: one real tap stores B
    await confirmShown();
    await tap(page, 'cam-confirm', 15_000);
    const done = await until(() => state(page), (x) => x.camCheck?.state === 'ok', 10_000);
    rows.unchanged = { camCheck: done.camCheck, bound: done.bound, stored: await storedCal(page) };
    evidence('r39-stale-confirm', rows);
    console.log('[R39]', JSON.stringify(rows));
    const R = rows as any;
    expect(first.camCheck?.state).toBe('confirm');
    for (const k of ['label', 'duplicate', 'device', 'stream']) {
      expect(R[k].atTap.bound, `${k}: nothing written at the tap`).toEqual({ id: A.id, label: A.label });
      expect(R[k].stored, `${k}: stored profile untouched`).toEqual({ id: A.id, label: A.label });
      expect(R[k].atTap.camCheck?.state, `${k}: the stale confirmation is not accepted`).not.toBe('ok');
    }
    expect(R.label.later.camCheck?.reason).toBe('other-device');
    expect(R.duplicate.later.camCheck?.reason).toBe('other-device');
    expect(R.stream.later.camCheck?.state).toBe('confirm');
    expect(R.unchanged.camCheck?.state).toBe('ok');
    expect(R.unchanged.stored).toEqual({ id: 'dev-b-sim', label: 'fake_device_0' });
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
test.describe('D07 §12.6 R41 — a character request belongs to the show flow', () => {
  test.use({ serviceWorkers: 'block' }); // the held download must reach page.route
  test('R41 show Seed-san → 切換 Mint (held) → 更多 → 重新校準 → vcal → release: stage and storage stay Seed-san', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, { [CAL_KEY]: calOther(null) });
    await boot(page);
    await toBuilderStep3(page);
    await tap(page, 'builder-go');
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 30_000 }).toBe('show');
    await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready', null, { timeout: 90_000 });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route('**/characters/extra/mint.vrm', async (route) => { await gate; await route.continue().catch(() => {}); });
    if (!(await visible(page, 'sw-tab-char'))) await tap(page, 'bar-switch');
    await tap(page, 'sw-tab-char');
    await tap(page, 'sw-char-mint');
    await expect.poll(() => charState(page).then((c) => c.loadingUrl)).toBe('characters/extra/mint.vrm');
    if (await visible(page, 'sheet-close')) await tap(page, 'sheet-close');
    await tap(page, 'bar-more');
    await tap(page, 'set-recalibrate');
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 30_000 }).toBe('vcal');
    const atVcal = await charState(page);
    release();
    await page.waitForTimeout(8000);
    const late = { ...(await charState(page)), step: (await state(page)).step, stored: await page.evaluate((k) => localStorage.getItem(k), CHAR_KEY) };
    const out = { atVcal, late };
    evidence('r41-recalibrate-late', out);
    console.log('[R41 recalibrate]', JSON.stringify(out));
    expect(atVcal.url).toBe(SEED);
    expect(late.step).toBe('vcal');
    expect(late.url).toBe(SEED);
    expect(late.models).toBe(1);
    expect(late.stored ?? SEED).toBe(SEED);
  });
});

// ============================================================================================ R42
test.describe('D07 §12.7 R42 — one diagnostic session per started show', () => {
  test('R42 dots show → 更多 → 返回內容設定 → meadow → 開始展示 → Home: the export holds the meadow show only; a builder cancel keeps it', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, { [CAL_KEY]: calOther(null) });
    await boot(page);
    await tap(page, 'home-start');
    await tap(page, 'scene-card-dots');
    await tap(page, 'builder-next');
    await tap(page, 'builder-next');
    await tap(page, 'builder-go');
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 30_000 }).toBe('show');
    await page.waitForTimeout(2500);
    const dots = await page.evaluate(() => ({ session: (window as any).__spatial.recorder.session, scene: (window as any).__spatial.app.scenes.proof?.consumerScene ?? null }));
    await tap(page, 'bar-more');
    await tap(page, 'set-builder');
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 30_000 }).toBe('builder');
    while (!(await visible(page, 'scene-card-meadow'))) await tap(page, 'builder-back');
    await tap(page, 'scene-card-meadow');
    await tap(page, 'builder-next');
    await tap(page, 'builder-next');
    const t0 = await page.evaluate(() => performance.now() / 1000);
    await tap(page, 'builder-go');
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 30_000 }).toBe('show');
    await page.waitForTimeout(2500);
    await tap(page, 'bar-back');
    await expect(page.getByTestId('home')).toBeVisible();
    const hist = () => page.evaluate(() => { const r = (window as any).__spatial.recorder; r.useHistory(); return { source: r.source, n: r.samples.length, first: r.samples[0]?.t ?? null, last: r.samples[r.samples.length - 1]?.t ?? null, session: r.session }; });
    const h1 = await hist();
    // a builder preview + cancel after the show: the last show's history stays
    await tap(page, 'home-start');
    await page.waitForTimeout(1500);
    while (!(await visible(page, 'home'))) await tap(page, 'builder-back');
    const h2 = await hist();
    const out = { dots, meadowStartS: +t0.toFixed(2), afterMeadow: h1, afterBuilderCancel: h2 };
    evidence('r42-builder-path', out);
    console.log('[R42]', JSON.stringify(out));
    expect(h1.source).toBe('last-show');
    expect(h1.n).toBeGreaterThan(5);
    expect(h1.first as number, 'every sample is from the meadow show').toBeGreaterThanOrEqual(t0 - 0.05);
    expect(h1.session).toBeGreaterThan(dots.session);
    expect(h2).toEqual(h1);
  });
});

// ============================================================================================ R31 (deterministic)
test.describe('D07 §12.8 R31 — one run result after 用估算值繼續 and a successful advanced recalibration', () => {
  test('R31 deterministic (PERFORMANCE SEAM: READY fps / tracking Hz / latency inputs pinned; every other check real): title, mark, confidence, Home agree', async ({ page }) => {
    test.skip(!!process.env.CI && !process.env.D07_GPU, 'the axis test needs 4 camera samples in 350 ms; software GL on CI tracks at 7 – 9 Hz → NOT RUN there (local run)');
    test.setTimeout(420_000);
    await seed(page, { [CAL_KEY]: calOther(null, { axisVersion: 2 }) });
    await boot(page);
    await setCamera(page, 'dev-x-sim');
    await installGuidedViewer(page);
    // PERFORMANCE SEAM (labelled): the render-rate / latency floor is environment-bound (spec §12.8); the thresholds are
    // not changed — the inputs are pinned to passing values, every other READY check uses the real measurements
    await page.evaluate(() => {
      const s = (window as any).__spatial.setup;
      const orig = s.guidanceInput.bind(s);
      s.guidanceInput = () => { const g = orig(); return { ...g, fps: Math.max(g.fps ?? 0, 60), ...(g.trackingHz !== undefined ? { trackingHz: Math.max(g.trackingHz, 15) } : {}), ...(g.latencyMs !== undefined ? { latencyMs: 50 } : {}) }; };
    });
    const doneOf = async () => ({ mark: await page.locator('.done-mark').textContent(), title: await page.getByTestId('done-title').textContent(), confidence: await page.getByTestId('cal-confidence').textContent() });
    const homeOf = async () => { await expect(page.getByTestId('home')).toBeVisible(); await page.waitForTimeout(300); return { status: await page.getByTestId('home-cal-status').textContent(), calibrated: (await state(page)).calibrated }; };
    const out: Record<string, any> = {};
    await tap(page, 'home-cal-status');
    await tap(page, 'vc-next', 60_000);
    await tap(page, 'vc-lines-ok');
    await tap(page, 'vc-estimate');
    await expect.poll(() => state(page).then((s) => s.step), { timeout: 30_000 }).toBe('done');
    out.estimate = { done: await doneOf(), runResult: await page.evaluate(() => (window as any).__spatial.setup.runResult) };
    await tap(page, 'done-home');
    out.estimate.home = await homeOf();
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
    out.advanced = { done: await doneOf(), runResult: await page.evaluate(() => (window as any).__spatial.setup.runResult) };
    await tap(page, 'done-home');
    out.advanced.home = await homeOf();
    evidence('r31-deterministic', out);
    console.log('[R31 deterministic]', JSON.stringify(out));
    expect(out.estimate.done.mark).toBe('≈');
    expect(out.estimate.home.calibrated).toBe(false);
    expect(out.advanced.runResult).toMatchObject({ kind: 'calibrated', method: 'advanced', confidence: 'high' });
    expect(out.advanced.done.mark).toBe('✓');
    expect(out.advanced.done.title).toBe('校準完成');
    expect(out.advanced.done.confidence).toContain('高');
    expect(out.advanced.home.calibrated).toBe(true);
    expect(out.advanced.home.status).toContain('已校準');
  });
});
