/**
 * WP-AXIS-RECOVERY — motion-driven, stability-gated camera-axis calibration (Directive 03 §2).
 *
 * Replaces the time-phase average method (which returned a confidently WRONG mirror under normal
 * human reaction delay — see tests/unit/axis-regression.test.ts).
 *
 * States: CENTRE → LEFT → RETURN_1 → RIGHT → RETURN_2 → VALIDATE → DONE | FAILED
 *  - Every phase completes on DETECTED MOVEMENT + STABILITY, never on a timer. Timeouts only raise
 *    hints (and, if very long, ask for a restart) — they never complete a phase.
 *  - Samples are keyed by the camera FRAME timestamp: a frame seen in several render ticks counts once.
 *  - The raw sign is never assumed: LEFT/RIGHT endpoints are recorded as displacements from the
 *    centre baseline in the upright frame; the mapping is derived from them.
 *  - Endpoints must be on OPPOSITE sides with comparable magnitude; otherwise FAILED.
 *  - Head turn without translation is rejected (inter-ocular distance shrinks, centre barely moves).
 *  - VALIDATE uses a NEW movement (different samples) and checks the candidate mapping makes the
 *    world-space eye X decrease when the user moves to their left.
 */
import { uprightPoint } from '../tracking/head-estimator';
import { rotationFromFace, type Rotation } from './axis-calibration';

export interface FaceFrame {
  /** camera frame timestamp (ms) — unique per frame */
  frameTs: number;
  /** raw normalised eye midpoint and mouth (unrotated camera frame) */
  eye: { x: number; y: number };
  mouth: { x: number; y: number };
  /** frame aspect (w/h) */
  aspect: number;
  /** inter-ocular distance in raw normalised units (for yaw / distance plausibility) */
  ipd: number;
}

export type CalState = 'CENTRE' | 'LEFT' | 'RETURN_1' | 'RIGHT' | 'RETURN_2' | 'VALIDATE' | 'DONE' | 'FAILED';

export interface CalResult {
  rotation: Rotation;
  mirrorX: boolean;
  /** normalised horizontal travel |L − R| in the upright frame */
  travel: number;
  /** 0..1 — symmetry of L/R, centre consistency, validation margin */
  confidence: number;
  centreDrift: number;
  /** upright normalised x where the viewer sat in the CENTRE phase (screen centre, Directive 04) */
  centreCx: number;
}

export interface CalStatus {
  state: CalState;
  /** short Traditional-Chinese prompt for the user */
  prompt: string;
  /** optional hint after a long wait / a detected problem */
  hint: string | null;
  /** progress inside the current phase 0..1 (displacement relative to the required travel) */
  progress: number;
  result: CalResult | null;
  failure: string | null;
}

export const CAL_PARAMS = {
  /** frames needed to accept a stable position (minimum, at any camera rate) */
  stableFrames: 4,
  /** camera-time window a position must stay still for (frame-rate independent) */
  stillMs: 350,
  /** max spread (upright-normalised) of the last `stableFrames` positions to count as still */
  stillSpread: 0.012,
  /** minimum lateral displacement (normalised frame width) for an endpoint */
  minTravel: 0.06,
  /** centre tolerance: |displacement| below this counts as back at centre */
  centreTol: 0.035,
  /** validation needs at least this displacement in the requested direction */
  validateTravel: 0.03,
  /** hint after this long without progress (ms of CAMERA time) */
  hintAfterMs: 6000,
  /** inter-ocular shrink ratio that indicates a head TURN instead of a translation */
  yawShrink: 0.82,
  /** L/R magnitude ratio limits (overshoot / partial movement tolerance) */
  minSymmetry: 0.3,
};

const NOT_ENOUGH = '未偵測到足夠移動：請慢慢平移成個頭，移動大約一個頭咁闊';
const PROMPTS: Record<CalState, string> = {
  CENTRE: '請坐喺螢幕正中央，望住中央標記，保持唔郁（唔使移近鏡頭）',
  LEFT: '請將頭部平移到你自己嘅左邊（成個頭移，唔好只係轉頭），然後停定',
  RETURN_1: '好！請返返中間，停定',
  RIGHT: '而家請將頭部平移到你自己嘅右邊，然後停定',
  RETURN_2: '好！請再返返中間，停定',
  VALIDATE: '驗證方向：請再向你嘅左邊移少少，然後停定',
  DONE: '方向校正完成',
  FAILED: '校正失敗，請重新開始',
};

export class AxisCalibrator {
  state: CalState = 'CENTRE';
  private frames: FaceFrame[] = [];
  private lastTs = -Infinity;
  private phaseStartTs: number | null = null;
  private rotVotes: Rotation[] = [];
  private rotation: Rotation | null = null;
  private baseline: { cx: number; cy: number; ipd: number } | null = null;
  private left: number | null = null;
  private right: number | null = null;
  private returned: number[] = [];
  private candidate: { mirrorX: boolean; rotation: Rotation } | null = null;
  /** stable position where VALIDATE started — the check is measured from HERE, not from the baseline */
  private validateFrom: number | null = null;
  private maxDisp = 0;
  private hint: string | null = null;
  private failure: string | null = null;
  private result: CalResult | null = null;
  /** frames dropped as duplicates (same camera frame seen in several render ticks) */
  duplicates = 0;

  constructor(private readonly p = CAL_PARAMS) {}

  reset(): void {
    Object.assign(this, new AxisCalibrator(this.p));
  }

  status(): CalStatus {
    const need = this.state === 'VALIDATE' ? this.p.validateTravel : this.p.minTravel;
    return {
      state: this.state,
      prompt: PROMPTS[this.state],
      hint: this.hint,
      progress: this.state === 'LEFT' || this.state === 'RIGHT' || this.state === 'VALIDATE' ? Math.min(1, this.maxDisp / need) : 0,
      result: this.result,
      failure: this.failure,
    };
  }

  /** feed one face observation; frames with an already-seen timestamp are ignored */
  push(f: FaceFrame): CalStatus {
    if (this.state === 'DONE' || this.state === 'FAILED') return this.status();
    if (f.frameTs <= this.lastTs) {
      this.duplicates++;
      return this.status();
    }
    this.lastTs = f.frameTs;
    this.phaseStartTs ??= f.frameTs;
    this.frames.push(f);
    if (this.frames.length > 60) this.frames.shift();
    this.step(f);
    const st = this.state as CalState; // step() may have changed it
    if (st !== 'DONE' && st !== 'FAILED' && f.frameTs - (this.phaseStartTs ?? f.frameTs) > this.p.hintAfterMs && (!this.hint || this.hint === NOT_ENOUGH))
      this.hint =
        st === 'CENTRE'
          ? '偵測唔到穩定位置：請坐定，確保個樣喺鏡頭範圍內'
          : st === 'RETURN_1' || st === 'RETURN_2'
            ? '未返到起點：請返去最開始坐嘅位置停定；如果唔記得，撳「重新開始」'
            : this.status().progress < 1
              ? NOT_ENOUGH
              : this.frames.filter((q) => q.frameTs >= f.frameTs - this.p.stillMs).length < this.p.stableFrames
                ? '移動夠喇，但追蹤太慢：請改善光線或者關閉其他 app'
                : '移動夠喇，請停定唔好郁';
    return this.status();
  }

  /** face lost: never completes anything; just a hint */
  faceLost(): void {
    this.hint = '搵唔到人面，請望返手機';
  }

  private up(f: FaceFrame): { cx: number; cy: number } {
    const H = 1000;
    const u = uprightPoint(f.eye, H * f.aspect, H, this.rotation ?? 0);
    return { cx: u.x / u.w, cy: u.y / u.h };
  }

  /** last N frames are still (small spread) */
  private stillAt(): { cx: number; cy: number; ipd: number } | null {
    // window defined in CAMERA TIME, not frame count: at 60 Hz eight frames are only 133 ms, during
    // which a slow movement drifts less than stillSpread and was mistaken for a stop.
    const end = this.frames[this.frames.length - 1]?.frameTs;
    if (end === undefined) return null;
    const win = this.frames.filter((f) => f.frameTs >= end - this.p.stillMs);
    if (win.length < this.p.stableFrames) return null;
    // the window must actually span stillMs (frames before it exist in this phase)
    if (this.frames.length === win.length || end - win[0].frameTs < this.p.stillMs * 0.85) return null;
    const last = win.map((f) => ({ ...this.up(f), ipd: f.ipd }));
    const xs = last.map((q) => q.cx);
    const ys = last.map((q) => q.cy);
    if (Math.max(...xs) - Math.min(...xs) > this.p.stillSpread || Math.max(...ys) - Math.min(...ys) > this.p.stillSpread) return null;
    const m = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
    return { cx: m(xs), cy: m(ys), ipd: m(last.map((q) => q.ipd)) };
  }

  private enter(s: CalState): void {
    this.state = s;
    this.phaseStartTs = null;
    this.maxDisp = 0;
    this.hint = null;
    this.frames = this.frames.slice(-1);
  }

  /** abort from outside (e.g. the camera changed mid-run); nothing is saved */
  abort(why: string): CalStatus {
    this.fail(why);
    return this.status();
  }

  private fail(why: string): void {
    this.failure = why;
    this.state = 'FAILED';
  }

  private step(f: FaceFrame): void {
    if (this.state === 'CENTRE') {
      this.rotVotes.push(rotationFromFace(f.eye, f.mouth, f.aspect));
      if (this.rotVotes.length < this.p.stableFrames) return;
      const counts = new Map<Rotation, number>();
      this.rotVotes.slice(-20).forEach((r) => counts.set(r, (counts.get(r) ?? 0) + 1));
      const [rot, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
      if (n / Math.min(20, this.rotVotes.length) < 0.8) return; // face orientation not yet consistent
      this.rotation = rot;
      const s = this.stillAt();
      if (!s) return;
      this.baseline = s;
      this.enter('LEFT');
      return;
    }
    const b = this.baseline!;
    const cur = this.up(f);
    const ref = this.state === 'VALIDATE' ? this.validateFrom! : b.cx;
    const d = cur.cx - ref;
    const ad = Math.abs(d);
    this.maxDisp = Math.max(this.maxDisp, ad);
    // head TURN without translation: eye distance shrinks while the centre barely moves
    if ((this.state === 'LEFT' || this.state === 'RIGHT' || this.state === 'VALIDATE') && f.ipd < b.ipd * this.p.yawShrink && ad < this.p.minTravel)
      this.hint = '似乎係轉頭：請成個頭平移，唔好只係轉向';
    if (this.state === 'LEFT' || this.state === 'RIGHT') {
      if (ad < this.p.minTravel) return; // not moved far enough yet (reaction delay, slow motion…)
      const s = this.stillAt();
      if (!s) return; // still moving (overshoot settles here)
      const disp = s.cx - b.cx;
      if (Math.abs(disp) < this.p.minTravel) return; // came back before settling
      if (this.state === 'LEFT') {
        this.left = disp;
        this.enter('RETURN_1');
      } else {
        if (this.left === null || Math.sign(disp) === Math.sign(this.left)) {
          this.fail('左右兩次移動方向一樣：請確認向自己嘅右邊移動，然後重新開始');
          return;
        }
        const sym = Math.min(Math.abs(disp), Math.abs(this.left)) / Math.max(Math.abs(disp), Math.abs(this.left));
        if (sym < this.p.minSymmetry) {
          this.fail('左右移動幅度差太遠：請兩邊移動差唔多距離，然後重新開始');
          return;
        }
        this.right = disp;
        this.enter('RETURN_2');
      }
      return;
    }
    if (this.state === 'RETURN_1' || this.state === 'RETURN_2') {
      if (ad > this.p.centreTol) return;
      const s = this.stillAt();
      if (!s) return;
      this.returned.push(s.cx - b.cx);
      if (this.state === 'RETURN_1') this.enter('RIGHT');
      else {
        // candidate mapping from L/R. x_cam = s·(cx − W/2); viewer LEFT ⇒ world X decreases ⇒ s·dL < 0
        const mirrorX = this.left! > 0;
        this.candidate = { mirrorX, rotation: this.rotation ?? 0 };
        this.validateFrom = s.cx;
        this.enter('VALIDATE');
      }
      return;
    }
    if (this.state === 'VALIDATE') {
      // independent movement: NEW samples (frames were cleared on entering VALIDATE)
      if (ad < this.p.validateTravel) return;
      const s = this.stillAt();
      if (!s) return;
      const disp = s.cx - this.validateFrom!;
      const sgn = this.candidate!.mirrorX ? -1 : 1;
      const worldDx = sgn * disp; // camera-space x change under the candidate mapping (∝ world X)
      if (worldDx >= 0) {
        this.fail('驗證失敗：方向同校正結果唔一致，請重新開始');
        return;
      }
      const L = this.left!;
      const R = this.right!;
      const sym = Math.min(Math.abs(L), Math.abs(R)) / Math.max(Math.abs(L), Math.abs(R));
      const drift = Math.max(...this.returned.map(Math.abs));
      this.result = {
        rotation: this.candidate!.rotation,
        mirrorX: this.candidate!.mirrorX,
        travel: Math.abs(L - R),
        confidence: Math.max(0, Math.min(1, sym * (1 - drift / this.p.centreTol / 2) * Math.min(1, Math.abs(disp) / this.p.minTravel + 0.5))),
        centreDrift: drift,
        centreCx: b.cx,
      };
      this.state = 'DONE';
    }
  }
}
