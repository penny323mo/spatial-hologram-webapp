/**
 * Tracking Manager — owns the three explicit tracking modes and produces the eye position
 * (WORLD space, metres) consumed by the renderer. Tracking runs on its own schedule
 * (video-frame callbacks / timer) and never inside the render loop; the renderer only
 * reads the latest filtered sample.
 */
import { CameraEngine } from '../camera/camera-engine';
import type { Calibration } from '../calibration/calibration';
import { cameraToWorld, type SpatialLayout } from '../core/geometry/layout';
import { type Vec3, lerp3 } from '../core/math/vec3';
import { FaceTracker } from './face-tracker';
import { estimateEye, fitDepthScale, selectFace, yawFromMatrix } from './head-estimator';
import { OneEuro3 } from './one-euro';

export type TrackingMode = 'LIVE CAMERA' | 'MANUAL SIMULATION' | 'STATIC VIEW';
export type LiveStatus = 'off' | 'starting' | 'loading-model' | 'tracking' | 'searching' | 'lost' | 'error';

export interface EyeSample {
  world: Vec3;
  mode: TrackingMode;
  /** in LIVE mode: is the eye currently from a fresh detection */
  valid: boolean;
}

export interface TrackingStats {
  status: LiveStatus;
  statusDetail: string;
  hz: number;
  inferenceMs: number;
  /** capture (performance.now at frame callback) → used by a rendered frame; software only */
  latencyMs: number;
  confidence: number;
  faces: number;
  lowLight: boolean;
  rawCameraSpace: [number, number, number] | null;
  frame: { w: number; h: number };
}

export class TrackingManager {
  mode: TrackingMode = 'STATIC VIEW';
  readonly camera = new CameraEngine();
  readonly tracker = new FaceTracker();
  private filter = new OneEuro3();
  private filtered: Vec3 | null = null;
  private lastDetectAt = 0;
  private lastCaptureAt = 0;
  private lostSince = 0;
  private prevCentre: [number, number] | null = null;
  private hzWindow: number[] = [];
  private running = false;
  private timer = 0;
  private lumCanvas: HTMLCanvasElement | null = null;
  private lastLumAt = 0;
  targetHz = 30;
  /** manual simulation eye in world space */
  simEye: Vec3 = [0, 0.26, 0.3];
  simAuto = true;
  stats: TrackingStats = {
    status: 'off', statusDetail: '', hz: 0, inferenceMs: 0, latencyMs: 0, confidence: 0, faces: 0,
    lowLight: false, rawCameraSpace: null, frame: { w: 0, h: 0 },
  };
  private listeners = new Set<() => void>();

  constructor(
    private getCal: () => Calibration,
    private getLayout: () => SpatialLayout,
  ) {
    this.camera.onChange((s) => {
      if (s === 'denied' || s === 'unavailable' || s === 'error') this.setStatus('error', this.camera.error);
      if (s === 'ended') this.setStatus('error', this.camera.error);
      if (s === 'active' && this.mode === 'LIVE CAMERA') this.loop();
    });
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private emit(): void {
    this.listeners.forEach((l) => l());
  }
  private setStatus(s: LiveStatus, detail = ''): void {
    if (this.stats.status === s && this.stats.statusDetail === detail) return; // emit only on change
    this.stats.status = s;
    this.stats.statusDetail = detail;
    this.emit();
  }

  async setMode(mode: TrackingMode): Promise<void> {
    this.mode = mode;
    if (mode !== 'LIVE CAMERA') {
      this.running = false;
      this.camera.stop();
      this.setStatus('off');
      return;
    }
    this.filter.reset();
    this.filtered = null;
    this.setStatus('starting', 'Requesting camera…');
    const st = await this.camera.start();
    if (st !== 'active') return;
    if (!this.tracker.ready) {
      this.setStatus('loading-model', 'Loading on-device face model…');
      try {
        await this.tracker.load('CPU');
      } catch (e) {
        this.setStatus('error', `Face model failed to load: ${(e as Error).message}`);
        return;
      }
    }
    this.setStatus('searching', 'Looking for a face…');
    this.loop();
  }

  private loop(): void {
    if (this.running || this.mode !== 'LIVE CAMERA' || !this.tracker.ready) return;
    this.running = true;
    const v = this.camera.video;
    const useRvfc = 'requestVideoFrameCallback' in v;
    const step = () => {
      if (!this.running) return;
      const now = performance.now();
      const minGap = 1000 / this.targetHz - 2;
      if (now - this.lastDetectAt >= minGap && this.camera.state === 'active') {
        this.lastDetectAt = now;
        this.process(now);
      }
      schedule();
    };
    const schedule = () => {
      if (!this.running) return;
      if (useRvfc && document.visibilityState === 'visible') v.requestVideoFrameCallback(() => step());
      else this.timer = window.setTimeout(step, 1000 / this.targetHz);
    };
    schedule();
  }

  private process(captureAt: number): void {
    const v = this.camera.video;
    let res;
    try {
      res = this.tracker.detect(v, captureAt);
    } catch (e) {
      this.setStatus('error', `Inference error: ${(e as Error).message}`);
      return;
    }
    if (!res) return;
    this.hzWindow.push(captureAt);
    while (this.hzWindow.length && captureAt - this.hzWindow[0] > 1000) this.hzWindow.shift();
    this.stats.hz = this.hzWindow.length;
    this.stats.inferenceMs = this.stats.inferenceMs * 0.8 + res.inferenceMs * 0.2;
    this.stats.faces = res.faces.length;
    this.stats.frame = { w: v.videoWidth, h: v.videoHeight };
    this.sampleLuminance(captureAt);

    const idx = selectFace(res.faces, this.prevCentre);
    const cal = this.getCal();
    const est =
      idx >= 0
        ? estimateEye(res.faces[idx], v.videoWidth, v.videoHeight, {
            hfovDeg: cal.cameraHfovDeg,
            ipdM: cal.ipdMm / 1000,
            depthScale: cal.depthScale,
            mirrorX: cal.mirrorX,
            rotationDeg: cal.cameraRotation,
          }, yawFromMatrix(res.matrices[idx]))
        : null;
    if (!est) {
      if (this.stats.status === 'tracking') {
        this.lostSince = captureAt;
        this.setStatus('lost', 'Face left the camera view');
      } else if (this.stats.status !== 'lost') this.setStatus('searching', 'Looking for a face…');
      this.stats.confidence = 0;
      this.prevCentre = null;
      return;
    }
    this.prevCentre = est.centre;
    this.stats.rawCameraSpace = est.position;
    const world = cameraToWorld(this.getLayout(), est.position);
    this.filter.configure(cal.smoothMinCutoff, cal.smoothBeta);
    // after a loss, re-seed the filter to avoid a slow glide from a stale position
    if (this.stats.status !== 'tracking') this.filter.reset();
    this.filtered = this.filter.filter(world, captureAt / 1000);
    this.lastCaptureAt = captureAt;
    // Heuristic confidence: face size (resolution of the IPD measurement) × single-viewer clarity × light.
    const sizeTerm = Math.min(1, est.ipdPx / 40);
    const multiTerm = res.faces.length > 1 ? 0.8 : 1;
    this.stats.confidence = sizeTerm * multiTerm * (this.stats.lowLight ? 0.7 : 1);
    if (this.stats.status !== 'tracking') this.setStatus('tracking', res.faces.length > 1 ? `${res.faces.length} faces — following one viewer` : '');
  }

  private sampleLuminance(now: number): void {
    if (now - this.lastLumAt < 1000) return;
    this.lastLumAt = now;
    try {
      this.lumCanvas ??= Object.assign(document.createElement('canvas'), { width: 16, height: 12 });
      const ctx = this.lumCanvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(this.camera.video, 0, 0, 16, 12);
      const d = ctx.getImageData(0, 0, 16, 12).data;
      let s = 0;
      for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      this.stats.lowLight = s / (d.length / 4) < 45;
    } catch {
      /* ignore */
    }
  }

  /** Called by the render loop every frame. */
  sample(nowMs: number, layout: SpatialLayout): EyeSample {
    if (this.mode === 'STATIC VIEW') return { world: layout.defaultEye, mode: this.mode, valid: true };
    if (this.mode === 'MANUAL SIMULATION') {
      if (this.simAuto) {
        const t = nowMs / 1000;
        const d = layout.defaultEye;
        const amp = layout.mode === 'dual' ? 0.12 : Math.max(0.12, layout.viewportM.w * 0.5);
        this.simEye = [d[0] + Math.sin(t * 0.6) * amp, d[1] + Math.sin(t * 0.37) * amp * 0.4, d[2] + Math.sin(t * 0.23) * amp * 0.3];
      }
      return { world: this.simEye, mode: this.mode, valid: true };
    }
    // LIVE CAMERA
    if (!this.filtered) return { world: layout.defaultEye, mode: this.mode, valid: false };
    if (this.stats.status === 'tracking') {
      this.stats.latencyMs = nowMs - this.lastCaptureAt;
      return { world: this.filtered, mode: this.mode, valid: true };
    }
    // Lost: hold briefly, then ease back to the default eye over 1.2 s.
    const since = nowMs - this.lostSince;
    const t = Math.min(1, Math.max(0, (since - 500) / 1200));
    return { world: lerp3(this.filtered, layout.defaultEye, t * t * (3 - 2 * t)), mode: this.mode, valid: false };
  }

  /** Distance calibration: the viewer reports their true eye→camera distance. */
  calibrateDistance(trueDistanceM: number): number | null {
    const raw = this.stats.rawCameraSpace;
    if (!raw || this.stats.status !== 'tracking') return null;
    const est = Math.hypot(raw[0], raw[1], raw[2]);
    return fitDepthScale(this.getCal().depthScale, est, trueDistanceM);
  }

  dispose(): void {
    this.running = false;
    clearTimeout(this.timer);
    this.camera.stop();
    this.tracker.dispose();
  }
}
