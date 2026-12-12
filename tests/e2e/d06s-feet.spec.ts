/**
 * D06-S §S6 AC-SC-02 / 04 / 05 / 06 / 07 / 08 — spatial anchoring and foot contact (docs/DIRECTIVE_06_SPEC.md).
 * World positions of the stage anchor, ring, character root, feet / toes, sole contact and contact shadow are
 * sampled from the real scene graph. Motions are stepped through the real ProofScene.update (deterministic dt);
 * 一直望住我 runs on wall-clock time (its easing is wall-clock), so that case runs in real time.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const CAL = { version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false };
const RECORD = !!process.env.D06_FEET_RECORD; // baseline / investigation run: record, no assertion

test.skip(({ browserName }) => browserName !== 'chromium', 'scene-graph measurement: one engine');

async function stage(page: Page, url?: string) {
  await page.addInitScript(([cal]) => localStorage.setItem('spatial-hologram.calibration', JSON.stringify(cal)), [CAL] as const);
  await page.goto(process.env.D06_BASE ?? './');
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  await page.evaluate(async () => {
    const w = (window as any).__spatial;
    w.setup.go('show');
    const ps = w.app.scenes.proof;
    if (ps.setConsumerScene) ps.setConsumerScene('dots');
    await w.app.setTrackingMode('MANUAL SIMULATION');
    w.app.tracking.simAuto = false;
    w.ui.setHidden(true);
  });
  if (url) await page.evaluate((u) => (window as any).__spatial.app.loadCharacter(u, u), url);
  await page.waitForFunction(() => (window as any).__spatial.app.characterState === 'ready' && (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 90_000 });
}

/** step a motion through the real scene update; eye path e(t) */
async function run(page: Page, motion: string, seconds: number, eyePath: 'fixed' | 'sweep' | 'reverse' = 'fixed', watch = false) {
  return page.evaluate(async ([motion, seconds, eyePath, watch]) => {
    const a = (window as any).__spatial.app;
    const ps = a.scenes.proof;
    a.suspend(); // the test owns the clock
    ps.setWatchViewer(watch);
    ps.playMotion(motion);
    const V = ps.charHolder.position.constructor;
    const ch = a.character;
    const bone = (n: string) => ch.vrm.humanoid.getRawBoneNode(n);
    const wp = (o: any) => o.getWorldPosition(new V());
    const eyeAt = (t: number): number[] => {
      if (eyePath === 'sweep') return [0.1 * Math.sin(t * 1.2), 0.25, 0.42];
      if (eyePath === 'reverse') { const k = t < 1 ? 0 : t < 1.7 ? (t - 1) / 0.7 : t < 2.4 ? 1 - (t - 1.7) / 0.7 * 2 : t < 3.1 ? -1 + (t - 2.4) / 0.7 : 0; return [0.1 * k, 0.25, 0.42]; }
      return [0, 0.25, 0.42];
    };
    const rows: any[] = [];
    const dt = 1 / 30;
    for (let i = 0; i < 45; i++) { const e0 = eyeAt(0); a.tracking.simEye = e0; a.eye = e0; ps.update(dt, -1, a.ctx()); } // 1.5 s warm-up (cross-fade), not recorded
    let t = 0;
    const t0 = performance.now();
    for (let i = 0; i * dt < seconds; i++) {
      t = i * dt;
      const e = eyeAt(t);
      a.tracking.simEye = e;
      a.eye = e;
      const ctx = a.ctx();
      ps.update(dt, t, ctx);
      if (watch) await new Promise((r) => setTimeout(r, dt * 1000)); // wall-clock easing of the body turn
      ch.vrm.scene.updateMatrixWorld(true);
      const f: Record<string, number[]> = {};
      for (const b of ['leftFoot', 'rightFoot', 'leftToes', 'rightToes']) { const n = bone(b); if (n) f[b] = wp(n).toArray(); }
      const blobs = ps.blobGroup.children.filter((c: any) => c.visible).map((c: any) => wp(c).toArray());
      rows.push({ t, e, root: wp(ps.charHolder).toArray(), ring: wp(ps.ring).toArray(), anchor: a.layout.stageAnchor, f, blobs, yaw: ps.charHolder.rotation.y });
    }
    a.resume();
    return { rows, wallMs: performance.now() - t0, U: ps.unit };
  }, [motion, seconds, eyePath, watch] as const);
}

/** per-foot metrics (mm, world). contact = the sole within 1.5 mm of its own minimum */
function footMetrics(r: Awaited<ReturnType<typeof run>>) {
  const mm = (v: number) => v * 1000;
  const out: Record<string, number> = {};
  for (const side of ['left', 'right']) {
    const P = r.rows.map((w: any) => ({ foot: w.f[`${side}Foot`], toe: w.f[`${side}Toes`] ?? w.f[`${side}Foot`] }));
    const sole = P.map((p: any) => Math.min(p.foot[1], p.toe[1]));
    const minSole = Math.min(...sole);
    const xs = P.map((p: any) => p.foot[0]), zs = P.map((p: any) => p.foot[2]);
    out[`${side}XZrange`] = mm(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)));
    out[`${side}Yrange`] = mm(Math.max(...sole) - minSole);
    // slide within contact phases
    let worst = 0, start: number[] | null = null;
    P.forEach((p: any, i: number) => {
      const contact = sole[i] - minSole <= 0.0015;
      if (contact) {
        start ??= p.foot;
        worst = Math.max(worst, Math.hypot(p.foot[0] - start![0], p.foot[2] - start![2]));
      } else start = null;
    });
    out[`${side}ContactSlide`] = mm(worst);
  }
  const ringMove = Math.max(...r.rows.map((w: any) => Math.hypot(w.ring[0] - r.rows[0].ring[0], w.ring[1] - r.rows[0].ring[1], w.ring[2] - r.rows[0].ring[2])));
  out.ringMoveMm = mm(ringMove);
  out.rootMoveMm = mm(Math.max(...r.rows.map((w: any) => Math.hypot(w.root[0] - r.rows[0].root[0], w.root[2] - r.rows[0].root[2]))));
  // contact shadow vs the feet midpoint (XZ)
  out.shadowOffMm = mm(Math.max(...r.rows.map((w: any) => {
    if (!w.blobs.length) return 0;
    const mx = (w.f.leftFoot[0] + w.f.rightFoot[0]) / 2, mz = (w.f.leftFoot[2] + w.f.rightFoot[2]) / 2;
    const bx = w.blobs.reduce((s: number, b: number[]) => s + b[0], 0) / w.blobs.length, bz = w.blobs.reduce((s: number, b: number[]) => s + b[2], 0) / w.blobs.length;
    return Math.hypot(bx - mx, bz - mz);
  })));
  for (const k of Object.keys(out)) out[k] = +out[k].toFixed(3);
  return out;
}

const rows: Record<string, unknown>[] = [];
test.afterAll(() => {
  mkdirSync((process.env.D06_EV_DIR ?? 'test-results/evidence'), { recursive: true });
  writeFileSync(`${process.env.D06_EV_DIR ?? 'test-results/evidence'}/d06s-feet-${RECORD ? 'record' : 'after'}.json`, JSON.stringify(rows, null, 1));
});

test('AC-SC-04 / 08: static character + fixed and moving eye — root, feet and ring do not move', async ({ page }) => {
  test.setTimeout(120_000);
  await stage(page);
  for (const path of ['fixed', 'sweep'] as const) {
    const m = footMetrics(await run(page, 'Static', 3, path));
    rows.push({ case: `Static ${path}`, ...m });
    console.log(`[AC-SC-04] Static ${path}`, JSON.stringify(m));
    if (RECORD) continue;
    expect(m.leftXZrange).toBeLessThanOrEqual(0.1);
    expect(m.rightXZrange).toBeLessThanOrEqual(0.1);
    expect(m.rootMoveMm).toBeLessThanOrEqual(0.1);
    expect(m.ringMoveMm).toBeLessThanOrEqual(0.001);
  }
});

test('AC-SC-05: Idle / Wave / Greeting — planted feet over 10 s (fixed + moving eye)', async ({ page }) => {
  test.setTimeout(180_000);
  await stage(page);
  for (const motion of ['Idle', 'Wave', 'Greeting'])
    for (const path of ['fixed', 'sweep'] as const) {
      const m = footMetrics(await run(page, motion, 10, path));
      rows.push({ case: `${motion} ${path}`, ...m });
      console.log(`[AC-SC-05] ${motion} ${path}`, JSON.stringify(m));
      if (RECORD) continue;
      for (const s of ['left', 'right']) {
        expect(m[`${s}XZrange`], `${motion} ${path} ${s}`).toBeLessThanOrEqual(1.0);
        expect(m[`${s}Yrange`], `${motion} ${path} ${s}`).toBeLessThanOrEqual(1.0);
      }
      expect(m.ringMoveMm).toBeLessThanOrEqual(0.001);
      expect(m.shadowOffMm, `${motion} shadow`).toBeLessThanOrEqual(1.0);
    }
});

test('AC-SC-06: dances — the supporting foot holds during contact phases', async ({ page }) => {
  test.setTimeout(180_000);
  await stage(page);
  for (const motion of ['Dance: Groove', 'Dance: Wave Arms', 'Dance: Step Spin', 'Dance: Full Turn', 'Step']) {
    const m = footMetrics(await run(page, motion, 10, 'reverse'));
    rows.push({ case: `${motion} reverse-eye`, ...m });
    console.log(`[AC-SC-06] ${motion}`, JSON.stringify(m));
    if (RECORD) continue;
    expect(m.leftContactSlide, `${motion} left`).toBeLessThanOrEqual(1.5);
    expect(m.rightContactSlide, `${motion} right`).toBeLessThanOrEqual(1.5);
    expect(m.ringMoveMm).toBeLessThanOrEqual(0.001);
    expect(m.shadowOffMm, `${motion} shadow`).toBeLessThanOrEqual(1.0);
  }
});

test('AC-SC-07: 一直望住我 with the eye sweeping ±100 mm — feet do not slide', async ({ page }) => {
  test.setTimeout(120_000);
  await stage(page);
  const r = await run(page, 'Idle', 6, 'sweep', true);
  const m = footMetrics(r);
  const yaws = r.rows.map((w: any) => w.yaw);
  rows.push({ case: 'watch-viewer Idle sweep', ...m, yawRangeDeg: +(((Math.max(...yaws) - Math.min(...yaws)) * 180) / Math.PI).toFixed(2) });
  console.log('[AC-SC-07]', JSON.stringify(rows[rows.length - 1]));
  if (RECORD) return;
  expect(m.leftXZrange).toBeLessThanOrEqual(1.0);
  expect(m.rightXZrange).toBeLessThanOrEqual(1.0);
});
