import { FrameCap } from '../perf/frame-cap';

/**
 * T1-R11 tracking scheduler: which camera frames to run the face model on.
 *
 * Before: `now − lastDetect ≥ 1000 / targetHz − 2` dropped every other frame whenever the camera period did
 * not fit the budget (30 fps camera / 20 Hz target → 15 Hz; 24 fps → 12 Hz; a 30 fps camera with ±2 ms
 * callback jitter at a 30 Hz target → ≈ 15 Hz).
 * Now: a due-time schedule on the frames' capture times that keeps the remainder (same rule as the render
 * FrameCap; tolerance = half a camera period), so the long-run rate is min(camera fps, target) — and a frame
 * is never processed twice.
 */
export class TrackGate {
  private cap = new FrameCap();
  private lastFrameTs = -Infinity;

  reset(): void {
    this.cap.reset();
    this.lastFrameTs = -Infinity;
  }

  /** frameTs = capture time of the frame (ms); cameraPeriodMs = current camera frame period estimate */
  accept(frameTs: number, targetHz: number, cameraPeriodMs: number): boolean {
    if (frameTs <= this.lastFrameTs) return false; // same camera frame again → never re-processed
    if (!this.cap.shouldRender(frameTs, 1000 / Math.max(1, targetHz), cameraPeriodMs)) return false;
    this.lastFrameTs = frameTs;
    return true;
  }
}
