/**
 * Directive 07 review round 3 (docs/DIRECTIVE_07_SPEC.md §13.1) — R43 through the production UI: a camera-list update
 * that is still pending, two updates completing in reverse order, a failed update, and the normal one-tap confirmation.
 * CONTROLLED SENSOR INPUT (labelled): Chromium fake camera = the live camera B (its own deviceId, label fake_device_0);
 * stored camera A = `dev-a-sim` with the same label. ENUMERATION SEAM (labelled): the browser's
 * `navigator.mediaDevices.enumerateDevices` is wrapped so the test can hold a call and later settle it with the real
 * list (+ an extra camera C with the same label) or fail it; every call is counted. The `devicechange` event is a real
 * event dispatched on `navigator.mediaDevices` — the production CameraEngine listener and refresh are untouched. The
 * confirmation is a real touch on the production 「係同一個鏡頭」 button when it is shown; when the fixed UI hides it
 * during a pending request, the button's own click handler is invoked (= a touch that was already in flight).
 * D07_BASE=<url> runs the same spec against another build.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot('D07_PHASE');

const PHASE = process.env.D07_PHASE ?? 'after';
const EV = `${EV_ROOT}/d07/review3/e2e-${PHASE}`;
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
    if (sessionStorage.getItem('d07r3-seeded')) return;
    for (const [k, v] of Object.entries(store)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    localStorage.setItem('spatial-hologram.welcomed', '1');
    sessionStorage.setItem('d07r3-seeded', '1');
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

test.describe('D07 §13.1 R43 — a pairing is never confirmed on an out-of-date camera list', () => {
  test('R43-A devicechange, request pending → 「係同一個鏡頭」 → nothing written; the list completes with B + C (same label) → A kept', async ({ page }) => {
    test.setTimeout(180_000);
    await seed(page, { [CAL_KEY]: calOther(A) });
    await enumSeam(page);
    await boot(page);
    const rows: Record<string, unknown>[] = [await toConfirm(page)];
    const save = async () => evidence('r43-a-pending-duplicate', { rows, enumLog: await enumLog(page) });
    await page.evaluate(() => { const e = (window as any).__enum; e.hold = 1; e.fire(); });
    rows.push(await snap(page, 'devicechange: request #1 held'));
    const method = await tapWhilePending(page);
    rows.push({ ...(await snap(page, '「係同一個鏡頭」 while request #1 is pending')), tapMethod: method });
    await save();
    await page.evaluate((c) => (window as any).__enum.settle(0, [c]), C);
    await until(() => snap(page, 'wait'), (s) => s.camCheck?.state !== 'checking', 5_000);
    rows.push(await snap(page, 'request #1 completed: B + C (same label)'));
    await page.waitForTimeout(1500);
    rows.push(await snap(page, 'later (nothing queued)'));
    await save();
    await shot(page, 'r43-a-final');
    console.log('[R43-A]', JSON.stringify(rows));
    const [first, held, atTap, done, later] = rows as any[];
    expect(first.camCheck).toMatchObject({ state: 'confirm', match: 'probable' });
    expect(held.confirmShown, 'no confirmation on a list that is being replaced').toBe(false);
    expect({ memory: atTap.memory, stored: atTap.stored }, 'nothing written at the tap').toEqual({ memory: 'A', stored: 'A' });
    expect(atTap.camCheck?.state).not.toBe('ok');
    expect(atTap.profileHold).toBe(true);
    expect(done.camCheck).toMatchObject({ state: 'unverified', reason: 'other-device', match: 'different' });
    expect(done.confirmShown).toBe(false);
    expect(later).toMatchObject({ memory: 'A', ...STORED_A });
  });

  test('R43-B/C two devicechanges, the newer request completes first (B + C), the older late (B only) → the newer list stands, no confirmation, A kept', async ({ page }) => {
    test.setTimeout(180_000);
    await seed(page, { [CAL_KEY]: calOther(A) });
    await enumSeam(page);
    await boot(page);
    const rows: Record<string, unknown>[] = [await toConfirm(page)];
    const save = async () => evidence('r43-bc-reverse-order', { rows, enumLog: await enumLog(page) });
    await page.evaluate(() => { const e = (window as any).__enum; e.hold = 2; e.fire(); e.fire(); });
    rows.push(await snap(page, 'two devicechanges: requests #1 and #2 held'));
    await page.evaluate((c) => (window as any).__enum.settle(1, [c]), C);
    await until(() => snap(page, 'wait'), (s) => s.camCheck?.state === 'unverified', 5_000);
    rows.push(await snap(page, 'request #2 (newer) completed: B + C'));
    await page.evaluate(() => (window as any).__enum.settle(0, []));
    await page.waitForTimeout(1200);
    const older = await snap(page, 'request #1 (older) completed late: B only');
    rows.push(older);
    await save();
    // the user taps a confirmation that came back (the reviewer's step)
    if (older.confirmShown) { await tap(page, 'cam-confirm', 5_000); await page.waitForTimeout(800); rows.push(await snap(page, 'the confirmation came back → real tap')); }
    else rows.push(await snap(page, 'final (no confirmation to tap)'));
    await save();
    await shot(page, 'r43-bc-final');
    console.log('[R43-B/C]', JSON.stringify(rows));
    const R = rows as any[];
    const fin = R[R.length - 1];
    expect(R[2].camCheck).toMatchObject({ state: 'unverified', match: 'different' });
    expect(older.devices, 'the late older list is never published').toEqual(['B (live)', 'C']);
    expect(older.confirmShown, 'the confirm button does not reappear').toBe(false);
    expect(fin.camCheck).toMatchObject({ state: 'unverified', reason: 'other-device', match: 'different' });
    expect(fin).toMatchObject({ memory: 'A', ...STORED_A });
  });

  test('R43-E enumeration failure → profile kept, no confirmation, 重試 re-enumerates; storage A until the user confirms', async ({ page }) => {
    test.setTimeout(180_000);
    await seed(page, { [CAL_KEY]: calOther(A) });
    await enumSeam(page);
    await boot(page);
    const rows: Record<string, unknown>[] = [await toConfirm(page)];
    const save = async () => evidence('r43-e-enumeration-failure', { rows, enumLog: await enumLog(page) });
    await page.evaluate(() => { const e = (window as any).__enum; e.hold = 1; e.fire(); });
    rows.push(await snap(page, 'devicechange: request #1 held'));
    await page.evaluate(() => (window as any).__enum.settle(0, 'fail'));
    await until(() => snap(page, 'wait'), (s) => s.camCheck?.state !== 'checking', 5_000);
    const failed = await snap(page, 'request #1 failed');
    rows.push(failed);
    await shot(page, 'r43-e-failed');
    await save();
    // the user taps a confirmation if one is offered (the reviewer's step)
    if (failed.confirmShown) { await tap(page, 'cam-confirm', 5_000); await page.waitForTimeout(800); rows.push(await snap(page, 'a confirmation was offered → real tap')); }
    let retried: any = null;
    if (await visible(page, 'cam-retry')) {
      await tap(page, 'cam-retry', 5_000);
      await until(() => snap(page, 'wait'), (s) => s.camCheck?.state === 'confirm' || s.camCheck?.state === 'ok', 30_000);
      retried = await snap(page, '重試 → camera restarted, enumerated again');
      rows.push(retried);
    }
    await save();
    console.log('[R43-E]', JSON.stringify(rows));
    expect(failed.camCheck).toMatchObject({ state: 'unverified', reason: 'devices' });
    expect(failed.confirmShown).toBe(false);
    expect(failed.panel).toContain('鏡頭清單');
    expect(failed.retryShown).toBe(true);
    expect(failed).toMatchObject({ memory: 'A', ...STORED_A });
    expect(retried?.camCheck).toMatchObject({ state: 'confirm', match: 'probable' });
    expect(retried).toMatchObject({ memory: 'A', ...STORED_A });
  });

  test('R43-D/F a tap during the request is not queued, one real tap on the fresh list stores B; the same camera then restarts and sees a devicechange without being asked', async ({ page }) => {
    test.setTimeout(180_000);
    await seed(page, { [CAL_KEY]: calOther(A) });
    await enumSeam(page);
    await boot(page);
    const rows: Record<string, unknown>[] = [await toConfirm(page)];
    const save = async (extra: Record<string, unknown> = {}) => evidence('r43-df-normal-and-same-camera', { rows, ...extra, enumLog: await enumLog(page) });
    // D
    await page.evaluate(() => { const e = (window as any).__enum; e.hold = 1; e.fire(); });
    rows.push(await snap(page, 'devicechange: request #1 held'));
    const method = await tapWhilePending(page);
    rows.push({ ...(await snap(page, '「係同一個鏡頭」 while request #1 is pending')), tapMethod: method });
    await page.evaluate(() => (window as any).__enum.settle(0, []));
    await until(() => snap(page, 'wait'), (s) => s.camCheck?.state !== 'checking', 5_000);
    const asked = await snap(page, 'request #1 completed: B only');
    rows.push(asked);
    await save();
    let once: any = null;
    if (asked.confirmShown) {
      await tap(page, 'cam-confirm', 5_000);
      once = await until(() => snap(page, 'one real tap on the confirmation asked on the new list'), (s) => s.camCheck?.state === 'ok', 10_000);
      rows.push(once);
    }
    await save();
    // F: the same camera (bound by deviceId now)
    const c0 = (await snap(page, 'F start')).enumerateCalls as number;
    await page.waitForTimeout(3000);
    const idle = await snap(page, '3 s of frames / ticks in the viewing-position step');
    rows.push(idle);
    await page.evaluate(() => void (window as any).__spatial.app.tracking.startCamera());
    const seen = new Set<string>();
    let panelSeen = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 4000) { const s = await snap(page, 'trace'); seen.add(s.camCheck?.state ?? 'null'); panelSeen ||= s.panel !== null; await page.waitForTimeout(100); }
    const restart = await snap(page, 'stream restart of the same camera');
    rows.push({ ...restart, statesSeen: [...seen], panelSeen });
    await page.evaluate(() => { const e = (window as any).__enum; e.hold = 1; e.fire(); });
    const dc = await snap(page, 'devicechange while verified: request held');
    rows.push(dc);
    await page.evaluate(() => { const e = (window as any).__enum; return e.settle(e.q.length - 1, []); });
    await page.waitForTimeout(800);
    const dcDone = await snap(page, 'request completed: B');
    rows.push(dcDone);
    await save();
    await shot(page, 'r43-df-final');
    console.log('[R43-D/F]', JSON.stringify(rows));
    const atTap = rows[2] as any;
    expect(atTap.stored, 'the tap during the pending request wrote nothing').toBe('A');
    expect(asked.camCheck).toMatchObject({ state: 'confirm', match: 'probable' });
    expect(asked.stored, 'the earlier tap was not queued').toBe('A');
    expect(once?.camCheck?.state).toBe('ok');
    expect(once).toMatchObject({ memory: 'B (live)', stored: 'B (live)', storedLabel: 'fake_device_0' });
    expect(idle.enumerateCalls, 'no enumeration per frame').toBe(c0);
    expect(restart.camCheck).toMatchObject({ state: 'ok', match: 'exact' });
    expect(panelSeen, 'a restart of the same camera never asks').toBe(false);
    expect(restart.enumerateCalls).toBe(c0 + 1);
    expect(dc.camCheck?.state).toBe('ok');
    expect(dc.profileHold).toBe(false);
    expect(dcDone.camCheck?.state).toBe('ok');
    expect(dcDone.enumerateCalls).toBe(c0 + 2);
  });
});
