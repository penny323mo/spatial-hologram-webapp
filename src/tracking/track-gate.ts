/**
 * T1-R11 / R14 / R15 tracking scheduler: which camera frames to run the face model on.
 *
 * R11: a due-time schedule on the frames' capture times that keeps the remainder (tolerance = half a camera
 * period), so the long-run rate is min(camera fps, target); before, `now − lastDetect ≥ 1000 / targetHz − 2`
 * dropped every other frame whenever the camera period did not fit the budget.
 * R14: an UPSHIFT (higher target) pulls the deadline in to `last processed + new budget` — the next camera
 * frame is processed at once instead of waiting out the old, longer budget (15 → 30 Hz waited 66.7 ms,
 * 5 → 30 Hz 200 ms). A stall still restarts the schedule from now (no catch-up burst).
 * R15: a frame IDENTITY (rVFC capture time, else the video element's decoded-frame counter or media time)
 * guards against running the model twice on the same picture; an identity that goes backwards is a new
 * timeline (camera restart / resume) and is accepted.
 */
export class TrackGate {
  private due = -Infinity;
  private lastAccepted = -Infinity;
  private lastBudget = Infinity;
  private lastFrameTs = -Infinity;
  private lastId: number | undefined;

  reset(): void {
    this.due = -Infinity;
    this.lastAccepted = -Infinity;
    this.lastBudget = Infinity;
    this.lastFrameTs = -Infinity;
    this.lastId = undefined;
  }

  /**
   * frameTs = capture time of the frame (ms, monotonic clock); cameraPeriodMs = camera frame period estimate;
   * frameId = identity of the picture when the timestamp alone cannot prove a new frame (timer fallback).
   */
  accept(frameTs: number, targetHz: number, cameraPeriodMs: number, frameId?: number): boolean {
    if (frameId !== undefined) {
      if (frameId === this.lastId) return false; // the same picture again → never re-processed
    } else if (frameTs <= this.lastFrameTs) return false;
    const budget = 1000 / Math.max(1, targetHz);
    // R14: upshift → the new, shorter budget counts from the last processed frame
    if (budget < this.lastBudget) this.due = Math.min(this.due, this.lastAccepted + budget);
    this.lastBudget = budget;
    const tol = Math.min(cameraPeriodMs, budget) / 2;
    if (frameTs < this.due - tol) return false;
    // behind by more than one budget (stall, first frame) → fresh schedule from now, never a burst
    this.due = frameTs - this.due > budget ? frameTs + budget : this.due + budget;
    this.lastAccepted = frameTs;
    this.lastFrameTs = frameTs;
    this.lastId = frameId;
    return true;
  }
}

/** what the timer fallback can observe about the frame a <video> shows now (no rVFC) */
export interface FrameProbe {
  /** `getVideoPlaybackQuality().totalVideoFrames` */
  counter?: number;
  /** `currentTime` */
  mediaTime?: number;
  /** signature of the picture itself (small grey thumbnail); undefined when it cannot be taken */
  content?: () => number | undefined;
}
export type FrameIdSource = 'frames' | 'content' | 'mediaTime' | 'none';

const fin = (x: number | undefined): x is number => typeof x === 'number' && Number.isFinite(x);

/**
 * R16: stateful frame identity for the timer fallback (R15 trusted any finite counter — one stuck at 0 stopped
 * tracking). The decoded-frame counter is trusted while it advances; `currentTime` moving STALL_EVIDENCE times
 * with no counter change marks the counter STALLED and the picture's own content signature takes over (identical
 * pixels = the same picture, so skipping it loses nothing); the counter is trusted again when it advances.
 * `currentTime` alone is not proof of a new decoded frame: it is the stall evidence and, when no signature can be
 * taken, the last resort ('mediaTime', limitation); nothing at all → 'none' (wall clock, limitation).
 * One decision per tick; the returned id is a sequence number that advances only on evidence of a new frame.
 */
export class FrameIdentity {
  static readonly STALL_EVIDENCE = 3;
  source: FrameIdSource = 'none';
  /** source changes after the first frame */
  transitions = 0;
  /** times the counter was declared stalled */
  stalls = 0;
  private seq = 0;
  private started = false;
  private lastCounter: number | undefined;
  private lastTime: number | undefined;
  private lastContent: number | undefined;
  private stale = 0;
  private stalled = false;

  reset(): void {
    this.source = 'none';
    this.transitions = 0;
    this.stalls = 0;
    this.started = false;
    this.lastCounter = this.lastTime = this.lastContent = undefined;
    this.stale = 0;
    this.stalled = false;
  }

  next(p: FrameProbe): { id: number; source: FrameIdSource } {
    const hasCounter = fin(p.counter);
    const hasTime = fin(p.mediaTime);
    const counterMoved = hasCounter && p.counter !== this.lastCounter; // a decrease = camera restart: new frame
    const timeMoved = hasTime && p.mediaTime !== this.lastTime;
    if (counterMoved) {
      this.stale = 0;
      this.stalled = false;
    } else if (hasCounter && timeMoved && this.started && !this.stalled && ++this.stale >= FrameIdentity.STALL_EVIDENCE) {
      this.stalled = true;
      this.stalls++;
    }
    const prev = this.source;
    let src: FrameIdSource;
    let fresh: boolean;
    if (hasCounter && !this.stalled) {
      src = 'frames';
      fresh = counterMoved;
      // back from a fallback: the counter may lag the picture already processed → the content decides
      if (fresh && this.started && prev !== 'frames') {
        const h = p.content?.();
        if (fin(h)) {
          fresh = h !== this.lastContent;
          this.lastContent = h;
        }
      }
    } else {
      const h = p.content?.();
      if (fin(h)) {
        src = 'content';
        fresh = h !== this.lastContent;
        this.lastContent = h;
      } else if (hasTime) {
        src = 'mediaTime';
        fresh = timeMoved;
      } else {
        src = 'none';
        fresh = true;
      }
      // just left the counter: this picture may be the one the counter already announced → a baseline only
      if (this.started && prev === 'frames') fresh = false;
    }
    if (this.started && src !== prev) this.transitions++;
    if (!this.started) fresh = true;
    this.started = true;
    this.source = src;
    if (hasCounter) this.lastCounter = p.counter;
    if (hasTime) this.lastTime = p.mediaTime;
    if (fresh) this.seq++;
    return { id: this.seq, source: src };
  }
}
