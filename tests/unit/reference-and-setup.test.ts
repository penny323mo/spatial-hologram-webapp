import { describe, expect, it } from 'vitest';
import { defaultCalibration } from '../../src/calibration/calibration';
import { computeLayout } from '../../src/core/geometry/layout';
import { buildDualPlane } from '../../src/core/geometry/device-geometry';
import { generalizedPerspective, projectToNdc, type ScreenPlane } from '../../src/core/math/kooima';
import type { Vec3 } from '../../src/core/math/vec3';
import { mirrorFromMotion, rotationFromFace } from '../../src/setup/axis-calibration';
import { Hysteresis, ReadinessEngine, type GuidanceInput } from '../../src/setup/readiness';
import { computeViewingVolume, recommendHingeAngle } from '../../src/setup/viewing-volume';
import { uprightPoint } from '../../src/tracking/head-estimator';

// ---------------------------------------------------------------------------------------------
// Independent reference: solve E + t·(X − E) = pa + u·(pb − pa) + v·(pc − pa) with Cramer's rule.
// Shares NO code with kooima.ts (no basis, no frustum, no matrices).
// ---------------------------------------------------------------------------------------------
function det3(a: number[], b: number[], c: number[]): number {
  return a[0] * (b[1] * c[2] - b[2] * c[1]) - b[0] * (a[1] * c[2] - a[2] * c[1]) + c[0] * (a[1] * b[2] - a[2] * b[1]);
}
function refHit(E: Vec3, X: Vec3, P: ScreenPlane): { u: number; v: number; t: number } | null {
  const d = [X[0] - E[0], X[1] - E[1], X[2] - E[2]];
  const e1 = [P.pb[0] - P.pa[0], P.pb[1] - P.pa[1], P.pb[2] - P.pa[2]];
  const e2 = [P.pc[0] - P.pa[0], P.pc[1] - P.pa[1], P.pc[2] - P.pa[2]];
  const r = [E[0] - P.pa[0], E[1] - P.pa[1], E[2] - P.pa[2]];
  // u·e1 + v·e2 − t·d = r
  const nd = [-d[0], -d[1], -d[2]];
  const D = det3(e1, e2, nd);
  if (Math.abs(D) < 1e-14) return null;
  return { u: det3(r, e2, nd) / D, v: det3(e1, r, nd) / D, t: det3(e1, e2, r) / D };
}

const ANGLES11 = [30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180];
const geo = (a: number) => buildDualPlane({ hingeAngleDeg: a, widthM: 0.1109, upperHeightM: 0.0789, lowerDepthM: 0.0789, hingeGapM: 0 });
const EYES: Vec3[] = [[0, 0.26, 0.3], [0.1, 0.3, 0.25], [-0.12, 0.2, 0.4], [0.05, 0.45, 0.15], [-0.04, 0.12, 0.55], [0.15, 0.35, 0.35], [0, 0.6, 0.6]];

describe('independent reference ray-caster vs production Kooima (GATE-R2)', () => {
  let projCases = 0;
  let seamCases = 0;
  it('2310 projection cases: 11 angles × 7 eyes × 30 world points (in front of, on, and behind the displays)', () => {
    for (const a of ANGLES11) {
      const g = geo(a);
      for (const E of EYES) {
        // 30 points: 10 between eye and screen (pop-out), 10 behind, 10 near the hinge corner
        const pts: Vec3[] = [];
        for (let i = 0; i < 10; i++) pts.push([-0.04 + 0.009 * i, 0.005 + 0.004 * i, 0.02 + 0.003 * i]);
        for (let i = 0; i < 10; i++) pts.push([-0.05 + 0.01 * i, 0.03 + 0.003 * i, -0.04 - 0.01 * i]);
        for (let i = 0; i < 10; i++) pts.push([-0.03 + 0.006 * i, 0.002 * i, 0.002 * i]);
        for (const X of pts)
          for (const P of [g.upper, g.lower]) {
            const ref = refHit(E, X, P);
            const k = generalizedPerspective(P, E, 0.003, 30);
            if (!ref || k.eyeDistance < 0.02) continue; // eye behind/at this display: not viewable
            const n = projectToNdc(k, X);
            // Production NDC → plane coords must equal the reference intersection
            expect((n[0] + 1) / 2).toBeCloseTo(ref.u, 7);
            expect((n[1] + 1) / 2).toBeCloseTo(ref.v, 7);
            // Pop-out points (between eye and display: ray param 1/t ∈ (0,1)) must survive near clipping
            if (ref.t > 1 && ref.u > 0 && ref.u < 1 && ref.v > 0 && ref.v < 1) expect(n[2]).toBeGreaterThan(-1);
          }
        projCases += pts.length;
      }
    }
    expect(projCases).toBe(2310);
  });

  it('462 seam continuity cases: 11 angles × 7 eyes × 6 hinge points — both displays agree with the reference', () => {
    for (const a of ANGLES11) {
      const g = geo(a);
      for (const E of EYES)
        for (let i = 0; i < 6; i++) {
          const X: Vec3 = [-0.05 + 0.02 * i, 0, 0];
          const ru = refHit(E, X, g.upper);
          const rl = refHit(E, X, g.lower);
          seamCases++;
          if (!ru || !rl) continue; // eye lies IN a display plane (edge-on): nothing visible there
          expect(ru.v).toBeCloseTo(0, 9);
          expect(rl.v).toBeCloseTo(1, 9);
          expect(ru.u).toBeCloseTo(rl.u, 9);
          const gu = generalizedPerspective(g.upper, E, 0.003, 30);
          const gl = generalizedPerspective(g.lower, E, 0.003, 30);
          // a display whose back faces the eye (small fold angles) is not viewable → no comparison
          if (gu.eyeDistance >= 0.02) expect((projectToNdc(gu, X)[0] + 1) / 2).toBeCloseTo(ru.u, 7);
          if (gl.eyeDistance >= 0.02) expect((projectToNdc(gl, X)[0] + 1) / 2).toBeCloseTo(rl.u, 7);
        }
    }
    expect(seamCases).toBe(462);
  });
});

describe('automatic camera-axis calibration', () => {
  it('rotation from face geometry: eyes-above-mouth maps to an upright frame for all 4 raw rotations', () => {
    // upright face: eyes at (0.5,0.4), mouth at (0.5,0.6)
    const W = 640;
    const H = 480;
    for (const rot of [0, 90, 180, 270] as const) {
      // build the RAW points that uprightPoint(rot) would turn into the upright face
      const inv = (ux: number, uy: number) => {
        // brute-force inverse on a grid: find raw (x,y) s.t. uprightPoint(raw, rot) ≈ (ux,uy)
        for (let x = 0; x <= 1.0001; x += 0.0025)
          for (let y = 0; y <= 1.0001; y += 0.0025) {
            const u = uprightPoint({ x, y }, W, H, rot);
            if (Math.abs(u.x / u.w - ux) < 0.002 && Math.abs(u.y / u.h - uy) < 0.002) return { x, y };
          }
        throw new Error('no inverse');
      };
      const eyes = inv(0.5, 0.4);
      const mouth = inv(0.5, 0.6);
      expect(rotationFromFace(eyes, mouth, W / H)).toBe(rot);
    }
  });
  it('mirroring from one left/right motion; refuses when the head barely moved', () => {
    const unmirroredCam = [...Array(10).fill({ phase: 'left', cx: 0.62 }), ...Array(10).fill({ phase: 'right', cx: 0.38 })];
    expect(mirrorFromMotion(unmirroredCam).mirrorX).toBe(true); // raw front-camera frames → flip needed
    const mirroredCam = [...Array(10).fill({ phase: 'left', cx: 0.38 }), ...Array(10).fill({ phase: 'right', cx: 0.62 })];
    expect(mirrorFromMotion(mirroredCam).mirrorX).toBe(false);
    expect(mirrorFromMotion([{ phase: 'left', cx: 0.5 }, { phase: 'right', cx: 0.51 }]).mirrorX).toBeNull();
  });
});

describe('viewing volume & recommended hinge angle (derived, not hard-coded)', () => {
  const cal = { ...defaultCalibration('iphone-duo-inner'), displayMode: 'dual' as const, cameraSideWhenUp: 'right' as const };
  const base = { viewportW: 669, viewportH: 951, segments: [], estimatedFoldY: 475.5 };
  const obj = (L: ReturnType<typeof computeLayout>) => {
    const s = L.stageAnchor;
    return { points: [s, [s[0], s[1] + 0.035, s[2]] as Vec3, [s[0], s[1] + 0.07, s[2]] as Vec3], topIndex: 2 };
  };
  it('produces a non-empty volume in a plausible range for the Duo at 110°', () => {
    const L = computeLayout(cal, { ...base, hingeAngleDeg: 110 });
    const v = computeViewingVolume(L, obj(L), 62);
    expect(v.best.score).toBeGreaterThan(0.3);
    expect(v.best.crosses).toBe(true);
    expect(v.distance[0]).toBeGreaterThanOrEqual(0.25);
    expect(v.distance[1]).toBeLessThanOrEqual(0.8);
    expect(v.best.cameraMargin).toBeGreaterThan(0.1);
  });
  it('recommends an angle from the candidate list based on volume size', () => {
    const r = recommendHingeAngle((a) => computeLayout(cal, { ...base, hingeAngleDeg: a }), obj, 62);
    expect([90, 100, 105, 110, 115, 120, 135]).toContain(r.angle);
    expect(r.table).toHaveLength(7);
    expect(r.table.find((t) => t.angle === r.angle)!.goodCount).toBeGreaterThan(0);
  });
  it('an eye outside the camera FOV is never recommended', () => {
    const L = computeLayout(cal, { ...base, hingeAngleDeg: 110 });
    const v = computeViewingVolume(L, obj(L), 20); // very narrow FOV → fewer valid positions
    if (v.best.score > 0) expect(v.best.cameraMargin).toBeGreaterThan(0.1);
  });
});

describe('readiness & guidance', () => {
  const g = (p: Partial<GuidanceInput>): GuidanceInput => ({
    faceTracked: true, trackingConfidence: 0.9, eyeRel: [0, 0.2, 0.3], distance: [0.3, 0.45], height: [0.12, 0.3], lateral: [-0.04, 0.04],
    scaleTrusted: false, lowLight: false, hinge: { status: 'UNVERIFIED' }, device: 'UNVERIFIED', cameraPosition: 'UNVERIFIED', cameraIdentity: 'UNVERIFIED', projectionValid: true, fps: 60, ...p,
  });
  it('READY only after a stability window; guided (not sensor) when inputs are user-confirmed', () => {
    const r = new ReadinessEngine();
    expect(r.evaluate(0, g({})).ready).toBe(false);
    expect(r.evaluate(1000, g({})).instruction).toBe('位置合適，請保持兩秒');
    const s = r.evaluate(1900, g({}));
    expect(s.ready).toBe(true);
    expect(s.kind).toBe('guided');
  });
  it('exactly one instruction, highest priority first; no fake centimetre precision without trusted scale', () => {
    const r = new ReadinessEngine();
    const s = r.evaluate(0, g({ eyeRel: [0.1, 0.05, 0.6] }));
    expect(s.instruction).toBe('請靠近少少');
    const s2 = new ReadinessEngine().evaluate(0, g({ eyeRel: [0.1, 0.2, 0.3], scaleTrusted: true }));
    expect(s2.instruction).toMatch(/^請向左移約 \d+ 厘米$/);
  });
  it('hysteresis: jitter around the boundary does not flicker', () => {
    const h = new Hysteresis(0, 0.04);
    const seq = [0, 0.01, 0.02, 0.03, 0.01, 0.035, 0.0].map((e) => h.update(e));
    expect(seq.every(Boolean)).toBe(true);
    expect(h.update(0.05)).toBe(false);
    expect(h.update(0.01)).toBe(false); // must come fully back inside before PASS again
    expect(h.update(0)).toBe(true);
  });
  it('re-acquisition grace: a 0.5 s tracking dropout keeps READY; a long loss cancels it', () => {
    const r = new ReadinessEngine();
    for (let t = 0; t <= 2000; t += 100) r.evaluate(t, g({}));
    expect(r.evaluate(2300, g({ faceTracked: false, eyeRel: null })).ready).toBe(true);
    expect(r.evaluate(2600, g({})).ready).toBe(true);
    for (let t = 2700; t <= 4000; t += 100) r.evaluate(t, g({ faceTracked: false, eyeRel: null }));
    expect(r.evaluate(4100, g({ faceTracked: false, eyeRel: null })).ready).toBe(false);
  });
  it('never READY while the camera position is FAIL (unconfirmed side contradicted by data)', () => {
    const r = new ReadinessEngine();
    for (let t = 0; t <= 3000; t += 100) r.evaluate(t, g({ cameraPosition: 'FAIL' }));
    expect(r.evaluate(3100, g({ cameraPosition: 'FAIL' })).ready).toBe(false);
  });
});

import { conflictDeg, maxConflictDeg } from '../../src/setup/binocular';
describe('binocular conflict (RC-09) drives the design', () => {
  const D = defaultCalibration('iphone-duo-inner');
  const mk = (frac: number, ang: number) => computeLayout({ ...D, displayMode: 'dual', stageDepthFraction: frac, cameraSideWhenUp: 'right' }, { viewportW: 669, viewportH: 951, segments: [], estimatedFoldY: 475.5, hingeAngleDeg: ang });
  const pts = (L: ReturnType<typeof mk>) => [0, 0.25, 0.5, 0.75, 1].map((k) => [L.stageAnchor[0], 0.07 * k, L.stageAnchor[2]] as Vec3);
  it('points ON a display have zero conflict; points in front of the glass do not', () => {
    const L = mk(0.15, 100);
    expect(conflictDeg(L, [0, 0.25, 0.4], [0.01, 0, 0.05])!).toBeCloseTo(0, 6);
    expect(conflictDeg(L, [0, 0.25, 0.4], [0, 0.05, 0.012])!).toBeGreaterThan(0.05);
  });
  it('recommended geometry has far lower conflict than the rejected v1 geometry (110°, stage 42 %, 33 cm)', () => {
    const old = mk(0.42, 110);
    // like-for-like: WORST-point (head) conflict for both the rejected and the new geometry
    const oldC = maxConflictDeg(old, [0, Math.sin(0.7) * 0.33, old.stageAnchor[2] + Math.cos(0.7) * 0.33], pts(old));
    const rec = recommendHingeAngle((a) => mk(0.28, a), (L) => ({ points: pts(L), topIndex: 4 }), 62);
    const L = mk(0.28, rec.angle);
    const v = computeViewingVolume(L, { points: pts(L), topIndex: 4 }, 62);
    console.log(`recommended ${rec.angle}° · distance ${v.distance.map((x) => x.toFixed(2))} m · conflict ${v.best.conflictDeg.toFixed(3)}° vs old ${oldC.toFixed(3)}°`);
    expect(v.best.conflictDeg).toBeLessThan(oldC / 2);
  });
});

import { mirrorFromRaw } from '../../src/setup/axis-calibration';
import { sanitize as sanitizeCal } from '../../src/calibration/calibration';
import { estimateFoldY } from '../../src/core/geometry/layout';
import { uprightPoint as up2 } from '../../src/tracking/head-estimator';
describe('review regressions (Directive 02 review round 1)', () => {
  it('B H-1: mirror is decided with the NEWLY voted rotation (true 180°, stored 0°)', () => {
    // viewer moves to their LEFT; an un-mirrored camera rotated 180° sees the face move to raw-image LEFT
    const raw = [
      ...Array(10).fill(0).map(() => ({ phase: 'left' as const, x: 0.38, y: 0.5, aspect: 4 / 3 })),
      ...Array(10).fill(0).map(() => ({ phase: 'right' as const, x: 0.62, y: 0.5, aspect: 4 / 3 })),
    ];
    // in the 180°-upright frame "left" appears at cx 0.62 > right → mirrorX true (correct for raw frames)
    expect(mirrorFromRaw(raw, 180).mirrorX).toBe(true);
    // the bug: deciding in the stale 0° frame flips the answer
    expect(mirrorFromRaw(raw, 0).mirrorX).toBe(false);
    void up2;
  });
  it('B H-2: v4 profile with x = 0 (only y moved) migrates to the off-centre MODEL, not a centred custom lens', () => {
    const v4 = { ...defaultCalibration('iphone-duo-inner'), version: 4, cameraProfiles: { inner: { ...defaultCalibration('iphone-duo-inner').cameraProfiles.inner, xMm: 0, yMm: 30 } } };
    expect(sanitizeCal(v4, 'desktop').cameraProfiles.inner.mount).toBe('model');
  });
  it('C H-1: fold estimate uses the known 951-CSS panel, not stale screen.height', () => {
    expect(estimateFoldY(825, 951, false)).toBeCloseTo(349.5, 6);
  });
  it('C H-2: recommended angle and seam crossing are stable across Safari toolbar heights (825 / 902 / 951)', () => {
    const recs: number[] = [];
    for (const H of [825, 902, 951]) {
      const base = { viewportW: 669, viewportH: H, segments: [], estimatedFoldY: estimateFoldY(H, 951, H === 951) };
      const cal = { ...defaultCalibration('iphone-duo-inner'), displayMode: 'dual' as const, cameraSideWhenUp: 'right' as const };
      const obj = (L: ReturnType<typeof computeLayout>) => ({ points: [0, 0.5, 1].map((k) => [L.stageAnchor[0], 0.06 * k, L.stageAnchor[2]] as Vec3), topIndex: 2 });
      const r = recommendHingeAngle((a) => computeLayout(cal, { ...base, hingeAngleDeg: a }), obj, 62);
      const L = computeLayout(cal, { ...base, hingeAngleDeg: r.angle });
      expect(computeViewingVolume(L, obj(L), 62).best.crosses).toBe(true);
      recs.push(r.angle);
    }
    console.log('recommended by toolbar height 825/902/951:', recs.join(' / '));
    expect(Math.max(...recs) - Math.min(...recs)).toBeLessThanOrEqual(15);
  });
  it('C M-4/L-8: landscape or an ASSUMED (fixed) angle never reaches READY', () => {
    const base = { faceTracked: true, trackingConfidence: 0.9, eyeRel: [0, 0.2, 0.3] as [number, number, number], distance: [0.3, 0.45] as [number, number], height: [0.12, 0.3] as [number, number], lateral: [-0.04, 0.04] as [number, number], scaleTrusted: false, lowLight: false, device: 'UNVERIFIED' as const, cameraPosition: 'UNVERIFIED' as const, cameraIdentity: 'UNVERIFIED' as const, projectionValid: true, fps: 60 };
    const land = new ReadinessEngine();
    const fixed = new ReadinessEngine();
    for (let t = 0; t <= 3000; t += 100) {
      land.evaluate(t, { ...base, hinge: { status: 'UNVERIFIED' }, orientation: 'FAIL' });
      fixed.evaluate(t, { ...base, hinge: { status: 'FAIL', instruction: '請確認手機摺疊角度' } });
    }
    expect(land.evaluate(3100, { ...base, hinge: { status: 'UNVERIFIED' }, orientation: 'FAIL' }).ready).toBe(false);
    expect(fixed.evaluate(3100, { ...base, hinge: { status: 'FAIL' } }).ready).toBe(false);
  });
  it('A M-3: seam with the production BEND geometry — edge rows map to the reference intersection', () => {
    const cal = { ...defaultCalibration('iphone-duo-inner'), displayMode: 'dual' as const };
    for (const a of [90, 110, 135]) {
      const L = computeLayout(cal, { viewportW: 669, viewportH: 951, segments: [], estimatedFoldY: 475.5, hingeAngleDeg: a });
      const up = L.dual!.upper;
      const lo = L.dual!.lower;
      for (const E of [[0, 0.25, 0.33], [0.08, 0.3, 0.3]] as Vec3[])
        for (let i = 0; i <= 4; i++) {
          const k = i / 4;
          const Xu: Vec3 = [up.pa[0] + (up.pb[0] - up.pa[0]) * k, up.pa[1], up.pa[2]];
          const Xl: Vec3 = [lo.pc[0] + (lo.pb[0] - lo.pa[0]) * k, lo.pc[1], lo.pc[2]];
          const ru = refHit(E, Xu, up)!;
          const rl = refHit(E, Xl, lo)!;
          const nu = projectToNdc(generalizedPerspective(up, E, 0.003, 30), Xu);
          const nl = projectToNdc(generalizedPerspective(lo, E, 0.003, 30), Xl);
          expect((nu[1] + 1) / 2).toBeCloseTo(ru.v, 7);
          expect((nl[1] + 1) / 2).toBeCloseTo(rl.v, 7);
          expect(ru.v).toBeCloseTo(0, 9);
          expect(rl.v).toBeCloseTo(1, 9);
          expect((nu[0] + 1) / 2).toBeCloseTo((nl[0] + 1) / 2, 7); // same column on both sides of the crease rows
        }
    }
  });
});

describe('Round-2 A: genuine cross-crease continuity with the production BEND geometry', () => {
  // A straight world segment from in front of the lower display up to behind the upper display.
  // For each sample, find the display it projects into (production Kooima) and convert to the
  // continuous CSS row on the physical panel. With a correct bend model the row coordinate must
  // move monotonically with NO jump at the crease (jump ≤ local step), for many eyes and angles.
  it('CSS row of a fold-crossing line is continuous (no gap / overlap at the crease)', () => {
    const cal = { ...defaultCalibration('iphone-duo-inner'), displayMode: 'dual' as const };
    for (const a of [90, 105, 115, 120, 135])
      for (const E of [[0, 0.25, 0.33], [0.06, 0.3, 0.4], [-0.05, 0.2, 0.45]] as Vec3[]) {
        const L = computeLayout(cal, { viewportW: 669, viewportH: 951, segments: [], estimatedFoldY: 475.5, hingeAngleDeg: a });
        const rows: number[] = [];
        const N = 400;
        for (let i = 0; i <= N; i++) {
          const t = i / N;
          const X: Vec3 = [0.01, 0.002 + 0.06 * t, 0.03 - 0.06 * t]; // rises from the lower display to behind the upper one
          let row: number | null = null;
          for (const p of L.planes) {
            const r = generalizedPerspective(p.plane, E, 0.003, 30);
            const n = projectToNdc(r, X);
            const u = (n[0] + 1) / 2;
            const v = (n[1] + 1) / 2;
            if (u < 0 || u > 1 || v < -1e-9 || v > 1 + 1e-9) continue;
            row = p.rect.y + (1 - v) * p.rect.h; // CSS row on the physical panel
            break;
          }
          if (row !== null) rows.push(row);
        }
        expect(rows.length).toBeGreaterThan(50);
        const steps = rows.slice(1).map((r, i) => r - rows[i]);
        const typical = steps.map(Math.abs).sort((x, y) => x - y)[Math.floor(steps.length / 2)];
        for (const st of steps) expect(st).toBeLessThanOrEqual(1e-9); // monotonic upward on screen
        expect(Math.max(...steps.map(Math.abs))).toBeLessThan(typical * 3 + 0.5); // no jump at the crease
      }
  });
});

import { writeFileSync, mkdirSync } from 'node:fs';
import { evidenceRoot } from '../evidence-root';

const EV_ROOT = evidenceRoot();
describe('generated geometry evidence (no hand-copied numbers in docs)', () => {
  it('writes geometry/RECOMMENDATION.json from the production engines (docs/evidence with EVIDENCE=1)', () => {
    const D0 = defaultCalibration('iphone-duo-inner');
    const out: Record<string, unknown>[] = [];
    for (const H of [825, 867, 902, 951]) {
      const base = { viewportW: 669, viewportH: H, segments: [], estimatedFoldY: estimateFoldY(H, 951, H === 951) };
      const cal = { ...D0, displayMode: 'dual' as const, cameraSideWhenUp: 'right' as const };
      const obj = (L: ReturnType<typeof computeLayout>) => ({ points: [0, 0.5, 1].map((k) => [L.stageAnchor[0], 0.8 * 0.0789 * k, L.stageAnchor[2]] as Vec3), topIndex: 2 });
      const r = recommendHingeAngle((a) => computeLayout(cal, { ...base, hingeAngleDeg: a }), obj, 62);
      const L = computeLayout(cal, { ...base, hingeAngleDeg: r.angle });
      const v = computeViewingVolume(L, obj(L), 62);
      out.push({ viewportHeight: H, recommendedDeg: r.angle, distanceM: v.distance.map((x) => +x.toFixed(3)), heightM: v.height.map((x) => +x.toFixed(3)), worstConflictDeg: +v.best.conflictDeg.toFixed(3), table: r.table });
    }
    const old = computeLayout({ ...D0, displayMode: 'dual', stageDepthFraction: 0.42 }, { viewportW: 669, viewportH: 951, segments: [], estimatedFoldY: 475.5, hingeAngleDeg: 110 });
    const oldPts = [0, 0.5, 1].map((k) => [old.stageAnchor[0], 0.95 * 0.0789 * k, old.stageAnchor[2]] as Vec3);
    const oldConflict = maxConflictDeg(old, [0, Math.sin(0.7) * 0.33, old.stageAnchor[2] + Math.cos(0.7) * 0.33], oldPts);
    mkdirSync(`${EV_ROOT}/geometry`, { recursive: true });
    writeFileSync(`${EV_ROOT}/geometry/RECOMMENDATION.json`, JSON.stringify({ generatedBy: 'tests/unit/reference-and-setup.test.ts', v1RejectedGeometryWorstConflictDeg: +oldConflict.toFixed(3), byViewportHeight: out }, null, 2));
    expect(out).toHaveLength(4);
  });
  it('Round-2 N2 regression: a hinge check in ADJUST (stale sensor) never reaches READY', () => {
    const r = new ReadinessEngine();
    const g = { faceTracked: true, trackingConfidence: 0.9, eyeRel: [0, 0.2, 0.3] as [number, number, number], distance: [0.3, 0.45] as [number, number], height: [0.12, 0.3] as [number, number], lateral: [-0.04, 0.04] as [number, number], scaleTrusted: false, lowLight: false, hinge: { status: 'ADJUST' as const, instruction: 'x' }, device: 'UNVERIFIED' as const, cameraPosition: 'UNVERIFIED' as const, cameraIdentity: 'UNVERIFIED' as const, projectionValid: true, fps: 60 };
    for (let t = 0; t <= 4000; t += 100) r.evaluate(t, g);
    expect(r.evaluate(4100, g).ready).toBe(false);
  });
});
