/**
 * Application orchestrator. Wires the independent engines together; contains no projection
 * math, no tracking math and no DOM layout of its own (see ui/*).
 */
import * as THREE from 'three';
import { CalibrationStore, guessProfile, type Calibration } from './calibration/calibration';
import { Character } from './character/character';
import { computeLayout, estimateFoldY, type SpatialLayout } from './core/geometry/layout';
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
    const segs = readSegments();
    const profile = guessProfile({
      hasSegmentsApi: segs.length > 0,
      segmentsCount: segs.length,
      touch: navigator.maxTouchPoints > 0,
      screenShort: Math.min(screen.width, screen.height),
      screenLong: Math.max(screen.width, screen.height),
    });
    this.calibration = new CalibrationStore(profile);
    this.renderer = new DualPlaneRenderer(container);
    this.tracking = new TrackingManager(() => this.calibration.value, () => this.layout);
    this.scenes = {
      lab: new GeometryLab(),
      dancer: new DancerScene(this.character),
      companion: new CompanionScene(this.character),
    };
    this.active = this.scenes.lab;
    this.scene.background = new THREE.Color(0x02030a);
    // NOTE: no THREE.Fog — three.js fog uses view-space z, which differs between the two
    // off-axis cameras and creates a visible seam at the fold (see DECISIONS.md D-011).

    this.calibration.onChange(() => this.relayout());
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
      this.emit('posture');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.lastT = performance.now();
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
    this.resize();
    this.setScene('lab');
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
    const { w, h } = this.viewport;
    this.layout = computeLayout(this.cal, {
      viewportW: w,
      viewportH: h,
      segments: readSegments(),
      estimatedFoldY: estimateFoldY(h, screen.height, isStandalone()),
    });
    const ctx = this.ctx();
    for (const s of Object.values(this.scenes)) s.relayout(ctx);
    document.documentElement.style.setProperty('--fold-y', this.layout.foldYCss !== null ? `${this.layout.foldYCss}px` : '0px');
    document.documentElement.dataset.mode = this.layout.mode;
    this.emit('layout');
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
    next.activate?.();
    next.relayout(this.ctx());
    if ((id === 'dancer' || id === 'companion') && this.characterState === 'idle') void this.loadCharacter(DEFAULT_CHARACTER.url, DEFAULT_CHARACTER.label);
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
    const s = this.tracking.sample(now, this.layout);
    this.eye = s.world;
    const ctx = this.ctx();
    if (this.playing) this.sceneTime += dt;
    this.active.update(this.playing ? dt : 0, this.sceneTime, ctx);
    const scn = this.active;
    this.renderer.render(this.scene, this.layout, this.eye, this.viewport.h, {
      prePass: scn.prePass ? (r, cam, id) => scn.prePass!(r, this.scene, cam, id) : undefined,
    });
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
      calibration: this.cal,
      capabilities: this.capabilities,
      trackingMode: this.tracking.mode,
      offline: this.offline.state,
      quality: this.perf.current,
    };
  }
}
