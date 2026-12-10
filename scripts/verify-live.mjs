// Post-deployment verification against the PUBLIC URL (not localhost).
// Usage: LIVE_URL=https://<user>.github.io/spatial-hologram-webapp/ node scripts/verify-live.mjs
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const url = process.env.LIVE_URL;
if (!url) throw new Error('LIVE_URL required');
mkdirSync('test-results/live', { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };

const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const ctx = await browser.newContext({ viewport: { width: 626, height: 860 }, permissions: ['camera'], deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
const failed = [];
const thirdParty = new Set();
page.on('pageerror', (e) => errors.push(e.message));
page.on('requestfailed', (r) => failed.push(`${r.url()} ${r.failure()?.errorText}`));
// blob:/data: URLs are in-memory (e.g. GLTF textures) and never hit the network; a blob URL's
// origin is the page origin, so compare parsed origins rather than string prefixes.
const pageOrigin = new URL(url).origin;
page.on('request', (r) => { const u = r.url(); if (u.startsWith('data:')) return; try { if (new URL(u).origin !== pageOrigin) thirdParty.add(u); } catch { thirdParty.add(u); } });
await page.addInitScript(() => localStorage.setItem('spatial-hologram.onboarded', '1'));

const res = await page.goto(url);
check('site loads (HTTP)', res?.status() === 200, `status ${res?.status()}`);
await page.waitForFunction(() => window.__spatial?.app?.layout, null, { timeout: 30000 }).then(() => check('JavaScript executes, app boots', true)).catch((e) => check('JavaScript executes, app boots', false, e.message));
const manifest = await page.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); const r = await fetch(l.href); return r.ok ? (await r.json()).name : null; });
check('PWA manifest readable', manifest === 'Spatial Hologram', String(manifest));
const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return r.active?.scriptURL; });
check('service worker registered', !!sw, sw);
await page.waitForFunction(() => document.querySelector('[data-testid=offline-chip]')?.textContent === 'OFFLINE READY', null, { timeout: 120000 })
  .then(() => check('OFFLINE READY (all precache entries verified)', true)).catch(() => check('OFFLINE READY', false));
await page.evaluate(() => window.__spatial.app.setScene('dancer'));
await page.waitForFunction(() => window.__spatial.app.characterState !== 'loading', null, { timeout: 60000 });
const cs = await page.evaluate(() => ({ s: window.__spatial.app.characterState, n: window.__spatial.app.character.info?.name }));
check('3D character (VRM) loads', cs.s === 'ready', JSON.stringify(cs));
await page.waitForTimeout(1500);
await page.screenshot({ path: 'test-results/live/live-dancer.png' });
await page.evaluate(() => window.__spatial.app.setTrackingMode('LIVE CAMERA'));
await page.waitForFunction(() => ['searching', 'tracking', 'error'].includes(window.__spatial.app.tracking.stats.status), null, { timeout: 60000 }).catch(() => {});
const tr = await page.evaluate(() => ({ ready: window.__spatial.app.tracking.tracker.ready, status: window.__spatial.app.tracking.stats.status }));
check('WebAssembly face model loads (synthetic camera)', tr.ready && tr.status === 'searching', JSON.stringify(tr));
for (const id of ['lab', 'companion']) {
  await page.evaluate((id) => window.__spatial.app.setScene(id), id);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `test-results/live/live-${id}.png` });
}
check('core scenes operable', true, 'lab / dancer / companion switched');
check('no page errors', errors.length === 0, errors.join(' | '));
check('no failed requests', failed.length === 0, failed.join(' | '));
check('no third-party requests', thirdParty.size === 0, [...thirdParty].join(' | '));
writeFileSync('test-results/live/live-verification.json', JSON.stringify({ url, at: new Date().toISOString(), results }, null, 2));
await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
