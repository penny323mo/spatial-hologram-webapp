/**
 * Diagnostics & Telemetry — LOCAL ONLY. Samples are kept in memory and can be exported by
 * the user as a JSON file for the device-acceptance report. Nothing is ever sent anywhere.
 * Contains no images and no facial landmarks — only timings and eye-position numbers.
 */
export interface PerfSample {
  t: number; // seconds since session start
  fps: number;
  frameMs: number;
  trackingHz: number;
  inferenceMs: number;
  latencyMs: number;
  quality: number;
  renderW: number;
  renderH: number;
  contextLosses: number;
}

/** T1-A-R01 lifecycle states — figures of one never enter another's */
export type PhaseId = 'active' | 'paused' | 'covered' | 'home' | 'setup' | 'background';
export const PHASES: PhaseId[] = ['active', 'paused', 'covered', 'home', 'setup', 'background'];

/** render-interval histogram: 0.25 ms bins up to 250 ms + overflow → bounded memory for any show length */
const BIN_MS = 0.25;
const BINS = 1000;

class PhaseAcc {
  durationMs = 0;
  renders = 0;
  projectionUpdates = 0;
  cameraSamples = 0;
  workMs = 0;
  hist = new Uint32Array(BINS + 1);
  intervals = 0;
  qualityMs: Record<number, number> = {};
  addInterval(ms: number): void {
    this.hist[Math.min(BINS, Math.floor(ms / BIN_MS))]++;
    this.intervals++;
  }
  pct(p: number): number {
    if (!this.intervals) return 0;
    const k = Math.min(this.intervals - 1, Math.floor(this.intervals * p));
    let c = 0;
    for (let i = 0; i <= BINS; i++) {
      c += this.hist[i];
      if (c > k) return i === BINS ? 250 : +((i + 0.5) * BIN_MS).toFixed(2);
    }
    return 0;
  }
  summary(): Record<string, unknown> {
    const s = this.durationMs / 1000;
    return {
      durationS: +s.toFixed(1),
      renders: this.renders,
      renderFps: s > 0 ? +(this.renders / s).toFixed(2) : 0,
      frameIntervalMsMedian: this.pct(0.5),
      frameIntervalMsP95: this.pct(0.95),
      frameIntervalsCounted: this.intervals,
      frameWorkMsAvg: this.renders ? +(this.workMs / this.renders).toFixed(2) : 0,
      projectionUpdates: this.projectionUpdates,
      projectionUpdateHz: s > 0 ? +(this.projectionUpdates / s).toFixed(2) : 0,
      trackingHz: s > 0 ? +(this.cameraSamples / s).toFixed(2) : 0,
      qualityLevelSeconds: Object.fromEntries(Object.entries(this.qualityMs).map(([l, ms]) => [l, +(ms / 1000).toFixed(1)])),
    };
  }
}

/**
 * T1-A-R01: show-long statistics per lifecycle state (20 min+ acceptance runs). Wall time is attributed to the
 * state in force; render intervals count only between two renders in the SAME state with nothing between.
 * Bounded: one fixed histogram per state, no per-frame log.
 */
export class PhaseStats {
  readonly acc = Object.fromEntries(PHASES.map((p) => [p, new PhaseAcc()])) as Record<PhaseId, PhaseAcc>;
  phase: PhaseId = 'setup';
  private since = -1;
  private quality = -1;
  private lastRenderAt = -1;
  private lastSamples = -1;
  readonly startedAt: number;
  constructor(now = 0) {
    this.startedAt = now;
  }
  /** attribute time (and new camera samples) up to `now` to the current state, then switch */
  update(now: number, phase: PhaseId, quality: number, cameraSamplesTotal: number): void {
    const a = this.acc[this.phase];
    if (this.since >= 0 && now > this.since) {
      a.durationMs += now - this.since;
      if (this.quality >= 0) a.qualityMs[this.quality] = (a.qualityMs[this.quality] ?? 0) + (now - this.since);
    }
    if (this.lastSamples >= 0 && cameraSamplesTotal > this.lastSamples) a.cameraSamples += cameraSamplesTotal - this.lastSamples;
    this.lastSamples = cameraSamplesTotal;
    if (phase !== this.phase) this.lastRenderAt = -1; // an interval never spans two states
    this.phase = phase;
    this.since = now;
    this.quality = quality;
  }
  /** a render; `counted` = consecutive wanted renders (no idle / hidden / forced frame in between) */
  render(now: number, counted: boolean, workMs: number, projectionUpdate: boolean): void {
    const a = this.acc[this.phase];
    a.renders++;
    a.workMs += workMs;
    if (projectionUpdate) a.projectionUpdates++;
    if (counted && this.lastRenderAt >= 0) a.addInterval(now - this.lastRenderAt);
    this.lastRenderAt = now;
  }
  /** a gap (idle / hidden / skipped): the next render does not form an interval with the previous */
  gap(): void {
    this.lastRenderAt = -1;
  }
  summary(now: number, quality: number, cameraSamplesTotal: number): Record<string, unknown> {
    this.update(now, this.phase, quality, cameraSamplesTotal);
    return { sinceStartS: +((now - this.startedAt) / 1000).toFixed(1), current: this.phase, ...Object.fromEntries(PHASES.map((p) => [p, this.acc[p].summary()])) };
  }
}

export class Telemetry {
  readonly startedAt = performance.now();
  /** T1-A-R01: per-lifecycle-state statistics for the whole session */
  readonly phases = new PhaseStats(this.startedAt);
  readonly samples: PerfSample[] = [];
  private lastAt = 0;
  maxSamples = 2000;

  maybeSample(now: number, s: Omit<PerfSample, 't'>): void {
    if (now - this.lastAt < 2000) return;
    this.lastAt = now;
    this.samples.push({ t: +((now - this.startedAt) / 1000).toFixed(1), ...s });
    if (this.samples.length > this.maxSamples) this.samples.shift();
  }

  summary(): Record<string, number> {
    const xs = this.samples.filter((s) => s.t > 5);
    if (!xs.length) return {};
    const fps = xs.map((s) => s.fps).sort((a, b) => a - b);
    const pct = (a: number[], p: number) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
    const avg = (k: keyof PerfSample) => xs.reduce((a, s) => a + (s[k] as number), 0) / xs.length;
    return {
      durationS: xs[xs.length - 1].t,
      fpsAvg: +avg('fps').toFixed(1),
      fpsP5: pct(fps, 0.05),
      frameMsAvg: +avg('frameMs').toFixed(2),
      trackingHzAvg: +avg('trackingHz').toFixed(1),
      inferenceMsAvg: +avg('inferenceMs').toFixed(1),
      softwareLatencyMsAvg: +avg('latencyMs').toFixed(1),
    };
  }

  export(extra: Record<string, unknown>): void {
    const blob = new Blob([JSON.stringify({ generatedAt: new Date().toISOString(), summary: this.summary(), ...extra, samples: this.samples }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `spatial-hologram-diagnostics-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
}
