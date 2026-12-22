/**
 * Directive 07 R37 — self-check of the G1 selector (scripts/select-tests.mjs, docs/DIRECTIVE_07_SPEC.md §5).
 */
import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error — plain ESM script without types
import { plan, verdict } from '../../scripts/select-tests.mjs';

type Run = { name: string; args: string[] };
const specsOf = (p: { runs: Run[] }) => p.runs.flatMap((r) => r.args.filter((a) => a.endsWith('.spec.ts')));
const ALL = readdirSync('tests/e2e').filter((f) => f.endsWith('.spec.ts')).map((f) => `tests/e2e/${f}`);
const GPU_GATED = ['tests/e2e/d06c-calibration.spec.ts', 'tests/e2e/d06-journeys.spec.ts'];

describe('R37 — G1 selection covers the D06-C / D07 consumer core', () => {
  it("reviewer dry run (visual-calibration.ts + consumer-ui.ts) selects the deterministic consumer regression", () => {
    const p = plan(['src/setup/visual-calibration.ts', 'src/ui/consumer-ui.ts']);
    expect(specsOf(p)).toContain('tests/e2e/d07-consumer.spec.ts');
    expect(p.unit).toEqual(expect.arrayContaining(['src/setup/visual-calibration.ts', 'src/ui/consumer-ui.ts']));
  });
  it.each([
    'src/calibration/calibration.ts', 'src/calibration/availability.ts', 'src/setup/setup-controller.ts', 'src/tracking/tracking-manager.ts',
    'src/ui/setup-ui.ts', 'src/ui/consumer-ui.ts', 'src/app.ts', 'src/diagnostics/spatial-report.ts', 'src/character/character.ts',
  ])('%s selects d07-consumer', (f) => {
    expect(specsOf(plan([f]))).toContain('tests/e2e/d07-consumer.spec.ts');
  });
  it('every selected spec exists; GPU-gated journeys are never selected; no selection is the whole suite', () => {
    const files = [...ALL, 'src/core/geometry/layout.ts', 'src/render/renderer.ts', 'src/setup/visual-calibration.ts', 'src/ui/consumer-ui.ts', 'src/app.ts', 'package.json'];
    for (const f of files) {
      const s = specsOf(plan([f]));
      for (const x of s) expect(existsSync(x), `${f} → ${x}`).toBe(true);
      for (const g of GPU_GATED) if (f !== g) expect(s, `${f} selects GPU-gated ${g}`).not.toContain(g);
      expect(new Set(s).size, f).toBeLessThan(ALL.length);
    }
  });
  it('skipped is not passed: a run that executed no test is INCOMPLETE', () => {
    expect(verdict([{ status: 0, stats: { expected: 12, skipped: 0, unexpected: 0 } }])).toBe('TARGETED_TESTS_PASSED');
    expect(verdict([{ status: 0, stats: { expected: 0, skipped: 7, unexpected: 0 } }])).toBe('TARGETED_TESTS_INCOMPLETE');
    expect(verdict([{ status: 0, stats: null }])).toBe('TARGETED_TESTS_INCOMPLETE');
    expect(verdict([{ status: 1, stats: { expected: 3, skipped: 0, unexpected: 1 } }])).toBe('TARGETED_TESTS_FAILED');
    expect(verdict([{ status: 0, stats: { expected: 2, skipped: 0, unexpected: 0 }, unit: true }])).toBe('TARGETED_TESTS_PASSED');
  });
  it('review 2026-12-22: a fake-camera flow runs in the one-worker Chromium group also when its own file changed', () => {
    const flows = ['d07-consumer', 'd07-review', 'd07-review2', 'review-2026-12-22', 'consumer-screens'].map((n) => `tests/e2e/${n}.spec.ts`);
    const p = plan([...flows, 'src/calibration/calibration.ts', 'src/ui/consumer-ui.ts']) as { runs: Run[] };
    for (const f of flows) {
      const runs = p.runs.filter((r) => r.args.includes(f));
      expect(runs.length, f).toBe(1);
      expect(runs[0].args, f).toContain('--workers=1');
      expect(runs[0].args, f).not.toContain('--project=duo-webkit');
    }
  });
  it('review 2026-12-22: the pixel journeys of d06-layout (> 15 min each on software GL) are named as NOT RUN, the rest runs', () => {
    const p = plan(['tests/e2e/d06-layout.spec.ts']) as { runs: Run[]; risks: string[] };
    const r = p.runs.find((x) => x.args.includes('tests/e2e/d06-layout.spec.ts'))!;
    expect(r.args[r.args.indexOf('--grep-invert') + 1]).toBe('Journey E');
    expect(p.risks.join()).toMatch(/Journey E.*NOT RUN/);
  });
});
