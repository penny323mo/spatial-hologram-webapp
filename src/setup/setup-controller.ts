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
import { AXIS_CAL_VERSION, type Calibration, type CameraProfile } from '../calibration/calibration';
import { AxisCalibrator, type CalStatus } from './axis-calibrator';
import { CentreBaseline } from './centre-baseline';
import { DirectionCheck, originAfterCorrection } from './direction-check';
import { mappingKey } from '../app';
import { GOOD_SCORE, scoreEye } from './viewing-volume';
import { ReadinessEngine, type CheckStatus, type GuidanceInput, type ReadinessState } from './readiness';
import { computeViewingVolume, recommendHingeAngle, type ViewingVolume } from './viewing-volume';
import { afterReady, type Purpose } from './flow';
import { loadPerceptual, perceptualKey, perceptualStatus, savePerceptual } from './perceptual';
import { bindingHolds, bindProfile, centreFit, enumerationKey, profileApplies, type CamBinding, type CameraMatch, type CentreFit } from '../calibration/availability';
import { calibrationSummary, GEOMETRY_TOL_M, geometryDriftM, HINGE_STEP_FOR_ANSWER, HOLD_NOTE, HINGE_TRIM_MAX, migrateVisualRecord, moveCheck, MOVE_WARN, RECORDED_FLASH_MS, REFUSAL_FLASH_MS, reviewPlan, sightBreak, sightGeometry, SightHolds, sightPlane, SightSampler, sightSampleOf, sightStatus, sightTargetFor, solveVisual, STUCK_MS, trueFrom, VALIDATE_TOL_M, B_MAX_M, writeVisual, type MoveCheck, type MoveRef, type ReviewPlan, type SightDecision, type SightGeometry, type SightObs, type SightRefusal, type SightStatusKind, type SightTake, type SightTarget, type VisualSolve } from './visual-calibration';
import { BUILD_SHA } from '../diagnostics/spatial-report';

/** Directive 06: welcome (first launch), done (校準完成) and builder (content builder) join the steps */
export type SetupStep = 'welcome' | 'home' | 'device' | 'placement' | 'side' | 'scale' | 'hinge' | 'crease' | 'camera' | 'vcal' | 'plane' | 'position' | 'done' | 'builder' | 'show';

export const VCAL_KEY = 'spatial-hologram.visual-calibration';
/** D08 review 1 B: the last run's allow-listed calibration summary (R36), for 設定 → 匯出校準摘要 after 取消 / a reload */
export const VCAL_SUMMARY_KEY = 'spatial-hologram.visual-calibration-summary';
/** STEP 2 rounds: candidate spacing (mm) of the combined lateral offset (spec §C4, from the §C9 study) */
export const VCAL_SPACING_MM = [6, 3, 1.5];
export type VcalStage = 'natural' | 'lines' | 'ground' | 'sight-centre' | 'sight-left' | 'sight-right' | 'review';
export type SightSide = 'centre' | 'left' | 'right';
export interface VcalState {
  stage: VcalStage;
  /** STEP 2: false = the automatic value is shown with one question (R23); true = the A / B / C rounds */
  compare: boolean;
  round: number;
  cands: number[];
  showing: 0 | 1 | 2;
  history: number[];
  autoX: number;
  /** STEP 3: the hinge angle in use when the run started, the trim of the answers so far, and the setting 重試 gives back */
  hingeBase: number;
  hingeTrim: number;
  hingeBefore: Pick<Calibration, 'hingeAngleDeg' | 'manualAngleSet' | 'hingeMode'>;
  groundRounds: number;
  /** STEP 4 fit alignments (left, right) and the held-out centre check (§C11 R19) */
  obs: (SightObs & { side: 'left' | 'right' })[];
  check: SightObs | null;
  records: { side: SightSide; role: 'check' | 'fit'; at: number; raw: { eyeMid: { x: number; y: number }; ipd: number } | null; filtered: number[]; expected: { nominal: number[]; x: number; zFront: number; zBack: number }; truthX: number; residualMm: number; hold?: { frames: number; spreadMm: number; spanMs?: number; keptAgeMs?: number; source?: 'live' | 'kept'; sampleAgeMs?: number; captureToArrivalMs?: number; firstT?: number; lastT?: number; lastSeenAt?: number; confirmAt?: number }; session?: VcalBinding & { epoch: number }; moveRatio?: number; move?: { movedMm: number; expectedMm: number } }[];
  confidence: { lines: string; ground: string; sight: string };
  /** a valid calibration was stored when this run started (R20 / R21: it is what a failure / cancel keeps) */
  hadValid: boolean;
  /** the user chose 用估算值繼續 (first use only) */
  estimated: boolean;
  solve: VisualSolve | null;
  note: string;
  since: number;
  /** §C12 R26: the camera session the run belongs to (bound at STEP 1 → 2, camera live) */
  bind: VcalBinding | null;
  /** §C12 R26: the tracking epoch + projection geometry the STEP 4 samples belong to (bound at the centre target) */
  sightBind: { epoch: number; geo: SightGeometry; layout: object } | null;
  /** why STEP 4 samples were dropped during this run (diagnostics) */
  resets: string[];
  /** D08 §2.5 (R55): the targets a partial retry measures again (null = the normal centre → left → right order) */
  redo: SightSide[] | null;
  /** D08 §2.5: partial retries in this run, and whether the last result repeated the failure it retried */
  partialTries: number;
  repeat: boolean;
  /** D08 §2.7: per target, counts only (the exportable summary) */
  diag: Record<SightSide, VcalTargetDiag>;
  /** D08 §2.7: every solve of this run (outcome:code) */
  solves: string[];
  /** D08 review 1 R60: the ONE decision behind the result screen (text, main action, buttons) */
  plan: ReviewPlan | null;
  /** 揀位置重做: the result screen shows the three targets to choose from */
  picking: boolean;
}
export interface VcalTargetDiag { attempts: number; recorded: number; refusals: Record<string, number>; hold: { frames: number; spreadMm: number; spanMs: number } | null; keptAgeMs: number | null; moveRatio: number | null; retries: number }
/** D08 §2.1: the ONE STEP 4 status the card shows; `confirm` = 「已經係直線」 may be pressed (R51) */
export interface VcalStatusView { kind: SightStatusKind | 'recorded' | 'refused'; confirm: boolean; progress: number; text: string; stuck: boolean }
const SIDE_ZH: Record<SightSide, string> = { centre: '中間', left: '左邊', right: '右邊' };
/** D08 §2.1: one line per state — stability is never called alignment (D07 R40B); a missing movement is "not detected",
 *  never "you did not move" (R54: the tracker / camera model can be wrong too) */
export function vcalStatusText(kind: SightStatusKind, side: SightSide, confirm: boolean, progress: number, need: MoveCheck['need']): string {
  const lr = side === 'left' ? '左' : '右';
  const nd = need?.dir === 'left' ? '左' : '右';
  const arrow = need?.dir === 'left' ? '⬅' : '➡';
  const cm = need ? Math.max(1, Math.round(need.mm / 10)) : null;
  switch (kind) {
    case 'lost': return '⚠ 搵唔到你個樣：請望住手機。';
    case 'rate': return `⚠ ${HOLD_NOTE.rate}`;
    case 'move': return side === 'centre'
      ? `${arrow} 請坐返正中（向${nd}大約 ${cm} 厘米），直至條光線變直。（暫時未偵測到足夠嘅移動）`
      : `${arrow} 請慢慢向${nd}移${cm ? `大約 ${cm} 厘米` : ''}，直至條光線變直。（暫時未偵測到足夠嘅向${nd}移動）`;
    case 'wrong-way': return confirm ? `↔ 偵測到嘅移動方向同預期相反。如果你已經向${lr}移咗而且見到一條直線，可能係鏡頭方向設定錯咗：可以撳「已經係直線」（之後會幫你檢查），或者用「進階校準」。` : `↔ 偵測到嘅移動方向同預期相反：請向${lr}移（你嘅${lr}手邊）。`;
    case 'moving': return '◌ 正在移動 · 對準之後停定半秒。';
    case 'tracking': return `◌ 正在追蹤 · 停定… ${Math.round(progress * 100)}%`;
    // D08 review 1 A: neutral — green ✓ is only for a recorded target and the cross-check
    // R61 UX (spec §8.4): the picture tap is THE action — no need to look down for a button
    case 'stable': return '◉ 追蹤穩定：保持望住條線，輕觸畫面確認。';
    case 'held': return '◉ 已捕捉頭先穩定嘅位置：保持望住條線，輕觸畫面確認。';
    // D08 review 3 R62: a still head may not have been aligned yet — the person can re-anchor HERE explicitly
    case 'realign': return '⚠ 觀看高度改變咗（可能係低頭搵掣）。請望返畫面再對準；如果你已經調整好坐姿，可以撳「重新對準呢個位置」。';
  }
}
const newDiag = (): Record<SightSide, VcalTargetDiag> => Object.fromEntries((['centre', 'left', 'right'] as const).map((sd) => [sd, { attempts: 0, recorded: 0, refusals: {}, hold: null, keptAgeMs: null, moveRatio: null, retries: 0 }])) as Record<SightSide, VcalTargetDiag>;
export interface VcalBinding { role: CameraRole; deviceId: string | null; stream: number }
type CameraRole = 'inner' | 'outer' | 'other';
/** where a calibration run ends without success: the draft is rolled back (R21) */
const LEAVE_STEPS: readonly SetupStep[] = ['home', 'welcome', 'show', 'builder'];

export class SetupController {
  step: SetupStep = 'home';
  /** Directive 06 §3: why the viewing-position check runs — a calibration run ends on 校準完成, a show entry in the show */
  purpose: Purpose = 'calibrate';
  recognition: Recognition;
  recommendedAngle = 110;
  angleTable: { angle: number; goodCount: number; best: number }[] = [];
  volume: ViewingVolume | null = null;
  readonly readiness = new ReadinessEngine();
  state: ReadinessState | null = null;
  private volumeKey = '';
  private lastEval = 0;
  // axis calibration (Directive 03: motion-driven state machine, no timers)
  readonly calibrator = new AxisCalibrator();
  axisActive = false;
  axisStatus: CalStatus | null = null;
  /** screen-centre baseline after the mapping (Directive 04 WP-01) — RETURN_TO_CENTRE phase */
  centre: CentreBaseline | null = null;
  /** raw upright x where the viewer sat in the calibrator's CENTRE phase (consistency reference) */
  private centreRefCx: number | null = null;
  /** direction self-check with ONE documented origin = centre baseline (Directive 04 WP-02) */
  direction: DirectionCheck | null = null;
  /** user chose 「唔肯定」 for the camera side → detect it from the centre baseline */
  sideUnsure = false;
  private centreKey = '';
  /** mapping key the direction check was created under (review M-1) */
  private dirKey = '';

  /**
   * The lateral correction / centre baseline / direction check belong to ONE camera side and ONE
   * physical scale. A side or scale change invalidates them (rotation / mirror are kept) — review H-1.
   */
  invalidateCentre(reason: string): void {
    const cps = this.app.cal.cameraProfiles;
    const reset = (k: keyof typeof cps) => ({ ...cps[k], xCorrectionMm: 0, xGain: 1, centreCalibrated: false, centreResidualMm: null, centreBasisWmm: null, directionConfirmed: false });
    this.app.calibration.update({ cameraProfiles: { inner: reset('inner'), outer: reset('outer'), other: reset('other') } });
    this.app.tracking.invalidate(reason);
    this.centre = null;
    this.direction = null;
    this.emit();
  }
  /** camera role the running calibration belongs to (review M-4) */
  private axisRole: string | null = null;
  /** how many times the user reported the direction as reversed (diagnostics) */
  reversedReports = 0;
  /** last 3D viewing-position score (F-05) */
  positionScore: number | null = null;
  private axisKey = '';
  // side inference
  side: { collecting: boolean; xs: number[]; until: number; inferred: 'left' | 'right' | 'unknown' } = { collecting: false, xs: [], until: 0, inferred: 'unknown' };
  private listeners = new Set<() => void>();
  /** most recent automatic side inference (used to detect a contradicting confirmation) */
  lastInferred: 'left' | 'right' | 'unknown' = 'unknown';
  /** panel the inference was made on — compared only on the same panel (Round-2 N1) */
  inferredPanel: 'upper' | 'lower' | null = null;

  constructor(private app: App) {
    this.recognition = recognizeDevice(readSignals(readSegments().length, readPosture(), isStandalone()));
    // D07 R36: an older diagnostic record (deviceIds, raw eye data) is rewritten to the summary-only form at start-up
    try {
      const raw = localStorage.getItem(VCAL_KEY);
      if (raw !== null) {
        let parsed: unknown = null;
        try { parsed = JSON.parse(raw); } catch { /* unreadable */ }
        const m = migrateVisualRecord(parsed);
        if (!m) localStorage.removeItem(VCAL_KEY);
        else if ((parsed as { version?: unknown }).version !== m.version || JSON.stringify(parsed) !== JSON.stringify(m)) localStorage.setItem(VCAL_KEY, JSON.stringify(m));
      }
    } catch { /* storage unavailable */ }
    // D07 R38a (§12.1): camera state / identity changes re-validate the show-entry check at once (no frame needed)
    app.tracking.camera.onChange(() => this.onCameraEvent());
    app.tracking.onChange(() => this.onCameraEvent());
    app.tracking.onGateBreak = () => this.onCameraEvent();
  }

  // ---- D07 R42 (§12.7): every confirmed 開始展示 (incl. 繼續上次展示) is a new show — one diagnostic session ----
  showSession = 0;
  beginShowSession(): void {
    this.showSession++;
  }

  // ---- D07 R31: the ONE result of the calibration run that just ended (done screen, Home) ----
  runResult: { kind: 'calibrated' | 'estimated'; method: 'visual' | 'advanced'; confidence: 'high' | 'medium' | 'estimated' | 'basic'; role: CameraRole } | null = null;

  // ---- D07 R28 / R38 / R39: show entry — the LIVE camera's identity is verified before its profile is used
  // (spec §2.1, §11.1, §11.2, §12.1 – §12.3); every verdict is bound to ONE stream of ONE camera and the evidence it was
  // made on ----
  /** `session`: an `ok` that rests on a session-only confirmation (label evidence, §14.2) — not on a stored deviceId */
  camCheck: { state: 'checking' | 'ok' | 'unverified' | 'confirm' | 'blocked'; reason?: 'uncalibrated' | 'other-device' | 'confirm' | 'devices' | 'denied' | 'error'; match?: CameraMatch; role?: CameraRole; deviceId?: string | null; bind?: CamBinding; key?: string; session?: true } | null = null;
  /** R39: a camera the user confirmed whose binding could not be stored (no deviceId) — this page session only.
   *  D07 R46 (§14.2): bound to the stream it was given on and to the class it confirmed (a new stream asks again) */
  private sessionConfirmed: { role: CameraRole; deviceId: string | null; label: string | null; serial: number; match: CameraMatch } | null = null;
  /** R38b (§12.2): a consumer LIVE show entry is pending verification — kept through the show-entry flow (crease
   *  included), ended by leaving it or by the explicit simulation / static choice. Fail-closed: no check = not verified. */
  liveEntry = false;
  /** R38b: the show-entry flow — viewing position, the show, and the crease step on the way into them */
  inShowFlow(step: SetupStep = this.step): boolean {
    return step === 'position' || step === 'show' || (step === 'crease' && (this.creaseNext === 'position' || this.creaseNext === 'show'));
  }
  beginCamCheck(): void {
    this.camCheck = { state: 'checking' };
    this.liveEntry = true;
    this.syncGate();
  }
  /** 用模擬模式繼續 / static view: the user's explicit choice ends the LIVE entry (no camera profile is used) */
  endLiveEntry(): void {
    this.camCheck = null;
    this.liveEntry = false;
    this.syncGate();
  }
  /** 繼續展示 is offered only for a verified camera; without a consumer LIVE entry (developer / test entry): unchanged */
  get camEntryOk(): boolean {
    return this.camCheck ? this.camCheck.state === 'ok' : !this.liveEntry;
  }
  /** 重試: restart the camera and verify again */
  retryCamCheck(): void {
    this.camCheck = { state: 'checking' };
    this.syncGate();
    void this.app.setTrackingMode('LIVE CAMERA');
    this.emit();
  }
  /** R38a: the gate the tracking manager applies BEFORE a tracked eye is used (null outside a show-entry check) */
  private syncGate(): void {
    const c = this.camCheck;
    const applies = this.purpose === 'show' && this.inShowFlow() && (!!c || this.liveEntry);
    this.app.tracking.profileGate = !applies ? null : c?.state === 'ok' && c.bind ? c.bind : 'hold';
  }
  /** the live camera's binding (without its state) + the enumeration evidence */
  private evidenceNow(): { bind: CamBinding; key: string } {
    const { state: _s, ...bind } = this.app.tracking.liveBinding();
    return { bind, key: this.enumEvidence() };
  }
  /** R39 / R43 (§13.1): the enumeration evidence — the list's state + the request it came from + the listed devices (a
   *  devicechange makes it different at once) */
  private enumEvidence(): string {
    const cam = this.app.tracking.camera;
    return `${cam.devicesState}#${cam.devicesGen}\n${cam.devicesState === 'fresh' ? enumerationKey(cam.devices) : ''}`;
  }
  private okCheck(match: CameraMatch, session = false): void {
    const e = this.evidenceNow();
    this.camCheck = { state: 'ok', match, role: e.bind.role, deviceId: e.bind.deviceId, ...e, ...(session ? { session: true as const } : {}) };
  }
  /** R38 / R39: a verdict whose camera, stream or state changed (or, for an open question, whose enumeration evidence
   *  changed) goes back to checking. Returns true when it did. Cheap: five comparisons + the evidence key.
   *  D07 R46 (§14.2): an `ok` on deviceId evidence ignores the camera list (§13.1 rule 7); a session-only `ok` rests on
   *  the label evidence and is re-verified on every list change like an open question (rule 4) */
  private revalidateCamCheck(): boolean {
    const c = this.camCheck;
    if (!c?.bind || (c.state !== 'ok' && c.state !== 'confirm' && c.state !== 'unverified')) return false;
    const t = this.app.tracking;
    if (bindingHolds(c.bind, t.liveBinding()) && ((c.state === 'ok' && !c.session) || c.key === this.enumEvidence())) return false;
    this.camCheck = { state: 'checking' };
    return true;
  }
  /** R38 / R38b: READY and 繼續展示 re-check at that moment; a pending consumer LIVE entry without a check is NOT verified */
  verifyCamBinding(): boolean {
    if (!this.camCheck) return !this.liveEntry;
    this.revalidateCamCheck();
    this.evalCamCheck();
    this.syncGate();
    return this.camCheck?.state === 'ok';
  }
  /** R38a (§12.1): camera state / identity events re-validate the check at once — also while paused / idle (no drawn
   *  frame needed); the panel is refreshed and one frame is requested */
  private onCameraEvent(): void {
    if (this.purpose !== 'show' || !this.inShowFlow() || !this.camCheck) return;
    const before = this.camCheck;
    this.revalidateCamCheck();
    if (this.step !== 'crease') this.evalCamCheck();
    this.syncGate();
    if (this.camCheck !== before) {
      this.emit();
      this.app.markDirty();
    }
  }
  private evalCamCheck(): void {
    const c = this.camCheck;
    if (!c || c.state !== 'checking') return;
    const t = this.app.tracking;
    const cs = t.camera.state;
    if (cs === 'denied' || cs === 'revoked') this.camCheck = { state: 'blocked', reason: 'denied' };
    else if (cs === 'unavailable' || cs === 'error' || cs === 'ended' || t.stats.status === 'error') this.camCheck = { state: 'blocked', reason: 'error' };
    else if (cs === 'active' && t.mode === 'LIVE CAMERA') {
      t.resolveIdentity();
      const label = t.camera.settings?.label || null;
      const live = { label, labels: t.camera.devices.map((d) => d.label), devices: t.camera.devices };
      const r = profileApplies(this.app.cal, t.identity, this.app.layout.mode === 'dual', live);
      const id = t.identity;
      const sc = this.sessionConfirmed;
      const e = this.evidenceNow();
      if (r.applies) {
        // a profile stored before D07 (no binding) is adopted by the first verified camera WITH a deviceId (§2.1 rule 6)
        if (r.match === 'legacy' && !this.app.calibration.drafting) bindProfile(this.app.calibration, id.role, id.deviceId, label);
        this.okCheck(r.match);
      } else if (r.reason !== 'uncalibrated' && t.camera.devicesState !== 'fresh') {
        // D07 R43 (§13.1): a verdict on the label evidence needs the NEWEST camera list — pending: keep checking (the
        // settled request re-classifies); failed: not verified, 重試 enumerates again (the stored binding is never changed)
        if (t.camera.devicesState === 'pending') return;
        this.camCheck = { state: 'unverified', reason: 'devices', role: id.role, deviceId: id.deviceId, ...e };
      } else if (r.reason === 'confirm' && sc && sc.role === id.role && sc.deviceId === id.deviceId && sc.label === label && sc.serial === t.camera.streamSerial && sc.match === r.match) {
        // D07 R46 (§14.2): the session confirmation holds for the SAME stream and the same evidence class only
        this.okCheck(r.match, true);
      } else if (r.reason === 'confirm') this.camCheck = { state: 'confirm', reason: 'confirm', match: r.match, role: id.role, deviceId: id.deviceId, ...e };
      else this.camCheck = { state: 'unverified', reason: r.reason, match: r.reason === 'other-device' ? r.match : undefined, role: id.role, deviceId: id.deviceId, ...e };
    } else return;
    this.emit();
  }
  /** R39 「係同一個鏡頭」 (§12.3, §13.1): the confirmation counts only for the evidence it was asked on — the live binding
   *  and the enumeration are read again and re-classified; a list that is being replaced (or failed), or anything changed
   *  → nothing is written or queued, the check restarts and the panel for the CURRENT evidence is shown. With a deviceId
   *  the profile is re-bound; without one it is accepted for this page session only (memory; no fingerprint). */
  confirmCamCheck(): void {
    const c = this.camCheck;
    if (!c || c.state !== 'confirm' || !c.bind) return;
    const t = this.app.tracking;
    t.resolveIdentity();
    const live = t.liveBinding();
    const label = t.camera.settings?.label || null;
    const r = profileApplies(this.app.cal, t.identity, this.app.layout.mode === 'dual', { label, labels: t.camera.devices.map((d) => d.label), devices: t.camera.devices });
    const stale = !bindingHolds(c.bind, live) || t.camera.devicesState !== 'fresh' || c.key !== this.enumEvidence() || r.applies || r.reason !== 'confirm' || r.match !== c.match;
    if (stale) {
      this.camCheck = { state: 'checking' };
      this.evalCamCheck();
      this.syncGate();
      return this.emit();
    }
    const stored = !this.app.calibration.drafting && bindProfile(this.app.calibration, live.role, live.deviceId, live.label);
    const match = c.match ?? 'unknown';
    if (!stored) this.sessionConfirmed = { role: live.role, deviceId: live.deviceId, label: live.label, serial: live.serial, match };
    this.okCheck(match, !stored);
    this.syncGate();
    this.emit();
  }

  onChange(cb: () => void): void {
    this.listeners.add(cb);
  }
  emit(): void {
    this.listeners.forEach((l) => l());
  }

  go(step: SetupStep): void {
    // R21: leaving setup without a committed result restores the stored setting (cancel / skip / 稍後再試 / exit)
    if (LEAVE_STEPS.includes(step) && this.app.calibration.drafting) this.app.calibration.rollbackDraft();
    if (step !== 'crease' && this.creaseDraft) this.dropCreaseDraft(); // left without 對準咗 / 略過: the preview is gone
    if (step === 'crease' && this.step !== 'crease') this.beginCrease();
    if (step === 'plane' && this.step !== 'plane') this.beginPlane();
    if (step === 'vcal' && this.step !== 'vcal') this.beginVcal();
    if (step !== 'vcal' && this.step === 'vcal') this.endVcal();
    if (!this.inShowFlow(step)) {
      // D07 R41 (§12.6): a character request of the show flow never lands after the flow was left (Home, 返回內容設定,
      // 重新校準, 進階校準 …) — one place for every exit; builder previews are not part of the flow
      if (this.inShowFlow()) this.app.cancelCharacterLoad();
      // D07 R28 / R38b: a check belongs to ONE show entry; it is kept through the flow (crease → position → show)
      this.camCheck = null;
      this.liveEntry = false;
    }
    this.step = step;
    this.syncGate();
    if (step === 'position') this.readiness.reset();
    this.emit();
  }

  // ---- Directive 06-C: quick visual calibration (normal mode) — STEP 1 natural · 2 lines · 3 ground · 4 sight ----
  /** normal = quick visual calibration; advanced = the full axis test / direction / fold / plane steps */
  mode: 'normal' | 'advanced' = 'normal';
  vcal: VcalState | null = null;
  /** the STORED (committed) calibration is a valid, current-method one for this camera */
  private validCommitted(): boolean {
    const c = this.app.calibration.committed;
    const cp = c.cameraProfiles[this.camRole];
    return c.setupComplete && cp.axisCalibrated && cp.axisVersion === AXIS_CAL_VERSION && cp.directionConfirmed && (cp.centreCalibrated || cp.mount === 'custom');
  }
  private beginVcal(): void {
    this.runResult = null;
    const store = this.app.calibration;
    const hadValid = this.validCommitted();
    // R21: the whole run is a draft — nothing is stored until it succeeds
    store.beginDraft();
    const cp = this.app.cal.cameraProfiles[this.camRole];
    this.vcal = { stage: 'natural', compare: false, round: 0, cands: [], showing: 1, history: [], autoX: cp.xCorrectionMm, hingeBase: this.hingeInUse, hingeTrim: 0, hingeBefore: { hingeAngleDeg: this.app.cal.hingeAngleDeg, manualAngleSet: this.app.cal.manualAngleSet, hingeMode: this.app.cal.hingeMode }, groundRounds: 0, obs: [], check: null, records: [], confidence: { lines: 'none', ground: 'none', sight: 'none' }, hadValid, estimated: false, solve: null, note: '', since: performance.now(), bind: null, sightBind: null, resets: [], redo: null, partialTries: 0, repeat: false, diag: newDiag(), solves: [], plan: null, picking: false };
    (this.app.scenes.proof as ProofScene).setCalibView('lines');
    // no emit here: go() emits once the step is 'vcal' (an emit now would re-render the PREVIOUS step, whose
    // render switches the calibration view off again)
  }
  /** the hinge angle the stage is drawn with: the confirmed one, or what the sensor / fixed source gives */
  private get hingeInUse(): number {
    const c = this.app.cal;
    return c.hingeMode === 'manual' ? c.hingeAngleDeg : this.app.angle?.angleDegrees ?? c.hingeAngleDeg;
  }
  private endVcal(): void {
    this.storeVcalSummary(); // B: every end of a run (result, cancel, estimate, leaving STEP 4) leaves its summary
    this.app.eyeOverride = null;
    (this.app.scenes.proof as ProofScene).setCalibView('');
  }
  /** STEP 1 → STEP 2: the automatic value first, one question (R23) */
  vcalNext(): void {
    const v = this.vcal;
    if (!v || v.stage !== 'natural') return;
    // the camera is live from here on, so its identity (and the profile the calibration belongs to) is known
    v.hingeBase = this.hingeInUse - v.hingeTrim; // back in STEP 1 after a correction: the trim is counted once
    this.vcalBindRun();
    this.vcalToLines();
    this.emit();
  }
  /** §C12 R26: bind the run to the camera in use (role, device, stream) and read its starting values */
  private vcalBindRun(): void {
    const v = this.vcal!;
    const t = this.app.tracking;
    const role = this.camRole;
    v.bind = { role, deviceId: t.identity.deviceId, stream: t.streamGeneration };
    this.sampler.resetRate(); // D07 R40A: the tracking-rate history belongs to ONE stream of ONE camera
    v.hadValid = this.validCommitted();
    v.autoX = this.app.cal.cameraProfiles[role].xCorrectionMm;
    // R18: the visual steps write the lateral correction in the CURRENT method's coordinates. A fresh profile
    // (axisVersion 0) would have every change wiped by the load-time rule. No calibrated state is claimed:
    // axis / direction / centre flags are left as they are (false on first use).
    if (this.app.cal.cameraProfiles[role].axisVersion !== AXIS_CAL_VERSION) this.app.calibration.updateCamera(role, { axisVersion: AXIS_CAL_VERSION }, false);
  }
  /** STEP 4 samples of THIS run (R25-D gate) */
  private readonly sampler = new SightSampler();
  /** §C12 R26: what no longer matches the binding (null = the samples are still valid) */
  private vcalDrift(strict = false): 'camera' | 'stream' | 'tracking' | 'geometry' | null {
    const v = this.vcal;
    if (!v?.bind) return null;
    const t = this.app.tracking;
    if (t.identity.role !== v.bind.role || t.identity.deviceId !== v.bind.deviceId) return 'camera';
    // D08 R55: a partial retry from the review screen keeps alignments, so it checks the STEP 4 binding like a target
    const sight = strict || v.stage.startsWith('sight-');
    if (t.streamGeneration !== v.bind.stream) {
      if (!sight) {
        v.bind.stream = t.streamGeneration; // nothing measured yet in this stream: STEP 2 / 3 values are mount properties
        this.sampler.resetRate(); // D07 R40A: a new stream = a new rate history
        return null;
      }
      return 'stream';
    }
    if (!sight || !v.sightBind) return null;
    if (t.epoch !== v.sightBind.epoch) return 'tracking';
    if (this.app.layout !== v.sightBind.layout) {
      // sensor-size changes (hinge jitter) must not reset forever: only a change > σ / 2 on any target or the camera
      if (geometryDriftM(v.sightBind.geo, sightGeometry(this.app.layout)) > GEOMETRY_TOL_M) return 'geometry';
      v.sightBind.layout = this.app.layout;
    }
    return null;
  }
  /**
   * D08 review 1 R58 (spec §7.2): the ONE binding rule of every path that writes or applies a result (finish, commit,
   * 使用基本校準, 重新確認 / 揀位置重做): same camera, stream, tracking epoch, geometry (≤ 1 mm) and the camera live.
   */
  private vcalBindingProblem(): 'camera' | 'stream' | 'tracking' | 'geometry' | 'inactive' | null {
    const v = this.vcal;
    if (!v?.bind) return null;
    const t = this.app.tracking;
    if (t.identity.role !== v.bind.role || t.identity.deviceId !== v.bind.deviceId) return 'camera';
    if (t.streamGeneration !== v.bind.stream) return 'stream';
    if (v.sightBind) {
      if (t.epoch !== v.sightBind.epoch) return 'tracking';
      if (this.app.layout !== v.sightBind.layout && geometryDriftM(v.sightBind.geo, sightGeometry(this.app.layout)) > GEOMETRY_TOL_M) return 'geometry';
    }
    if (t.mode !== 'LIVE CAMERA' || t.camera.state !== 'active') return 'inactive';
    return null;
  }
  /** §C12 R26: the binding broke → drop the affected samples, never mix them */
  private vcalOnDrift(kind: 'camera' | 'stream' | 'tracking' | 'geometry' | 'inactive'): void {
    const v = this.vcal!;
    const store = this.app.calibration;
    v.resets.push(kind);
    v.records = [];
    v.obs = [];
    v.check = null;
    v.solve = null;
    v.sightBind = null;
    v.redo = null;
    v.plan = null;
    v.picking = false;
    this.holds.reset();
    this.tapLock = null;
    if (kind === 'stream') this.sampler.resetRate(); // D07 R40A: the rate history belongs to one stream
    if (kind === 'camera') {
      // the previous camera's profile goes back to its committed value (this run's STEP 2 changes belonged to it)
      const old = v.bind!.role;
      const keep = store.committed.cameraProfiles[old];
      if (this.app.cal.cameraProfiles[old] !== keep) store.update({ cameraProfiles: { ...this.app.cal.cameraProfiles, [old]: keep } });
      this.vcalBindRun();
      this.vcalToLines();
      v.note = '轉咗鏡頭，之前嘅量度已經清除，請由第 2 步用而家個鏡頭再對一次。';
      return this.emit();
    }
    v.bind!.stream = this.app.tracking.streamGeneration;
    this.vcalSight('centre');
    v.note = { stream: '鏡頭重新啟動咗，之前嘅對準已經清除，請由中間重新對準。', tracking: '追蹤設定改變咗，之前嘅對準已經清除，請由中間重新對準。', geometry: '手機摺角或者畫面改變咗，之前嘅對準已經清除，請由中間重新對準。', inactive: '鏡頭停咗，之前嘅對準已經清除，請開返鏡頭，由中間重新對準。' }[kind];
    this.storeVcalSummary();
    this.emit();
  }
  /** per frame while the quick calibration runs: the R26 binding and the R25-D samples */
  private vcalTick(now: number): void {
    const v = this.vcal;
    if (!v || v.stage === 'natural' || v.stage === 'review') return;
    const drift = this.vcalDrift();
    if (drift) return this.vcalOnDrift(drift);
    const t = this.app.tracking;
    const rw = t.rawWorld;
    const Ek = this.app.trackedEye;
    const tracking = t.stats.status === 'tracking' && !!rw && !!Ek;
    // D07 R40A (§12.4): the sample time is the camera frame's CAPTURE time (seenAt = this render time); the tracking-rate
    // history is fed from STEP 2 on, so STEP 4 does not wait for it
    if (tracking && rw!.epoch === t.epoch) this.sampler.push(sightSampleOf(rw!, [Ek![0], Ek![1], Ek![2]], now));
    if (!v.stage.startsWith('sight-')) return;
    if (!tracking) this.sampler.lost(now);
    this.updateVcalStatus(now, tracking ? [Ek![0], Ek![1], Ek![2]] : null);
  }
  /** D07 R40: STEP 4 hold state (「已對準」 or the reason) — kept for diagnostics; the card shows vcalStatus (D08) */
  vcalHold: 'ok' | SightRefusal | null = null;
  /** D08 §2.1: the ONE STEP 4 status (null outside STEP 4); emitted only when what is shown changes */
  vcalStatus: VcalStatusView | null = null;
  private vcalStatusKey = '';
  /** D08 review 1 R56: the still heads (holds) of the shown target and which one a confirmation may use */
  private readonly holds = new SightHolds();
  /** R56: the sample decided at pointerdown (the stage or the button) — recorded at pointerup / click */
  private tapLock: { source: 'stage' | 'button'; at: number; stage: VcalStage; bind: object | null; decision: SightDecision } | null = null;
  /** D08 §2.1: a recorded / refused message shown for a moment as the status (R52: never outlives a recovery) */
  private flash: { kind: 'recorded' | 'refused'; text: string; until: number } | null = null;
  private moveSince = 0;
  /** where the eye was when the shown target appeared (a reversed reading counts as a move only after that) */
  private entryEye: number[] | null = null;
  /** the movement check against every other recorded target (display geometry only) */
  private vcalMoveOf(side: SightSide, eye: readonly number[] | null, plane: { a: number; k: number } | null): MoveCheck | null {
    const v = this.vcal!;
    if (!eye || !plane) return null;
    const refs: MoveRef[] = [...(v.check ? [{ side: 'centre' as const, tracked: v.check.tracked, plane: v.check.plane }] : []), ...v.obs.map((o) => ({ side: o.side, tracked: o.tracked, plane: o.plane }))];
    return moveCheck(side, eye, plane, refs, this.entryEye);
  }
  /** the tracked eye while the tracker follows a face (null otherwise) */
  private vcalEye(): number[] | null {
    const t = this.app.tracking, Ek = this.app.trackedEye;
    return t.stats.status === 'tracking' && t.rawWorld && Ek ? [Ek[0], Ek[1], Ek[2]] : null;
  }
  private lastTake: SightTake | null = null;
  private lastMove: MoveCheck | null = null;
  /** the take, the movement check, the hold update and the decision of NOW (one rule for the status and the tap) */
  private vcalDecide(now: number, eye: readonly number[] | null): SightDecision {
    const v = this.vcal!;
    const side = v.stage.slice(6) as SightSide;
    const plane = sightPlane(this.sightFor(side), this.app.layout.planes);
    const take: SightTake = eye ? this.sampler.take(now, plane) : { ok: false, reason: 'stale', frames: 0 };
    this.vcalHold = take.ok ? 'ok' : take.reason;
    if (eye && !this.entryEye) this.entryEye = [...eye];
    const move = this.vcalMoveOf(side, take.ok ? take.eye : eye, plane);
    this.lastTake = take;
    this.lastMove = move;
    if (!plane || !v.sightBind) return { ok: false, reason: take.ok ? 'not-moved' : take.reason };
    const ctx = { side, bind: v.sightBind, stream: this.app.tracking.streamGeneration };
    if (take.ok && !move?.block) this.holds.update(take, plane, ctx);
    return this.holds.decide(now, take, move?.block ?? null, eye, plane, ctx);
  }
  private updateVcalStatus(now: number, eye: readonly number[] | null): void {
    const v = this.vcal!;
    const side = v.stage.slice(6) as SightSide;
    const d = this.vcalDecide(now, eye);
    const take = this.lastTake!;
    const move = this.lastMove;
    // R51 / R56: the status IS the decision a confirmation now would get
    let st: { kind: SightStatusKind; confirm: boolean };
    if (d.ok) st = { kind: d.source === 'kept' ? 'held' : move?.block === 'wrong' ? 'wrong-way' : 'stable', confirm: true };
    else if (d.reason === 'realign') st = { kind: 'realign', confirm: false };
    else if (d.reason === 'adjusting') st = { kind: 'moving', confirm: false };
    else st = { kind: sightStatus({ take, kept: false, move, tracking: !!eye }).kind, confirm: false };
    // R60: nothing is confirmable while 「✓ …位置已成功記錄」 is shown (no double tap onto the next target)
    if (this.flash?.kind === 'recorded' && now < this.flash.until) st = { ...st, confirm: false };
    if (st.kind === 'move' || st.kind === 'wrong-way' || st.kind === 'realign') this.moveSince ||= now; // R62b: realign counts too
    else this.moveSince = 0;
    // no trap: a long `move` / `wrong-way`, or a stable wrong-way hold (a mirrored camera), offers the advanced steps
    const stuck = (!!this.moveSince && now - this.moveSince >= STUCK_MS) || (st.kind === 'wrong-way' && take.ok);
    const plane = sightPlane(this.sightFor(side), this.app.layout.planes);
    // R52: a refusal message goes as soon as the target is confirmable again (or after REFUSAL_FLASH_MS)
    if (this.flash && (now >= this.flash.until || (this.flash.kind === 'refused' && st.confirm))) this.flash = null;
    const progress = st.confirm ? 1 : Math.round(this.sampler.progress(now, plane) * 10) / 10;
    const need = move?.need ? { dir: move.need.dir, mm: Math.round(move.need.mm / 10) * 10 } : null; // whole cm (fewer re-renders)
    const view: VcalStatusView = this.flash
      ? { kind: this.flash.kind, confirm: st.confirm, progress, text: this.flash.text, stuck }
      : { kind: st.kind, confirm: st.confirm, progress, text: vcalStatusText(st.kind, side, st.confirm, progress, need), stuck };
    const key = `${view.kind}|${view.confirm}|${view.progress}|${view.text}|${view.stuck}`;
    this.vcalStatus = view;
    if (key === this.vcalStatusKey) return;
    this.vcalStatusKey = key;
    this.emit();
  }
  private vcalToLines(): void {
    const v = this.vcal!;
    v.stage = 'lines';
    v.compare = false;
    v.round = 0;
    v.cands = [];
    v.history = [];
    v.note = '';
    this.app.eyeOverride = null;
    this.setLateral(v.autoX);
    (this.app.scenes.proof as ProofScene).setCalibView('lines');
  }
  /** 「唔直，幫我揀」: three rounds of A / B / C around the current lateral offset (spacing 6 → 3 → 1.5 mm) */
  vcalCompare(): void {
    const v = this.vcal;
    if (!v || v.stage !== 'lines') return;
    v.compare = true;
    this.vcalRound(0);
    this.emit();
  }
  private vcalRound(r: number): void {
    const v = this.vcal!;
    const c = this.planeXNow;
    const s = VCAL_SPACING_MM[r];
    v.round = r;
    v.cands = [c - s, c, c + s];
    v.showing = 1;
    this.setLateral(v.cands[1]);
  }
  private get planeXNow(): number {
    return this.app.cal.cameraProfiles[this.camRole].xCorrectionMm;
  }
  private setLateral(mm: number): void {
    const v = this.vcal;
    const lim = (v?.autoX ?? 0);
    const x = Math.max(lim - 30, Math.min(lim + 30, mm));
    this.app.calibration.updateCamera(this.camRole, { xCorrectionMm: x }, false);
  }
  /** show candidate A / B / C (a real lateral offset rendered through the projection) */
  vcalShow(i: 0 | 1 | 2): void {
    const v = this.vcal;
    if (!v || v.stage !== 'lines' || !v.compare || v.round >= VCAL_SPACING_MM.length) return;
    v.showing = i;
    this.setLateral(v.cands[i]);
    this.emit();
  }
  /** keep the shown candidate; the next round narrows around it, then fine adjust */
  vcalPick(): void {
    const v = this.vcal;
    if (!v || v.stage !== 'lines' || !v.compare) return;
    v.history.push(this.planeXNow);
    if (v.round + 1 < VCAL_SPACING_MM.length) this.vcalRound(v.round + 1);
    else v.round = VCAL_SPACING_MM.length; // fine-adjust phase
    this.emit();
  }
  vcalNudge(mm: number): void {
    const v = this.vcal;
    if (!v || v.stage !== 'lines') return;
    v.history.push(this.planeXNow);
    this.setLateral(this.planeXNow + mm);
    this.emit();
  }
  vcalUndo(): void {
    const v = this.vcal;
    if (!v || !v.history.length) return;
    this.setLateral(v.history.pop()!);
    this.emit();
  }
  vcalAuto(): void {
    const v = this.vcal;
    if (!v) return;
    v.history.push(this.planeXNow);
    this.setLateral(v.autoX);
    this.emit();
  }
  /** STEP 2 confirmed (the automatic value, or after any A / B / C round) → STEP 3 ground */
  vcalConfirmLines(): void {
    const v = this.vcal;
    if (!v || v.stage !== 'lines') return;
    v.confidence.lines = 'confirmed';
    this.vcalToGround();
    this.emit();
  }
  private vcalToGround(): void {
    const v = this.vcal!;
    v.stage = 'ground';
    v.groundRounds = 0; // every visit shows the result of its own corrections
    v.note = '';
    this.app.eyeOverride = null;
    (this.app.scenes.proof as ProofScene).setCalibView('ground');
  }
  /** STEP 3 answers: bulge / dip move the hinge angle (bounded); flat / unsure / left-right go on */
  vcalGround(answer: 'flat' | 'bulge' | 'dip' | 'lr' | 'unsure'): void {
    const v = this.vcal;
    if (!v || v.stage !== 'ground') return;
    if (answer === 'bulge' || answer === 'dip') {
      v.hingeTrim = Math.max(-HINGE_TRIM_MAX, Math.min(HINGE_TRIM_MAX, v.hingeTrim + HINGE_STEP_FOR_ANSWER[answer]));
      this.app.calibration.update({ hingeAngleDeg: v.hingeBase + v.hingeTrim, manualAngleSet: true, hingeMode: 'manual' });
      v.groundRounds++;
      v.note = answer === 'bulge' ? '已將摺角調大少少，再睇吓係咪平坦。' : '已將摺角調細少少，再睇吓係咪平坦。';
      if (v.groundRounds < 3) return this.emit();
      v.confidence.ground = 'partial';
    } else v.confidence.ground = answer === 'flat' ? 'confirmed' : answer === 'lr' ? 'flagged' : 'unsure';
    v.note = '';
    this.vcalSight('centre');
  }
  /** the gun-sight targets: drawn for a fixed viewpoint N (spec §C6); 'centre' = the held-out check (§C11) */
  sightFor(side: SightSide): SightTarget {
    return sightTargetFor(this.app.layout, side);
  }
  private vcalSight(side: SightSide, partial = false): void {
    const v = this.vcal!;
    v.stage = `sight-${side}`;
    v.since = performance.now();
    v.note = '';
    // entering a STEP 4 target (also via 返回): what was recorded for it and later targets is discarded. D08 R55: a
    // partial retry (same binding) drops only the target it measures again
    const order: SightSide[] = ['centre', 'left', 'right'];
    const later = new Set(partial ? [side] : order.slice(order.indexOf(side)));
    v.records = v.records.filter((r) => !later.has(r.side));
    v.obs = v.obs.filter((o) => !later.has(o.side));
    if (!partial) v.redo = null;
    if (side === 'centre') {
      v.check = null;
      if (!partial) v.sightBind = { epoch: this.app.tracking.epoch, geo: sightGeometry(this.app.layout), layout: this.app.layout };
    }
    this.sampler.restart(performance.now()); // only frames after this target appeared count (R25-D)
    this.vcalHold = null;
    // D08: a new target — no holds, no locked tap, no stuck timer; a recorded message of the previous target stays its moment
    this.holds.reset();
    this.tapLock = null;
    this.moveSince = 0;
    this.entryEye = null;
    if (this.flash?.kind === 'refused') this.flash = null;
    this.vcalStatus = null;
    this.vcalStatusKey = '';
    this.updateVcalStatus(performance.now(), this.vcalEye()); // the new target's status at once (no empty frame)
    const t = this.sightFor(side);
    this.app.eyeOverride = t.nominal;
    (this.app.scenes.proof as ProofScene).setCalibView('sight', t.x);
    this.emit();
  }
  /**
   * D08 review 1 R56: the sample is decided when the finger goes DOWN — on the picture (the stage tap) or on
   * 「已經係直線」 — so looking down to the screen's edge never changes what is recorded.
   */
  vcalPointerDown(source: 'stage' | 'button'): void {
    const v = this.vcal;
    if (!v || !v.stage.startsWith('sight-')) return;
    const now = performance.now();
    const d = this.vcalDecide(now, this.vcalEye());
    const flashing = this.flash?.kind === 'recorded' && now < this.flash.until;
    this.tapLock = { source, at: now, stage: v.stage, bind: v.sightBind, decision: flashing ? { ok: false, reason: 'short' } : d };
  }
  /** the stage tap ends: `valid` = one finger, it stayed within 12 px (no drag / scroll); ≤ 700 ms from pointerdown */
  vcalPointerUp(valid: boolean): void {
    const l = this.tapLock;
    if (!l || l.source !== 'stage') return;
    this.tapLock = null;
    if (!valid || performance.now() - l.at > 700) return;
    this.vcalConfirm(l);
  }
  /** 「已經係直線」 (a click): the decision of its pointerdown when there was one (≤ 1 s), else of now */
  vcalAligned(): void {
    const v = this.vcal;
    if (!v || !v.stage.startsWith('sight-')) return;
    const l = this.tapLock && this.tapLock.source === 'button' && performance.now() - this.tapLock.at <= 1000 ? this.tapLock : null;
    this.tapLock = null;
    if (l) return this.vcalConfirm(l);
    const now = performance.now();
    const flashing = this.flash?.kind === 'recorded' && now < this.flash.until;
    this.vcalConfirm({ source: 'button', at: now, stage: v.stage, bind: v.sightBind, decision: flashing ? { ok: false, reason: 'short' } : this.vcalDecide(now, this.vcalEye()) });
  }
  /** record the decided sample against the geometric line of sight (no tracking quantity in the target) */
  private vcalConfirm(l: { source?: 'stage' | 'button'; at: number; stage: VcalStage; bind: object | null; decision: SightDecision }): void {
    const v = this.vcal;
    if (!v || !v.stage.startsWith('sight-')) return;
    const app = this.app;
    const drift = this.vcalDrift();
    if (drift) return this.vcalOnDrift(drift);
    if (!v.sightBind) return this.vcalSight('centre');
    if (l.stage !== v.stage || l.bind !== v.sightBind) return; // decided for another target / binding: never used
    const side = v.stage.slice(6) as SightSide;
    const t = this.sightFor(side);
    const plane = sightPlane(t, app.layout.planes);
    const now = performance.now();
    const d = v.diag[side];
    d.attempts++;
    const dec = l.decision;
    if (!dec.ok) {
      if (this.flash?.kind === 'recorded' && now < this.flash.until) return; // the recorded message is still showing
      d.refusals[dec.reason] = (d.refusals[dec.reason] ?? 0) + 1;
      // R52: the reason is a moment's status (cleared as soon as the target is confirmable again), never a note
      const text = dec.reason === 'realign' ? vcalStatusText('realign', side, false, 0, null) : dec.reason === 'adjusting' ? '◌ 你仲喺度移動緊，請停定之後再確認。' : dec.reason === 'not-moved' ? '未偵測到足夠嘅移動，請先移去呢個目標。' : HOLD_NOTE[dec.reason];
      this.flash = { kind: 'refused', text, until: now + REFUSAL_FLASH_MS };
      this.vcalStatusKey = '';
      return this.updateVcalStatus(now, this.vcalEye());
    }
    const take = dec.take;
    const move = this.vcalMoveOf(side, take.eye, plane);
    const Ek = take.eye;
    const truthX = plane ? plane.a + plane.k * Ek[1] : null;
    if (!plane || truthX === null) {
      v.note = '量度唔到，請再試一次。';
      return this.emit();
    }
    // R59: the sample's real age (from its newest NEW frame's arrival) and its capture → arrival delay
    const sampleAgeMs = Math.round(l.at - take.lastSeenAt), captureToArrivalMs = Math.round(take.lastSeenAt - take.lastT);
    const rf = app.tracking.rawFace;
    v.records.push({
      side, role: side === 'centre' ? 'check' : 'fit', at: Date.now(),
      raw: rf ? { eyeMid: rf.eyeMid, ipd: rf.ipd } : null,
      filtered: [Ek[0], Ek[1], Ek[2]],
      expected: { nominal: [...t.nominal], x: t.x, zFront: t.zFront, zBack: t.zBack },
      truthX,
      residualMm: sightBreak(t, [Ek[0], Ek[1], Ek[2]], app.layout.planes) * 1000,
      // R63 / R64: the unrounded window times (capture of the first / newest frame, arrival, the confirmation's
      // pointerdown) stay in memory only — the stored record keeps its allow-list (R36)
      hold: { frames: take.frames, spreadMm: take.spreadMm, spanMs: take.spanMs, source: dec.source, sampleAgeMs, captureToArrivalMs, ...(dec.source === 'kept' ? { keptAgeMs: sampleAgeMs } : {}), firstT: take.firstT, lastT: take.lastT, lastSeenAt: take.lastSeenAt, confirmAt: l.at }, session: { ...v.bind!, epoch: v.sightBind.epoch },
      ...(move?.fromCentre ? { moveRatio: move.fromCentre.ratio, move: { movedMm: move.fromCentre.movedMm, expectedMm: move.fromCentre.expectedMm } } : {}),
    });
    d.recorded++;
    d.hold = { frames: take.frames, spreadMm: take.spreadMm, spanMs: take.spanMs };
    d.keptAgeMs = dec.source === 'kept' ? sampleAgeMs : null;
    d.moveRatio = move?.fromCentre ? move.fromCentre.ratio : null;
    const o = { tracked: [Ek[0], Ek[1], Ek[2]], plane };
    if (side === 'centre') v.check = o;
    else v.obs = [...v.obs.filter((x) => x.side !== side), { ...o, side }];
    v.note = '';
    this.holds.reset();
    // D08 R54: every recorded target is confirmed (n / 3), then the next missing target (a partial retry keeps the rest)
    const done = new Set(v.records.map((r) => r.side));
    this.flash = { kind: 'recorded', text: `✓ ${SIDE_ZH[side]}位置已成功記錄（${done.size}/3）`, until: now + RECORDED_FLASH_MS };
    const next = (['centre', 'left', 'right'] as const).find((sd) => !done.has(sd));
    if (next) return this.vcalSight(next, v.redo !== null);
    this.vcalFinish();
  }
  /**
   * §C11: the production decision is solveVisual (left / right fit, the centre held out, aim tolerance) and the
   * production write is writeVisual — the same functions the tests run. Outcomes:
   *  · applied / unchanged → written, flags set, the draft committed → 校準完成;
   *  · mirrored → advanced camera steps (still inside the draft: nothing stored until they succeed);
   *  · rejected / insufficient → nothing written; the review screen offers 重試 / 進階校準 / keep (valid setting) or
   *    用估算值繼續 (first use) — R20: never marked calibrated.
   */
  private vcalFinish(): void {
    const v = this.vcal!;
    const app = this.app;
    // R26 / D08 R58: the ONE binding rule, verified right before the solve and the write (the BOUND camera only)
    const problem = this.vcalBindingProblem();
    if (problem) return this.vcalOnDrift(problem);
    const role = v.bind!.role;
    const cam = app.layout.camera.position;
    const fitObs = ['left', 'right'].map((sd) => v.obs.find((o) => o.side === sd)).filter((o): o is NonNullable<typeof o> => !!o);
    // D08 §2.4: the camera basis lets a left / right differential be read as a bounded depth-model error (basic tier)
    const r = solveVisual(fitObs, v.check, cam, { ipdMm: app.cal.ipdMm, xCorrectionMm: app.cal.cameraProfiles[role].xCorrectionMm }, { out: app.layout.camera.out, hfovDeg: app.cal.cameraProfiles[role].hfovDeg });
    v.repeat = v.partialTries > 0 && r.outcome === 'rejected' && !!v.solves.length && v.solves[v.solves.length - 1] === `${r.outcome}:${r.code}`;
    v.solve = r;
    v.solves.push(`${r.outcome}:${r.code}`);
    app.eyeOverride = null;
    if (r.outcome === 'mirrored') {
      v.note = '鏡頭方向同你嘅移動唔一致，要用進階校準檢查鏡頭。';
      v.confidence.sight = 'failed';
      this.saveVisual('failed');
      this.mode = 'advanced';
      this.redoCamera('camera');
      return;
    }
    if (r.outcome !== 'basic' && this.vcalCommit(r)) return;
    // D08 R54 / R55: the result screen says why, with the numbers, and offers the retry the evidence points to; a basic
    // result is only OFFERED (the person chooses; a valid stored setting stays the default)
    v.confidence.sight = r.outcome === 'basic' ? 'basic-offered' : 'rejected';
    // D08 review 1 R60: ONE decision for the text, the main action and the buttons
    v.plan = reviewPlan(r, { hadValid: v.hadValid, repeat: v.repeat, canEstimate: this.canEstimate, appHfovDeg: app.cal.cameraProfiles[role].hfovDeg });
    v.picking = false;
    v.note = v.plan.text;
    this.saveVisual(r.outcome === 'basic' ? 'basic-offered' : 'rejected');
    this.storeVcalSummary();
    v.stage = 'review';
    (this.app.scenes.proof as ProofScene).setCalibView('lines');
    this.emit();
  }
  /** the ONE commit of a quick-calibration result (fine: applied / unchanged; basic: only via vcalUseBasic) */
  private vcalCommit(r: VisualSolve, opts: { acceptBasic?: boolean } = {}): boolean {
    const v = this.vcal!;
    const app = this.app;
    if (this.vcalBindingProblem()) return false; // R58: nothing is written for a binding that no longer holds
    const role = v.bind!.role;
    if (!writeVisual(app.calibration, role, r, AXIS_CAL_VERSION, app.layout.viewportM.w * 1000, opts)) return false;
    const basic = r.outcome === 'basic';
    v.confidence.sight = basic ? 'basic' : 'confirmed';
    bindProfile(app.calibration, role, v.bind!.deviceId, app.tracking.camera.settings?.label || null); // D07 R28: `other` remembers the calibrated device
    app.calibration.update({ setupComplete: true });
    app.calibration.commitDraft(role); // R27: only this camera's profile
    const conf = this.visualConfidence();
    this.runResult = { kind: 'calibrated', method: 'visual', confidence: basic ? 'basic' : conf === 'estimated' ? 'medium' : conf, role };
    this.saveVisual(basic ? 'basic' : (r.outcome as 'applied' | 'unchanged'));
    app.eyeOverride = null;
    this.go('done');
    return true;
  }
  /**
   * D08 review 3 R62 (spec §9.2): 重新對準呢個位置 / 重試呢個位置 — the CURRENT target only. The ONE binding rule first
   * (an invalid binding resets as before); then the target's anchor, candidate holds, kept sample, locked tap, entry
   * position and hold window start again (only frames after now count); the other targets' records, observations and
   * binding stay; nothing is recorded — the person holds still again and confirms actively.
   */
  vcalRetryTarget(): void {
    const v = this.vcal;
    if (!v || !v.stage.startsWith('sight-')) return;
    const problem = this.vcalBindingProblem();
    if (problem) return this.vcalOnDrift(problem);
    if (!v.sightBind) return this.vcalSight('centre');
    const side = v.stage.slice(6) as SightSide;
    v.diag[side].retries++;
    this.vcalSight(side, true);
  }
  /** D08 R55 / review 1 R60: what the main retry of the review plan measures again (none unless the plan shows it) */
  get vcalRedoSides(): SightSide[] {
    const p = this.vcal?.plan;
    return p && p.actions.includes('vc-redo') ? [...p.redo] : [];
  }
  /** D08 R55: measure again only those targets — while the ONE binding rule holds (R58); anything else resets every
   *  target exactly as before (§C12 R26) */
  vcalRedo(): void {
    this.vcalRedoTargets(this.vcalRedoSides);
  }
  /** 揀位置重做 (R57): the person chooses the target to measure again */
  vcalPickTargets(on: boolean): void {
    const v = this.vcal;
    if (!v || v.stage !== 'review' || !v.plan?.actions.includes('vc-pick-target')) return;
    v.picking = on;
    this.emit();
  }
  vcalRedoPick(side: SightSide): void {
    if (!this.vcal?.picking) return;
    this.vcalRedoTargets([side]);
  }
  private vcalRedoTargets(sides: SightSide[]): void {
    const v = this.vcal;
    if (!v || v.stage !== 'review' || !sides.length) return;
    const problem = this.vcalBindingProblem();
    if (problem) return this.vcalOnDrift(problem);
    if (!v.sightBind) return this.vcalRetry();
    v.picking = false;
    v.plan = null;
    v.redo = sides;
    v.partialTries++;
    v.confidence.sight = 'none';
    v.records = v.records.filter((r) => !sides.includes(r.side));
    v.obs = v.obs.filter((o) => !sides.includes(o.side));
    if (sides.includes('centre')) v.check = null;
    this.vcalSight((['centre', 'left', 'right'] as const).find((sd) => sides.includes(sd))!, true);
  }
  /** D08 §2.5: 使用基本校準 / 改用基本校準 — the person accepts the offered basic result (labelled 基本, never HIGH) */
  vcalUseBasic(): void {
    const v = this.vcal;
    if (!v || v.stage !== 'review' || v.solve?.outcome !== 'basic') return;
    // R58: the same binding rule as every other write — camera, stream, epoch, geometry, a live camera
    const problem = this.vcalBindingProblem();
    if (problem) return this.vcalOnDrift(problem);
    this.vcalCommit(v.solve, { acceptBasic: true });
  }
  /** B: the allow-listed summary of the current / last run is stored (R36) — 設定 can return it after 取消 or a reload */
  private storeVcalSummary(): void {
    if (!this.vcal) return;
    try { localStorage.setItem(VCAL_SUMMARY_KEY, JSON.stringify(this.vcalSummary())); } catch { /* private mode */ }
  }
  /** 設定 → 匯出校準摘要: this session's run, else the stored one (allow-list applied again); null = none */
  vcalLastSummary(): Record<string, unknown> | null {
    if (this.vcal) return this.vcalSummary();
    try {
      const raw = localStorage.getItem(VCAL_SUMMARY_KEY);
      return raw ? calibrationSummary(JSON.parse(raw)) : null;
    } catch { return null; }
  }
  /** D08 §2.7: the exportable calibration summary — counts, residuals, parameters; R36: no image, landmark, eye
   *  position or deviceId (calibrationSummary keeps an allow-list only) */
  vcalSummary(): Record<string, unknown> {
    const v = this.vcal;
    const app = this.app;
    const role = v?.bind?.role ?? this.camRole;
    const cp = app.cal.cameraProfiles[role];
    const r = v?.solve ?? null;
    const done = new Set(v?.records.map((x) => x.side) ?? []);
    return calibrationSummary({
      build: BUILD_SHA, at: new Date().toISOString(), stage: v?.stage ?? null, step: this.step, role,
      targets: (['centre', 'left', 'right'] as const).map((side) => ({ side, recordedNow: done.has(side), ...(v?.diag[side] ?? {}) })),
      solves: v?.solves ?? [], resets: v?.resets ?? [], partialTries: v?.partialTries ?? 0,
      solve: r && { outcome: r.outcome, code: r.code, reason: r.reason, offsetMm: r.b * 1000, consistency: r.consistency, check: r.validation, depth: r.depth ?? null, redo: r.redo ?? [] },
      trackingHz: this.sampler.rateHz(), trackerHz: app.tracking.stats.hz, trackingStatus: app.tracking.stats.status, timeSource: app.tracking.stats.captureTimeSource ?? null,
      params: {
        hfovDeg: cp.hfovDeg, depthScale: cp.depthScale, xCorrectionMm: cp.xCorrectionMm, xGain: cp.xGain, mirrorX: cp.mirrorX, rotation: cp.rotation, mount: cp.mount,
        ipdMm: app.cal.ipdMm, hingeDeg: app.cal.hingeAngleDeg, hingeMode: app.cal.hingeMode, cameraSide: app.cal.cameraSideWhenUp, insetMm: app.cal.cameraEdgeInsetMm, fromFoldMm: app.cal.cameraFromFoldMm,
        viewportW: app.viewport.w, viewportH: app.viewport.h, profile: app.cal.deviceProfile, calibrationLevel: cp.calibrationLevel,
      },
      tolerances: { aimSigmaMm: 2, validateMm: VALIDATE_TOL_M * 1000, offsetMaxMm: B_MAX_M * 1000, moveWarn: [...MOVE_WARN] },
    });
  }
  // ---- R24: the ordinary exits of every calibration screen ----
  /** 返回: one step back (STEP 1 → 取消) */
  vcalBack(): void {
    const v = this.vcal;
    if (!v) return;
    const back: Partial<Record<VcalStage, () => void>> = {
      lines: () => { v.stage = 'natural'; this.setLateral(v.autoX); },
      ground: () => this.vcalToLines(),
      'sight-centre': () => this.vcalToGround(),
      'sight-left': () => this.vcalSight('centre'),
      'sight-right': () => this.vcalSight('left'),
    };
    if (v.stage === 'natural') return this.vcalCancel();
    back[v.stage]?.();
    this.emit();
  }
  /** 重試: restart the current step (STEP 4 / the review screen: all three targets) */
  vcalRetry(): void {
    const v = this.vcal;
    if (!v) return;
    if (v.stage === 'lines') this.vcalToLines();
    else if (v.stage === 'ground') {
      this.app.calibration.update(v.hingeBefore);
      v.hingeTrim = 0;
      v.groundRounds = 0;
      v.note = '';
    } else if (v.stage.startsWith('sight-') || v.stage === 'review') {
      v.solve = null;
      v.confidence.sight = 'none';
      v.partialTries = 0;
      v.repeat = false;
      v.plan = null;
      v.picking = false;
      return this.vcalSight('centre');
    }
    this.emit();
  }
  /** 取消 / 保留原有設定: nothing of this run is kept (R21) → Home */
  vcalCancel(): void {
    this.cancelSession();
    this.app.calibration.rollbackDraft();
    this.go('home');
  }
  /** 用估算值繼續 — first use only: the values chosen so far are kept as an ESTIMATE; nothing is marked calibrated (R20) */
  get canEstimate(): boolean {
    return !!this.vcal && !this.vcal.hadValid;
  }
  vcalEstimate(): void {
    const v = this.vcal;
    if (!v || v.hadValid) return;
    v.estimated = true;
    const er = v.bind?.role ?? this.camRole;
    const cp = this.app.cal.cameraProfiles[er];
    if (cp.axisCalibrated || cp.directionConfirmed || cp.centreCalibrated) this.app.calibration.updateCamera(er, { axisCalibrated: false, directionConfirmed: false, centreCalibrated: false }, false);
    this.app.calibration.commitDraft(v.bind?.role ?? this.camRole);
    this.runResult = { kind: 'estimated', method: 'visual', confidence: 'estimated', role: er };
    this.app.eyeOverride = null;
    this.saveVisual('estimated');
    this.go('done');
  }
  /** test / diagnostics: the true eye a tracked one stands for under the stored fit */
  static trueEye = trueFrom;
  /** the stored record: what was measured and how much to trust it (numbers only — no image, no landmarks set) */
  visualConfidence(): 'high' | 'medium' | 'estimated' | 'basic' {
    if (this.mode === 'advanced') return this.app.cal.setupComplete ? 'high' : 'estimated'; // full axis / direction / READY path
    const v = this.vcal;
    if (!v || v.estimated) return 'estimated';
    const c = v.confidence;
    if (c.sight === 'basic') return 'basic'; // D08 §2.5: never HIGH
    const ok = [c.lines, c.ground, c.sight].filter((x) => x === 'confirmed').length;
    return ok === 3 ? 'high' : c.sight === 'confirmed' ? 'medium' : 'estimated';
  }
  private saveVisual(result: 'applied' | 'unchanged' | 'rejected' | 'failed' | 'estimated' | 'basic' | 'basic-offered'): void {
    const v = this.vcal!;
    const r = v.solve;
    try {
      // D07 R36: the summary only — no deviceId, raw eye data, IPD reading, filtered eye or stream (spec §4.5)
      localStorage.setItem(VCAL_KEY, JSON.stringify(migrateVisualRecord({
        key: this.planeKey(), result, confidence: this.visualConfidence(), steps: v.confidence, resets: v.resets,
        solve: r && { outcome: r.outcome, code: r.code, consistency: r.consistency, offsetMm: r.b * 1000, sdOffsetMm: r.sdB === null ? null : r.sdB * 1000, check: r.validation, fitScale: r.full?.s ?? null, sdScale: r.sdS, reason: r.reason, depth: r.depth ?? null },
        records: v.records, at: Date.now(),
      })));
    } catch { /* private mode */ }
  }

  // ---- Directive 06-S §S5: visual plane alignment (Stage B: lateral trim; Stage C: move left / right) ----------
  plane: { stage: 'B' | 'C'; autoX: number; min: number; max: number } | null = null;
  private get camRole() {
    return this.app.tracking.identity.role;
  }
  planeKey(): string {
    const app = this.app;
    let o = 'unknown';
    try {
      o = screen.orientation?.type ?? 'unknown';
    } catch { /* old Safari */ }
    return perceptualKey({ profile: app.cal.deviceProfile, w: app.viewport.w, h: app.viewport.h, orientation: o, role: this.camRole, hingeSource: app.cal.hingeMode });
  }
  get planeStatus(): 'confirmed' | 'skipped' | 'stale' | 'none' {
    return perceptualStatus(loadPerceptual(), this.planeKey());
  }
  get planeX(): number {
    return this.app.cal.cameraProfiles[this.camRole].xCorrectionMm;
  }
  private beginPlane(): void {
    this.plane = { stage: 'B', autoX: this.planeX, min: 0, max: 0 };
  }
  /** one ◀ / ▶ step: the camera's lateral correction (bounded ±10 mm around the automatic value) */
  planeNudge(mm: number): void {
    if (!this.plane) return;
    const v = Math.max(this.plane.autoX - 10, Math.min(this.plane.autoX + 10, this.planeX + mm));
    this.app.calibration.updateCamera(this.camRole, { xCorrectionMm: v }, false);
    this.emit();
  }
  planeReset(): void {
    if (!this.plane) return;
    this.app.calibration.updateCamera(this.camRole, { xCorrectionMm: this.plane.autoX }, false);
    this.emit();
  }
  planeToC(): void {
    if (!this.plane) return;
    const x = this.app.eye[0] * 1000;
    this.plane = { ...this.plane, stage: 'C', min: x, max: x };
    this.emit();
  }
  planeBackToB(): void {
    if (this.plane) this.plane = { ...this.plane, stage: 'B' };
    this.emit();
  }
  /** Stage C may be confirmed only after the viewer really moved both ways (≥ 40 mm each side of the start) */
  get planeSwept(): boolean {
    const p = this.plane;
    if (!p || p.stage !== 'C') return false;
    return p.max - p.min >= 80;
  }
  planeFinish(status: 'confirmed' | 'skipped'): void {
    const p = this.plane;
    savePerceptual({ status, xDeltaMm: p ? this.planeX - p.autoX : 0, sweepMm: p && p.stage === 'C' ? [Math.round(p.min), Math.round(p.max)] : null, key: this.planeKey() });
    this.plane = null;
    this.go('position');
  }

  // ---- Directive 04.2A WP-00: physical crease line (consumer; no engineering parameter) ----------
  /** the crease position must come from the user when the browser cannot report it */
  get creaseNeeded(): boolean {
    const L = this.app.layout;
    if (L.mode !== 'dual' || L.foldSource === 'viewport-segments') return false;
    return !this.creaseValid;
  }
  /** a user-aligned crease line exists for the current viewport height */
  get creaseValid(): boolean {
    const c = this.app.cal;
    return c.foldYCss !== null && c.foldBasisHCss !== null && Math.abs(c.foldBasisHCss - this.app.viewport.h) <= 2;
  }
  /** where the crease step continues (set by whoever opens it) */
  creaseNext: SetupStep = 'camera';
  private creasePrev: { y: number | null; basis: number | null } | null = null;
  /** the line is previewed in a draft of its own: nothing is stored until 對準咗 (inside a calibration run: in that draft) */
  private creaseDraft = false;
  private beginCrease(): void {
    this.creaseDraft = !this.app.calibration.drafting;
    if (this.creaseDraft) this.app.calibration.beginDraft();
    const c = this.app.cal;
    this.creasePrev = { y: c.foldYCss, basis: c.foldBasisHCss };
  }
  /** the split the projection uses RIGHT NOW (a stale stored line for another viewport height is ignored
   *  by the layout) — the line is drawn, nudged and confirmed from this one value */
  get creaseY(): number {
    return this.app.layout.foldYCss ?? this.app.viewport.h / 2;
  }
  /** live preview while the user drags the line: the scene re-splits at the new crease immediately */
  setCreaseY(y: number): void {
    const H = this.app.viewport.h;
    const v = Math.round(Math.min(H - 40, Math.max(40, y)) * 2) / 2;
    this.app.calibration.update({ foldYCss: v, foldBasisHCss: H });
    this.emit();
  }
  confirmCrease(): void {
    // always store the shown line WITH the current viewport height (also when an old line for another
    // height exists: that one is not what is shown)
    this.setCreaseY(this.creaseY);
    if (this.creaseDraft) this.app.calibration.commitDraft();
    this.creaseDraft = false;
    this.creasePrev = null;
    this.go(this.creaseNext);
  }
  /** skip: the previous value (or the estimate) is restored; nothing is saved as aligned */
  skipCrease(): void {
    const p = this.creasePrev;
    if (this.creaseDraft) this.dropCreaseDraft();
    else this.app.calibration.update({ foldYCss: p?.y ?? null, foldBasisHCss: p?.basis ?? null });
    this.creasePrev = null;
    this.go(this.creaseNext);
  }

  private dropCreaseDraft(): void {
    this.creaseDraft = false;
    this.app.calibration.rollbackDraft();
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
    const r = recommendHingeAngle((a) => computeLayout({ ...app.physCal, displayMode: 'dual' }, { ...base, hingeAngleDeg: a, cameraRole: app.tracking.identity.role }), obj, hfov);
    this.recommendedAngle = r.angle;
    this.angleTable = r.table;
  }

  private updateVolume(): void {
    const app = this.app;
    const L = app.layout;
    const key = `${L.hingeAngleDeg.toFixed(1)}|${L.camera.position.map((v) => v.toFixed(4)).join(',')}|${L.mode}|${app.cal.cameraProfiles[app.tracking.identity.role].hfovDeg}|${L.viewportM.w.toFixed(5)}|${app.tracking.uprightAspect().toFixed(3)}`;
    if (key === this.volumeKey && this.volume) return;
    this.volumeKey = key;
    const proof = app.scenes.proof as ProofScene;
    const pts = proof.proofPoints.length ? proof.proofPoints : [L.stageAnchor];
    this.volume = computeViewingVolume(L, { points: pts, topIndex: pts.length - 1 }, app.cal.cameraProfiles[app.tracking.identity.role].hfovDeg, app.tracking.uprightAspect());
  }

  // ---- automatic axis calibration ---------------------------------------------------------
  startAxisTest(): void {
    // resolve the camera identity FIRST: the run is bound to this role (review M-4), and writing the
    // calibration below triggers a re-resolve — reading a stale default role would abort the run
    const role = this.app.tracking.resolveIdentity().role;
    // a new run invalidates any previous result until it is validated AND direction-checked; the
    // lateral centre correction is re-measured from scratch (never stacked on an old one)
    this.app.calibration.updateCamera(role, { axisCalibrated: false, directionConfirmed: false, centreCalibrated: false, xCorrectionMm: 0, xGain: 1 }, false);
    this.calibrator.reset();
    this.axisStatus = this.calibrator.status();
    this.axisActive = true;
    this.axisRole = role;
    this.centre = null;
    this.direction = null;
    this.centreRefCx = null;
    this.emit();
  }

  /** direction self-check answer (Directive 03 §4) */
  directionAnswer(a: 'correct' | 'reversed' | 'redo'): void {
    const role = this.app.tracking.identity.role;
    if (a === 'correct') {
      this.app.calibration.updateCamera(role, { directionConfirmed: true }, false);
      this.direction = null; // phase finished: later mapping changes (fold ▲▼) never re-measure silently (D04 F2)
      this.emit();
      return;
    }
    if (a === 'reversed') this.reversedReports++;
    // never just flip the sign: run the full candidate mapping + independent validation again
    this.startAxisTest();
  }

  /** the direction check may be confirmed only after the indicator was seen on BOTH sides */
  get directionExplored(): boolean {
    return this.direction?.explored ?? false;
  }

  /** RETURN_TO_CENTRE: start a fresh centre baseline in the CURRENT mapping epoch */
  beginCentre(): void {
    const app = this.app;
    const cp = app.cal.cameraProfiles[app.tracking.identity.role];
    const lensX = app.layout.cameraMount && app.layout.cameraMount.sideConfirmed ? app.layout.cameraMount.xM : 0;
    this.centre = new CentreBaseline(app.tracking.epoch, this.centreRefCx, lensX, cp.xCorrectionMm);
    this.direction = null;
    this.emit();
  }

  /** apply the centre result (bounded lateral correction) and start the direction check from it */
  applyCentre(correct: boolean): void {
    const app = this.app;
    const r = this.centre?.result;
    if (!r) return;
    const role = app.tracking.identity.role;
    const old = app.cal.cameraProfiles[role].xCorrectionMm;
    const nw = correct ? r.newCorrectionMm : old;
    // a clamped correction leaves a residual: compensation is NOT complete (review L3)
    const clamped = correct && Math.abs(old - r.residualX * 1000 - nw) > 0.5;
    app.calibration.updateCamera(role, { xCorrectionMm: nw, centreCalibrated: correct && !clamped, centreResidualMm: r.residualX * 1000, centreBasisWmm: app.layout.viewportM.w * 1000 }, false);
    app.tracking.invalidate('centre correction applied');
    // documented origin: the centre baseline expressed in the corrected mapping (world X shifts by Δcorrection)
    this.direction = new DirectionCheck(originAfterCorrection(r.eye[0], old, nw), app.tracking.epoch);
    this.dirKey = mappingKey(app.cal, role);
    if (this.centre) this.centre.state = 'DONE';
    this.emit();
  }

  /** side mismatch / unknown side detected by the centre baseline */
  resolveSideFromCentre(accept: boolean): void {
    const r = this.centre?.result;
    if (!r?.suggestedSide) return;
    if (accept) {
      this.sideUnsure = false;
      this.confirmSide(r.suggestedSide, true); // invalidates the mapping → re-acquire the centre
      this.beginCentre();
    } else {
      // keep the user's side: no correction; the contradiction stays visible to readiness
      this.lastInferred = r.suggestedSide;
      this.inferredPanel = this.app.layout.cameraMount?.panel ?? null;
      this.applyCentre(false);
    }
  }

  /** fold-offset alignment (F-07): nudge the lens distance from the fold, within its uncertainty */
  nudgeFold(deltaMm: number): void {
    const v = Math.min(45, Math.max(0, this.app.cal.cameraFromFoldMm + deltaMm));
    this.app.calibration.update({ cameraFromFoldMm: v });
    this.emit();
  }
  private foldPrev: { hero: ProofScene['hero']; variant: ProofScene['variant'] } | null = null;
  /** the fold-offset column is on stage (直線對齊) */
  get foldAligning(): boolean {
    return this.foldPrev !== null;
  }
  /** show a straight vertical column crossing the crease while aligning (restored afterwards) */
  beginFoldAlign(): void {
    if (this.foldPrev) return;
    const ps = this.app.scenes.proof as ProofScene;
    this.foldPrev = { hero: ps.hero, variant: ps.variant };
    if (this.app.active.id !== 'proof') this.app.setScene('proof');
    ps.setMotion('P01 站立柱體');
    ps.setHero('geometry');
  }
  confirmFold(aligned: boolean): void {
    this.app.calibration.update({ cameraFoldAligned: aligned });
    this.foldStepDone = true;
    const ps = this.app.scenes.proof as ProofScene;
    if (this.foldPrev) {
      ps.setMotion(this.foldPrev.variant);
      ps.setHero(this.foldPrev.hero);
      this.foldPrev = null;
    }
    this.emit();
  }
  foldStepDone = false;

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
    const changed = app.cal.cameraSideWhenUp !== up;
    app.calibration.update({ cameraSideWhenUp: up });
    if (changed) this.invalidateCentre('camera side changed');
    // a forced (explicitly re-confirmed) override wins; otherwise the detection is kept so a later
    // contradiction on the same panel is still caught (redoCamera() is the exit)
    if (force) this.lastInferred = 'unknown';
  }

  /**
   * Leave setup (global skip / 繼續展示): stop every unfinished measurement, drop late samples and
   * restore the scene swapped for alignment. Nothing is written as calibrated (D04 F2).
   */
  cancelSession(): void {
    if (this.axisActive) {
      this.axisActive = false;
      this.calibrator.reset();
      this.axisStatus = null;
    }
    this.centre = null;
    this.direction = null;
    this.side = { ...this.side, collecting: false };
    if (this.foldPrev) {
      const ps = this.app.scenes.proof as ProofScene;
      ps.setMotion(this.foldPrev.variant);
      ps.setHero(this.foldPrev.hero);
      this.foldPrev = null;
    }
  }

  /** §C12 R27: an advanced redo waiting for the camera in use to be known (the camera is not live yet) */
  private redoPending = false;
  private applyPendingRedo(): void {
    if (!this.redoPending || this.app.tracking.camera.state !== 'active') return;
    this.redoPending = false;
    this.app.calibration.updateCamera(this.camRole, { axisCalibrated: false, directionConfirmed: false, centreCalibrated: false, centreBasisWmm: null, xCorrectionMm: 0, xGain: 1, axisPanel: null }, false);
  }
  /** the steps that calibrate this device: the quick visual ones judge straight lines across the fold — one screen has none */
  get calibrationStep(): 'camera' | 'vcal' {
    return this.mode === 'normal' && this.app.layout.mode === 'dual' ? 'vcal' : 'camera';
  }
  /** start the camera step over (axis + side) — the escape from any camera-position FAIL */
  redoCamera(next: 'camera' | 'vcal' = this.calibrationStep): void {
    const app = this.app;
    this.purpose = 'calibrate'; // also from the show's viewing-position panel: the result is committed and ends on 校準完成
    this.runResult = null;
    this.camCheck = null;
    // R21: a recalibration is a DRAFT — the stored setting stays until the new one succeeds (cancel / failure /
    // reload keep it). The quick visual steps start from the current values; the advanced axis test starts clean
    // (inside the draft) because whichever camera is used next must redo it.
    app.calibration.beginDraft();
    if (next === 'camera') {
      // §C12 R27: only the camera in use is recalibrated — other cameras' profiles are never touched (the commit
      // restores them too, see CalibrationStore.commitDraft(role)). The camera SIDE is a physical fact chosen up front
      // (Directive 04): kept; changed on the side step.
      // The role is only known while the camera is live (after a reload it is a default until the stream starts):
      // a redo of a camera that is not live yet is applied to the camera that becomes live (tick).
      this.redoPending = true;
      this.applyPendingRedo();
    }
    this.cancelSession();
    this.lastInferred = 'unknown';
    this.inferredPanel = null;
    this.axisActive = false;
    this.axisStatus = null;
    this.calibrator.reset();
    this.side = { collecting: false, xs: [], until: 0, inferred: 'unknown' };
    this.go(next);
  }

  // ---- per-frame --------------------------------------------------------------------------
  tick(now: number): void {
    const app = this.app;
    const t = app.tracking;
    if (this.step === 'vcal') this.vcalTick(now);
    if (this.redoPending) {
      if (!this.app.calibration.drafting) this.redoPending = false; // the run ended (cancel / leave) before the camera was live
      else this.applyPendingRedo();
    }
    const rf = t.rawFace;
    const fresh = rf && now - rf.t < 300;
    // axis calibration: one sample per CAMERA FRAME (frameTs), never per render tick
    if (this.axisActive && this.axisRole !== null && t.identity.role !== this.axisRole) {
      this.axisStatus = this.calibrator.abort('校準途中轉咗鏡頭，結果作廢，請重新開始');
      this.axisActive = false; // nothing saved
      this.emit();
    } else if (this.axisActive) {
      if (fresh && t.stats.status === 'tracking') this.axisStatus = this.calibrator.push({ frameTs: rf!.frameTs, eye: rf!.eyeMid, mouth: rf!.mouth, aspect: rf!.aspect, ipd: rf!.ipd });
      else {
        this.calibrator.faceLost();
        this.axisStatus = this.calibrator.status();
      }
      const res = this.axisStatus.result;
      if (this.axisStatus.state === 'DONE' && res) {
        this.axisActive = false;
        // provisional until the user passes the direction self-check
        app.calibration.updateCamera(t.identity.role, { rotation: res.rotation, mirrorX: res.mirrorX, axisCalibrated: true, axisVersion: AXIS_CAL_VERSION, directionConfirmed: false, axisPanel: app.layout.cameraMount?.panel ?? 'upper', calibrationLevel: null }, false); // D08: the advanced path is a full calibration
        // samples computed with the previous mapping are stale from here on
        t.invalidate('axis calibration result');
        this.centreRefCx = res.centreCx;
        this.beginCentre(); // RETURN_TO_CENTRE
      } else if (this.axisStatus.state === 'FAILED') this.axisActive = false; // nothing saved
      // re-render only when something the user sees changes (a full re-render per camera frame
      // could swallow taps)
      const key = `${this.axisStatus.state}|${this.axisStatus.hint}|${Math.round(this.axisStatus.progress * 5)}|${this.axisActive}`;
      if (key !== this.axisKey) {
        this.axisKey = key;
        this.emit();
      }
    }
    // the physical SCALE changed since the centre was measured (same session OR after a restart: the basis is
    // persisted) → the lens x moved: the correction is stale (D04 F3, review H-1). Another viewport (landscape, the outer
    // display, a narrow window) is not a scale change: the stored calibration is kept and READY waits (guidanceInput)
    if (this.centreFitNow(app.cal.cameraProfiles[t.identity.role]) === 'stale') this.invalidateCentre('physical model width changed since the centre was measured');
    // session measurements belong to the camera step only: after leaving it nothing is measured or
    // written in the background (D04 F2)
    if (this.step !== 'camera' && (this.centre || this.direction)) {
      this.centre = null;
      this.direction = null;
    }
    // epoch moved without a mapping change (camera restart, identity re-resolve): keep the session
    // phase alive with the SAME origin; a real mapping change restarts the centre (review M-1)
    if (this.direction && this.direction.epoch !== t.epoch) {
      if (mappingKey(app.cal, t.identity.role) === this.dirKey) {
        const d = new DirectionCheck(this.direction.origin, t.epoch);
        d.min = this.direction.min;
        d.max = this.direction.max;
        this.direction = d;
      } else this.beginCentre();
    }
    if (this.centre && (this.centre.state === 'SETTLING' || this.centre.state === 'COLLECTING') && this.centre.epoch !== t.epoch) this.beginCentre();
    // RETURN_TO_CENTRE → centre baseline (fresh samples of the CURRENT epoch only)
    const rw = t.rawWorld;
    {
      const cp = app.cal.cameraProfiles[t.identity.role];
      // after a reload the session phases are gone: re-acquire the centre before the direction check
      const centreMissing = app.layout.mode === 'dual' && cp.mount !== 'custom' && !cp.centreCalibrated;
      if (cp.axisCalibrated && (!cp.directionConfirmed || centreMissing) && !this.axisActive && !this.centre && !this.direction && this.step === 'camera') this.beginCentre();
    }
    if (this.centre && rw && (this.centre.state === 'SETTLING' || this.centre.state === 'COLLECTING') && t.stats.status === 'tracking') {
      const st = this.centre.push({ frameTs: rw.frameTs, epoch: rw.epoch, world: rw.world, uprightCx: rw.uprightCx });
      if (st === 'DONE') this.applyCentre(true);
    }
    // direction self-check: same origin + same per-frame source as the indicator
    if (this.direction && rw && t.stats.status === 'tracking') {
      const was = this.direction.explored;
      this.direction.push({ frameTs: rw.frameTs, epoch: rw.epoch, worldX: rw.world[0] });
      if (this.direction.explored !== was) this.emit();
    }
    {
      const c = this.centre;
      const k = c ? `${c.state}|${c.hint}` : '';
      if (k !== this.centreKey) {
        this.centreKey = k;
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
    if (this.step === 'plane' && this.plane?.stage === 'C') {
      const x = app.eye[0] * 1000;
      if (x < this.plane.min || x > this.plane.max) {
        this.plane = { ...this.plane, min: Math.min(this.plane.min, x), max: Math.max(this.plane.max, x) };
        this.emit();
      }
    }
    // D07 R38 / R38b: the show-entry check (fail-closed for a consumer LIVE entry: no check → a check starts); the gate
    // itself is applied by the tracking manager before the eye is used (R38a)
    if (this.purpose === 'show' && this.inShowFlow()) {
      if (this.liveEntry && !this.camCheck && t.mode === 'LIVE CAMERA') this.camCheck = { state: 'checking' };
      if (this.camCheck) {
        const was = this.camCheck;
        this.revalidateCamCheck();
        if (this.step !== 'crease') this.evalCamCheck();
        if (this.camCheck !== was) this.emit();
      }
    }
    this.syncGate();
    if (this.step !== 'position' && this.step !== 'show') return;
    if (now - this.lastEval < 100) return;
    this.lastEval = now;
    this.updateVolume();
    this.state = this.readiness.evaluate(now, this.guidanceInput());
    // D07 R28: the show is entered only with a verified camera (never with another camera's profile)
    const camOk = this.purpose !== 'show' || (!!this.camCheck && this.verifyCamBinding());
    if (this.step === 'position' && this.state.ready && camOk) {
      if (this.purpose === 'calibrate') {
        bindProfile(app.calibration, t.identity.role, t.identity.deviceId, t.camera.settings?.label || null); // D07 R28: `other` remembers the device
        this.runResult = { kind: 'calibrated', method: 'advanced', confidence: 'high', role: t.identity.role };
      }
      app.calibration.update({ setupComplete: true });
      app.calibration.commitDraft(t.identity.role); // R21: the advanced run succeeded → stored; R27: this camera only
      // Directive 06 AC-UX-06 / 07: calibration success → 校準完成 → Home (never straight into the show)
      this.go(afterReady(this.purpose));
    }
    this.emit();
  }

  /** does the stored screen-centre correction belong to the view shown now? (review 2026-12-22 V01) */
  private centreFitNow(cp: CameraProfile): CentreFit {
    const { cal, scale, layout } = this.app;
    return centreFit(cp, { widthMm: layout.viewportM.w * 1000, fullPanelPortrait: cal.deviceProfile === 'iphone-duo-inner' && scale.status !== 'ADJUST' && scale.layoutH >= scale.layoutW });
  }

  guidanceInput(): GuidanceInput {
    const app = this.app;
    const t = app.tracking;
    const st = t.stats;
    // synthetic landmark input (tests) is NEVER live tracking (spec: no simulated data as real tracking)
    const live = t.mode === 'LIVE CAMERA' && !t.synthetic;
    const L = app.layout;
    const v = this.volume;
    const ang = app.angle;
    const rec = this.recommendedAngle;
    const dual = L.mode === 'dual';
    let hinge: { status: CheckStatus; instruction?: string } = { status: 'UNVERIFIED' };
    if (!dual) hinge = { status: 'PASS' }; // one screen: no fold, no angle to confirm (review 2026-12-22 W20)
    else if (ang && (ang.source === 'DIRECT_SENSOR_READING' || ang.source === 'ESTIMATED_ANGLE') && ang.isStale) {
      hinge = { status: 'ADJUST', instruction: '角度感應暫時冇更新，請保持手機穩定' }; // stale never passes (Round-2 N2)
    } else if (ang && (ang.source === 'DIRECT_SENSOR_READING' || ang.source === 'ESTIMATED_ANGLE')) {
      const d = ang.angleDegrees - rec;
      if (Math.abs(d) <= 6) hinge = { status: ang.source === 'DIRECT_SENSOR_READING' ? 'PASS' : 'UNVERIFIED' };
      else hinge = { status: 'ADJUST', instruction: d < 0 ? '請將手機再打開少少' : '請將手機稍微合埋少少' };
    } else if (!ang || ang.source === 'UNAVAILABLE' || ang.source === 'FIXED_ANGLE') hinge = { status: 'FAIL', instruction: '請確認手機摺疊角度' }; // ASSUMED never passes (Reviewer C L-8)
    const cp = app.cal.cameraProfiles[t.identity.role];
    const mount = L.cameraMount;
    // confirmed side contradicted by the automatic inference (as seen now) → FAIL (Reviewer B M-3)
    const contradicted = dual && mount?.sideConfirmed && this.lastInferred !== 'unknown' && this.inferredPanel === mount.panel && mount.side !== this.lastInferred;
    const axisStale = live && cp.axisCalibrated && cp.axisPanel !== null && mount && cp.axisPanel !== mount.panel; // B M-2
    // the screen-centre compensation must be complete for THIS side and scale (review H-2): skipped /
    // rejected / kept-against-the-measurement compensation can never reach READY (persisted flag)
    const centreMissing = dual && cp.mount !== 'custom' && cp.axisCalibrated && cp.directionConfirmed && !cp.centreCalibrated;
    const otherViewport = this.centreFitNow(cp) === 'other-viewport';
    const cameraPosition: CheckStatus = otherViewport && !contradicted && !axisStale ? 'ADJUST' : !dual ? 'UNVERIFIED' : contradicted || axisStale ? 'FAIL' : centreMissing ? 'ADJUST' : cp.mount === 'custom' ? 'UNVERIFIED' : mount?.sideConfirmed ? 'UNVERIFIED' : 'FAIL';
    // axis: only a current-method calibration that passed validation AND the direction self-check
    const axis: CheckStatus = !live ? 'UNAVAILABLE' : cp.axisCalibrated && cp.axisVersion === AXIS_CAL_VERSION && cp.directionConfirmed ? 'UNVERIFIED' : 'FAIL';
    const cameraIdentity: CheckStatus = !live ? 'UNAVAILABLE' : t.identity.identified ? (t.identity.role === 'inner' ? 'PASS' : 'UNVERIFIED') : 'UNVERIFIED';
    const device: CheckStatus = app.cal.deviceConfirmed ? (this.recognition.confidence >= 0.9 ? 'PASS' : 'UNVERIFIED') : 'FAIL';
    const eyeRel = live && st.status === 'tracking' ? ([app.eye[0] - L.stageAnchor[0], app.eye[1] - L.stageAnchor[1], app.eye[2] - L.stageAnchor[2]] as [number, number, number]) : null;
    // F-05: ONE 3D score for the actual eye (not three independent ranges)
    const pts = (app.scenes.proof as ProofScene).proofPoints;
    const sc = eyeRel && pts.length ? scoreEye(L, app.eye, { points: pts, topIndex: pts.length - 1 }, cp.hfovDeg, t.uprightAspect(), L.stageAnchor) : null;
    this.positionScore = sc ? sc.score : null;
    const best = v?.best.eye;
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
      // Directive 04 WP-03: the resolver's verdict on the PHYSICAL scale (never a fixed 669 rule)
      geometry: dual && this.app.cal.deviceProfile === 'iphone-duo-inner' ? (app.scale.status === 'ADJUST' ? 'ADJUST' : app.scale.status === 'UNVERIFIED' ? 'UNVERIFIED' : 'PASS') : 'PASS',
      visibility: sc ? (sc.crosses ? 'PASS' : 'ADJUST') : 'UNAVAILABLE',
      position: sc ? { score: sc.score, good: GOOD_SCORE, towardBest: best ? [best[0] - app.eye[0], best[1] - app.eye[1], best[2] - app.eye[2]] : null } : null,
      axis,
      trackingHz: st.hz,
      latencyMs: live && st.status === 'tracking' ? st.latencyMs : null,
      simulated: !live,
      lowLight: live && st.lowLight,
      hinge,
      device,
      cameraPosition,
      otherViewport,
      oneScreen: !dual,
      cameraIdentity,
      projectionValid,
      fps: app.perf.fps,
    };
  }
}

