/**
 * HingeManager — selects the most reliable AVAILABLE provider at runtime, smooths sensor data,
 * detects stale/broken sensors, and falls back VISIBLY (never silently).
 *
 * Audit fixes (AUDIT-HINGE H1–H4, M1, L1, L2; AUDIT-FUSION MEDIUM-1, LOW-1):
 *  - a generation token guards every async start; only the provider whose start() resolved for
 *    the CURRENT generation may deliver samples (no race, no zombie listeners polluting history);
 *  - startup grace period: "no data yet" is measured from start, not treated as Infinity;
 *  - the old provider is always stopped before switching; failed providers get a cooldown and a
 *    periodic recovery attempt brings a higher-priority provider back ('recovered' event);
 *  - One-Euro smoothing runs once per NEW sensor sample (sensor timestamps), not per frame;
 *  - `history` records the angle that geometry actually uses (once per frame), so camera fusion
 *    (θ at capture time) and the display planes read the SAME signal;
 *  - on failure the last reliable angle is HELD for HOLD_MS before a smooth blend; during a blend
 *    confidence is capped and `blending` is flagged.
 */
import type { Calibration, HingeMode } from '../calibration/calibration';
import { OneEuro } from '../tracking/one-euro';
import { AngleHistory } from './angle-math';
import { FixedHingeProvider, ImuTabletopProvider, ManualHingeProvider, NativeHingeProvider, WebNativeHingeProvider } from './providers';
import type { AngleSample, Availability, HingeAngleProvider, ProviderId } from './types';

export const STALE_MS = 1500; // sensor sample older than this → isStale (P1 heartbeat polls every 500 ms)
export const FAIL_MS = 3000; // no sensor sample for this long (after start) → provider failed
export const HOLD_MS = 500; // keep the last reliable angle before blending to the fallback
export const BLEND_MS = 900;
export const COOLDOWN_MS = 10_000; // a failed provider is not retried before this
const RECOVER_EVERY_MS = 5000;

export interface HingeEvent {
  kind: 'source-changed' | 'fallback' | 'recovered';
  from: ProviderId | null;
  to: ProviderId;
  reason: string;
}

type Providers = { p0: HingeAngleProvider; p1: HingeAngleProvider; p2: HingeAngleProvider; p3: ManualHingeProvider | HingeAngleProvider; p4: FixedHingeProvider | HingeAngleProvider };

const isDirectValue = (p: HingeAngleProvider): p is HingeAngleProvider & { current(): AngleSample } => typeof (p as { current?: unknown }).current === 'function';

export class HingeManager {
  readonly providers: Providers & { p2: ImuTabletopProvider };
  /** angle used by the geometry, recorded every frame (timestamped) */
  readonly history = new AngleHistory(3000);
  private active: HingeAngleProvider | null = null;
  /** the provider the NEWEST start uses — an older start of the same one must not stop it (review 2026-12-22 V19) */
  private owner: HingeAngleProvider | null = null;
  private gen = 0;
  private startedAt = 0;
  private lastSensor: AngleSample | null = null;
  private filtered: number | null = null;
  private lastReliable: AngleSample | null = null;
  private filter = new OneEuro(2.0, 0.08);
  private blendFrom: { angle: number; at: number } | null = null;
  private cooldown = new Map<ProviderId, number>();
  private lastRecoverTry = 0;
  private switching = false;
  private listeners = new Set<(e: HingeEvent) => void>();
  private lastOut: AngleSample | null = null;
  private sensorTimes: number[] = [];
  rejectedSamples = 0;
  version = 0;

  constructor(
    private getCal: () => Calibration,
    overrides?: Partial<Providers>,
  ) {
    const base = {
      p0: new WebNativeHingeProvider(),
      p1: new NativeHingeProvider(),
      p2: new ImuTabletopProvider(getCal),
      p3: new ManualHingeProvider(getCal),
      p4: new FixedHingeProvider(getCal),
    };
    this.providers = { ...base, ...overrides } as Providers & { p2: ImuTabletopProvider };
  }

  onEvent(cb: (e: HingeEvent) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private emit(e: HingeEvent): void {
    this.listeners.forEach((l) => l(e));
  }

  get activeProvider(): HingeAngleProvider | null {
    return this.active;
  }

  availabilityTable(): { id: ProviderId; label: string; availability: Availability }[] {
    return Object.values(this.providers).map((p) => ({ id: p.id, label: p.label, availability: p.availability() }));
  }

  private candidates(mode: HingeMode): HingeAngleProvider[] {
    const { p0, p1, p2, p3, p4 } = this.providers;
    switch (mode) {
      case 'direct':
        return [p1, p0, p3, p4];
      case 'imu':
        return [p2, p3, p4];
      case 'manual':
        return [p3, p4];
      case 'fixed':
        return [p4];
      default:
        return [p1, p0, p2, p3, p4];
    }
  }

  private usable(p: HingeAngleProvider, now: number, ignoreCooldown: boolean): boolean {
    if (p === this.providers.p4) return true;
    if (!ignoreCooldown && (this.cooldown.get(p.id) ?? 0) > now) return false;
    const av = p.availability();
    if (p === this.providers.p3 && this.getCal().hingeMode === 'manual') return true;
    return av.status === 'AVAILABLE' || av.status === 'UNVERIFIED';
  }

  /**
   * Start the first usable candidate. Every call bumps the generation; a start that resolves for
   * an older generation is stopped immediately.
   */
  private async startFirst(list: HingeAngleProvider[], now: number, ignoreCooldown: boolean): Promise<HingeAngleProvider | null> {
    const gen = ++this.gen;
    this.active?.stop();
    this.active = null;
    for (const p of list) {
      if (!this.usable(p, now, ignoreCooldown)) continue;
      this.owner = p;
      try {
        await p.start((s) => this.accept(s, gen, p.id));
        if (gen !== this.gen) {
          if (this.owner !== p) p.stop(); // superseded while starting
          return null;
        }
        this.active = p;
        this.startedAt = performance.now();
        this.lastSensor = null;
        this.filtered = null;
        this.filter.reset();
        return p;
      } catch {
        if (gen === this.gen || this.owner !== p) p.stop();
        if (gen !== this.gen) return null;
      }
    }
    return null;
  }

  /** (re)select provider according to calibration mode and runtime availability */
  async select(reason = 'mode change'): Promise<void> {
    const prev = this.active?.id ?? null;
    this.beginBlend();
    this.cooldown.clear(); // explicit (user/mode) re-selection re-evaluates everything
    const p = await this.startFirst(this.candidates(this.getCal().hingeMode), performance.now(), true);
    if (p && prev !== p.id) this.emit({ kind: 'source-changed', from: prev, to: p.id, reason });
  }

  private accept(s: AngleSample, gen: number, providerId: ProviderId): void {
    if (gen !== this.gen || s.provider !== providerId) return; // zombie / foreign sample
    if (!Number.isFinite(s.angleDegrees)) {
      this.rejectedSamples++;
      return;
    }
    const fresh = !this.lastSensor || s.timestamp !== this.lastSensor.timestamp;
    this.lastSensor = s;
    if (s.source === 'DIRECT_SENSOR_READING' || s.source === 'ESTIMATED_ANGLE') {
      // smoothing on sensor time, once per new sample (AUDIT-HINGE M1)
      if (fresh) {
        this.filtered = this.filter.filter(s.angleDegrees, s.timestamp / 1000);
        this.sensorTimes.push(s.timestamp);
      }
    } else this.filtered = s.angleDegrees;
    this.version++;
  }

  notifyCalibrationChanged(): void {
    /* manual / fixed values are read live in current() */
  }

  private beginBlend(delayMs = 0): void {
    if (this.lastOut) this.blendFrom = { angle: this.lastOut.angleDegrees, at: performance.now() + delayMs };
  }

  /** The single per-frame angle snapshot. Call exactly once per render frame. */
  current(now: number): AngleSample {
    const a = this.active;
    let out: AngleSample;
    if (!a) {
      // starting / switching: hold the last output (never a jump, never a fake sensor value)
      out = this.lastOut ? { ...this.lastOut, timestamp: now, confidence: Math.min(this.lastOut.confidence, 0.3) } : { ...(this.providers.p4 as FixedHingeProvider).current(), timestamp: now };
    } else if (isDirectValue(a) && (a.kind === 'MANUALLY_CALIBRATED' || a.kind === 'FIXED_ANGLE')) {
      out = { ...a.current(), timestamp: now };
      this.lastReliable = out;
    } else {
      const s = this.lastSensor;
      const age = now - (s ? s.timestamp : this.startedAt);
      if (age > FAIL_MS) {
        out = this.lastReliable ? { ...this.lastReliable, timestamp: now, isStale: true, confidence: 0.2 } : { ...(this.providers.p4 as FixedHingeProvider).current(), timestamp: now };
        if (!this.switching) void this.fallbackFrom(a, s ? `no data for ${(age / 1000).toFixed(1)} s` : 'no data after start');
      } else if (!s || this.filtered === null) {
        // within the startup grace period: hold previous output
        out = this.lastOut ? { ...this.lastOut, timestamp: now } : { ...(this.providers.p4 as FixedHingeProvider).current(), timestamp: now };
      } else {
        const stale = age > STALE_MS;
        out = { ...s, angleDegrees: this.filtered, timestamp: now, isStale: stale, confidence: stale ? s.confidence * 0.5 : s.confidence };
        if (!stale && s.confidence >= 0.3) this.lastReliable = out;
      }
    }
    // hold-then-blend between sources (never a jump); confidence capped while blending
    if (this.blendFrom) {
      const k = Math.min(1, Math.max(0, (now - this.blendFrom.at) / BLEND_MS));
      const e = k * k * (3 - 2 * k);
      out = { ...out, angleDegrees: this.blendFrom.angle + (out.angleDegrees - this.blendFrom.angle) * e, confidence: Math.min(out.confidence, 0.3), blending: true };
      if (k >= 1) this.blendFrom = null;
    }
    this.maybeRecover(now);
    this.lastOut = out;
    this.history.push(now, out.angleDegrees);
    return out;
  }

  private async fallbackFrom(failed: HingeAngleProvider, reason: string): Promise<void> {
    this.switching = true;
    try {
      this.cooldown.set(failed.id, performance.now() + COOLDOWN_MS);
      this.beginBlend(HOLD_MS);
      const order = this.candidates(this.getCal().hingeMode).filter((p) => p !== failed);
      const p = await this.startFirst(order, performance.now(), false);
      if (p) this.emit({ kind: 'fallback', from: failed.id, to: p.id, reason });
    } finally {
      this.switching = false;
    }
  }

  /** periodically try to return to a higher-priority provider whose cooldown has expired */
  private maybeRecover(now: number): void {
    if (this.switching || !this.active || now - this.lastRecoverTry < RECOVER_EVERY_MS) return;
    this.lastRecoverTry = now;
    const list = this.candidates(this.getCal().hingeMode);
    const idx = list.indexOf(this.active);
    const better = list.slice(0, idx < 0 ? list.length : idx).filter((p) => this.usable(p, now, false));
    if (!better.length) return;
    const from = this.active.id;
    this.switching = true;
    this.beginBlend();
    void this.startFirst([...better, ...list.slice(idx < 0 ? list.length : idx)], now, false)
      .then((p) => {
        if (p && p.id !== from) this.emit({ kind: 'recovered', from, to: p.id, reason: 'higher-priority source available again' });
      })
      .finally(() => (this.switching = false));
  }

  stats(now: number): { rateHz: number; ageMs: number | null; provider: ProviderId | null; rejected: number } {
    while (this.sensorTimes.length && now - this.sensorTimes[0] > 1000) this.sensorTimes.shift();
    const s = this.lastSensor;
    return { rateHz: this.sensorTimes.length, ageMs: s ? now - s.timestamp : null, provider: this.active?.id ?? null, rejected: this.rejectedSamples };
  }

  dispose(): void {
    this.gen++;
    this.active?.stop();
  }
}
