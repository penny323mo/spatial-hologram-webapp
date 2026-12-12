// Post-deployment verification against the PUBLIC URL. Every check is a real assertion.
// Usage: LIVE_URL=https://<user>.github.io/spatial-hologram-webapp/ EXPECT_SHA=<commit> node scripts/verify-live.mjs
// Synthetic-camera checks prove the pipeline runs — NOT that a real face is tracked (that is GATE-R7).
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const url = process.env.LIVE_URL;
const expectSha = process.env.EXPECT_SHA ?? null;
if (!url) throw new Error('LIVE_URL required');
// Without the expected commit, page-vs-build-info consistency cannot prove WHICH version is live.
if (!expectSha) throw new Error('EXPECT_SHA required (the commit that must be live)');
mkdirSync('test-results/live', { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail: String(detail) }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ' — ' + detail : ''}`); };

const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const ctx = await browser.newContext({ viewport: { width: 669, height: 951 }, permissions: ['camera'], deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
const failed = [];
const thirdParty = new Set();
const pageOrigin = new URL(url).origin;
const consoleErrors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
const write = (extra = {}) => writeFileSync('test-results/live/live-verification.json', JSON.stringify({ url, expectSha, build: typeof build === 'undefined' ? null : build, at: new Date().toISOString(), results, consoleErrors, pageErrors: errors, ...extra }, null, 2));
/** on any failure: screenshot + setup / crease state + console errors + the partial results so far */
let diagN = 0;
const diag = async (label) => {
  const tag = `${String(++diagN).padStart(2, '0')}-${label.replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}`;
  await page.screenshot({ path: `test-results/live/fail-${tag}.png` }).catch(() => {});
  const state = await page.evaluate(() => {
    const w = window.__spatial;
    if (!w?.app) return { booted: false };
    return { step: w.setup?.step, viewport: { w: w.app.viewport.w, h: w.app.viewport.h }, storedFoldYCss: w.app.cal.foldYCss, storedFoldBasisHCss: w.app.cal.foldBasisHCss, layoutFoldYCss: w.app.layout.foldYCss, foldSource: w.app.layout.foldSource, layoutMode: w.app.layout.mode, creaseNeeded: w.setup?.creaseNeeded };
  }).catch((e) => ({ evaluateError: String(e) }));
  writeFileSync(`test-results/live/fail-${tag}.json`, JSON.stringify({ label, url: page.url(), state, consoleErrors, pageErrors: errors, partialResults: results }, null, 2));
  console.log(`DIAG  ${label} — ${JSON.stringify(state)}`);
};
/** a check that also captures diagnostics when it fails */
const checkD = async (name, ok, detail = '') => { check(name, ok, detail); if (!ok) await diag(name); return !!ok; };
const crease = () => page.evaluate(() => { const w = window.__spatial; return { step: w.setup.step, y: w.app.cal.foldYCss, basis: w.app.cal.foldBasisHCss, layoutY: w.app.layout.foldYCss, src: w.app.layout.foldSource, H: w.app.viewport.h, needed: w.setup.creaseNeeded, line: parseFloat(document.querySelector('[data-testid=crease-line]')?.style.top ?? 'NaN') }; });
page.on('requestfailed', (r) => { if (!r.url().startsWith('blob:')) failed.push(`${r.url()} ${r.failure()?.errorText}`); });
page.on('request', (r) => { const u = r.url(); if (u.startsWith('data:')) return; try { if (new URL(u).origin !== pageOrigin) thirdParty.add(u); } catch { thirdParty.add(u); } });

/** render one frame with the production renderer and count lit pixels inside each display viewport */
const viewportStats = () => page.evaluate(() => {
  const a = window.__spatial.app;
  a.renderer.render(a.scene, a.layout, a.eye, a.viewport.h);
  const gl = a.renderer.renderer.getContext();
  const pr = gl.drawingBufferWidth / a.viewport.w;
  const out = {};
  for (const p of a.layout.planes) {
    const x = Math.round(p.rect.x * pr), w = Math.round(p.rect.w * pr), h = Math.round(p.rect.h * pr);
    const y = Math.round((a.viewport.h - p.rect.y - p.rect.h) * pr);
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let lit = 0, sig = 0;
    for (let i = 0; i < px.length; i += 16) { const l = px[i] + px[i + 1] + px[i + 2]; if (l > 60) lit++; sig = (sig * 31 + l) >>> 0; }
    out[p.id] = { lit, sig };
  }
  return out;
});

let build;
try {
const res = await page.goto(url);
check('site loads (HTTP 200)', res?.status() === 200, `status ${res?.status()}`);
const booted = await page.waitForFunction(() => window.__spatial?.app?.layout, null, { timeout: 30000 }).then(() => true).catch(() => false);
check('JavaScript executes, app boots', booted);
build = await page.evaluate(() => document.documentElement.dataset.build);
const info = await page.evaluate(async (u) => (await fetch(new URL('build-info.json', u))).json(), url).catch(() => null);
check('build SHA embedded in page = build-info.json', !!build && info?.sha === build, `${build}`);
check('deployed version is the expected commit', build === expectSha, `page ${build} vs expected ${expectSha}`);
check('first launch shows the consumer Welcome screen (Directive 06)', await page.getByTestId('welcome-start').isVisible());
check('default scene is SCENE 00 (Reference Stage)', (await page.evaluate(() => window.__spatial.app.active.id)) === 'proof');

// F-06: reach the dual-plane state through the NORMAL consumer flow (taps), never by injecting calibration
await page.getByTestId('welcome-start').click();
await page.getByTestId('choose-duo').click();
await page.getByTestId('placement-done').click();
// Directive 04: the camera side is chosen up front (Owner device: inner camera on the viewer's LEFT)
await page.getByTestId('side-left').click();
check('camera side chosen before any calibration (side step)', (await page.evaluate(() => window.__spatial.app.layout.cameraMount?.side)) === 'left');
if (await page.getByTestId('scale-full').isVisible().catch(() => false)) await page.getByTestId('scale-full').click();
const suggested = page.locator('.setup .choice-card.suggest');
if (await suggested.count()) await suggested.first().click(); else await page.locator('.setup .btn.primary').first().click();
// Directive 04.2A WP-00: Safari reports no viewport segments → a first launch has no crease line, so
// 對準摺痕 MUST come after the hinge. Every step below is a real tap; nothing is injected.
const atCrease = await page.waitForFunction(() => ['crease', 'camera'].includes(window.__spatial.setup.step), null, { timeout: 10000 }).then(() => page.evaluate(() => window.__spatial.setup.step === 'crease')).catch(() => false);
const c0 = await crease();
await checkD('crease: first launch (no segments, no stored line) → 對準摺痕 after the hinge, overlay visible', atCrease && c0.needed && c0.src === 'estimated' && c0.y === null && (await page.getByTestId('crease-overlay').isVisible()), JSON.stringify(c0));
await checkD('crease: the drawn line IS the projection split', c0.line === c0.layoutY, JSON.stringify(c0));
if (atCrease) {
  await page.getByTestId('crease-down').click();
  const c1 = await crease();
  await page.getByTestId('crease-up').click();
  const c2 = await crease();
  await checkD('crease: ▼ / ▲ move the line AND the split by exactly 1 px', c1.layoutY === c0.layoutY + 1 && c1.line === c1.layoutY && c1.src === 'calibrated' && c2.layoutY === c0.layoutY && c2.line === c2.layoutY, JSON.stringify({ c0: c0.layoutY, c1: [c1.layoutY, c1.line], c2: [c2.layoutY, c2.line] }));
  await page.getByTestId('crease-ok').click();
  const c3 = await crease();
  await checkD('crease: 對準咗 stores the shown split with the viewport height; no longer needed', c3.y === c0.layoutY && c3.basis === c3.H && c3.src === 'calibrated' && c3.layoutY === c0.layoutY && !c3.needed, JSON.stringify(c3));
}
// D06-C: after the crease the quick INTERACTIVE VISUAL CALIBRATION (step 'vcal') opens the camera itself
// (STEP 1 「開啟鏡頭」); the separate 'camera' step only remains for the advanced mode.
const atCamera = await page.waitForFunction(() => window.__spatial.setup.step === 'vcal', null, { timeout: 10000 }).then(() => true).catch(() => false);
await checkD('consumer flow: device → placement → side → scale → hinge → crease → visual calibration (camera step) by taps', atCamera && await page.getByTestId('vc-camera').isVisible());
if (!atCamera) throw new Error('visual calibration (camera step) not reached — the remaining checks depend on it');
await page.getByTestId('vc-camera').click();
await page.waitForTimeout(3000);
const vcalStep1 = await page.evaluate(() => { const t = document.querySelector('[data-testid=vcal-card]')?.textContent ?? ''; return { stage: window.__spatial.setup.vcal?.stage ?? null, bothEyes: t.includes('用雙眼自然觀看就得'), text: t.slice(0, 120) }; });
check('D06-C: interactive visual calibration STEP 1 is served (camera on, both-eyes line)', vcalStep1.stage === 'natural' && vcalStep1.bothEyes, JSON.stringify(vcalStep1));
const flow = await page.evaluate(() => { const w = window.__spatial; const cp = w.app.cal.cameraProfiles[w.app.tracking.identity.role]; return { mode: w.app.layout.mode, setupComplete: w.app.cal.setupComplete, axis: cp.axisCalibrated, dir: cp.directionConfirmed, ready: w.setup.state?.ready === true, nextDisabled: document.querySelector('[data-testid=vc-next]')?.disabled ?? null, panel: document.querySelector('[data-testid=vcal-card]')?.textContent?.slice(0, 120) }; });
check('synthetic camera (no face): calibration NOT completed, NOT ready, cannot advance (no fake calibration)', !flow.setupComplete && !flow.axis && !flow.dir && !flow.ready && flow.nextDisabled !== false, JSON.stringify(flow));
await page.waitForTimeout(500);
const vs = await viewportStats();
check('dual-plane layout active', (await page.evaluate(() => window.__spatial.app.layout.mode)) === 'dual');
check('WebGL renders: UPPER viewport has visible content', vs.upper?.lit > 50, JSON.stringify(vs.upper));
check('WebGL renders: LOWER viewport has visible content', vs.lower?.lit > 50, JSON.stringify(vs.lower));
check('proof object present in the scene graph', (await page.evaluate(() => window.__spatial.app.scenes.proof.proofPoints.length)) === 3);
// Reference Stage (Directive 03 §5/§6): licensed character on stage, world-space dot layers, switching keeps the object fixed
const charOk = await page.waitForFunction(() => window.__spatial.app.scenes.proof.showingCharacter === true, null, { timeout: 90000 }).then(() => true).catch(() => false);
check('Reference Stage: static character hero loaded (same-origin VRM)', charOk);
const stageInfo = await page.evaluate(() => {
  const ps = window.__spatial.app.scenes.proof;
  const pts = (bd) => { ps.setBackdrop(bd); let n = 0; ps.root.traverse((o) => { if (o.isPoints && o.visible && o.parent?.visible) n += o.geometry.getAttribute('position').count; }); return n; };
  const before = JSON.stringify(ps.proofPoints);
  const counts = { surface: pts('surface'), world: pts('world'), hybrid: pts('hybrid'), black: pts('black') };
  const after = JSON.stringify(ps.proofPoints);
  ps.setBackdrop('hybrid');
  return { counts, sameObject: before === after, hero: ps.hero };
});
check('Reference Stage: 3-D dot layers per backdrop (black has none); switching keeps the object position', stageInfo.counts.surface > 500 && stageInfo.counts.world > 500 && stageInfo.counts.hybrid > 500 && stageInfo.counts.black === 0 && stageInfo.sameObject, JSON.stringify(stageInfo));

// projection reacts to the eye; world object stays fixed
const parallax = await page.evaluate(async () => {
  const a = window.__spatial.app;
  await a.setTrackingMode('MANUAL SIMULATION');
  a.tracking.simAuto = false;
  const root = a.scenes.proof.root;
  const w0 = root.getWorldPosition(root.position.clone()).toArray();
  const mats = [];
  for (const e of [[-0.08, 0.25, 0.35], [0.08, 0.25, 0.35]]) {
    a.tracking.simEye = e; a.eye = e;
    a.renderer.render(a.scene, a.layout, e, a.viewport.h);
    mats.push(a.renderer.cameras.get('upper').projectionMatrix.elements.slice());
  }
  const w1 = root.getWorldPosition(root.position.clone()).toArray();
  const diff = mats[0].reduce((s, v, i) => s + Math.abs(v - mats[1][i]), 0);
  return { diff, fixed: w0.every((v, i) => Math.abs(v - w1[i]) < 1e-12) };
});
check('projection matrices update with the eye position', parallax.diff > 1e-3, parallax.diff.toFixed(5));
check('world object position stays fixed while the eye moves', parallax.fixed);
const s1 = await viewportStats();
await page.evaluate(() => { const a = window.__spatial.app; a.tracking.simEye = [-0.08, 0.25, 0.35]; a.eye = a.tracking.simEye; });
const s2 = await viewportStats();
check('different eye positions produce different images (parallax)', s1.upper.sig !== s2.upper.sig || s1.lower.sig !== s2.lower.sig);

// F-04: leaving setup WITHOUT completing calibration must never claim READY
await page.evaluate(() => window.__spatial.setup.go('show'));
await page.waitForTimeout(400);
const toastTxt = await page.locator('.toast').allTextContents();
const f04 = await page.evaluate(() => ({ ready: !!window.__spatial.setup.state?.ready, complete: window.__spatial.app.cal.setupComplete, chip: document.querySelector('[data-testid=mode-chip]')?.textContent ?? '' }));
// Directive 06: consumers see the state on the status chip (no toast over the character); never "準備好"
check('F-04: show mode after an incomplete setup never claims READY', !f04.ready && !f04.complete && !toastTxt.some((t) => t.startsWith('準備好')) && !f04.chip.includes('準備好'), JSON.stringify({ ...f04, toastTxt }));
// UI interaction actually works
await page.evaluate(() => { window.__spatial.ui.setHidden(false); });
// consumers (developer mode off) get the labelled show bar after setup (Directive 04.2 WP-01)
check('UI: post-setup show controls are visible (not auto-hidden; Directive 06 5-control bar)', await page.getByTestId('consumer-bar').isVisible() && await page.getByTestId('bar-play').isVisible());
await page.getByTestId('bar-more').click();
check('UI: settings sheet opens on tap', await page.locator('.csheet.open').isVisible());
await page.getByTestId('bar-more').click();

// crease line is tied to the viewport height it was measured in (a real resize, no state injection)
{
  const vp = page.viewportSize();
  const before = await crease();
  await page.setViewportSize({ width: vp.width, height: vp.height - 60 });
  const inval = await page.waitForFunction(() => window.__spatial.app.layout.foldSource === 'estimated', null, { timeout: 15000 }).then(() => true).catch(() => false);
  const after = await crease();
  await checkD('crease: a different viewport height ignores the stored line and asks again', inval && after.needed && after.y === before.y, JSON.stringify({ before, after }));
  await page.setViewportSize(vp);
  const back = await page.waitForFunction(() => window.__spatial.app.layout.foldSource === 'calibrated', null, { timeout: 15000 }).then(() => true).catch(() => false);
  const again = await crease();
  await checkD('crease: back at the measured height the stored line is valid again (not asked)', back && !again.needed && again.layoutY === before.y, JSON.stringify(again));
}

// face model really runs inference on camera frames (synthetic camera has no face)
await page.evaluate(() => window.__spatial.app.setTrackingMode('LIVE CAMERA'));
const inf = await page.waitForFunction(() => window.__spatial.app.tracking.stats.processedFrames >= 5, null, { timeout: 60000 }).then(() => true).catch(() => false);
const tr = await page.evaluate(() => ({ ready: window.__spatial.app.tracking.tracker.ready, frames: window.__spatial.app.tracking.stats.processedFrames, status: window.__spatial.app.tracking.stats.status }));
check('WASM face model runs inference on camera frames (≥5 frames; synthetic camera, no face)', inf && tr.ready, JSON.stringify(tr));
await page.evaluate(() => window.__spatial.app.setTrackingMode('STATIC VIEW'));

// PWA + offline
const manifest = await page.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); const r = await fetch(l.href); return r.ok ? (await r.json()).name : null; });
check('PWA manifest readable', manifest === 'Spatial Hologram', String(manifest));
const sw = await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.scriptURL ?? null);
check('service worker registered', !!sw, sw);
const ready = await page.waitForFunction(() => window.__spatial.app.offline.state.kind === 'ready', null, { timeout: 120000 }).then(() => true).catch(() => false);
check('OFFLINE READY (every precache entry verified by the SW)', ready);
const cacheKeys = await page.evaluate(() => caches.keys());
const ver = await page.evaluate(() => window.__spatial.app.offline.state.version);
check('exactly one versioned cache = current build (old versions cleaned)', cacheKeys.filter((k) => k.startsWith('spatial-hologram-')).length === 1 && cacheKeys.includes(`spatial-hologram-${ver}`), cacheKeys.join(','));
await ctx.setOffline(true);
await page.reload();
const offBoot = await page.waitForFunction(() => window.__spatial?.app?.layout, null, { timeout: 30000 }).then(() => true).catch(() => false);
let offStats = null;
if (offBoot) { await page.waitForTimeout(400); offStats = await viewportStats(); }
check('offline cold reload boots and renders', offBoot && Object.values(offStats ?? {}).some((v) => v.lit > 50), JSON.stringify(offStats));
if (offBoot) {
  const r = await crease();
  await checkD('crease: the confirmed line persists across a cold reload (returning user is not asked again)', r.src === 'calibrated' && !r.needed && r.y !== null, JSON.stringify(r));
}
await ctx.setOffline(false);
await page.screenshot({ path: 'test-results/live/live-proof.png' });

} catch (e) {
  // an aborted run still reports what it verified and WHERE it stopped
  check(`run aborted: ${String(e?.message ?? e).split('\n')[0]}`, false);
  await diag('aborted');
}
check('no page errors', errors.length === 0, errors.join(' | '));
check('no failed network requests', failed.filter((f) => !/ERR_INTERNET_DISCONNECTED/.test(f)).length === 0, failed.join(' | '));
check('no third-party requests', thirdParty.size === 0, [...thirdParty].join(' | '));
write();
await browser.close();
console.log(`${results.filter((r) => r.ok).length}/${results.length} checks passed`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
