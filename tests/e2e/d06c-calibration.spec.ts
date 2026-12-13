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

/** aim: the person's lateral aim error (m) per STEP 4 target — real people stop short / overshoot (R19) */
async function installViewer(p: Page, fault: { mirror?: boolean; ipdM?: number; insetMm?: number; aim?: Record<string, number>; axisSameSide?: boolean } = {}) {
  await p.evaluate((fault) => {
    const w = (window as any).__spatial;
    const IPD = fault.ipdM ?? 0.063, HFOV = 62, PANEL_W = 110.93, INSET = 6 + (fault.insetMm ?? 0), FROM_FOLD = 18; // the viewer's REAL IPD / the camera's REAL position
    const sim = { x: 0, y: 0.25, z: 0.42, from: 0, target: 0, t0: 0, key: '', log: [] as string[], moves: 0, cStart: 0 };
    (window as any).__viewer = sim;
    const targetFor = (now: number): [string, number] => {
      const s = w.setup;
      if ((sim as any).hold !== undefined) return ['HOLD_TEST', (sim as any).hold];
      if (s.step === 'vcal' && s.vcal && s.vcal.stage.startsWith('sight')) {
        const side = s.vcal.stage.slice(6);
        const t = s.sightFor(side);
        // where the line looks straight for the TRUE eye (true geometry = the app's display layout; no tracking)
        const x = w.vc.straightX(t, sim.y, sim.z, w.app.layout.planes);
        return [s.vcal.stage, (x ?? 0) + (fault.aim?.[side] ?? 0)];
      }
      if (s.axisActive) {
        const st = s.axisStatus?.state ?? 'CENTRE';
        return [st, ({ CENTRE: 0, LEFT: -0.08, RETURN_1: 0, RIGHT: fault.axisSameSide ? -0.08 : 0.08, RETURN_2: 0, VALIDATE: -0.04 } as Record<string, number>)[st] ?? 0];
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
      if ((sim as any).noFace) return { faces: [], matrices: [], inferenceMs: 4 }; // tracking interruption (R26)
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

async function session(name: string, video = false): Promise<{ ctx: BrowserContext; page: Page; tap: (id: string, t?: number) => Promise<void>; tapEl: (loc: ReturnType<Page['locator']>, t?: number) => Promise<void>; taps: () => number; shot: (n: string) => Promise<void> }> {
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
  // §C12 UX-5: EVERY tap of a journey is counted (also the ones found by a locator, not a test id)
  const tapEl = async (loc: ReturnType<Page['locator']>, timeout = 30_000) => {
    await loc.waitFor({ state: 'visible', timeout });
    await loc.scrollIntoViewIfNeeded();
    const b = (await loc.boundingBox())!;
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    n++;
  };
  const shot = async (s: string) => { mkdirSync(EV, { recursive: true }); await page.waitForTimeout(400); await page.screenshot({ path: `${EV}/${name}-${s}.png` }); };
  return { ctx, page, tap, tapEl, taps: () => n, shot };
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
    const ui = [...document.querySelectorAll<HTMLElement>('.vcal-ui .plane-card, .vcal-ui .plane-bar, .vcal-ui .vcal-exits .plane-btn')].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0).map((e) => e.getBoundingClientRect());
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
  else await s.tapEl(s.page.locator('.setup .choice-card.suggest').first());
  if ((await step(s.page)) === 'crease') await s.tap('crease-ok');
}

test.beforeAll(async () => {
  browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
});
test.afterAll(async () => {
  mkdirSync(EV, { recursive: true });
  writeFileSync(`${EV}/flow-metrics-c11.json`, JSON.stringify(metrics, null, 1));
  await browser?.close();
});

const stage = (p: Page) => p.evaluate(() => (window as any).__spatial.setup.vcal?.stage as string | undefined);
/** STEP 4 like a person: wait for the target, move until the line looks straight (true geometry + aim error), tap */
async function alignAll(s: Awaited<ReturnType<typeof session>>, shots = false) {
  for (const side of ['centre', 'left', 'right']) {
    await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe(`sight-${side}`);
    { const c = await patternCovered(s.page); expect(c.n, `STEP 4 ${side} pattern on stage`).toBeGreaterThan(3); expect(c.hits, `STEP 4 ${side} pattern covered`).toBe(0); expect(c.crossesFold).toBe(false); }
    await s.page.waitForFunction((side) => { const v = (window as any).__viewer; return v.key === `sight-${side}` && Math.abs(v.x - v.target) < 0.0005; }, side, { timeout: 30_000 });
    await s.page.waitForTimeout(600); // the filter settles on the new position
    if (shots) await s.shot(`4-sight-${side}`);
    await s.tap('vc-aligned');
  }
}
async function toVcal(s: Awaited<ReturnType<typeof session>>, fault: Parameters<typeof installViewer>[1] = {}) {
  await firstSteps(s);
  await installViewer(s.page, fault);
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('vcal');
  await s.tap('vc-camera');
  await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
}
/** the eye error the app has NOW (stored calibration), at x −80 / 0 / +80 mm — measurement only (restarts the camera
 *  that 校準完成 released; holds the simulated viewer) */
async function eyeError(p: Page) {
  await p.evaluate(() => (window as any).__spatial.app.setTrackingMode('LIVE CAMERA'));
  await p.waitForFunction(() => (window as any).__spatial.app.tracking.stats.status === 'tracking', null, { timeout: 30_000 });
  const out = await p.evaluate(async () => {
    const r: number[] = [];
    for (const x of [-0.08, 0, 0.08]) { (window as any).__viewer.hold = x; await new Promise((res) => setTimeout(res, 2500)); const a = (window as any).__spatial.app; const v = (window as any).__viewer; const e = a.tracking.sample(performance.now(), a.layout).world; r.push(+(Math.hypot(e[0] - v.x, e[1] - v.y, e[2] - v.z) * 1000).toFixed(2)); }
    delete (window as any).__viewer.hold;
    return r;
  });
  return out;
}
const after: Record<string, unknown> = {};

test.describe('AFTER §C11 — R18 / R20 / R21 / R23 / R24 through the real UI (fixed build)', () => {
  test.skip(!!process.env.D06_BEFORE, 'the BEFORE run uses the 5a0ff6b build');
  test.afterAll(() => { mkdirSync(EV, { recursive: true }); writeFileSync(`${EV}/after-c11.json`, JSON.stringify(after, null, 1)); });

  test('R23 + AC-VC-9: first launch, automatic value correct → STEP 1–4 → 校準完成 → Home in ≤ 12 calibration taps', async () => {
    test.setTimeout(300_000);
    const s = await session('c11-new', true);
    const t0 = Date.now();
    await firstSteps(s);
    const setupTaps = s.taps();
    await installViewer(s.page, { aim: { centre: 0.0005, left: 0.001, right: -0.001 } }); // a person: ±1 mm aim error
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('vcal');
    const tCal = Date.now();
    await s.tap('vc-camera');
    await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
    await s.shot('1-natural');
    await s.tap('vc-next');
    { const c = await patternCovered(s.page); expect(c.n, 'STEP 2 pattern on stage').toBeGreaterThan(10); expect(c.hits, 'STEP 2 pattern covered').toBe(0); expect(c.crossesFold).toBe(false); }
    await s.shot('2-lines');
    await s.tap('vc-lines-ok');
    await s.page.waitForTimeout(500);
    { const c = await patternCovered(s.page); expect(c.n, 'STEP 3 pattern on stage').toBeGreaterThan(4); expect(c).toMatchObject({ hits: 0, crossesFold: false }); }
    await s.shot('3-ground');
    await s.tap('vc-flat');
    await alignAll(s, true);
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
    await s.shot('5-done');
    const r = await s.page.evaluate(() => { const w = (window as any).__spatial; const cp = w.app.cal.cameraProfiles[w.app.tracking.identity.role]; return { complete: w.app.cal.setupComplete, confidence: w.setup.visualConfidence(), xCorrectionMm: cp.xCorrectionMm, ipdMm: w.app.cal.ipdMm, dir: cp.directionConfirmed, vcal: JSON.parse(localStorage.getItem('spatial-hologram.visual-calibration') || 'null'), moves: (window as any).__viewer.moves }; });
    expect(r).toMatchObject({ complete: true, dir: true, ipdMm: 63 });
    expect(r.vcal.records).toHaveLength(3);
    expect(r.vcal.records.map((x: { side: string; role: string }) => `${x.side}:${x.role}`)).toEqual(['centre:check', 'left:fit', 'right:fit']);
    expect(JSON.stringify(r.vcal)).not.toMatch(/data:image|landmarks/);
    await s.tap('done-home');
    await expect(s.page.getByTestId('home')).toBeVisible();
    const calTaps = s.taps() - setupTaps;
    after.R23 = { calibrationTaps: calTaps, totalTaps: s.taps(), setupTapsBefore: setupTaps, headMoves: r.moves, secondsSimulatedViewer: Math.round((Date.now() - tCal) / 1000), totalSeconds: Math.round((Date.now() - t0) / 1000), outcome: r.vcal.result, confidence: r.confidence, xCorrectionMm: r.xCorrectionMm, solve: r.vcal.solve };
    console.log('[R23]', JSON.stringify(after.R23));
    expect(calTaps, 'taps from the visual calibration to Home').toBeLessThanOrEqual(12);
    await s.ctx.close();
  });

  test('R18: fresh user, A / B / C rounds — every candidate is a different real projection; ◀ ▶ move it', async () => {
    test.setTimeout(240_000);
    const s = await session('c11-r18');
    await toVcal(s);
    expect((await stored(s.page))?.axisCalibrated ?? false, 'nothing pre-set').toBe(false);
    await s.tap('vc-next');
    await s.tap('vc-compare');
    const rounds = [];
    for (let r = 0; r < 3; r++) {
      const seen = [];
      for (const id of ['vc-a', 'vc-b', 'vc-c']) { await s.tap(id); await s.page.waitForTimeout(700); seen.push(await probe(s.page)); }
      const c = seen[0].cands as number[];
      rounds.push({ round: r, cands: c, xCorrectionMm: seen.map((p) => p.xCorrectionMm), camX_mm: seen.map((p) => +p.camX_mm.toFixed(3)), refShiftAtoC_px: +ptsDiff(seen[0].pts, seen[2].pts).toFixed(3) });
      seen.forEach((p, i) => expect(p.xCorrectionMm, `round ${r} candidate ${i}`).toBeCloseTo(c[i], 2));
      expect(seen[2].camX_mm - seen[0].camX_mm, `round ${r} camera x A→C`).toBeCloseTo(c[2] - c[0], 2);
      expect(ptsDiff(seen[0].pts, seen[2].pts), `round ${r} drawn reference A vs C (px)`).toBeGreaterThanOrEqual(0.5);
      await s.tap('vc-b'); // keep the middle one
      await s.tap('vc-pick');
    }
    const f0 = await probe(s.page);
    await s.tap('vc-right'); await s.page.waitForTimeout(700); const fR = await probe(s.page);
    await s.tap('vc-left'); await s.tap('vc-left'); await s.page.waitForTimeout(700); const fL = await probe(s.page);
    expect(fR.xCorrectionMm - f0.xCorrectionMm).toBeCloseTo(1, 2);
    expect(fL.xCorrectionMm - fR.xCorrectionMm).toBeCloseTo(-2, 2);
    expect(ptsDiff(f0.pts, fR.pts)).toBeGreaterThan(0);
    after.R18 = { rounds, nudge: { start: f0.xCorrectionMm, afterRight: fR.xCorrectionMm, afterLeftLeft: fL.xCorrectionMm, refShiftRight_px: +ptsDiff(f0.pts, fR.pts).toFixed(3) } };
    console.log('[R18 AFTER]', JSON.stringify(after.R18));
    await s.ctx.close();
  });

  test('R20 + R24: first use, the check fails → review screen, nothing calibrated; 用估算值繼續 is labelled an estimate', async () => {
    test.setTimeout(240_000);
    const s = await session('c11-r20');
    await toVcal(s, { aim: { left: 0.03 } }); // the person stops 30 mm away on the left
    await s.tap('vc-next');
    await s.tap('vc-lines-ok');
    await s.tap('vc-flat');
    await alignAll(s);
    await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe('review');
    await s.shot('r20-review');
    const vis = (await probe(s.page)).visible;
    expect(vis).toEqual(expect.arrayContaining(['vc-retry-main', 'vc-advanced', 'vc-estimate', 'vc-cancel']));
    expect(vis).not.toContain('vc-keep');
    const mid = { live: await live(s.page), stored: await stored(s.page) };
    expect(mid.live).toMatchObject({ axisCalibrated: false, directionConfirmed: false, centreCalibrated: false, setupComplete: false });
    expect(mid.stored === null || mid.stored.setupComplete === false, 'nothing stored as complete').toBe(true);
    await s.tap('vc-estimate');
    await expect.poll(() => step(s.page), { timeout: 10_000 }).toBe('done');
    await expect(s.page.getByTestId('done-title')).toHaveText('用估算值繼續（未校準）');
    await expect(s.page.getByTestId('cal-confidence')).toContainText('估算');
    await s.shot('r20-estimate-done');
    const end = { stored: await stored(s.page), record: await s.page.evaluate(() => JSON.parse(localStorage.getItem('spatial-hologram.visual-calibration') || 'null')?.result) };
    expect(end.stored).toMatchObject({ axisCalibrated: false, directionConfirmed: false, centreCalibrated: false, setupComplete: false });
    expect(end.record).toBe('estimated');
    await s.tap('done-home');
    await expect(s.page.getByTestId('home-cal-status')).not.toContainText('已校準');
    after.R20 = { review: mid, afterEstimate: end, reviewButtons: vis, homeStatus: await s.page.getByTestId('home-cal-status').textContent() };
    console.log('[R20 AFTER]', JSON.stringify(after.R20));
    await s.ctx.close();
  });

  test('R21 + R24: a valid 4 mm setting survives reload / 取消 / a failed run; success replaces it and survives reload', async () => {
    test.setTimeout(400_000);
    const s = await session('c11-r21');
    await toVcal(s);
    await s.tap('vc-next'); await s.tap('vc-lines-ok'); await s.tap('vc-flat');
    await alignAll(s);
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
    // MEASUREMENT SET-UP (labelled): the completed calibration's lateral correction is set to 4 mm = "a valid 4 mm setting"
    await s.page.evaluate(() => { const a = (window as any).__spatial.app; a.calibration.updateCamera(a.tracking.identity.role, { xCorrectionMm: 4 }, false); });
    const role = (await stored(s.page))!.role as string; // the camera the calibration belongs to (the fake device)
    const valid = await stored(s.page, role);
    expect(valid).toMatchObject({ xCorrectionMm: 4, axisCalibrated: true, directionConfirmed: true, centreCalibrated: true, setupComplete: true });
    await s.tap('done-home');
    const recal = async () => { await s.tap('home-settings'); await s.tap('set-recalibrate'); await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('vcal'); };
    // (a) reload in the middle
    await recal();
    const atStart = await stored(s.page, role);
    if (await s.page.getByTestId('vc-camera').isVisible()) await s.tap('vc-camera');
    await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
    await s.tap('vc-next'); await s.tap('vc-compare'); await s.tap('vc-c'); // a candidate is showing (draft 4 + 6 mm)
    const draftLive = await live(s.page, role);
    await s.page.reload();
    await s.page.waitForFunction(() => (window as any).__spatial?.consumer);
    const afterReload = await live(s.page, role);
    expect(atStart).toMatchObject({ xCorrectionMm: 4, axisCalibrated: true });
    expect(draftLive.xCorrectionMm).toBeCloseTo(10, 2);
    expect(afterReload).toMatchObject({ xCorrectionMm: 4, axisCalibrated: true, directionConfirmed: true, centreCalibrated: true, setupComplete: true });
    // (b) 取消 / 返回 from every stage
    await installViewer(s.page);
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('home');
    await recal();
    if (await s.page.getByTestId('vc-camera').isVisible()) await s.tap('vc-camera');
    await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
    const exits: Record<string, string[]> = { natural: (await probe(s.page)).visible as string[] };
    await s.tap('vc-next'); exits.lines = (await probe(s.page)).visible as string[];
    await s.tap('vc-lines-ok'); exits.ground = (await probe(s.page)).visible as string[];
    await s.tap('vc-dip'); // the hinge changes inside the draft
    await s.tap('vc-flat');
    await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe('sight-centre');
    exits.sight = (await probe(s.page)).visible as string[];
    await s.tap('vc-back'); expect(await stage(s.page)).toBe('ground');
    await s.tap('vc-back'); expect(await stage(s.page)).toBe('lines');
    await s.tap('vc-lines-ok'); await s.tap('vc-flat');
    await s.shot('r24-sight-exits');
    await s.tap('vc-cancel');
    await expect.poll(() => step(s.page), { timeout: 10_000 }).toBe('home');
    const afterCancel = { live: await live(s.page, role), stored: await stored(s.page, role) };
    expect(afterCancel.live).toMatchObject({ xCorrectionMm: 4, axisCalibrated: true, setupComplete: true });
    expect(afterCancel.stored).toMatchObject({ xCorrectionMm: 4, axisCalibrated: true });
    for (const st of ['lines', 'ground', 'sight']) expect(exits[st], `${st} exits`).toEqual(expect.arrayContaining(['vc-back', 'vc-cancel']));
    expect(exits.natural).toContain('vc-cancel');
    expect(exits.sight).not.toContain('vc-estimate'); // a valid setting exists: no estimate continuation
    // (c) a failed run, keep
    await s.page.evaluate(() => { (window as any).__viewer.key = ''; });
    await installViewer(s.page, { aim: { left: 0.03 } });
    await recal();
    if (await s.page.getByTestId('vc-camera').isVisible()) await s.tap('vc-camera');
    await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
    await s.tap('vc-next'); await s.tap('vc-lines-ok'); await s.tap('vc-flat');
    await alignAll(s);
    await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe('review');
    await s.shot('r21-review-keep');
    await s.tap('vc-keep');
    await expect.poll(() => step(s.page), { timeout: 10_000 }).toBe('home');
    const afterFail = await stored(s.page, role);
    expect(afterFail).toMatchObject({ xCorrectionMm: 4, axisCalibrated: true, directionConfirmed: true, centreCalibrated: true, setupComplete: true });
    // (d) success: the true correction is 0, the stored 4 mm is wrong by 4 mm → STEP 4 measures it and replaces it
    await installViewer(s.page);
    await recal();
    if (await s.page.getByTestId('vc-camera').isVisible()) await s.tap('vc-camera');
    await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
    await s.tap('vc-next'); await s.tap('vc-lines-ok'); await s.tap('vc-flat');
    await alignAll(s);
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
    const success = await stored(s.page, role);
    await s.page.reload();
    await s.page.waitForFunction(() => (window as any).__spatial?.consumer);
    const successReload = await live(s.page, role);
    expect(Math.abs(successReload.xCorrectionMm), 'the measured correction replaces the wrong 4 mm').toBeLessThan(1.5);
    expect(successReload).toMatchObject({ axisCalibrated: true, directionConfirmed: true, setupComplete: true });
    after.R21 = { valid, storedAtRecalibrationStart: atStart, draftWhileShowingC: draftLive, afterReload, afterCancel, afterFailedRunKeep: afterFail, success, successAfterReload: successReload };
    after.R24 = { visibleButtonsPerStage: exits };
    console.log('[R21 AFTER]', JSON.stringify(after.R21));
    console.log('[R24 AFTER]', JSON.stringify(after.R24));
    await s.ctx.close();
  });

  test('R19 in-app: camera 5 mm off its model, a person aims ±1 mm → corrected; distance shown as an estimate', async () => {
    test.setTimeout(300_000);
    const s = await session('c11-fault');
    await toVcal(s, { insetMm: 5, aim: { centre: 0.0005, left: 0.001, right: -0.001 } });
    const beforeErr = await eyeError(s.page);
    await s.tap('vc-next'); await s.tap('vc-lines-ok'); await s.tap('vc-flat');
    await alignAll(s);
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
    await expect(s.page.getByTestId('cal-distance')).toContainText('估算');
    const rec = await s.page.evaluate(() => JSON.parse(localStorage.getItem('spatial-hologram.visual-calibration') || 'null'));
    const afterErr = await eyeError(s.page);
    after.R19inApp = { injected: { cameraOffsetMm: 5, aimMm: { centre: 0.5, left: 1, right: -1 } }, result: rec.result, solve: rec.solve, errBeforeMm: beforeErr, errAfterMm: afterErr };
    console.log('[R19 in-app]', JSON.stringify(after.R19inApp));
    afterErr.forEach((e, i) => expect(e, `view ${i}`).toBeLessThanOrEqual(beforeErr[i] + 1));
    expect(afterErr[1], 'centre').toBeLessThanOrEqual(3);
    await s.ctx.close();
  });

  test('AC-VC-8: mirrored tracking → STEP 4 detects it → advanced steps; nothing stored', async () => {
    test.setTimeout(240_000);
    const s = await session('c11-mirror');
    await toVcal(s, { mirror: true });
    await s.tap('vc-next'); await s.tap('vc-lines-ok'); await s.tap('vc-flat');
    await alignAll(s);
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('camera');
    const st = await s.page.evaluate(() => ({ mode: (window as any).__spatial.setup.mode, complete: (window as any).__spatial.app.cal.setupComplete, vcal: JSON.parse(localStorage.getItem('spatial-hologram.visual-calibration') || 'null')?.result }));
    expect(st).toEqual({ mode: 'advanced', complete: false, vcal: 'failed' });
    expect((await stored(s.page))?.setupComplete ?? false).toBe(false);
    await s.shot('mirror-advanced');
    await s.ctx.close();
  });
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
  else await s.tapEl(s.page.locator('.setup .choice-card.suggest').first());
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

// ---- C11 review findings: probes shared by the BEFORE reproduction (5a0ff6b UI) and the AFTER tests ----------
/** what STEP 2 actually renders: the candidate list, the stored correction, the camera x the layout uses and the
 *  reference points as projected for the CURRENT render eye (CSS px) */
async function probe(page: Page) {
  return page.evaluate(() => {
    const w = (window as any).__spatial;
    const a = w.app;
    const cp = a.cal.cameraProfiles[a.tracking.identity.role];
    const E = a.eye;
    const sub = (x: number[], y: number[]) => [x[0] - y[0], x[1] - y[1], x[2] - y[2]];
    const dot = (x: number[], y: number[]) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
    const cross = (x: number[], y: number[]) => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    const pts = a.scenes.proof.planeRefPoints.map((P: number[]) => { const d = sub(P, E); for (const q of a.layout.planes) { const u = sub(q.plane.pb, q.plane.pa), v = sub(q.plane.pc, q.plane.pa), n = cross(u, v); const den = dot(n, d); if (Math.abs(den) < 1e-12) continue; const t = dot(n, sub(q.plane.pa, E)) / den; if (t <= 0) continue; const X = [E[0] + d[0] * t, E[1] + d[1] * t, E[2] + d[2] * t]; const ww = sub(X, q.plane.pa); const su = dot(ww, u) / dot(u, u), sv = dot(ww, v) / dot(v, v); if (su < -0.01 || su > 1.01 || sv < -0.01 || sv > 1.01) continue; return [q.rect.x + su * q.rect.w, q.rect.y + (1 - sv) * q.rect.h]; } return null; });
    const visible = [...document.querySelectorAll<HTMLElement>('.vcal-ui [data-testid]')].filter((e) => !e.hidden && e.tagName === 'BUTTON').map((e) => e.dataset.testid);
    return { stage: w.setup.vcal?.stage, round: w.setup.vcal?.round, cands: w.setup.vcal?.cands, showing: w.setup.vcal?.showing, xCorrectionMm: cp.xCorrectionMm, axisVersion: cp.axisVersion, camX_mm: a.layout.camera.position[0] * 1000, pts, visible };
  });
}
const ptsDiff = (a: (number[] | null)[], b: (number[] | null)[]) => Math.max(0, ...a.map((p, i) => (p && b[i] ? Math.hypot(p[0] - b[i]![0], p[1] - b[i]![1]) : 0)));
const stored = (p: Page, r?: string) => p.evaluate((r) => { const role = r ?? (window as any).__spatial?.app?.tracking.identity.role ?? 'inner'; const c = JSON.parse(localStorage.getItem('spatial-hologram.calibration') || 'null'); const cp = c?.cameraProfiles?.[role]; return c && { role, xCorrectionMm: cp.xCorrectionMm, axisCalibrated: cp.axisCalibrated, directionConfirmed: cp.directionConfirmed, centreCalibrated: cp.centreCalibrated, axisVersion: cp.axisVersion, setupComplete: c.setupComplete, ipdMm: c.ipdMm }; }, r);
const live = (p: Page, r?: string) => p.evaluate((r) => { const a = (window as any).__spatial.app; const cp = a.cal.cameraProfiles[r ?? a.tracking.identity.role]; return { xCorrectionMm: cp.xCorrectionMm, axisCalibrated: cp.axisCalibrated, directionConfirmed: cp.directionConfirmed, centreCalibrated: cp.centreCalibrated, setupComplete: a.cal.setupComplete, ipdMm: a.cal.ipdMm }; }, r);
const before: Record<string, unknown> = {};

test.describe('BEFORE — reproduce R18 / R20 / R21 / R24 on the unmodified 5a0ff6b UI (D06_BEFORE=1)', () => {
  test.skip(!process.env.D06_BEFORE, 'reproduction against the 5a0ff6b build only');
  test.afterAll(() => { mkdirSync(EV, { recursive: true }); writeFileSync(`${EV}/before-repro.json`, JSON.stringify(before, null, 1)); });

  test('R18 + R24: fresh user — do A / B / C and ◀ ▶ change what is drawn? which exits exist?', async () => {
    test.setTimeout(240_000);
    const s = await session('before-r18');
    await firstSteps(s);
    await installViewer(s.page);
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('vcal');
    const exits: Record<string, unknown> = { natural: (await probe(s.page)).visible };
    await s.tap('vc-camera');
    await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
    await s.tap('vc-next');
    const rounds = [];
    for (let r = 0; r < 3; r++) {
      const seen = [];
      for (const id of ['vc-a', 'vc-b', 'vc-c']) { await s.tap(id); await s.page.waitForTimeout(300); seen.push(await probe(s.page)); }
      rounds.push({ round: r, cands: seen[0].cands, xCorrectionMm: seen.map((p) => p.xCorrectionMm), camX_mm: seen.map((p) => +p.camX_mm.toFixed(3)), axisVersion: seen[0].axisVersion, refShiftAtoC_px: +ptsDiff(seen[0].pts, seen[2].pts).toFixed(3) });
      if (r === 0) exits.lines = seen[0].visible;
      await s.tap('vc-pick');
    }
    const f0 = await probe(s.page);
    await s.tap('vc-right'); await s.page.waitForTimeout(300); const fR = await probe(s.page);
    await s.tap('vc-left'); await s.tap('vc-left'); await s.page.waitForTimeout(300); const fL = await probe(s.page);
    exits.fine = f0.visible;
    await s.tap('vc-ok');
    exits.ground = (await probe(s.page)).visible;
    await s.tap('vc-flat');
    await expect.poll(() => s.page.evaluate(() => (window as any).__spatial.setup.vcal?.stage), { timeout: 10_000 }).toBe('sight-left');
    exits.sight = (await probe(s.page)).visible;
    before.R18 = { rounds, nudge: { start: f0.xCorrectionMm, afterRight: fR.xCorrectionMm, afterLeftLeft: fL.xCorrectionMm, refShiftRight_px: +ptsDiff(f0.pts, fR.pts).toFixed(3) } };
    before.R24 = { visibleButtonsPerStage: exits };
    console.log('[BEFORE R18]', JSON.stringify(before.R18));
    console.log('[BEFORE R24]', JSON.stringify(before.R24));
    await s.ctx.close();
  });

  test('R20: first use, an unreliable STEP 4 result ("kept") — what is stored?', async () => {
    test.setTimeout(240_000);
    const s = await session('before-r20');
    await firstSteps(s);
    await installViewer(s.page, { aim: { left: 0.03 } }); // the person stops 30 mm away from the straight-line position on the left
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
    await expect.poll(() => step(s.page), { timeout: 30_000 }).not.toBe('vcal');
    const rec = await s.page.evaluate(() => JSON.parse(localStorage.getItem('spatial-hologram.visual-calibration') || 'null'));
    before.R20 = { step: await step(s.page), result: rec?.result, confidence: rec?.confidence, fit: rec?.fit, stored: await stored(s.page) };
    console.log('[BEFORE R20]', JSON.stringify(before.R20));
    await s.ctx.close();
  });

  test('R21: a valid 4 mm setting, then 重新校準 → reload in the middle', async () => {
    test.setTimeout(300_000);
    const s = await session('before-r21');
    await firstSteps(s);
    await installViewer(s.page);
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
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
    // MEASUREMENT SET-UP (labelled): the completed calibration's lateral correction is set to 4 mm = "a valid 4 mm setting"
    await s.page.evaluate(() => { const a = (window as any).__spatial.app; a.calibration.updateCamera(a.tracking.identity.role, { xCorrectionMm: 4 }, false); });
    const valid = await stored(s.page);
    await s.tap('done-home');
    await s.tap('home-settings');
    await s.tap('set-recalibrate');
    await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('vcal');
    const atStart = await stored(s.page);
    await s.page.reload();
    await s.page.waitForFunction(() => (window as any).__spatial?.consumer);
    before.R21 = { valid, storedAtRecalibrationStart: atStart, afterReload: await live(s.page) };
    console.log('[BEFORE R21]', JSON.stringify(before.R21));
    await s.ctx.close();
  });
});

// ---- §C12 review findings R25 – R27 (real UI, simulated viewer, local GPU) ------------------------------------------
// The same spec runs on the 88fad57 build (C12_PHASE=before: the observations are recorded first, then the AFTER
// assertions fail) and on the fixed build (C12_PHASE=after).
const C12 = process.env.C12_PHASE ?? 'after';
const c12: Record<string, unknown> = {};
const profs = (p: Page) => p.evaluate(() => {
  const a = (window as any).__spatial.app;
  const pick = (cp: any) => cp && { x: +cp.xCorrectionMm.toFixed(3), valid: !!(cp.axisCalibrated && cp.directionConfirmed && cp.centreCalibrated) };
  const c = JSON.parse(localStorage.getItem('spatial-hologram.calibration') || 'null');
  return { role: a.tracking.identity.role as string, live: { inner: pick(a.cal.cameraProfiles.inner), outer: pick(a.cal.cameraProfiles.outer), other: pick(a.cal.cameraProfiles.other) }, stored: c && { inner: pick(c.cameraProfiles.inner), outer: pick(c.cameraProfiles.outer), other: pick(c.cameraProfiles.other), setupComplete: c.setupComplete as boolean } };
});
const vcalInfo = (p: Page) => p.evaluate(() => { const w = (window as any).__spatial; const v = w.setup.vcal; return { step: w.setup.step as string, stage: v?.stage as string | undefined, note: v?.note as string | undefined, records: (v?.records ?? []).map((r: any) => ({ side: r.side, role: r.session?.role ?? null, stream: r.session?.stream ?? null, epoch: r.session?.epoch ?? null })), resets: v?.resets ?? null }; });
const vcalRecord = (p: Page) => p.evaluate(() => JSON.parse(localStorage.getItem('spatial-hologram.visual-calibration') || 'null'));
/** D07 R36: the STORED record keeps no session (deviceId / stream); the run's per-alignment binding is read from the
 *  run in memory (setup.vcal stays readable on 校準完成) — the R26 assertions are unchanged */
const runRecords = async (p: Page) => (await vcalInfo(p)).records.map((r) => ({ side: r.side, session: r.role === null ? null : { role: r.role, stream: r.stream, epoch: r.epoch } }));
/** one STEP 4 target like a person (wait for it, move until straight, hold, tap) */
async function alignOne(s: Awaited<ReturnType<typeof session>>, side: string) {
  await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe(`sight-${side}`);
  await s.page.waitForFunction((side) => { const v = (window as any).__viewer; return v.key === `sight-${side}` && Math.abs(v.x - v.target) < 0.0005; }, side, { timeout: 30_000 });
  await s.page.waitForTimeout(600);
  await s.tap('vc-aligned');
}
/** first launch → quick calibration completed (a VALID setting for the fake camera) */
async function firstRun(s: Awaited<ReturnType<typeof session>>) {
  await toVcal(s);
  await s.tap('vc-next'); await s.tap('vc-lines-ok'); await s.tap('vc-flat');
  await alignAll(s);
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('done');
}
/** MEASUREMENT SET-UP (labelled): the fake camera is assigned to `inner`, a second (simulated) device id to `outer`;
 *  inner / outer get the just-measured valid profile with the given lateral correction, or stay fresh (null) */
const assignProfiles = (p: Page, spec: { inner: number; outer: number | null }) => p.evaluate((spec) => {
  const a = (window as any).__spatial.app;
  const id = a.tracking.camera.settings?.deviceId ?? a.tracking.identity.deviceId; // the real fake device (its id changes per page load)
  const cps = a.cal.cameraProfiles;
  const valid = cps[a.tracking.identity.role];
  a.calibration.update({
    cameraAssignments: { ...a.cal.cameraAssignments, 'dev-inner-sim': { role: 'inner', label: 'simulated inner camera (test)' }, 'dev-outer-sim': { role: 'outer', label: 'simulated outer camera (test)' } },
    cameraProfiles: { ...cps, inner: { ...valid, xCorrectionMm: spec.inner }, outer: spec.outer === null ? cps.outer : { ...valid, xCorrectionMm: spec.outer } },
  });
  return { deviceId: id, role: a.tracking.identity.role };
}, spec);
/** SENSOR SEAM (labelled): the browser reports the camera as device `dev-<to>-sim` (Chromium's fake device gets a new
 *  id on every page load, so the test pins one). Live → the app's real devicechange re-check path; not live → the id
 *  the next camera start reads. */
const switchCamera = (p: Page, to: 'outer' | 'inner') => p.evaluate((to) => {
  const t = (window as any).__spatial.app.tracking;
  const cam = t.camera;
  cam.__realRead ??= cam.readSettings.bind(cam);
  const id = `dev-${to}-sim`;
  cam.readSettings = () => { const prev = cam.settings?.deviceId ?? null; const r = cam.__realRead(); if (!cam.settings) return r; cam.settings = { ...cam.settings, deviceId: id }; return prev !== null && prev !== id; };
  if (cam.state === 'active') t.recheckCamera('device list changed (test: simulated camera switch)');
  return t.identity.role as string;
}, to);
async function recalNormal(s: Awaited<ReturnType<typeof session>>) {
  await s.tap('home-settings'); await s.tap('set-recalibrate');
  await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('vcal');
  if (await s.page.getByTestId('vc-camera').isVisible()) await s.tap('vc-camera');
  await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
}
async function reloadHome(p: Page) {
  await p.reload();
  await p.waitForFunction(() => (window as any).__spatial?.consumer);
}

test.describe(`§C12 R25 – R27 through the real UI (${C12})`, () => {
  test.skip(!!process.env.D06_BEFORE, 'the 5a0ff6b BEFORE run is a different build');
  test.afterAll(() => { mkdirSync(EV, { recursive: true }); writeFileSync(`${EV}/c12-${C12}${process.env.C12_TAG ? `-${process.env.C12_TAG}` : ''}.json`, JSON.stringify(c12, null, 1)); });

  test('R25f: a wrong left / right alignment never completes and keeps the valid setting; rapid taps do not complete STEP 4', async () => {
    test.setTimeout(400_000);
    const t0 = Date.now();
    const s = await session(`c12-r25-${C12}`);
    await firstRun(s);
    const valid = await profs(s.page);
    const stored0 = await s.page.evaluate(() => localStorage.getItem('spatial-hologram.calibration'));
    await s.tap('done-home');
    // (1) the person barely moves: stops 5 mm left / right of the centre instead of at the left / right targets
    // D08 §2.3 (docs/DIRECTIVE_08_SPEC.md): this is now stopped AT the left target — 「已經係直線」 stays disabled (status
    // `move`) instead of being recorded and rejected after the right target; the person leaves with 取消
    const resultBefore = (await vcalRecord(s.page))?.result ?? null;
    await installViewer(s.page, { aim: { left: 0.075, right: -0.075 } });
    await recalNormal(s);
    await s.tap('vc-next'); await s.tap('vc-lines-ok'); await s.tap('vc-flat');
    await alignOne(s, 'centre');
    await expect.poll(() => stage(s.page), { timeout: 15_000 }).toBe('sight-left');
    await s.page.waitForFunction(() => { const v = (window as any).__viewer; return v.key === 'sight-left' && Math.abs(v.x - v.target) < 0.0005; }, null, { timeout: 30_000 });
    await s.page.waitForTimeout(3000);
    const blocked = { enabled: await s.page.getByTestId('vc-aligned').isEnabled(), kind: await s.page.getByTestId('vcal-hold').getAttribute('data-kind'), text: await s.page.getByTestId('vcal-hold').textContent() };
    { const b = (await s.page.getByTestId('vc-aligned').boundingBox())!; await s.page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); } // a tap anyway: nothing
    await s.page.waitForTimeout(500);
    const wrong = { ...(await vcalInfo(s.page)), blocked, record: (await vcalRecord(s.page))?.solve ?? null, result: (await vcalRecord(s.page))?.result, confidence: await s.page.evaluate(() => (window as any).__spatial.setup.visualConfidence()), profiles: await profs(s.page) };
    await s.tap('vc-cancel');
    await reloadHome(s.page);
    const afterReload = await profs(s.page);
    const storedSame = (await s.page.evaluate(() => localStorage.getItem('spatial-hologram.calibration'))) === stored0;
    // (2) rapid taps: three taps on 「已經係直線」 the moment the centre target appears (D08 R51: at its place, whatever its
    // state — the button is enabled only once a real sample would be recorded)
    await installViewer(s.page);
    await recalNormal(s);
    await s.tap('vc-next'); await s.tap('vc-lines-ok'); await s.tap('vc-flat');
    await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe('sight-centre');
    { const b = (await s.page.getByTestId('vc-aligned').boundingBox())!; for (let i = 0; i < 3; i++) await s.page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); }
    await s.page.waitForTimeout(500);
    const rapid = await vcalInfo(s.page);
    c12.R25f = { validBefore: valid, wrongAlignment: wrong, afterReload, calibrationKeyByteIdentical: storedSame, diagnosticRecordWritten: wrong.result ?? null, rapidTaps: rapid, seconds: Math.round((Date.now() - t0) / 1000) };
    console.log('[C12 R25f]', JSON.stringify(c12.R25f));
    await s.ctx.close();
    expect(wrong.step).toBe('vcal');
    // D08: blocked at the left target (was: recorded, then rejected on the review screen) — nothing recorded beyond the centre
    expect(wrong.stage).toBe('sight-left');
    expect(blocked).toMatchObject({ enabled: false, kind: 'move' });
    expect(wrong.records.map((r) => r.side)).toEqual(['centre']);
    expect(wrong.result, 'no solve ran: the stored diagnostic record is the previous run\'s').toBe(resultBefore);
    expect(afterReload.stored).toEqual(valid.stored);
    expect(storedSame, 'calibration profile key unchanged (the diagnostic record is a separate key)').toBe(true);
    expect(rapid.step).toBe('vcal');
    expect(rapid.stage, 'rapid taps do not move past the centre target').toBe('sight-centre');
    expect(rapid.records).toHaveLength(0);
  });

  test('R26 same camera: STEP 2 tweaks, a geometry change, a stream restart and a tracking loss — never mixed', async () => {
    test.setTimeout(400_000);
    const t0 = Date.now();
    const s = await session(`c12-r26-same-${C12}`);
    await toVcal(s);
    await s.tap('vc-next');
    // normal STEP 2 tweaks (the flow's own draft writes) must not reset anything later
    await s.tap('vc-compare'); await s.tap('vc-c'); await s.tap('vc-b'); await s.tap('vc-pick'); await s.tap('vc-pick'); await s.tap('vc-pick');
    await s.tap('vc-right'); await s.tap('vc-left'); await s.tap('vc-ok');
    await s.tap('vc-flat');
    await alignOne(s, 'centre'); await alignOne(s, 'left');
    const obs: Record<string, unknown> = { afterTweaks: await vcalInfo(s.page) };
    // (a) projection geometry changes before the finish (hinge +8° → targets move ≈ 2.5 mm)
    await s.page.evaluate(() => { const a = (window as any).__spatial.app; a.calibration.update({ hingeAngleDeg: a.cal.hingeAngleDeg + 8, manualAngleSet: true, hingeMode: 'manual' }); });
    await s.page.waitForTimeout(800);
    obs.geometry = await vcalInfo(s.page);
    if ((obs.geometry as { stage: string }).stage === 'sight-centre') { await alignOne(s, 'centre'); await alignOne(s, 'left'); }
    // (b) the same camera's stream restarts
    await s.page.evaluate(() => (window as any).__spatial.app.tracking.startCamera());
    await s.page.waitForFunction(() => (window as any).__spatial.app.tracking.stats.status === 'tracking', null, { timeout: 30_000 });
    await s.page.waitForTimeout(500);
    obs.stream = await vcalInfo(s.page);
    if ((obs.stream as { stage: string }).stage === 'sight-centre') { await alignOne(s, 'centre'); await alignOne(s, 'left'); }
    // (c) tracking lost between the left and the right target; a tap while lost is refused
    await expect.poll(() => stage(s.page), { timeout: 10_000 }).toBe('sight-right');
    await s.page.evaluate(() => { (window as any).__viewer.noFace = true; });
    await s.page.waitForFunction(() => (window as any).__spatial.app.tracking.stats.status !== 'tracking', null, { timeout: 10_000 });
    await s.page.waitForTimeout(1000);
    obs.tapWhileLost = { ...(await vcalInfo(s.page)), alignedButtonDisabled: await s.page.getByTestId('vc-aligned').isDisabled() };
    await s.page.evaluate(() => { (window as any).__viewer.noFace = false; });
    await s.page.waitForFunction(() => (window as any).__spatial.app.tracking.stats.status === 'tracking', null, { timeout: 30_000 });
    if ((await vcalInfo(s.page)).stage === 'sight-right') await alignOne(s, 'right');
    await expect.poll(() => step(s.page), { timeout: 30_000 }).not.toBe('vcal');
    const end = await vcalRecord(s.page);
    obs.finish = { step: await step(s.page), result: end?.result, records: await runRecords(s.page), resets: end?.resets ?? null, seconds: Math.round((Date.now() - t0) / 1000) };
    c12.R26same = obs;
    console.log('[C12 R26 same camera]', JSON.stringify(obs));
    await s.ctx.close();
    expect((obs.afterTweaks as { records: unknown[] }).records).toHaveLength(2);
    expect((obs.geometry as { stage: string; records: unknown[] }).stage).toBe('sight-centre');
    expect((obs.geometry as { records: unknown[] }).records).toHaveLength(0);
    expect((obs.stream as { stage: string; records: unknown[] }).stage).toBe('sight-centre');
    expect((obs.stream as { records: unknown[] }).records).toHaveLength(0);
    expect((obs.tapWhileLost as { stage: string }).stage).toBe('sight-right');
    expect((obs.tapWhileLost as { alignedButtonDisabled: boolean }).alignedButtonDisabled, 'no alignment can be confirmed while tracking is lost').toBe(true);
    expect((obs.tapWhileLost as { records: unknown[] }).records, 'centre + left kept (same camera / stream / epoch / geometry)').toHaveLength(2);
    const fin = obs.finish as { step: string; records: { session: { role: string; stream: number; epoch: number } }[]; resets: string[] };
    expect(fin.step).toBe('done');
    expect(fin.records).toHaveLength(3);
    expect(new Set(fin.records.map((r) => JSON.stringify(r.session))).size, 'all three alignments from ONE binding').toBe(1);
    expect(fin.resets).toEqual(['geometry', 'stream']);
  });

  test('R26 camera switch during STEP 4: inner → outer and outer → inner — no mixed samples, no other profile written', async () => {
    test.setTimeout(500_000);
    const t0 = Date.now();
    const s = await session(`c12-r26-switch-${C12}`);
    await firstRun(s);
    const set = await assignProfiles(s.page, { inner: 0, outer: null }); // inner valid, outer never calibrated
    const committed = (await profs(s.page)).stored;
    await s.tap('done-home');
    await installViewer(s.page);
    await switchCamera(s.page, 'inner'); // the next camera start is the (simulated) inner camera
    // (1) inner → outer between the left and the right target
    await recalNormal(s);
    (set as any).roleWhenLive = (await profs(s.page)).role;
    expect((set as any).roleWhenLive, 'the fake camera is the assigned inner camera').toBe('inner');
    await s.tap('vc-next'); await s.tap('vc-lines-ok'); await s.tap('vc-flat');
    await alignOne(s, 'centre'); await alignOne(s, 'left');
    const roleNow = await switchCamera(s.page, 'outer');
    await s.page.waitForTimeout(800);
    const sw1: Record<string, unknown> = { roleNow, at: await vcalInfo(s.page), profiles: await profs(s.page) };
    if ((sw1.at as { stage: string }).stage === 'sight-right') { // 88fad57: the run just continues on the other camera
      await alignOne(s, 'right');
      await expect.poll(() => step(s.page), { timeout: 30_000 }).not.toBe('vcal');
      const rec = await vcalRecord(s.page);
      sw1.finish = { step: await step(s.page), result: rec?.result, confidence: rec?.confidence, records: await runRecords(s.page), profiles: await profs(s.page) };
    } else await s.tap('vc-cancel');
    await reloadHome(s.page);
    sw1.afterReload = await profs(s.page);
    // (2) outer → inner: the run starts on the (simulated) outer camera, the inner camera returns before the finish
    await installViewer(s.page);
    await switchCamera(s.page, 'outer');
    await recalNormal(s);
    (sw1 as any).roleAtSecondRun = (await profs(s.page)).role;
    await expect(s.page.getByTestId('vc-next')).toBeEnabled({ timeout: 60_000 });
    await s.tap('vc-next'); await s.tap('vc-lines-ok'); await s.tap('vc-flat');
    await alignOne(s, 'centre'); await alignOne(s, 'left');
    const back = await switchCamera(s.page, 'inner');
    await s.page.waitForTimeout(800);
    const sw2: Record<string, unknown> = { roleNow: back, at: await vcalInfo(s.page), profiles: await profs(s.page) };
    if ((sw2.at as { stage: string }).stage === 'sight-right') await alignOne(s, 'right');
    else { await s.tap('vc-lines-ok'); await s.tap('vc-flat'); await alignAll(s); }
    await expect.poll(() => step(s.page), { timeout: 30_000 }).not.toBe('vcal');
    const rec2 = await vcalRecord(s.page);
    sw2.finish = { step: await step(s.page), result: rec2?.result, records: await runRecords(s.page), profiles: await profs(s.page) };
    await reloadHome(s.page);
    sw2.afterReload = await profs(s.page);
    c12.R26switch = { setUp: set, committed, innerToOuter: sw1, outerToInner: sw2, seconds: Math.round((Date.now() - t0) / 1000) };
    console.log('[C12 R26 switch]', JSON.stringify(c12.R26switch));
    await s.ctx.close();
    // inner → outer: back to STEP 2 for the new camera, nothing of the old samples kept, nothing stored
    expect(sw1.at).toMatchObject({ stage: 'lines', records: [] });
    expect((sw1.at as { note: string }).note).toContain('轉咗鏡頭');
    expect((sw1.profiles as any).live.inner, 'the previous camera is back at its stored value').toEqual(committed.inner);
    expect((sw1.profiles as any).live.outer.valid).toBe(false);
    expect((sw1.afterReload as any).stored).toEqual(committed);
    // outer → inner: restarted on inner, completed on inner only; the outer profile is unchanged after reload
    expect(sw2.at).toMatchObject({ stage: 'lines', records: [] });
    expect((sw2.profiles as any).live.outer).toEqual(committed.outer);
    const f2 = sw2.finish as { step: string; records: { session: { role: string } }[] };
    expect(f2.step).toBe('done');
    expect(f2.records.map((r) => r.session.role)).toEqual(['inner', 'inner', 'inner']);
    expect((sw2.afterReload as any).stored.outer).toEqual(committed.outer);
    expect((sw2.afterReload as any).stored.inner.valid).toBe(true);
  });

  test('R27: advanced recalibration of inner — cancel / failure / reload / success never change the outer profile', async () => {
    test.setTimeout(600_000);
    const t0 = Date.now();
    const s = await session(`c12-r27-${C12}`);
    await firstRun(s);
    await assignProfiles(s.page, { inner: 4, outer: 9 });
    const committed = (await profs(s.page)).stored;
    await s.tap('done-home');
    const advRecal = async () => { await switchCamera(s.page, 'inner'); await s.tap('home-settings'); await s.tap('set-advanced'); await expect.poll(() => step(s.page), { timeout: 30_000 }).toBe('camera'); };
    const camOn = async () => { if (await s.page.getByTestId('enable-camera').isVisible().catch(() => false)) await s.tap('enable-camera'); if (await s.page.getByTestId('side-left').isVisible().catch(() => false)) await s.tap('side-left'); };
    const out: Record<string, unknown> = { committed };
    // (a) reload in the middle
    await advRecal();
    out.reloadMid = { live: await profs(s.page) };
    await reloadHome(s.page);
    (out.reloadMid as any).afterReload = await profs(s.page);
    // (b) cancel (略過) at the camera step
    await advRecal();
    out.cancel = { live: await profs(s.page) };
    await s.tap('setup-skip');
    await s.page.waitForTimeout(500);
    (out.cancel as any).afterCancel = await profs(s.page);
    await reloadHome(s.page);
    (out.cancel as any).afterReload = await profs(s.page);
    // (c) failure: the axis test fails (both moves to the same side), then the user leaves
    await installViewer(s.page, { axisSameSide: true });
    await advRecal();
    await camOn();
    await s.tap('axis-test', 60_000);
    await expect(s.page.getByTestId('axis-failed')).toBeVisible({ timeout: 90_000 });
    out.failure = { live: await profs(s.page) };
    await s.tap('setup-skip');
    await s.page.waitForTimeout(500);
    (out.failure as any).afterLeave = await profs(s.page);
    await reloadHome(s.page);
    (out.failure as any).afterReload = await profs(s.page);
    // (d) success: the full advanced camera calibration of inner
    await installViewer(s.page);
    await advRecal();
    await camOn();
    await s.tap('axis-test', 60_000);
    await expect(s.page.getByTestId('dir-correct')).toBeEnabled({ timeout: 90_000 });
    await s.tap('dir-correct');
    if (await s.page.getByTestId('fold-ok').isVisible({ timeout: 5_000 }).catch(() => false)) await s.tap('fold-ok');
    await s.tap('to-position', 30_000);
    await s.tap('plane-ok');
    await s.tap('plane-consistent', 30_000);
    await expect.poll(() => step(s.page), { timeout: 90_000 }).toBe('done');
    out.success = { live: await profs(s.page) };
    (out as any).successRole = await s.page.evaluate(() => (window as any).__spatial.app.tracking.identity.role);
    await reloadHome(s.page);
    (out.success as any).afterReload = await profs(s.page);
    out.seconds = Math.round((Date.now() - t0) / 1000);
    c12.R27 = out;
    console.log('[C12 R27]', JSON.stringify(out));
    await s.ctx.close();
    const o9 = committed.outer;
    expect(o9).toEqual({ x: 9, valid: true });
    for (const [k, v] of Object.entries(out)) {
      if (k === 'committed' || k === 'seconds' || k === 'successRole') continue;
      for (const [when, p] of Object.entries(v as Record<string, any>)) {
        expect(p.live.outer, `${k} / ${when}: outer (live)`).toEqual(o9);
        expect(p.stored.outer, `${k} / ${when}: outer (stored)`).toEqual(o9);
      }
    }
    expect((out.success as any).afterReload.stored.inner.valid).toBe(true);
    expect((out.cancel as any).afterReload.stored.inner).toEqual(committed.inner);
    expect((out.failure as any).afterReload.stored.inner).toEqual(committed.inner);
  });
});
