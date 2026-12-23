/**
 * Where a test writes its measurements. Committed evidence (docs/evidence) belongs to a named run: it is written only when
 * that run names its phase (e.g. D08R4_PHASE=after) or with EVIDENCE=1. An ordinary `npm test` / Playwright run writes to
 * test-results/, so it can never overwrite accepted evidence (review 2026-12-22 V23).
 */
export function evidenceRoot(phaseVariable?: string): string {
  const named = !!process.env.EVIDENCE || (!!phaseVariable && !!process.env[phaseVariable]);
  return named ? 'docs/evidence' : 'test-results/evidence';
}
