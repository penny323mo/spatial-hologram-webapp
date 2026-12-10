import { expect, test } from '@playwright/test';
import { boot, evidence, frameStats } from './helpers';

test.describe('dual-plane off-axis projection (in-browser, through the real three.js cameras)', () => {
  for (const angle of [90, 105, 120, 135, 180]) {
    test(`hinge continuity + in-plane invariance at ${angle}°`, async ({ page }, info) => {
      await boot(page);
      const r = await page.evaluate(async (angle) => {
        const a = (window as any).__spatial.app;
        // pure Kooima continuity: sharp fold (the bend approximation has its own unit tests)
        a.calibration.update({ hingeAngleDeg: angle, displayMode: 'dual', bendRadiusMm: 0 });
        await a.setTrackingMode('MANUAL SIMULATION');
        a.tracking.simAuto = false;
        const eyes = [[0, 0.25, 0.3], [0.12, 0.3, 0.22], [-0.15, 0.18, 0.4]];
        const out: any[] = [];
        for (const eye of eyes) {
          a.tracking.simEye = eye;
          a.eye = eye;
          a.renderer.render(a.scene, a.layout, eye, a.viewport.h);
          const up = a.renderer.cameras.get('upper');
          const lo = a.renderer.cameras.get('lower');
          const proj = (cam: any, p: number[]) => {
            const v = new up.position.constructor(p[0], p[1], p[2]);
            v.applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
            return [v.x, v.y];
          };
          const g = a.layout.dual;
          for (let i = 0; i <= 4; i++) {
            const t = i / 4;
            const p = [g.hingeLeft[0] + (g.hingeRight[0] - g.hingeLeft[0]) * t, 0, 0];
            out.push({ kind: 'hinge', u: proj(up, p), l: proj(lo, p) });
          }
          // corners of each display must map to NDC corners regardless of eye
          out.push({ kind: 'corner', u: proj(up, g.upper.pc), l: proj(lo, g.lower.pb) });
        }
        return out;
      }, angle);
      for (const s of r) {
        if (s.kind === 'hinge') {
          expect(s.u[1]).toBeCloseTo(-1, 4); // bottom edge of upper viewport
          expect(s.l[1]).toBeCloseTo(1, 4); // top edge of lower viewport
          expect(s.u[0]).toBeCloseTo(s.l[0], 4); // same horizontal position → continuous
        } else {
          expect(s.u[0]).toBeCloseTo(-1, 4); expect(s.u[1]).toBeCloseTo(1, 4);
          expect(s.l[0]).toBeCloseTo(1, 4); expect(s.l[1]).toBeCloseTo(-1, 4);
        }
      }
      await page.evaluate(() => { const a = (window as any).__spatial.app; a.tracking.simEye = [0.06, 0.26, 0.3]; });
      await page.waitForTimeout(400);
      await page.screenshot({ path: evidence(`lab-${angle}deg-${info.project.name}`) });
    });
  }

  test('moving the eye changes the rendered image (motion parallax), the world stays fixed', async ({ page }) => {
    await boot(page);
    await page.evaluate(async () => {
      const a = (window as any).__spatial.app;
      // lock quality: an adaptive resolution change between samples would alter pixels
      a.setQualityPreference('medium');
      await a.setTrackingMode('MANUAL SIMULATION');
      a.tracking.simAuto = false;
      a.active.setMotion('Freeze');
    });
    const at = async (eye: number[]) => {
      await page.evaluate((eye) => { const a = (window as any).__spatial.app; a.tracking.simEye = eye; a.eye = eye; }, eye);
      return frameStats(page);
    };
    const A = await at([-0.12, 0.25, 0.3]);
    const B = await at([0.12, 0.25, 0.3]);
    const A2 = await at([-0.12, 0.25, 0.3]);
    const diff = (x: number[], y: number[]) => x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0);
    expect(diff(A.sig, B.sig)).toBeGreaterThan(200); // different viewpoint → different image
    expect(diff(A.sig, A2.sig)).toBeLessThan(40); // same viewpoint → same image (deterministic, world fixed)
    const worldPos = await page.evaluate(() => (window as any).__spatial.app.active.root.position.toArray());
    expect(worldPos).toEqual([0, 0, 0]);
  });

  test('tap ray is cast from the eye through the physical display point', async ({ page }) => {
    await boot(page);
    const ok = await page.evaluate(() => {
      const a = (window as any).__spatial.app;
      a.calibration.update({ deviceProfile: 'iphone-duo-inner', displayMode: 'dual' });
      const ray = a.rayAt(a.viewport.w / 2, a.layout.foldYCss - 1);
      return ray && Math.abs(ray.origin.x - a.eye[0]) < 1e-9 && ray.direction.length() > 0.99;
    });
    expect(ok).toBe(true);
  });
});
