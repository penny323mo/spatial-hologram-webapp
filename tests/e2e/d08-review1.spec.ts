/**
 * Directive 08 — Independent Review Round 1 (docs/DIRECTIVE_08_SPEC.md §7) through the real UI: R56 (looking down at the
 * button / the stage tap), R57 + R60 (the result screen names the real reason and only actions it shows, failure →
 * recovery), R58 (使用基本校準 after a stream restart), A (neutral stable status), B (the summary in STEP 4 and from 設定).
 * CONTROLLED SENSOR INPUT (labelled): Chromium's fake camera + a landmarker stub for a SIMULATED viewer (the same seams
 * as d08-vcal.spec.ts): it moves to where the line looks straight on the display geometry (never from the tracked eye),
 * may look down (25 mm lower, 15 mm closer over 250 ms) and may have a true HFOV ≠ 62°. A simulated viewer is not a
 * person (DEVICE_VALIDATION_PENDING / VISUAL_ACCEPTANCE_PENDING).
 * Before = the reviewed HEAD 96506dd (D08R_PHASE=before D08_BASE=http://localhost:4176/spatial-hologram-webapp/): the
 * defects are asserted as reproduced; After = this build. Local GPU run, one worker: D08_JOURNEYS=1.
 */
import { chromium, expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

test.skip(!process.env.D08_JOURNEYS, 'local evidence run with GPU + fake camera: D08_JOURNEYS=1');
test.skip(({ browserName }) => browserName !== 'chromium', 'one engine');

const PHASE = process.env.D08R_PHASE ?? 'after';
const BEFORE = PHASE === 'before';
const EV = `docs/evidence/d08/review1/e2e-${PHASE}`;
const VIEW = { width: 669, height: 951 };
let browser: Browser;
const out: Record<string, unknown> = { phase: PHASE };
const save = () => {
  mkdirSync(EV, { recursive: true });
  const f = `${EV}/results.json`;
  let prev: Record<string, unknown> = {};
  try { prev = JSON.parse(readFileSync(f, 'utf8')); } catch { /* first */ }
  writeFileSync(f, JSON.stringify({ ...prev, ...out }, null, 1));
};
const TAP_ERROR = /追蹤中斷咗|請對準之後停|量度唔到|未偵測到足夠/;

type Fault = { aim?: Record<string, number>; trueHfov?: number; mode?: 'follow' | 'stay' };
async function installViewer(p: Page, fault: Fault = {}) {
  await p.evaluate((fault) => {
    const w = (window as any).__spatial;
    const IPD = 0.063, PANEL_W = 110.93, INSET = 6, FROM_FOLD = 18; // the viewer's REAL IPD / the camera's REAL position
    const sim: any = { x: 0, y: 0.25, z: 0.42, from: 0, target: 0, t0: 0, key: '', moves: 0, cStart: 0, fault, look: null, noFace: false };
    (window as any).__viewer = sim;
    const targetFor = (now: number): [string, number] => {
      const s = w.setup;
      if (sim.hold !== undefined) return ['HOLD_TEST', sim.hold];
      if (s.step === 'vcal' && s.vcal && s.vcal.stage.startsWith('sight')) {
        const side = s.vcal.stage.slice(6);
        // 'stay': the person never leaves the centre's straight position (R50 control)
        const t = s.sightFor(sim.fault.mode === 'stay' ? 'centre' : side);
        const x = w.vc.straightX(t, sim.y, sim.z, w.app.layout.planes); // the TRUE geometry (the app's display layout)
        return [s.vcal.stage, (x ?? 0) + (sim.fault.mode === 'stay' ? 0 : sim.fault.aim?.[side] ?? 0)];
      }
      if (s.centre && (s.centre.state === 'SETTLING' || s.centre.state === 'COLLECTING')) return ['CENTRE_HOLD', 0];
      sim.cStart = 0;
      return ['HOLD', 0];
    };
    w.app.tracking.tracker.detect = (video: HTMLVideoElement) => {
      if (!video || video.readyState < 2) return null;
      if (sim.noFace) return { faces: [], matrices: [], inferenceMs: 4 };
      const now = performance.now();
      const [k, tg] = targetFor(now);
      if (k !== sim.key || Math.abs(tg - sim.target) > 0.0005) {
        if (Math.abs(tg - sim.x) > 0.01) sim.moves++;
        sim.key = k; sim.from = sim.x; sim.target = tg; sim.t0 = now + 400;
        sim.arrivesAt = sim.t0 + 700;
      }
      sim.x = sim.from + (sim.target - sim.from) * Math.min(1, Math.max(0, (now - sim.t0) / 700));
      // R51: looking down at the button — the eye midpoint drops 25 mm and comes 15 mm closer (head pitch, 250 ms)
      const lk = sim.look && now >= sim.look.t0 && now < sim.look.until ? Math.min(1, (now - sim.look.t0) / 250) : 0;
      const W = video.videoWidth || 640, H = video.videoHeight || 480;
      const HINGE = w.app.cal.hingeAngleDeg || 115;
      const t = (HINGE * Math.PI) / 180;
      const up = [0, Math.sin(t), Math.cos(t)], o = [0, -Math.cos(t), Math.sin(t)];
      const cam = [-(PANEL_W / 2 - INSET) / 1000, (up[1] * FROM_FOLD) / 1000, (up[2] * FROM_FOLD) / 1000];
      // R53-D: the REAL camera's field of view (the app assumes its profile value, 62°)
      const f = W / 2 / Math.tan(((sim.fault.trueHfov ?? 62) * Math.PI) / 360);
      const proj = (q: number[]) => { const d = [q[0] - cam[0], q[1] - cam[1], q[2] - cam[2]]; const X = d[0], Y = d[1] * up[1] + d[2] * up[2], Z = d[1] * o[1] + d[2] * o[2]; return { x: (W / 2 - (f * X) / Z) / W, y: (H / 2 - (f * Y) / Z) / H, z: 0 }; };
      const eye = [sim.x, sim.y - 0.025 * lk, sim.z - 0.015 * lk];
      const lms = new Array(478).fill(0).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
      lms[468] = proj([eye[0] + IPD / 2, eye[1], eye[2]]);
      lms[473] = proj([eye[0] - IPD / 2, eye[1], eye[2]]);
      const m = proj([eye[0], eye[1] - 0.07, eye[2] + 0.01]);
      lms[13] = m; lms[14] = m; lms[0] = m;
      return { faces: [lms], matrices: [undefined], inferenceMs: 4 };
    };
  }, fault);
}

async function session(name: string, video = false) {
  const ctx: BrowserContext = await browser.newContext({ viewport: VIEW, hasTouch: true, permissions: ['camera'], acceptDownloads: true, baseURL: process.env.D08_BASE ?? test.info().project.use.baseURL, ...(video ? { recordVideo: { dir: `${EV}/video-${name}`, size: VIEW } } : {}) });
  const page = await ctx.newPage();
  let n = 0;
  const tap = async (id: string, timeout = 30_000) => {
    const el = page.getByTestId(id);
    await el.waitFor({ state: 'visible', timeout });
    await expect(el).toBeEnabled({ timeout });
    await el.evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
    const b = (await el.boundingBox())!;
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    n++;
  };
  /** a tap at the button's place whatever its state (a person tapping a disabled button: nothing happens) */
  const tapNow = async (id: string) => {
    const b = (await page.getByTestId(id).boundingBox())!;
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  };
  const shot = async (s: string) => { mkdirSync(EV, { recursive: true }); await page.waitForTimeout(250); await page.screenshot({ path: `${EV}/${name}-${s}.png`, scale: 'css' }); };
  return { ctx, page, tap, tapNow, taps: () => n, shot };
}
type S = Awaited<ReturnType<typeof session>>;
const step = (p: Page) => p.evaluate(() => (window as any).__spatial.setup.step as string);
const stage = (p: Page) => p.evaluate(() => (window as any).__spatial.setup.vcal?.stage as string | undefined);

/** what the STEP 4 card shows now */
const snap = (p: Page) => p.evaluate(() => {
  const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const s = (window as any).__spatial.setup;
  const btn = q('vc-aligned') as HTMLButtonElement | null;
  return {
    step: s.step as string, stage: s.vcal?.stage as string | undefined,
    title: q('vcal-progress')?.textContent ?? '', text: q('vcal-card')?.querySelector('p')?.textContent ?? '',
    hold: q('vcal-hold')?.textContent ?? '', holdOk: q('vcal-hold')?.classList.contains('ok') ?? false, kind: q('vcal-hold')?.dataset.kind ?? null,
    aligned: btn && !btn.hidden ? { enabled: !btn.disabled } : null,
    records: (s.vcal?.records ?? []).map((r: { side: string }) => r.side) as string[],
    visible: [...document.querySelectorAll<HTMLElement>('.vcal-ui .plane-btn')].filter((e) => !(e as HTMLButtonElement).hidden && e.getBoundingClientRect().height > 0).map((e) => e.dataset.testid!),
  };
});
/** page-side log of every change of the STEP 4 card (R50 / R52: what a person saw, in order) */
async function startLog(p: Page) {
  await p.evaluate(() => {
    const w = window as any;
    w.__d08log = [];
    const read = () => {
      const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
      const btn = q('vc-aligned') as HTMLButtonElement | null;
      const e: Record<string, unknown> = { t: Math.round(performance.now()), stage: w.__spatial.setup.vcal?.stage ?? null, text: q('vcal-card')?.querySelector('p')?.textContent ?? '', hold: q('vcal-hold')?.textContent ?? '', kind: q('vcal-hold')?.dataset.kind ?? null, ok: q('vcal-hold')?.classList.contains('ok') ?? false, enabled: !!btn && !btn.hidden && !btn.disabled, n: w.__spatial.setup.vcal?.records.length ?? 0 };
      const last = w.__d08log[w.__d08log.length - 1];
      if (!last || ['stage', 'text', 'hold', 'kind', 'ok', 'enabled', 'n'].some((k) => last[k] !== e[k])) w.__d08log.push(e);
    };
    w.__d08timer = setInterval(read, 50);
    new MutationObserver(read).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'class', 'data-kind', 'hidden'] });
  });
}
const readLog = (p: Page) => p.evaluate(() => (window as any).__d08log as { t: number; stage: string; text: string; hold: string; kind: string | null; ok: boolean; enabled: boolean; n: number }[]);
/** R52: a refused-tap message on screen together with the green stable status */
const contradictions = (log: Awaited<ReturnType<typeof readLog>>) => log.filter((e) => e.stage?.startsWith('sight-') && TAP_ERROR.test(e.text + ' ' + e.hold) && /✓/.test(e.hold));

/** pattern extents vs UI rects (AC-VC-10 method): the calibration picture is never covered */
async function patternCovered(page: Page) {
  return page.evaluate(() => {
    const a = (window as any).__spatial.app;
    const E = a.eye;
    const sub = (x: number[], y: number[]) => [x[0] - y[0], x[1] - y[1], x[2] - y[2]];
    const dot = (x: number[], y: number[]) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
    const cross = (x: number[], y: number[]) => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    const pts = a.scenes.proof.planeRefPoints.map((P: number[]) => { const d = sub(P, E); for (const q of a.layout.planes) { const u = sub(q.plane.pb, q.plane.pa), v = sub(q.plane.pc, q.plane.pa), n = cross(u, v); const den = dot(n, d); if (Math.abs(den) < 1e-12) continue; const t = dot(n, sub(q.plane.pa, E)) / den; if (t <= 0) continue; const X = [E[0] + d[0] * t, E[1] + d[1] * t, E[2] + d[2] * t]; const w = sub(X, q.plane.pa); const su = dot(w, u) / dot(u, u), sv = dot(w, v) / dot(v, v); if (su < -0.01 || su > 1.01 || sv < -0.01 || sv > 1.01) continue; return [q.rect.x + su * q.rect.w, q.rect.y + (1 - sv) * q.rect.h]; } return null; }).filter(Boolean);
    const ref = { l: Math.min(...pts.map((p: number[]) => p[0])), t: Math.min(...pts.map((p: number[]) => p[1])), r: Math.max(...pts.map((p: number[]) => p[0])), b: Math.max(...pts.map((p: number[]) => p[1])) };
    const ui = [...document.querySelectorAll<HTMLElement>('.vcal-ui .plane-card, .vcal-ui .plane-bar, .vcal-ui .vcal-exits .plane-btn')].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0).map((e) => e.getBoundingClientRect());
    const z = (window as any).__spatial.consumer.state.zones;
    const crossesFold = ui.some((r) => z.hezTop !== null && r.top < z.hezBottom && r.bottom > z.hezTop);
    const btns = [...document.querySelectorAll<HTMLElement>('.vcal-ui .plane-btn')].filter((e) => !(e as HTMLButtonElement).hidden && e.getBoundingClientRect().height > 0).map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.testid, w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(innerHeight - r.bottom) }; });
    return { hits: ui.filter((u) => u.left < ref.r && u.right > ref.l && u.top < ref.b && u.bottom > ref.t).length, n: pts.length, crossesFold, btns };
  });
}

async function firstSteps(s: S) {
  await s.page.goto('./');
  await s.page.waitForFunction(() => (window as any).__spatial?.consumer);
  await s.tap('welcome-start');
  await s.tap('choose-duo');
  await s.tap('placement-done');
  await s.tap('side-left');
  if (await s.page.getByTestId('scale-full').isVisible().catch(() => false)) await s.tap('scale-full');
  if (await s.page.getByTestId('angle-115').isVisible().catch(() => false)) await s.tap('angle-115');
  else { const c = s.page.locator('.setup .choice-card.suggest').first(); await c.waitFor(); const b = (await c.boundingBox())!; await s.page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); }
  if ((await step(s.page)) === 'crease') await s.tap('crease-ok');
}
/** Home → STEP 4 (centre target), the simulated viewer installed */
async function toStep4(s: S, fault: Fault = {}) {
  await firstSteps(s);
  await installViewer(s.page, fault);
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('vcal');
  await s.tap('vc-camera');
  await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
  await s.tap('vc-next');
  await s.tap('vc-lines-ok');
  await s.tap('vc-flat');
  await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe('sight-centre');
  await startLog(s.page);
}
/** the viewer is at its STEP 4 target (true geometry + aim) */
const arrived = (s: S, side: string) => s.page.waitForFunction((side) => { const v = (window as any).__viewer; return v.key === `sight-${side}` && Math.abs(v.x - v.target) < 0.0005; }, side, { timeout: 30_000 });
/** a person: wait for the target, move until the line looks straight, tap when the app lets them */
async function confirmAt(s: S, side: string, shot?: string) {
  await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe(`sight-${side}`);
  await arrived(s, side);
  await s.page.waitForTimeout(600); // Before: the filter settles (the d06c helper); After: the app enables the button itself
  if (shot) await s.shot(shot);
  await s.tap('vc-aligned');
}
const stored = (p: Page) => p.evaluate(() => {
  const w = (window as any).__spatial;
  const role = w.app.tracking.identity.role;
  const cp = w.app.cal.cameraProfiles[role];
  return { role, xCorrectionMm: cp.xCorrectionMm, hfovDeg: cp.hfovDeg, depthScale: cp.depthScale, ipdMm: w.app.cal.ipdMm, level: cp.calibrationLevel ?? null, axisCalibrated: cp.axisCalibrated, setupComplete: w.app.cal.setupComplete, vcal: JSON.parse(localStorage.getItem('spatial-hologram.visual-calibration') || 'null') };
});

test.beforeAll(async () => {
  browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
});
test.afterAll(async () => { save(); await browser?.close(); });

const records = (p: Page) => p.evaluate(() => ((window as any).__spatial.setup.vcal?.records ?? []).map((r: any) => ({ side: r.side, keptAgeMs: r.hold?.keptAgeMs ?? null, captureToArrivalMs: r.hold?.captureToArrivalMs ?? null, eyeYmm: Math.round(r.filtered[1] * 10000) / 10 })));
/** wait until a target is confirmable (After) / the green hint (Before), then tap 「已經係直線」 */
async function confirmButton(s: S, side: string) {
  await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe(`sight-${side}`);
  await arrived(s, side);
  if (BEFORE) { await expect(s.page.getByTestId('vcal-hold')).toHaveClass(/ok/, { timeout: 15_000 }); await s.page.waitForTimeout(300); }
  await s.tap('vc-aligned');
}
/** the stage tap (After): a short touch in the middle of the picture, away from the card and the bars */
async function stageTap(s: S) {
  await s.page.touchscreen.tap(334, 520);
}
const lookDown = (p: Page, ms = 1600) => p.evaluate((ms) => { const v = (window as any).__viewer; v.look = { t0: performance.now(), until: performance.now() + ms }; }, ms);

test('R56 — looking down at the button 900 ms after a correct right alignment; recovery by tapping the picture', async () => {
  test.setTimeout(300_000);
  const s = await session('r56-look-down', !BEFORE);
  await toStep4(s);
  await confirmButton(s, 'centre');
  await confirmButton(s, 'left');
  await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe('sight-right');
  await arrived(s, 'right');
  if (BEFORE) await expect(s.page.getByTestId('vcal-hold')).toHaveClass(/ok/, { timeout: 15_000 });
  else await expect(s.page.getByTestId('vc-aligned')).toBeEnabled({ timeout: 15_000 });
  await s.page.waitForTimeout(300);
  await lookDown(s.page, 1600);
  await s.page.waitForTimeout(900);
  const at900 = await snap(s.page);
  await s.shot('at-900ms');
  await s.tapNow('vc-aligned');
  await s.page.waitForTimeout(400);
  const after = await snap(s.page);
  const res: Record<string, unknown> = { at900, after, records: await records(s.page) };
  if (BEFORE) {
    // the reproduction: the looked-down eye is recorded and the result is rejected (centre)
    expect(at900.aligned?.enabled).toBe(true);
    await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe('review');
    res.review = await snap(s.page);
    await s.shot('review');
    expect((res.review as { text: string }).text).toMatch(/中間位置未通過驗證/);
  } else {
    expect(at900.kind).toBe('realign');
    expect(at900.aligned?.enabled).toBe(false);
    expect(after.records).toEqual(['centre', 'left']);
    await s.page.waitForTimeout(1500); // the head is up again
    await expect.poll(async () => (await snap(s.page)).kind, { timeout: 10_000 }).toBe('stable');
    await stageTap(s);
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
    await s.shot('done');
    res.final = { records: await records(s.page), crosscheck: await s.page.getByTestId('cal-crosscheck').textContent() };
    expect((res.final as { records: { eyeYmm: number }[] }).records[2].eyeYmm).toBeGreaterThan(245);
  }
  out.R56 = res;
  save();
  await s.ctx.close();
});

test('R56 — the stage tap: confirms at pointerdown; a drag on the picture records nothing', async () => {
  test.skip(BEFORE, 'the stage tap does not exist on 96506dd');
  test.setTimeout(300_000);
  const s = await session('r56-stage-tap');
  await toStep4(s);
  await arrived(s, 'centre');
  await expect(s.page.getByTestId('vc-aligned')).toBeEnabled({ timeout: 15_000 });
  // a drag (scroll gesture) on the picture: nothing
  const cdp = await s.ctx.newCDPSession(s.page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 334, y: 520 }] });
  for (let i = 1; i <= 5; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 334, y: 520 + i * 8 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await s.page.waitForTimeout(300);
  const afterDrag = await snap(s.page);
  await stageTap(s);
  await s.page.waitForTimeout(300);
  const afterTap = await snap(s.page);
  out.R56_stageTap = { afterDrag: afterDrag.records, afterTap: afterTap.records, stage: afterTap.stage, hint: (await snap(s.page)).text };
  save();
  expect(afterDrag.records).toEqual([]);
  expect(afterTap.records).toEqual(['centre']);
  await s.ctx.close();
});

test('R57 + R60 — the right stops 7 mm short: the real reason, the named retry, failure → recovery', async () => {
  test.setTimeout(400_000);
  const s = await session('r57-right-short', !BEFORE);
  await toStep4(s, { aim: { right: -0.007 } });
  for (const side of ['centre', 'left', 'right']) await confirmButton(s, side);
  await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe('review');
  const first = { ...(await snap(s.page)), redo: await s.page.getByTestId('vc-redo').textContent().catch(() => null), solve: (await stored(s.page)).vcal?.solve ?? null };
  await s.shot('review-1');
  const res: Record<string, unknown> = { first };
  if (BEFORE) {
    expect(first.text).toMatch(/只需要重新確認中間/);
    await s.tap('vc-redo');
    await confirmButton(s, 'centre');
    await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe('review');
    res.second = { ...(await snap(s.page)) };
    await s.shot('review-2-repeat');
    // the reproduction: the repeated failure names a partial retry that is not on the screen
    expect((res.second as { text: string }).text).toMatch(/同一個問題再出現咗/);
    expect((res.second as { text: string }).text).toMatch(/只需要重新確認中間/);
    expect((res.second as { visible: string[] }).visible).not.toContain('vc-redo');
  } else {
    expect(first.text).toMatch(/右邊/);
    expect(first.text).not.toMatch(/中間位置未通過/);
    expect(first.redo).toBe('重新確認右邊');
    await s.page.evaluate(() => { (window as any).__viewer.fault.aim = {}; }); // the person aims carefully this time
    await s.tap('vc-redo');
    await confirmButton(s, 'right');
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
    await s.shot('done');
    res.done = { title: await s.page.getByTestId('done-title').textContent(), records: await records(s.page) };
  }
  out.R57 = res;
  save();
  await s.ctx.close();
});

test('R58 — 使用基本校準 after the camera stream restarted', async () => {
  test.setTimeout(400_000);
  const s = await session('r58-basic-stream');
  await toStep4(s, { trueHfov: 68 });
  for (const side of ['centre', 'left', 'right']) await confirmButton(s, side);
  await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe('review');
  const offered = await snap(s.page);
  const before = await stored(s.page);
  await s.page.evaluate(() => (window as any).__spatial.app.tracking.startCamera());
  await s.page.waitForFunction(() => (window as any).__spatial.app.tracking.stats.status === 'tracking', null, { timeout: 30_000 });
  await s.page.waitForTimeout(500);
  await s.tap('vc-use-basic');
  await s.page.waitForTimeout(800);
  const after = { step: await step(s.page), stage: await stage(s.page), stored: await stored(s.page) };
  await s.shot('after-use-basic');
  await s.page.reload();
  await s.page.waitForFunction(() => (window as any).__spatial?.consumer);
  const reload = { setupComplete: await s.page.evaluate(() => (window as any).__spatial.app.cal.setupComplete), home: await s.page.getByTestId('home-cal-status').textContent().catch(() => null) };
  out.R58 = { offered: offered.title, before: { setupComplete: before.setupComplete, level: before.level }, after: { step: after.step, stage: after.stage, setupComplete: after.stored.setupComplete, level: after.stored.level }, reload };
  save();
  expect(offered.title).toContain('基本校準可用');
  if (BEFORE) {
    expect(after.step).toBe('done'); // the reproduction: written although the stream changed
    expect(reload.setupComplete).toBe(true);
  } else {
    expect(after.step).toBe('vcal');
    expect(after.stage).toBe('sight-centre');
    expect(after.stored.setupComplete).toBe(false);
    expect(reload.setupComplete).toBe(false);
  }
  await s.ctx.close();
});

test('A + B — a neutral stable status; the summary while tracking is lost, and from 設定 after 取消', async () => {
  test.setTimeout(300_000);
  const s = await session('ab-summary');
  await toStep4(s);
  await arrived(s, 'centre');
  if (BEFORE) await expect(s.page.getByTestId('vcal-hold')).toHaveClass(/ok/, { timeout: 15_000 });
  else await expect(s.page.getByTestId('vc-aligned')).toBeEnabled({ timeout: 15_000 });
  const stable = await s.page.getByTestId('vcal-hold').evaluate((e) => ({ cls: e.className, color: getComputedStyle(e).color, text: e.textContent }));
  await s.shot('stable');
  await s.tap('vc-aligned');
  await s.page.evaluate(() => { (window as any).__viewer.noFace = true; });
  await s.page.waitForTimeout(2500);
  const lost = await snap(s.page);
  await s.shot('lost');
  const res: Record<string, unknown> = { stable, lostVisible: lost.visible, lostKind: lost.kind };
  if (!BEFORE) {
    expect(stable.cls).not.toMatch(/\bok\b/);
    expect(stable.text).not.toMatch(/✓/);
    expect(lost.visible).toContain('vc-export');
    const dl = s.page.waitForEvent('download');
    await s.tap('vc-export');
    res.lostSummary = JSON.parse(readFileSync((await (await dl).path())!, 'utf8'));
  } else expect(lost.visible).not.toContain('vc-export');
  await s.page.evaluate(() => { (window as any).__viewer.noFace = false; });
  await s.tap('vc-cancel');
  await expect(s.page.getByTestId('home')).toBeVisible();
  await s.page.reload();
  await s.page.waitForFunction(() => (window as any).__spatial?.consumer);
  await s.tap('home-settings');
  const btn = s.page.getByTestId('export-cal-summary');
  res.settingsButton = await btn.isVisible().catch(() => false);
  await s.shot('settings');
  if (!BEFORE) {
    const dl = s.page.waitForEvent('download');
    await s.tap('export-cal-summary');
    const summary = JSON.parse(readFileSync((await (await dl).path())!, 'utf8'));
    mkdirSync(EV, { recursive: true });
    writeFileSync(`${EV}/settings-summary.json`, JSON.stringify(summary, null, 1));
    const devId = await s.page.evaluate(() => (window as any).__spatial.app.tracking.identity.deviceId as string | null);
    const text = JSON.stringify(summary);
    res.settingsSummary = { kind: summary.kind, stage: summary.stage, targets: summary.targets?.length, resets: summary.resets };
    expect(summary.kind).toBe('spatial-calibration-summary');
    expect(text).not.toMatch(/landmark|data:image|"eye"|"filtered"|"tracked"|deviceId/i);
    if (devId) expect(text).not.toContain(devId);
  } else expect(res.settingsButton).toBe(false);
  out.AB = res;
  save();
  await s.ctx.close();
});
