import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultCalibration, type Calibration } from '../../src/calibration/calibration';
import { HingeManager, FAIL_MS, COOLDOWN_MS } from '../../src/hinge/hinge-manager';
import type { AngleSample, Availability, HingeAngleProvider, ProviderId } from '../../src/hinge/types';

/** controllable fake sensor provider */
class FakeSensor implements HingeAngleProvider {
  readonly kind = 'DIRECT_SENSOR_READING' as const;
  readonly label = 'fake';
  cb: ((s: AngleSample) => void) | null = null;
  starts = 0;
  stops = 0;
  status: Availability['status'] = 'AVAILABLE';
  constructor(readonly id: ProviderId, private startDelayMs = 0) {}
  availability(): Availability {
    return this.status === 'AVAILABLE' ? { status: 'AVAILABLE' } : { status: this.status, detail: 'x' } as Availability;
  }
  async start(cb: (s: AngleSample) => void) {
    this.starts++;
    if (this.startDelayMs) await new Promise((r) => setTimeout(r, this.startDelayMs));
    this.cb = cb; // NOTE: keeps the callback even after stop → models a zombie listener
  }
  stop() {
    this.stops++;
  }
  emit(angle: number, t = performance.now()) {
    this.cb?.({ angleDegrees: angle, source: 'DIRECT_SENSOR_READING', provider: this.id, timestamp: t, confidence: 0.95, isEstimated: false, isCalibrated: false, isStale: false, availabilityStatus: 'AVAILABLE' });
  }
}
const unavailable = (id: ProviderId): HingeAngleProvider => ({ id, kind: 'DIRECT_SENSOR_READING', label: id, availability: () => ({ status: 'UNAVAILABLE', detail: '' }), start: async () => { throw new Error('no'); }, stop: () => {} });

let cal: Calibration;
beforeEach(() => {
  vi.useFakeTimers();
  cal = { ...defaultCalibration('iphone-duo-inner'), hingeMode: 'auto' };
});
afterEach(() => vi.useRealTimers());

const flush = async (ms = 0) => { await vi.advanceTimersByTimeAsync(ms); };

describe('HingeManager robustness (AUDIT-HINGE H1–H4, M1)', () => {
  it('H1: a SLOW-starting provider is not failed over on the first frame (startup grace)', async () => {
    const p1 = new FakeSensor('P1-native', 40);
    const m = new HingeManager(() => cal, { p1, p0: unavailable('P0-web'), p2: unavailable('P2-imu') as never });
    const events: string[] = [];
    m.onEvent((e) => events.push(`${e.kind}:${e.to}`));
    void m.select('t');
    m.current(performance.now()); // frame while start is pending
    await flush(50);
    p1.emit(150);
    const s = m.current(performance.now());
    expect(events).toEqual(['source-changed:P1-native']);
    expect(m.activeProvider?.id).toBe('P1-native');
    expect(s.source).toBe('DIRECT_SENSOR_READING');
  });

  it('H2: a STILL hinge with heartbeat samples is never declared failed', async () => {
    const p1 = new FakeSensor('P1-native');
    const m = new HingeManager(() => cal, { p1, p0: unavailable('P0-web'), p2: unavailable('P2-imu') as never });
    await m.select('t');
    for (let i = 0; i < 20; i++) {
      p1.emit(120); // same angle, heartbeat poll
      await flush(500);
      m.current(performance.now());
    }
    expect(m.activeProvider?.id).toBe('P1-native');
  });

  it('H3: after a fallback the old provider is stopped and its zombie samples are ignored', async () => {
    const p1 = new FakeSensor('P1-native');
    const m = new HingeManager(() => cal, { p1, p0: unavailable('P0-web'), p2: unavailable('P2-imu') as never });
    await m.select('t');
    p1.emit(150);
    m.current(performance.now());
    await flush(FAIL_MS + 100);
    m.current(performance.now()); // triggers fallback
    await flush(10);
    expect(p1.stops).toBeGreaterThan(0);
    expect(m.activeProvider?.id).not.toBe('P1-native');
    const before = m.history.latest!.a;
    p1.emit(30); // zombie listener fires
    await flush(16);
    const s = m.current(performance.now());
    expect(s.provider).not.toBe('P1-native');
    expect(Math.abs(m.history.latest!.a - 30)).toBeGreaterThan(20); // history not polluted
    void before;
  });

  it('H4: failed provider gets a cooldown (no flapping), then recovers', async () => {
    const p1 = new FakeSensor('P1-native');
    const m = new HingeManager(() => cal, { p1, p0: unavailable('P0-web'), p2: unavailable('P2-imu') as never });
    const events: string[] = [];
    m.onEvent((e) => events.push(e.kind));
    await m.select('t');
    p1.emit(150);
    await flush(FAIL_MS + 100);
    m.current(performance.now());
    await flush(10);
    const startsAfterFail = p1.starts;
    for (let i = 0; i < 10; i++) {
      await flush(500);
      m.current(performance.now());
    }
    expect(p1.starts).toBe(startsAfterFail); // not restarted inside the cooldown
    await flush(COOLDOWN_MS);
    m.current(performance.now());
    await flush(10);
    expect(p1.starts).toBe(startsAfterFail + 1);
    expect(events).toContain('fallback');
    expect(events).toContain('recovered');
  });

  it('M1: smoothing advances only on NEW samples (render frames do not change the value)', async () => {
    const p1 = new FakeSensor('P1-native');
    const m = new HingeManager(() => cal, { p1, p0: unavailable('P0-web'), p2: unavailable('P2-imu') as never });
    await m.select('t');
    await flush(1000); // finish initial blend
    p1.emit(100);
    m.current(performance.now());
    p1.emit(140);
    const a = m.current(performance.now()).angleDegrees;
    const b = m.current(performance.now()).angleDegrees;
    const c = m.current(performance.now()).angleDegrees;
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it('history records the angle the geometry used each frame (fusion = planes signal)', async () => {
    const m = new HingeManager(() => ({ ...cal, hingeMode: 'manual', hingeAngleDeg: 125, manualAngleSet: true }), { p0: unavailable('P0-web'), p1: unavailable('P1-native'), p2: unavailable('P2-imu') as never });
    await m.select('t');
    await flush(1000);
    const out = m.current(performance.now());
    expect(out.source).toBe('MANUALLY_CALIBRATED');
    expect(m.history.at(performance.now())).toBeCloseTo(out.angleDegrees, 9);
  });

  it('blending output is flagged and confidence-capped (never a full-confidence sensor label mid-blend)', async () => {
    const p1 = new FakeSensor('P1-native');
    const m = new HingeManager(() => cal, { p1, p0: unavailable('P0-web'), p2: unavailable('P2-imu') as never });
    m.current(performance.now()); // lastOut = fixed
    await m.select('t');
    p1.emit(170);
    const s = m.current(performance.now());
    expect(s.blending).toBe(true);
    expect(s.confidence).toBeLessThanOrEqual(0.3);
  });
});
