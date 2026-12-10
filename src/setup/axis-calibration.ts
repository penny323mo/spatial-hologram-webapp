/**
 * Automatic camera-axis calibration (no sliders):
 *  - frame ROTATION from facial geometry (eyes are above the mouth for an upright viewer);
 *  - MIRRORING from one guided motion ("move your head to your left, then to your right").
 * A single still image cannot reveal mirroring (a mirrored face is still a plausible face), so the
 * motion step is required once per camera.
 */
export type Rotation = 0 | 90 | 180 | 270;

/** raw normalised image points (x right, y down) */
export function rotationFromFace(eyeMid: { x: number; y: number }, mouth: { x: number; y: number }, aspect = 4 / 3): Rotation {
  // vector mouth → eyes in raw pixel-proportional units
  const dx = (eyeMid.x - mouth.x) * aspect;
  const dy = eyeMid.y - mouth.y;
  // Choose the clockwise rotation that makes this vector point UP (−y) in the upright frame.
  // uprightPoint(90) maps raw (x,y) → (h − y, x): a raw vector (dx,dy) becomes (−dy, dx).
  if (Math.abs(dy) >= Math.abs(dx)) return dy < 0 ? 0 : 180;
  return dx > 0 ? 270 : 90;
}

import { uprightPoint } from '../tracking/head-estimator';

export interface RawMotionSample {
  phase: 'left' | 'right';
  /** RAW normalised eye-midpoint in the unrotated camera frame */
  x: number;
  y: number;
  aspect: number;
}

/** Mirror decided in the frame given by `rotation` (the NEWLY voted one — Reviewer B H-1). */
export function mirrorFromRaw(raw: RawMotionSample[], rotation: Rotation): MirrorResult {
  const samples = raw.map((r) => {
    const H = 1000;
    const u = uprightPoint({ x: r.x, y: r.y }, H * r.aspect, H, rotation);
    return { phase: r.phase, cx: u.x / u.w };
  });
  return mirrorFromMotion(samples);
}

export interface MotionSample {
  phase: 'left' | 'right';
  /** face centre in the UPRIGHT frame, normalised 0..1 */
  cx: number;
}

export interface MirrorResult {
  mirrorX: boolean | null;
  /** normalised horizontal travel between the two phases */
  travel: number;
  confidence: number;
  reason: string;
}

/**
 * x_cam = s·(cx − W/2)·z/f with s = mirrorX ? −1 : +1. Moving to the viewer's LEFT must decrease
 * x_cam (world −x), so s·(cxLeft − cxRight) < 0  ⇒  mirrorX = cxLeft > cxRight.
 */
export function mirrorFromMotion(samples: MotionSample[], minTravel = 0.06): MirrorResult {
  const mean = (p: 'left' | 'right') => {
    const xs = samples.filter((s) => s.phase === p).map((s) => s.cx);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
  };
  const l = mean('left');
  const r = mean('right');
  if (!Number.isFinite(l) || !Number.isFinite(r)) return { mirrorX: null, travel: 0, confidence: 0, reason: 'face not seen in both phases' };
  const travel = Math.abs(l - r);
  if (travel < minTravel) return { mirrorX: null, travel, confidence: travel / minTravel / 2, reason: 'head moved too little' };
  return { mirrorX: l > r, travel, confidence: Math.min(1, travel / (minTravel * 2)), reason: 'ok' };
}
