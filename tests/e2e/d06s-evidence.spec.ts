/**
 * D06-S §S8 user-facing evidence — the SAME conditions before / after: eye path, hinge angle, character
 * (Seed-san), motion, viewport 669 × 951. For every frame: the real product frame (both displays as the phone
 * shows them) and the observer reconstruction (Virtual Observer colour mode: the folded device seen from the
 * TRUE eye, while the product rendered for its own render eye). Dynamic scenarios take the render eye from the
 * real One-Euro filter model (tests/unit/helpers/viewer-sim) — no smoothing, cutting or effects are added.
 * Before: D06_BEFORE=1 D06_BASE=<baseline build>. Frames → test-results/evidence/d06s-video/<tag>/<scenario>/.
 * Assembled afterwards with ffmpeg (scripts in the report).
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { currentFilter } from '../unit/helpers/r09-lag';
import { move, simulate, type Traj } from '../unit/helpers/viewer-sim';

test.skip(!process.env.D06_EVIDENCE, 'evidence generator: D06_EVIDENCE=1');
test.skip(({ browserName }) => browserName !== 'chromium', 'one engine');

const TAG = process.env.D06_BEFORE ? 'before' : 'after';
const OUT = `${process.env.D06_EV_OUT ?? 'test-results/evidence/d06s-video'}/${TAG}`; // frames are large: kept outside the repo
const FPS = 12;
type Path = { name: string; frames: { render: number[]; truth: number[] }[] };
const still = (s: number): Path['frames'] => Array.from({ length: Math.round(s * FPS) }, () => ({ render: [0, 0.25, 0.42], truth: [0, 0.25, 0.42] }));
const sweep = (s: number): Path['frames'] => Array.from({ length: Math.round(s * FPS) }, (_, i) => { const x = 0.1 * Math.sin((i / FPS / s) * Math.PI * 2); return { render: [x, 0.25, 0.42], truth: [x, 0.25, 0.42] }; });
/** filtered render eye vs true eye from the real filter model, resampled at FPS */
function filtered(traj: Traj, dur: number): Path['frames'] {
  const r = simulate(currentFilter, traj, dur, { side: 'left' });
  const out: Path['frames'] = [];
  for (let k = 0; k < dur * FPS; k++) {
    const t = k / FPS;
    const w = r.rows.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    out.push({ render: [...w.render], truth: [...w.truth] });
  }
  return out;
}
const reversal: Traj = (t) => { const a = Math.max(0, Math.min(0.7, t - 0.4)); const b = Math.max(0, Math.min(1.4, t - 1.1)); const c = Math.max(0, Math.min(0.7, t - 2.5)); return [-0.05 + 0.15 * a - 0.15 * b + 0.15 * c, 0.25, 0.42]; };

const SCENARIOS: { id: string; scene: 'dots' | 'meadow'; motion: string; frames: Path['frames'] }[] = [
  { id: '1-dots-fixed', scene: 'dots', motion: 'Static', frames: still(2) },
  { id: '2-dots-moving', scene: 'dots', motion: 'Static', frames: sweep(4) },
  { id: '3-meadow-moving', scene: 'meadow', motion: 'Static', frames: sweep(4) },
  { id: '4-static-ring', scene: 'dots', motion: 'Static', frames: sweep(4) },
  { id: '5-idle-ring', scene: 'dots', motion: 'Idle', frames: sweep(4) },
  { id: '6-dance-moving', scene: 'dots', motion: 'Dance: Groove', frames: filtered(move(-0.1, 0.1, 0.1), 3) },
  { id: '7-reversal-stop', scene: 'dots', motion: 'Idle', frames: filtered(reversal, 4) },
];

async function setScene(page: Page, scene: 'dots' | 'meadow', motion: string) {
  await page.evaluate(([scene, motion]) => {
    const ps = (window as any).__spatial.app.scenes.proof;
    if (ps.setConsumerScene) {
      ps.setConsumerScene(scene);
      ps.playMotion(motion);
    } else {
      // baseline: its consumer dot stage = the 空間點陣 (world) backdrop without decor — decor removed through the
      // baseline's own calibration-step switch (character stays alive); meadow = its default consumer decor
      ps.leaveTest?.();
      ps.setGarden(false);
      ps.setBackdrop(scene === 'dots' ? 'world' : 'black');
      ps.playMotion(motion);
      // the baseline re-evaluates its calibration switch on every relayout: hold it (decor off, no centre target)
      if (scene === 'dots') { ps.setCentreTarget = () => { ps.centreTarget.visible = false; }; ps.calibrating = true; ps.syncGarden(); ps.centreTarget.visible = false; }
    }
  }, [scene, motion] as const);
}

for (const sc of SCENARIOS)
  test(`evidence ${TAG}: ${sc.id}`, async ({ page }) => {
    test.setTimeout(600_000);
    await page.setViewportSize({ width: 669, height: 951 });
    await page.addInitScript(() => localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false, foldYCss: 476, foldBasisHCss: 951, hingeAngleDeg: 110, manualAngleSet: true, hingeMode: 'manual' })));
    await page.goto(process.env.D06_BASE ?? './');
    await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
    await page.evaluate(async () => {
      const w = (window as any).__spatial;
      w.setup.go('show');
      await w.app.setTrackingMode('MANUAL SIMULATION');
      w.app.tracking.simAuto = false;
      w.ui.setHidden(true);
      document.querySelectorAll('.toast, .toasts, .simpad, .restore, .hud-top, .show-hint, .cbar, .show-bar, .dev-badge').forEach((e) => ((e as HTMLElement).style.visibility = 'hidden'));
      (window as any).__vo = await w.observer();
    });
    await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready', null, { timeout: 90_000 });
    await setScene(page, sc.scene, sc.motion);
    await page.waitForTimeout(1500);
    const dir = `${OUT}/${sc.id}`;
    mkdirSync(`${dir}/product`, { recursive: true });
    mkdirSync(`${dir}/observer`, { recursive: true });
    const angle = await page.evaluate(() => (window as any).__spatial.app.angle?.angleDegrees ?? (window as any).__spatial.app.cal.hingeAngleDeg);
    for (let i = 0; i < sc.frames.length; i++) {
      const f = sc.frames[i];
      // product: the app renders for its render eye, the motion advances by one frame of animation time
      await page.evaluate(([e]) => { const a = (window as any).__spatial.app; a.tracking.simEye = e; a.eye = e; a.markDirty(); }, [f.render]);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.screenshot({ path: `${dir}/product/${String(i).padStart(4, '0')}.png` });
      // observer: the folded device seen from the TRUE eye (production rendered for the render eye)
      const img = await page.evaluate(([render, truth, angle]) => {
        const vo = (window as any).__vo;
        vo.prodDelta = [render[0] - truth[0], render[1] - truth[1], render[2] - truth[2]];
        try {
          return vo.run({ eye: truth, angleDeg: angle, size: 420, opts: { colour: true, fovScale: 2.2 } }, true).colourImages.rec as string;
        } finally {
          vo.prodDelta = null;
          (window as any).__spatial.app.relayout();
        }
      }, [f.render, f.truth, angle] as const);
      writeFileSync(`${dir}/observer/${String(i).padStart(4, '0')}.png`, Buffer.from(img.split(',')[1], 'base64'));
    }
    writeFileSync(`${dir}/path.json`, JSON.stringify({ angle, fps: FPS, frames: sc.frames }, null, 0));
    expect(sc.frames.length).toBeGreaterThan(10);
  });
