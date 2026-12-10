/**
 * GATE-R3 — Virtual Observer: physical-screen reconstruction vs independent ground truth.
 * Synthetic monocular geometry ONLY — not Owner device acceptance (GATE-R7).
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = 'test-results/observer';
const STAGE_EYE: [number, number, number] = [0, 0.25, 0.33];
const VIEWPOINTS: Record<string, [number, number, number]> = {
  centre: [0, 0, 0], left5: [-0.05, 0, 0], right5: [0.05, 0, 0], left10: [-0.1, 0, 0], right10: [0.1, 0, 0],
  higher5: [0, 0.05, 0], left5higher5: [-0.05, 0.05, 0], lower5: [0, -0.05, 0], near30: [0, -0.04, -0.05], mid40: [0, 0.03, 0.04], far50: [0, 0.08, 0.1],
};
const ANGLES = [90, 100, 105, 110, 115, 120, 135, 180];
const FAULTS = ['mirror', 'camera-offset', 'wrong-angle', 'wrong-scale', 'swap-planes', 'single-plane', 'viewport-offset', 'clipping', 'estimated-fold', 'pipeline-centred-lens'];

async function open(page: Page) {
  await page.setViewportSize({ width: 669, height: 951 });
  await page.addInitScript(() => localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'right' })));
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial);
  await page.waitForTimeout(500);
}
const save = (name: string, dataUrl: string) => writeFileSync(`${OUT}/${name}.png`, Buffer.from(dataUrl.split(',')[1], 'base64'));

test.describe.configure({ mode: 'serial' });

test('reconstruction matches ground truth: 10 viewpoints × 8 hinge angles (IoU ≥ 0.95)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one engine is enough for the synthetic geometry report');
  test.setTimeout(300_000);
  mkdirSync(OUT, { recursive: true });
  await open(page);
  const rows: any[] = [];
  for (const [name, d] of Object.entries(VIEWPOINTS).filter(([n]) => n !== 'left5higher5'))
    for (const a of ANGLES) {
      const eye = [STAGE_EYE[0] + d[0], STAGE_EYE[1] + d[1], STAGE_EYE[2] + d[2]];
      const withImg = a === 110 || name === 'centre';
      const r = await page.evaluate(async ({ eye, a, withImg }) => (await (window as any).__spatial.observer()).run({ eye, angleDeg: a, size: 384 }, withImg), { eye, a, withImg });
      if (r.images) save(`ok-${name}-${a}`, r.images.sideBySide);
      delete r.images;
      rows.push({ viewpoint: name, angle: a, ...r });
    }
  // lens-mount round-trip (camera space → off-centre lens → world); NOT the full estimator pipeline
  for (const a of ANGLES) {
    const r = await page.evaluate(async ({ eye, a }) => (await (window as any).__spatial.observer()).run({ eye, angleDeg: a, size: 384, fault: 'pipeline-correct' }), { eye: [0.06, 0.24, 0.34], a });
    rows.push({ viewpoint: 'pipeline', angle: a, ...r });
  }
  writeFileSync(`${OUT}/report-correct.json`, JSON.stringify(rows, null, 2));
  for (const r of rows) {
    expect(r.iou, `${r.viewpoint} @ ${r.angle}°`).toBeGreaterThanOrEqual(0.95);
    // tabletop range: the object must fit on the two physical displays. At 180° (flat) the head would
    // have to be drawn beyond the far edge of the panel — physically impossible; recorded, not asserted.
    if (r.angle <= 135) expect(r.gtOutsideMask, `${r.viewpoint} @ ${r.angle}° outside`).toBeLessThanOrEqual(Math.ceil(r.gtPixels * 0.005));
  }
  expect(rows).toHaveLength(88);
});

test('fault injection: every injected geometry error is detected (IoU < 0.90)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'synthetic report generated once');
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  await open(page);
  const rows: any[] = [];
  // all OFF-centre: at x = 0 a mirror error is physically a no-op (mirrored eye = same eye)
  for (const vp of ['left10', 'right5', 'left5higher5'])
    for (const f of FAULTS) {
      const d = VIEWPOINTS[vp];
      const eye = [STAGE_EYE[0] + d[0], STAGE_EYE[1] + d[1], STAGE_EYE[2] + d[2]];
      const r = await page.evaluate(async ({ eye, f }) => (await (window as any).__spatial.observer()).run({ eye, angleDeg: 110, fault: f, size: 384 }, true), { eye, f });
      if (vp === 'left10') save(`fault-${f}`, r.images.sideBySide);
      delete r.images;
      rows.push({ viewpoint: vp, fault: f, ...r });
    }
  writeFileSync(`${OUT}/report-faults.json`, JSON.stringify(rows, null, 2));
  for (const r of rows) expect(r.iou, `${r.fault} @ ${r.viewpoint}`).toBeLessThan(0.9);
});

test('sensitivity sweep (recorded, not asserted): hinge-angle error 2/5/10°, eye error 1/2/3 cm', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'synthetic report generated once');
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  await open(page);
  const rows: any[] = [];
  for (const a of [90, 115, 135]) {
    for (const e of [2, 5, 10]) rows.push({ angle: a, kind: 'angleErrDeg', err: e, ...(await page.evaluate(async ({ a, e }) => (await (window as any).__spatial.observer()).run({ eye: [0.05, 0.25, 0.33], angleDeg: a, size: 384, opts: { angleErrDeg: e } }), { a, e })) });
    for (const e of [0.01, 0.02, 0.03]) rows.push({ angle: a, kind: 'eyeErrX_m', err: e, ...(await page.evaluate(async ({ a, e }) => (await (window as any).__spatial.observer()).run({ eye: [0.05, 0.25, 0.33], angleDeg: a, size: 384, opts: { eyeErr: [e, 0, 0] } }), { a, e })) });
  }
  writeFileSync(`${OUT}/report-sensitivity.json`, JSON.stringify(rows, null, 2));
  expect(rows).toHaveLength(18);
});

test('binocular reality check: one display image vs. each eye (IPD 55–70 mm)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'synthetic report generated once');
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  await open(page);
  const rows: any[] = [];
  for (const dist of [[0, 0, 0], [0, 0.08, 0.1]] as const)
    for (const ipd of [55, 60, 63, 65, 70]) {
      const eye = [STAGE_EYE[0] + dist[0], STAGE_EYE[1] + dist[1], STAGE_EYE[2] + dist[2]];
      const r = await page.evaluate(async ({ eye, ipd }) => {
        const o = await (window as any).__spatial.observer();
        const b = o.binocular(eye, 110, ipd, 384);
        return { left: b.left, right: b.right, cyclopean: b.cyclopean };
      }, { eye, ipd });
      rows.push({ eye, ipdMm: ipd, leftIoU: r.left.iou, rightIoU: r.right.iou, cyclopeanIoU: r.cyclopean.iou, leftErrDeg: r.left.centroidErrDeg, rightErrDeg: r.right.centroidErrDeg });
    }
  writeFileSync(`${OUT}/report-binocular.json`, JSON.stringify(rows, null, 2));
  // documented, not "passed": the cyclopean eye is exact, each real eye sees a slightly wrong view
  for (const r of rows) {
    expect(r.cyclopeanIoU).toBeGreaterThanOrEqual(0.95);
    expect(r.leftIoU).toBeLessThanOrEqual(r.cyclopeanIoU + 1e-6);
  }
});

test('observer movement sequence (video frames): eye sweeps left → right at 110°', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'video generated once');
  test.setTimeout(240_000);
  mkdirSync(`${OUT}/frames`, { recursive: true });
  await open(page);
  for (let i = 0; i < 24; i++) {
    const x = -0.12 + (0.24 * i) / 23;
    const r = await page.evaluate(async ({ x }) => (await (window as any).__spatial.observer()).run({ eye: [x, 0.25, 0.33], angleDeg: 110, size: 320 }, true), { x });
    save(`frames/f${String(i).padStart(3, '0')}`, r.images.sideBySide);
    expect(r.iou).toBeGreaterThanOrEqual(0.95);
  }
});
