import { expect, test, type Page } from '@playwright/test';
import { drawn, waitCharacter } from './helpers';

/** Upgrade U2 (docs/UPGRADE_U2_SPEC.md): 光之舞台, and a finger anywhere below the crease turns the character. */
async function builder(page: Page, scene = 'dots') {
  await page.setViewportSize({ width: 669, height: 951 });
  await page.addInitScript((scene) => {
    if (localStorage.getItem('u2-seeded')) return;
    localStorage.setItem('u2-seeded', '1');
    localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceConfirmed: true, setupComplete: true, foldYCss: 475, foldBasisHCss: 951 }));
    localStorage.setItem('spatial-hologram.welcomed', '1');
    localStorage.setItem('spatial-hologram.experience', JSON.stringify({ scene, motion: 'Static', tracking: false, controls: true, shown: true }));
  }, scene);
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  await page.getByTestId('home-start').click();
}
const go = async (page: Page) => {
  await page.getByTestId('builder-next').click();
  await page.getByTestId('builder-next').click();
  await page.getByTestId('builder-go').click();
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.setup.step)).toBe('show');
};
const yaw = (page: Page) => page.evaluate(() => (window as any).__spatial.app.scenes.proof.userYaw as number);
const stage = (page: Page) => page.evaluate(() => { const ps = (window as any).__spatial.app.scenes.proof; return { id: ps.consumerScene as string, light: ps.lightShown as boolean }; });
async function drag(page: Page, x: number, y: number, dx: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y);
  await page.mouse.up();
}
/** mean colour of the stage alone in a strip of CSS px */
async function colour(page: Page, x: number, y: number, w: number, h: number): Promise<number[]> {
  await drawn(page);
  return page.evaluate(([x, y, w, h]) => {
    const a = (window as any).__spatial.app, gl = a.renderer.renderer.getContext(), k = gl.drawingBufferHeight / innerHeight;
    a.renderer.render(a.scene, a.layout, a.eye, a.viewport.h);
    const W = Math.round(w * k), H = Math.round(h * k), px = new Uint8Array(W * H * 4);
    gl.readPixels(Math.round(x * k), Math.round((innerHeight - y - h) * k), W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const s = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) s[c] += px[i + c];
    return s.map((v) => v / (W * H));
  }, [x, y, w, h] as const);
}

test.describe('U2', () => {
  test('光之舞台: chosen in the builder, a bright violet wall and floor meet in light at the crease, kept for the next visit', async ({ page }) => {
    await builder(page);
    await page.getByTestId('scene-card-light').click();
    expect(await stage(page)).toEqual({ id: 'light', light: true });
    await expect(page.getByTestId('scene-card-light')).toHaveAttribute('aria-pressed', 'true');
    await go(page);
    await waitCharacter(page);
    const wall = await colour(page, 20, 200, 120, 60), crease = await colour(page, 20, 455, 120, 40), floor = await colour(page, 20, 620, 120, 60);
    test.info().annotations.push({ type: 'colours', description: JSON.stringify({ wall, crease, floor }) });
    for (const c of [wall, floor, crease]) {
      expect(c[2], 'blue leads').toBeGreaterThan(c[0]);
      expect(c[0], 'violet, not blue').toBeGreaterThan(c[1]);
    }
    expect(wall[2]).toBeGreaterThan(50);
    expect(floor[2]).toBeGreaterThan(50);
    expect(crease[2]).toBeGreaterThan(Math.max(wall[2], floor[2]) * 1.3);
    await page.reload();
    await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
    await page.getByTestId('home-start').click();
    expect((await stage(page)).id).toBe('light');
    // the character keeps the light it has on every stage (D-079)
    expect(await page.evaluate(() => { const ps = (window as any).__spatial.app.scenes.proof; return [ps.rim.intensity, ps.fill.intensity]; })).toEqual([0, 1]);
  });

  test('the other stages, developer mode and the calibration pictures never show it', async ({ page }) => {
    await builder(page, 'light');
    await expect.poll(() => stage(page)).toEqual({ id: 'light', light: true });
    const at = (f: string) => page.evaluate((f) => { const ps = (window as any).__spatial.app.scenes.proof; new Function('ps', f)(ps); return ps.lightShown as boolean; }, f);
    expect(await at('ps.setCalibView("lines")')).toBe(false);
    expect(await at('ps.setCalibView("")')).toBe(true);
    expect(await at('ps.setCentreTarget(true)')).toBe(false);
    expect(await at('ps.setCentreTarget(false)')).toBe(true);
    expect(await at('ps.setPresentation(false)')).toBe(false);
    expect(await at('ps.setPresentation(true)')).toBe(true);
    for (const id of ['dots', 'meadow', 'garden']) {
      await page.getByTestId(`scene-card-${id}`).click();
      expect(await stage(page)).toEqual({ id, light: false });
    }
  });

  for (const scene of ['light', 'dots', 'garden'])
    test(`${scene}: a finger on the empty floor turns the character; above the crease it does not`, async ({ page }) => {
      test.setTimeout(120_000);
      await builder(page, scene);
      await go(page);
      await waitCharacter(page);
      await drag(page, 600, 700, -90);
      const y1 = await yaw(page);
      expect(y1).toBeLessThan(-1.2);
      expect(y1).toBeGreaterThan(-1.7);
      await drag(page, 40, 150, 120);
      expect(await yaw(page)).toBeCloseTo(y1, 6);
      // a short touch on the floor still hides / shows the controls and turns nothing
      await page.waitForTimeout(400);
      const hidden = () => page.evaluate(() => document.body.classList.contains('ui-hidden'));
      expect(await hidden()).toBe(false);
      await page.mouse.click(620, 640);
      await expect.poll(hidden).toBe(true);
      expect(await yaw(page)).toBeCloseTo(y1, 6);
    });

  test('during the calibration a finger on the floor turns nothing', async ({ page }) => {
    await builder(page, 'light');
    await waitCharacter(page);
    for (const step of ['plane', 'camera']) {
      await page.evaluate((s) => (window as any).__spatial.setup.go(s), step);
      const r = await page.evaluate(() => {
        const w = (window as any).__spatial, c = w.app.renderer.canvas as HTMLCanvasElement;
        const ev = (type: string, x: number) => c.dispatchEvent(new PointerEvent(type, { pointerId: 5, clientX: x, clientY: 900, bubbles: true, isPrimary: true }));
        ev('pointerdown', 620); for (let x = 600; x >= 500; x -= 20) ev('pointermove', x); ev('pointerup', 500);
        return w.app.scenes.proof.userYaw as number;
      });
      expect(r, step).toBe(0);
    }
  });
});
