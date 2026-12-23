/**
 * Directive 04.2 WP-02 — character motions on the REAL licensed VRM (Seed-san): bones, pixels,
 * foot contact, sliding, arm clearance, shadow sync, pause, tap reaction, import / back.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { boot, frameStats } from './helpers';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot();

async function stage(page: Page) {
  await boot(page);
  await page.evaluate(() => {
    const w = (window as any).__spatial;
    w.app.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true });
    w.app.relayout();
    w.app.setScene('proof');
    w.app.scenes.proof.setHero('static');
    if (w.app.characterState === 'idle') void w.app.loadCharacter('characters/seed-san.vrm', 'Seed-san');
    w.ui.setHidden(true);
  });
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 30_000 });
}

test('every motion changes the real VRM bones AND the rendered pixels', async ({ page }) => {
  await stage(page);
  const motions = ['Idle', 'Wave', 'Greeting', 'Turn', 'Step', 'Reach', 'Dance: Groove', 'Dance: Wave Arms', 'Dance: Step Spin', 'Dance: Full Turn'];
  await page.evaluate(() => { const a = (window as any).__spatial.app; a.playing = false; a.scenes.proof.playMotion('Static'); for (let i = 0; i < 20; i++) a.character.update(0.05); });
  const ref = await frameStats(page);
  for (const m of motions) {
    const bones = await page.evaluate((m) => {
      const a = (window as any).__spatial.app;
      const ch = a.character;
      a.scenes.proof.playMotion(m);
      ch.playing = true;
      const snap = () => ['rightUpperArm', 'rightLowerArm', 'hips', 'spine', 'leftUpperLeg', 'chest'].map((b) => ch.vrm.humanoid.getRawBoneNode(b).quaternion.toArray()).flat();
      for (let i = 0; i < 30; i++) ch.update(0.05); // past the 0.45 s cross-fade
      const s1 = snap();
      for (let i = 0; i < 9; i++) ch.update(0.05);
      const s2 = snap();
      return { moving: s1.some((v: number, i: number) => Math.abs(v - s2[i]) > 1e-3), motion: ch.motion };
    }, m);
    expect(bones.motion).toBe(m);
    expect(bones.moving, m).toBe(true);
    const st = await frameStats(page);
    expect(st.sig.join(), m).not.toBe(ref.sig.join());
  }
});

test('feet on the stage, planted feet do not slide, hands clear of the torso, shadows follow the feet', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'bone analysis is engine-independent');
  test.setTimeout(120_000);
  await stage(page);
  const rows = await page.evaluate(() => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    const ch = a.character;
    const U = ps.unit;
    const PLANTED = ['Idle', 'Wave', 'Greeting', 'Reach', 'Static', 'Turn'];
    const local = (n: string) => {
      const b = ch.vrm.humanoid.getRawBoneNode(n);
      const v = b.getWorldPosition(b.position.clone());
      ps.charHolder.worldToLocal(v); // stage-local, unrotated character frame (y = 0 on the stage)
      return v;
    };
    ps.playMotion('Static');
    for (let i = 0; i < 20; i++) ch.update(0.05);
    const rest = Math.min(local('leftFoot').y, local('rightFoot').y);
    const out: any[] = [];
    for (const m of ['Static', 'Idle', 'Wave', 'Greeting', 'Turn', 'Step', 'Reach', 'Dance: Groove', 'Dance: Wave Arms', 'Dance: Step Spin', 'Dance: Full Turn']) {
      ps.playMotion(m);
      if (m === 'Greeting') ch.react('Greeting');
      for (let i = 0; i < 12; i++) ch.update(0.05);
      let minDy = Infinity, maxDy = -Infinity, slide = 0, minHand = Infinity, shadowErr = 0;
      const f0 = [local('leftFoot'), local('rightFoot')];
      for (let i = 0; i < 80; i++) {
        ch.update(0.05);
        ps.update(0);
        const fl = local('leftFoot'), fr = local('rightFoot');
        const dy = Math.min(fl.y, fr.y) - rest;
        minDy = Math.min(minDy, dy);
        maxDy = Math.max(maxDy, dy);
        slide = Math.max(slide, Math.hypot(fl.x - f0[0].x, fl.z - f0[0].z), Math.hypot(fr.x - f0[1].x, fr.z - f0[1].z));
        const chest = local('chest');
        for (const hn of ['leftHand', 'rightHand']) { const hp = local(hn); minHand = Math.min(minHand, Math.hypot(hp.x - chest.x, hp.z - chest.z)); }
        // the per-foot contact shadow sits under the foot (world → stage, same frame as the blobs)
        const v = ch.vrm.humanoid.getRawBoneNode('leftFoot').getWorldPosition(ps.blobs[0].position.clone());
        ps.stage.worldToLocal(v);
        shadowErr = Math.max(shadowErr, Math.hypot(v.x - ps.blobs[0].position.x, v.z - ps.blobs[0].position.z));
      }
      out.push({ motion: m, planted: PLANTED.includes(m), minFootMm: +(minDy * 1000).toFixed(2), maxFootMm: +(maxDy * 1000).toFixed(2), slideMm: +(slide * 1000).toFixed(2), slideU: +(slide / U).toFixed(3), minHandU: +(minHand / U).toFixed(3), shadowErrMm: +(shadowErr * 1000).toFixed(3) });
    }
    return { U, rows: out };
  });
  mkdirSync(`${EV_ROOT}/d042`, { recursive: true });
  writeFileSync(`${EV_ROOT}/d042/motion-contact.json`, JSON.stringify(rows, null, 1));
  for (const r of rows.rows) {
    expect(r.minFootMm, `${r.motion} penetration`).toBeGreaterThanOrEqual(-1); // never through the stage
    expect(r.maxFootMm, `${r.motion} floating`).toBeLessThanOrEqual(4); // lowest foot never floats
    if (r.planted) expect(r.slideU, `${r.motion} sliding`).toBeLessThan(0.03);
    expect(r.minHandU, `${r.motion} hand in torso`).toBeGreaterThanOrEqual(0.08);
    expect(r.shadowErrMm, `${r.motion} shadow lag`).toBeLessThan(0.05);
  }
});

test('pause freezes the character pose while the projection keeps following the eye', async ({ page }) => {
  await stage(page);
  const r = await page.evaluate(async () => {
    const a = (window as any).__spatial.app;
    a.scenes.proof.playMotion('Dance: Groove');
    await a.setTrackingMode('MANUAL SIMULATION');
    a.tracking.simAuto = false;
    a.togglePlay(); // pause
    const bone = () => a.character.vrm.humanoid.getRawBoneNode('rightUpperArm').quaternion.toArray().join();
    const proj = () => a.renderer.cameras.get('upper').projectionMatrix.elements.join();
    const b0 = bone(), p0 = proj();
    a.tracking.simEye = [0.06, 0.26, 0.32];
    await new Promise((r) => setTimeout(r, 600));
    return { frozen: bone() === b0, follows: proj() !== p0, playing: a.playing };
  });
  expect(r).toEqual({ frozen: true, follows: true, playing: false });
});

test('a tap on the character makes it react; a tap elsewhere does not', async ({ page }) => {
  await stage(page);
  const pt = await page.evaluate(() => {
    const a = (window as any).__spatial.app;
    const ch = a.character;
    const v = ch.vrm.humanoid.getRawBoneNode('chest').getWorldPosition(ch.root.position.clone());
    for (const pl of a.layout.planes) {
      const cam = a.renderer.cameras.get(pl.id);
      const c = v.clone().applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
      if (Math.abs(c.x) < 0.95 && Math.abs(c.y) < 0.95) return { x: pl.rect.x + ((c.x + 1) / 2) * pl.rect.w, y: pl.rect.y + ((1 - c.y) / 2) * pl.rect.h };
    }
    return null;
  });
  expect(pt).not.toBeNull();
  await page.touchscreen.tap(20, 20); // empty space while immersive → restores the UI, no reaction
  await page.waitForFunction(() => !document.body.classList.contains('ui-hidden')); // first tap processed …
  await page.waitForTimeout(450); // … and past the double-tap window
  expect(await page.evaluate(() => (window as any).__spatial.app.character.reacting)).toBe(false);
  expect(await page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.tagName, pt!)).toBe('CANVAS');
  await page.touchscreen.tap(pt!.x, pt!.y);
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.character.reacting)).toBe(true);
});

test('character choice: import a VRM file, then back to the built-in Seed-san (library chip)', async ({ page }) => {
  await stage(page);
  await page.evaluate(() => { const w = (window as any).__spatial; w.ui.setHidden(false); w.app.calibration.update({ developerMode: false }); w.setup.go('show'); });
  // Directive 06: the consumer's controls (更多 → 匯入角色, 切換 → 角色) replaced the engineering show bar
  await page.getByTestId('bar-more').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('set-import').click();
  await (await chooser).setFiles('public/characters/seed-san.vrm');
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.importedCharacter), { timeout: 30_000 }).toBe(true);
  // Directive 05: the library strip replaces 切回原裝角色 — the Seed-san chip is not pressed while an import is on stage
  await page.getByTestId('bar-switch').click();
  await page.getByTestId('sw-tab-char').click();
  await expect(page.getByTestId('sw-char-seed-san')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('sw-char-seed-san').click();
  await expect.poll(() => page.evaluate(() => (window as any).__spatial.app.importedCharacter), { timeout: 30_000 }).toBe(false);
  expect(await page.evaluate(() => (window as any).__spatial.app.scenes.proof.showingCharacter)).toBe(true);
});

/**
 * PR #7 review item 2 (AC-D42-04, ≤ 0.35 rad per frame): switching motions through the same entry the show
 * buttons use (ProofScene.playMotion) on the REAL VRM bones, every ordered pair, at three switch times;
 * the frame-to-frame change of every normalized bone rotation component stays ≤ 0.35 rad through the fade.
 */
test('motion switches on the real VRM: no frame-to-frame jump > 0.35 rad (every ordered pair)', async ({ page }) => {
  test.setTimeout(180_000);
  await stage(page);
  const r = await page.evaluate(() => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    const ch = a.character;
    const motions = ['Idle', 'Wave', 'Greeting', 'Turn', 'Step', 'Reach', 'Dance: Groove', 'Dance: Wave Arms', 'Dance: Step Spin', 'Dance: Full Turn'];
    const bones = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand', 'leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg', 'leftFoot', 'rightFoot'];
    const nodes = bones.map((b) => ch.vrm.humanoid.getNormalizedBoneNode(b)).filter(Boolean);
    const snap = () => nodes.map((n: any) => [n.rotation.x, n.rotation.y, n.rotation.z]).flat();
    const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));
    const jump = (p: number[], q: number[]) => p.reduce((m, v, i) => Math.max(m, Math.abs(wrap(q[i] - v))), 0);
    ch.playing = true;
    a.playing = true;
    let worst = { v: 0, from: '', to: '', frames: 0, at: 0 };
    for (const from of motions)
      for (const to of motions) {
        if (from === to) continue;
        for (const frames of [6, 10, 90]) {
          ps.playMotion(from);
          for (let i = 0; i < frames; i++) ch.update(1 / 60);
          let prev = snap();
          ps.playMotion(to); // the show button path (resets the clock, starts the cross-fade)
          for (let i = 0; i < 40; i++) {
            ch.update(1 / 60);
            const cur = snap();
            const j = jump(prev, cur);
            if (j > worst.v) worst = { v: j, from, to, frames, at: i };
            prev = cur;
          }
        }
      }
    return worst;
  });
  test.info().annotations.push({ type: 'worst-switch-jump-rad', description: JSON.stringify(r) });
  expect(r.v, JSON.stringify(r)).toBeLessThanOrEqual(0.35);
});
