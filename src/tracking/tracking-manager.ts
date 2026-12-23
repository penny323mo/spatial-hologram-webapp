/**
 * Tracking Manager — three explicit modes, decoupled tracking loop, WP-UDC camera handling,
 * and the camera→world step delegated to SpatialPoseFusion (hinge-angle-at-capture-time).
 */
import { bindingHolds, type CamBinding } from '../calibration/availability';
import { CameraEngine } from '../camera/camera-engine';
import { estimateBackgroundMotion, framingVerdict, GrayGrabber, MIN_TEXTURE, textureEnergy, type FramingVerdict, type Gray } from '../camera/framing-integrity';
import type { Calibration, CameraRole, PreprocessMode } from '../calibration/calibration';
import type { SpatialLayout } from '../core/geometry/layout';
import type { Vec3 } from '../core/math/vec3';
import { heldEye, REACQUIRE_MS, reacquireEye } from './eye-hold';
import { FaceTracker } from './face-tracker';
import { estimateEye, fitDepthScale, LM, selectFace, yawFromMatrix } from './head-estimator';
import { OneEuro3 } from './one-euro';
import { FrameIdentity, TrackGate, type FrameIdSource } from './track-gate';
import { TrackRatePolicy, type RateState } from './track-rate';

export type TrackingMode = 'LIVE CAMERA' | 'MANUAL SIMULATION' | 'STATIC VIEW';
export type LiveStatus = 'off' | 'starting' | 'loading-model' | 'tracking' | 'searching' | 'lost' | 'interrupted' | 'error';

export interface EyeSample {
  world: Vec3;
  mode: TrackingMode;
  valid: boolean;
}

export interface TrackingStats {
  status: LiveStatus;
  statusDetail: string;
  hz: number;
  inferenceMs: number;
  latencyMs: number;
  confidence: number;
  faces: number;
  lowLight: boolean;
  meanLuma: number | null;
  rawCameraSpace: [number, number, number] | null;
  frame: { w: number; h: number };
  processedFrames: number;
  faceFrames: number;
  /** face found / frames processed, over the last 300 processed frames */
  detectionRate: number;
  lossCount: number;
  /** mean time from loss → re-acquisition, ms */
  meanRecoveryMs: number | null;
  /** std-dev of the raw eye position over the last ~1 s, mm (ESTIMATED, not a physical error) */
  landmarkJitterMm: number | null;
  /** actual camera frames/s from requestVideoFrameCallback metadata */
  captureFps: number | null;
  droppedFrames: number;
  /** hinge angle used for the last fused observation, and its skew vs. render time */
  fusionAngleDeg: number | null;
  fusionSkewDeg: number | null;
  /** which clock defines the frame time used for fusion */
  captureTimeSource: 'captureTime' | 'presentationTime' | 'callback' | null;
  /** R15 / R16: how a NEW frame is recognised — rVFC callback; timer fallback: decoded-frame counter, picture
   *  content signature (counter stalled / absent), media time or 'none' (wall clock — limitations, reported) */
  frameIdSource: 'rvfc' | FrameIdSource | null;
  /** R16: identity-source changes, counter stalls, frames accepted on a fallback identity (content / mediaTime / none) */
  frameIdTransitions: number;
  counterStalls: number;
  fallbackFrames: number;
  /** performance.now() of the last processed camera frame (null until one) */
  lastProcessedAt: number | null;
  /** T1 Phase C: tracking-rate state and the rate in force (Hz) */
  rateState: RateState | 'fixed';
  rateHz: number;
}

export interface FramingTestState {
  verdict: FramingVerdict;
  detail: string;
  progress: number;
}

export interface CameraIdentity {
  role: CameraRole;
  identified: boolean;
  deviceId: string | null;
}

export type ToWorld = (eyeCamera: readonly [number, number, number], captureAt: number) => { world: Vec3; angleUsed: number; skew: number };

export class TrackingManager {
  mode: TrackingMode = 'STATIC VIEW';
  readonly camera = new CameraEngine();
  readonly tracker = new FaceTracker();
  private filter = new OneEuro3();
  private filtered: Vec3 | null = null;
  private gate = new TrackGate();
  /** R16: timer-fallback frame identity (stateful; reset with the loop) */
  private ident = new FrameIdentity();
  /** transitions / stalls of earlier loops (the identity resets with each loop; the stats are per session) */
  private identBase = { transitions: 0, stalls: 0 };
  private thumb: CanvasRenderingContext2D | null | undefined;
  private lastCaptureAt = 0;
  private lostSince = 0;
  /** the followed face's eye centre in the RAW camera frame (selectFace compares detections in that frame) */
  private prevCentre: [number, number] | null = null;
  private hzWindow: number[] = [];
  private running = false;
  /** generation token: a restart must not leave an older rVFC/timer chain alive (double loop) */
  private loopGen = 0;
  /** §C12 R26: one number per camera stream — samples of different streams are never mixed. startCamera() counts its own
   *  stream; one the camera engine re-acquires itself (back from the background) is counted when it becomes active */
  streamGeneration = 0;
  private countedSerial = 0;
  private starting = false;
  private timer = 0;
  private lumCanvas: HTMLCanvasElement | null = null;
  private lastLumAt = 0;
  private detWindow: boolean[] = [];
  private recoveries: number[] = [];
  private rawWindow: { t: number; p: [number, number, number] }[] = [];
  private captureWindow: number[] = [];
  private lastPresented: number | null = null;
  private preCanvas: HTMLCanvasElement | null = null;
  /** per-preprocess-mode detection counts (A/B evidence) */
  readonly abStats: Record<PreprocessMode, { frames: number; faces: number }> = { off: { frames: 0, faces: 0 }, normalize: { frames: 0, faces: 0 } };
  readonly canvasFilterSupported = typeof CanvasRenderingContext2D !== 'undefined' && 'filter' in CanvasRenderingContext2D.prototype;
  /** tracking rate outside the show stage (setup / calibration) and the motion-aware rate's ceiling */
  targetHz = 30;
  /** T1 Phase C: motion-aware rate — on only on the show stage with a live camera (set by the app) */
  private rate = new TrackRatePolicy();
  private adaptive = false;
  get adaptiveRate(): boolean {
    return this.adaptive;
  }
  set adaptiveRate(on: boolean) {
    if (on === this.adaptive) return;
    this.adaptive = on;
    this.rate.reset();
  }
  /** the rate the scheduler uses now (Hz) */
  get effectiveHz(): number {
    return this.adaptive ? Math.min(this.targetHz, this.rate.hz) : this.targetHz;
  }
  simEye: Vec3 = [0, 0.26, 0.3];
  simAuto = true;
  identity: CameraIdentity = { role: 'inner', identified: false, deviceId: null };
  framing: FramingTestState = { verdict: 'NOT_RUN', detail: '', progress: 0 };
  private framingRun: { ref: Gray | null; est: ReturnType<typeof estimateBackgroundMotion>[]; start: number; until: number; nextAt: number; faceMin: number; faceMax: number; texture: number } | null = null;
  private grabber: GrayGrabber | null = null;
  stats: TrackingStats = {
    status: 'off', statusDetail: '', hz: 0, inferenceMs: 0, latencyMs: 0, confidence: 0, faces: 0, lowLight: false, meanLuma: null,
    rawCameraSpace: null, frame: { w: 0, h: 0 }, processedFrames: 0, faceFrames: 0, detectionRate: 0, lossCount: 0, meanRecoveryMs: null,
    landmarkJitterMm: null, captureFps: null, droppedFrames: 0, fusionAngleDeg: null, fusionSkewDeg: null, captureTimeSource: null,
    frameIdSource: null, frameIdTransitions: 0, counterStalls: 0, fallbackFrames: 0, lastProcessedAt: null, rateState: 'fixed', rateHz: 30,
  };
  private lastDetectTs = 0;
  private reacquire: { from: Vec3; at: number } | null = null;
  private listeners = new Set<() => void>();

  constructor(
    private getCal: () => Calibration,
    private toWorld: ToWorld,
  ) {
    this.camera.onChange((s) => {
      if (s === 'denied' || s === 'unavailable' || s === 'error' || s === 'ended' || s === 'revoked') this.setStatus('error', this.camera.error);
      if (s === 'interrupted') this.setStatus('interrupted', this.camera.error);
      if (s === 'active') {
        if (this.camera.streamSerial !== this.countedSerial) {
          this.countedSerial = this.camera.streamSerial;
          if (!this.starting) this.streamGeneration++;
        }
        this.resolveIdentity();
        if (this.mode === 'LIVE CAMERA') {
          if (this.stats.status === 'interrupted') this.setStatus('searching', 'Camera resumed');
          // T1-A-R02: a first start released before the face model loaded → load it now, then the ONE loop
          if (!this.tracker.ready) void this.loadModelThenLoop();
          else this.loop();
        }
      }
    });
    this.camera.onDevicesChanged(() => this.recheckCamera('device list changed'));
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
    // any exit from 'tracking' starts the world-space hold (AUDIT-FUSION MEDIUM-2)
    if (this.stats.status === 'tracking' && s !== 'tracking') this.lostSince = performance.now();
    this.stats.status = s;
    this.stats.statusDetail = detail;
    this.emit();
  }

  /** which camera profile applies to the active device (never assumes facingMode:user = inner) */
  resolveIdentity(): CameraIdentity {
    const cal = this.getCal();
    const id = this.camera.settings?.deviceId ?? null;
    const assigned = id ? cal.cameraAssignments[id] : undefined;
    const prev = this.identity;
    if (assigned) this.identity = { role: assigned.role, identified: true, deviceId: id };
    // Non-foldable devices: ONLY the automatically chosen front camera uses the main profile;
    // an explicitly picked, unassigned device never inherits it (AUDIT-UDC MED-3).
    else if (cal.deviceProfile !== 'iphone-duo-inner' && cal.cameraSelection === 'auto') this.identity = { role: 'inner', identified: true, deviceId: id };
    else this.identity = { role: 'other', identified: false, deviceId: id };
    if (prev.role !== this.identity.role || prev.deviceId !== this.identity.deviceId) {
      // never carry a filter state / framing result across a different physical camera
      this.invalidate('camera identity changed');
      this.filtered = null;
      this.framing = { verdict: 'NOT_RUN', detail: '', progress: 0 };
      this.framingRun = null;
      this.resetAb();
      this.emit();
    }
    return this.identity;
  }

  private resetAb(): void {
    for (const k of Object.keys(this.abStats) as PreprocessMode[]) this.abStats[k] = { frames: 0, faces: 0 };
  }

  /** posture / devicechange / orientation: re-verify active camera and its calibration validity */
  recheckCamera(reason: string): void {
    if (this.camera.state !== 'active') return;
    const changed = this.camera.readSettings();
    this.resolveIdentity();
    if (changed) this.setStatus('searching', `Camera changed (${reason}) — using ${this.identity.role} profile`);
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
    await this.startCamera();
  }

  /**
   * T1-7 state D: page hidden → face detection stops at once; the camera track is released after a grace
   * period (quick app switches keep the stream). Visible again → the ONE stream is re-acquired by the camera
   * engine (its own visibility handler) and detection resumes; nothing is re-calibrated.
   */
  hidden = false;
  private hideTimer = 0;
  static readonly RELEASE_AFTER_MS = 3000;
  setHidden(hidden: boolean): void {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    clearTimeout(this.hideTimer);
    if (hidden) {
      this.running = false;
      this.loopGen++;
      clearTimeout(this.timer);
      this.hideTimer = window.setTimeout(() => {
        if (this.hidden && this.mode === 'LIVE CAMERA') this.camera.release();
      }, TrackingManager.RELEASE_AFTER_MS);
      return;
    }
    if (this.mode !== 'LIVE CAMERA') return;
    if (this.camera.state === 'active') this.loop();
    else {
      this.filter.reset(); // the held eye stays until the first new detection; no stale filter state
      void this.camera.resumeIfWanted();
    }
  }

  /** T1-A-R04: re-evaluate the 1 s sampling windows at query time — no new detection → 0, never a stale Hz */
  refreshRates(now: number): void {
    while (this.hzWindow.length && now - this.hzWindow[0] > 1000) this.hzWindow.shift();
    while (this.captureWindow.length && now - this.captureWindow[0] > 1000) this.captureWindow.shift();
    this.stats.hz = this.hzWindow.length;
    if (this.stats.captureFps !== null) this.stats.captureFps = this.captureWindow.length;
  }

  /** (re)start the camera honouring the user's selection + resolution profile */
  async startCamera(): Promise<void> {
    const cal = this.getCal();
    this.running = false;
    this.loopGen++; // invalidate any pending chain from the previous stream
    this.streamGeneration++; // §C12 R26: a calibration run's samples belong to ONE stream
    this.captureWindow = [];
    this.lastPresented = null;
    this.hzWindow = [];
    this.framingRun = null;
    this.resetAb();
    this.filter.reset();
    this.filtered = null;
    this.synthetic = false; // a real stream ends any synthetic test input
    this.invalidate('camera (re)started');
    this.setStatus('starting', 'Requesting camera…');
    let deviceId: string | null = null;
    const sel = cal.cameraSelection;
    if (sel.startsWith('device:')) deviceId = sel.slice(7);
    else if (sel !== 'auto') deviceId = Object.entries(cal.cameraAssignments).find(([, v]) => v.role === sel)?.[0] ?? null;
    const gen = this.streamGeneration;
    this.starting = true;
    let st = await this.camera.start(deviceId, cal.resolutionProfile);
    if (st === 'unavailable' && deviceId && gen === this.streamGeneration) st = await this.camera.start(null, cal.resolutionProfile); // stale deviceId → auto
    if (gen !== this.streamGeneration) return; // a newer start owns the camera, the status and `starting`
    this.starting = false;
    if (st !== 'active') return;
    if (!this.tracker.ready) {
      this.setStatus('loading-model', 'Loading on-device face model…');
      try {
        await this.tracker.load('CPU');
      } catch (e) {
        if (this.current(gen)) this.setStatus('error', `Face model failed to load: ${(e as Error).message}`);
        return;
      }
      if (!this.current(gen)) return; // LIVE was left, or another stream took over, while the model loaded
    }
    this.setStatus('searching', 'Looking for a face…');
    this.loop();
  }

  /** the session that started a wait is still the running one */
  private current(gen: number): boolean {
    return this.mode === 'LIVE CAMERA' && gen === this.streamGeneration;
  }
  private modelLoading = false;
  private async loadModelThenLoop(): Promise<void> {
    if (this.modelLoading) return;
    this.modelLoading = true;
    try {
      this.setStatus('loading-model', 'Loading on-device face model…');
      await this.tracker.load('CPU');
      if (this.mode !== 'LIVE CAMERA') return; // LIVE was left meanwhile: its status stays
      this.setStatus('searching', 'Looking for a face…');
      this.loop();
    } catch (e) {
      if (this.mode === 'LIVE CAMERA') this.setStatus('error', `Face model failed to load: ${(e as Error).message}`);
    } finally {
      this.modelLoading = false;
    }
  }

  private loop(): void {
    if (this.running || this.hidden || this.mode !== 'LIVE CAMERA' || !this.tracker.ready) return;
    this.running = true;
    const gen = ++this.loopGen;
    clearTimeout(this.timer);
    this.gate.reset();
    this.identBase.transitions += this.ident.transitions;
    this.identBase.stalls += this.ident.stalls;
    this.ident.reset();
    const v = this.camera.video;
    const useRvfc = 'requestVideoFrameCallback' in v;
    const step = (meta?: VideoFrameCallbackMetadata) => {
      if (!this.running || gen !== this.loopGen) return;
      const now = performance.now();
      if (meta) this.noteCapture(now, meta);
      if (this.camera.state === 'active') {
        // Fusion needs the time the frame was CAPTURED, not processed (AUDIT-FUSION HIGH-1).
        // rVFC timestamps share performance.now()'s time origin.
        const ct = meta?.captureTime;
        const pt = meta?.presentationTime;
        let captureAt = now;
        let source: 'captureTime' | 'presentationTime' | 'callback' = 'callback';
        if (typeof ct === 'number' && ct > 0 && ct <= now) {
          captureAt = ct;
          source = 'captureTime';
        } else if (typeof pt === 'number' && pt > 0 && pt <= now) {
          captureAt = pt;
          source = 'presentationTime';
        }
        // R15 / R16: without rVFC the callback time is no evidence of a new frame — identify it from the video
        const id = meta ? null : this.ident.next({ counter: v.getVideoPlaybackQuality?.().totalVideoFrames, mediaTime: v.currentTime, content: () => this.thumbSignature(v) });
        this.stats.frameIdSource = id ? id.source : 'rvfc';
        this.stats.frameIdTransitions = this.identBase.transitions + this.ident.transitions;
        this.stats.counterStalls = this.identBase.stalls + this.ident.stalls;
        // T1-R11 / R14: due-time schedule that keeps the remainder; a frame is never processed twice
        if (!this.gate.accept(captureAt, this.effectiveHz, this.cameraPeriodMs(), id?.id)) {
          schedule();
          return;
        }
        this.stats.captureTimeSource = source;
        if (id && id.source !== 'frames') this.stats.fallbackFrames++;
        this.stats.lastProcessedAt = now;
        this.process(captureAt, now);
      }
      schedule();
    };
    const schedule = () => {
      if (!this.running || gen !== this.loopGen) return;
      if (useRvfc && document.visibilityState === 'visible') v.requestVideoFrameCallback((_n, meta) => step(meta));
      else this.timer = window.setTimeout(() => step(), 1000 / this.effectiveHz);
    };
    schedule();
  }

  /** R16: signature of the picture the video shows (16 × 12 grey thumbnail, FNV-1a); undefined if unavailable.
   *  Used only by the timer fallback while the frame counter is stalled or absent; never stored or sent. */
  private thumbSignature(v: HTMLVideoElement): number | undefined {
    if (this.thumb === undefined) {
      try {
        const c = document.createElement('canvas');
        c.width = 16;
        c.height = 12;
        this.thumb = c.getContext('2d', { willReadFrequently: true });
      } catch {
        this.thumb = null;
      }
    }
    if (!this.thumb || !v.videoWidth) return undefined;
    try {
      this.thumb.drawImage(v, 0, 0, 16, 12);
      const d = this.thumb.getImageData(0, 0, 16, 12).data;
      let h = 0x811c9dc5;
      for (let i = 0; i < d.length; i += 4) h = Math.imul(h ^ ((d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8), 0x01000193);
      return h >>> 0;
    } catch {
      return undefined;
    }
  }

  /** camera frame period from the last second of frame callbacks (ms); 30 fps until known */
  private cameraPeriodMs(): number {
    const w = this.captureWindow;
    return w.length >= 3 ? (w[w.length - 1] - w[0]) / (w.length - 1) : 1000 / 30;
  }

  private noteCapture(now: number, meta: VideoFrameCallbackMetadata): void {
    this.captureWindow.push(now);
    while (this.captureWindow.length && now - this.captureWindow[0] > 1000) this.captureWindow.shift();
    this.stats.captureFps = this.captureWindow.length;
    if (this.lastPresented !== null && meta.presentedFrames > this.lastPresented + 1) this.stats.droppedFrames += meta.presentedFrames - this.lastPresented - 1;
    this.lastPresented = meta.presentedFrames;
  }

  /** optional brightness normalisation (A/B-tested; off by default) */
  private source(): HTMLVideoElement | HTMLCanvasElement {
    const v = this.camera.video;
    if (this.getCal().preprocess !== 'normalize' || !this.canvasFilterSupported || this.stats.meanLuma === null) return v;
    this.preCanvas ??= document.createElement('canvas');
    const c = this.preCanvas;
    if (c.width !== v.videoWidth || c.height !== v.videoHeight) {
      c.width = v.videoWidth;
      c.height = v.videoHeight;
    }
    const ctx = c.getContext('2d')!;
    const gain = Math.min(2.5, Math.max(1, 110 / Math.max(10, this.stats.meanLuma)));
    ctx.filter = `brightness(${gain.toFixed(2)}) contrast(1.15)`;
    ctx.drawImage(v, 0, 0);
    return c;
  }

  private process(captureAt: number, now: number): void {
    const v = this.camera.video;
    let res;
    const src = this.source();
    const preMode: PreprocessMode = src === v ? 'off' : 'normalize'; // the mode ACTUALLY applied
    // MediaPipe VIDEO mode requires strictly increasing timestamps
    const detectTs = Math.max(now, this.lastDetectTs + 1);
    this.lastDetectTs = detectTs;
    try {
      res = this.tracker.detect(src as HTMLVideoElement, detectTs);
    } catch (e) {
      this.setStatus('error', `Inference error: ${(e as Error).message}`);
      return;
    }
    if (!res) return;
    this.sampleLuminance(now);
    this.handleResult(res, v.videoWidth, v.videoHeight, captureAt, now, preMode);
  }

  /**
   * Mapping epoch (Directive 04 WP-02): incremented whenever rotation / mirror / camera side / lens
   * correction / physical scale / camera changes. Samples carry the epoch they were computed in;
   * consumers (centre baseline, direction check) use only samples of the CURRENT epoch.
   */
  epoch = 0;
  /** reasons of the last invalidations (diagnostics) */
  invalidations: string[] = [];
  invalidate(reason: string): void {
    this.epoch++;
    this.filter.reset();
    this.filtered = null;
    this.rawWorld = null;
    this.invalidations.push(reason);
    if (this.invalidations.length > 8) this.invalidations.shift();
  }
  /** per-camera-frame UNFILTERED world eye with the mapping epoch it was computed in */
  rawWorld: { world: [number, number, number]; camera: [number, number, number]; uprightCx: number; frameTs: number; epoch: number; source: 'captureTime' | 'presentationTime' | 'callback' } | null = null;
  /**
   * Aspect (w/h) of the UPRIGHT camera frame actually delivered (Directive 04 WP-05) — the viewing
   * volume used to assume 4:3. Falls back to 4:3 only when no frame size is known yet.
   */
  uprightAspect(): number {
    const w = this.stats.frame.w || this.camera.settings?.width || 0;
    const h = this.stats.frame.h || this.camera.settings?.height || 0;
    if (!w || !h) return 4 / 3;
    const rot = this.getCal().cameraProfiles[this.identity.role].rotation;
    return rot === 90 || rot === 270 ? h / w : w / h;
  }
  /** true once synthetic landmarks were injected (tests): never READY, reported as simulated */
  synthetic = false;
  /**
   * TEST ENTRY (end-to-end validation, Directive 04 WP-09): feed landmarks through the SAME pipeline
   * as a real detection (estimator → camera-to-world → filter). Marks the session as synthetic.
   */
  injectDetection(faces: { x: number; y: number }[][], videoW: number, videoH: number, captureAt: number, now = captureAt): void {
    this.synthetic = true;
    this.handleResult({ faces, matrices: faces.map(() => null), inferenceMs: 0 } as never, videoW, videoH, captureAt, now, 'off');
  }

  private handleResult(res: { faces: { x: number; y: number }[][]; matrices: unknown[]; inferenceMs: number }, vw: number, vh: number, captureAt: number, now: number, preMode: PreprocessMode): void {
    this.hzWindow.push(now);
    while (this.hzWindow.length && now - this.hzWindow[0] > 1000) this.hzWindow.shift();
    this.stats.hz = this.hzWindow.length;
    this.stats.inferenceMs = this.stats.inferenceMs * 0.8 + res.inferenceMs * 0.2;
    this.stats.faces = res.faces.length;
    this.stats.frame = { w: vw, h: vh };
    this.stats.processedFrames++;

    const idx = selectFace(res.faces, this.prevCentre);
    const cal = this.getCal();
    const cp = cal.cameraProfiles[this.identity.role];
    const est =
      idx >= 0
        ? estimateEye(res.faces[idx], vw, vh, { hfovDeg: cp.hfovDeg, ipdM: cal.ipdMm / 1000, depthScale: cp.depthScale, mirrorX: cp.mirrorX, rotationDeg: cp.rotation, k1: cp.k1, xGain: cp.xGain }, yawFromMatrix(res.matrices[idx] as never))
        : null;
    const found = !!est;
    this.detWindow.push(found);
    if (this.detWindow.length > 300) this.detWindow.shift();
    this.stats.detectionRate = this.detWindow.filter(Boolean).length / this.detWindow.length;
    this.abStats[preMode].frames++;
    if (found) this.abStats[preMode].faces++;
    this.framingStep(now, idx >= 0 ? res.faces[idx] : null);

    if (!est) {
      if (this.stats.status === 'tracking') {
        this.stats.lossCount++;
        this.setStatus('lost', 'Face left the camera view');
      } else if (this.stats.status !== 'lost') this.setStatus('searching', 'Looking for a face…');
      this.stats.confidence = 0;
      this.prevCentre = null;
      this.noteRate(captureAt, null);
      return;
    }
    this.stats.faceFrames++;
    {
      const f = res.faces[idx];
      const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      const e1 = f[LM.irisRight] ?? mid(f[LM.eyeRightOuter], f[LM.eyeRightInner]);
      const e2 = f[LM.irisLeft] ?? mid(f[LM.eyeLeftInner], f[LM.eyeLeftOuter]);
      const m1 = f[13] ?? f[0];
      const m2 = f[14] ?? f[0];
      const aspect = vw / Math.max(1, vh);
      // frameTs = CAPTURE time of this camera frame: unique per frame, so consumers that read rawFace
      // every render tick can drop repeats (Directive 03 §2)
      this.rawFace = { eyeMid: { x: (e1.x + e2.x) / 2, y: (e1.y + e2.y) / 2 }, mouth: { x: (m1.x + m2.x) / 2, y: (m1.y + m2.y) / 2 }, aspect, ipd: Math.hypot((e1.x - e2.x) * aspect, e1.y - e2.y), uprightCx: est.centre[0], t: now, frameTs: captureAt };
    }
    if (this.stats.status === 'lost') {
      this.recoveries.push(now - this.lostSince);
      if (this.recoveries.length > 50) this.recoveries.shift();
      this.stats.meanRecoveryMs = this.recoveries.reduce((a, b) => a + b, 0) / this.recoveries.length;
    }
    this.prevCentre = [this.rawFace!.eyeMid.x, this.rawFace!.eyeMid.y];
    this.stats.rawCameraSpace = est.position;
    this.noteJitter(captureAt, est.position);
    // camera space → world using the hinge angle AT CAPTURE TIME (SpatialPoseFusion)
    const fused = this.toWorld(est.position, captureAt);
    this.stats.fusionAngleDeg = fused.angleUsed;
    this.stats.fusionSkewDeg = fused.skew;
    this.filter.configure(cal.smoothMinCutoff, cal.smoothBeta);
    if (this.stats.status !== 'tracking') {
      // re-acquisition: blend from the currently displayed (held) eye instead of jumping
      if (this.filtered) this.reacquire = { from: heldEye(this.filtered, this.heldTarget ?? this.filtered, now - this.lostSince), at: now };
      this.filter.reset();
    }
    this.filtered = this.filter.filter(fused.world, captureAt / 1000);
    // D07 R40A: which clock the capture time came from (a change of source is a new time base for STEP 4)
    this.rawWorld = { world: fused.world as [number, number, number], camera: est.position, uprightCx: est.centre[0], frameTs: captureAt, epoch: this.epoch, source: this.stats.captureTimeSource ?? 'callback' };
    this.lastCaptureAt = captureAt;
    this.noteRate(captureAt, fused.world as Vec3);
    // Heuristic confidence (never a physical accuracy claim)
    const sizeTerm = Math.min(1, est.ipdPx / 40);
    const multiTerm = res.faces.length > 1 ? 0.8 : 1;
    const lightTerm = this.stats.lowLight ? 0.7 : 1;
    const framingTerm = this.framing.verdict === 'DYNAMIC_CROP_DETECTED' ? 0.4 : 1;
    const identityTerm = this.identity.identified ? 1 : 0.7;
    const calibTerm = cp.calibrated ? 1 : 0.85;
    this.stats.confidence = sizeTerm * multiTerm * lightTerm * framingTerm * identityTerm * calibTerm;
    if (this.stats.status !== 'tracking') this.setStatus('tracking', res.faces.length > 1 ? `${res.faces.length} faces — following one viewer` : '');
  }

  /** T1 Phase C: feed the processed frame to the motion-aware rate (raw world eye, or null = no face) */
  private noteRate(captureAt: number, eye: Vec3 | null): void {
    if (this.adaptive) this.rate.update(captureAt, eye, eye ? this.filter.noiseMm : null);
    this.stats.rateState = this.adaptive ? this.rate.state : 'fixed';
    this.stats.rateHz = this.effectiveHz;
  }

  private noteJitter(t: number, p: [number, number, number]): void {
    this.rawWindow.push({ t, p });
    while (this.rawWindow.length && t - this.rawWindow[0].t > 1000) this.rawWindow.shift();
    if (this.rawWindow.length < 10) return;
    const n = this.rawWindow.length;
    const m = [0, 1, 2].map((k) => this.rawWindow.reduce((s, r) => s + r.p[k], 0) / n);
    const v = this.rawWindow.reduce((s, r) => s + (r.p[0] - m[0]) ** 2 + (r.p[1] - m[1]) ** 2 + (r.p[2] - m[2]) ** 2, 0) / n;
    this.stats.landmarkJitterMm = Math.sqrt(v) * 1000;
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
      this.stats.meanLuma = s / (d.length / 4);
      this.stats.lowLight = this.stats.meanLuma < 45;
    } catch {
      /* ignore */
    }
  }

  // ---- Camera Framing Integrity Test (B5) ---------------------------------
  startFramingTest(durationMs = 8000): boolean {
    if (this.mode !== 'LIVE CAMERA' || this.camera.state !== 'active') return false;
    this.grabber ??= new GrayGrabber();
    const t0 = performance.now();
    this.framingRun = { ref: null, est: [], start: t0, until: t0 + durationMs, nextAt: t0, faceMin: Infinity, faceMax: -Infinity, texture: 0 };
    this.framing = { verdict: 'RUNNING', detail: 'Keep the phone still. Move your head slowly left and right.', progress: 0 };
    this.emit();
    return true;
  }

  private framingStep(now: number, face: readonly { x: number; y: number }[] | null): void {
    const run = this.framingRun;
    if (!run || !this.grabber) return;
    const total = run.until - run.start;
    // sample evenly over the WHOLE test (≈60 estimates), not just the first 60 frames (AUDIT-UDC HIGH-2)
    if (now < run.nextAt && now < run.until) return;
    run.nextAt = now + total / 60;
    const g = this.grabber.grab(this.camera.video);
    if (!g) return;
    let mask = null;
    if (face) {
      const xs = face.map((p) => p.x);
      const ys = face.map((p) => p.y);
      const pad = 0.12;
      // mask the face AND everything below it (shoulders/body move too)
      // mask the face, shoulders and everything below (body moves too)
      const fw = Math.max(...xs) - Math.min(...xs);
      mask = { x0: (Math.min(...xs) - pad - fw * 0.6) * g.w, x1: (Math.max(...xs) + pad + fw * 0.6) * g.w, y0: (Math.min(...ys) - pad) * g.h, y1: g.h };
    }
    if (!run.ref) {
      run.ref = g;
      run.texture = textureEnergy(g, mask);
    } else {
      run.est.push(estimateBackgroundMotion(run.ref, g, mask, 5, [0.92, 1, 1.08]));
      // head travel counted ONLY on frames that produced an estimate, in NORMALISED frame units
      if (face) {
        const cx = ((face[LM.irisRight]?.x ?? face[0].x) + (face[LM.irisLeft]?.x ?? face[0].x)) / 2;
        run.faceMin = Math.min(run.faceMin, cx);
        run.faceMax = Math.max(run.faceMax, cx);
      }
    }
    this.framing.progress = Math.min(1, (now - run.start) / total);
    if (now >= run.until) {
      const travel = Number.isFinite(run.faceMax - run.faceMin) ? run.faceMax - run.faceMin : 0;
      const verdict = framingVerdict(run.est, travel, run.texture);
      this.framing = {
        verdict,
        progress: 1,
        detail:
          verdict === 'DYNAMIC_CROP_DETECTED'
            ? 'Background moved while the phone was still → the camera is re-framing (e.g. Center Stage). Position estimates from this camera are unreliable; confidence lowered.'
            : verdict === 'PASS_FIXED_FOV'
              ? `Background stayed fixed while your face moved ${(travel * 100).toFixed(0)} % of the frame width → fixed field of view.`
              : run.texture < MIN_TEXTURE
                ? 'Background has too little texture to judge (plain wall?) — face a textured background and repeat.'
                : 'Not enough head movement (need ≥ 10 % of frame width) or no face — repeat and move your head more.',
      };
      this.framingRun = null;
      this.emit();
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
        const ampY = Math.min(amp * 0.4, (d[1] - layout.stageAnchor[1]) * 0.5); // never down to the ground of a raised stage
        this.simEye = [d[0] + Math.sin(t * 0.6) * amp, d[1] + Math.sin(t * 0.37) * ampY, d[2] + Math.sin(t * 0.23) * amp * 0.3];
      }
      return { world: this.simEye, mode: this.mode, valid: true };
    }
    this.heldTarget = layout.defaultEye;
    // D07 R38 / R38a (spec §12.1): the show-entry gate is checked HERE, before a tracked eye is used — a camera that is
    // not (or no longer) the verified one never reaches a frame, not even the first. The last TRUSTED eye is held in
    // world space and eased to the default eye (the tracking-loss hold) — never a switch to simulation.
    if (!this.gateOpen()) {
      if (this.profileGate !== null && this.profileGate !== 'hold' && !this.breakQueued) {
        // the verified binding broke (camera / label / stream / state): the setup controller re-validates at once
        this.breakQueued = true;
        queueMicrotask(() => {
          this.breakQueued = false;
          this.onGateBreak?.();
        });
      }
      this.profileHeld ??= { eye: this.lastShown ?? layout.defaultEye, since: nowMs };
      return { world: heldEye(this.profileHeld.eye, layout.defaultEye, nowMs - this.profileHeld.since), mode: this.mode, valid: false };
    }
    if (this.profileHeld) {
      // verified again: blend from the held eye (never a jump)
      this.reacquire = { from: heldEye(this.profileHeld.eye, layout.defaultEye, nowMs - this.profileHeld.since), at: nowMs };
      this.profileHeld = null;
    }
    if (!this.filtered) return { world: layout.defaultEye, mode: this.mode, valid: false };
    const s = this.sampleTracked(nowMs, layout);
    this.lastShown = s.world;
    return s;
  }
  /** D07 R38a (spec §12.1): the show-entry gate, set by the setup controller — null = no show-entry check (developer /
   *  calibration / simulation / static), 'hold' = not verified, a binding = verified for that ONE stream of that camera */
  profileGate: CamBinding | 'hold' | null = null;
  /** told (once per break, after the current frame) when the verified binding no longer matches the live camera */
  onGateBreak: (() => void) | null = null;
  private breakQueued = false;
  /** the live camera as a binding sees it — fields already held (no enumeration, no restart) */
  liveBinding(): CamBinding & { state: string } {
    return { state: this.camera.state, role: this.identity.role, deviceId: this.camera.settings?.deviceId ?? null, label: this.camera.settings?.label || null, serial: this.camera.streamSerial };
  }
  private gateOpen(): boolean {
    const g = this.profileGate;
    return g === null || (g !== 'hold' && bindingHolds(g, this.liveBinding()));
  }
  /** true ⇔ the gate holds the tracked eye (read-only; the setup controller owns the gate) */
  get profileHold(): boolean {
    return !this.gateOpen();
  }
  private profileHeld: { eye: Vec3; since: number } | null = null;
  private lastShown: Vec3 | null = null;
  private sampleTracked(nowMs: number, layout: SpatialLayout): EyeSample {
    const filtered = this.filtered!;
    if (this.stats.status === 'tracking') {
      this.stats.latencyMs = nowMs - this.lastCaptureAt;
      let world = filtered;
      if (this.reacquire) {
        const k = (nowMs - this.reacquire.at) / REACQUIRE_MS;
        if (k >= 1) this.reacquire = null;
        else world = reacquireEye(this.reacquire.from, filtered, k);
      }
      return { world, mode: this.mode, valid: true };
    }
    // Lost / interrupted: the eye is held in WORLD space (not camera space) so hinge changes do
    // not drag it around; then ease back to the default eye.
    return { world: heldEye(filtered, layout.defaultEye, nowMs - this.lostSince), mode: this.mode, valid: false };
  }
  private heldTarget: Vec3 | null = null;
  /** raw face geometry of the last detection (for automatic axis calibration); never exported */
  rawFace: { eyeMid: { x: number; y: number }; mouth: { x: number; y: number }; aspect: number; ipd: number; uprightCx: number; t: number; frameTs: number } | null = null;

  calibrateDistance(trueDistanceM: number): number | null {
    const raw = this.stats.rawCameraSpace;
    if (!raw || this.stats.status !== 'tracking') return null;
    const est = Math.hypot(raw[0], raw[1], raw[2]);
    return fitDepthScale(this.getCal().cameraProfiles[this.identity.role].depthScale, est, trueDistanceM);
  }

  dispose(): void {
    this.running = false;
    clearTimeout(this.timer);
    this.camera.stop();
    this.tracker.dispose();
  }
}
