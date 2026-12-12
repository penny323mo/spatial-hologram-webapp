import { expect, it } from 'vitest';
import { r09Lag } from './helpers/r09-lag';

it('R09 render-check lag comes from the current filter (old = the hand-copied R09 figures; the current filter lags less)', () => {
  const l = r09Lag();
  console.info(`R09-LAG ${JSON.stringify(l)}`);
  // the pre-R11 filter is unchanged: its figures are the ones the R09 render check was first run with
  expect(l['100 mm/s'].old).toBeCloseTo(14.7, 1);
  expect(l['200 mm/s'].old).toBeCloseTo(28.2, 1);
  expect(l['reversal 150 mm/s'].old).toBeCloseTo(20.5, 1);
  for (const v of Object.values(l)) expect(v.now).toBeLessThan(v.old);
});
