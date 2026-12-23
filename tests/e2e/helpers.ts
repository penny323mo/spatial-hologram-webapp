import { expect, type Page } from '@playwright/test';

/**
 * Engineering tests start in Developer Mode with setup completed (consumer flow has its own spec).
 * `fresh: true` → first-launch state (home screen, no stored calibration).
 */
export async function boot(page: Page, opts: { fresh?: boolean; stage?: string } = {}) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (!opts.fresh)
    await page.addInitScript(() => {
      if (!localStorage.getItem('spatial-hologram.calibration'))
        localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceConfirmed: true, setupComplete: true, developerMode: true }));
    });
  // engineering tests use the Directive 02 control (geometry object, pure black) unless they opt in
  await page.goto(`./?${opts.stage ?? 'hero=geometry&backdrop=black'}`);
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  if (!opts.fresh)
    await page.evaluate(() => {
      const w = (window as any).__spatial;
      w.setup.go('show'); // entering show mode hides the UI (immersive) …
      w.ui.setHidden(false); // … engineering tests need the controls
    });
  return errors;
}

/** Render one frame synchronously and return mean luminance + a coarse fingerprint of the canvas. */
export async function frameStats(page: Page): Promise<{ mean: number; nonBlack: number; sig: number[] }> {
  return page.evaluate(() => {
    const a = (window as any).__spatial.app;
    a.renderer.render(a.scene, a.layout, a.eye, a.viewport.h, { prePass: a.active.prePass ? (r: any, c: any, id: string) => a.active.prePass(r, a.scene, c, id) : undefined });
    const gl = a.renderer.renderer.getContext() as WebGL2RenderingContext;
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const px = new Uint8Array(4);
    let sum = 0, nonBlack = 0;
    const sig: number[] = [];
    const N = 24;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      gl.readPixels(Math.floor(((i + 0.5) / N) * w), Math.floor(((j + 0.5) / N) * h), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const l = 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2];
      sum += l; if (l > 12) nonBlack++; sig.push(Math.round(l));
    }
    return { mean: sum / (N * N), nonBlack, sig };
  });
}

/**
 * Wait until `n` more frames are really drawn. A fixed wait before a picture or a GPU count shows the PREVIOUS state on a
 * runner without a GPU (≈ 1 s per frame). When the render loop is stopped (Home, held) nothing is coming: returns at once.
 */
export async function drawn(page: Page, n = 3): Promise<void> {
  const from = await page.evaluate(() => { const a = (window as any).__spatial.app; return a.running ? (a.loopStats.renders as number) : -1; });
  if (from < 0) return;
  await page.waitForFunction((to) => { const a = (window as any).__spatial.app; a.markDirty(); return a.loopStats.renders >= to; }, from + n, { timeout: 60_000 });
}

export const evidence = (name: string) => `test-results/evidence/${name}.png`;

export async function waitCharacter(page: Page) {
  await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready', null, { timeout: 60_000 });
}

export async function noOverflow(page: Page) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: innerWidth, sh: document.documentElement.scrollHeight, h: innerHeight }));
  expect(o.sw).toBeLessThanOrEqual(o.w);
  expect(o.sh).toBeLessThanOrEqual(o.h);
}
