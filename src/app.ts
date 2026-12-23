/**
 * Application orchestrator. Wires the independent engines together; contains no projection
 * math, no tracking math and no DOM layout of its own (see ui/*).
 */
import * as THREE from 'three';
import { calibrationForExport, CalibrationStore, type Calibration, type DeviceProfileId } from './calibration/calibration';
import { readSignals, recognizeDevice } from './device/device-recognition';
import { readViewportSnapshot, resolveScale, type ResolvedScale } from './device/physical-viewport';
import { BACKDROPS, HEROES, ProofScene } from './scenes/proof-scene';
import { Character, downloadProgress } from './character/character';
import { estimateFoldY, type SpatialLayout } from './core/geometry/layout';
import { fuseEye, LayoutCache, type BaseLayoutInput, type FrameSnapshot } from './fusion/spatial-pose-fusion';
import { HingeManager, type HingeEvent } from './hinge/hinge-manager';
import type { AngleSample } from './hinge/types';
import { GeometryViz } from './render/geometry-viz';
import { FaceLightController, FaceLightOverlay } from './ui/face-light';
import type { Vec3 } from './core/math/vec3';
import { add, scale, sub } from './core/math/vec3';
import { detectCapabilities, isStandalone, onPostureChange, readPosture, readSegments } from './device/capabilities';
import { Telemetry, type PhaseId } from './diagnostics/telemetry';
import { FrameCap } from './perf/frame-cap';
import { RenderGate } from './perf/render-gate';
import { AdaptivePerformance, type QualityPreference } from './perf/adaptive-performance';
import { OfflineEngine } from './pwa/offline';
import { DualPlaneRenderer } from './render/dual-plane-renderer';
import { CompanionScene, DancerScene } from './scenes/character-scenes';
import { GeometryLab } from './scenes/geometry-lab';
import { sceneUnit, type SceneContext, type SpatialScene } from './scenes/scene-types';
import { TrackingManager, type TrackingMode } from './tracking/tracking-manager';

export type SceneId = SpatialScene['id'];
export const DEFAULT_CHARACTER = { url: 'characters/seed-san.vrm', label: 'Seed-san' };
/**
 * Directive 05: built-in character library (licences, sizes and sources in docs/ASSETS.md).
 * Seed-san ships with the app; the others download on first use and are then cached for offline use.
 */
const CHARACTER_KEY = 'spatial-hologram.character';
const QUALITY_KEY = 'spatial-hologram.quality';
const QUALITY_CHOICES: readonly QualityPreference[] = ['auto', 'high', 'medium', 'low'];
/** why a character could not be loaded, in the user's words */
function loadFailure(e: unknown, isUserFile: boolean): string {
  if (isUserFile) return '唔係可以用嘅 VRM／GLB 檔案';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return '離線中，需要連線先可以下載';
  const status = (e as { response?: { status?: number } } | null)?.response?.status; // three.js HttpError
  if (status) return `伺服器暫時未能提供（${status}）`;
  return e instanceof TypeError ? '連線中斷' : '下載嘅檔案唔完整'; // fetch rejects with a TypeError
}
/** plain data: every calibration update rebuilds its nested objects, so an unchanged part is recognised by its content */
const sameData = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** bytes = the file as the app reads it, mb = what is downloaded (the server compresses it); both checked by a unit test */
export interface CharacterEntry { id: string; url: string; label: string; kind: string; credit: string; bytes: number; mb: number }
export const CHARACTERS: readonly CharacterEntry[] = [
  { id: 'seed-san', ...DEFAULT_CHARACTER, kind: '原裝', credit: '「Seed-san」© VirtualCast, Inc.（VRM Public License 1.0）', bytes: 7_413_508, mb: 4.6 },
  { id: 'mint', url: 'characters/extra/mint.vrm', label: 'Mint', kind: '雙馬尾偶像', credit: '「Mint」改自 VRoid 範例 AvatarSample_B（pixiv VRoid 範例模型使用條件）', bytes: 7_461_472, mb: 3.7 },
  { id: 'shino', url: 'characters/extra/sendagaya-shino.vrm', label: '千駄ヶ谷 篠', kind: '清新少女', credit: '「千駄ヶ谷 篠」VRoid 範例（CC0）', bytes: 6_602_744, mb: 3.3 },
  { id: 'vivi', url: 'characters/extra/vivi.vrm', label: 'Vivi', kind: '可愛圍裙', credit: '「Vivi」VRoid 範例（CC0）', bytes: 6_562_324, mb: 3.4 },
  { id: 'vita', url: 'characters/extra/vita.vrm', label: 'Vita', kind: '幻想角色', credit: '「Vita」VRoid 範例（CC0）', bytes: 6_261_712, mb: 3.1 },
  { id: 'shibu', url: 'characters/extra/darkness-shibu.vrm', label: '渋（暗夜）', kind: '華麗洋裝', credit: '「Darkness Shibu」VRoid 範例（CC0）', bytes: 8_222_440, mb: 4.8 },
];

/** everything that changes how a camera observation maps to world space */
export function mappingKey(c: Calibration, role: keyof Calibration['cameraProfiles']): string {
  const p = c.cameraProfiles[role];
  return [p.rotation, p.mirrorX, p.xCorrectionMm, p.xGain, p.hfovDeg, p.depthScale, p.k1, p.mount, p.xMm, p.yMm, p.plane, p.pitchDeg, c.cameraSideWhenUp, c.cameraRefOrientation, c.cameraPanelMode, c.cameraEdgeInsetMm, c.cameraFromFoldMm, c.ipdMm, c.mmPerCssPx, c.scaleMode, c.rulerMmPerCssPx, c.fullPanelConfirmed].join('|');
}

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
  /** diagnostic only: render from one eye instead of the two-eye centre */
  viewpoint: 'centre' | 'left' | 'right' = 'centre';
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
  /** the loaded character came from a user file (WP-02: 切回原裝角色) */
  importedCharacter = false;
  characterError = '';
  /** the last failed load as one sentence — the notice and the builder show the same */
  characterFailure = '';
  viewport = { w: 0, h: 0 };
  private listeners = new Set<(what: string) => void>();
  private lastT = 0;
  // ---- T1 Phase A: frame cap, idle rendering, lifecycle (docs/DIRECTIVE_05_SPEC.md § T1) ----------------
  /** target render FPS: 30 = 省電 (default), 60 = 流暢; stored on this device only */
  targetFps: 30 | 60 = (() => {
    try {
      return localStorage.getItem('spatial-hologram.fps') === '60' ? 60 : 30;
    } catch {
      return 30;
    }
  })();
  /** the filtered tracked eye of the last frame (kept when rendering for eyeOverride) */
  trackedEye: readonly [number, number, number] | null = null;
  /** Directive 06-C: render for this fixed eye instead of the tracked one (visual calibration targets) */
  eyeOverride: readonly [number, number, number] | null = null;
  /** a full sheet covers the stage (state C): render at ≤ 20 fps, tracking untouched */
  covered = false;
  private lastRenderAt = -Infinity;
  /** T1-A-R03: due-time frame cap (keeps the remainder on 75 / 80 / 90 / 100 Hz and changing refresh rates) */
  private readonly cap = new FrameCap();
  /** T1-A-R05: where the user is — home (loop stopped after its first frame), setup steps, or the show */
  lifecycle: 'home' | 'setup' | 'show' = 'home';
  /** home stops the loop after its first frame (product default). Engineering harnesses that drive the stage
   *  behind the home screen (Virtual Observer) switch this off explicitly. */
  homeIdle = true;
  private lastRaf = 0;
  private rafWin: number[] = [];
  /** something other than rendering (idle, hidden, resume) happened since the last render → not a perf sample */
  private gap = true;
  /** keep rendering until this time after any change (easings settle) */
  /** T1-A-R08: continuous / settle-window / eye-only causes kept apart */
  private readonly gate = new RenderGate();
  /** the eye sampled on the previous evaluated frame (displacement statistics) */
  private prevSampledEye: readonly number[] | null = null;
  private dirty = true;
  private idleSince = 0;
  /** T1-9 diagnostics */
  readonly loopStats = { renders: 0, capSkips: 0, idleSkips: 0, hiddenSkips: 0, idleMs: 0, rendersWin: [] as number[] };
  setTargetFps(f: 30 | 60): void {
    this.notePhase(); // T1-A-R07: time so far belongs to the previous target
    this.targetFps = f;
    try {
      localStorage.setItem('spatial-hologram.fps', String(f));
    } catch {
      /* private mode */
    }
    this.markDirty();
    this.emit('quality');
  }
  /** a state change the renderer cannot see (UI, scene option): draw again and let easings settle */
  markDirty(): void {
    this.dirty = true;
  }
  /** T1-A-R01: the lifecycle state the time / renders right now belong to */
  get phase(): PhaseId {
    if (document.visibilityState === 'hidden') return 'background';
    if (this.lifecycle !== 'show') return this.lifecycle;
    if (this.covered) return 'covered';
    return this.playing ? 'active' : 'paused';
  }
  /** attribute elapsed time + camera samples to the current state (cheap; no render) */
  private notePhase(now = performance.now()): void {
    this.telemetry.phases.update(now, this.phase, this.perf.current.level, this.tracking.stats.processedFrames, this.targetFps);
  }
  /**
   * T1-A-R05: home (cold start and 退出展示 alike) — the first frame is drawn, then the loop stops; no camera.
   * Leaving home resumes the ONE loop.
   */
  setLifecycle(l: 'home' | 'setup' | 'show'): void {
    if (l === this.lifecycle) {
      if (l !== 'home') this.resume(); // no-op when running
      return;
    }
    this.notePhase();
    this.lifecycle = l;
    // T1 Phase C: the motion-aware tracking rate applies to the show stage only (setup / calibration: 30 Hz)
    this.tracking.adaptiveRate = l === 'show';
    this.telemetry.phases.gap();
    this.notePhase();
    if (l === 'home') {
      if (this.frameId > 0 && this.homeIdle) this.suspend(); // a frame is already on screen
    } else {
      this.markDirty();
      this.resume();
    }
  }
  /** T1-9: the four rates and the lifecycle state, kept apart (diagnostic report) */
  thermalDiagnostics(): Record<string, unknown> {
    const st = this.tracking.stats;
    const live = this.tracking.mode === 'LIVE CAMERA';
    const fs = this.perf.frameStats();
    const now = performance.now();
    // T1-A-R04: windows evaluated NOW — nothing new in the last second → 0 (never a stale value); no render
    const within = (xs: number[]) => xs.filter((t) => now - t <= 1000).length;
    this.tracking.refreshRates(now);
    this.perf.refresh(now);
    this.notePhase(now);
    return {
      instantWindowS: 1,
      targetFps: this.targetFps,
      covered: this.covered,
      frameBudgetMs: +this.frameBudgetMs.toFixed(1),
      displayMs: +this.perf.displayMs.toFixed(1),
      renderFps: within(this.loopStats.rendersWin),
      frameMsMedian: fs.median,
      frameMsP95: fs.p95,
      frameWorkMs: +this.perf.workEma.toFixed(2),
      renders: this.loopStats.renders,
      capSkips: this.loopStats.capSkips,
      idleSkips: this.loopStats.idleSkips,
      hiddenSkips: this.loopStats.hiddenSkips,
      idleMsTotal: Math.round(this.loopStats.idleMs + (this.idleSince ? now - this.idleSince : 0)),
      idleNowMs: this.idleSince ? Math.round(now - this.idleSince) : 0,
      projectionUpdateHz: within(this.projUpdates),
      cameraSamplingHz: live ? st.hz : 0,
      trackingTargetHz: this.tracking.targetHz,
      // T1 R17 (Phase D): tracking rate + frame identity in the consumer report (numbers only)
      trackingRate: {
        trackingTargetHz: this.tracking.targetHz,
        effectiveTrackingHz: live ? this.tracking.effectiveHz : 0,
        actualTrackingHz: live ? st.hz : 0,
        rateState: st.rateState,
        adaptive: this.tracking.adaptiveRate,
        frameIdSource: st.frameIdSource,
        frameIdTransitions: st.frameIdTransitions,
        counterStalls: st.counterStalls,
        fallbackFrames: st.fallbackFrames,
        lastProcessedFrameAgeMs: st.lastProcessedAt === null ? null : Math.round(now - st.lastProcessedAt),
      },
      trackingMode: this.tracking.mode,
      trackingStatus: st.status,
      trackingHidden: this.tracking.hidden,
      cameraState: this.tracking.camera.state,
      cameraLiveTracks: this.tracking.camera.liveTracks,
      cameraReleases: this.tracking.camera.releases,
      loopRunning: this.running,
      loopStarts: this.loopStarts,
      playing: this.playing,
      qualityLevel: this.perf.current.level,
      qualityPreference: this.perf.preference,
      qualityHistory: this.perf.history.slice(-20),
      // T1-A-R01: whole-session figures per lifecycle state (settings / export time is "covered", never "active")
      lifecycle: this.lifecycle,
      phase: this.phase,
      history: this.telemetry.phases.summary(now, this.perf.current.level, this.tracking.stats.processedFrames),
      eyeMotion: this.telemetry.eyeMotion.summary(),
    };
  }
  /** budget the frame cap and the quality judge use (ms) */
  get frameBudgetMs(): number {
    return this.covered ? 50 : 1000 / this.targetFps;
  }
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
      const f = fuseEye(this.physCal, this.base, this.tracking.identity.role, eyeCam, atCapture, now);
      return { world: f.world, angleUsed: f.angleUsedDeg, skew: f.angleSkewDeg };
    });
    this.hinge.onEvent((e) => {
      this.lastHingeEvent = e;
      this.emit('hinge');
    });
    this.scenes = {
      proof: new ProofScene(this.character),
      depth: new ProofScene(this.character, 'depth'),
      lab: new GeometryLab(),
      dancer: new DancerScene(this.character),
      companion: new CompanionScene(this.character),
    };
    this.active = this.scenes.proof;
    // Directive 05.1: consumers see the presentation (natural decor, living character); developer mode
    // keeps the engineering stage (posts, dots, frozen reference pose)
    (this.scenes.proof as ProofScene).setPresentation(!this.calibration.value.developerMode);
    this.scene.background = new THREE.Color(0x02030a);
    // NOTE: no THREE.Fog — three.js fog uses view-space z, which differs between the two
    // off-axis cameras and creates a visible seam at the fold (see DECISIONS.md D-011).

    let prevCal = this.calibration.value;
    this.calibration.onChange((c) => {
      this.calVersion++;
      if (c.hingeMode !== prevCal.hingeMode || c.manualAngleSet !== prevCal.manualAngleSet || !sameData(c.imuModel, prevCal.imuModel)) void this.hinge.select('calibration changed');
      else this.hinge.notifyCalibrationChanged();
      if (!sameData(c.cameraAssignments, prevCal.cameraAssignments)) this.tracking.resolveIdentity();
      // Directive 04 WP-02: any change of the camera→world mapping makes earlier samples stale
      if (mappingKey(c, this.tracking.identity.role) !== mappingKey(prevCal, this.tracking.identity.role)) this.tracking.invalidate('camera mapping changed');
      if (c.developerMode !== prevCal.developerMode) {
        (this.scenes.proof as ProofScene).setPresentation(!c.developerMode);
        if (!c.developerMode) (this.scenes.proof as ProofScene).leaveTest(); // an engineering test never outlives developer mode
        // Directive 06-S SC-05: leaving developer mode never leaves an engineering scene (光球測試, lab) on stage
        if (!c.developerMode && this.active.id !== 'proof') this.setScene('proof');
      }
      prevCal = c;
      this.relayout();
    });
    this.perf.onChange((q) => {
      Object.values(this.scenes).forEach((s) => s.setQuality(q));
      this.renderer.renderer.shadowMap.enabled = q.shadows === 'map';
      // a quality step changes only the drawing-buffer resolution: the CSS viewport and the physical layout are
      // unchanged, so no scene relayout (it rebuilt the whole meadow and recompiled its shaders on every step)
      this.renderer.resize(this.viewport.w, this.viewport.h, Math.min(window.devicePixelRatio || 1, q.pixelRatioCap));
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
      const hidden = document.visibilityState === 'hidden';
      // T1-A-R01: close the previous state's time at the switch (rAF does not run while hidden)
      this.telemetry.phases.update(performance.now(), hidden ? 'background' : this.phase, this.perf.current.level, this.tracking.stats.processedFrames, this.targetFps);
      this.telemetry.phases.gap();
      // state D: no face detection while hidden; the camera track is released after a short grace period
      this.tracking.setHidden(hidden);
      this.gap = true;
      if (!hidden) {
        this.lastT = performance.now();
        this.markDirty();
        this.resize();
      }
    });
    // any user input may change what is shown (UI options, gestures): draw again (paused-idle state B)
    for (const ev of ['pointerdown', 'pointerup', 'click', 'input', 'change', 'keydown'] as const) document.addEventListener(ev, () => this.markDirty(), { capture: true, passive: true });
  }

  on(cb: (what: string) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  /** T1-A-R08: app events that never change the 3D stage (status / progress only) do not open a settle window */
  private static readonly NON_STAGE_EVENTS = new Set(['frame', 'offline', 'character-progress', 'character-error', 'tracking', 'context-lost']);
  emit(what: string): void {
    if (!App.NON_STAGE_EVENTS.has(what)) this.dirty = true;
    this.listeners.forEach((l) => l(what));
  }

  get cal(): Calibration {
    return this.calibration.value;
  }
  /** resolved physical scale of the current viewport (Directive 04 WP-03) */
  scale: ResolvedScale = resolveScale(
    { innerW: 669, innerH: 951, clientW: 0, clientH: 0, vvW: null, vvH: null, vvScale: null, vvOffsetLeft: null, vvOffsetTop: null, standalone: false, dpr: 1, orientation: null, segments: 0 },
    { deviceProfile: 'generic-phone', mmPerCssPx: 0.1658, scaleMode: 'auto', rulerMmPerCssPx: null, rulerRefCssW: null, fullPanelConfirmed: false },
  );
  private physCalMemo: { src: Calibration; mm: number; v: Calibration } | null = null;
  /** the calibration with the RESOLVED physical scale — every geometry computation uses this */
  get physCal(): Calibration {
    const c = this.calibration.value;
    const mm = this.scale.mmPerCssPx;
    if (!this.physCalMemo || this.physCalMemo.src !== c || this.physCalMemo.mm !== mm) this.physCalMemo = { src: c, mm, v: { ...c, mmPerCssPx: mm } };
    return this.physCalMemo.v;
  }
  private resolveScaleNow(): void {
    const c = this.calibration.value;
    this.scale = resolveScale(readViewportSnapshot(isStandalone(), readSegments().length), {
      deviceProfile: c.deviceProfile, mmPerCssPx: c.mmPerCssPx, scaleMode: c.scaleMode, rulerMmPerCssPx: c.rulerMmPerCssPx, rulerRefCssW: c.rulerRefCssW, fullPanelConfirmed: c.fullPanelConfirmed,
    });
  }

  start(): void {
    Object.values(this.scenes).forEach((s) => s.setQuality(this.perf.current));
    document.body.append(this.faceLight.el, this.faceLight.keepOut);
    this.resize();
    try {
      const q = localStorage.getItem(QUALITY_KEY) as QualityPreference | null;
      if (q && QUALITY_CHOICES.includes(q)) this.perf.setPreference(q); // the remembered 畫質 (like 幀率)
    } catch { /* private mode */ }
    // ?hero=static|dance|geometry & ?backdrop=surface|black|world|hybrid (tests, shared comparison links)
    try {
      const q = new URLSearchParams(location.search);
      const ps = this.scenes.proof as ProofScene;
      const hero = q.get('hero');
      const bd = q.get('backdrop');
      if (hero && (HEROES as readonly string[]).includes(hero)) {
        ps.hero = hero as ProofScene['hero'];
        ps.refreshDecor(); // ?hero=geometry = the engineering validation stage (no decor)
      }
      if (bd && (BACKDROPS as readonly string[]).includes(bd)) ps.setBackdrop(bd as ProofScene['backdrop']);
    } catch {
      /* no location (tests) */
    }
    let first: SceneId = 'proof';
    try {
      if (new URLSearchParams(location.search).get('scene') === 'depth') first = 'depth';
    } catch {
      /* no location */
    }
    this.setScene(first);
    void this.hinge.select('startup');
    void this.offline.init();
    this.resume();
  }

  /** id of the ONE render loop (0 = suspended); never more than one loop (Directive 04.2 WP-01) */
  private rafId = 0;
  /** loops ever started (tests: re-entry must not create a second loop) */
  loopStarts = 0;
  get running(): boolean {
    return this.rafId !== 0;
  }
  /** start (or restart after suspend) the render loop; a no-op when it is already running */
  resume(): void {
    if (this.rafId) return;
    this.loopStarts++;
    this.lastT = performance.now();
    this.gap = true;
    this.cap.reset();
    const loop = (now: number) => {
      if (!this.rafId) return;
      this.rafId = requestAnimationFrame(loop);
      this.scheduledFrame(now);
    };
    this.rafId = requestAnimationFrame(loop);
  }
  /** stop rendering and all per-frame work (exit to the home screen) */
  suspend(): void {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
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
    const prevScale = this.scale.mmPerCssPx;
    this.resolveScaleNow();
    // scale changed → every physical quantity changes: tracking samples from the old geometry are stale
    if (this.scale.mmPerCssPx !== prevScale) this.tracking?.invalidate('physical scale changed');
    this.base = this.baseInput();
    const angle = this.angle?.angleDegrees ?? this.cal.hingeAngleDeg;
    this.layout = this.layoutCache.get(this.physCal, this.base, angle, this.tracking.identity.role, this.calVersion);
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
    // Duo: panel length in CSS px under the RESOLVED scale (was the constant 951); others: the viewport
    const panelLong = this.cal.deviceProfile === 'iphone-duo-inner' ? this.scale.panelCssH : h;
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
    (this.scene.background as THREE.Color).set(id === 'proof' || id === 'depth' ? 0x000000 : 0x02030a);
    next.activate?.();
    next.relayout(this.ctx());
    // the Reference Stage's default hero is the (licensed) character → load it there too
    const needsChar = id === 'dancer' || id === 'companion' || ((id === 'proof' || id === 'depth') && (next as ProofScene).hero !== 'geometry');
    if (needsChar && this.characterState === 'idle') this.loadPreferredCharacter();
    next.activate?.();
    this.emit('scene');
  }

  /** the built-in character on stage ('' for an imported file) */
  characterUrl = '';
  /** the built-in character being downloaded / parsed, and its download progress 0..1 */
  loadingUrl = '';
  characterProgress = 0;
  private loadSeq = 0;
  /** the last chosen built-in character (remembered across launches), else Seed-san */
  preferredCharacter(): CharacterEntry {
    let url = '';
    try {
      url = localStorage.getItem(CHARACTER_KEY) ?? '';
    } catch { /* storage blocked */ }
    return CHARACTERS.find((c) => c.url === url) ?? CHARACTERS[0];
  }
  loadPreferredCharacter(): void {
    const c = this.preferredCharacter();
    void this.loadCharacter(c.url, c.label);
  }
  /** D07 R34: the character of the last confirmed show (stored only when a show starts / a show choice is made) */
  rememberCharacter(url: string): void {
    if (!url || !CHARACTERS.some((c) => c.url === url)) return;
    try {
      localStorage.setItem(CHARACTER_KEY, url);
    } catch { /* storage blocked */ }
  }
  /**
   * D07 R33: the requested character's download, separate from the character ON STAGE (characterState / Url):
   * a failed download keeps the current character and is reported here (message + retry).
   */
  characterDownload: { url: string; label: string; state: 'loading' | 'error'; error: string } | null = null;
  /** D07 R32: drop the request in flight (the user picked the character already on stage / left the builder) —
   *  a late result is released by Character.load's stillWanted check, never put on stage */
  cancelCharacterLoad(): void {
    if (!this.loadingUrl && !this.characterDownload) return;
    this.loadSeq++;
    this.loadingUrl = '';
    this.characterDownload = null;
    this.characterProgress = 0;
    this.character.cancelLoad();
    this.characterState = this.character.loaded ? 'ready' : 'idle'; // nothing on stage: the next builder / show loads it
    this.emit('character');
  }
  /** D07 R41: 開始展示 while the chosen character is still downloading — it is remembered when it lands, if still current */
  private commitSeq = -1;
  commitCharacterOnLoad(): void {
    if (this.characterDownload?.state === 'loading') this.commitSeq = this.loadSeq;
  }
  /** @param remember store it as the remembered character (false: a builder preview, committed when the show starts) */
  async loadCharacter(url: string, label: string, isUserFile = false, remember = true): Promise<void> {
    const seq = ++this.loadSeq; // a newer choice supersedes a download still in flight
    // characterState = the stage: 'loading' only while nothing is on stage yet (first load)
    if (!this.character.loaded) this.characterState = 'loading';
    this.loadingUrl = isUserFile ? '' : url;
    this.characterDownload = { url, label, state: 'loading', error: '' };
    this.characterProgress = 0;
    this.emit('character');
    let lastEmit = 0;
    try {
      const full = isUserFile ? url : `${import.meta.env.BASE_URL}${url}`;
      const bytes = isUserFile ? 0 : CHARACTERS.find((c) => c.url === url)?.bytes;
      await this.character.load(full, label, (loaded, total) => {
        if (seq !== this.loadSeq) return;
        const f = downloadProgress(loaded, total, bytes);
        this.characterProgress = f;
        const now = performance.now();
        if (now - lastEmit > 150 || f >= 1) {
          lastEmit = now;
          this.emit('character-progress');
        }
      }, () => seq === this.loadSeq);
      this.characterProgress = 1;
      this.characterState = 'ready';
      this.importedCharacter = isUserFile;
      this.characterUrl = isUserFile ? '' : url;
      this.characterError = '';
      this.characterDownload = null;
      if (!isUserFile && (remember || seq === this.commitSeq)) this.rememberCharacter(url);
      this.relayout();
      this.active.activate?.();
    } catch (e) {
      if (seq !== this.loadSeq) return; // superseded / cancelled: the newer request owns the state
      console.warn('character not loaded:', e); // the technical reason; the user reads the sentence below
      const why = loadFailure(e, isUserFile);
      this.characterError = why;
      // the character on stage (if any) stays; nothing on stage → error
      this.characterState = this.character.loaded ? 'ready' : 'error';
      this.characterFailure = `${isUserFile ? '未能開啟' : '未能下載'}「${label}」：${why}。${this.character.loaded ? '目前角色保留。' : ''}`;
      // a local file is no download: nothing to try again in the builder
      this.characterDownload = isUserFile ? null : { url, label, state: 'error', error: why };
      this.emit('character-error');
    } finally {
      if (seq === this.loadSeq) this.loadingUrl = '';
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
    try {
      localStorage.setItem(QUALITY_KEY, p);
    } catch { /* private mode */ }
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

  /** Directive 05 touch rotation: does a press at this point grab the character? */
  grabsCharacter(cssX: number, cssY: number): boolean {
    const ray = this.rayAt(cssX, cssY);
    return !!ray && this.active === this.scenes.proof && (this.scenes.proof as ProofScene).grabsCharacter(ray);
  }
  /** turns ONLY the character about its own vertical axis (world, ground, cameras, tracking untouched) */
  rotateCharacter(dYaw: number): void {
    const ps = this.scenes.proof as ProofScene;
    const watching = ps.watchViewer;
    this.markDirty(); // a long drag on a paused show keeps drawing
    ps.rotateCharacterBy(dYaw);
    if (watching !== ps.watchViewer) this.emit('orientation'); // a drag switched 一直望住我 off
  }

  tap(cssX: number, cssY: number): boolean {
    const ray = this.rayAt(cssX, cssY);
    return !!(ray && this.active.onTap?.(ray));
  }

  /**
   * rAF entry (one loop): frame cap → render decision. Intentional skips (cap, hidden) are never perf samples.
   * Rates kept apart: camera sampling (tracking manager) · projection update (eye / geometry changed) ·
   * render FPS (this) · character animation (only while playing).
   */
  private scheduledFrame(now: number): void {
    const rafDt = now - this.lastRaf;
    this.lastRaf = now;
    if (rafDt > 0 && rafDt < 100) {
      this.rafWin.push(rafDt);
      if (this.rafWin.length > 120) this.rafWin.shift();
      // the display period = the shortest recent rAF interval (a 30 Hz platform cap raises it)
      this.perf.displayMs = Math.min(34, Math.max(1000 / 144, Math.min(...this.rafWin)));
    }
    this.notePhase(now);
    if (document.visibilityState === 'hidden') {
      this.loopStats.hiddenSkips++;
      this.gap = true;
      this.cap.reset();
      return;
    }
    const budget = this.frameBudgetMs;
    this.perf.budgetMs = budget;
    // frame cap (T1-A-R03): due-time schedule keeping the remainder; never a catch-up burst
    if (!this.cap.shouldRender(now, budget, this.perf.displayMs)) {
      this.loopStats.capSkips++;
      return;
    }
    this.frame(now, false);
  }

  /** one frame; `force` (tests, probes, external callers) always renders */
  private frame(now: number, force = true): void {
    const t0 = performance.now();
    const dtMs = now - this.lastT;
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000));
    // 1) ONE hinge snapshot for this frame → geometry (cheap path if only the angle moved)
    this.angle = this.hinge.current(now);
    const L = this.layoutCache.get(this.physCal, this.base, this.angle.angleDegrees, this.tracking.identity.role, this.calVersion);
    const geometryChanged = L !== this.layout;
    if (geometryChanged) {
      this.layout = L;
      for (const sc of Object.values(this.scenes)) sc.updateGeometry?.(L);
    }
    // 2) ONE eye snapshot for this frame
    const s = this.tracking.sample(now, this.layout);
    this.trackedEye = s.world;
    // diagnostic monocular viewpoint (Directive 04 WP-08): ∓IPD/2 along world X — an approximation
    // assuming the face is parallel to the display; normal viewing is the two-eye centre
    const off = this.viewpoint === 'centre' ? 0 : ((this.viewpoint === 'left' ? -1 : 1) * this.cal.ipdMm) / 2000;
    let w = off ? ([s.world[0] + off, s.world[1], s.world[2]] as typeof s.world) : s.world;
    // Directive 06-C STEP 4: the alignment target is drawn for a FIXED viewpoint (tracking keeps running and is recorded)
    if (this.eyeOverride) w = this.eyeOverride as typeof s.world;
    // a projection update = the eye really moved (≥ 0.05 mm) or the geometry changed; the same eye re-used is not one
    const eyeChanged = !this.eye || Math.hypot(this.eye[0] - w[0], this.eye[1] - w[1], this.eye[2] - w[2]) >= 5e-5;
    // T1-A-R08: filtered eye displacement since the previous evaluated frame (numbers only; no image / landmark)
    if (!force && this.prevSampledEye) {
      const p = this.prevSampledEye;
      this.telemetry.eyeMotion.add(this.tracking.mode === 'LIVE CAMERA' && !this.tracking.synthetic ? 'live' : this.tracking.mode === 'LIVE CAMERA' ? 'synthetic' : 'simulation', this.phase, Math.hypot(p[0] - w[0], p[1] - w[1], p[2] - w[2]) * 1000);
    }
    this.prevSampledEye = w;
    const dirty = this.dirty;
    this.dirty = false;
    // state B (paused show): nothing moves → nothing is drawn; parallax resumes on the next eye change
    const animating = this.playing || !!this.active.busy?.() || this.geometryViz.enabled;
    const draw = this.gate.decide(now, { force, animating, geometryChanged, dirty, eyeChanged });
    if (!force) this.telemetry.phases.evaluated(!draw);
    if (!draw) {
      if (!this.idleSince) this.idleSince = now;
      this.loopStats.idleSkips++;
      this.gap = true;
      this.telemetry.phases.gap();
      this.lastT = now;
      return;
    }
    if (this.idleSince) {
      this.loopStats.idleMs += now - this.idleSince;
      this.idleSince = 0;
    }
    this.lastT = now;
    if (eyeChanged) this.eye = w;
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
    // T1-1b: only an interval between two consecutive WANTED renders is a perf sample
    const sinceRender = now - this.lastRenderAt;
    const counted = !force && !this.gap && Number.isFinite(sinceRender);
    if (!force) {
      this.lastRenderAt = now;
      this.gap = false;
    }
    this.loopStats.renders++;
    this.loopStats.rendersWin.push(now);
    while (this.loopStats.rendersWin.length && now - this.loopStats.rendersWin[0] > 1000) this.loopStats.rendersWin.shift();
    const workMs = performance.now() - t0;
    this.perf.tick(now, sinceRender, counted, workMs);
    this.telemetry.phases.render(now, counted, workMs, geometryChanged || eyeChanged);
    // T1-A-R05: home draws its first frame, then the loop stops
    if (!force && this.lifecycle === 'home' && this.homeIdle) this.suspend();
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
    const mm = this.scale.mmPerCssPx;
    const up = this.layout.planes.find((p) => p.id === 'upper' || p.id === 'single');
    if (up) {
      const yFromBottom = cp.yMm >= 0 ? cp.yMm / mm : up.rect.h - 6 / mm;
      this.faceLight.setKeepOut(cp.plane === 'upper' ? this.cal.keepOut : 'none', up.rect.x + up.rect.w / 2 + cp.xMm / mm, up.rect.y + up.rect.h - yFromBottom, 8 / mm);
    }
  }

  diagnosticsSnapshot(): Record<string, unknown> {
    this.tracking.refreshRates(performance.now()); // T1-A-R04: no stale Hz in the tracking block either
    return {
      userAgent: navigator.userAgent,
      viewport: this.viewport,
      devicePixelRatio: window.devicePixelRatio,
      screen: { w: screen.width, h: screen.height },
      standalone: isStandalone(),
      posture: readPosture(),
      segments: readSegments(),
      layout: { mode: this.layout.mode, foldSource: this.layout.foldSource, foldYCss: this.layout.foldYCss },
      calibration: calibrationForExport(this.cal), // no persistent deviceId
      capabilities: this.capabilities,
      trackingMode: this.tracking.mode,
      tracking: { ...this.tracking.stats, rawCameraSpace: undefined, abStats: this.tracking.abStats, identity: { role: this.tracking.identity.role, identified: this.tracking.identity.identified }, framing: this.tracking.framing, camera: this.tracking.camera.settings ? { ...this.tracking.camera.settings, deviceId: undefined } : null, devices: this.tracking.camera.devices.map((d) => ({ label: d.label })) },
      hinge: { sample: this.angle, stats: this.hinge.stats(performance.now()), providers: this.hinge.availabilityTable() },
      offline: this.offline.state,
      quality: this.perf.current,
      thermal: this.thermalDiagnostics(),
    };
  }
}
