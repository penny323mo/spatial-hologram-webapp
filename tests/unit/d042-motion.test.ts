/** Directive 04.2 WP-02 — procedural motions and transitions (pose level; real-bone checks in e2e). */
import { describe, expect, it } from 'vitest';
import { ACTION_MOTIONS, blendPose, fadeShift, DANCE_MOTIONS, MOTION_LABEL, PROCEDURAL_MOTIONS, proceduralPose, type Pose } from '../../src/character/procedural-motion';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
function maxJump(a: Pose, b: Pose): number {
  let m = 0;
  for (const k of Object.keys({ ...a.rot, ...b.rot }) as (keyof Pose['rot'])[]) {
    const x = a.rot[k] ?? [0, 0, 0];
    const y = b.rot[k] ?? [0, 0, 0];
    for (let i = 0; i < 3; i++) m = Math.max(m, Math.abs(wrap(y[i] - x[i])));
  }
  return m;
}

describe('WP-02 motions', () => {
  it('every consumer motion has a Chinese label and is in the action or dance list', () => {
    for (const m of PROCEDURAL_MOTIONS) expect(MOTION_LABEL[m]).toBeTruthy();
    expect(new Set([...ACTION_MOTIONS, ...DANCE_MOTIONS]).size).toBe(PROCEDURAL_MOTIONS.length);
  });
  it('every motion is finite and the new ones really differ from the idle pose', () => {
    for (const m of PROCEDURAL_MOTIONS)
      for (let t = 0; t < 10; t += 0.37) {
        const p = proceduralPose(m, t);
        for (const r of Object.values(p.rot)) for (const v of r!) expect(Number.isFinite(v)).toBe(true);
      }
    for (const m of ['Wave', 'Turn', 'Step', 'Reach', 'Dance: Full Turn'] as const) {
      let d = 0;
      for (let t = 0; t < 6; t += 0.25) d = Math.max(d, maxJump(proceduralPose('Idle', t), proceduralPose(m, t)));
      expect(d, m).toBeGreaterThan(0.2); // Turn spreads 0.8 rad over hips + spine + chest + upperChest
    }
  });
  it('Static has no time terms (nothing moves except the viewer)', () => {
    expect(proceduralPose('Static', 0)).toEqual(proceduralPose('Static', 7.3));
  });
  it('Step really moves the hips toward and away from the viewer; Full Turn completes 360°', () => {
    const zs = Array.from({ length: 80 }, (_, i) => proceduralPose('Step', i * 0.05).hips[2]);
    expect(Math.max(...zs)).toBeGreaterThan(0.07);
    expect(Math.min(...zs)).toBeLessThan(-0.07);
    const yaws = Array.from({ length: 200 }, (_, i) => proceduralPose('Dance: Full Turn', i * 0.025).rot.hips![1]);
    expect(Math.max(...yaws)).toBeGreaterThan(Math.PI * 1.9);
  });
  it('motions are continuous at 60 fps (no single-frame bone jump > 0.35 rad, angles modulo 2π)', () => {
    for (const m of PROCEDURAL_MOTIONS)
      for (let t = 0; t < 12; t += 1 / 60) expect(maxJump(proceduralPose(m, t), proceduralPose(m, t + 1 / 60)), `${m} @ ${t.toFixed(2)}`).toBeLessThan(0.35);
  });
  it('cross-fade between ANY two motions has no single-frame jump > 0.35 rad (0.45 s smoothstep)', () => {
    const d = 0.45;
    for (const a of PROCEDURAL_MOTIONS)
      for (const b of PROCEDURAL_MOTIONS) {
        if (a === b) continue;
      for (const t0 of [0.4, 3.1, 7.77, 13.6]) {
        let prev = proceduralPose(a, t0);
        const shift = fadeShift(prev, proceduralPose(b, t0));
        for (let k = 1; k <= 40; k++) {
          const t = t0 + k / 60;
          const w = Math.min(1, (k / 60) / d);
          const cur = blendPose(proceduralPose(a, t), proceduralPose(b, t), w * w * (3 - 2 * w), shift);
          expect(maxJump(prev, cur), `${a} → ${b}`).toBeLessThan(0.35);
          prev = cur;
        }
      }
      }
  });
  it('blendPose endpoints are the source and target poses', () => {
    const a = proceduralPose('Wave', 1);
    const b = proceduralPose('Reach', 1);
    expect(maxJump(blendPose(a, b, 0), a)).toBeLessThan(1e-12);
    expect(maxJump(blendPose(a, b, 1), b)).toBeLessThan(1e-12);
  });
});
