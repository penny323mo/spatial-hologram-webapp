import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { waitCharacter } from './helpers';

/** Upgrade U1 (docs/UPGRADE_U1_SPEC.md): the character's own colours on every stage, a true download percentage. */
async function builder(page: Page, character = '', url = './') {
  await page.addInitScript((c) => {
    localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceConfirmed: true, setupComplete: true }));
    localStorage.setItem('spatial-hologram.welcomed', '1');
    if (c) localStorage.setItem('spatial-hologram.character', c);
    localStorage.setItem('spatial-hologram.experience', JSON.stringify({ scene: 'dots', motion: 'Idle', tracking: false, controls: true, shown: true }));
  }, character);
  await page.goto(url);
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  await page.getByTestId('home-start').click();
}

/** the same held pose on the dot stage and on the meadow: how far the character's own pixels differ (0 – 255, mean) */
const colourGap = (page: Page) => page.evaluate(() => {
  const a = (window as any).__spatial.app, ps = a.scenes.proof, gl = a.renderer.renderer.getContext();
  a.suspend();
  const shot = () => {
    a.renderer.render(a.scene, a.layout, a.eye, a.viewport.h);
    const px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px;
  };
  /** the stage with the character, and which pixels the character covers */
  const stage = (id: string) => {
    ps.setConsumerScene(id);
    ps.charHolder.visible = false;
    const bg = shot();
    ps.charHolder.visible = true;
    const px = shot();
    return { px, on: (i: number) => Math.abs(px[i] - bg[i]) + Math.abs(px[i + 1] - bg[i + 1]) + Math.abs(px[i + 2] - bg[i + 2]) >= 40 };
  };
  const dots = stage('dots'), meadow = stage('meadow');
  // above the feet: below them the shadow on the ground changes too
  const from = Math.round(gl.drawingBufferHeight * 0.45);
  let n = 0, sum = 0;
  for (let i = from * gl.drawingBufferWidth * 4; i < dots.px.length; i += 4) {
    if (!dots.on(i) || !meadow.on(i)) continue;
    n++;
    for (let c = 0; c < 3; c++) sum += Math.abs(dots.px[i + c] - meadow.px[i + c]) / 3;
  }
  return { n, gap: sum / n };
});

test.describe('U1', () => {
  test('the character has the same colours on the dot stage as on the meadow (it was bleached to white and blue)', async ({ page }) => {
    await builder(page, 'characters/extra/vivi.vrm');
    await waitCharacter(page);
    const r = await colourGap(page);
    test.info().annotations.push({ type: 'colour gap', description: JSON.stringify(r) });
    expect(r.n).toBeGreaterThan(2000);
    expect(r.gap).toBeLessThan(6);
  });

  test('the engineering stage keeps its own light', async ({ page }) => {
    await builder(page);
    const rim = () => page.evaluate(() => { const ps = (window as any).__spatial.app.scenes.proof; return +(ps.rim.intensity / (ps.unit * ps.unit)).toFixed(3); });
    expect(await rim()).toBe(0);
    await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setPresentation(false));
    expect(await rim()).toBe(40);
    await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setPresentation(true));
    expect(await rim()).toBe(0);
  });

  test.describe('download', () => {
    test.use({ serviceWorkers: 'block' }); // the page itself reads the server's answer
    test('the percentage is true when the server compresses the file (GitHub Pages does; it went up to 157 %)', async ({ page }) => {
      test.skip(!existsSync('dist/index.html'), 'needs a production build in dist/');
      const BASE = '/spatial-hologram-webapp/';
      const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };
      const server = createServer((q, r) => {
        const path = decodeURIComponent((q.url ?? '/').split('?')[0]);
        const file = join('dist', path.slice(BASE.length) || 'index.html');
        if (!path.startsWith(BASE) || !existsSync(file) || !statSync(file).isFile()) return void r.writeHead(404).end();
        const body = gzipSync(readFileSync(file), { level: 1 });
        r.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-encoding': 'gzip', 'content-length': body.length });
        r.end(body);
      });
      await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
      try {
        await builder(page, '', `http://localhost:${(server.address() as AddressInfo).port}${BASE}`);
        await waitCharacter(page);
        const r = await page.evaluate(async () => {
          const a = (window as any).__spatial.app, seen: number[] = [];
          let v = 0;
          Object.defineProperty(a, 'characterProgress', { configurable: true, get: () => v, set: (x: number) => { v = x; seen.push(x); } });
          await a.loadCharacter('characters/extra/mint.vrm', 'Mint');
          return { url: a.characterUrl, seen };
        });
        expect(r.url).toBe('characters/extra/mint.vrm');
        expect(r.seen.length).toBeGreaterThan(2);
        expect(Math.max(...r.seen)).toBeLessThanOrEqual(1);
        expect(r.seen.at(-2)).toBeGreaterThan(0.9); // the last step of the download itself, before "ready" sets 1
      } finally {
        server.closeAllConnections();
        await new Promise<void>((ok) => server.close(() => ok()));
      }
    });
  });
});
