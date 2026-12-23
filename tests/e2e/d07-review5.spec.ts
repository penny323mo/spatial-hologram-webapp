/**
 * Directive 07 — §15 R48 / R49 (docs/DIRECTIVE_07_SPEC.md): the viewing-position HUD never covers the character —
 * 查看問題 open / closed, short screens and a bottom safe area, plus the R47 camera states.
 * Production build, Chromium fake camera, DPR 1; viewports 669 × 951, 626 × 860, 669 × 800, 669 × 800 + bottom
 * safe-area inset 34 px (CDP Emulation.setSafeAreaInsetsOverride, set before the page loads). The stored calibration
 * carries a crease for the viewport's height (a user calibrated on that screen).
 * CONTROLLED SENSOR INPUT (labelled): the CAMERA SEAM (track settings + list after the production refresh) and the
 * ENUMERATION SEAM of d07-review4.spec.ts. MEASUREMENT: the R47 boxes / hit-tests / CPA (posed skeleton through the real
 * projection, current eye + 5 viewpoints) / centre target / model box, AND an INDEPENDENT pixel truth — the character
 * rendered alone, character pixels counted inside the HUD rect (the d06-layout.spec.ts `charPixelsUnder` method, copied),
 * with the character's own pixel count > 0. 查看問題 / 收起問題 by real touches. D07_BASE=<url> runs another build.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D07_PHASE');

const PHASE = process.env.D07_PHASE ?? 'after';
const EV = `${EV_ROOT}/d07/review5/e2e-${PHASE}`;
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
function calOther(bound: { id: string; label: string }, H = 951): any {
  const c = structuredClone(FX.calibration);
  c.foldYCss = H / 2;
  c.foldBasisHCss = H;
  c.cameraProfiles.inner = { ...FX.calibration.cameraProfiles.inner };
  c.cameraProfiles.outer = { ...FX.calibration.cameraProfiles.inner };
  c.cameraProfiles.other = { ...FX.calibration.cameraProfiles.other, boundDeviceId: bound.id, boundLabel: bound.label };
  c.cameraAssignments = {};
  return c;
}
async function seed(page: Page, store: Record<string, unknown>) {
  await page.addInitScript((store) => {
    if (sessionStorage.getItem('d07r5-seeded')) return;
    for (const [k, v] of Object.entries(store)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    localStorage.setItem('spatial-hologram.welcomed', '1');
    sessionStorage.setItem('d07r5-seeded', '1');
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
      appDock: w.consumer.state.dock, appCpa: w.consumer.state.cpa,
      toggle: document.querySelector('[data-testid="hud-problems"]')?.textContent ?? null,
      listShown: vis('[data-testid="hud-problem-list"]'), instructionShown: vis('[data-testid="guide-instruction"]'),
    };
  });
  mkdirSync(EV, { recursive: true });
  await p.screenshot({ path: `${EV}/${state}.jpg`, type: 'jpeg', quality: 85 });
  return { state, ...m };
}
async function toPosition(p: Page) {
  await tap(p, 'home-start');
  await tap(p, 'builder-next');
  await tap(p, 'builder-next');
  await tap(p, 'builder-go');
}

/** d06-layout.spec.ts charPixelsUnder (copied): character pixels (character alone, current eye) inside the CSS rects */
async function charPixelsUnder(page: Page, selectors: string[]) {
  return page.evaluate((selectors) => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    const hidden: any[] = [];
    for (const o of a.scene.children) if (o.visible) { hidden.push(o); o.visible = false; }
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
      if (!el || el.hidden || getComputedStyle(el).visibility === 'hidden' || getComputedStyle(el).opacity === '0' || getComputedStyle(el).display === 'none') continue;
      const r = el.getBoundingClientRect();
      let c = 0;
      for (let y = Math.max(0, Math.floor(r.top * k)); y < Math.min(H, Math.ceil(r.bottom * k)); y++)
        for (let x = Math.max(0, Math.floor(r.left * k)); x < Math.min(W, Math.ceil(r.right * k)); x++) if (isChar(x, y)) c++;
      out[sel] = c;
    }
    return { under: out, charPx: n, charTopCss: Math.round(minY / k), charBottomCss: Math.round(maxY / k) };
  }, selectors);
}
const MARGIN = 8; // fold-layout DOCK_MARGIN
const PRIMARY: Record<string, string> = { normal: 'hud-continue', problems: 'hud-continue', closed: 'hud-continue', confirm: 'cam-confirm', devices: 'cam-retry' };
const VIEWPORTS = [
  { name: '669x951', w: 669, h: 951, inset: 0 },
  { name: '626x860', w: 626, h: 860, inset: 0 },
  { name: '669x800', w: 669, h: 800, inset: 0 },
  { name: '669x800-inset34', w: 669, h: 800, inset: 34 },
];

test.describe('D07 §15 R48 / R49 — the viewing-position HUD never covers the character', () => {
  for (const vp of VIEWPORTS) {
    test(`R48/R49 ${vp.name}: normal / 查看問題 open / closed / confirmation / list failure — HUD below the soles + 8 px, 0 character pixels under it`, async ({ page }) => {
      test.setTimeout(300_000);
      await page.setViewportSize({ width: vp.w, height: vp.h });
      if (vp.inset) await (await page.context().newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: vp.inset } });
      await seed(page, { [CAL_KEY]: calOther(A, vp.h) });
      await enumSeam(page);
      await boot(page);
      const rows: any[] = [];
      const shotName = (s: string) => `${vp.name}-${s}`;
      const measureAll = async (state: string) => {
        const m = await measure(page, shotName(state));
        const px = await charPixelsUnder(page, ['.guide-hud']);
        const r = { ...m, state, viewport: vp, safeBottom: await page.evaluate(() => getComputedStyle(document.querySelector('.safe-probe')!).paddingBottom), pixels: px };
        rows.push(r);
        evidence(`r48-r49-${vp.name}`, { rows });
        return r;
      };
      await pin(page, A.id, null); // camera A (bound by deviceId) → ok
      await toPosition(page);
      await until(() => snap(page, 'w'), (s) => s.camCheck?.state === 'ok' && s.setupStep === 'position', 40_000);
      await page.waitForFunction(() => { const a = (window as any).__spatial.app; return a.characterState === 'ready' && a.scenes.proof.showingCharacter; }, null, { timeout: 90_000 });
      await measureAll('normal');
      await tap(page, 'hud-problems'); // a real touch: 查看問題
      await measureAll('problems');
      await tap(page, 'hud-problems'); // a real touch: 收起問題 (the same control)
      await measureAll('closed');
      await pin(page, 'dev-b-sim', null);
      await recheck(page);
      await until(() => snap(page, 'w'), (s) => s.camCheck?.state === 'confirm', 15_000);
      await measureAll('confirm');
      await page.evaluate(() => { const e = (window as any).__enum; e.hold = 1; e.fire(); });
      await page.evaluate(() => (window as any).__enum.settle(0, 'fail'));
      await until(() => snap(page, 'w'), (s) => s.camCheck?.reason === 'devices', 15_000);
      await measureAll('devices');
      console.log(`[R48/R49 ${vp.name}]`, JSON.stringify(rows.map((r) => ({ state: r.state, hudTop: r.hud.y, cpaBottom: r.cpa?.bottom, pixelsUnderHud: r.pixels.under['.guide-hud'], charPx: r.pixels.charPx, dock: r.appDock, toggle: r.toggle }))));
      const first = rows[0];
      for (const r of rows) {
        const tag = `[${vp.name} ${r.state}]`;
        expect.soft(r.pixels.charPx, `${tag} the character is really drawn (no empty pixel test)`).toBeGreaterThan(500);
        expect.soft(r.pixels.under['.guide-hud'], `${tag} character pixels under the HUD`).toBe(0);
        expect.soft(r.hud.y, `${tag} HUD top ≥ CPA bottom + ${MARGIN} px`).toBeGreaterThanOrEqual(r.cpa.bottom + MARGIN);
        expect.soft(r.centreTarget ? r.centreTarget.bottom < r.hud.y : true, `${tag} the centre target is not covered`).toBe(true);
        expect.soft(r.background.visible && r.background.maxAlpha < 1, `${tag} translucent HUD`).toBe(true);
        for (const b of r.buttons) {
          expect.soft(b.box.y, `${tag} ${b.id} below the hinge exclusion zone`).toBeGreaterThanOrEqual(r.zones.hezBottom ?? r.zones.lower[0]);
          expect.soft(b.box.bottom <= r.viewport.h && b.box.x >= 0 && b.box.right <= r.viewport.w, `${tag} ${b.id} inside the viewport`).toBe(true);
          expect.soft(b.box.w >= 44 && b.box.h >= 44, `${tag} ${b.id} ≥ 44 × 44 (${b.box.w} × ${b.box.h})`).toBe(true);
          expect.soft(b.hit, `${tag} ${b.id} hit-test at its centre`).toBe(true);
        }
        expect.soft(r.buttons.some((b: any) => b.id === PRIMARY[r.state]), `${tag} primary action ${PRIMARY[r.state]} visible`).toBe(true);
        for (const k of ['left', 'top', 'right', 'bottom']) expect.soft(Math.abs(r.charBox[k] - first.charBox[k]), `${tag} character model box ${k} unchanged`).toBeLessThanOrEqual(2);
      }
      const [normal, problems, closed, confirm, devices] = rows;
      expect.soft({ list: problems.listShown, instruction: problems.instructionShown, toggle: problems.toggle }, `[${vp.name}] 查看問題 open: the list replaces the guidance, the way back reads 收起問題`).toEqual({ list: true, instruction: false, toggle: '收起問題' });
      expect.soft({ list: closed.listShown, instruction: closed.instructionShown, toggle: closed.toggle, top: Math.abs(closed.hud.y - normal.hud.y) <= 1 }, `[${vp.name}] closed again = the normal state`).toEqual({ list: false, instruction: true, toggle: '查看問題', top: true });
      for (const r of [confirm, devices]) expect.soft(Object.entries(r.guidanceShown).filter(([, v]) => v).map(([k]) => k), `[${vp.name} ${r.state}] only the camera panel (R47)`).toEqual([]);
    });
  }
});
