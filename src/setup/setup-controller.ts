/**
 * Spatial Setup Assistant — logic (no DOM). Drives the consumer flow:
 *   device → placement → hinge → camera (auto axis + one-tap side) → viewing position → READY → show
 * Everything that can be derived automatically is; the user confirms only what the web cannot know.
 */
import type { App } from '../app';
import { inferSideFromFace } from '../core/geometry/camera-mount';
import { computeLayout } from '../core/geometry/layout';
import { generalizedPerspective } from '../core/math/kooima';
import { readPosture, readSegments, isStandalone } from '../device/capabilities';
import { readSignals, recognizeDevice, type Recognition } from '../device/device-recognition';
import { ProofScene } from '../scenes/proof-scene';
import { DEVICE_PROFILES } from '../calibration/calibration';
import { DUO_MODEL } from '../device/duo-model';
import { mirrorFromMotion, rotationFromFace, type MirrorResult, type MotionSample, type Rotation } from './axis-calibration';
import { ReadinessEngine, type CheckStatus, type GuidanceInput, type ReadinessState } from './readiness';
import { computeViewingVolume, recommendHingeAngle, type ViewingVolume } from './viewing-volume';

export type SetupStep = 'home' | 'device' | 'placement' | 'hinge' | 'camera' | 'position' | 'show';

export class SetupController {
  step: SetupStep = 'home';
  recognition: Recognition;
  recommendedAngle = 110;
  angleTable: { angle: number; goodCount: number; best: number }[] = [];
  volume: ViewingVolume | null = null;
  readonly readiness = new ReadinessEngine();
  state: ReadinessState | null = null;
  private volumeKey = '';
  private lastEval = 0;
  // axis calibration
  axis: { phase: 'idle' | 'left' | 'right' | 'done'; until: number; samples: MotionSample[]; result: MirrorResult | null; rotation: Rotation | null } = { phase: 'idle', until: 0, samples: [], result: null, rotation: null };
  private rotVotes: Rotation[] = [];
  // side inference
  side: { collecting: boolean; xs: number[]; until: number; inferred: 'left' | 'right' | 'unknown' } = { collecting: false, xs: [], until: 0, inferred: 'unknown' };
  private listeners = new Set<() => void>();

  constructor(private app: App) {
    this.recognition = recognizeDevice(readSignals(readSegments().length, readPosture(), isStandalone()));
  }

  onChange(cb: () => void): void {
    this.listeners.add(cb);
  }
  emit(): void {
    this.listeners.forEach((l) => l());
  }

  go(step: SetupStep): void {
    this.step = step;
    if (step === 'position') this.readiness.reset();
    this.emit();
  }

  /** device confirmed by the user (or auto with high confidence) */
  confirmDevice(isDuo: boolean): void {
    const app = this.app;
    if (isDuo) {
      const wasDuo = app.cal.deviceProfile === 'iphone-duo-inner';
      // user-confirmed Duo → dual plane is FORCED (never a silent single-plane fallback, RC-01)
      app.calibration.update({
        deviceProfile: 'iphone-duo-inner', displayMode: 'dual', deviceConfirmed: true,
        ...(wasDuo ? {} : { mmPerCssPx: DUO_MODEL.mmPerCssPx.value, bendRadiusMm: DUO_MODEL.bendRadiusMm.value, cameraEdgeInsetMm: DUO_MODEL.cameraEdgeInsetMm.value, cameraFromFoldMm: DUO_MODEL.cameraFromFoldMm.value }),
      });
    } else {
      const id = this.recognition.device === 'desktop' ? 'desktop' : this.recognition.device === 'tablet' ? 'tablet' : 'generic-phone';
      app.calibration.update({ deviceConfirmed: true, displayMode: 'single', deviceProfile: id, mmPerCssPx: DEVICE_PROFILES[id].mmPerCssPx, bendRadiusMm: 0 });
    }
  }

  /** placement step: remember the orientation in which the camera half is UP */
  confirmPlacement(): void {
    let o: string | null = null;
    try {
      o = screen.orientation?.type ?? null;
    } catch {
      o = null;
    }
    this.app.calibration.update({ cameraRefOrientation: o, cameraPanelMode: 'auto' });
  }

  computeRecommendations(): void {
    const app = this.app;
    const proof = app.scenes.proof as ProofScene;
    const base = app.baseInput();
    const obj = (L: ReturnType<typeof computeLayout>) => {
      const s = L.stageAnchor;
      const top = (proof.proofPoints[2]?.[1] ?? 0.07) - (proof.proofPoints[0]?.[1] ?? 0);
      return { points: [s, [s[0], s[1] + top / 2, s[2]] as [number, number, number], [s[0], s[1] + top, s[2]] as [number, number, number]], topIndex: 2 };
    };
    const hfov = app.cal.cameraProfiles[app.tracking.identity.role].hfovDeg;
    const r = recommendHingeAngle((a) => computeLayout({ ...app.cal, displayMode: 'dual' }, { ...base, hingeAngleDeg: a, cameraRole: app.tracking.identity.role }), obj, hfov);
    this.recommendedAngle = r.angle;
    this.angleTable = r.table;
  }

  private updateVolume(): void {
    const app = this.app;
    const L = app.layout;
    const key = `${L.hingeAngleDeg.toFixed(1)}|${L.camera.position.map((v) => v.toFixed(4)).join(',')}|${L.mode}|${app.cal.cameraProfiles[app.tracking.identity.role].hfovDeg}`;
    if (key === this.volumeKey && this.volume) return;
    this.volumeKey = key;
    const proof = app.scenes.proof as ProofScene;
    const pts = proof.proofPoints.length ? proof.proofPoints : [L.stageAnchor];
    this.volume = computeViewingVolume(L, { points: pts, topIndex: pts.length - 1 }, app.cal.cameraProfiles[app.tracking.identity.role].hfovDeg);
  }

  // ---- automatic axis calibration ---------------------------------------------------------
  startAxisTest(): void {
    this.axis = { phase: 'left', until: performance.now() + 2400, samples: [], result: null, rotation: null };
    this.rotVotes = [];
    this.emit();
  }

  startSideInference(ms = 1800): void {
    this.side = { collecting: true, xs: [], until: performance.now() + ms, inferred: 'unknown' };
    this.emit();
  }

  confirmSide(sideAsSeenNow: 'left' | 'right'): void {
    const app = this.app;
    // convert to "side when the camera half is UP"
    const panel = app.layout.cameraMount?.panel ?? 'upper';
    const up = panel === 'lower' ? (sideAsSeenNow === 'left' ? 'right' : 'left') : sideAsSeenNow;
    app.calibration.update({ cameraSideWhenUp: up });
  }

  // ---- per-frame --------------------------------------------------------------------------
  tick(now: number): void {
    const app = this.app;
    const t = app.tracking;
    const rf = t.rawFace;
    const fresh = rf && now - rf.t < 300;
    // axis test
    if (this.axis.phase === 'left' || this.axis.phase === 'right') {
      if (fresh) {
        this.axis.samples.push({ phase: this.axis.phase, cx: rf!.uprightCx });
        this.rotVotes.push(rotationFromFace(rf!.eyeMid, rf!.mouth, rf!.aspect));
      }
      if (now >= this.axis.until) {
        if (this.axis.phase === 'left') {
          this.axis.phase = 'right';
          this.axis.until = now + 2400;
        } else {
          const res = mirrorFromMotion(this.axis.samples);
          const rot = majority(this.rotVotes);
          this.axis = { ...this.axis, phase: 'done', result: res, rotation: rot };
          const role = t.identity.role;
          const patch: Record<string, unknown> = {};
          if (rot !== null) patch.rotation = rot;
          if (res.mirrorX !== null) {
            patch.mirrorX = res.mirrorX;
            patch.axisCalibrated = true;
          }
          if (Object.keys(patch).length) app.calibration.updateCamera(role, patch as never, false);
        }
        this.emit();
      }
    }
    // side inference (viewer sits centred)
    if (this.side.collecting) {
      const raw = t.stats.rawCameraSpace;
      if (fresh && raw && t.stats.status === 'tracking') this.side.xs.push(raw[0]);
      if (now >= this.side.until) {
        const m = this.side.xs.length ? this.side.xs.reduce((a, b) => a + b, 0) / this.side.xs.length : 0;
        this.side = { ...this.side, collecting: false, inferred: this.side.xs.length >= 8 ? inferSideFromFace(m) : 'unknown' };
        this.emit();
      }
    }
    if (this.step !== 'position' && this.step !== 'show') return;
    if (now - this.lastEval < 100) return;
    this.lastEval = now;
    this.updateVolume();
    this.state = this.readiness.evaluate(now, this.guidanceInput());
    if (this.step === 'position' && this.state.ready) {
      app.calibration.update({ setupComplete: true });
      this.go('show');
    }
    this.emit();
  }

  guidanceInput(): GuidanceInput {
    const app = this.app;
    const t = app.tracking;
    const st = t.stats;
    const live = t.mode === 'LIVE CAMERA';
    const L = app.layout;
    const v = this.volume;
    const ang = app.angle;
    const rec = this.recommendedAngle;
    let hinge: { status: CheckStatus; instruction?: string } = { status: 'UNVERIFIED' };
    if (ang && (ang.source === 'DIRECT_SENSOR_READING' || ang.source === 'ESTIMATED_ANGLE') && !ang.isStale) {
      const d = ang.angleDegrees - rec;
      if (Math.abs(d) <= 6) hinge = { status: ang.source === 'DIRECT_SENSOR_READING' ? 'PASS' : 'UNVERIFIED' };
      else hinge = { status: 'ADJUST', instruction: d < 0 ? '請將手機再打開少少' : '請將手機稍微合埋少少' };
    } else if (!ang || ang.source === 'UNAVAILABLE') hinge = { status: 'FAIL', instruction: '請確認手機摺疊角度' };
    const dual = L.mode === 'dual';
    const cp = app.cal.cameraProfiles[t.identity.role];
    const mount = L.cameraMount;
    const cameraPosition: CheckStatus = !dual ? 'UNVERIFIED' : cp.mount === 'custom' ? 'UNVERIFIED' : mount?.sideConfirmed ? 'UNVERIFIED' : 'FAIL';
    const cameraIdentity: CheckStatus = !live ? 'UNAVAILABLE' : t.identity.identified ? (t.identity.role === 'inner' ? 'PASS' : 'UNVERIFIED') : 'UNVERIFIED';
    const device: CheckStatus = app.cal.deviceConfirmed ? (this.recognition.confidence >= 0.9 ? 'PASS' : 'UNVERIFIED') : 'FAIL';
    const eyeRel = live && st.status === 'tracking' ? ([app.eye[0] - L.stageAnchor[0], app.eye[1] - L.stageAnchor[1], app.eye[2] - L.stageAnchor[2]] as [number, number, number]) : null;
    const projectionValid = L.planes.every((p) => generalizedPerspective(p.plane, app.eye, 0.003, 30).eyeDistance > 0.05);
    return {
      faceTracked: live && st.status === 'tracking',
      trackingConfidence: st.confidence,
      eyeRel,
      distance: v && Number.isFinite(v.distance[0]) ? v.distance : [0.3, 0.5],
      height: v && Number.isFinite(v.height[0]) ? v.height : [0.1, 0.35],
      lateral: v && Number.isFinite(v.lateral[0]) ? [Math.min(-0.03, v.lateral[0]), Math.max(0.03, v.lateral[1])] : [-0.05, 0.05],
      scaleTrusted: cp.calibrated,
      lowLight: live && st.lowLight,
      hinge,
      device,
      cameraPosition,
      cameraIdentity,
      projectionValid,
      fps: app.perf.fps,
    };
  }
}

function majority<T>(xs: T[]): T | null {
  if (!xs.length) return null;
  const m = new Map<T, number>();
  xs.forEach((x) => m.set(x, (m.get(x) ?? 0) + 1));
  const [best, n] = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
  return n / xs.length >= 0.7 ? best : null;
}
