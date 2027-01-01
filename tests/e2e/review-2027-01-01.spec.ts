/** Review 2027-01-01 through the built app (simulated phones; nothing here is a real-device result). */
import { expect, test, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });
const INNER = { width: 669, height: 951 };
async function open(page: Page, o: { view?: { width: number; height: number }; dual?: boolean; motion?: string; segments?: boolean } = {}) {
  const view = o.view ?? INNER, dual = o.dual ?? true;
  await page.setViewportSize(view);
  await page.addInitScript(([dual, motion, seg, v]) => {
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 }); // as on an iPhone (desktop WebKit reports 0)
    if (seg) Object.defineProperty(window, 'viewport', { value: { segments: [0, 1].map((i) => ({ x: (i * v.width) / 2, y: 0, width: v.width / 2, height: v.height })) } });
    if (localStorage.getItem('spatial-hologram.calibration')) return;
    localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceConfirmed: true, setupComplete: true, displayMode: dual ? 'dual' : 'single', ...(dual ? { deviceProfile: 'iphone-duo-inner', foldYCss: 475.5, foldBasisHCss: 951 } : {}) }));
    localStorage.setItem('spatial-hologram.welcomed', '1');
    localStorage.setItem('spatial-hologram.experience', JSON.stringify({ scene: 'light', motion, tracking: false, controls: true, shown: true }));
  }, [dual, o.motion ?? 'Idle', !!o.segments, view] as const);
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.consumer);
  await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready' || (window as any).__spatial.app.characterState === 'idle');
}
const ready = (page: Page) => page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready', null, { timeout: 60_000 });
async function toShow(page: Page) {
  await page.getByTestId('home-start').click();
  for (const id of ['builder-next', 'builder-next', 'builder-go']) await page.getByTestId(id).click();
  await ready(page);
}

for (const segments of [false, true])
  test(`1: the folded stage on its side asks for portrait, and goes on by itself (${segments ? 'segments reported' : 'no segments'})`, async ({ page }) => {
    await open(page, { view: { width: 951, height: 600 }, segments });
    await expect(page.getByTestId('turn-back')).toBeHidden(); // Home is readable either way
    await page.getByTestId('home-start').click();
    await expect(page.getByTestId('turn-back')).toBeVisible();
    await expect(page.getByTestId('turn-back')).toContainText('請將手機轉返直向');
    const box = (await page.getByTestId('turn-back').boundingBox())!;
    expect([box.width, box.height]).toEqual([951, 600]);
    await page.setViewportSize(INNER);
    await expect(page.getByTestId('turn-back')).toBeHidden();
    await expect(page.getByTestId('builder')).toBeVisible();
  });
test('1: one flat screen on its side is not stopped', async ({ page }) => {
  await open(page, { view: { width: 844, height: 390 }, dual: false });
  await page.getByTestId('home-start').click();
  await expect(page.getByTestId('builder')).toBeVisible();
  await expect(page.getByTestId('turn-back')).toBeHidden();
});

test('2: a tap greeting never passes through the T-pose', async ({ page }) => {
  await open(page);
  await toShow(page);
  await page.waitForTimeout(1200);
  const arm = await page.evaluate(async () => {
    const ch = (window as any).__spatial.app.character;
    const z = () => ch.vrm.humanoid.getNormalizedBoneNode('leftUpperArm').rotation.z as number; // the arm that does not wave
    const before = z();
    const seen: number[] = [];
    ch.react('Greeting');
    for (let t = 0; t < 2.6; t += 1 / 30) { ch.update(1 / 30); seen.push(Math.abs(z() - before)); }
    return { max: Math.max(...seen), reacting: ch.reacting };
  });
  expect(arm.reacting).toBe(false);
  expect(arm.max).toBeLessThan(0.6); // 1.2 rad away = arms stretched out
});

test('3: a saved 律動舞 really dances after a fresh start', async ({ page }) => {
  await open(page, { motion: 'Dance: Groove' });
  await toShow(page);
  const s = await page.evaluate(() => { const p = (window as any).__spatial.app.scenes.proof; return { hero: p.hero, motion: p.charMotion, shown: (window as any).__spatial.app.character.motion }; });
  expect(s).toEqual({ hero: 'dance', motion: 'Dance: Groove', shown: 'Dance: Groove' });
});

test('5: an advanced calibration that was left does not change the next start from Home', async ({ page }) => {
  await open(page);
  const mode = await page.evaluate(() => { const w = (window as any).__spatial; w.setup.mode = 'advanced'; w.setupUi.startCalibration(); return w.setup.mode; });
  expect(mode).toBe('normal');
});

test('7: 面向我 while 一直望住我 is on does not keep a paused show drawing', async ({ page }) => {
  await open(page);
  await toShow(page);
  await page.evaluate(async () => { const a = (window as any).__spatial.app, p = a.scenes.proof; await a.setTrackingMode('STATIC VIEW'); p.setWatchViewer(true); p.setFacing('me'); }); // a viewer who stays still
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.scenes.proof.busy()), { timeout: 20_000 }).toBe(false);
});

test('8: the outer display on its side: scene names are not under the buttons', async ({ page }) => {
  await open(page, { view: { width: 852, height: 340 }, dual: false });
  await page.getByTestId('home-start').click();
  await ready(page);
  await page.waitForTimeout(800);
  for (const [sel, step] of [['.scene-card b', 1], ['.char-card2 b', 2]] as const) {
    const r = await page.evaluate((s) => {
      const q = (x: string) => document.querySelector(x)!.getBoundingClientRect();
      const a = q(s), body = q('.b-body'), nav = q('.b-nav'), dock = q('.builder');
      return { inBody: a.height > 0 && a.top >= body.top - 1 && a.bottom <= body.bottom + 1, overlap: a.right > nav.left && a.bottom > nav.top && a.top < nav.bottom, navIn: nav.top >= dock.top - 1 && nav.bottom <= dock.bottom + 1 };
    }, sel);
    expect(r, `step ${step}`).toEqual({ inBody: true, overlap: false, navIn: true });
    await page.getByTestId('builder-next').click();
  }
});

test('10: the user\'s own file is not announced as a download with an invented size', async ({ page }) => {
  await open(page);
  await page.getByTestId('home-start').click();
  await ready(page);
  const text = (url: string) => page.evaluate((u) => {
    const w = (window as any).__spatial, c = w.consumer;
    w.app.characterDownload = { url: u, label: 'x', state: 'loading' };
    c.sync();
    return document.querySelector('[data-testid=char-state]')!.textContent;
  }, url);
  expect(await text('blob:http://x/1')).toBe('載入角色中…');
  expect(await text('characters/extra/vivi.vrm')).toMatch(/下載角色中… \d+%（第一次約 [\d.]+ MB/);
});

test('11: the stage comes back after the geometry validation object', async ({ page }) => {
  await open(page);
  await toShow(page);
  const lit = () => page.evaluate(() => (window as any).__spatial.app.scenes.proof.light.mesh.visible as boolean);
  expect(await lit()).toBe(true);
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setHero('geometry'));
  expect(await lit()).toBe(false);
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.playMotion('Idle'));
  expect(await lit()).toBe(true);
});
