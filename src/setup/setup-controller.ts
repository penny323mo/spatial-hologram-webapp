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
import { mirrorFromRaw, rotationFromFace, type MirrorResult, type MotionSample, type Rotation } from './axis-calibration';
import { scoreEye } from './viewing-volume';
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
  /** raw (un-rotated) eye positions collected during the axis test (Reviewer B H-1) */
  private rawAxis: { phase: 'left' | 'right'; x: number; y: number; aspect: number }[] = [];
  private rotVotes: Rotation[] = [];
  // side inference
  side: { collecting: boolean; xs: number[]; until: number; inferred: 'left' | 'right' | 'unknown' } = { collecting: false, xs: [], until: 0, inferred: 'unknown' };
  private listeners = new Set<() => void>();
  /** most recent automatic side inference (used to detect a contradicting confirmation) */
  lastInferred: 'left' | 'right' | 'unknown' = 'unknown';
  /** panel the inference was made on — compared only on the same panel (Round-2 N1) */
  inferredPanel: 'upper' | 'lower' | null = null;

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
    this.rawAxis = [];
    this.emit();
  }

  startSideInference(ms = 1800): void {
    this.side = { collecting: true, xs: [], until: performance.now() + ms, inferred: 'unknown' };
    this.emit();
  }

  /** side the user picked AGAINST the automatic detection, awaiting one extra confirmation */
  pendingOpposite: 'left' | 'right' | null = null;

  confirmSide(sideAsSeenNow: 'left' | 'right', force = false): void {
    // picking the side opposite to a clear detection needs one explicit confirmation (Round-3 MEDIUM)
    if (!force && this.side.inferred !== 'unknown' && sideAsSeenNow !== this.side.inferred) {
      this.pendingOpposite = sideAsSeenNow;
      this.emit();
      return;
    }
    this.pendingOpposite = null;
    const app = this.app;
    // convert to "side when the camera half is UP"
    const panel = app.layout.cameraMount?.panel ?? 'upper';
    const up = panel === 'lower' ? (sideAsSeenNow === 'left' ? 'right' : 'left') : sideAsSeenNow;
    app.calibration.update({ cameraSideWhenUp: up });
    // a forced (explicitly re-confirmed) override wins; otherwise the detection is kept so a later
    // contradiction on the same panel is still caught (redoCamera() is the exit)
    if (force) this.lastInferred = 'unknown';
  }

  /** start the camera step over (axis + side) — the escape from any camera-position FAIL */
  redoCamera(): void {
    const app = this.app;
    // reset EVERY camera profile: whichever camera is used next must redo the axis test
    const cps = app.cal.cameraProfiles;
    const reset = (k: keyof typeof cps) => ({ ...cps[k], axisCalibrated: false, axisPanel: null });
    app.calibration.update({ cameraSideWhenUp: 'unknown', cameraProfiles: { inner: reset('inner'), outer: reset('outer'), other: reset('other') } });
    this.lastInferred = 'unknown';
    this.inferredPanel = null;
    this.axis = { phase: 'idle', until: 0, samples: [], result: null, rotation: null };
    this.side = { collecting: false, xs: [], until: 0, inferred: 'unknown' };
    this.go('camera');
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
        this.rawAxis.push({ phase: this.axis.phase, x: rf!.eyeMid.x, y: rf!.eyeMid.y, aspect: rf!.aspect });
        this.rotVotes.push(rotationFromFace(rf!.eyeMid, rf!.mouth, rf!.aspect));
      }
      if (now >= this.axis.until) {
        if (this.axis.phase === 'left') {
          this.axis.phase = 'right';
          this.axis.until = now + 2400;
        } else {
          const rot = majority(this.rotVotes);
          // mirror is decided in the frame given by the NEWLY voted rotation, never the stored one
          const res: MirrorResult = rot === null ? { mirrorX: null, travel: 0, confidence: 0, reason: 'face orientation unclear' } : mirrorFromRaw(this.rawAxis, rot);
          this.axis = { ...this.axis, phase: 'done', result: res, rotation: rot };
          const role = t.identity.role;
          const patch: Record<string, unknown> = {};
          if (rot !== null) patch.rotation = rot;
          if (res.mirrorX !== null) {
            patch.mirrorX = res.mirrorX;
            patch.axisCalibrated = true;
            patch.axisPanel = app.layout.cameraMount?.panel ?? 'upper';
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
        // a centred viewer appears ≈ |lens x| off-centre; only suggest when the offset is clearly that big
        const lensX = Math.abs(app.layout.viewportM.w / 2 - app.cal.cameraEdgeInsetMm / 1000);
        this.side = { ...this.side, collecting: false, inferred: this.side.xs.length >= 8 ? inferSideFromFace(m, Math.max(0.02, lensX * 0.6)) : 'unknown' };
        this.lastInferred = this.side.inferred;
        this.inferredPanel = app.layout.cameraMount?.panel ?? null;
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
    if (ang && (ang.source === 'DIRECT_SENSOR_READING' || ang.source === 'ESTIMATED_ANGLE') && ang.isStale) {
      hinge = { status: 'ADJUST', instruction: '角度感應暫時冇更新，請保持手機穩定' }; // stale never passes (Round-2 N2)
    } else if (ang && (ang.source === 'DIRECT_SENSOR_READING' || ang.source === 'ESTIMATED_ANGLE')) {
      const d = ang.angleDegrees - rec;
      if (Math.abs(d) <= 6) hinge = { status: ang.source === 'DIRECT_SENSOR_READING' ? 'PASS' : 'UNVERIFIED' };
      else hinge = { status: 'ADJUST', instruction: d < 0 ? '請將手機再打開少少' : '請將手機稍微合埋少少' };
    } else if (!ang || ang.source === 'UNAVAILABLE' || ang.source === 'FIXED_ANGLE') hinge = { status: 'FAIL', instruction: '請確認手機摺疊角度' }; // ASSUMED never passes (Reviewer C L-8)
    const dual = L.mode === 'dual';
    const cp = app.cal.cameraProfiles[t.identity.role];
    const mount = L.cameraMount;
    // confirmed side contradicted by the automatic inference (as seen now) → FAIL (Reviewer B M-3)
    const contradicted = dual && mount?.sideConfirmed && this.lastInferred !== 'unknown' && this.inferredPanel === mount.panel && mount.side !== this.lastInferred;
    const axisStale = live && cp.axisCalibrated && cp.axisPanel !== null && mount && cp.axisPanel !== mount.panel; // B M-2
    const cameraPosition: CheckStatus = !dual ? 'UNVERIFIED' : contradicted || axisStale ? 'FAIL' : cp.mount === 'custom' ? 'UNVERIFIED' : mount?.sideConfirmed ? 'UNVERIFIED' : 'FAIL';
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
      scaleTrusted: cp.distanceCalibrated,
      orientation: dual && innerWidth > innerHeight ? 'FAIL' : 'PASS',
      geometry: dual && this.app.cal.deviceProfile === 'iphone-duo-inner' && Math.abs(innerWidth - 669) > 8 && innerWidth < innerHeight ? 'ADJUST' : 'PASS',
      visibility: eyeRel && v ? (scoreEye(L, app.eye, { points: (app.scenes.proof as ProofScene).proofPoints, topIndex: 2 }, cp.hfovDeg, 4 / 3, L.stageAnchor).crosses ? 'PASS' : 'ADJUST') : 'UNAVAILABLE',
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
