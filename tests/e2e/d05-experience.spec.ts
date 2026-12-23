import { expect, test, type Page } from '@playwright/test';
import { drawn } from './helpers';

/** Directive 05.1: consumer flow, show presentation, controls clear of the character */
const CAL = { version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false };

async function consumer(page: Page, extra: Record<string, unknown> = {}) {
  await page.addInitScript(([cal]) => {
    if (!localStorage.getItem('spatial-hologram.calibration')) localStorage.setItem('spatial-hologram.calibration', JSON.stringify(cal));
  }, [{ ...CAL, ...extra }] as const);
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  // a valid crease line for this viewport + a complete camera calibration = a returning, calibrated user
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ foldYCss: Math.round(w.app.viewport.h / 2), foldBasisHCss: w.app.viewport.h });
    for (const role of ['inner', 'outer', 'other']) w.app.calibration.updateCamera(role, { axisCalibrated: true, axisVersion: 3, directionConfirmed: true, centreCalibrated: true, centreBasisWmm: w.app.layout.viewportM.w * 1000 }, false);
    w.setup.go('home');
  });
}

/** screen position of a world point on whichever display plane the eye→point ray crosses */
const PROJECT = `(P) => { const a = window.__spatial.app; const E = a.eye; const sub=(x,y)=>[x[0]-y[0],x[1]-y[1],x[2]-y[2]]; const dot=(x,y)=>x[0]*y[0]+x[1]*y[1]+x[2]*y[2]; const cross=(x,y)=>[x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]]; const d=sub(P,E); for (const p of a.layout.planes){ const u=sub(p.plane.pb,p.plane.pa), v=sub(p.plane.pc,p.plane.pa), n=cross(u,v); const den=dot(n,d); if(Math.abs(den)<1e-12) continue; const t=dot(n,sub(p.plane.pa,E))/den; if(t<=0) continue; const X=[E[0]+d[0]*t,E[1]+d[1]*t,E[2]+d[2]*t]; const w=sub(X,p.plane.pa); const su=dot(w,u)/dot(u,u), sv=dot(w,v)/dot(v,v); if(su<-0.01||su>1.01||sv<-0.01||sv>1.01) continue; return [p.rect.x+su*p.rect.w, p.rect.y+(1-sv)*p.rect.h]; } return null; }`;

/**
 * Wait for `s` seconds of ANIMATION time: the app advances its easing by min(0.1 s, frame dt) per frame, so on
 * a slow software-GL runner 5 wall seconds can be far less than 5 animation seconds. The acceptance limits
 * below are unchanged; the budget is the same number of seconds, counted the way the product counts them
 * (on a 60 fps device animation time = wall time).
 */
async function animWait(page: Page, s: number) {
  await page.evaluate((s) => new Promise<void>((res) => {
    let acc = 0;
    let last = performance.now();
    const tick = (t: number) => {
      acc += Math.min(0.1, Math.max(0, (t - last) / 1000));
      last = t;
      if (acc >= s) res();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), s);
}

test('U1 (D06 builder): calibrated user: 開始體驗 → 場景 → 角色 + 動作 → 設定 → 開始展示 (calibration reused, nothing re-asked)', async ({ page }) => {
  test.setTimeout(90_000);
  await consumer(page);
  await page.getByTestId('home-start').click();
  await expect(page.getByTestId('builder-scene')).toBeVisible();
  await page.getByTestId('scene-card-garden').click();
  expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.gardenActive)).toBe(true);
  await page.getByTestId('scene-card-meadow').click();
  expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.gardenActive)).toBe(false);
  await page.getByTestId('builder-next').click();
  await expect(page.getByTestId('builder-character')).toBeVisible();
  await page.getByTestId('char-card-vivi').click();
  await expect.poll(() => page.evaluate(() => { const a = (window as any).__spatial.app; return a.characterState === 'ready' && a.characterUrl; }), { timeout: 60_000 }).toBe('characters/extra/vivi.vrm');
  await page.getByTestId('motion-cat-interact').click();
  await page.getByTestId('motion-Wave').click();
  await page.getByTestId('builder-next').click();
  await expect(page.getByTestId('builder-settings')).toBeVisible();
  await page.getByTestId('opt-tracking').click(); // no camera in CI: fixed viewpoint
  await page.getByTestId('builder-go').click();
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.setup.step)).toBe('show');
  const st = await page.evaluate(() => { const a = (window as any).__spatial.app; return { motion: a.scenes.proof.charMotion, url: a.characterUrl, complete: a.cal.setupComplete, shown: a.scenes.proof.showingCharacter }; });
  expect(st).toMatchObject({ motion: 'Wave', url: 'characters/extra/vivi.vrm', complete: true, shown: true });
  await expect(page.getByTestId('consumer-bar')).toBeVisible();
  // back: 上一步 on the first builder page returns home
  await page.getByTestId('bar-back').click();
  await page.getByTestId('home-start').click();
  await page.getByTestId('builder-back').click();
  await expect(page.getByTestId('home-start')).toBeVisible();
});

test('S1 / C2: the show hides posts, spheres and dots, faces the viewer and is alive; developer mode keeps the engineering stage', async ({ page }) => {
  await consumer(page);
  await page.evaluate(() => (window as any).__spatial.setup.go('show'));
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 30_000 });
  const a1 = await page.evaluate(async () => {
    const a = (window as any).__spatial.app;
    await a.setTrackingMode('MANUAL SIMULATION');
    a.tracking.simAuto = false;
    const ps = a.scenes.proof;
    const ch = a.character;
    const sample = () => ({ blink: ch.vrm.expressionManager.getValue('blink'), chest: ch.vrm.humanoid.getNormalizedBoneNode('chest')?.rotation.x ?? 0, headY: ch.vrm.humanoid.getNormalizedBoneNode('head').rotation.y });
    a.tracking.simEye = [-0.1, 0.25, 0.42];
    await new Promise((r) => setTimeout(r, 1500));
    const left = sample();
    a.tracking.simEye = [0.1, 0.25, 0.42];
    await new Promise((r) => setTimeout(r, 1500));
    const right = sample();
    const blinks: number[] = [];
    for (let i = 0; i < 50; i++) { await new Promise((r) => setTimeout(r, 100)); blinks.push(ch.vrm.expressionManager.getValue('blink')); }
    return { pres: ps.presentation, refs: ps.refs.visible && ps.refs.children.length > 0, backdrop: ps.backdrop, dots: Object.values(ps.dots).some((g: any) => g.visible && g.children.length > 0), yaw: ps.charHolder.rotation.y, staticMode: ch.staticMode, lookAt: !!ch.vrm.lookAt.target, smile: ch.vrm.expressionManager.getValue('happy'), left, right, maxBlink: Math.max(...blinks), decor: ps.garden && { bugs: ps.garden.butterflyCount, lanterns: ps.garden.root.getObjectsByProperty('name', 'garden-lantern').length, branch: ps.garden.root.getObjectsByProperty('name', 'garden-branch').length } };
  });
  expect(a1).toMatchObject({ pres: true, refs: false, backdrop: 'black', dots: false, yaw: 0, staticMode: false, lookAt: true, decor: { bugs: 0, lanterns: 2, branch: 1 } });
  expect(a1.smile).toBeGreaterThan(0.2);
  expect(a1.maxBlink).toBeGreaterThan(0.5); // blinks within 5 s
  expect(a1.left.headY).toBeLessThan(a1.right.headY - 0.02); // the head follows the viewer (eye -x → turn toward -x)
  // engineering mode: the reference stage is back, the character frozen in its reference pose
  const dev = await page.evaluate(async () => {
    const a = (window as any).__spatial.app;
    a.calibration.update({ developerMode: true });
    await new Promise((r) => setTimeout(r, 300));
    const ps = a.scenes.proof;
    return { pres: ps.presentation, refs: ps.refs.visible && ps.refs.children.length > 0, backdrop: ps.backdrop, dots: Object.values(ps.dots).some((g: any) => g.visible && g.children.length > 0), garden: !!ps.garden, staticMode: a.character.staticMode };
  });
  expect(dev).toEqual({ pres: false, refs: true, backdrop: 'hybrid', dots: true, garden: false, staticMode: true });
});

test('U2: the show bar and any open option strip never cover the character (head → feet, all motions, several eyes)', async ({ page }) => {
  test.setTimeout(90_000);
  await consumer(page);
  await page.evaluate(() => (window as any).__spatial.setup.go('show'));
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 30_000 });
  const box = await page.evaluate(async (PROJECT) => {
    const a = (window as any).__spatial.app;
    const proj = new Function('return ' + PROJECT)();
    await a.setTrackingMode('MANUAL SIMULATION');
    a.tracking.simAuto = false;
    let maxY = -1e9, minY = 1e9;
    for (const e of [[0, 0.25, 0.42], [-0.08, 0.25, 0.42], [0.08, 0.25, 0.42], [0, 0.18, 0.35], [0, 0.32, 0.5]]) {
      a.tracking.simEye = e;
      a.eye = e;
      for (const m of ['Idle', 'Wave', 'Step', 'Reach', 'Dance: Groove', 'Dance: Full Turn']) {
        a.scenes.proof.playMotion(m);
        for (let i = 0; i < 40; i++) {
          a.character.update(0.06);
          a.character.vrm.scene.updateMatrixWorld(true);
          for (const b of ['head', 'leftFoot', 'rightFoot', 'leftToes', 'rightToes', 'leftHand', 'rightHand']) {
            const n = a.character.vrm.humanoid.getRawBoneNode(b);
            if (!n) continue;
            const v = n.getWorldPosition(n.position.clone());
            const p = proj([v.x, v.y, v.z]);
            if (!p) continue;
            maxY = Math.max(maxY, p[1]);
            minY = Math.min(minY, p[1]);
          }
        }
      }
    }
    return { minY, maxY };
  }, PROJECT);
  // the foot joint is at the ankle: allow the sole + shoe below it
  const feet = box.maxY + 12;
  const top = async (sel: string) => (await page.locator(sel).boundingBox())!.y;
  expect(await top('[data-testid=consumer-bar]')).toBeGreaterThan(feet);
  // Directive 06: every consumer sheet (switch tabs, settings); the full pixel-truth check is Journey E
  for (const [open, tab] of [['bar-switch', 'sw-tab-char'], ['bar-switch', 'sw-tab-motion'], ['bar-switch', 'sw-tab-facing'], ['bar-more', null]] as const) {
    if ((await page.evaluate(() => (window as any).__spatial.consumer.state.sheet)) !== (open === 'bar-more' ? 'settings' : 'switch')) await page.getByTestId(open).click();
    if (tab) await page.getByTestId(tab).click();
    await page.waitForTimeout(300);
    expect(await top('.csheet.open'), `${open} ${tab}`).toBeGreaterThan(feet);
  }
});

// ---------------------------------------------------------------- Directive 05: touch rotation (AC-01 … AC-10)
/**
 * `light`: for tests about ANGLES and state only — low quality and the dot stage are set on Home, where nothing is drawn, so
 * the meadow (vertex-bound: ≈ 1.3 fps on a CI runner without a GPU) never reaches the show. Pixel tests never use it.
 */
async function toShowSim(page: Page, light = false) {
  await consumer(page);
  if (light) await page.evaluate(() => { const a = (window as any).__spatial.app; a.setQualityPreference('low'); a.scenes.proof.setConsumerScene('dots'); });
  await page.evaluate(() => (window as any).__spatial.setup.go('show'));
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 30_000 });
  if (light) expect(await page.evaluate(() => { const a = (window as any).__spatial.app; return { scene: a.scenes.proof.consumerScene, garden: !!a.scenes.proof.garden, level: a.perf.current.level }; })).toEqual({ scene: 'dots', garden: false, level: 1 });
  await page.evaluate(async () => {
    const a = (window as any).__spatial.app;
    await a.setTrackingMode('MANUAL SIMULATION');
    a.tracking.simAuto = false;
    a.tracking.simEye = [0, 0.25, 0.42];
  });
  // wait until a frame has actually USED the new eye (a fixed wait read the previous eye on a slow runner)
  await page.waitForFunction(() => (window as any).__spatial.app.eye.join() === '0,0.25,0.42', null, { timeout: 30_000 });
  await page.waitForTimeout(300);
}
/** screen point of a character bone (where a finger would press) */
async function bonePoint(page: Page, bone = 'chest'): Promise<[number, number]> {
  return page.evaluate(([PROJECT, bone]) => {
    const a = (window as any).__spatial.app;
    const n = a.character.vrm.humanoid.getRawBoneNode(bone);
    const v = n.getWorldPosition(n.position.clone());
    return new Function('return ' + PROJECT)()([v.x, v.y, v.z]);
  }, [PROJECT, bone] as const);
}
async function drag(page: Page, from: [number, number], dx: number, steps = 24) {
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(from[0] + (dx * i) / steps, from[1] + Math.sin(i) * 2);
  await page.mouse.up();
}
const world = (page: Page) => page.evaluate(() => {
  const a = (window as any).__spatial.app;
  const ps = a.scenes.proof;
  const m = (o: any) => { o.updateMatrixWorld(true); return Array.from(o.matrixWorld.elements as number[]).map((x) => +x.toFixed(9)).join(','); };
  return { stage: m(ps.stage), garden: ps.garden ? m(ps.garden.root) : '', planes: JSON.stringify(a.layout.planes.map((p: any) => p.plane)), eye: a.eye.join(','), loops: a.loopStarts };
});
/** the dot stage at low quality: on software GL about 8 frames / s, the meadow at automatic quality 1.3 (measured 2026-12-22) */
/** Directive 06: directions live in the show's 切換內容 sheet (方向 tab) */
async function openFacing(page: Page) {
  if ((await page.evaluate(() => (window as any).__spatial.consumer.state.sheet)) !== 'switch') await page.getByTestId('bar-switch').click();
  await page.getByTestId('sw-tab-facing').click();
}
const yawOf = (page: Page) => page.evaluate(() => { const ps = (window as any).__spatial.app.scenes.proof; return { user: ps.userYaw, holder: ps.charHolder.rotation.y }; });

test('AC-01 … AC-06, AC-08, AC-10: one-finger drag turns only the character, 360° continuous, kept on release, also while paused', async ({ page }) => {
  test.setTimeout(120_000); // software GL under parallel load: each pointer move waits for a slow frame
  await toShowSim(page);
  expect(await yawOf(page)).toEqual({ user: 0, holder: 0 }); // AC-01 faces the calibrated centre viewer
  const w0 = await world(page);
  const p = await bonePoint(page);
  await drag(page, p, 360); // AC-02: 360 px = one full turn
  const y1 = await yawOf(page);
  expect(y1.user).toBeGreaterThan(Math.PI * 2 - 0.25);
  expect(y1.holder).toBeCloseTo(y1.user, 6);
  await page.waitForTimeout(600);
  expect((await yawOf(page)).user).toBeCloseTo(y1.user, 6); // AC-03 kept, no auto re-centre
  const after = await page.evaluate(() => { const a = (window as any).__spatial.app; return { reacting: a.character.reacting, hidden: document.body.classList.contains('ui-hidden'), gesture: (window as any).__spatial.ui.gesture }; });
  expect(after).toEqual({ reacting: false, hidden: false, gesture: 'idle' }); // AC-08 no greeting, no hide
  expect(await world(page)).toEqual(w0); // AC-05 / AC-06 / AC-10: world, projection, eye, loop untouched
  // AC-04: paused → still turns; the show clock does not move
  await page.getByTestId('bar-play').click();
  const t0 = await page.evaluate(() => (window as any).__spatial.app.sceneTime);
  await drag(page, await bonePoint(page), -90);
  const y2 = await yawOf(page);
  expect(y2.user).toBeLessThan(y1.user - 1.2);
  expect(await page.evaluate(() => (window as any).__spatial.app.sceneTime)).toBe(t0);
  // a drag on empty stage never turns the character; a drag never becomes half of a double tap
  await drag(page, [30, 300], 200);
  expect((await yawOf(page)).user).toBeCloseTo(y2.user, 6);
  await page.getByTestId('bar-play').click();
  // AC-08: a tap on the character still greets
  const q = await bonePoint(page);
  await page.mouse.click(q[0], q[1]);
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.character.reacting)).toBe(true);
});

test('AC-05 drag across the fold, multi-touch / cancel never rotates or taps; quick directions; rotation survives motion, relayout, performance', async ({ page }) => {
  test.setTimeout(120_000);
  await toShowSim(page, true);
  // a press on the head (upper display) dragged down across the fold keeps turning
  const head = await bonePoint(page, 'head');
  await page.mouse.move(head[0], head[1]);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(head[0] + i * 6, head[1] + i * 18);
  await page.mouse.up();
  expect((await yawOf(page)).user).toBeGreaterThan(1.8);
  // pointercancel mid-drag: no tap afterwards, state idle
  const r = await page.evaluate(() => {
    const c = (window as any).__spatial.app.renderer.canvas as HTMLCanvasElement;
    const ev = (type: string, x: number, id = 7) => c.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: 500, bubbles: true, isPrimary: id === 7 }));
    ev('pointerdown', 300); ev('pointerdown', 340, 8); // second finger → cancelled
    ev('pointerup', 340, 8); ev('pointerup', 300);
    const g1 = (window as any).__spatial.ui.gesture;
    ev('pointerdown', 300); ev('pointercancel', 300);
    return { g1, g2: (window as any).__spatial.ui.gesture, reacting: (window as any).__spatial.app.character.reacting };
  });
  expect(r).toEqual({ g1: 'idle', g2: 'idle', reacting: false });
  // quick directions (shortest way round, eased, also paused)
  await openFacing(page);
  await page.getByTestId('sw-facing-back').click();
  await expect.poll(async () => Math.cos((await yawOf(page)).user - Math.PI)).toBeGreaterThan(0.9999);
  await page.getByTestId('sw-facing-front').click();
  await expect.poll(async () => Math.cos((await yawOf(page)).user)).toBeGreaterThan(0.9999);
  await page.evaluate(() => { (window as any).__spatial.app.tracking.simEye = [0.12, 0.25, 0.42]; });
  await page.waitForTimeout(400);
  await page.getByTestId('sw-facing-me').click();
  await expect.poll(async () => +(await yawOf(page)).user.toFixed(2)).toBeGreaterThan(0.25); // turned towards +x
  // AC-05 rotation state survives motion switches, relayout and a performance (composition: user + anim)
  await page.getByTestId('sw-facing-right').click();
  await animWait(page, 5);
  expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.yawGoal)).toBe(null); // easing finished
  expect(Math.cos((await yawOf(page)).user - Math.PI / 2)).toBeGreaterThan(0.99999);
  const u = (await yawOf(page)).user;
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.playMotion('Dance: Groove'));
  const vp = page.viewportSize()!;
  await page.setViewportSize({ width: vp.width - 20, height: vp.height });
  await page.waitForTimeout(800);
  expect((await yawOf(page)).user).toBeCloseTo(u, 6);
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setPerformanceTime(0.1));
  const perf = await yawOf(page);
  expect(perf.holder).toBeCloseTo(u, 3); // the performance starts at the user's angle
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.stopPerformance());
  expect((await yawOf(page)).holder).toBeCloseTo(u, 6);
});

test('AC-07: eye contact and head follow inside the natural range; turned away → follow fades, no head twist', async ({ page }) => {
  test.setTimeout(60_000);
  await toShowSim(page, true);
  const st = () => page.evaluate(() => { const ch = (window as any).__spatial.app.character; const hd = ch.vrm.humanoid.getNormalizedBoneNode('head'); return { w: ch.followWeight, eyes: !!ch.vrm.lookAt.target, headY: hd.rotation.y }; });
  await animWait(page, 5);
  expect((await st()).w).toBeGreaterThan(0.9);
  expect((await st()).eyes).toBe(true);
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setFacing('back'));
  await animWait(page, 5);
  expect((await st()).w).toBeLessThan(0.05);
  const back = await st();
  expect(back.eyes).toBe(false);
  expect(Math.abs(back.headY)).toBeLessThan(0.6); // only the motion's own head turn, no follow over the shoulder
  await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setFacing('front'));
  await animWait(page, 5);
  expect((await st()).w).toBeGreaterThan(0.9);
});

test('AC-09 imported VRM turns too; engineering mode keeps the fixed reference angle and no drag', async ({ page }) => {
  test.setTimeout(90_000);
  await toShowSim(page, true);
  await page.evaluate(async () => {
    const a = (window as any).__spatial.app;
    const blob = await (await fetch('characters/extra/vita.vrm')).blob();
    await a.loadCharacter(URL.createObjectURL(blob), 'my.vrm', true);
  });
  await page.waitForFunction(() => { const a = (window as any).__spatial.app; return a.importedCharacter && a.scenes.proof.showingCharacter; });
  await page.waitForTimeout(300);
  await drag(page, await bonePoint(page), 90);
  expect((await yawOf(page)).user).toBeGreaterThan(1.2);
  await page.evaluate(() => (window as any).__spatial.app.calibration.update({ developerMode: true }));
  await page.waitForTimeout(300);
  const eng = await yawOf(page);
  expect(eng.holder).toBeCloseTo(-0.35, 6);
  await drag(page, await bonePoint(page), 90);
  expect((await yawOf(page)).holder).toBeCloseTo(-0.35, 6);
});

// ---------------------------------------------------------------- Directive 05: built-in character library
/**
 * Owner 2026-12-12: 「方向」 strip — every choice did nothing. Cause: developer mode keeps the fixed reference angle
 * (AC-09) but the strip still offered the buttons. Now a locked strip says why, its buttons are disabled, and
 * one tap unlocks it; after that the same buttons turn the character.
 */
const wrap = (r: number) => Math.atan2(Math.sin(r), Math.cos(r));
test.describe('directions (angles, no pixels → the light stage)', () => {
test.use({ deviceScaleFactor: 1 });
test('方向 strip: locked in developer mode says why + disables; 關閉開發者模式 unlocks and the buttons turn the character', async ({ page }) => {
  test.setTimeout(90_000);
  await toShowSim(page, true);
  await page.evaluate(() => (window as any).__spatial.app.calibration.update({ developerMode: true }));
  await page.getByTestId('show-facing').click();
  const panel = page.getByTestId('show-panel');
  await expect(panel.locator('h3')).toHaveText('方向：開發者模式下角色固定喺參考角度');
  for (const id of ['facing-left', 'facing-back', 'facing-me', 'watch-viewer']) await expect(page.getByTestId(id)).toBeDisabled();
  // a drag in developer mode does not turn it either — but says so once, with the same one-tap way out
  await page.getByTestId('show-facing').click(); // close the strip so the stage is free
  // the notice shows for 8 s from the first centimetre of the drag: watched while dragging (slow software GL)
  const notice = expect(page.locator('.toasts')).toContainText('開發者模式下角色固定喺參考角度', { timeout: 60_000 });
  await drag(page, await bonePoint(page), 90, 4); // few steps: on software GL each takes a frame, 24 outlast the notice
  await notice;
  await page.locator('.toasts button', { hasText: '關閉開發者模式' }).click();
  expect(await page.evaluate(() => (window as any).__spatial.app.cal.developerMode)).toBe(false);
  await drag(page, await bonePoint(page), 90, 8);
  expect(Math.abs((await yawOf(page)).user)).toBeGreaterThan(1.2); // the same drag turns it now
  await page.evaluate(() => (window as any).__spatial.app.calibration.update({ developerMode: true }));
  await page.getByTestId('show-facing').click();
  await page.getByTestId('facing-unlock').click();
  expect(await page.evaluate(() => (window as any).__spatial.app.cal.developerMode)).toBe(false);
  // Directive 06: developer mode off → the engineering strip goes; the consumer 方向 controls turn the character
  await expect(page.getByTestId('show-bar')).toBeHidden();
  await openFacing(page);
  await page.getByTestId('sw-facing-left').click();
  await animWait(page, 5);
  expect(wrap((await yawOf(page)).holder - (-Math.PI / 2))).toBeCloseTo(0, 3); // same facing (angles are continuous, 360° apart = same)
  // (the perceptual tests and their lock are developer-only since Directive 06 §10; in developer mode the
  //  developer lock above takes precedence, so that lock message is no longer reachable from the UI)
});
});

test('library: real-render thumbnails, one tap → download progress → on stage; remembered; GPU memory released on switch', async ({ page }) => {
  test.setTimeout(120_000);
  await consumer(page);
  await page.getByTestId('home-start').click();
  await page.getByTestId('builder-next').click();
  const cards = page.locator('.char-card2');
  await expect(cards).toHaveCount(6);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.char-card2 img')].every((i) => (i as HTMLImageElement).naturalWidth > 100))).toBe(true);
  await page.evaluate(() => { (window as any).__progress = []; (window as any).__spatial.app.on((w: string) => { if (w === 'character-progress') (window as any).__progress.push((window as any).__spatial.app.characterProgress); }); });
  // controlled segmented download (same on every engine): a localhost transfer can arrive in one event, so the
  // REAL file bytes are fetched and handed to the app as a stream of 16 chunks, 60 ms apart, with Content-Length —
  // the app's own progress path (three.js FileLoader reader → app.characterProgress) is what is measured
  await page.evaluate(() => {
    const w = window as any;
    w.__origFetch = window.fetch;
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const r = await w.__origFetch(input, init);
      if (!url.includes('characters/extra/mint.vrm')) return r;
      const buf = new Uint8Array(await r.arrayBuffer());
      const N = 16;
      let i = 0;
      const body = new ReadableStream({
        async pull(c) {
          if (i >= N) return c.close();
          await new Promise((res) => setTimeout(res, 60));
          c.enqueue(buf.slice(Math.floor((i * buf.length) / N), Math.floor(((i + 1) * buf.length) / N)));
          i++;
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Length': String(buf.length), 'Content-Type': 'application/octet-stream' } });
    };
  });
  await page.getByTestId('char-card-mint').click();
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.characterUrl), { timeout: 60_000 }).toBe('characters/extra/mint.vrm');
  const prog: number[] = await page.evaluate(() => (window as any).__progress);
  await page.evaluate(() => { window.fetch = (window as any).__origFetch; });
  expect(prog.length).toBeGreaterThan(1); // intermediate progress shown during the download
  expect(Math.min(...prog)).toBeLessThan(1);
  await expect(page.getByTestId('char-card-mint')).toHaveAttribute('aria-pressed', 'true');
  // GPU resources: switching away and back returns to the same counts (one model in memory)
  const mem = () => page.evaluate(() => { const m = (window as any).__spatial.app.renderer.renderer.info.memory; return [m.geometries, m.textures]; });
  // a fixed quality: 自動 may drop to the level without a shadow map between two counts (2 textures fewer)
  await page.evaluate(() => (window as any).__spatial.app.setQualityPreference('medium'));
  await page.evaluate(() => (window as any).__spatial.setup.go('show'));
  await page.waitForTimeout(1000);
  const m1 = await mem();
  await page.evaluate(async () => { await (window as any).__spatial.app.loadCharacter('characters/extra/vivi.vrm', 'Vivi'); });
  await page.waitForTimeout(1000);
  await page.evaluate(async () => { await (window as any).__spatial.app.loadCharacter('characters/extra/mint.vrm', 'Mint'); });
  await page.waitForTimeout(1000);
  expect(await mem()).toEqual(m1);
  // remembered across launches
  await page.reload();
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  await page.evaluate(() => (window as any).__spatial.setup.go('show'));
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.characterUrl), { timeout: 60_000 }).toBe('characters/extra/mint.vrm');
});

test.describe('directions (angles, no pixels → the light stage)', () => {
test.use({ deviceScaleFactor: 1 });
test('一直望住我: on → the body keeps turning to the viewer (eyes + head stay on); a drag switches it off', async ({ page }) => {
  test.setTimeout(90_000);
  await toShowSim(page, true);
  await openFacing(page);
  await expect(page.getByTestId('sw-watch')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('sw-watch').click();
  await expect(page.getByTestId('sw-watch')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('sheet-close').click(); // free the stage for the drag below
  for (const x of [0.12, -0.12]) {
    await page.evaluate((x) => { (window as any).__spatial.app.tracking.simEye = [x, 0.25, 0.42]; }, x);
    await animWait(page, 8);
    // the target from the eye the app is ACTUALLY using now (computing it right after setting simEye read the
    // previous eye — the frame had not sampled the new one yet)
    const now = await page.evaluate(() => { const a = (window as any).__spatial.app; const p = a.scenes.proof.charHolder.getWorldPosition(a.scenes.proof.charHolder.position.clone()); return { eyeX: a.eye[0], want: Math.atan2(a.eye[0] - p.x, a.eye[2] - p.z) }; });
    expect(now.eyeX).toBeCloseTo(x, 6); // the viewer really moved
    expect(Math.abs((await yawOf(page)).user - now.want)).toBeLessThan(0.03);
    expect(await page.evaluate(() => (window as any).__spatial.app.character.followWeight)).toBeGreaterThan(0.9);
  }
  // the choice is remembered
  expect(await page.evaluate(() => localStorage.getItem('spatial-hologram.watch-viewer'))).toBe('1');
  // a manual drag wins: the toggle goes off and the angle stays where the finger left it
  await drag(page, await bonePoint(page), 120, 8);
  await openFacing(page);
  await expect(page.getByTestId('sw-watch')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('sheet-close').click();
  const u = (await yawOf(page)).user;
  await page.waitForTimeout(800);
  expect((await yawOf(page)).user).toBeCloseTo(u, 6);
});
});

/**
 * Owner 2026-12-11: the meadow on the upper and the lower display had different colours — one meadow read as
 * two flat sheets. The same ground seen from the same eye must have the same colour on both sides of the fold:
 * median colour of a band just above vs just below the crease, left and right of the character.
 */
test('meadow: same colour just above and just below the fold (no colour step at the crease)', async ({ page }) => {
  test.setTimeout(90_000);
  await consumer(page);
  await page.evaluate(() => (window as any).__spatial.setup.go('show'));
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 30_000 });
  const fold = await page.evaluate(async () => {
    const w = (window as any).__spatial;
    await w.app.setTrackingMode('MANUAL SIMULATION');
    w.app.tracking.simAuto = false;
    w.ui.setHidden(true);
    return { y: w.app.layout.foldYCss as number, w: w.app.viewport.w as number };
  });
  await page.waitForTimeout(800);
  await drawn(page);
  const png = await page.screenshot();
  await page.screenshot({ path: test.info().outputPath('meadow-fold.png') });
  const r = await page.evaluate(async ([b64, fold]) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0);
    const k = img.width / fold.w; // device pixels per css px
    const med = (x0: number, x1: number, y0: number, y1: number) => {
      const d = x.getImageData(Math.round(x0 * k), Math.round(y0 * k), Math.round((x1 - x0) * k), Math.round((y1 - y0) * k)).data;
      const ch: number[][] = [[], [], []];
      for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) ch[j].push(d[i + j]);
      return ch.map((a) => a.sort((p, q) => p - q)[a.length >> 1]);
    };
    // the step AT the crease, not the objects near it: the fold line is cut into 16 css-px segments (side
    // columns only — the character stands in the middle); per segment the median colour just above vs just
    // below; the systematic step = the median of the per-segment values (a flower, stone, lantern or the
    // branch in a few segments cannot fake or hide it)
    const W = fold.w;
    const seg: { up: number[]; lo: number[] }[] = [];
    for (const [x0, x1] of [[W * 0.03, W * 0.3], [W * 0.7, W * 0.97]])
      for (let s = x0; s + 16 <= x1; s += 16) seg.push({ up: med(s, s + 16, fold.y - 24, fold.y - 4), lo: med(s, s + 16, fold.y + 4, fold.y + 24) });
    const mid = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1];
    return {
      segments: seg.length,
      up: [0, 1, 2].map((j) => mid(seg.map((q) => q.up[j]))),
      lo: [0, 1, 2].map((j) => mid(seg.map((q) => q.lo[j]))),
      step: [0, 1, 2].map((j) => mid(seg.map((q) => q.up[j] - q.lo[j]))),
      rgStep: +mid(seg.map((q) => q.up[0] / q.up[1] - q.lo[0] / q.lo[1])).toFixed(3),
    };
  }, [png.toString('base64'), fold] as const);
  test.info().annotations.push({ type: 'meadow-fold', description: JSON.stringify(r) });
  // a lit green meadow on both sides, not black / sky
  expect(r.up[1], 'upper green').toBeGreaterThan(60);
  expect(r.lo[1], 'lower green').toBeGreaterThan(60);
  expect(r.segments).toBeGreaterThanOrEqual(16);
  // same colour across the crease: every channel within 14 / 255 and the same hue balance (R/G within 0.08)
  for (let j = 0; j < 3; j++) expect(Math.abs(r.step[j]), `channel ${j} step: ${JSON.stringify(r)}`).toBeLessThanOrEqual(14);
  expect(Math.abs(r.rgStep), `R/G step: ${JSON.stringify(r)}`).toBeLessThan(0.08);
});
