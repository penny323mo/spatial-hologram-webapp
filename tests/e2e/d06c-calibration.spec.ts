/**
 * D06-C AC-VC-9 / 10 — the quick visual calibration walked like a user (docs/DIRECTIVE_06_SPEC.md §C3 / §C7), and
 * the old (advanced) flow for comparison: taps, required head movements, time; per-step screenshots; recording.
 * CONTROLLED SENSOR INPUT (labelled): fake camera device + a landmarker stub for a simulated viewer whose TRUE eye
 * follows the on-screen prompts; in STEP 4 it moves to where the sight line looks straight on the TRUE geometry
 * (the app's exported sightBreak / straightX, evaluated with the true eye) — never from the tracked eye.
 * Local evidence run (GPU): D06_JOURNEYS=1.
 */
import { chromium, expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

test.skip(!process.env.D06_JOURNEYS, 'local evidence run with GPU + fake camera: D06_JOURNEYS=1');
test.skip(({ browserName }) => browserName !== 'chromium', 'one engine');
test.describe.configure({ mode: 'serial' });

const EV = process.env.D06_EV_DIR ? `${process.env.D06_EV_DIR}/../d06c` : 'test-results/evidence/d06c';
const VIEW = { width: 669, height: 951 };
let browser: Browser;
const metrics: Record<string, unknown> = {};

async function installViewer(p: Page, fault: { mirror?: boolean; ipdM?: number; insetMm?: number } = {}) {
  await p.evaluate((fault) => {
    const w = (window as any).__spatial;
    const IPD = fault.ipdM ?? 0.063, HFOV = 62, PANEL_W = 110.93, INSET = 6 + (fault.insetMm ?? 0), FROM_FOLD = 18; // the viewer's REAL IPD / the camera's REAL position
    const sim = { x: 0, y: 0.25, z: 0.42, from: 0, target: 0, t0: 0, key: '', log: [] as string[], moves: 0, cStart: 0 };
    (window as any).__viewer = sim;
    const targetFor = (now: number): [string, number] => {
      const s = w.setup;
      if ((sim as any).hold !== undefined) return ['HOLD_TEST', (sim as any).hold];
      if (s.step === 'vcal' && s.vcal && s.vcal.stage.startsWith('sight')) {
        const t = s.sightFor(s.vcal.stage === 'sight-left' ? 'left' : 'right');
        // where the line looks straight for the TRUE eye (true geometry = the app's display layout; no tracking)
        const x = w.vc.straightX(t, sim.y, sim.z, w.app.layout.planes);
        return [s.vcal.stage, x ?? 0];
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
        if (!sim.cStart) sim.cStart = now;
        const t = (now - sim.cStart) / 1000;
        return t < 1.6 ? ['PLANE_LEFT', -0.06] : t < 3.4 ? ['PLANE_RIGHT', 0.06] : ['PLANE_BACK', 0];
      }
      sim.cStart = 0;
      return ['HOLD', 0];
    };
    w.app.tracking.tracker.detect = (video: HTMLVideoElement) => {
      if (!video || video.readyState < 2) return null;
      const now = performance.now();
      const [k, tg] = targetFor(now);
      if (k !== sim.key || Math.abs(tg - sim.target) > 0.0005) {
        if (Math.abs(tg - sim.x) > 0.01) sim.moves++; // a head movement the user had to make
        sim.key = k; sim.log.push(k); sim.from = sim.x; sim.target = tg; sim.t0 = now + 400;
      }
      sim.x = sim.from + (sim.target - sim.from) * Math.min(1, Math.max(0, (now - sim.t0) / 700));
      // the viewing-position prompt (advanced flow only): a person moves back / closer / up / down
      const ins: string = w.setup.state?.instruction ?? '';
      if (w.setup.step === 'position' && k === 'HOLD' && ins) {
        const A = w.app.layout.stageAnchor;
        const k2 = ins.includes('向後移') ? 1.006 : ins.includes('靠近') ? 0.994 : 1;
        if (k2 !== 1) { sim.y = A[1] + (sim.y - A[1]) * k2; sim.z = A[2] + (sim.z - A[2]) * k2; }
        if (ins.includes('提高視線')) sim.y += 0.0015;
        if (ins.includes('降低視線')) sim.y -= 0.0015;
      }
      const W = video.videoWidth || 640, H = video.videoHeight || 480;
      const HINGE = w.app.cal.hingeAngleDeg || 115;
      const t = (HINGE * Math.PI) / 180;
      const up = [0, Math.sin(t), Math.cos(t)], out = [0, -Math.cos(t), Math.sin(t)];
      const cam = [-(PANEL_W / 2 - INSET) / 1000, (up[1] * FROM_FOLD) / 1000, (up[2] * FROM_FOLD) / 1000];
      const f = W / 2 / Math.tan((HFOV * Math.PI) / 360);
      const fx = (X: number) => (fault.mirror ? -1 : 1) * X;
      const proj = (p: number[]) => { const d = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]]; const X = fx(d[0]), Y = d[1] * up[1] + d[2] * up[2], Z = d[1] * out[1] + d[2] * out[2]; return { x: (W / 2 - (f * X) / Z) / W, y: (H / 2 - (f * Y) / Z) / H, z: 0 }; };
      const eye = [sim.x, sim.y, sim.z];
      const lms = new Array(478).fill(0).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
      lms[468] = proj([eye[0] + IPD / 2, eye[1], eye[2]]);
      lms[473] = proj([eye[0] - IPD / 2, eye[1], eye[2]]);
      const m = proj([eye[0], eye[1] - 0.07, eye[2] + 0.01]);
      lms[13] = m; lms[14] = m; lms[0] = m;
      return { faces: [lms], matrices: [undefined], inferenceMs: 4 };
    };
  }, fault);
}

async function session(name: string, video = false): Promise<{ ctx: BrowserContext; page: Page; tap: (id: string, t?: number) => Promise<void>; taps: () => number; shot: (n: string) => Promise<void> }> {
  const ctx = await browser.newContext({ viewport: VIEW, hasTouch: true, permissions: ['camera'], baseURL: test.info().project.use.baseURL, ...(video ? { recordVideo: { dir: `${EV}/video-${name}`, size: VIEW } } : {}) });
  const page = await ctx.newPage();
  let n = 0;
  const tap = async (id: string, timeout = 30_000) => {
    const el = page.getByTestId(id);
    await el.waitFor({ state: 'visible', timeout });
    await expect(el).toBeEnabled({ timeout });
    await el.scrollIntoViewIfNeeded();
    const b = (await el.boundingBox())!;
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    n++;
  };
  const shot = async (s: string) => { mkdirSync(EV, { recursive: true }); await page.waitForTimeout(400); await page.screenshot({ path: `${EV}/${name}-${s}.png` }); };
  return { ctx, page, tap, taps: () => n, shot };
}
const step = (p: Page) => p.evaluate(() => (window as any).__spatial.setup.step as string);

/** pattern extents vs UI rects (AC-VC-10): the calibration picture is never covered */
async function patternCovered(page: Page) {
  return page.evaluate(() => {
    const a = (window as any).__spatial.app;
    const E = a.eye;
    const sub = (x: number[], y: number[]) => [x[0] - y[0], x[1] - y[1], x[2] - y[2]];
    const dot = (x: number[], y: number[]) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
    const cross = (x: number[], y: number[]) => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    const pts = a.scenes.proof.planeRefPoints.map((P: number[]) => { const d = sub(P, E); for (const q of a.layout.planes) { const u = sub(q.plane.pb, q.plane.pa), v = sub(q.plane.pc, q.plane.pa), n = cross(u, v); const den = dot(n, d); if (Math.abs(den) < 1e-12) continue; const t = dot(n, sub(q.plane.pa, E)) / den; if (t <= 0) continue; const X = [E[0] + d[0] * t, E[1] + d[1] * t, E[2] + d[2] * t]; const w = sub(X, q.plane.pa); const su = dot(w, u) / dot(u, u), sv = dot(w, v) / dot(v, v); if (su < -0.01 || su > 1.01 || sv < -0.01 || sv > 1.01) continue; return [q.rect.x + su * q.rect.w, q.rect.y + (1 - sv) * q.rect.h]; } return null; }).filter(Boolean);
    const ref = { l: Math.min(...pts.map((p: number[]) => p[0])), t: Math.min(...pts.map((p: number[]) => p[1])), r: Math.max(...pts.map((p: number[]) => p[0])), b: Math.max(...pts.map((p: number[]) => p[1])) };
    const ui = [...document.querySelectorAll<HTMLElement>('.vcal-ui .plane-card, .vcal-ui .plane-bar')].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0).map((e) => e.getBoundingClientRect());
    const z = (window as any).__spatial.consumer.state.zones;
    const crossesFold = ui.some((r) => z.hezTop !== null && r.top < z.hezBottom && r.bottom > z.hezTop);
    return { hits: ui.filter((u) => u.left < ref.r && u.right > ref.l && u.top < ref.b && u.bottom > ref.t).length, n: pts.length, crossesFold };
  });
}

async function firstSteps(s: Awaited<ReturnType<typeof session>>) {
  await s.page.goto('./');
  await s.page.waitForFunction(() => (window as any).__spatial?.consumer);
  await s.tap('welcome-start');
  await s.tap('choose-duo');
  await s.tap('placement-done');
  await s.tap('side-left');
  if (await s.page.getByTestId('scale-full').isVisible().catch(() => false)) await s.tap('scale-full');
  const angle = (await s.page.getByTestId('angle-115').isVisible().catch(() => false)) ? 'angle-115' : null;
  if (angle) await s.tap(angle);
  else { await s.page.locator('.setup .choice-card.suggest').first().click(); }
  if ((await step(s.page)) === 'crease') await s.tap('crease-ok');
}

test.beforeAll(async () => {
  browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
});
test.afterAll(async () => {
  mkdirSync(EV, { recursive: true });
  writeFileSync(`${EV}/flow-metrics.json`, JSON.stringify(metrics, null, 1));
  await browser?.close();
});

test('NEW quick visual calibration (normal mode): first launch → STEP 1–4 → 校準完成 → Home', async () => {
  test.setTimeout(300_000);
  const s = await session('new', true);
  const t0 = Date.now();
  await firstSteps(s);
  await installViewer(s.page);
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('vcal');
  await s.tap('vc-camera');
  await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
  await s.shot('1-natural');
  await s.tap('vc-next');
  for (let r = 0; r < 3; r++) {
    await s.tap('vc-a'); await s.tap('vc-c'); await s.tap('vc-b'); // compare A / B / C, keep the straightest (B: the auto value)
    if (r === 0) await s.shot('2-lines-abc');
    { const c = await patternCovered(s.page); expect(c.n, 'STEP 2 pattern on stage').toBeGreaterThan(10); expect(c.hits, 'STEP 2 pattern covered').toBe(0); }
    await s.tap('vc-pick');
  }
  await s.shot('2b-lines-fine');
  await s.tap('vc-ok');
  await s.page.waitForTimeout(500);
  { const c = await patternCovered(s.page); expect(c.n, 'STEP 3 pattern on stage').toBeGreaterThan(4); expect(c).toMatchObject({ hits: 0, crossesFold: false }); }
  await s.shot('3-ground');
  await s.tap('vc-flat');
  for (const side of ['left', 'right']) {
    await expect.poll(() => s.page.evaluate(() => (window as any).__spatial.setup.vcal?.stage), { timeout: 10_000 }).toBe(`sight-${side}`);
    { const c = await patternCovered(s.page); expect(c.n, `STEP 4 ${side} pattern on stage`).toBeGreaterThan(3); expect(c.hits, `STEP 4 ${side} pattern covered`).toBe(0); }
    // the person moves until the line looks straight (true geometry), then taps
    await s.page.waitForFunction((side) => { const v = (window as any).__viewer; return v.key === `sight-${side}` && Math.abs(v.x - v.target) < 0.0005; }, side, { timeout: 30_000 });
    await s.page.waitForTimeout(600); // the filter settles on the new position
    await s.shot(`4-sight-${side}`);
    await s.tap('vc-aligned');
  }
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
  await s.shot('5-done');
  const r = await s.page.evaluate(() => { const w = (window as any).__spatial; const cp = w.app.cal.cameraProfiles[w.app.tracking.identity.role]; return { complete: w.app.cal.setupComplete, confidence: w.setup.visualConfidence(), xGain: cp.xGain, xCorrectionMm: cp.xCorrectionMm, dir: cp.directionConfirmed, vcal: JSON.parse(localStorage.getItem('spatial-hologram.visual-calibration') || 'null'), moves: (window as any).__viewer.moves }; });
  expect(r).toMatchObject({ complete: true, dir: true });
  expect(r.vcal.records).toHaveLength(2);
  expect(JSON.stringify(r.vcal)).not.toMatch(/data:image|landmarks/);
  await s.tap('done-home');
  await expect(s.page.getByTestId('home')).toBeVisible();
  metrics.new = { taps: s.taps(), headMoves: r.moves, seconds: Math.round((Date.now() - t0) / 1000), confidence: r.confidence, fit: r.vcal.fit, xGain: r.xGain, xCorrectionMm: r.xCorrectionMm };
  console.log('[AC-VC-9 new]', JSON.stringify(metrics.new));
  await s.ctx.close();
});

test('realistic faults (viewer IPD 69 mm vs assumed 63, camera 5 mm off its model): STEP 4 measures and corrects them', async () => {
  test.setTimeout(300_000);
  const s = await session('fault');
  await firstSteps(s);
  await installViewer(s.page, { ipdM: 0.069, insetMm: 5 });
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('vcal');
  await s.tap('vc-camera');
  await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
  metrics.faultBefore = await s.page.evaluate(async () => {
    const out: number[] = [];
    for (const x of [-0.08, 0, 0.08]) { (window as any).__viewer.hold = x; await new Promise((r) => setTimeout(r, 2500)); const a = (window as any).__spatial.app; const v = (window as any).__viewer; const e = a.tracking.sample(performance.now(), a.layout).world; out.push(+(Math.hypot(e[0] - v.x, e[1] - v.y, e[2] - v.z) * 1000).toFixed(1)); }
    delete (window as any).__viewer.hold;
    return out;
  });
  await s.tap('vc-next');
  for (let r = 0; r < 3; r++) await s.tap('vc-pick');
  await s.tap('vc-ok');
  await s.tap('vc-flat');
  for (const side of ['left', 'right']) {
    await expect.poll(() => s.page.evaluate(() => (window as any).__spatial.setup.vcal?.stage), { timeout: 10_000 }).toBe(`sight-${side}`);
    await s.page.waitForFunction((side) => { const v = (window as any).__viewer; return v.key === `sight-${side}` && Math.abs(v.x - v.target) < 0.0005; }, side, { timeout: 30_000 });
    await s.page.waitForTimeout(600);
    await s.tap('vc-aligned');
  }
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
  // the tracked eye now follows the true eye at the centre and at the sides (校準完成 released the camera: the
  // measurement restarts it — a test set-up step, not part of the flow)
  await s.page.evaluate(() => (window as any).__spatial.app.setTrackingMode('LIVE CAMERA'));
  await s.page.waitForFunction(() => (window as any).__spatial.app.tracking.stats.status === 'tracking', null, { timeout: 30_000 });
  const before = metrics.faultBefore as number[] | undefined;
  const err = await s.page.evaluate(async () => {
    const out: number[] = [];
    for (const x of [-0.08, 0, 0.08]) { (window as any).__viewer.hold = x; await new Promise((r) => setTimeout(r, 2500)); const a = (window as any).__spatial.app; const v = (window as any).__viewer; const e = a.tracking.sample(performance.now(), a.layout).world; out.push(Math.hypot(e[0] - v.x, e[1] - v.y, e[2] - v.z) * 1000); } // the loop is idle on 校準完成: sample the tracker directly
    return out;
  });
  const fit = await s.page.evaluate(() => ({ fit: JSON.parse(localStorage.getItem('spatial-hologram.visual-calibration') || 'null').fit, ipdMm: (window as any).__spatial.app.cal.ipdMm }));
  metrics.fault = { injected: { viewerIpdMm: 69, cameraOffsetMm: 5 }, ...fit, trackedMinusTrueMmAt_x_m80_0_p80: err.map((e) => +e.toFixed(2)), before };
  console.log('[AC-VC-5 in-app]', JSON.stringify(metrics.fault));
  for (const e of err) expect(e, '3-D eye error after (mm)').toBeLessThanOrEqual(3);
  await s.ctx.close();
});

test('mirrored tracking: STEP 4 detects it and sends the user to the advanced steps (AC-VC-8)', async () => {
  test.setTimeout(240_000);
  const s = await session('mirror');
  await firstSteps(s);
  await installViewer(s.page, { mirror: true });
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('vcal');
  await s.tap('vc-camera');
  await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
  await s.tap('vc-next');
  for (let r = 0; r < 3; r++) await s.tap('vc-pick');
  await s.tap('vc-ok');
  await s.tap('vc-flat');
  for (const side of ['left', 'right']) {
    await expect.poll(() => s.page.evaluate(() => (window as any).__spatial.setup.vcal?.stage), { timeout: 10_000 }).toBe(`sight-${side}`);
    await s.page.waitForFunction((side) => { const v = (window as any).__viewer; return v.key === `sight-${side}` && Math.abs(v.x - v.target) < 0.0005; }, side, { timeout: 30_000 });
    await s.page.waitForTimeout(600);
    await s.tap('vc-aligned');
  }
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('camera');
  const st = await s.page.evaluate(() => ({ mode: (window as any).__spatial.setup.mode, complete: (window as any).__spatial.app.cal.setupComplete, vcal: JSON.parse(localStorage.getItem('spatial-hologram.visual-calibration') || 'null')?.result }));
  expect(st).toEqual({ mode: 'advanced', complete: false, vcal: 'failed' });
  await s.shot('mirror-advanced');
  await s.ctx.close();
});

test('OLD flow (advanced mode) for comparison: taps, head movements, time', async () => {
  test.setTimeout(300_000);
  const s = await session('old');
  const t0 = Date.now();
  await s.page.goto('./');
  await s.page.waitForFunction(() => (window as any).__spatial?.consumer);
  await s.page.evaluate(() => { (window as any).__spatial.setup.mode = 'advanced'; });
  await s.tap('welcome-start');
  await s.tap('choose-duo');
  await s.tap('placement-done');
  await s.tap('side-left');
  if (await s.page.getByTestId('scale-full').isVisible().catch(() => false)) await s.tap('scale-full');
  if (await s.page.getByTestId('angle-115').isVisible().catch(() => false)) await s.tap('angle-115');
  else await s.page.locator('.setup .choice-card.suggest').first().click();
  if ((await step(s.page)) === 'crease') await s.tap('crease-ok');
  await installViewer(s.page);
  await s.tap('enable-camera');
  if (await s.page.getByTestId('side-left').isVisible().catch(() => false)) await s.tap('side-left');
  await s.tap('axis-test', 60_000);
  await expect(s.page.getByTestId('dir-correct')).toBeEnabled({ timeout: 60_000 });
  await s.tap('dir-correct');
  if (await s.page.getByTestId('fold-ok').isVisible({ timeout: 5_000 }).catch(() => false)) await s.tap('fold-ok');
  await s.tap('to-position', 30_000);
  await s.tap('plane-ok');
  await s.tap('plane-consistent', 30_000);
  await expect.poll(() => step(s.page), { timeout: 60_000 }).toBe('done');
  const moves = await s.page.evaluate(() => (window as any).__viewer.moves);
  metrics.old = { taps: s.taps() + 0, headMoves: moves, seconds: Math.round((Date.now() - t0) / 1000) };
  console.log('[AC-VC-9 old]', JSON.stringify(metrics.old));
  await s.ctx.close();
});
