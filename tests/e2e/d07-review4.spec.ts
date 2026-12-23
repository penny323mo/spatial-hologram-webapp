/**
 * Directive 07 — round-3 conditions (docs/DIRECTIVE_07_SPEC.md §14.3) — R47: the camera panel in the viewing-position
 * step. Production build, Chromium fake camera, 669 × 951. States: normal (camera A bound by deviceId), other-device,
 * confirm (re-confirmation), devices (camera-list read failure), denied (permission revoked).
 * CONTROLLED SENSOR INPUT (labelled): CAMERA SEAM — the track settings the production CameraEngine reads (deviceId /
 * label) and its list after the production refresh, followed by the production re-check (`recheckCamera`); ENUMERATION
 * SEAM — the browser's `enumerateDevices` wrapped to hold / fail one call, a real `devicechange` event; the permission
 * revoke = the CameraEngine's own revoked path. MEASUREMENT: boxes of the HUD, the panel, its message and every visible
 * button; hit-test at each button's centre; the Character Protected Area = the posed skeleton (the points of
 * consumer-ui `sampleCpa`, incl. soles) through the real projection (`projectToScreen`, copied) from the current eye and
 * the 5 CPA viewpoints; the centre target's vertices projected the same way; the fold zones. A real touch on 重試 in the
 * read-failure state. D07_BASE=<url> runs the same spec against another build.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D07_PHASE');

const PHASE = process.env.D07_PHASE ?? 'after';
const EV = `${EV_ROOT}/d07/review4/e2e-${PHASE}`;
const FX = JSON.parse(readFileSync('tests/e2e/fixtures/d07-storage.json', 'utf8')) as { calibration: any };
const VIEW = { width: 669, height: 951 };
const CAL_KEY = 'spatial-hologram.calibration';

test.skip(({ browserName }) => browserName !== 'chromium', 'one engine');
test.use({ viewport: VIEW, deviceScaleFactor: 1, hasTouch: true, permissions: ['camera'], launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });
if (process.env.D07_BASE) test.use({ baseURL: process.env.D07_BASE });

const evidence = (name: string, obj: unknown) => { mkdirSync(EV, { recursive: true }); writeFileSync(`${EV}/${name}.json`, JSON.stringify(obj, null, 1)); };
const shot = async (p: Page, name: string) => { mkdirSync(EV, { recursive: true }); await p.screenshot({ path: `${EV}/${name}.jpg`, quality: 80 }).catch(() => {}); };

const A = { id: 'dev-a-sim', label: 'fake_device_0' }; // the stored camera: Chromium's fake camera label, another id
const C = { deviceId: 'dev-c-sim', label: 'fake_device_0' }; // a second camera with the same label
function calOther(bound: { id: string; label: string }): any {
  const c = structuredClone(FX.calibration);
  c.cameraProfiles.inner = { ...FX.calibration.cameraProfiles.inner };
  c.cameraProfiles.outer = { ...FX.calibration.cameraProfiles.inner };
  c.cameraProfiles.other = { ...FX.calibration.cameraProfiles.other, boundDeviceId: bound.id, boundLabel: bound.label };
  c.cameraAssignments = {};
  return c;
}
async function seed(page: Page, store: Record<string, unknown>) {
  await page.addInitScript((store) => {
    if (sessionStorage.getItem('d07r4-seeded')) return;
    for (const [k, v] of Object.entries(store)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    localStorage.setItem('spatial-hologram.welcomed', '1');
    sessionStorage.setItem('d07r4-seeded', '1');
  }, store);
}
/** ENUMERATION SEAM (labelled, see the header) */
async function enumSeam(page: Page) {
  await page.addInitScript(() => {
    const md = navigator.mediaDevices as MediaDevices & { __seam?: boolean };
    if (!md || md.__seam) return;
    md.__seam = true;
    const real = md.enumerateDevices.bind(md);
    const e: any = { hold: 0, calls: 0, q: [] as any[], log: [] as any[] };
    (window as any).__enum = e;
    const at = () => Math.round(performance.now());
    md.enumerateDevices = () => {
      e.calls++;
      if (e.hold > 0) {
        e.hold--;
        return new Promise((res, rej) => { e.q.push({ res, rej }); e.log.push({ t: at(), ev: `enumerateDevices call ${e.calls} held as request #${e.q.length}` }); });
      }
      e.log.push({ t: at(), ev: `enumerateDevices call ${e.calls} (real)` });
      return real();
    };
    e.fire = () => { e.log.push({ t: at(), ev: 'devicechange dispatched' }); md.dispatchEvent(new Event('devicechange')); };
    e.settle = async (i: number, extra: any[] | 'fail') => {
      if (extra === 'fail') { e.q[i].rej(new DOMException('enumeration failed (test)', 'NotReadableError')); e.log.push({ t: at(), ev: `request #${i + 1} failed` }); return; }
      const list = [...(await real()), ...extra.map((x) => ({ kind: 'videoinput', groupId: '', ...x }))];
      e.q[i].res(list);
      e.log.push({ t: at(), ev: `request #${i + 1} resolved`, video: list.filter((d: any) => d.kind === 'videoinput').map((d: any) => `${d.deviceId === 'dev-c-sim' ? 'C' : 'B'}:${d.label}`) });
    };
  });
}
async function boot(page: Page) {
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.consumer);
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
/** one timeline row: request number / list state (fields of the fix; `n/a` on the Before build), listed devices, the
 *  check, the binding in memory and in storage, the eye hold, the confirm button and panel, enumerate calls */
async function snap(p: Page, step: string) {
  const s = await p.evaluate((step) => {
    const w = (window as any).__spatial, a = w.app, t = a.tracking, cam = t.camera, c = w.setup.camCheck;
    const live = cam.settings?.deviceId ?? null;
    const name = (id: string | null) => (id === null ? null : id === live ? 'B (live)' : id === 'dev-a-sim' ? 'A' : id === 'dev-c-sim' ? 'C' : id);
    const st = JSON.parse(localStorage.getItem('spatial-hologram.calibration') || 'null')?.cameraProfiles?.other;
    return {
      step, t: Math.round(performance.now()), request: cam.devicesGen ?? 'n/a (Before)', list: cam.devicesState ?? 'n/a (Before)',
      devices: cam.devices.map((d: any) => name(d.deviceId)), camCheck: c ? { state: c.state, reason: c.reason ?? null, match: c.match ?? null } : null,
      memory: name(a.cal.cameraProfiles.other.boundDeviceId), stored: st ? name(st.boundDeviceId) : null, storedLabel: st?.boundLabel ?? null,
      profileHold: t.profileHold, enumerateCalls: (window as any).__enum?.calls ?? null, setupStep: w.setup.step,
    };
  }, step);
  const panel = (await visible(p, 'cam-verify')) ? await p.getByTestId('cam-verify-msg').textContent() : null;
  return { ...s, confirmShown: await visible(p, 'cam-confirm'), retryShown: await visible(p, 'cam-retry'), panel };
}
const enumLog = (p: Page) => p.evaluate(() => (window as any).__enum.log);
/** Home → builder → 開始展示 → the camera check of the show entry: stored A, live B (same label), listed B → confirm */
async function toConfirm(p: Page) {
  await tap(p, 'home-start');
  await tap(p, 'builder-next');
  await tap(p, 'builder-next');
  await tap(p, 'builder-go');
  await until(() => snap(p, 'wait'), (s) => s.camCheck?.state === 'confirm' && s.confirmShown, 40_000);
  return snap(p, 'start: stored A, live B (same label), listed B');
}
/** 「係同一個鏡頭」 while the request is pending: a real touch if the button is shown, else its own handler */
async function tapWhilePending(p: Page) {
  const shown = await visible(p, 'cam-confirm');
  if (shown) await tap(p, 'cam-confirm', 5_000);
  else await p.getByTestId('cam-confirm').evaluate((b) => (b as HTMLButtonElement).click());
  return shown ? 'real touch (button shown)' : 'button handler (button hidden)';
}
const STORED_A = { stored: 'A', storedLabel: 'fake_device_0' };


/** CAMERA SEAM (labelled): the track reports `id` / `label` (null = Chromium's own label); the list after the production
 *  refresh lists the live camera under the same id + label */
const pin = (p: Page, id: string, label: string | null) => p.evaluate(([id, label]) => {
  const cam = (window as any).__spatial.app.tracking.camera;
  cam.__pin = { id, label };
  if (!cam.__seam) {
    cam.__seam = true;
    cam.__realRead = cam.readSettings.bind(cam);
    cam.readSettings = () => { const prev = cam.settings?.deviceId ?? null; const r = cam.__realRead(); if (!cam.settings) return r; cam.settings = { ...cam.settings, deviceId: cam.__pin.id, label: cam.__pin.label ?? cam.settings.label }; return prev !== null && prev !== cam.__pin.id; };
    cam.__realRefresh = cam.refreshDevices.bind(cam);
    cam.refreshDevices = async () => { await cam.__realRefresh(); cam.__pinList(); return cam.devices; };
  }
  cam.__pinList = () => { cam.devices = cam.devices.map((d: any) => (d.label === 'fake_device_0' || d.deviceId === cam.__last ? { ...d, deviceId: cam.__pin.id, label: cam.__pin.label ?? 'fake_device_0' } : d)); cam.__last = cam.__pin.id; };
  cam.__pinList();
}, [id, label] as const);
const recheck = (p: Page) => p.evaluate(() => (window as any).__spatial.app.tracking.recheckCamera('d07 review4 seam: camera changed'));

/** one measurement of the viewing-position step (see the header) */
async function measure(p: Page, state: string) {
  await p.waitForTimeout(800); // a few frames with the new state
  const m = await p.evaluate(() => {
    const w = (window as any).__spatial, app = w.app, ps = app.scenes.proof, vrm = app.character?.vrm, L = app.layout;
    const box = (el: Element | null) => { if (!el) return null; const r = (el as HTMLElement).getBoundingClientRect(); return r.width && r.height ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) } : null; };
    const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    // src/ui/protected-area.ts projectToScreen (copied)
    const proj = (P: number[], E: number[]) => { const d = sub(P, E); for (const pl of L.planes) { const u = sub(pl.plane.pb, pl.plane.pa), v = sub(pl.plane.pc, pl.plane.pa), n = cross(u, v); const den = dot(n, d); if (Math.abs(den) < 1e-12) continue; const t = dot(n, sub(pl.plane.pa, E)) / den; if (t <= 0) continue; const X = [E[0] + d[0] * t, E[1] + d[1] * t, E[2] + d[2] * t]; const q = sub(X, pl.plane.pa); const su = dot(q, u) / dot(u, u), sv = dot(q, v) / dot(v, v); if (su < -0.01 || su > 1.01 || sv < -0.01 || sv > 1.01) continue; return [pl.rect.x + su * pl.rect.w, pl.rect.y + (1 - sv) * pl.rect.h]; } return null; };
    const grow = (r: any, s: number[] | null) => (!s ? r : !r ? { left: s[0], top: s[1], right: s[0], bottom: s[1] } : { left: Math.min(r.left, s[0]), top: Math.min(r.top, s[1]), right: Math.max(r.right, s[0]), bottom: Math.max(r.bottom, s[1]) });
    const round = (r: any) => r && { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) };
    // consumer-ui sampleCpa points (posed skeleton incl. soles / shoe outline)
    const pts: { feet: boolean; P: number[] }[] = [];
    if (vrm) {
      const U = ps.unit, v = ps.charHolder.position.clone();
      const add = (name: string, dy = 0, ring = 0) => { const n = vrm.humanoid.getRawBoneNode(name); if (!n) return; n.getWorldPosition(v); const feet = /Foot|Toes/.test(name); pts.push({ feet, P: [v.x, v.y + dy, v.z] }); if (ring) for (const [dx, dz] of [[ring, 0], [-ring, 0], [0, ring], [0, -ring], [ring * 0.7, ring * 0.7], [-ring * 0.7, ring * 0.7]]) pts.push({ feet, P: [v.x + dx, v.y + dy, v.z + dz] }); };
      add('head', U * 0.13); add('neck'); add('hips');
      for (const s of ['left', 'right']) { add(`${s}Hand`); add(`${s}LowerArm`); add(`${s}LowerLeg`); add(`${s}Foot`); add(`${s}Foot`, -U * 0.06, U * 0.06); add(`${s}Toes`, -U * 0.03, U * 0.06); }
    }
    const eyes = [app.eye, [0, 0.25, 0.42], [-0.08, 0.25, 0.42], [0.08, 0.25, 0.42], [0, 0.18, 0.35], [0, 0.32, 0.5]];
    let charNow: any = null, feetNow: any = null, cpa: any = null;
    for (const q of pts) { const s = proj(q.P, app.eye); charNow = grow(charNow, s); if (q.feet) feetNow = grow(feetNow, s); }
    for (const E of eyes) for (const q of pts) cpa = grow(cpa, proj(q.P, E));
    // the model itself (bind-pose geometry boxes × world matrices — the idle animation does not move it): "moved or scaled"
    let charBox: any = null;
    const root = app.character?.root;
    if (root) { const v = ps.charHolder.position.clone(); root.updateMatrixWorld(true); root.traverse((o: any) => { const g = o.geometry; if (!g || !o.visible) return; if (!g.boundingBox) g.computeBoundingBox(); const b = g.boundingBox; for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) { v.set(x, y, z).applyMatrix4(o.matrixWorld); charBox = grow(charBox, proj([v.x, v.y, v.z], app.eye)); } }); }
    // the centre target (calibration reference): every vertex through the same projection
    let target: any = null;
    const ct = ps.centreTarget;
    if (ct?.visible) { const v = ps.charHolder.position.clone(); ct.updateMatrixWorld(true); ct.traverse((o: any) => { const pos = o.geometry?.attributes?.position; if (!pos || !o.visible) return; for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); target = grow(target, proj([v.x, v.y, v.z], app.eye)); } }); }
    const hud = document.querySelector('.guide-hud') as HTMLElement;
    const vis = (sel: string) => { const el = document.querySelector(sel) as HTMLElement | null; if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const buttons = [...hud.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).map((b) => {
      const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { id: (b as HTMLElement).dataset.testid ?? null, text: b.textContent, box: box(b), hit: !!hit && (hit === b || b.contains(hit)), primary: b.classList.contains('primary') };
    });
    // translucency: the colour AND every colour stop of the background image (the panel is a --panel-bg gradient)
    const hs = getComputedStyle(hud);
    const stops = [...`${hs.backgroundColor} ${hs.backgroundImage}`.matchAll(/rgba?\(([^)]+)\)/g)].map((x) => { const q = x[1].split(',').map((y) => parseFloat(y)); return q.length >= 4 ? q[3] : 1; });
    const background = { color: hs.backgroundColor, image: hs.backgroundImage, backdrop: hs.backdropFilter, maxAlpha: Math.max(...stops), visible: stops.some((a) => a > 0) };
    const c = w.setup.camCheck;
    return {
      viewport: { w: innerWidth, h: innerHeight }, step: w.setup.step, camCheck: c ? { state: c.state, reason: c.reason ?? null, match: c.match ?? null } : null,
      zones: w.consumer.state.zones, foldYCss: L.foldYCss, eye: app.eye.map((x: number) => +x.toFixed(3)), character: app.characterUrl,
      charNow: round(charNow), feetNow: round(feetNow), cpa: round(cpa), charBox: round(charBox), centreTarget: round(target),
      hud: box(hud), hudClass: hud.className, background, panel: box(document.querySelector('[data-testid="cam-verify"]')),
      message: vis('[data-testid="cam-verify-msg"]') ? document.querySelector('[data-testid="cam-verify-msg"]')!.textContent : null,
      guidanceShown: { instruction: vis('.guide-hud > .guide-msg'), distance: vis('.guide-hud > .guide-sub'), progress: vis('.guide-hud > .guide-progress'), continue: vis('[data-testid="hud-continue"]'), recalibrate: vis('[data-testid="hud-recalibrate"]'), problems: vis('[data-testid="hud-problems"]'), export: vis('[data-testid="hud-export"]') },
      buttons,
    };
  });
  mkdirSync(EV, { recursive: true });
  await p.screenshot({ path: `${EV}/r47-${state}.png` });
  return { state, ...m };
}
async function toPosition(p: Page) {
  await tap(p, 'home-start');
  await tap(p, 'builder-next');
  await tap(p, 'builder-next');
  await tap(p, 'builder-go');
}
const MARGIN = 8; // fold-layout DOCK_MARGIN
const PRIMARY: Record<string, string[]> = { 'other-device': ['cam-retry'], confirm: ['cam-confirm', 'cam-retry'], devices: ['cam-retry'], denied: ['cam-retry'] };

test.describe('D07 §14.3 R47 — the camera panel in the viewing-position step', () => {
  test('R47 normal / other-device / confirm / devices / denied: the panel replaces the guidance, never covers the feet or crosses the fold, every button reachable', async ({ page }) => {
    test.setTimeout(240_000);
    await seed(page, { [CAL_KEY]: calOther(A) });
    await enumSeam(page);
    await boot(page);
    const rows: any[] = [];
    const save = () => evidence('r47-layout', { rows });
    await pin(page, A.id, null); // camera A (bound by deviceId) → ok
    await toPosition(page);
    await until(() => snap(page, 'w'), (s) => s.camCheck?.state === 'ok', 40_000);
    rows.push(await measure(page, 'normal'));
    save();
    await pin(page, 'dev-x-sim', 'Other camera (test)');
    await recheck(page);
    await until(() => snap(page, 'w'), (s) => s.camCheck?.reason === 'other-device', 15_000);
    rows.push(await measure(page, 'other-device'));
    save();
    await pin(page, 'dev-b-sim', null); // the bound label, another id → 「係同一個鏡頭」
    await recheck(page);
    await until(() => snap(page, 'w'), (s) => s.camCheck?.state === 'confirm', 15_000);
    rows.push(await measure(page, 'confirm'));
    save();
    await page.evaluate(() => { const e = (window as any).__enum; e.hold = 1; e.fire(); });
    await page.evaluate(() => (window as any).__enum.settle(0, 'fail'));
    await until(() => snap(page, 'w'), (s) => s.camCheck?.reason === 'devices', 15_000);
    rows.push(await measure(page, 'devices'));
    save();
    // a real touch on the primary action 重試 (the read-failure state): the camera restarts and the list is read again
    await tap(page, 'cam-retry', 10_000);
    const retried = await until(() => snap(page, 'w'), (s) => s.camCheck?.reason !== 'devices' && s.camCheck?.state !== 'checking', 30_000);
    const retry = { camCheck: retried.camCheck, list: retried.list, request: retried.request };
    await page.evaluate(() => { const c = (window as any).__spatial.app.tracking.camera; c.startGen++; c.wantActive = false; c.stopTracks(); c.set('revoked', 'Camera permission was revoked.'); });
    await until(() => snap(page, 'w'), (s) => s.camCheck?.state === 'blocked', 15_000);
    rows.push(await measure(page, 'denied'));
    evidence('r47-layout', { rows, retry });
    console.log('[R47]', JSON.stringify(rows.map((r) => ({ state: r.state, check: r.camCheck, hud: r.hud, cpaBottom: r.cpa?.bottom, charBox: r.charBox, feet: r.feetNow?.bottom, target: r.centreTarget?.bottom, buttons: r.buttons.map((b: any) => `${b.id}@${b.box.y}-${b.box.bottom}${b.hit ? '' : ' NOT HIT'}`) }))), JSON.stringify(retry));
    const normal = rows[0];
    for (const r of rows) {
      const err = r.state !== 'normal';
      const tag = `[${r.state}]`;
      expect.soft(r.hud.y, `${tag} HUD top ≥ the character's protected area (soles) + ${MARGIN} px`).toBeGreaterThanOrEqual(r.cpa.bottom + MARGIN);
      expect.soft(r.centreTarget ? r.centreTarget.bottom < r.hud.y : true, `${tag} the centre target is not covered`).toBe(true);
      expect.soft(r.background.visible && r.background.maxAlpha < 1, `${tag} translucent HUD (0 < alpha < 1: ${r.background.color} / ${r.background.image})`).toBe(true);
      for (const b of r.buttons) {
        expect.soft(b.box.y, `${tag} ${b.id} below the hinge exclusion zone`).toBeGreaterThanOrEqual(r.zones.hezBottom ?? r.zones.lower[0]);
        expect.soft(b.box.bottom <= r.viewport.h && b.box.x >= 0 && b.box.right <= r.viewport.w, `${tag} ${b.id} inside the viewport`).toBe(true);
        expect.soft(b.box.w >= 44 && b.box.h >= 44, `${tag} ${b.id} ≥ 44 × 44 (${b.box.w} × ${b.box.h})`).toBe(true);
        expect.soft(b.hit, `${tag} ${b.id} hit-test at its centre`).toBe(true);
      }
      for (const k of ['left', 'top', 'right', 'bottom']) expect.soft(Math.abs(r.charBox[k] - normal.charBox[k]), `${tag} character model box ${k} unchanged (not moved / scaled)`).toBeLessThanOrEqual(2);
      if (!err) continue;
      expect.soft(r.message, `${tag} the reason is shown`).toBeTruthy();
      expect.soft(Object.entries(r.guidanceShown).filter(([, v]) => v).map(([k]) => k), `${tag} only the camera panel (no guidance / progress / normal actions)`).toEqual([]);
      for (const id of PRIMARY[r.state]) expect.soft(r.buttons.some((b: any) => b.id === id), `${tag} primary action ${id} visible`).toBe(true);
    }
    expect.soft(retry.camCheck?.reason, 'a real touch on 重試 started the retry (the list was read again)').not.toBe('devices');
    expect.soft(retry.list, 'after 重試 the list is fresh').toBe('fresh');
  });
});
