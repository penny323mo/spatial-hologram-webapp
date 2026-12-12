/**
 * Directive 04.2A WP-00 — 對準摺痕: the user drags a line onto the physical crease (consumer flow,
 * no engineering parameter). Returning users from earlier versions get it once.
 */
import { expect, test, type Page } from '@playwright/test';
import { evidence } from './helpers';

const RETURNING = { version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false };

async function home(page: Page, stored: Record<string, unknown> = RETURNING) {
  await page.addInitScript((c) => {
    if (!localStorage.getItem('spatial-hologram.calibration')) localStorage.setItem('spatial-hologram.calibration', JSON.stringify(c));
  }, stored);
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
}
const st = (page: Page) => page.evaluate(() => { const w = (window as any).__spatial; return { step: w.setup.step, y: w.app.cal.foldYCss, basis: w.app.cal.foldBasisHCss, layoutY: w.app.layout.foldYCss, src: w.app.layout.foldSource, H: w.app.viewport.h }; });

test('returning user without a crease line: 開始 → 對準摺痕; drag + ▲/▼ move the split live; 對準咗 stores it with the viewport height', async ({ page }, info) => {
  await home(page);
  await page.getByTestId('home-cal-status').click();
  await expect.poll(async () => (await st(page)).step).toBe('crease');
  await expect(page.getByTestId('crease-overlay')).toBeVisible();
  const s0 = await st(page);
  expect(s0.src).toBe('estimated');
  // drag the line (anywhere outside the card) to 6 px below the estimate
  const x = 40;
  await page.mouse.move(x, s0.layoutY - 80);
  await page.mouse.down();
  await page.mouse.move(x, s0.layoutY - 20, { steps: 4 });
  await page.mouse.move(x, s0.layoutY + 6, { steps: 4 });
  await page.mouse.up();
  const s1 = await st(page);
  expect(s1.y).toBe(s0.layoutY + 6);
  expect(s1.layoutY).toBe(s0.layoutY + 6); // the scene re-split live at the dragged line
  expect(s1.src).toBe('calibrated');
  const line = (await page.getByTestId('crease-line').boundingBox())!;
  expect(Math.abs(line.y - s1.y)).toBeLessThanOrEqual(2); // the drawn line is where the split is
  for (const id of ['crease-up', 'crease-down', 'crease-ok']) {
    const b = (await page.getByTestId(id).boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.width).toBeGreaterThanOrEqual(44);
  }
  await page.getByTestId('crease-up').click();
  await page.getByTestId('crease-up').click();
  await page.getByTestId('crease-down').click();
  expect((await st(page)).y).toBe(s0.layoutY + 5);
  await page.screenshot({ path: evidence(`d042a-crease-${info.project.name}`) });
  await page.getByTestId('crease-ok').click();
  const s2 = await st(page);
  expect(s2.step).not.toBe('crease');
  expect(s2).toMatchObject({ y: s0.layoutY + 5, basis: s0.H, src: 'calibrated' });
  // persisted
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('spatial-hologram.calibration')!));
  expect(stored).toMatchObject({ foldYCss: s0.layoutY + 5, foldBasisHCss: s0.H });
});

test('略過 restores the previous state (nothing saved as aligned); a valid line is not asked again', async ({ page }) => {
  await home(page);
  await page.getByTestId('home-cal-status').click();
  await expect.poll(async () => (await st(page)).step).toBe('crease');
  await page.getByTestId('crease-up').click();
  await page.getByTestId('crease-skip').click();
  expect(await st(page)).toMatchObject({ y: null, basis: null, src: 'estimated' });
  expect((await st(page)).step).not.toBe('crease');
  // aligned once → next start goes straight on
  await page.evaluate(() => { const w = (window as any).__spatial; w.setup.go('home'); w.app.calibration.update({ foldYCss: w.app.viewport.h / 2 + 4, foldBasisHCss: w.app.viewport.h }); });
  await page.getByTestId('home-cal-status').click();
  await page.waitForTimeout(300);
  expect((await st(page)).step).not.toBe('crease');
});

test('a different viewport height invalidates the stored line → the user is asked again', async ({ page }) => {
  await home(page);
  await page.evaluate(() => { const w = (window as any).__spatial; w.app.calibration.update({ foldYCss: w.app.viewport.h / 2 + 4, foldBasisHCss: w.app.viewport.h }); });
  const vp = page.viewportSize()!;
  await page.setViewportSize({ width: vp.width, height: vp.height - 60 });
  await expect.poll(async () => (await st(page)).src, { timeout: 15_000 }).toBe('estimated'); // resize is debounced
  expect(await page.evaluate(() => (window as any).__spatial.setup.creaseNeeded)).toBe(true);
  await page.getByTestId('home-cal-status').click();
  await expect.poll(async () => (await st(page)).step).toBe('crease');
});

test('from the show: 場景 → 重新對準摺痕 → back to the show', async ({ page }) => {
  // Directive 06: 重新對準摺痕 from the show's scene panel is a developer-mode tool now
  await home(page, { ...RETURNING, foldYCss: 432, foldBasisHCss: 860, developerMode: true });
  await page.evaluate(() => (window as any).__spatial.setup.go('show'));
  await page.getByTestId('show-scene').click();
  await page.getByTestId('crease-redo').click();
  await expect.poll(async () => (await st(page)).step).toBe('crease');
  await page.getByTestId('crease-down').click();
  await page.getByTestId('crease-ok').click();
  await expect.poll(async () => (await st(page)).step).toBe('show');
  expect((await st(page)).y).toBe(433);
});

/** PR #7 review item 1: after a height change the stale stored line must not be drawn, nudged or kept */
async function staleLine(page: Page) {
  await home(page);
  await page.evaluate(() => { const w = (window as any).__spatial; w.app.calibration.update({ foldYCss: w.app.viewport.h / 2 + 4, foldBasisHCss: w.app.viewport.h }); });
  const vp = page.viewportSize()!;
  await page.setViewportSize({ width: vp.width, height: vp.height - 60 });
  await expect.poll(async () => (await st(page)).src, { timeout: 15_000 }).toBe('estimated');
  await page.getByTestId('home-cal-status').click();
  await expect.poll(async () => (await st(page)).step).toBe('crease');
  const s = await st(page);
  // the drawn line IS the projection split (not the stale stored value)
  const lineTop = await page.getByTestId('crease-line').evaluate((e) => parseFloat((e as HTMLElement).style.top));
  expect(lineTop).toBe(s.layoutY);
  return s;
}

test('stale line after a height change: 對準咗 directly stores the SHOWN split with the new height', async ({ page }) => {
  const s = await staleLine(page);
  await page.getByTestId('crease-ok').click();
  const a = await st(page);
  expect(a.y).toBe(s.layoutY);
  expect(a.basis).toBe(s.H);
  expect(a.src).toBe('calibrated');
  expect(a.layoutY).toBe(s.layoutY); // the split did not jump
  expect(await page.evaluate(() => (window as any).__spatial.setup.creaseNeeded)).toBe(false);
});

test('stale line after a height change: ▲ moves the shown split by exactly 1 px', async ({ page }) => {
  const s = await staleLine(page);
  await page.getByTestId('crease-up').click();
  const a = await st(page);
  expect(a.layoutY).toBe(s.layoutY! - 1);
  expect(a.y).toBe(s.layoutY! - 1);
  expect(a.basis).toBe(s.H);
  const lineTop = await page.getByTestId('crease-line').evaluate((e) => parseFloat((e as HTMLElement).style.top));
  expect(lineTop).toBe(a.layoutY);
});

test('stale line after a height change: drag → confirm → reload keeps it', async ({ page }) => {
  const s = await staleLine(page);
  const box = (await page.locator('body').boundingBox())!;
  await page.mouse.move(box.width / 2, s.layoutY! - 10);
  await page.mouse.down();
  await page.mouse.move(box.width / 2, s.layoutY! + 7, { steps: 4 });
  await page.mouse.up();
  await page.getByTestId('crease-ok').click();
  const a = await st(page);
  expect(a.y).toBe(s.layoutY! + 7);
  expect(a.basis).toBe(s.H);
  await page.reload();
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  const b = await st(page);
  expect(b.src).toBe('calibrated');
  expect(b.layoutY).toBe(s.layoutY! + 7);
});
