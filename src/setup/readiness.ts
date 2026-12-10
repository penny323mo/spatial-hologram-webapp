/**
 * SpatialReadinessEngine + ViewingPositionGuidanceEngine.
 * Each check has a status; READY requires all REQUIRED checks to be PASS (or an explicitly allowed
 * guided/estimated status) continuously for a stability window. Hysteresis + debouncing prevent
 * flicker; only ONE instruction (highest priority) is shown at a time.
 */
export type CheckStatus = 'PASS' | 'ADJUST' | 'UNVERIFIED' | 'UNAVAILABLE' | 'FAIL';
export type CheckId =
  | 'device' | 'geometry' | 'orientation' | 'hinge' | 'cameraIdentity' | 'cameraPosition' | 'face' | 'eyes'
  | 'distance' | 'horizontal' | 'vertical' | 'lighting' | 'stability' | 'projection' | 'visibility' | 'latency';

export interface Check {
  id: CheckId;
  status: CheckStatus;
  /** short Traditional-Chinese instruction when not PASS */
  instruction?: string;
  /** priority for the single instruction (lower = more urgent) */
  priority: number;
  detail?: string;
}

export interface ReadinessState {
  ready: boolean;
  /** 'sensor' only if every geometry input came from a verified sensor (never true on the web today) */
  kind: 'guided' | 'sensor' | null;
  checks: Check[];
  instruction: string | null;
  stableForMs: number;
}

/** Two-threshold hysteresis on a scalar error (|err| ≤ enter → PASS; |err| ≥ exit → ADJUST). */
export class Hysteresis {
  private passing = false;
  constructor(
    private enter: number,
    private exit: number,
  ) {}
  update(absErr: number): boolean {
    if (this.passing && absErr >= this.exit) this.passing = false;
    else if (!this.passing && absErr <= this.enter) this.passing = true;
    return this.passing;
  }
  reset(): void {
    this.passing = false;
  }
}

export interface GuidanceInput {
  faceTracked: boolean;
  trackingConfidence: number;
  /** eye relative to the stage centre, metres (x right, y up, z toward viewer) */
  eyeRel: [number, number, number] | null;
  /** recommended ranges (from ViewingVolume), metres */
  distance: [number, number];
  height: [number, number];
  lateral: [number, number];
  /** absolute scale trustworthy enough to print centimetres */
  scaleTrusted: boolean;
  lowLight: boolean;
  hinge: { status: CheckStatus; instruction?: string };
  device: CheckStatus;
  cameraPosition: CheckStatus;
  cameraIdentity: CheckStatus;
  projectionValid: boolean;
  fps: number;
  /** landscape on a Duo → FAIL (fold would be vertical) */
  orientation?: CheckStatus;
  /** split view / Display Zoom: viewport not the full inner panel width */
  geometry?: CheckStatus;
  /** proof object crosses the fold from the current eye (top on upper, feet on lower) */
  visibility?: CheckStatus;
}

const cm = (m: number) => Math.round(m * 100);

export class ReadinessEngine {
  private hDist = new Hysteresis(0, 0.04);
  private hLat = new Hysteresis(0, 0.03);
  private hHeight = new Hysteresis(0, 0.04);
  private readySince: number | null = null;
  private lostSince: number | null = null;
  private wasReady = false;
  stableMs = 1800;
  reacquireGraceMs = 800;

  evaluate(now: number, g: GuidanceInput): ReadinessState {
    const checks: Check[] = [];
    checks.push({ id: 'device', status: g.device, priority: 0, instruction: g.device === 'PASS' ? undefined : '請確認裝置及擺放方式' });
    checks.push({ id: 'orientation', status: g.orientation ?? 'PASS', priority: 0.5, instruction: g.orientation === 'FAIL' ? '請將手機轉返直向（摺位要橫向）' : undefined });
    checks.push({ id: 'geometry', status: g.geometry ?? 'PASS', priority: 0.6, instruction: g.geometry === 'ADJUST' ? '畫面闊度唔係完整內屏：請關閉分割畫面同「顯示縮放」，用全螢幕 Safari 或加到主畫面' : undefined });
    checks.push({ id: 'hinge', status: g.hinge.status, priority: 1, instruction: g.hinge.instruction });
    checks.push({ id: 'cameraIdentity', status: g.cameraIdentity, priority: 2, instruction: g.cameraIdentity === 'PASS' ? undefined : '請確認使用緊內屏鏡頭' });
    checks.push({ id: 'cameraPosition', status: g.cameraPosition, priority: 3, instruction: g.cameraPosition === 'FAIL' ? '鏡頭位置需要重新設定' : undefined });
    checks.push({ id: 'lighting', status: g.lowLight ? 'ADJUST' : 'PASS', priority: 4, instruction: g.lowLight ? '環境太暗，請開燈，或者喺「設定 → 人面補光」開啟補光' : undefined });
    const face: CheckStatus = g.faceTracked ? (g.trackingConfidence >= 0.4 ? 'PASS' : 'ADJUST') : 'FAIL';
    checks.push({ id: 'face', status: face, priority: 5, instruction: face === 'PASS' ? undefined : '請望向手機，確保個樣喺鏡頭範圍內' });
    if (g.eyeRel) {
      const [x, y, z] = g.eyeRel;
      const dist = Math.hypot(x, y, z);
      const errOf = (v: number, [lo, hi]: [number, number]) => (v < lo ? v - lo : v > hi ? v - hi : 0);
      const dErr = errOf(dist, g.distance);
      const xErr = errOf(x, g.lateral);
      const yErr = errOf(y, g.height);
      const dOk = this.hDist.update(Math.abs(dErr));
      const xOk = this.hLat.update(Math.abs(xErr));
      const yOk = this.hHeight.update(Math.abs(yErr));
      const amt = (e: number) => (g.scaleTrusted ? `約 ${Math.max(1, cm(Math.abs(e)))} 厘米` : '少少');
      checks.push({ id: 'distance', status: dOk ? 'PASS' : 'ADJUST', priority: 6, instruction: dOk ? undefined : dErr > 0 ? `請靠近${amt(dErr)}` : `請向後移${amt(dErr)}`, detail: `${cm(dist)} cm` });
      checks.push({ id: 'horizontal', status: xOk ? 'PASS' : 'ADJUST', priority: 7, instruction: xOk ? undefined : xErr > 0 ? `請向左移${amt(xErr)}` : `請向右移${amt(xErr)}` });
      checks.push({ id: 'vertical', status: yOk ? 'PASS' : 'ADJUST', priority: 8, instruction: yOk ? undefined : yErr > 0 ? '請降低視線' : '請提高視線' });
    } else {
      for (const id of ['distance', 'horizontal', 'vertical'] as const) checks.push({ id, status: 'UNAVAILABLE', priority: 9 });
    }
    checks.push({ id: 'projection', status: g.projectionValid ? 'PASS' : 'FAIL', priority: 10, instruction: g.projectionValid ? undefined : '投影設定無效，請重新校準' });
    checks.push({ id: 'visibility', status: g.visibility ?? 'UNAVAILABLE', priority: 8.5, instruction: g.visibility === 'ADJUST' ? '請調整視線高度，令物件跨越上下兩塊屏幕' : undefined });
    checks.push({ id: 'latency', status: g.fps >= 24 ? 'PASS' : 'ADJUST', priority: 11 });

    const required: CheckId[] = ['device', 'orientation', 'geometry', 'hinge', 'face', 'distance', 'horizontal', 'vertical', 'projection', ...(g.visibility !== undefined ? (['visibility'] as CheckId[]) : [])];
    // Guided calibration allows user-confirmed (UNVERIFIED) device/hinge/camera position, never FAIL.
    const okStatus = (c: Check) => c.status === 'PASS' || (c.status === 'UNVERIFIED' && ['device', 'hinge', 'cameraPosition', 'cameraIdentity'].includes(c.id));
    const allOk = checks.filter((c) => required.includes(c.id)).every(okStatus) && checks.filter((c) => c.id === 'cameraPosition' || c.id === 'cameraIdentity').every((c) => c.status !== 'FAIL');
    if (allOk) {
      this.lostSince = null;
      this.readySince ??= now;
    } else if (this.wasReady) {
      // re-acquisition grace: brief tracking dropouts do not cancel READY
      this.lostSince ??= now;
      if (now - this.lostSince > this.reacquireGraceMs) {
        this.readySince = null;
        this.wasReady = false;
      }
    } else this.readySince = null;
    const stableForMs = this.readySince === null ? 0 : now - this.readySince;
    const ready = this.wasReady || stableForMs >= this.stableMs;
    this.wasReady = ready && (allOk || (this.lostSince !== null && now - this.lostSince <= this.reacquireGraceMs));
    const pending = checks.filter((c) => !okStatus(c) && c.instruction).sort((a, b) => a.priority - b.priority);
    const instruction = pending[0]?.instruction ?? (allOk && !ready ? '位置合適，請保持兩秒' : null);
    const sensorBacked = checks.every((c) => c.status !== 'UNVERIFIED');
    return { ready, kind: ready ? (sensorBacked ? 'sensor' : 'guided') : null, checks, instruction, stableForMs };
  }

  reset(): void {
    this.readySince = null;
    this.lostSince = null;
    this.wasReady = false;
    this.hDist.reset();
    this.hLat.reset();
    this.hHeight.reset();
  }
}
