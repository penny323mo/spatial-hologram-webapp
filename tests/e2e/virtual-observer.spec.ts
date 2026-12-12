/**
 * GATE-R3 — Virtual Observer: physical-screen reconstruction vs independent ground truth.
 * Synthetic monocular geometry ONLY — not Owner device acceptance (GATE-R7).
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const OUT = 'test-results/observer';
const STAGE_EYE: [number, number, number] = [0, 0.25, 0.33];
const VIEWPOINTS: Record<string, [number, number, number]> = {
  centre: [0, 0, 0], left5: [-0.05, 0, 0], right5: [0.05, 0, 0], left10: [-0.1, 0, 0], right10: [0.1, 0, 0],
  higher5: [0, 0.05, 0], left5higher5: [-0.05, 0.05, 0], lower5: [0, -0.05, 0], near30: [0, -0.04, -0.05], mid40: [0, 0.03, 0.04], far50: [0, 0.08, 0.1],
};
const ANGLES = [90, 100, 105, 110, 115, 120, 135, 180];
const FAULTS = ['mirror', 'camera-offset', 'wrong-angle', 'wrong-scale', 'swap-planes', 'single-plane', 'viewport-offset', 'clipping', 'estimated-fold', 'pipeline-centred-lens', 'wrong-side', 'double-offset'];

async function open(page: Page, stage = 'hero=geometry&backdrop=black') {
  await page.setViewportSize({ width: 669, height: 951 });
  await page.addInitScript(() => localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'right' })));
  await page.goto(`./?${stage}`);
  await page.waitForFunction(() => (window as any).__spatial);
  // the observer drives the stage behind the home screen: keep the render loop running there (T1-A-R05 off)
  await page.evaluate(() => { const a = (window as any).__spatial.app; a.homeIdle = false; a.resume(); });
  await page.waitForTimeout(500);
}
const save = (name: string, dataUrl: string) => writeFileSync(`${OUT}/${name}.png`, Buffer.from(dataUrl.split(',')[1], 'base64'));

test.describe.configure({ mode: 'serial' });

/** 10 viewpoints × 8 hinge angles + lens round trip; thresholds identical for every stage */
async function reconstruction(page: Page, tag = '') {
  const rows: any[] = [];
  for (const [name, d] of Object.entries(VIEWPOINTS).filter(([n]) => n !== 'left5higher5'))
    for (const a of ANGLES) {
      const eye = [STAGE_EYE[0] + d[0], STAGE_EYE[1] + d[1], STAGE_EYE[2] + d[2]];
      const withImg = a === 110 || name === 'centre';
      const r = await page.evaluate(async ({ eye, a, withImg }) => (await (window as any).__spatial.observer()).run({ eye, angleDeg: a, size: 384 }, withImg), { eye, a, withImg });
      if (r.images) save(`${tag}ok-${name}-${a}`, r.images.sideBySide);
      delete r.images;
      rows.push({ viewpoint: name, angle: a, ...r });
    }
  // lens-mount round-trip (camera space → off-centre lens → world); NOT the full estimator pipeline
  for (const a of ANGLES) {
    const r = await page.evaluate(async ({ eye, a }) => (await (window as any).__spatial.observer()).run({ eye, angleDeg: a, size: 384, fault: 'pipeline-correct' }), { eye: [0.06, 0.24, 0.34], a });
    rows.push({ viewpoint: 'pipeline', angle: a, ...r });
  }
  writeFileSync(`${OUT}/${tag}report-correct.json`, JSON.stringify(rows, null, 2));
  for (const r of rows) {
    expect(r.iou, `${r.viewpoint} @ ${r.angle}°`).toBeGreaterThanOrEqual(0.95);
    // tabletop range: the object must fit on the two physical displays. At 180° (flat) the head would
    // have to be drawn beyond the far edge of the panel — physically impossible; recorded, not asserted.
    if (r.angle <= 135) expect(r.gtOutsideMask, `${r.viewpoint} @ ${r.angle}° outside`).toBeLessThanOrEqual(Math.ceil(r.gtPixels * 0.005));
  }
  expect(rows).toHaveLength(88);
}

/** every injected geometry fault must be detected; thresholds identical for every stage */
async function faultInjection(page: Page, tag = '') {
  const rows: any[] = [];
  // all OFF-centre: at x = 0 a mirror error is physically a no-op (mirrored eye = same eye)
  for (const vp of ['left10', 'right5', 'left5higher5'])
    for (const f of FAULTS) {
      const d = VIEWPOINTS[vp];
      const eye = [STAGE_EYE[0] + d[0], STAGE_EYE[1] + d[1], STAGE_EYE[2] + d[2]];
      const r = await page.evaluate(async ({ eye, f }) => (await (window as any).__spatial.observer()).run({ eye, angleDeg: 110, fault: f, size: 384 }, true), { eye, f });
      if (vp === 'left10') save(`${tag}fault-${f}`, r.images.sideBySide);
      delete r.images;
      rows.push({ viewpoint: vp, fault: f, ...r });
    }
  writeFileSync(`${OUT}/${tag}report-faults.json`, JSON.stringify(rows, null, 2));
  for (const r of rows) expect(r.iou, `${r.fault} @ ${r.viewpoint}`).toBeLessThan(0.9);
}

/** the actual consumer stage: presentation (developer mode off), the character, natural decor */
async function openDecorated(page: Page) {
  await open(page, 'hero=static');
  await page.waitForFunction(() => { const ps = (window as any).__spatial.app.scenes.proof; return ps.showingCharacter && !!ps.garden; }, null, { timeout: 60_000 });
  const st = await page.evaluate(() => { const ps = (window as any).__spatial.app.scenes.proof; return { presentation: ps.presentation, hero: ps.hero, decor: ps.garden.root.getObjectsByProperty('name', 'garden-grass').length > 0, lanterns: ps.garden.root.getObjectsByProperty('name', 'garden-lantern').length }; });
  expect(st).toMatchObject({ presentation: true, hero: 'static', decor: true, lanterns: 2 });
  await page.evaluate(() => { (window as any).__spatial.app.scenes.proof.paused = true; }); // one pose for both passes
}

test('reconstruction matches ground truth: 10 viewpoints × 8 hinge angles (IoU ≥ 0.95)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one engine is enough for the synthetic geometry report');
  test.setTimeout(300_000);
  mkdirSync(OUT, { recursive: true });
  await open(page);
  await reconstruction(page);
});

test('fault injection: every injected geometry error is detected (IoU < 0.90)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'synthetic report generated once');
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  await open(page);
  await faultInjection(page);
});

/**
 * Supplementary review item 3: the same geometry validation on the ACTUAL decorated consumer stage (character,
 * meadow, lanterns, branch — not only the clean engineering stage). Decor = depth-writing black occluders in
 * both passes (VirtualObserver.paintDecor); IoU ≥ 0.95 and the outside-the-displays limit are unchanged.
 */
test('decorated consumer stage: reconstruction matches ground truth (IoU ≥ 0.95, same limits)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one engine is enough for the synthetic geometry report');
  test.setTimeout(420_000);
  mkdirSync(OUT, { recursive: true });
  await openDecorated(page);
  await reconstruction(page, 'decor-');
});

test('decorated consumer stage: every injected geometry error is still detected (IoU < 0.90)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'synthetic report generated once');
  test.setTimeout(360_000);
  mkdirSync(OUT, { recursive: true });
  await openDecorated(page);
  await faultInjection(page, 'decor-');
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

/**
 * Directive 03 §9 — same viewing path (Centre → Left → Centre → Right → Centre) for every condition.
 * Silhouette metrics are ASSERTED (the validator must see a left/right reversal); colour frames are
 * written for the comparison videos (scripts/make-observer-videos.mjs).
 */
const PATH_KEYS: [number, number][] = [[0, 0], [10, -0.1], [20, 0], [30, 0.1], [40, 0]];
const pathX = (i: number) => {
  for (let k = 1; k < PATH_KEYS.length; k++) {
    const [i0, x0] = PATH_KEYS[k - 1];
    const [i1, x1] = PATH_KEYS[k];
    if (i <= i1) return x0 + (x1 - x0) * (0.5 - 0.5 * Math.cos((Math.PI * (i - i0)) / (i1 - i0)));
  }
  return 0;
};
const CONDITIONS: { id: string; title: string; fault: string; backdrop: string }[] = [
  { id: 'correct', title: '正確追蹤', fault: 'none', backdrop: 'hybrid' },
  { id: 'reversed', title: '刻意左右相反', fault: 'mirror', backdrop: 'hybrid' },
  { id: 'no-tracking', title: '無追蹤（固定視點）', fault: 'no-tracking', backdrop: 'hybrid' },
  { id: 'camera-offset', title: '鏡頭位置錯 5 cm', fault: 'camera-offset', backdrop: 'hybrid' },
  { id: 'bg-black', title: '純黑背景', fault: 'none', backdrop: 'black' },
  { id: 'bg-reference', title: '原片風格點陣', fault: 'none', backdrop: 'surface' },
  { id: 'bg-hybrid', title: '混合點陣', fault: 'none', backdrop: 'hybrid' },
];

test('viewing path C→L→C→R→C: validator detects reversed / missing / offset tracking; comparison frames', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'video generated once');
  test.setTimeout(900_000);
  // hero = the static reference character (licensed VRM); wait until it is really on stage
  await open(page, 'hero=static&backdrop=black');
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter === true, null, { timeout: 60_000 });
  const summary: any[] = [];
  // colour comparison frames are video evidence only (all assertions use the silhouettes). On CI's
  // software-GL runner they take > 15 min, so CI measures silhouettes only unless OBSERVER_FRAMES=1.
  const frames = !process.env.CI || process.env.OBSERVER_FRAMES === '1';
  for (const cond of CONDITIONS) {
    mkdirSync(`${OUT}/path-${cond.id}`, { recursive: true });
    const rows: any[] = [];
    for (let i = 0; i <= 40; i++) {
      const eye: [number, number, number] = [STAGE_EYE[0] + pathX(i), STAGE_EYE[1], STAGE_EYE[2]];
      const out = await page.evaluate(async ({ eye, cond, i, frames }) => {
        const w = (window as any).__spatial;
        const o = await w.observer();
        const ps = w.app.scenes.proof;
        ps.setBackdrop(cond.backdrop);
        const m = o.run({ eye, angleDeg: 115, size: 256, fault: cond.fault });
        let frame = null;
        if (frames) {
          // every frame gets a colour panel for the comparison videos
          const col = o.run({ eye, angleDeg: 115, size: 360, fault: cond.fault, opts: { colour: true, fovScale: 2.1 } });
          frame = await w.compose(
            [{ title: '真實物件（Ground Truth）', img: col.colourImages.gt }, { title: `實體屏幕重建 · ${cond.title}`, img: col.colourImages.rec }],
            [
              `world eye X ${(eye[0] * 100).toFixed(1)} cm  Y ${(eye[1] * 100).toFixed(1)} cm  Z ${(eye[2] * 100).toFixed(1)} cm   hinge 115°`,
              `silhouette IoU ${m.iou.toFixed(3)}   feet err ${(m.bottomErrPx * m.fovDeg / 256).toFixed(2)}°   head err ${(m.topErrPx * m.fovDeg / 256).toFixed(2)}°   centroid ΔX ${(m.centroidDxPx * m.fovDeg / 256).toFixed(2)}°`,
            ],
            360,
          );
        }
        ps.setBackdrop('black');
        return { m: { iou: m.iou, bottomErrPx: m.bottomErrPx, topErrPx: m.topErrPx, centroidDxPx: m.centroidDxPx, fovDeg: m.fovDeg }, frame };
      }, { eye, cond, i, frames });
      if (out.frame) save(`path-${cond.id}/f${String(i).padStart(3, '0')}`, out.frame);
      rows.push({ i, eyeX: eye[0], ...out.m });
    }
    writeFileSync(`${OUT}/path-${cond.id}.json`, JSON.stringify(rows, null, 2));
    const off = rows.filter((r) => Math.abs(r.eyeX) >= 0.07); // the L and R ends of the path
    summary.push({ condition: cond.id, minIoU: Math.min(...rows.map((r) => r.iou)), meanIoUAtEnds: off.reduce((a, r) => a + r.iou, 0) / off.length });
  }
  writeFileSync(`${OUT}/path-summary.json`, JSON.stringify(summary, null, 2));
  const by = Object.fromEntries(summary.map((s) => [s.condition, s]));
  // correct tracking holds on the whole path. NOTE (review M-6): silhouettes are measured in mask mode,
  // which hides every backdrop, so the bg-* rows are identical BY CONSTRUCTION — they only show that
  // switching the backdrop does not move the object, not anything about the backdrops' depth effect.
  // (Object position under backdrop switching is asserted directly in reference-stage.spec.ts.)
  for (const k of ['correct', 'bg-black', 'bg-reference', 'bg-hybrid']) expect(by[k].minIoU, k).toBeGreaterThanOrEqual(0.95);
  // the validator must SEE the reversal / missing tracking / offset at the off-centre ends
  expect(by.reversed.meanIoUAtEnds).toBeLessThan(0.6);
  expect(by['no-tracking'].meanIoUAtEnds).toBeLessThan(0.8);
  expect(by['camera-offset'].meanIoUAtEnds).toBeLessThan(0.8);
  // direction: with reversed tracking the rendered object drifts the WRONG way (opposite signs at L and R)
  const rev = JSON.parse(readFileSync(`${OUT}/path-reversed.json`, 'utf8'));
  const dxL = rev.find((r: any) => r.i === 10).centroidDxPx;
  const dxR = rev.find((r: any) => r.i === 30).centroidDxPx;
  expect(Math.sign(dxL)).toBe(-Math.sign(dxR));
  expect(Math.min(Math.abs(dxL), Math.abs(dxR))).toBeGreaterThan(5);
});

/**
 * Directive 04.2 — dynamic VRM: the licensed character during the Signature performance (posed,
 * translated and turned; the performance sphere included) reconstructs from three viewpoints.
 */
test('dynamic VRM: performance poses × 3 viewpoints reconstruct from the physical screens (IoU ≥ 0.95)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one engine is enough for the synthetic geometry report');
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  await open(page, 'hero=static&backdrop=black');
  await page.evaluate(() => { const w = (window as any).__spatial; if (w.app.characterState === 'idle') void w.app.loadCharacter('characters/seed-san.vrm', 'Seed-san'); });
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 30_000 });
  const rows: any[] = [];
  for (const t of [1, 4.5, 7.5, 11, 12.5, 16.5, 19, 23.5]) {
    for (const [name, d] of [['centre', 0], ['left8', -0.08], ['right8', 0.08]] as const) {
      const r = await page.evaluate(async ({ t, d, save }) => {
        const w = (window as any).__spatial;
        const ps = w.app.scenes.proof;
        w.app.playing = false;
        ps.startPerformance();
        ps.setPerformanceTime(t);
        const res = (await w.observer()).run({ eye: [d, 0.25, 0.33], angleDeg: 110, size: 320 }, save);
        ps.stopPerformance();
        return res;
      }, { t, d, save: name === 'centre' && (t === 12.5 || t === 19) });
      if (r.images) save(`vrm-perf-${t}-${name}`, r.images.sideBySide);
      delete r.images;
      rows.push({ t, viewpoint: name, iou: r.iou, gtPixels: r.gtPixels });
    }
  }
  writeFileSync(`${OUT}/report-dynamic-vrm.json`, JSON.stringify(rows, null, 2));
  for (const r of rows) {
    expect(r.gtPixels, `t=${r.t} ${r.viewpoint}`).toBeGreaterThan(500); // the character is really in view
    expect(r.iou, `t=${r.t} ${r.viewpoint}`).toBeGreaterThanOrEqual(0.95);
  }
});

/**
 * Directive 04.2A WP-00 — how precisely must the crease line be known? The production render splits
 * the two planes 0.5 / 1 / 2 / 3 mm away from the true crease (what an un-aligned H/2 estimate does).
 * Recorded per offset; a 3 mm offset must already be detectable, a perfectly aligned line is exact.
 */
test('crease-line offset sweep: 0 / 0.5 / 1 / 2 / 3 mm (fold seam sensitivity)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'synthetic report generated once');
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  await open(page);
  const rows: any[] = [];
  for (const a of [100, 115, 130])
    for (const mm of [0, 0.5, 1, 2, 3, -3]) {
      const r = await page.evaluate(async ({ a, mm }) => (await (window as any).__spatial.observer()).run({ eye: [0.03, 0.25, 0.33], angleDeg: a, size: 384, opts: { foldOffsetMm: mm } }), { a, mm });
      rows.push({ angle: a, foldOffsetMm: mm, iou: r.iou, centroidDxPx: r.centroidDxPx, topErrPx: r.topErrPx, bottomErrPx: r.bottomErrPx });
    }
  writeFileSync(`${OUT}/report-crease-offset.json`, JSON.stringify(rows, null, 2));
  for (const r of rows.filter((x) => x.foldOffsetMm === 0)) expect(r.iou).toBeGreaterThanOrEqual(0.95);
  // the error grows with the offset (monotone in |offset|) — the seam is a real, measurable fault
  for (const a of [100, 115, 130]) {
    const i = (mm: number) => rows.find((x) => x.angle === a && x.foldOffsetMm === mm).iou;
    expect(i(3)).toBeLessThan(i(0));
    expect(i(3)).toBeLessThanOrEqual(i(1) + 1e-9);
  }
});
