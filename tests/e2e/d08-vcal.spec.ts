/**
 * Directive 08 (docs/DIRECTIVE_08_SPEC.md §3) — STEP 4 of the quick visual calibration through the real UI.
 * CONTROLLED SENSOR INPUT (labelled): Chromium's fake camera + a landmarker stub for a SIMULATED viewer whose TRUE eye
 * follows the on-screen prompts. In STEP 4 it moves to where the line looks straight on the display geometry (the app's
 * exported straightX evaluated at the TRUE eye — never from the tracked eye) plus a per-target aim error; its physical
 * camera may have a TRUE HFOV that differs from the app's 62° (R53-D). A simulated viewer completing the calibration is
 * NOT a person completing it (DEVICE_VALIDATION_PENDING / VISUAL_ACCEPTANCE_PENDING).
 * Before = the unmodified 42a7cd2 build (D08_PHASE=before D08_BASE=http://localhost:4175/spatial-hologram-webapp/): each
 * test asserts that the reported defect is REPRODUCED; After = this build: the fixed behaviour is asserted.
 * Local GPU run, one worker: D08_JOURNEYS=1.
 */
import { chromium, expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

test.skip(!process.env.D08_JOURNEYS, 'local evidence run with GPU + fake camera: D08_JOURNEYS=1');
test.skip(({ browserName }) => browserName !== 'chromium', 'one engine');
test.describe.configure({ mode: 'default' });

const PHASE = process.env.D08_PHASE ?? 'after';
const BEFORE = PHASE === 'before';
const EV = `docs/evidence/d08/e2e-${PHASE}`;
const VIEW = { width: 669, height: 951 };
let browser: Browser;
const out: Record<string, unknown> = { phase: PHASE };
/** merged into the phase's results file (a restarted worker never drops earlier tests' results) */
const save = () => {
  mkdirSync(EV, { recursive: true });
  const f = `${EV}/results.json`;
  let prev: Record<string, unknown> = {};
  try { prev = JSON.parse(readFileSync(f, 'utf8')); } catch { /* first */ }
  writeFileSync(f, JSON.stringify({ ...prev, ...out }, null, 1));
};
/** a refused-tap note (the Before card text after a refusal) */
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
// D08 review 1 A: the stable status is ◉ (neutral) since round 1 — a contradiction = a tap error next to 追蹤穩定 / ✓ / ◉
const contradictions = (log: Awaited<ReturnType<typeof readLog>>) => log.filter((e) => e.stage?.startsWith('sight-') && TAP_ERROR.test(e.text + ' ' + e.hold) && /✓|◉|追蹤穩定/.test(e.hold));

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

test('A — success journey: titles, one status, recorded feedback, pattern never covered, buttons ≥ 44 px, ≤ 12 taps', async () => {
  test.setTimeout(300_000);
  const s = await session('a-success');
  await firstSteps(s);
  const setupTaps = s.taps();
  await installViewer(s.page, { aim: { centre: 0.0005, left: 0.001, right: -0.001 } }); // a person: ±1 mm aim error
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('vcal');
  await s.tap('vc-camera');
  await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
  await s.tap('vc-next');
  await s.tap('vc-lines-ok');
  await s.tap('vc-flat');
  await startLog(s.page);
  const cards: Record<string, unknown> = {};
  for (const side of ['centre', 'left', 'right']) {
    await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe(`sight-${side}`);
    const cov = await patternCovered(s.page);
    await arrived(s, side);
    if (!BEFORE) await expect(s.page.getByTestId('vc-aligned')).toBeEnabled({ timeout: 15_000 });
    else await s.page.waitForTimeout(600);
    const c = await snap(s.page);
    cards[side] = { ...c, cover: cov };
    await s.shot(`sight-${side}`);
    expect(cov.hits, `STEP 4 ${side} pattern covered`).toBe(0);
    expect(cov.crossesFold).toBe(false);
    if (!BEFORE) {
      expect(c.title).toContain({ centre: '中間（1/3）', left: '左邊（2/3）', right: '右邊（3/3）' }[side]);
      expect(c.kind).toMatch(/stable|held/);
      for (const b of cov.btns) expect(Math.min(b.w, b.h), `button ${b.id} ≥ 44 px`).toBeGreaterThanOrEqual(44);
    }
    await s.tap('vc-aligned');
    if (!BEFORE && side !== 'right') {
      await expect(s.page.getByTestId('vcal-hold')).toContainText(`位置已成功記錄（${side === 'centre' ? 1 : 2}/3）`, { timeout: 3000 });
      await s.shot(`recorded-${side}`);
    }
  }
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
  await s.shot('done');
  if (!BEFORE) await expect(s.page.getByTestId('cal-crosscheck')).toHaveText('多視點確認：三個位置交叉驗證完成');
  const st = await stored(s.page);
  const log = await readLog(s.page);
  await s.tap('done-home');
  const calTaps = s.taps() - setupTaps;
  out.A = { cards, calibrationTaps: calTaps, stored: { ...st, vcal: st.vcal && { result: st.vcal.result, confidence: st.vcal.confidence, solve: st.vcal.solve } }, contradictions: contradictions(log).length, statusSequence: log.map((e) => `${e.stage}|${e.kind ?? (e.ok ? 'ok' : '-')}|${e.enabled ? 'E' : 'd'}|${e.hold.slice(0, 40)}`) };
  save();
  expect(calTaps).toBeLessThanOrEqual(12);
  expect(contradictions(log)).toEqual([]);
  await s.ctx.close();
});

test('R50 + R54 — holding the centre through STEP 4 (never moving to the side targets)', async () => {
  test.setTimeout(300_000);
  const s = await session('r50-control');
  await toStep4(s, { mode: 'stay' });
  await confirmAt(s, 'centre');
  await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe('sight-left');
  await s.page.waitForTimeout(3000); // the person stays at the centre
  const atLeft = await snap(s.page);
  await s.shot('left-not-moved');
  if (BEFORE) {
    // the reproduction: green 追蹤穩定 and an enabled button although the person never moved; recorded; rejected at the end
    expect(atLeft.holdOk).toBe(true);
    expect(atLeft.hold).toContain('追蹤穩定');
    expect(atLeft.aligned?.enabled).toBe(true);
    await s.tap('vc-aligned');
    await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe('sight-right');
    await s.page.waitForTimeout(3000);
    const atRight = await snap(s.page);
    await s.tap('vc-aligned');
    await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe('review');
    const review = await snap(s.page);
    await s.shot('review');
    out.R50 = { atLeft, atRight, review, stored: (await stored(s.page)).vcal?.solve };
    save();
    expect(review.text).toContain('左右觀看位置未能確認');
  } else {
    expect(atLeft.kind).toBe('move');
    expect(atLeft.hold).toContain('向左移');
    expect(atLeft.aligned?.enabled).toBe(false);
    await s.tapNow('vc-aligned'); // a tap on the disabled button: nothing is recorded
    await s.page.waitForTimeout(500);
    expect((await snap(s.page)).records).toEqual(['centre']);
    await s.page.waitForTimeout(6000); // ≥ 8 s in `move`: a way out, no trap (R54)
    const stuck = await snap(s.page);
    await s.shot('left-stuck');
    expect(stuck.visible).toEqual(expect.arrayContaining(['vc-advanced', 'vc-export']));
    expect(stuck.hold).toContain('進階校準');
    // the person now moves: the line straightens and the target completes
    const movedAt = await s.page.evaluate(() => { (window as any).__viewer.fault.mode = 'follow'; return performance.now(); });
    await confirmAt(s, 'left');
    await confirmAt(s, 'right');
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
    const log = await readLog(s.page);
    const left = log.filter((e) => e.stage === 'sight-left');
    out.R50 = { atLeft, stuck, leftSequence: left.map((e) => `${e.kind}|${e.enabled ? 'E' : 'd'}|${e.hold.slice(0, 50)}`), contradictions: contradictions(log).length };
    save();
    // while the person stayed at the centre, the left target never offered the confirmation
    const beforeMove = left.filter((e) => e.t < movedAt);
    expect(beforeMove.length).toBeGreaterThan(0);
    expect(beforeMove.some((e) => e.enabled)).toBe(false);
    expect(contradictions(log)).toEqual([]);
  }
  await s.ctx.close();
});

test('R51 — tap right after reaching the right target; look down to tap at the left target', async () => {
  test.setTimeout(300_000);
  const s = await session('r51');
  await toStep4(s);
  await confirmAt(s, 'centre');
  // the left target: stable, then the person looks down at the button and taps 450 ms later
  await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe('sight-left');
  await arrived(s, 'left');
  if (BEFORE) await expect(s.page.getByTestId('vcal-hold')).toHaveClass(/ok/, { timeout: 15_000 });
  else await expect(s.page.getByTestId('vc-aligned')).toBeEnabled({ timeout: 15_000 });
  await s.page.evaluate(() => { const v = (window as any).__viewer; v.look = { t0: performance.now(), until: performance.now() + 1600 }; });
  await s.page.waitForTimeout(450);
  const lookDown = await snap(s.page);
  await s.tapNow('vc-aligned');
  await s.page.waitForTimeout(300);
  const afterLook = await snap(s.page);
  await s.shot('look-down-tap');
  const leftRec = await s.page.evaluate(() => (window as any).__spatial.setup.vcal.records.find((r: { side: string }) => r.side === 'left')?.hold ?? null);
  if (BEFORE) {
    expect(afterLook.stage).toBe('sight-left'); // refused: nothing recorded
    expect(afterLook.records).toEqual(['centre']);
    await s.page.waitForTimeout(1800); // the head is back; a second tap once the hint is green again
    await expect(s.page.getByTestId('vcal-hold')).toHaveClass(/ok/, { timeout: 15_000 });
    await s.tap('vc-aligned');
  } else {
    expect(lookDown.kind).toBe('held');
    expect(lookDown.aligned?.enabled).toBe(true);
    expect(afterLook.records).toEqual(['centre', 'left']);
    expect(leftRec?.keptAgeMs).toBeGreaterThan(200);
    expect(leftRec?.keptAgeMs).toBeLessThanOrEqual(1500);
  }
  // the right target: tap at the moment the viewer arrives
  await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe('sight-right');
  await s.page.getByTestId('vc-aligned').waitFor({ state: 'visible' });
  const box = (await s.page.getByTestId('vc-aligned').boundingBox())!;
  await arrived(s, 'right');
  const atArrival = await snap(s.page);
  await s.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await s.page.waitForTimeout(250);
  const afterTap = await snap(s.page);
  await s.shot('right-immediate-tap');
  let msToEnabled: number | null = null;
  if (BEFORE) {
    expect(atArrival.aligned?.enabled).toBe(true); // enabled by tracking alone
    expect(afterTap.stage).toBe('sight-right'); // … but the tap recorded nothing
    expect(afterTap.records).toEqual(['centre', 'left']);
    expect(afterTap.text).toMatch(TAP_ERROR);
  } else {
    expect(atArrival.aligned?.enabled).toBe(false);
    expect(afterTap.records).toEqual(['centre', 'left']);
    const t0 = Date.now();
    await expect(s.page.getByTestId('vc-aligned')).toBeEnabled({ timeout: 15_000 });
    msToEnabled = Date.now() - t0;
    await s.tap('vc-aligned');
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
  }
  const log = await readLog(s.page);
  out.R51 = { lookDown, afterLook, leftHold: leftRec, atArrival, afterTap, msToEnabledAfterArrival: msToEnabled, contradictions: contradictions(log).length };
  save();
  await s.ctx.close();
});

test('R52 — a tap the moment tracking comes back (the reviewer\'s race)', async () => {
  test.setTimeout(300_000);
  const s = await session('r52');
  await toStep4(s);
  await arrived(s, 'centre');
  await s.page.waitForTimeout(800);
  // the face is lost for 2 s (longer than a kept sample lives); the tap lands the moment the button is enabled again
  // (DOM click on the real button — the reviewer's race)
  await s.page.evaluate(() => {
    const w = window as any;
    const btn = document.querySelector('[data-testid="vc-aligned"]') as HTMLButtonElement;
    w.__armed = false;
    new MutationObserver(() => { if (w.__armed && !btn.disabled) { w.__armed = false; w.__clickAt = performance.now(); btn.click(); } }).observe(btn, { attributes: true, attributeFilter: ['disabled'] });
    w.__viewer.noFace = true;
    setTimeout(() => { w.__armed = true; w.__viewer.noFace = false; }, 2000);
  });
  await s.page.waitForFunction(() => (window as any).__clickAt !== undefined, null, { timeout: 15_000 });
  await s.page.waitForTimeout(1500); // the person keeps still
  const after = await snap(s.page);
  await s.shot('after-recovery');
  const log = await readLog(s.page);
  const both = contradictions(log);
  out.R52 = { after, contradictions: both.slice(0, 3), sequence: log.filter((e) => e.stage === 'sight-centre' || e.stage === 'sight-left').map((e) => `${e.stage}|${e.kind ?? (e.ok ? 'ok' : '-')}|${e.enabled ? 'E' : 'd'}|n${e.n}|${e.hold.slice(0, 30)}|${e.text.slice(0, 30)}`) };
  save();
  if (BEFORE) {
    // the reproduction: the refused-tap note stays on the card next to the green 追蹤穩定
    expect(after.stage).toBe('sight-centre');
    expect(after.text).toMatch(TAP_ERROR);
    expect(after.hold).toContain('追蹤穩定');
    expect(both.length).toBeGreaterThan(0);
  } else {
    expect(after.records).toEqual(['centre']); // the tap was possible only when it records
    expect(both).toEqual([]);
    expect(after.text).not.toMatch(TAP_ERROR);
  }
  await s.ctx.close();
});

for (const c of [
  { id: 'B', name: 'R53-B — 6 mm short on both sides (±74 mm)', fault: { aim: { left: 0.006, right: -0.006 } } as Fault },
  { id: 'C', name: 'R53-C — the centre 7 mm off', fault: { aim: { centre: 0.007 } } as Fault, video: true },
  { id: 'D', name: 'R53-D — exact positions, true HFOV 68° (app 62°)', fault: { trueHfov: 68 } as Fault },
]) {
  test(`${c.name}: the result screen and its recovery`, async () => {
    test.setTimeout(400_000);
    const s = await session(`r53-${c.id}`, !!c.video && !BEFORE);
    await toStep4(s, c.fault);
    for (const side of ['centre', 'left', 'right']) await confirmAt(s, side);
    await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe('review');
    const review = await snap(s.page);
    const st = await stored(s.page);
    await s.shot('review');
    const res: Record<string, unknown> = { review, solve: st.vcal?.solve, profile: { ...st, vcal: undefined } };
    if (BEFORE) {
      // one generic message; 重試 clears all three alignments (R55 Before)
      await s.tap('vc-retry-main');
      await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe('sight-centre');
      res.afterRetry = await snap(s.page);
      expect((res.afterRetry as { records: string[] }).records).toEqual([]);
      expect(review.title).toContain('未能確認');
    } else if (c.id === 'C') {
      expect(review.title).toContain('未能完成交叉驗證');
      // the reviewer measured 6.9 mm; the number is the one this run's tracking chain produced
      // D08 review 1 R57: the screen names the failing guard with its numbers (here the 5 mm limit)
      const cm = review.text.match(/中間仍然差 (\d+\.\d) 毫米（上限 5 毫米）/);
      expect(cm, review.text).not.toBeNull();
      expect(+cm![1]).toBeGreaterThan(6);
      expect(+cm![1]).toBeLessThan(8);
      await expect(s.page.getByTestId('vc-redo')).toHaveText('重新確認中間');
      await s.page.evaluate(() => { (window as any).__viewer.fault.aim = {}; }); // the person aims carefully this time
      await s.tap('vc-redo');
      res.redoStart = await snap(s.page);
      expect((res.redoStart as { records: string[] }).records.sort()).toEqual(['left', 'right']);
      await confirmAt(s, 'centre');
      await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
      await s.shot('done');
      res.done = { title: await s.page.getByTestId('done-title').textContent(), confidence: await s.page.getByTestId('cal-confidence').textContent(), stored: await stored(s.page) };
      expect(res.done).toMatchObject({ title: '校準完成' });
    } else if (c.id === 'B') {
      expect(review.title).toContain('基本校準可用');
      expect(review.text).toMatch(/左右兩邊同鏡頭模型嘅預期差 1\d\.\d 毫米/);
      expect(review.visible).toEqual(expect.arrayContaining(['vc-use-basic', 'vc-redo', 'vc-retry-main', 'vc-export']));
      await expect(s.page.getByTestId('vc-redo')).toHaveText('重新確認左右');
      await s.page.evaluate(() => { (window as any).__viewer.fault.aim = {}; });
      await s.tap('vc-redo');
      res.redoStart = await snap(s.page);
      expect((res.redoStart as { records: string[] }).records).toEqual(['centre']);
      await confirmAt(s, 'left');
      await confirmAt(s, 'right');
      await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
      res.done = { title: await s.page.getByTestId('done-title').textContent(), confidence: await s.page.getByTestId('cal-confidence').textContent(), stored: await stored(s.page) };
      expect(res.done).toMatchObject({ title: '校準完成' });
      expect((res.done as { confidence: string }).confidence).toContain('高');
    } else {
      expect(review.title).toContain('基本校準可用');
      // D08 review 1 R53+: a CONDITIONAL equivalent field of view, never a measured one
      expect(review.text).toMatch(/如果係鏡頭視角引起，相當於約 6[6-9]°（條件式估算，唔係量度值；預設 62°）/);
      // the exportable summary (R36 allow-list) — saved by the browser, read back here
      const dl = s.page.waitForEvent('download');
      await s.tap('vc-export');
      const file = await (await dl).path();
      const summary = JSON.parse(readFileSync(file!, 'utf8'));
      const devId = await s.page.evaluate(() => (window as any).__spatial.app.tracking.identity.deviceId as string | null);
      const text = JSON.stringify(summary);
      res.summary = summary;
      mkdirSync(EV, { recursive: true });
      writeFileSync(`${EV}/r53-D-summary.json`, JSON.stringify(summary, null, 1));
      expect(text).not.toMatch(/landmark|data:image|"eye"|"filtered"|"tracked"|deviceId/i);
      if (devId) expect(text).not.toContain(devId);
      expect(summary.solve).toMatchObject({ outcome: 'basic', code: 'model' });
      expect(summary.solve.depth.impliedHfovDeg).toBeGreaterThan(66);
      expect(summary.solve.depth.impliedHfovDeg).toBeLessThan(70);
      await s.tap('vc-use-basic');
      await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
      await s.shot('done-basic');
      const done = { title: await s.page.getByTestId('done-title').textContent(), confidence: await s.page.getByTestId('cal-confidence').textContent(), crosscheck: await s.page.getByTestId('cal-crosscheck').textContent(), stored: await stored(s.page) };
      await s.tap('done-home');
      await expect(s.page.getByTestId('home')).toBeVisible();
      const home = await s.page.getByTestId('home-cal-status').textContent();
      await s.shot('home-basic');
      res.done = { ...done, home };
      expect(done.title).toBe('校準完成（基本）');
      expect(done.crosscheck).toContain('基本');
      expect(done.crosscheck).not.toContain('交叉驗證完成');
      expect(done.confidence).toContain('基本');
      expect(done.confidence).not.toContain('高');
      expect(home).toBe('● 已校準（基本）· 頭部追蹤可用');
      expect(done.stored).toMatchObject({ level: 'basic', hfovDeg: 62, depthScale: 1, ipdMm: 63, axisCalibrated: true, setupComplete: true });
    }
    const log = await readLog(s.page);
    res.contradictions = contradictions(log).length;
    out[`R53_${c.id}`] = res;
    save();
    if (!BEFORE) expect(contradictions(log)).toEqual([]);
    await s.ctx.close();
  });
}

test('R55 — a partial retry after the geometry changed resets every target (the R26 rule)', async () => {
  test.skip(BEFORE, 'partial retry does not exist on 42a7cd2');
  test.setTimeout(300_000);
  const s = await session('r55-reset');
  await toStep4(s, { aim: { centre: 0.007 } });
  for (const side of ['centre', 'left', 'right']) await confirmAt(s, side);
  await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe('review');
  // the person changes the fold angle on the result screen (a real geometry change)
  await s.page.evaluate(() => { const a = (window as any).__spatial.app; a.calibration.update({ hingeAngleDeg: a.cal.hingeAngleDeg + 6 }); });
  await s.page.waitForTimeout(500);
  await s.tap('vc-redo');
  const after = await snap(s.page);
  await s.shot('after-geometry-change');
  out.R55_reset = { after, resets: await s.page.evaluate(() => (window as any).__spatial.setup.vcal.resets) };
  save();
  expect(after.stage).toBe('sight-centre');
  expect(after.records).toEqual([]);
  expect(after.text).toContain('之前嘅對準已經清除');
  await s.ctx.close();
});

test('R55 — a returning user with a valid calibration: a basic result keeps the stored setting by default', async () => {
  test.skip(BEFORE, 'the basic tier does not exist on 42a7cd2');
  test.setTimeout(500_000);
  const s = await session('r55-keep');
  await toStep4(s, { aim: { centre: 0.0005, left: 0.001, right: -0.001 } });
  for (const side of ['centre', 'left', 'right']) await confirmAt(s, side);
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
  await s.tap('done-home');
  const first = await stored(s.page);
  // a new run on the same camera: its real HFOV now reads differently (a basic result)
  await s.page.evaluate(() => { const v = (window as any).__viewer; v.fault.trueHfov = 68; v.fault.aim = {}; });
  await s.page.evaluate(() => { const w = (window as any).__spatial; w.setup.purpose = 'calibrate'; w.setup.mode = 'normal'; w.setup.redoCamera('vcal'); });
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('vcal');
  if (await s.page.getByTestId('vc-camera').isVisible().catch(() => false)) await s.tap('vc-camera');
  await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
  await s.tap('vc-next');
  await s.tap('vc-lines-ok');
  await s.tap('vc-flat');
  for (const side of ['centre', 'left', 'right']) await confirmAt(s, side);
  await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe('review');
  const review = await snap(s.page);
  await s.shot('review-returning');
  const primary = await s.page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.vcal-ui .plane-btn.primary')].filter((e) => !(e as HTMLButtonElement).hidden).map((e) => e.dataset.testid));
  await s.tap('vc-keep');
  await expect(s.page.getByTestId('home')).toBeVisible();
  const kept = await stored(s.page);
  const home = await s.page.getByTestId('home-cal-status').textContent();
  out.R55_keep = { first: { ...first, vcal: undefined }, review, primary, kept: { ...kept, vcal: undefined }, home };
  save();
  expect(review.title).toContain('基本校準可用');
  expect(primary).toEqual(['vc-keep']);
  expect(review.visible).toEqual(expect.arrayContaining(['vc-keep', 'vc-use-basic', 'vc-redo']));
  expect(kept).toMatchObject({ xCorrectionMm: first.xCorrectionMm, level: null, axisCalibrated: true, setupComplete: true });
  expect(home).toBe('● 已校準 · 頭部追蹤可用');
  await s.ctx.close();
});
