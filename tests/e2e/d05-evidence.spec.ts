/**
 * Directive 05 deliverable recordings (EVIDENCE=1, duo-chromium only) → docs/evidence/d05/.
 * Consumer show (presentation), real pointer drags on the character. Every recording is labelled
 * SIMULATED EYE: the viewpoint is scripted, NOT camera tracking; software GL, not device performance.
 * Committed as H.264 .mp4 (ffmpeg, see README).
 */
import { test, type Browser, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { CHARACTERS } from '../../src/app';

const OUT = 'docs/evidence/d05';
const VP = { width: 626, height: 860 };
test.skip(!process.env.EVIDENCE, 'evidence recordings only with EVIDENCE=1');
test.describe.configure({ mode: 'serial' });
test.skip(({ browserName }) => browserName !== 'chromium', 'recorded once (Chromium)');

const PROJECT = `(P) => { const a = window.__spatial.app; const E = a.eye; const sub=(x,y)=>[x[0]-y[0],x[1]-y[1],x[2]-y[2]]; const dot=(x,y)=>x[0]*y[0]+x[1]*y[1]+x[2]*y[2]; const cross=(x,y)=>[x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]]; const d=sub(P,E); for (const p of a.layout.planes){ const u=sub(p.plane.pb,p.plane.pa), v=sub(p.plane.pc,p.plane.pa), n=cross(u,v); const den=dot(n,d); if(Math.abs(den)<1e-12) continue; const t=dot(n,sub(p.plane.pa,E))/den; if(t<=0) continue; const X=[E[0]+d[0]*t,E[1]+d[1]*t,E[2]+d[2]*t]; const w=sub(X,p.plane.pa); const su=dot(w,u)/dot(u,u), sv=dot(w,v)/dot(v,v); if(su<-0.01||su>1.01||sv<-0.01||sv>1.01) continue; return [p.rect.x+su*p.rect.w, p.rect.y+(1-sv)*p.rect.h]; } return null; }`;

async function record(browser: Browser, name: string, body: (page: Page) => Promise<void>) {
  const ctx = await browser.newContext({ viewport: VP, deviceScaleFactor: 1, recordVideo: { dir: 'test-results/d05-video', size: VP } });
  const page = await ctx.newPage();
  await body(page);
  const v = page.video()!;
  await ctx.close();
  mkdirSync(OUT, { recursive: true });
  copyFileSync(await v.path(), `${OUT}/${name}.webm`);
}

async function show(page: Page, label: string, character = CHARACTERS[0]) {
  await page.addInitScript(() => localStorage.setItem('spatial-hologram.calibration', JSON.stringify({ version: 5, deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true, setupComplete: true, cameraSideWhenUp: 'left', developerMode: false, foldYCss: 430, foldBasisHCss: 860 })));
  await page.goto('./');
  await page.waitForFunction(() => (window as any).__spatial?.app?.layout);
  await page.evaluate(async ([label, url, name]) => {
    const w = (window as any).__spatial;
    const a = w.app;
    w.setup.go('show');
    await a.loadCharacter(url, name);
    await a.setTrackingMode('MANUAL SIMULATION');
    a.tracking.simAuto = false;
    a.tracking.simEye = [0, 0.25, 0.42];
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:8px;top:8px;z-index:9999;font:600 13px system-ui;color:#fff;background:rgba(0,0,0,.6);padding:4px 8px;border-radius:6px;pointer-events:none';
    d.id = 'evlabel';
    d.textContent = label as string;
    document.body.appendChild(d);
    document.querySelectorAll('.simpad').forEach((e) => ((e as HTMLElement).style.display = 'none'));
  }, [label, character.url, character.label] as const);
  await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter, null, { timeout: 60_000 });
  await page.waitForTimeout(1200);
}
const sub = (page: Page, text: string) => page.evaluate((t) => { (document.getElementById('evlabel') as HTMLElement).dataset.s = t; const el = document.getElementById('evlabel')!; el.textContent = el.textContent!.split(' ▸ ')[0] + ' ▸ ' + t; }, text);
async function chest(page: Page): Promise<[number, number]> {
  return page.evaluate((PROJECT) => {
    const a = (window as any).__spatial.app;
    const n = a.character.vrm.humanoid.getRawBoneNode('chest');
    const v = n.getWorldPosition(n.position.clone());
    return new Function('return ' + PROJECT)()([v.x, v.y, v.z]);
  }, PROJECT);
}
/** a real finger-like drag on the character (mouse pointer events through the normal canvas handler) */
async function drag(page: Page, dx: number, ms = 1500) {
  const p = await chest(page);
  await page.mouse.move(p[0], p[1]);
  await page.mouse.down();
  const steps = Math.max(8, Math.round(ms / 50));
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(p[0] + (dx * i) / steps, p[1]);
    await page.waitForTimeout(ms / steps);
  }
  await page.mouse.up();
}
const sweepEye = (page: Page, on: boolean) => page.evaluate((on) => {
  const a = (window as any).__spatial.app;
  clearInterval((window as any).__eyeTimer);
  if (!on) return void (a.tracking.simEye = [0, 0.25, 0.42]);
  const t0 = performance.now();
  (window as any).__eyeTimer = setInterval(() => { const t = (performance.now() - t0) / 1000; a.tracking.simEye = [0.09 * Math.sin((t / 6) * Math.PI * 2), 0.25 + 0.03 * Math.sin((t / 4) * Math.PI * 2), 0.42]; }, 16);
}, on);

const L = 'D05 · SIMULATED EYE (not camera tracking)';

test('rotate-front-side-back-front', async ({ browser }) => {
  test.setTimeout(180_000);
  await record(browser, 'rotate-front-side-back-front', async (page) => {
    await show(page, `${L} · 手指拖動旋轉`);
    await sub(page, '正面');
    await page.waitForTimeout(1500);
    await drag(page, 90);
    await sub(page, '側面');
    await page.waitForTimeout(1500);
    await drag(page, 90);
    await sub(page, '背面');
    await page.waitForTimeout(1500);
    await drag(page, 180, 2500);
    await sub(page, '正面（轉夠 360°）');
    await page.waitForTimeout(2000);
  });
});

test('rotate-then-dance', async ({ browser }) => {
  test.setTimeout(180_000);
  await record(browser, 'rotate-then-dance', async (page) => {
    await show(page, `${L} · 旋轉後跳舞`);
    await drag(page, 50);
    await sub(page, '保留角度，播放律動舞');
    await page.evaluate(() => (window as any).__spatial.app.scenes.proof.playMotion('Dance: Groove'));
    await page.waitForTimeout(9000);
  });
});

test('pause-rotate', async ({ browser }) => {
  test.setTimeout(180_000);
  await record(browser, 'pause-rotate', async (page) => {
    await show(page, `${L} · 暫停後自由旋轉`);
    await page.evaluate(() => (window as any).__spatial.app.scenes.proof.playMotion('Wave'));
    await page.waitForTimeout(1500);
    await page.getByTestId('show-pause').click();
    await sub(page, '已暫停');
    await drag(page, 120, 2000);
    await drag(page, -240, 3000);
    await drag(page, 120, 2000);
    await page.waitForTimeout(1000);
  });
});

test('rotate-then-move-eye', async ({ browser }) => {
  test.setTimeout(180_000);
  await record(browser, 'rotate-then-move-eye', async (page) => {
    await show(page, `${L} · 旋轉後移動觀看位置`);
    await drag(page, 70);
    await sub(page, '角色保持角度，視點左右移動（世界同投影照常）');
    await sweepEye(page, true);
    await page.waitForTimeout(12_000);
    await sweepEye(page, false);
  });
});

test('eye-contact', async ({ browser }) => {
  test.setTimeout(180_000);
  await record(browser, 'eye-contact', async (page) => {
    await show(page, `${L} · 自然眼神交流`);
    await sub(page, '眼先望、頭頸跟隨、眨眼、呼吸、微笑');
    await sweepEye(page, true);
    await page.waitForTimeout(12_000);
    await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setFacing('back'));
    await sub(page, '轉到背面：超出自然範圍，停止跟隨（唔會扭頸）');
    await page.waitForTimeout(5000);
    await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setFacing('me'));
    await sub(page, '面向我');
    await page.waitForTimeout(4000);
    await sweepEye(page, false);
  });
});

test('characters', async ({ browser }) => {
  test.setTimeout(300_000);
  const perf: Record<string, unknown>[] = [];
  await record(browser, 'characters', async (page) => {
    await show(page, `${L} · 內置角色`);
    for (const c of CHARACTERS) {
      const t0 = Date.now();
      await page.evaluate(([u, l]) => (window as any).__spatial.app.loadCharacter(u, l), [c.url, c.label] as const);
      const loadMs = Date.now() - t0;
      await page.waitForFunction(() => (window as any).__spatial.app.scenes.proof.showingCharacter);
      await sub(page, `${c.label}（${c.kind}）`);
      await page.waitForTimeout(1500);
      await drag(page, 120, 1500);
      await page.evaluate(() => (window as any).__spatial.app.scenes.proof.setFacing('me'));
      const stats = await page.evaluate(async () => {
        const a = (window as any).__spatial.app;
        const r = a.renderer.renderer;
        // frame time over 40 frames (software GL: relative comparison only)
        const t = performance.now();
        const f0 = a.frameId;
        await new Promise((res) => setTimeout(res, 2500));
        const frames = a.frameId - f0;
        const vrm = a.character.vrm;
        let tris = 0, mats = new Set<any>(), maxTex = 0;
        vrm.scene.traverse((o: any) => {
          if (!o.isMesh) return;
          tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
          for (const m of [].concat(o.material)) {
            mats.add(m);
            for (const k of Object.keys(m)) { const tx = (m as any)[k]; if (tx?.isTexture && tx.image) maxTex = Math.max(maxTex, tx.image.width ?? 0); }
          }
        });
        return { drawCalls: r.info.render.calls, sceneTriangles: r.info.render.triangles, modelTriangles: Math.round(tris), materials: mats.size, maxTexturePx: maxTex, gpuGeometries: r.info.memory.geometries, gpuTextures: r.info.memory.textures, msPerFrame: +((performance.now() - t) / Math.max(1, frames)).toFixed(1) };
      });
      perf.push({ id: c.id, label: c.label, loadMs, ...stats });
    }
  });
  writeFileSync(`${OUT}/characters-perf.json`, JSON.stringify({ note: 'headless Chromium, SwiftShader software GL, 626×860 @1x: relative comparison only, NOT device performance', perf }, null, 2) + '\n');
});
