/**
 * Head Position Estimator — converts 2-D face landmarks from a monocular camera into
 * an eye-midpoint position in CAMERA space (metres).
 *
 * Camera space: +x = viewer's right as seen on the display, +y = display up,
 * +z = out of the display towards the viewer (along the display normal).
 *
 * Depth model (pinhole):  Z = depthScale · IPD · f / ipd_px,  f = (W/2) / tan(hfov/2)
 * Depth from a single camera is an ESTIMATE: it depends on the assumed inter-pupillary
 * distance (IPD) and camera field of view. Both are user-calibratable and depthScale is
 * fitted by the "I am N cm away" calibration step. It is never presented as exact.
 */
export interface Landmark2D {
  x: number; // normalised [0,1] in the raw video frame
  y: number;
}

export interface EstimatorConfig {
  /** horizontal FOV of the front camera, degrees (UNVERIFIED for iPhone Duo; calibratable) */
  hfovDeg: number;
  /** viewer inter-pupillary distance, metres */
  ipdM: number;
  /** multiplier fitted by distance calibration */
  depthScale: number;
  /** true if raw video frames are NOT mirrored (typical getUserMedia front camera) */
  mirrorX: boolean;
  /** Directive 06-C: lateral (camera-space x) gain from the visual two-viewpoint calibration; 1 = none */
  xGain?: number;
  /** clockwise rotation (deg) to bring the raw frame upright relative to the display */
  rotationDeg: 0 | 90 | 180 | 270;
  /** radial distortion k1 (normalised by half-width); 0 = ideal pinhole */
  k1?: number;
}

/** first-order radial undistortion about the image centre */
export function undistort(x: number, y: number, W: number, H: number, k1: number): [number, number] {
  if (!k1) return [x, y];
  const r = W / 2;
  const xn = (x - W / 2) / r;
  const yn = (y - H / 2) / r;
  const f = 1 + k1 * (xn * xn + yn * yn);
  return [W / 2 + (xn / f) * r, H / 2 + (yn / f) * r];
}

export interface EyeEstimate {
  /** eye midpoint in camera space, metres */
  position: [number, number, number];
  /** iris distance in pixels (upright frame) — a proxy for face size / proximity */
  ipdPx: number;
  /** centre of eyes in upright normalised frame coordinates */
  centre: [number, number];
}

// MediaPipe Face Mesh topology (478 landmarks incl. iris)
export const LM = {
  irisRight: 468, // subject's right iris centre (image-left in a non-mirrored frame)
  irisLeft: 473,
  eyeRightOuter: 33,
  eyeRightInner: 133,
  eyeLeftInner: 362,
  eyeLeftOuter: 263,
} as const;

/** Rotate a normalised point and frame size so the frame is upright. */
export function uprightPoint(
  p: Landmark2D,
  w: number,
  h: number,
  rot: 0 | 90 | 180 | 270,
): { x: number; y: number; w: number; h: number } {
  const px = p.x * w;
  const py = p.y * h;
  switch (rot) {
    case 0:
      return { x: px, y: py, w, h };
    case 90: // rotate frame 90° clockwise
      return { x: h - py, y: px, w: h, h: w };
    case 180:
      return { x: w - px, y: h - py, w, h };
    case 270:
      return { x: py, y: w - px, w: h, h: w };
  }
}

function eyeCentres(lms: readonly Landmark2D[]): [Landmark2D, Landmark2D] | null {
  if (lms.length > LM.irisLeft) return [lms[LM.irisRight], lms[LM.irisLeft]];
  if (lms.length > LM.eyeLeftOuter) {
    const mid = (a: Landmark2D, b: Landmark2D) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    return [mid(lms[LM.eyeRightOuter], lms[LM.eyeRightInner]), mid(lms[LM.eyeLeftInner], lms[LM.eyeLeftOuter])];
  }
  return null;
}

/**
 * @param yawRad optional head yaw (from face transform). Foreshortening shrinks the apparent
 *               IPD by cos(yaw); correcting it prevents "head turn = moving away" artefacts.
 */
export function estimateEye(
  lms: readonly Landmark2D[],
  frameW: number,
  frameH: number,
  cfg: EstimatorConfig,
  yawRad = 0,
): EyeEstimate | null {
  const eyes = eyeCentres(lms);
  if (!eyes || frameW <= 0 || frameH <= 0) return null;
  const a = uprightPoint(eyes[0], frameW, frameH, cfg.rotationDeg);
  const b = uprightPoint(eyes[1], frameW, frameH, cfg.rotationDeg);
  if (cfg.k1) {
    [a.x, a.y] = undistort(a.x, a.y, a.w, a.h, cfg.k1);
    [b.x, b.y] = undistort(b.x, b.y, b.w, b.h, cfg.k1);
  }
  const W = a.w;
  const H = a.h;
  const ipdPxRaw = Math.hypot(a.x - b.x, a.y - b.y);
  if (ipdPxRaw < 1) return null;
  const yawCorr = Math.max(0.5, Math.cos(Math.max(-1.2, Math.min(1.2, yawRad))));
  const ipdPx = ipdPxRaw / yawCorr;
  const f = W / 2 / Math.tan((cfg.hfovDeg * Math.PI) / 360);
  const z = (cfg.depthScale * cfg.ipdM * f) / ipdPx;
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const sx = cfg.mirrorX ? -1 : 1;
  const x = ((cfg.xGain ?? 1) * sx * (cx - W / 2) * z) / f;
  const y = (-(cy - H / 2) * z) / f;
  return { position: [x, y, z], ipdPx, centre: [cx / W, cy / H] };
}

/**
 * Pick one viewer when several faces are present: keep the face nearest the previous
 * target (temporal consistency); otherwise the largest (closest) face.
 */
export function selectFace(
  faces: readonly (readonly Landmark2D[])[],
  previousCentre: [number, number] | null,
): number {
  if (faces.length <= 1) return faces.length - 1;
  const stats = faces.map((f) => {
    const e = eyeCentres(f);
    if (!e) return { size: 0, c: [0.5, 0.5] as [number, number] };
    return {
      size: Math.hypot(e[0].x - e[1].x, e[0].y - e[1].y),
      c: [(e[0].x + e[1].x) / 2, (e[0].y + e[1].y) / 2] as [number, number],
    };
  });
  if (previousCentre) {
    let best = -1;
    let bestD = Infinity;
    stats.forEach((s, i) => {
      const d = Math.hypot(s.c[0] - previousCentre[0], s.c[1] - previousCentre[1]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (bestD < 0.15) return best;
  }
  let best = 0;
  stats.forEach((s, i) => {
    if (s.size > stats[best].size) best = i;
  });
  return best;
}

/** Fit depthScale so that the current raw estimate equals a known true distance. */
export function fitDepthScale(currentScale: number, estimatedZ: number, trueZ: number): number {
  if (estimatedZ <= 0 || trueZ <= 0) return currentScale;
  const s = (currentScale * trueZ) / estimatedZ;
  return Math.min(4, Math.max(0.25, s));
}

/** Yaw (rad) from a MediaPipe facial transformation matrix (column-major 4x4). */
export function yawFromMatrix(m: ArrayLike<number> | undefined): number {
  if (!m || m.length < 16) return 0;
  // rotation column 2 (z axis) = m[8], m[9], m[10]
  return Math.atan2(m[8], m[10]);
}
