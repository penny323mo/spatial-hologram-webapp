/**
 * 「匯出空間診斷報告」 — one-tap report for remote engineering (Directive 02 §14).
 * Numbers only. NEVER includes camera images/video, raw face landmarks, biometric templates or
 * persistent hardware identifiers (deviceIds). Saved locally; the Owner decides whether to share.
 */
import type { App } from '../app';
import { generalizedPerspective, projectToScreenUV } from '../core/math/kooima';
import { isStandalone, readPosture, readSegments } from '../device/capabilities';
import type { SetupController } from '../setup/setup-controller';
import type { ProofScene } from '../scenes/proof-scene';

declare const __BUILD_SHA__: string;
declare const __BUILD_TIME__: string;
export const BUILD_SHA = typeof __BUILD_SHA__ === 'string' ? __BUILD_SHA__ : 'dev';
export const BUILD_TIME = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : 'dev';

interface RecSample {
  t: number;
  eye: number[];
  hingeDeg: number;
  hingeSource: string;
  confidence: number;
  trackingHz: number;
  fps: number;
  status: string;
  instruction: string | null;
}

export class SpatialRecorder {
  samples: RecSample[] = [];
  private until = 0;
  private last = 0;
  /** D07 R35: where `samples` came from — a new recording in the show, the history of the last show, or nothing */
  source: 'live' | 'last-show' | 'none' = 'live';
  note: string | null = null;
  ageS: number | null = null;
  /** D07 R35: rolling history of the last HISTORY_S seconds of SHOW frames (numbers only; on frames already drawn) */
  static readonly HISTORY_S = 30;
  private history: RecSample[] = [];
  private lastHist = 0;
  /** D07 R42: the history belongs to ONE show — Home / welcome ends it, the next show frame starts a new session
   *  (pause, sheets and the background keep step 'show' → the same session) */
  session = 0;
  private ended = false;
  /** D07 R42 (§12.7): the started show (setup.showSession) the history belongs to — a new 開始展示 = a new session */
  private showOf = -1;
  endShow(): void {
    if (this.history.length) this.ended = true;
  }
  get active(): boolean {
    return performance.now() < this.until;
  }
  start(seconds = 10): void {
    this.samples = [];
    this.source = 'live';
    this.note = null;
    this.ageS = null;
    this.until = performance.now() + seconds * 1000;
  }
  /** Home (no frames): the report uses the last show's history at once — the camera is never started for it */
  useHistory(): void {
    this.until = 0;
    this.samples = this.history.slice();
    const last = this.samples[this.samples.length - 1];
    this.source = last ? 'last-show' : 'none';
    this.ageS = last ? +(performance.now() / 1000 - last.t).toFixed(1) : null;
    this.note = last ? null : NO_HISTORY_NOTE;
  }
  private sample(app: App, setup: SetupController, now: number): RecSample {
    const st = app.tracking.stats;
    return {
      t: +(now / 1000).toFixed(2),
      eye: app.eye.map((v) => +v.toFixed(4)),
      hingeDeg: +(app.angle?.angleDegrees ?? NaN).toFixed(2),
      hingeSource: app.angle?.source ?? 'UNAVAILABLE',
      confidence: +st.confidence.toFixed(2),
      trackingHz: st.hz,
      fps: app.perf.fps,
      status: st.status,
      instruction: setup.state?.instruction ?? null,
    };
  }
  tick(app: App, setup: SetupController): void {
    const now = performance.now();
    if (setup.step === 'home' || setup.step === 'welcome') this.endShow();
    if (setup.step === 'show' && now - this.lastHist >= 100) {
      this.lastHist = now;
      const show = (setup as { showSession?: number }).showSession ?? 0;
      if (this.ended || this.session === 0 || show !== this.showOf) {
        this.history = [];
        this.session++;
        this.ended = false;
        this.showOf = show;
      }
      this.history.push(this.sample(app, setup, now));
      const from = now / 1000 - SpatialRecorder.HISTORY_S;
      while (this.history.length && (this.history[0].t < from || this.history.length > SpatialRecorder.HISTORY_S * 10)) this.history.shift();
    }
    if (now > this.until || now - this.last < 100) return;
    this.last = now;
    this.samples.push(this.sample(app, setup, now));
  }
}
export const NO_HISTORY_NOTE = '冇最近展示嘅數據：請喺展示入面撳「更多 → 匯出診斷報告」錄製 10 秒。';

const r4 = (v: number) => +v.toFixed(4);
const v3 = (v: readonly number[]) => v.map(r4);

export function buildSpatialReport(app: App, setup: SetupController, rec: SpatialRecorder): Record<string, unknown> {
  const L = app.layout;
  const cal = app.cal;
  const t = app.tracking;
  const cs = t.camera.settings;
  const proof = app.scenes.proof as ProofScene;
  const gl = app.renderer.renderer.getContext();
  let glError = 0;
  try {
    glError = gl.getError();
  } catch {
    glError = -1;
  }
  const anchors = proof.proofPoints.map((p, i) => ({
    name: ['feet', 'middle', 'top'][i] ?? `p${i}`,
    world: v3(p),
    projected: L.planes.map((pl) => {
      const r = generalizedPerspective(pl.plane, app.eye, 0.003, 30);
      const uv = projectToScreenUV(r, p);
      return { plane: pl.id, uv: uv.map(r4), insideDisplay: uv[0] >= 0 && uv[0] <= 1 && uv[1] >= 0 && uv[1] <= 1, eyeToPlaneM: r4(r.eyeDistance) };
    }),
  }));
  const matrices = Object.fromEntries([...app.renderer.cameras.entries()].map(([id, c]) => [id, { projection: c.projectionMatrix.elements.map(r4), view: c.matrixWorldInverse.elements.map(r4) }]));
  const st = t.stats;
  const cp = cal.cameraProfiles[t.identity.role];
  return {
    report: 'spatial-hologram diagnostic report',
    privacy: 'numbers only — no images, no face landmarks, no persistent device identifiers',
    build: {
      sha: BUILD_SHA,
      time: BUILD_TIME,
      appVersion: '2.1.0-directive-04',
      serviceWorker: { state: app.offline.state.kind, precacheVersion: 'version' in app.offline.state ? app.offline.state.version : null, controlled: typeof navigator !== 'undefined' && !!navigator.serviceWorker?.controller },
    },
    setup: { step: setup.step, setupComplete: cal.setupComplete, activeScene: app.active.id },
    generatedAt: new Date().toISOString(),
    device: {
      profile: cal.deviceProfile,
      confirmedByUser: cal.deviceConfirmed,
      recognition: setup.recognition,
      screen: { w: screen.width, h: screen.height },
      viewport: { w: innerWidth, h: innerHeight },
      visualViewport: window.visualViewport ? { w: visualViewport!.width, h: visualViewport!.height, offsetTop: visualViewport!.offsetTop, offsetLeft: visualViewport!.offsetLeft, scale: visualViewport!.scale } : null,
      dpr: devicePixelRatio,
      orientation: (() => {
        try {
          return screen.orientation?.type ?? null;
        } catch {
          return null;
        }
      })(),
      standalone: isStandalone(),
      posture: readPosture(),
      segments: readSegments(),
    },
    display: {
      mode: L.mode,
      mmPerCssPx: app.scale.mmPerCssPx,
      // Directive 04 WP-03: resolved physical scale with provenance (never screen.width)
      scale: { source: app.scale.source, status: app.scale.status, reason: app.scale.reason, warnings: app.scale.warnings, layoutCss: { w: app.scale.layoutW, h: app.scale.layoutH }, panelCss: { w: r4(app.scale.panelCssW), h: r4(app.scale.panelCssH) }, viewportMm: { w: r4(app.scale.viewportMm.w), h: r4(app.scale.viewportMm.h) }, mode: cal.scaleMode, fullPanelConfirmed: cal.fullPanelConfirmed, rulerMmPerCssPx: cal.rulerMmPerCssPx },
      clientViewport: { w: document.documentElement.clientWidth, h: document.documentElement.clientHeight },
      viewportPhysicalM: L.viewportM,
      foldSource: L.foldSource,
      foldYCss: L.foldYCss,
      bendRadiusMm: cal.bendRadiusMm,
      bendBand: L.bendBand,
      planes: L.planes.map((p) => ({ id: p.id, rectCss: p.rect, pa: v3(p.plane.pa), pb: v3(p.plane.pb), pc: v3(p.plane.pc) })),
      stageAnchor: v3(L.stageAnchor),
    },
    hinge: { angleDeg: app.angle?.angleDegrees, source: app.angle?.source, provider: app.angle?.provider, confidence: app.angle?.confidence, stale: app.angle?.isStale, recommendedDeg: setup.recommendedAngle, recommendationTable: setup.angleTable },
    camera: {
      role: t.identity.role,
      identified: t.identity.identified,
      mount: L.cameraMount,
      side: { chosen: cal.cameraSideWhenUp, effective: L.cameraMount?.side ?? null, confirmed: L.cameraMount?.sideConfirmed ?? false, panel: L.cameraMount?.panel ?? null, lensXmm: L.cameraMount ? r4(L.cameraMount.xM * 1000) : null, uncertaintyMm: L.cameraMount ? r4(L.cameraMount.xUncertaintyM * 1000) : null },
      edgeInsetMm: cal.cameraEdgeInsetMm,
      // Directive 04 WP-01: screen-centre baseline (bounded lateral correction; never forces raw → centre)
      centre: {
        calibrated: cp.centreCalibrated,
        residualMm: cp.centreResidualMm,
        xCorrectionMm: cp.xCorrectionMm,
        phase: setup.centre ? { state: setup.centre.state, reason: setup.centre.reason, frames: setup.centre.result?.frames ?? null, spreadXmm: setup.centre.result?.spreadXmm ?? null, suggestedSide: setup.centre.result?.suggestedSide ?? null, staleSamplesRejected: setup.centre.stale } : null,
      },
      directionCheck: setup.direction ? { originWorldX: r4(setup.direction.origin), epoch: setup.direction.epoch, explored: setup.direction.explored } : null,
      video: { frame: st.frame, uprightAspect: r4(t.uprightAspect()) },
      mountMode: cp.mount,
      positionWorld: v3(L.camera.position),
      axes: { right: v3(L.camera.right), up: v3(L.camera.up), out: v3(L.camera.out) },
      rotation: cp.rotation,
      mirrorX: cp.mirrorX,
      axisCalibrated: cp.axisCalibrated,
      axisMethodVersion: cp.axisVersion,
      directionConfirmed: cp.directionConfirmed,
      directionReportedReversed: setup.reversedReports,
      axisCalibrator: setup.axisStatus ? { state: setup.axisStatus.state, failure: setup.axisStatus.failure, confidence: setup.axisStatus.result?.confidence ?? null, travel: setup.axisStatus.result?.travel ?? null, centreDrift: setup.axisStatus.result?.centreDrift ?? null, duplicateFramesDropped: setup.calibrator.duplicates } : null,
      fromFoldMm: cal.cameraFromFoldMm,
      fromFoldSource: cal.cameraFoldAligned ? 'USER_ALIGNED (straight-line step)' : 'ESTIMATED (model, ±25 mm)',
      hfovDeg: cp.hfovDeg,
      depthScale: cp.depthScale,
      calibrated: cp.calibrated,
      actual: cs ? { width: cs.width, height: cs.height, frameRate: cs.frameRate, facingMode: cs.facingMode, capabilityKeys: cs.capabilityKeys } : null,
      captureFps: st.captureFps,
      framing: t.framing.verdict,
    },
    tracking: {
      mode: t.mode,
      status: st.status,
      eyeWorld: v3(app.eye),
      // raw (unfiltered, this frame) vs filtered/corrected eye — no landmarks, no images
      rawEye: t.rawWorld ? { world: v3(t.rawWorld.world), camera: v3(t.rawWorld.camera), epoch: t.rawWorld.epoch } : null,
      mappingEpoch: t.epoch,
      invalidations: t.invalidations.slice(-10),
      synthetic: t.synthetic,
      viewpoint: app.viewpoint,
      eyeFromStageM: r4(Math.hypot(app.eye[0] - L.stageAnchor[0], app.eye[1] - L.stageAnchor[1], app.eye[2] - L.stageAnchor[2])),
      confidence: st.confidence,
      hz: st.hz,
      inferenceMs: st.inferenceMs,
      softwareLatencyMs: st.latencyMs,
      timestampSource: st.captureTimeSource,
      detectionRate: st.detectionRate,
      lossCount: st.lossCount,
      lowLight: st.lowLight,
    },
    projection: { matrices, anchors, clipping: anchors.map((a) => ({ name: a.name, visibleOn: a.projected.filter((p) => p.insideDisplay).map((p) => p.plane) })) },
    readiness: setup.state ? { ready: setup.state.ready, kind: setup.state.kind, instruction: setup.state.instruction, checks: setup.state.checks.map((c) => ({ id: c.id, status: c.status })), failed: setup.state.checks.filter((c) => c.status === 'FAIL' || c.status === 'ADJUST').map((c) => c.id) } : null,
    stage: { hero: proof.hero, backdrop: proof.backdrop, characterShown: proof.showingCharacter, stageStyle: proof.stageStyle, shadows: proof.shadowsOn, depthRefs: proof.depthRefsOn, depthTest: app.active.id === 'depth' ? (app.active as ProofScene).depthTest : null },
    positionScore: setup.positionScore,
    viewingVolume: setup.volume ? { distance: setup.volume.distance, height: setup.volume.height, lateral: setup.volume.lateral, bestEye: v3(setup.volume.best.eye), bestScore: setup.volume.best.score } : null,
    performance: { fps: app.perf.fps, frameMs: app.perf.frameMs, quality: app.perf.current.level, contextLosses: app.renderer.contextLossCount, webglError: glError, thermal: app.thermalDiagnostics() },
    recording: rec.samples,
    recordingSource: rec.source,
    recordingSession: rec.source === 'none' ? null : rec.session, // D07 R42: the show the history belongs to
    recordingAgeS: rec.ageS,
    recordingNote: rec.note,
  };
}

export function downloadReport(report: Record<string, unknown>): void {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `spatial-report-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
