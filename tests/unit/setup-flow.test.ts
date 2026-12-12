/** D06 §2–§3 routing (AC-UX-06 / 07 / 08 / 09): calibration success → done → home; skip → builder. */
import { describe, expect, it } from 'vitest';
import { afterReady, afterSkip, initialStep } from '../../src/setup/flow';

describe('D06 flow routing', () => {
  it('calibration success never enters the show (first setup and recalibration alike)', () => {
    expect(afterReady('calibrate')).toBe('done');
  });
  it('the show entry for a calibrated user keeps the D04 viewing-position gate → show', () => {
    expect(afterReady('show')).toBe('show');
  });
  it('skip / camera denied / demo → builder in simulation, never the show', () => {
    expect(afterSkip()).toBe('builder');
  });
  it('cold start: calibrated → home; never set up → welcome; demo started before → home', () => {
    expect(initialStep({ calibrated: true, deviceConfirmed: true, welcomed: true })).toBe('home');
    expect(initialStep({ calibrated: false, deviceConfirmed: false, welcomed: false })).toBe('welcome');
    expect(initialStep({ calibrated: false, deviceConfirmed: true, welcomed: false })).toBe('home');
    expect(initialStep({ calibrated: false, deviceConfirmed: false, welcomed: true })).toBe('home');
  });
});
