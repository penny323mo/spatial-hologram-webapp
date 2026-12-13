/**
 * Directive 08 — Independent Review Round 3 (docs/DIRECTIVE_08_SPEC.md §9): R62 through the real UI — a first still head
 * 6 mm off, then a lower viewing height truly on the sight plane → realign → 【重新對準呢個位置】 → the other two targets
 * kept → a fresh sample → the picture tap → 校準完成. CONTROLLED SENSOR INPUT (labelled): Chromium's fake camera + the
 * same simulated-viewer seams as d08-review2.spec.ts (the viewer moves to where the line looks straight on the display
 * geometry at its own height — never from the tracked eye). A simulated viewer is not a person.
 * Before = the reviewed HEAD d2441d9 (D08R3_PHASE=before D08_BASE=http://localhost:4178/spatial-hologram-webapp/); After =
 * this build. Local GPU run, one worker: D08_JOURNEYS=1.
 */
import { chromium, expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

test.skip(!process.env.D08_JOURNEYS, 'local evidence run with GPU + fake camera: D08_JOURNEYS=1');
test.skip(({ browserName }) => browserName !== 'chromium', 'one engine');

const PHASE = process.env.D08R3_PHASE ?? 'after';
const BEFORE = PHASE === 'before';
const EV = `docs/evidence/d08/review3/e2e-${PHASE}`;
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
      if (sim.yRamp) { const u = Math.min(1, Math.max(0, (now - sim.yRamp.t0) / sim.yRamp.ms)); sim.y = sim.yRamp.y0 + (sim.yRamp.y1 - sim.yRamp.y0) * u; } // R62: a lower viewing height
      // R51: looking down at the button — the eye midpoint drops 25 mm and comes 15 mm closer (head pitch, 250 ms)
      const lk = sim.look && now >= sim.look.t0 && now < sim.look.until ? Math.min(1, (now - sim.look.t0) / (sim.look.ms ?? 250)) : 0; // R61: a slow look-down has a duration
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

const records = (p: Page) => p.evaluate(() => ((window as any).__spatial.setup.vcal?.records ?? []).map((r: any) => ({ side: r.side, eyeYmm: Math.round(r.filtered[1] * 10000) / 10, eyeXmm: Math.round(r.filtered[0] * 10000) / 10, alignErrMm: Math.round(Math.abs(r.filtered[0] - r.truthX) * 100000) / 100, source: r.hold?.source ?? null, frames: r.hold?.frames ?? null })));
const stageTap = (s: S) => s.page.touchscreen.tap(334, 520);
async function confirmPicture(s: S, side: string) {
  await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe(`sight-${side}`);
  await arrived(s, side);
  await expect(s.page.getByTestId('vc-aligned')).toBeEnabled({ timeout: 15_000 });
  await stageTap(s);
}

test('R62 — first stop 6 mm off → lower viewing height on the sight plane → realign → 重新對準呢個位置 → 校準完成', async () => {
  test.setTimeout(300_000);
  const s = await session('r62-realign-here', !BEFORE);
  await toStep4(s, { aim: { right: -0.006 } }); // the person first stops 6 mm short at the right target
  await confirmPicture(s, 'centre');
  await confirmPicture(s, 'left');
  await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe('sight-right');
  await arrived(s, 'right');
  await s.page.waitForTimeout(1500); // still at the first (misaligned) position — no tap
  // the person lowers the viewing height to 225 mm and moves onto the sight plane at that height (aim corrected)
  await s.page.evaluate(() => { const v = (window as any).__viewer; v.fault.aim = {}; v.yRamp = { y0: v.y, y1: 0.225, t0: performance.now(), ms: 700 }; });
  await s.page.waitForTimeout(3000);
  const kept = await records(s.page);
  const realign = await snap(s.page);
  const cover = await patternCovered(s.page);
  await s.shot('realign');
  const res: Record<string, unknown> = { kept, realign, cover };
  if (BEFORE) {
    await s.page.waitForTimeout(6600); // 9.6 s in total on the aligned lower position
    const later = await snap(s.page);
    res.at9600 = later;
    await s.shot('realign-9600ms');
    // the reproduction: truly aligned, yet refused for good — no local recovery on the screen
    expect(later.kind).toBe('realign');
    expect(later.aligned?.enabled).toBe(false);
    expect(later.visible).not.toContain('vc-realign');
    expect(later.records).toEqual(['centre', 'left']);
  } else {
    expect(realign.kind).toBe('realign');
    expect(realign.visible).toContain('vc-realign');
    expect(realign.hold).toContain('重新對準呢個位置');
    const btn = cover.btns.find((b: { id: string }) => b.id === 'vc-realign');
    expect(btn, 'the recovery button is on screen').toBeTruthy();
    expect(Math.min(btn.w, btn.h)).toBeGreaterThanOrEqual(44);
    expect(cover.hits, 'the picture is never covered').toBe(0);
    expect(cover.crossesFold).toBe(false);
    await s.tap('vc-realign');
    await s.page.waitForTimeout(150);
    const afterRetry = { snap: await snap(s.page), records: await records(s.page) };
    expect(afterRetry.records).toEqual(kept); // centre and left untouched
    await expect(s.page.getByTestId('vc-aligned')).toBeEnabled({ timeout: 15_000 }); // a fresh still head at the new height
    await s.shot('realigned-confirmable');
    await stageTap(s);
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
    await s.shot('done');
    const fin = await records(s.page);
    res.afterRetry = afterRetry;
    res.final = { records: fin, crosscheck: await s.page.getByTestId('cal-crosscheck').textContent(), extraTaps: 1 };
    expect(fin.slice(0, 2)).toEqual(kept);
    expect(fin[2].alignErrMm).toBeLessThanOrEqual(4);
    expect(fin[2].eyeYmm).toBeLessThan(230); // confirmed at the lower height — no return to the original height
  }
  out.R62 = res;
  save();
  await s.ctx.close();
});

test('R62c — every STEP 4 target offers 「重試呢個位置」 (≥ 44 px, never over the picture or across the crease)', async () => {
  test.setTimeout(300_000);
  const s = await session('r62-retry-exit');
  await toStep4(s);
  await confirmPicture(s, 'centre');
  await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe('sight-left');
  await arrived(s, 'left');
  const cover = await patternCovered(s.page);
  const c = await snap(s.page);
  await s.shot('exits');
  out.R62c = { visible: c.visible, btns: cover.btns, hits: cover.hits, crossesFold: cover.crossesFold, labels: await s.page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>('.vcal-ui .vcal-exits .plane-btn')].filter((e) => !(e as HTMLButtonElement).hidden).map((e) => [e.dataset.testid, e.textContent]))) };
  save();
  if (!BEFORE) {
    expect(c.visible).toEqual(expect.arrayContaining(['vc-retry-target', 'vc-retry']));
    for (const b of cover.btns) expect(Math.min(b.w, b.h), b.id).toBeGreaterThanOrEqual(44);
    expect(cover.hits).toBe(0);
    expect(cover.crossesFold).toBe(false);
  }
  await s.ctx.close();
});
