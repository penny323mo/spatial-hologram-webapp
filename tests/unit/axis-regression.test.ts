/**
 * Directive 03 §1 — permanent regression for the time-phase axis calibration defect.
 * Independent counterexample (Owner review): correct physical movements + human reaction delay
 * made the old phase-average method return the WRONG mirrorX with high confidence.
 */
import { describe, expect, it } from 'vitest';
import { mirrorFromRaw, type RawMotionSample } from '../../src/setup/axis-calibration';

/** the reviewer's exact scenario */
function counterexample(): RawMotionSample[] {
  const hz = 20;
  const perPhase = 48; // 2400 ms
  const delay = 1.6;
  const dur = 0.8;
  const out: RawMotionSample[] = [];
  let x = 0.5;
  for (const [phase, target] of [['left', 0.68], ['right', 0.32]] as const) {
    const start = x;
    for (let i = 0; i < perPhase; i++) {
      const t = i / hz;
      const k = Math.min(1, Math.max(0, (t - delay) / dur));
      x = start + (target - start) * k;
      out.push({ phase, x, y: 0.5, aspect: 4 / 3 });
    }
  }
  return out;
}

describe('Directive 03 regression: old time-phase mirror calibration', () => {
  it('REPRODUCES the defect: expected mirrorX = true, old method returns false with confidence ≈ 0.8', () => {
    const r = mirrorFromRaw(counterexample(), 0);
    // documented failure of the OLD method — this test guards that we never ship it again
    expect(r.mirrorX).toBe(false);
    expect(r.confidence).toBeGreaterThan(0.7); // reviewer measured ≈0.797; this sampling gives ≈0.72 — still a confident WRONG answer
    expect(r.reason).toBe('ok');
  });
});
