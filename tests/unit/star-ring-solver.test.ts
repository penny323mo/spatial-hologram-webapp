/**
 * D06-C §C6 / AC-VC-5…8 — STEP 4 star – ring alignment and its solver (docs/DIRECTIVE_06_SPEC.md).
 * A simulated viewer moves sideways until the star looks centred in the ring (judged on the TRUE geometry with the
 * star drawn for the TRACKED eye); the app then only uses what it knows (ring, drawn star, tracked eye).
 */
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../src/core/math/vec3';
import { acceptFit, correctEye, fitLateral, fitScaleOffset, HINGE_STEP_FOR_ANSWER, sightPlane, trueFrom, sightBreak, sightTarget, straightX, type SightTarget } from '../../src/setup/visual-calibration';
import { perceptualKey, perceptualStatus } from '../../src/setup/perceptual';
import { frame, physical, render } from './helpers/observer';
import { estimate, layouts, type Truth } from './helpers/viewer-sim';

const truth: Truth = { side: 'left', hingeDeg: 110 };
const { app, phys } = layouts(truth);
const camX = app.camera.position[0];
const A = phys.stageAnchor;
const FOLD = Math.min(phys.dual!.lower.pa[2], phys.dual!.lower.pc[2]);
// gun-sight lines across the crease (ring on the lower glass → star far behind), drawn for N
const TARGETS: SightTarget[] = [
  sightTarget('left', [-0.08, 0.25, 0.42], A[0] - 0.012, FOLD),
  sightTarget('right', [0.08, 0.25, 0.42], A[0] + 0.012, FOLD),
];
type Fault = { b: number; g: number; mirror?: boolean };
const track = (E: Vec3, f: Fault): Vec3 => [camX + (f.mirror ? -1 : 1) * f.g * (E[0] - camX) + f.b, E[1], E[2]];

/**
 * The viewer slides sideways (at the nominal height / distance) until the line looks straight — judged on the TRUE
 * geometry only (the target is drawn for N, independent of tracking). The app then knows the tracker reading and
 * computes the truth from geometry at the TRACKED height / distance.
 */
function align(t: SightTarget, f: Fault, userErrM = 0): { tracked: Vec3; truth: Vec3; implied: Vec3 } | null {
  const y = t.nominal[1], z = t.nominal[2];
  const x = straightX(t, y, z, phys.planes);
  if (x === null) return null;
  const Et: Vec3 = [x + userErrM, y, z];
  const Ek = track(Et, f);
  const xi = straightX(t, Ek[1], Ek[2], phys.planes);
  if (xi === null) return null;
  return { tracked: Ek, truth: Et, implied: [xi, Ek[1], Ek[2]] };
}

const VIEWS: Vec3[] = [[0, 0.25, 0.42], [-0.1, 0.25, 0.42], [0.1, 0.25, 0.42]];
const errAt = (f: Fault, fit?: { gain: number; offset: number }) => VIEWS.map((v) => { let pe = track(v, f); if (fit) pe = correctEye(pe, fit); return frame(app, phys, pe, v).max; });

describe('AC-VC-5: the two alignments recover lateral offset and gain; centre AND sides improve', () => {
  for (const f of [{ b: 0.01, g: 1 }, { b: -0.01, g: 1 }, { b: 0, g: 1.2 }, { b: 0, g: 0.8 }, { b: 0.006, g: 1.15 }, { b: -0.008, g: 0.85 }] as Fault[])
    it(`offset ${f.b * 1000} mm · gain ${f.g}`, () => {
      const obs = TARGETS.map((t) => align(t, f)!);
      expect(obs.every(Boolean)).toBe(true);
      const fit = fitLateral(obs.map((o) => ({ tracked: o.tracked[0], truth: o.implied[0] })))!;
      // the inverse of the injected fault: true = (tracked − camX − b) / g + camX
      const wantGain = 1 / f.g, wantOffset = camX - (camX + f.b) / f.g;
      const before = errAt(f), after = errAt(f, fit);
      console.log(`[AC-VC-5] b ${f.b * 1000} g ${f.g}: gain ${fit.gain.toFixed(4)} (want ${wantGain.toFixed(4)}) offset ${(fit.offset * 1000).toFixed(2)} mm (want ${(wantOffset * 1000).toFixed(2)}) · error centre/L/R before ${before.map((e) => e.toFixed(3)).join('/')}° after ${after.map((e) => e.toFixed(3)).join('/')}°`);
      expect(Math.abs(fit.gain - wantGain) / wantGain).toBeLessThanOrEqual(0.03);
      // offset compared where it matters: the corrected eye at the centre within 1 mm
      expect(Math.abs(correctEye(track(VIEWS[0], f), fit)[0] - VIEWS[0][0])).toBeLessThanOrEqual(0.001);
      expect(Math.max(...after)).toBeLessThanOrEqual(0.5 * Math.max(...before));
      after.forEach((a, i) => expect(a, `view ${i}`).toBeLessThanOrEqual(before[i] + 0.01));
    });
  it('user aim error ±2 mm (recorded, not asserted)', () => {
    const f: Fault = { b: 0.006, g: 1.15 };
    for (const e of [-0.002, 0.002]) {
      const obs = [align(TARGETS[0], f, e)!, align(TARGETS[1], f, -e)!];
      const fit = fitLateral(obs.map((o) => ({ tracked: o.tracked[0], truth: o.implied[0] })))!;
      console.log(`[AC-VC-5 aim ${e * 1000} mm] gain ${fit.gain.toFixed(3)} after ${errAt(f, fit).map((x) => x.toFixed(3)).join('/')}° before ${errAt(f).map((x) => x.toFixed(3)).join('/')}°`);
    }
  });
});

describe('AC-VC-6 / 7: no centre-better-side-worse; a worse result never replaces a valid one', () => {
  it('an offset-only correction that fixes the centre but worsens a side under a gain error is rejected', () => {
    const f: Fault = { b: 0, g: 1.2 };
    const centre = { tracked: track(VIEWS[0], f)[0], truth: 0 };
    const obs = [...TARGETS.map((t) => align(t, f)!).map((o) => ({ tracked: o.tracked[0], truth: o.implied[0] })), centre];
    const offsetOnly = { gain: 1, offset: -centre.tracked };
    const r = acceptFit(obs, offsetOnly);
    console.log('[AC-VC-6]', JSON.stringify(r));
    expect(r.accept).toBe(false);
  });
  it('a stored valid calibration is kept when the new fit is worse on the same data', () => {
    const f: Fault = { b: 0, g: 1 };
    const obs = TARGETS.map((t) => align(t, f)!).map((o) => ({ tracked: o.tracked[0], truth: o.implied[0] }));
    const noisy = { gain: 1.1, offset: 0.004 };
    expect(acceptFit(obs, noisy, { gain: 1, offset: 0 }).accept).toBe(false);
    expect(acceptFit(obs, { gain: 1, offset: 0 }, { gain: 1, offset: 0 }).accept).toBe(true);
  });
});

describe('AC-VC-8: mirror, tracking loss, camera switch', () => {
  it('sensitivity: the ring break per mm of lateral eye offset (recorded)', () => {
    const t = TARGETS[0];
    const x0 = straightX(t, t.nominal[1], t.nominal[2], phys.planes)!;
    const b1 = sightBreak(t, [x0 + 0.001, t.nominal[1], t.nominal[2]], phys.planes);
    console.log(`[C6 sensitivity] whole at x ${(x0 * 1000).toFixed(2)} mm (N ${t.nominal[0] * 1000}) · break ${(b1 * 1000).toFixed(3)} mm on the ground per mm of eye offset`);
    expect(Math.abs(x0 - t.nominal[0])).toBeLessThan(0.0005);
  });
  it('mirrored tracking: no head position aligns the target, or the fit reports a negative gain → advanced mode', () => {
    const f: Fault = { b: 0, g: 1, mirror: true };
    const obs = TARGETS.map((t) => align(t, f));
    const usable = obs.filter(Boolean) as NonNullable<(typeof obs)[number]>[];
    const fit = usable.length >= 2 ? fitLateral(usable.map((o) => ({ tracked: o.tracked[0], truth: o.implied[0] }))) : null;
    console.log('[AC-VC-8 mirror]', usable.length, fit && fit.gain.toFixed(3));
    expect(usable.length < 2 || !!fit?.mirrored).toBe(true);
  });
  it('tracking lost at the tap → nothing recorded; one alignment alone gives no fit (retry)', () => {
    const o = align(TARGETS[0], { b: 0, g: 1 })!;
    expect(fitLateral([{ tracked: o.tracked[0], truth: o.implied[0] }])).toBeNull();
  });
  it('a camera switch makes the stored visual calibration stale', () => {
    const k = (role: string) => perceptualKey({ profile: 'iphone-duo-inner', w: 669, h: 951, orientation: 'portrait-primary', role, hingeSource: 'manual' });
    const rec = { version: 1, status: 'confirmed' as const, xDeltaMm: 0, sweepMm: null, key: k('inner'), at: 0 };
    expect(perceptualStatus(rec, k('inner'))).toBe('confirmed');
    expect(perceptualStatus(rec, k('outer'))).toBe('stale');
  });
});

describe('C5: STEP 3 answer → hinge direction (observer reconstruction)', () => {
  /** mean vertical image displacement (deg) of ground points behind the crease, centre view */
  const backLift = (hingeErr: number) => {
    const l = layouts(truth, { hingeErrDeg: hingeErr });
    const E: Vec3 = [0, 0.25, 0.42];
    const pe = estimate(l.app, E as never, truth, { hingeErrDeg: hingeErr }) as unknown as Vec3;
    let s = 0, n = 0;
    for (let z = FOLD - 0.01; z >= FOLD - 0.08; z -= 0.01) for (const x of [-0.02, 0, 0.02]) {
      const W: Vec3 = [x, 0, z];
      const px = render(W, pe, l.app); const S = px && physical(px, l.phys);
      if (!S) continue;
      // elevation angle of the perceived vs the true point, from the true eye
      const el = (P: Vec3) => Math.atan2(P[1] - E[1], Math.hypot(P[0] - E[0], P[2] - E[2])) * 180 / Math.PI;
      s += el(S) - el(W); n++;
    }
    return s / n;
  };
  it('the hinge set too LARGE makes the ground behind the crease look higher (a dip / 凹陷) — and vice versa', () => {
    const up = backLift(5), down = backLift(-5);
    console.log(`[C5] back ground elevation shift: hinge +5° → ${up.toFixed(3)}°, −5° → ${down.toFixed(3)}°`);
    expect(Math.sign(up)).toBe(-Math.sign(down));
    expect(Math.abs(up)).toBeGreaterThan(0.1);
    // hinge too large → the back ground looks HIGHER → the crease reads as a dip (凹陷). Product mapping
    // (HINGE_STEP_FOR_ANSWER): 凹陷 → lower the angle, 凸起 → raise it
    expect(up).toBeGreaterThan(0);
    expect(HINGE_STEP_FOR_ANSWER.dip).toBeLessThan(0);
    expect(HINGE_STEP_FOR_ANSWER.bulge).toBeGreaterThan(0);
  });
});

describe('AC-VC-5b: realistic faults through the REAL estimator (IPD scale + camera mount offset) — plane model', () => {
  const cases: [string, { ipdErrM?: number; insetErrMm?: number }][] = [
    ['IPD +6 mm (people differ ±15 %)', { ipdErrM: 0.006 }],
    ['IPD −6 mm', { ipdErrM: -0.006 }],
    ['camera inset +5 mm', { insetErrMm: 5 }],
    ['IPD +6 mm and inset −5 mm', { ipdErrM: 0.006, insetErrMm: -5 }],
  ];
  for (const [name, e] of cases)
    it(name, () => {
      const l = layouts(truth, e);
      const cam = l.app.camera.position;
      const obs = TARGETS.map((t) => {
        const y = t.nominal[1], z = t.nominal[2];
        const x = straightX(t, y, z, l.phys.planes)!; // the person aligns on the TRUE geometry
        const Ek = estimate(l.app, [x, y, z] as never, truth, e) as unknown as number[];
        return { tracked: Ek, plane: sightPlane(t, l.phys.planes)! };
      });
      const fit = fitScaleOffset(obs, cam)!;
      const views: Vec3[] = [[0, 0.25, 0.42], [-0.1, 0.25, 0.42], [0.1, 0.25, 0.42], [0, 0.2, 0.38]];
      const before = views.map((v) => { const Ek = estimate(l.app, v as never, truth, e) as unknown as number[]; return Math.hypot(Ek[0] - v[0], Ek[1] - v[1], Ek[2] - v[2]) * 1000; });
      const after = views.map((v) => { const Ek = estimate(l.app, v as never, truth, e) as unknown as number[]; const c = trueFrom(Ek, cam, fit.s, fit.b); return Math.hypot(c[0] - v[0], c[1] - v[1], c[2] - v[2]) * 1000; });
      console.log(`[AC-VC-5b] ${name}: s ${fit.s.toFixed(4)} b ${(fit.b * 1000).toFixed(2)} mm · eye error mm before ${before.map((x) => x.toFixed(1)).join('/')} after ${after.map((x) => x.toFixed(2)).join('/')}`);
      for (const a of after) expect(a).toBeLessThanOrEqual(1.0);
      expect(fit.rms).toBeLessThan(fit.rmsBefore + 1e-9);
    });
  it('the straight-looking locus does not depend on the viewing distance (plane model)', () => {
    const t = TARGETS[0];
    const xs = [0.36, 0.42, 0.5].map((z) => straightX(t, 0.25, z, phys.planes)!);
    console.log('[C6 plane] x at z 0.36 / 0.42 / 0.50 =', xs.map((x) => (x * 1000).toFixed(3)).join(' / '), 'mm');
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.0002);
  });
});
