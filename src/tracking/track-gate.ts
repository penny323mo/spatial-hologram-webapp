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

/** the parts of an HTMLVideoElement used to identify a decoded frame */
export interface VideoLike {
  getVideoPlaybackQuality?: () => { totalVideoFrames: number };
  currentTime?: number;
}

/**
 * R15: identity of the frame currently shown by a <video> (timer fallback, no rVFC): the decoded-frame counter
 * when the browser provides it, else the media time; 'none' → only the wall clock is left (reported in the
 * diagnostics; whether a browser advances these per camera frame is 未確認 on iOS Safari without rVFC).
 */
export function videoFrameId(v: VideoLike): { id: number | undefined; source: 'frames' | 'mediaTime' | 'none' } {
  const q = v.getVideoPlaybackQuality?.();
  if (q && Number.isFinite(q.totalVideoFrames)) return { id: q.totalVideoFrames, source: 'frames' };
  if (typeof v.currentTime === 'number' && Number.isFinite(v.currentTime)) return { id: v.currentTime, source: 'mediaTime' };
  return { id: undefined, source: 'none' };
}
