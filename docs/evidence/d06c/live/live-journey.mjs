// LIVE user journey on the public URL (D06 / D06-C prototype deployment check). Every UI step is a real touch tap.
// CONTROLLED SENSOR INPUT (labelled): Chromium fake camera + a landmarker stub for a SIMULATED VIEWER (no real face
// exists on this machine) — same model as tests/e2e/d06c-calibration.spec.ts installViewer. NOT real tracking.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const URL_ = process.env.LIVE_URL ?? 'https://penny323mo.github.io/spatial-hologram-webapp/';
const OUT = process.env.OUT ?? 'docs/evidence/d06c/live';
mkdirSync(OUT, { recursive: true });
const VIEW = { width: 669, height: 951 };
const res = { url: URL_, at: new Date().toISOString(), sensor: 'SIMULATED VIEWER (fake camera + landmarker stub) — not real face tracking', checks: [], taps: {}, scenes: {} };
const check = (name, ok, detail = '') => { res.checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ' — ' + JSON.stringify(detail) : ''}`); };

const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: VIEW, hasTouch: true, permissions: ['camera'], deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let n = 0;
const tapLoc = async (el, timeout = 30_000) => {
  await el.waitFor({ state: 'visible', timeout });
  for (let i = 0; i < timeout / 100 && !(await el.isEnabled()); i++) await page.waitForTimeout(100);
  await el.scrollIntoViewIfNeeded();
  const b = await el.boundingBox();
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  n++;
};
const tap = (id, t) => tapLoc(page.getByTestId(id), t);
const shot = async (s) => { await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/${s}.jpg`, quality: 80 }); };
const step = () => page.evaluate(() => window.__spatial.setup.step);
const until = async (fn, timeout = 30_000) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await fn()) return true; await page.waitForTimeout(200); } return false; };
const zoneViolations = () => page.evaluate(() => {
  const z = window.__spatial.consumer.state.zones;
  if (!z || z.hezTop === null) return [];
  const bad = [];
  for (const el of document.querySelectorAll('button, [role=switch], input, .cs-text, .b-title')) {
    if (el.closest('.crease, .calib-restore') || el.classList.contains('restore')) continue;
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || el.closest('[hidden]') || (!el.offsetParent && cs.position !== 'fixed')) continue;
    if (r.top < z.hezBottom && r.bottom > z.hezTop && r.bottom > 0 && r.top < innerHeight) bad.push(`${el.dataset.testid ?? el.className}@${Math.round(r.top)}-${Math.round(r.bottom)}`);
  }
  return bad;
});
/** screen position of world points through the display planes (eye → plane) */
const project = (pts) => page.evaluate((pts) => {
  const a = window.__spatial.app, E = a.eye;
  const sub = (x, y) => [x[0] - y[0], x[1] - y[1], x[2] - y[2]], dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const cross = (x, y) => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  return pts.map((P) => { const d = sub(P, E); for (const q of a.layout.planes) { const u = sub(q.plane.pb, q.plane.pa), v = sub(q.plane.pc, q.plane.pa), nn = cross(u, v); const den = dot(nn, d); if (Math.abs(den) < 1e-12) continue; const t = dot(nn, sub(q.plane.pa, E)) / den; if (t <= 0) continue; const X = [E[0] + d[0] * t, E[1] + d[1] * t, E[2] + d[2] * t]; const w = sub(X, q.plane.pa); const su = dot(w, u) / dot(u, u), sv = dot(w, v) / dot(v, v); if (su < -0.01 || su > 1.01 || sv < -0.01 || sv > 1.01) continue; return [q.rect.x + su * q.rect.w, q.rect.y + (1 - sv) * q.rect.h]; } return null; });
}, pts);
/** the character's feet (toes / feet / sole) on screen vs every visible consumer control rect */
const feetCovered = async () => {
  const w = await page.evaluate(() => {
    const a = window.__spatial.app; const ch = a.character; if (!ch?.vrm) return null;
    const out = [];
    for (const b of ['leftFoot', 'rightFoot', 'leftToes', 'rightToes']) { const o = ch.vrm.humanoid.getRawBoneNode(b); if (o) { const p = o.getWorldPosition(o.position.clone()); out.push([p.x, p.y, p.z], [p.x, 0, p.z]); } }
    return out;
  });
  if (!w) return { feet: null };
  const feet = (await project(w)).filter(Boolean);
  const ui = await page.evaluate(() => [...document.querySelectorAll('.cbar, .cbar button, .csheet.open, .chip, [data-testid=mode-chip]')].filter((e) => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return !e.closest('[hidden]') && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.05 && r.width > 0 && r.height > 0; }).map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.testid ?? e.className, l: r.left, t: r.top, r: r.right, b: r.bottom }; }));
  const hits = ui.filter((u) => feet.some(([x, y]) => x >= u.l && x <= u.r && y >= u.t && y <= u.b)).map((u) => u.id);
  return { feet: feet.map(([x, y]) => [Math.round(x), Math.round(y)]), hits };
};
const sceneStats = () => page.evaluate(() => {
  const a = window.__spatial.app, ps = a.scenes.proof;
  let dots = 0, grass = 0, meshes = 0;
  ps.root.traverse((o) => {
    let vis = o.visible; for (let p = o.parent; p && vis; p = p.parent) vis = p.visible;
    if (!vis) return;
    if (o.isPoints) dots += o.geometry.getAttribute('position').count;
    if (o.isInstancedMesh && /grass|blade/i.test(o.name + (o.geometry?.name ?? '') + (o.material?.name ?? ''))) grass += o.count;
    if (o.isMesh) meshes++;
  });
  return { scene: ps.consumerScene, backdrop: ps.backdrop ?? null, dots, grass, gardenGrass: ps.garden ? ps.garden.grass?.count ?? null : null, refs: ps.refs.visible, tests: ps.tests?.children?.length ?? 0, character: a.characterUrl, motion: ps.charMotion, meshes };
});

/** SIMULATED VIEWER (labelled): the true eye follows the on-screen prompt; STEP 4 moves to where the sight line is
 *  straight on the true geometry (the app's exported straightX), never from the tracked eye */
const installViewer = () => page.evaluate(() => {
  const w = window.__spatial;
  const IPD = 0.063, HFOV = 62, PANEL_W = 110.93, INSET = 6, FROM_FOLD = 18;
  const sim = { x: 0, y: 0.25, z: 0.42, from: 0, target: 0, t0: 0, key: '', moves: 0 };
  window.__viewer = sim;
  const targetFor = () => {
    const s = w.setup;
    if (s.step === 'vcal' && s.vcal && s.vcal.stage.startsWith('sight')) { const t = s.sightFor(s.vcal.stage.slice(6)); return [s.vcal.stage, w.vc.straightX(t, sim.y, sim.z, w.app.layout.planes) ?? 0]; }
    return ['HOLD', 0];
  };
  w.app.tracking.tracker.detect = (video) => {
    if (!video || video.readyState < 2) return null;
    const now = performance.now();
    const [k, tg] = targetFor();
    if (k !== sim.key || Math.abs(tg - sim.target) > 0.0005) { if (Math.abs(tg - sim.x) > 0.01) sim.moves++; sim.key = k; sim.from = sim.x; sim.target = tg; sim.t0 = now + 400; }
    sim.x = sim.from + (sim.target - sim.from) * Math.min(1, Math.max(0, (now - sim.t0) / 700));
    const W = video.videoWidth || 640, H = video.videoHeight || 480;
    const t = ((w.app.cal.hingeAngleDeg || 115) * Math.PI) / 180;
    const up = [0, Math.sin(t), Math.cos(t)], out = [0, -Math.cos(t), Math.sin(t)];
    const cam = [-(PANEL_W / 2 - INSET) / 1000, (up[1] * FROM_FOLD) / 1000, (up[2] * FROM_FOLD) / 1000];
    const f = W / 2 / Math.tan((HFOV * Math.PI) / 360);
    const proj = (p) => { const d = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]]; const Y = d[1] * up[1] + d[2] * up[2], Z = d[1] * out[1] + d[2] * out[2]; return { x: (W / 2 - (f * d[0]) / Z) / W, y: (H / 2 - (f * Y) / Z) / H, z: 0 }; };
    const lms = new Array(478).fill(0).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
    lms[468] = proj([sim.x + IPD / 2, sim.y, sim.z]); lms[473] = proj([sim.x - IPD / 2, sim.y, sim.z]);
    const m = proj([sim.x, sim.y - 0.07, sim.z + 0.01]); lms[13] = m; lms[14] = m; lms[0] = m;
    return { faces: [lms], matrices: [undefined], inferenceMs: 4 };
  };
});

try {
  const t0 = Date.now();
  // ── cold start (fresh profile: no storage, no SW) ──
  const r = await page.goto(URL_);
  check('live page loads', r.status() === 200, r.status());
  await page.waitForFunction(() => window.__spatial?.consumer, null, { timeout: 60_000 });
  const build = await page.evaluate(() => document.documentElement.dataset.build);
  res.build = build;
  check('first launch → Welcome', await page.getByTestId('welcome').isVisible());
  check('Welcome: start button / controls not on the crease', (await zoneViolations()).length === 0, await zoneViolations());
  await shot('L01-welcome');
  await tap('welcome-start');
  // ── device + camera position ──
  await tap('choose-duo'); await shot('L02-device');
  await tap('placement-done');
  await tap('side-left'); check('camera position chosen (left)', (await page.evaluate(() => window.__spatial.app.layout.cameraMount?.side)) === 'left');
  if (await page.getByTestId('scale-full').isVisible().catch(() => false)) await tap('scale-full');
  if (await page.getByTestId('angle-115').isVisible().catch(() => false)) await tap('angle-115'); else await tapLoc(page.locator('.setup .choice-card.suggest').first());
  if ((await step()) === 'crease') { await shot('L03-crease'); await tap('crease-ok'); }
  const nSetup = n;
  // ── interactive visual calibration (D06-C quick mode) ──
  await installViewer();
  check('interactive visual calibration opens after the crease', await until(async () => (await step()) === 'vcal'));
  await tap('vc-camera');
  check('STEP 1: camera on, face found (simulated viewer)', await until(() => page.getByTestId('vc-next').isEnabled(), 60_000));
  check('STEP 1: both-eyes line shown', (await page.getByTestId('vcal-card').textContent()).includes('用雙眼自然觀看就得'));
  await shot('L04-vcal-1-natural');
  check('vcal: controls not on the crease', (await zoneViolations()).length === 0, await zoneViolations());
  const nV0 = n;
  await tap('vc-next'); await page.waitForTimeout(600); await shot('L05-vcal-2-lines');
  await tap('vc-lines-ok'); await page.waitForTimeout(600); await shot('L06-vcal-3-ground');
  await tap('vc-flat');
  for (const side of ['centre', 'left', 'right']) {
    check(`STEP 4 ${side} target shown`, await until(async () => (await page.evaluate(() => window.__spatial.setup.vcal?.stage)) === `sight-${side}`, 15_000));
    const cov = await page.evaluate(() => {
      const a = window.__spatial.app, E = a.eye;
      const ui = [...document.querySelectorAll('.vcal-ui .plane-card, .vcal-ui .plane-bar, .vcal-ui .vcal-exits .plane-btn')].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0).map((e) => e.getBoundingClientRect());
      return { ui: ui.length, pts: a.scenes.proof.planeRefPoints.length, E };
    });
    await page.waitForFunction((side) => { const v = window.__viewer; return v.key === `sight-${side}` && Math.abs(v.x - v.target) < 0.0005; }, side, { timeout: 30_000 });
    await page.waitForTimeout(600);
    // calibration picture vs the controls (same rule as d06c AC-VC-10)
    const refPts = await page.evaluate(() => window.__spatial.app.scenes.proof.planeRefPoints);
    const pp = (await project(refPts)).filter(Boolean);
    const ref = { l: Math.min(...pp.map((p) => p[0])), t: Math.min(...pp.map((p) => p[1])), r: Math.max(...pp.map((p) => p[0])), b: Math.max(...pp.map((p) => p[1])) };
    const uiR = await page.evaluate(() => [...document.querySelectorAll('.vcal-ui .plane-card, .vcal-ui .plane-bar, .vcal-ui .vcal-exits .plane-btn')].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0).map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }));
    const hits = uiR.filter((u) => u.l < ref.r && u.r > ref.l && u.t < ref.b && u.b > ref.t).length;
    check(`STEP 4 ${side}: calibration pattern not covered by the controls`, pp.length > 3 && hits === 0, { pts: pp.length, hits, ui: cov.ui });
    if (side === 'centre') await shot('L07-vcal-4-sight-centre');
    await tap('vc-aligned');
  }
  check('校準完成 reached', await until(async () => (await step()) === 'done', 30_000));
  const nCal = n - nV0;
  await shot('L08-done');
  const done = await page.evaluate(() => { const w = window.__spatial, a = w.app; const v = JSON.parse(localStorage.getItem('spatial-hologram.visual-calibration') || 'null'); return { complete: a.cal.setupComplete, vcal: v && { result: v.result, confidence: v.confidence, code: v.code }, hint: !!document.querySelector('[data-testid=one-eye-hint]') }; });
  check('calibration stored (setupComplete) + one-eye hint shown', done.complete && done.hint, done);
  check('done: controls not on the crease', (await zoneViolations()).length === 0, await zoneViolations());
  await tap('done-home');
  // ── Home → start → scene → character + motion → confirm → show ──
  check('Home after 校準完成', await until(() => page.getByTestId('home').isVisible()));
  check('Home: controls not on the crease', (await zoneViolations()).length === 0, await zoneViolations());
  await shot('L09-home');
  const nShow0 = n;
  await tap('home-start');
  check('builder opens without the settings page', await until(() => page.getByTestId('builder').isVisible()));
  await tap('scene-card-garden'); await page.waitForTimeout(1200);
  check('scene pick is a preview (not the show)', (await step()) === 'builder');
  await shot('L10-scene-select');
  await tap('builder-next');
  await tap('char-card-mint');
  check('character Mint loads (same-origin VRM)', await until(() => page.evaluate(() => { const a = window.__spatial.app; return a.characterState === 'ready' && a.characterUrl === 'characters/extra/mint.vrm'; }), 120_000));
  await tap('motion-cat-dance'); await tap('motion-DanceGroove'); await page.waitForTimeout(1500);
  check('motion picked', (await page.evaluate(() => window.__spatial.app.scenes.proof.charMotion)) === 'Dance: Groove');
  await shot('L11-character-motion');
  await tap('builder-next');
  check('builder: controls not on the crease', (await zoneViolations()).length === 0, await zoneViolations());
  await shot('L12-confirm');
  await tap('builder-go');
  check('show starts', await until(async () => (await step()) === 'show', 60_000));
  await page.waitForTimeout(2500);
  await shot('L13-show');
  res.scenes.garden = await sceneStats();
  check('show: no engineering posts / test balls', !res.scenes.garden.refs && res.scenes.garden.tests === 0, res.scenes.garden);
  const fc = await feetCovered();
  check('show: lower controls do not cover the character feet', fc.feet && fc.feet.length > 0 && fc.hits.length === 0, fc);
  check('show: controls not on the crease', (await zoneViolations()).length === 0, await zoneViolations());
  const bar = await page.evaluate(() => { const e = document.querySelector('.cbar'); const cs = getComputedStyle(e); return { alphas: [...cs.backgroundImage.matchAll(/rgba\([^)]*,\s*([\d.]+)\)/g)].map((m) => +m[1]), blur: cs.backdropFilter, ids: [...e.querySelectorAll('button')].map((b) => b.dataset.testid) }; });
  check('show: translucent 5-control bar', bar.ids.length === 5 && bar.alphas.length > 0 && bar.alphas.every((a) => a >= 0.3 && a <= 0.5), bar);
  await tap('bar-more'); await page.waitForTimeout(400); await shot('L14-show-more');
  await tap('sheet-close');
  await tap('bar-back');
  check('back → Home', await until(() => page.getByTestId('home').isVisible()));
  const nShow = n - nShow0;
  await shot('L15-back-home');
  // ── the other consumer scenes (dot stage / meadow): D06-S ground improvements present in the deployed build ──
  for (const s of ['dots', 'meadow']) {
    await tap('home-start'); await tap(`scene-card-${s}`); await tap('builder-next'); await tap('builder-next'); await tap('builder-go');
    await until(async () => (await step()) === 'show', 60_000); await page.waitForTimeout(2500);
    res.scenes[s] = await sceneStats();
    await shot(`L16-show-${s}`);
    check(`${s}: no engineering posts / test balls`, !res.scenes[s].refs && res.scenes[s].tests === 0, res.scenes[s]);
    await tap('bar-back'); await until(() => page.getByTestId('home').isVisible());
  }
  // ── returning user: cold reload → Home directly ──
  await page.reload();
  await page.waitForFunction(() => window.__spatial?.consumer, null, { timeout: 60_000 });
  await page.waitForTimeout(800);
  check('returning user (valid calibration) → Home directly, no Welcome / calibration', (await page.getByTestId('home').isVisible()) && !(await page.getByTestId('welcome').isVisible()), await step());
  await shot('L17-returning-home');
  res.taps = { setupBeforeVcal: nSetup, visualCalibration: nCal, homeToShowAndBack: nShow, total: n };
  res.seconds = Math.round((Date.now() - t0) / 1000);
} catch (e) {
  check(`aborted: ${String(e?.message ?? e).split('\n')[0]}`, false);
  await page.screenshot({ path: `${OUT}/L-fail.png` }).catch(() => {});
}
check('no page errors', errors.length === 0, errors);
writeFileSync(`${OUT}/live-journey.json`, JSON.stringify(res, null, 1));
await browser.close();
console.log(`${res.checks.filter((c) => c.ok).length}/${res.checks.length} checks passed; taps ${JSON.stringify(res.taps)}; ${res.seconds}s; build ${res.build}`);
process.exit(res.checks.every((c) => c.ok) ? 0 : 1);
