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

export class Telemetry {
  readonly startedAt = performance.now();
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
