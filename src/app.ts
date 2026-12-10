/**
 * Application orchestrator. Wires the independent engines together; contains no projection
 * math, no tracking math and no DOM layout of its own (see ui/*).
 */
import * as THREE from 'three';
import { CalibrationStore, type Calibration, type DeviceProfileId } from './calibration/calibration';
import { readSignals, recognizeDevice } from './device/device-recognition';
import { DUO_INNER_CSS } from './device/duo-model';
import { BACKDROPS, HEROES, ProofScene } from './scenes/proof-scene';
import { Character } from './character/character';
import { estimateFoldY, type SpatialLayout } from './core/geometry/layout';
import { fuseEye, LayoutCache, type BaseLayoutInput, type FrameSnapshot } from './fusion/spatial-pose-fusion';
import { HingeManager, type HingeEvent } from './hinge/hinge-manager';
import type { AngleSample } from './hinge/types';
import { GeometryViz } from './render/geometry-viz';
import { FaceLightController, FaceLightOverlay } from './ui/face-light';
import type { Vec3 } from './core/math/vec3';
import { add, scale, sub } from './core/math/vec3';
import { detectCapabilities, isStandalone, onPostureChange, readPosture, readSegments } from './device/capabilities';
import { Telemetry } from './diagnostics/telemetry';
import { AdaptivePerformance, type QualityPreference } from './perf/adaptive-performance';
import { OfflineEngine } from './pwa/offline';
import { DualPlaneRenderer } from './render/dual-plane-renderer';
import { CompanionScene, DancerScene } from './scenes/character-scenes';
import { GeometryLab } from './scenes/geometry-lab';
import { sceneUnit, type SceneContext, type SpatialScene } from './scenes/scene-types';
import { TrackingManager, type TrackingMode } from './tracking/tracking-manager';

export type SceneId = SpatialScene['id'];
export const DEFAULT_CHARACTER = { url: 'characters/seed-san.vrm', label: 'Seed-san' };

export class App {
  readonly scene = new THREE.Scene();
  readonly renderer: DualPlaneRenderer;
  readonly calibration: CalibrationStore;
  readonly tracking: TrackingManager;
  readonly perf = new AdaptivePerformance();
  readonly telemetry = new Telemetry();
  readonly offline = new OfflineEngine();
  readonly character = new Character();
  readonly capabilities = detectCapabilities();
  readonly scenes: Record<SceneId, SpatialScene>;
  readonly hinge: HingeManager;
  readonly geometryViz = new GeometryViz();
  readonly faceLight = new FaceLightOverlay();
  readonly faceLightCtl = new FaceLightController();
  private layoutCache = new LayoutCache();
  private calVersion = 0;
  private base!: BaseLayoutInput;
  /** the single per-frame snapshot (both planes use it) */
  snapshot: FrameSnapshot | null = null;
  angle: AngleSample | null = null;
  lastHingeEvent: HingeEvent | null = null;
  /** projection-matrix updates per second (frames where eye or geometry changed) */
  projectionUpdateHz = 0;
  private projUpdates: number[] = [];
  private frameId = 0;
  private lastFaceLightAt = 0;
  active: SpatialScene;
  layout!: SpatialLayout;
  eye: Vec3 = [0, 0.26, 0.3];
  playing = true;
  characterState: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  characterError = '';
  viewport = { w: 0, h: 0 };
  private listeners = new Set<(what: string) => void>();
  private lastT = 0;
  private sceneTime = 0;

  constructor(container: HTMLElement) {
    // multi-signal recognition (RC-01); a user-confirmed choice in storage always wins
    const rec = recognizeDevice(readSignals(readSegments().length, readPosture(), isStandalone()));
    const profile: DeviceProfileId = rec.device === 'iphone-duo-inner' ? 'iphone-duo-inner' : rec.device === 'desktop' ? 'desktop' : rec.device === 'tablet' ? 'tablet' : 'generic-phone';
    this.calibration = new CalibrationStore(profile);
    // a stored but UNCONFIRMED profile (e.g. left over from v1) never overrides live recognition
    if (!this.calibration.value.deviceConfirmed && this.calibration.value.deviceProfile !== profile)
      this.calibration.update({ deviceProfile: profile, displayMode: 'auto' });
    this.renderer = new DualPlaneRenderer(container);
    this.hinge = new HingeManager(() => this.calibration.value);
    // camera space → world with the hinge angle at CAPTURE time (SpatialPoseFusion)
    this.tracking = new TrackingManager(() => this.calibration.value, (eyeCam, captureAt) => {
      const now = this.snapshot?.hingeAngleDeg ?? this.cal.hingeAngleDeg;
      const atCapture = this.hinge.history.at(captureAt) ?? now;
      const f = fuseEye(this.cal, this.base, this.tracking.identity.role, eyeCam, atCapture, now);
      return { world: f.world, angleUsed: f.angleUsedDeg, skew: f.angleSkewDeg };
    });
    this.hinge.onEvent((e) => {
      this.lastHingeEvent = e;
      this.emit('hinge');
    });
    this.scenes = {
      proof: new ProofScene(this.character),
      lab: new GeometryLab(),
      dancer: new DancerScene(this.character),
      companion: new CompanionScene(this.character),
    };
    this.active = this.scenes.proof;
    this.scene.background = new THREE.Color(0x02030a);
    // NOTE: no THREE.Fog — three.js fog uses view-space z, which differs between the two
    // off-axis cameras and creates a visible seam at the fold (see DECISIONS.md D-011).

    let prevCal = this.calibration.value;
    this.calibration.onChange((c) => {
      this.calVersion++;
      if (c.hingeMode !== prevCal.hingeMode || c.manualAngleSet !== prevCal.manualAngleSet || c.imuModel !== prevCal.imuModel) void this.hinge.select('calibration changed');
      else this.hinge.notifyCalibrationChanged();
      if (c.cameraAssignments !== prevCal.cameraAssignments) this.tracking.resolveIdentity();
      prevCal = c;
      this.relayout();
    });
    this.perf.onChange((q) => {
      this.tracking.targetHz = q.trackingHz;
      Object.values(this.scenes).forEach((s) => s.setQuality(q));
      this.renderer.renderer.shadowMap.enabled = q.shadows === 'map';
      this.resize();
      this.emit('quality');
    });
    this.tracking.onChange(() => this.emit('tracking'));
    this.offline.onChange(() => this.emit('offline'));
    this.renderer.onContextEvents(
      () => this.emit('context-lost'),
      () => {
        this.relayout();
        this.emit('context-restored');
      },
    );
    const onResize = () => this.resize();
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 300));
    onPostureChange(() => {
      this.resize();
      // fold/unfold may switch the active (inner/outer) camera → re-verify camera + calibration
      this.tracking.recheckCamera('posture change');
      this.emit('posture');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.lastT = performance.now();
        this.perf.skipNext = true;
        this.resize();
      }
    });
  }

  on(cb: (what: string) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  emit(what: string): void {
    this.listeners.forEach((l) => l(what));
  }

  get cal(): Calibration {
    return this.calibration.value;
  }

  start(): void {
    Object.values(this.scenes).forEach((s) => s.setQuality(this.perf.current));
    document.body.append(this.faceLight.el, this.faceLight.keepOut);
    this.resize();
    // ?hero=static|dance|geometry & ?backdrop=surface|black|world|hybrid (tests, shared comparison links)
    try {
      const q = new URLSearchParams(location.search);
      const ps = this.scenes.proof as ProofScene;
      const hero = q.get('hero');
      const bd = q.get('backdrop');
      if (hero && (HEROES as readonly string[]).includes(hero)) ps.hero = hero as ProofScene['hero'];
      if (bd && (BACKDROPS as readonly string[]).includes(bd)) ps.setBackdrop(bd as ProofScene['backdrop']);
    } catch {
      /* no location (tests) */
    }
    this.setScene('proof');
    void this.hinge.select('startup');
    void this.offline.init();
    this.lastT = performance.now();
    const loop = (now: number) => {
      requestAnimationFrame(loop);
      this.frame(now);
    };
    requestAnimationFrame(loop);
  }

  resize(): void {
    const w = Math.max(1, Math.round(window.innerWidth));
    const h = Math.max(1, Math.round(window.innerHeight));
    this.viewport = { w, h };
    const pr = Math.min(window.devicePixelRatio || 1, this.perf.current.pixelRatioCap);
    this.renderer.resize(w, h, pr);
    this.relayout();
  }

  relayout(): void {
    this.base = this.baseInput();
    const angle = this.angle?.angleDegrees ?? this.cal.hingeAngleDeg;
    this.layout = this.layoutCache.get(this.cal, this.base, angle, this.tracking.identity.role, this.calVersion);
    const ctx = this.ctx();
    for (const s of Object.values(this.scenes)) s.relayout(ctx);
    document.documentElement.style.setProperty('--fold-y', this.layout.foldYCss !== null ? `${this.layout.foldYCss}px` : '0px');
    document.documentElement.dataset.mode = this.layout.mode;
    this.emit('layout');
  }

  /** layout inputs that are not the hinge angle / camera role (orientation decides camera half) */
  baseInput(): BaseLayoutInput {
    const { w, h } = this.viewport;
    let orientationType: string | null = null;
    try {
      orientationType = screen.orientation?.type ?? null;
    } catch {
      orientationType = null;
    }
    // Duo: known panel length (951 CSS); other devices: half the viewport
    const panelLong = this.cal.deviceProfile === 'iphone-duo-inner' ? DUO_INNER_CSS.long : h;
    return { viewportW: w, viewportH: h, segments: readSegments(), estimatedFoldY: estimateFoldY(h, panelLong, isStandalone()), orientationType };
  }

  ctx(): SceneContext {
    return { layout: this.layout, unit: sceneUnit(this.layout, this.cal.worldScale), eye: this.eye, quality: this.perf.current };
  }

  setScene(id: SceneId): void {
    const next = this.scenes[id];
    this.active.deactivate?.();
    this.scene.remove(this.active.root);
    this.active = next;
    this.scene.add(next.root);
    // the proof scene must be PURE black: no visible screen surface, no "window" cue (RC-07)
    (this.scene.background as THREE.Color).set(id === 'proof' ? 0x000000 : 0x02030a);
    next.activate?.();
    next.relayout(this.ctx());
    // the Reference Stage's default hero is the (licensed) character → load it there too
    const needsChar = id === 'dancer' || id === 'companion' || (id === 'proof' && (next as ProofScene).hero !== 'geometry');
    if (needsChar && this.characterState === 'idle') void this.loadCharacter(DEFAULT_CHARACTER.url, DEFAULT_CHARACTER.label);
    next.activate?.();
    this.emit('scene');
  }

  async loadCharacter(url: string, label: string, isUserFile = false): Promise<void> {
    const prev = this.characterState;
    this.characterState = 'loading';
    this.emit('character');
    try {
      const full = isUserFile ? url : `${import.meta.env.BASE_URL}${url}`;
      await this.character.load(full, label);
      this.characterState = 'ready';
      this.characterError = '';
      this.relayout();
      this.active.activate?.();
    } catch (e) {
      this.characterError = (e as Error)?.message ?? String(e);
      this.characterState = this.character.loaded ? 'ready' : prev === 'ready' ? 'ready' : 'error';
      this.emit('character-error');
    } finally {
      if (isUserFile) URL.revokeObjectURL(url);
      this.emit('character');
    }
  }

  async setTrackingMode(m: TrackingMode): Promise<void> {
    await this.tracking.setMode(m);
    this.emit('tracking');
  }

  setQualityPreference(p: QualityPreference): void {
    this.perf.setPreference(p);
    this.emit('quality');
  }

  togglePlay(): void {
    this.playing = !this.playing;
    this.character.playing = this.playing;
    this.emit('play');
  }

  /** world ray from the eye through the physical display point under a CSS pixel */
  rayAt(cssX: number, cssY: number): THREE.Ray | null {
    for (const p of this.layout.planes) {
      const r = p.rect;
      if (cssX < r.x || cssX > r.x + r.w || cssY < r.y || cssY > r.y + r.h) continue;
      const u = (cssX - r.x) / r.w;
      const v = 1 - (cssY - r.y) / r.h;
      const P = add(add(p.plane.pa, scale(sub(p.plane.pb, p.plane.pa), u)), scale(sub(p.plane.pc, p.plane.pa), v));
      const dir = new THREE.Vector3(...sub(P, this.eye)).normalize();
      return new THREE.Ray(new THREE.Vector3(...this.eye), dir);
    }
    return null;
  }

  tap(cssX: number, cssY: number): boolean {
    const ray = this.rayAt(cssX, cssY);
    return !!(ray && this.active.onTap?.(ray));
  }

  private frame(now: number): void {
    const dtMs = now - this.lastT;
    this.lastT = now;
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000));
    this.perf.tick(now, dtMs);
    // 1) ONE hinge snapshot for this frame → geometry (cheap path if only the angle moved)
    this.angle = this.hinge.current(now);
    const L = this.layoutCache.get(this.cal, this.base, this.angle.angleDegrees, this.tracking.identity.role, this.calVersion);
    const geometryChanged = L !== this.layout;
    if (geometryChanged) {
      this.layout = L;
      for (const sc of Object.values(this.scenes)) sc.updateGeometry?.(L);
    }
    // 2) ONE eye snapshot for this frame
    const s = this.tracking.sample(now, this.layout);
    const eyeChanged = s.world !== this.eye;
    this.eye = s.world;
    const snap: FrameSnapshot = { frameId: ++this.frameId, t: now, hingeAngleDeg: this.angle.angleDegrees, eye: this.eye, layout: this.layout };
    this.snapshot = snap;
    if (geometryChanged || eyeChanged) {
      this.projUpdates.push(now);
    }
    while (this.projUpdates.length && now - this.projUpdates[0] > 1000) this.projUpdates.shift();
    this.projectionUpdateHz = this.projUpdates.length;
    const ctx = this.ctx();
    if (this.playing) this.sceneTime += dt;
    this.active.update(this.playing ? dt : 0, this.sceneTime, ctx);
    const scn = this.active;
    // 3) both planes render from the SAME snapshot (same angle, same eye, same world)
    this.renderer.render(this.scene, snap.layout, snap.eye, this.viewport.h, {
      prePass: scn.prePass ? (r, cam, id) => scn.prePass!(r, this.scene, cam, id) : undefined,
    });
    this.geometryViz.render(this.renderer.renderer, snap.layout, snap.eye, this.viewport.w, this.viewport.h, dt);
    this.updateFaceLight(now);
    const st = this.tracking.stats;
    const live = this.tracking.mode === 'LIVE CAMERA';
    this.telemetry.maybeSample(now, {
      fps: this.perf.fps,
      frameMs: +this.perf.frameMs.toFixed(2),
      trackingHz: live ? st.hz : 0,
      inferenceMs: live ? +st.inferenceMs.toFixed(2) : 0,
      latencyMs: live ? +st.latencyMs.toFixed(1) : 0,
      quality: this.perf.current.level,
      renderW: this.renderer.drawingBufferSize.w,
      renderH: this.renderer.drawingBufferSize.h,
      contextLosses: this.renderer.contextLossCount,
    });
    this.emit('frame');
  }

  private updateFaceLight(now: number): void {
    if (now - this.lastFaceLightAt < 250) return;
    this.lastFaceLightAt = now;
    const st = this.tracking.stats;
    const live = this.tracking.mode === 'LIVE CAMERA';
    const level = this.faceLightCtl.update(now, this.cal.faceLight, st.detectionRate, st.lowLight, live && this.tracking.camera.state === 'active');
    const lower = this.layout.planes.find((p) => p.id === 'lower');
    const region = lower ? { top: lower.rect.y, height: lower.rect.h } : { top: this.viewport.h * 0.7, height: this.viewport.h * 0.3 };
    this.faceLight.setLevel(level, region);
    // keep-out patch over the under-display camera position (upper plane)
    const cp = this.cal.cameraProfiles[this.tracking.identity.role];
    const mm = this.cal.mmPerCssPx;
    const up = this.layout.planes.find((p) => p.id === 'upper' || p.id === 'single');
    if (up) {
      const yFromBottom = cp.yMm >= 0 ? cp.yMm / mm : up.rect.h - 6 / mm;
      this.faceLight.setKeepOut(cp.plane === 'upper' ? this.cal.keepOut : 'none', up.rect.x + up.rect.w / 2 + cp.xMm / mm, up.rect.y + up.rect.h - yFromBottom, 8 / mm);
    }
  }

  diagnosticsSnapshot(): Record<string, unknown> {
    return {
      userAgent: navigator.userAgent,
      viewport: this.viewport,
      devicePixelRatio: window.devicePixelRatio,
      screen: { w: screen.width, h: screen.height },
      standalone: isStandalone(),
      posture: readPosture(),
      segments: readSegments(),
      layout: { mode: this.layout.mode, foldSource: this.layout.foldSource, foldYCss: this.layout.foldYCss },
      // persistent deviceIds are fingerprint-like → exported as labels/roles only
      calibration: { ...this.cal, cameraAssignments: Object.values(this.cal.cameraAssignments), cameraSelection: this.cal.cameraSelection.startsWith('device:') ? 'device' : this.cal.cameraSelection },
      capabilities: this.capabilities,
      trackingMode: this.tracking.mode,
      tracking: { ...this.tracking.stats, rawCameraSpace: undefined, abStats: this.tracking.abStats, identity: { role: this.tracking.identity.role, identified: this.tracking.identity.identified }, framing: this.tracking.framing, camera: this.tracking.camera.settings ? { ...this.tracking.camera.settings, deviceId: undefined } : null, devices: this.tracking.camera.devices.map((d) => ({ label: d.label })) },
      hinge: { sample: this.angle, stats: this.hinge.stats(performance.now()), providers: this.hinge.availabilityTable() },
      offline: this.offline.state,
      quality: this.perf.current,
    };
  }
}
