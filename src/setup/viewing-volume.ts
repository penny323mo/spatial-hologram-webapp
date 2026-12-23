/**
 * ViewingVolume — derives the recommended hinge angle and the Optimal Viewing Volume from the
 * physical geometry (display planes, lens pose + FOV, proof-object size). No hard-coded distance.
 *
 * Reference point for all user-facing distances: the VIRTUAL STAGE CENTRE (on the lower display),
 * NOT the camera (camera ≠ stage ≠ hinge — see AUTOMATIC_CALIBRATION.md).
 */
import type { SpatialLayout } from '../core/geometry/layout';
import { generalizedPerspective, projectToScreenUV } from '../core/math/kooima';
import { type Vec3, add, dot, length, normalize, sub } from '../core/math/vec3';
import { maxConflictDeg } from './binocular';

export interface ProofObject {
  /** world points that must be visible (e.g. feet + head of the silhouette) */
  points: Vec3[];
  /** index of the point that should appear on the UPPER display (seam crossing) */
  topIndex: number;
}

export interface EyeScore {
  eye: Vec3;
  score: number;
  visible: number; // fraction of object points inside a display
  crosses: boolean; // top point on upper display while feet on lower; one screen: the whole figure inside it
  cameraMargin: number; // 1 at the optical axis, 0 at the FOV edge, <0 outside
  distFromStage: number;
  /** worst binocular (vergence) conflict over the object points, degrees (RC-09) */
  conflictDeg: number;
}

export const GOOD_SCORE = 0.3;

export interface ViewingVolume {
  best: EyeScore;
  /** acceptable ranges around the stage centre */
  distance: [number, number];
  height: [number, number];
  lateral: [number, number];
  /** number of good candidates (robustness measure) */
  goodCount: number;
}

function inRect(uv: [number, number], m = 0.02): boolean {
  return uv[0] >= m && uv[0] <= 1 - m && uv[1] >= m && uv[1] <= 1 - m;
}

export function scoreEye(L: SpatialLayout, eye: Vec3, obj: ProofObject, hfovDeg: number, aspect: number, stage: Vec3): EyeScore {
  let visible = 0;
  let topOnUpper = false;
  let feetOnLower = false;
  obj.points.forEach((p, i) => {
    for (const pl of L.planes) {
      const r = generalizedPerspective(pl.plane, eye, 0.003, 30);
      if (r.eyeDistance < 0.05) continue; // eye must be in front of every display it uses
      // the point must be on the eye side of the far plane and project inside the display
      const uv = projectToScreenUV(r, p);
      const toP = sub(p, eye);
      if (dot(toP, r.vn) >= 0) continue; // behind the eye relative to this display
      if (inRect(uv)) {
        visible++;
        if (i === obj.topIndex && pl.id === 'upper') topOnUpper = true;
        if (i !== obj.topIndex && pl.id === 'lower') feetOnLower = true;
        break;
      }
    }
  });
  // camera coverage
  const c = L.camera;
  const d = normalize(sub(eye, c.position));
  const ax = Math.atan2(dot(d, c.right), dot(d, c.out));
  const ay = Math.atan2(dot(d, c.up), dot(d, c.out));
  const hh = (hfovDeg * Math.PI) / 360;
  const vh = Math.atan(Math.tan(hh) / aspect);
  const cameraMargin = dot(d, c.out) <= 0 ? -1 : Math.min(1 - Math.abs(ax) / hh, 1 - Math.abs(ay) / vh);
  const distFromStage = length(sub(eye, stage));
  const crosses = L.dual ? topOnUpper && feetOnLower : visible === obj.points.length;
  // arm's-length comfort band (phone on a desk); distance itself is rewarded via lower conflict
  // beyond ~55 cm the 7 cm object subtends < 7° and the under-display camera sees a small face
  const comfort = distFromStage < 0.25 || distFromStage > 0.8 ? 0 : distFromStage > 0.55 ? 1 - (distFromStage - 0.55) / 0.25 : 1;
  const vis = visible / obj.points.length;
  const conflict = maxConflictDeg(L, eye, obj.points);
  // stereopsis says "on the glass" when the conflict is large → favour low-conflict geometry
  const stereo = Number.isFinite(conflict) ? 1 / (1 + conflict / 0.5) : 0.5;
  const score = cameraMargin < 0.1 ? 0 : vis * (crosses ? 1 : 0.6) * (0.5 + 0.5 * Math.min(1, cameraMargin * 2)) * (0.4 + 0.6 * comfort) * stereo;
  return { eye, score, visible: vis, crosses, cameraMargin, distFromStage, conflictDeg: conflict };
}

/** Sample candidate eyes around the stage (spherical grid) and return the viewing volume. */
export function computeViewingVolume(L: SpatialLayout, obj: ProofObject, hfovDeg: number, aspect = 4 / 3): ViewingVolume {
  const stage = L.stageAnchor;
  const cands: EyeScore[] = [];
  // integer stepping (no floating-point drift at the range ends)
  for (let di = 5; di <= 16; di++)
    // ≥ 25°: very shallow eyes see the figure almost only through the upright display (Round-2 D-N2). One upright screen
    // is looked at from the front (review 2026-12-22 W20)
    for (let elev = L.dual ? 25 : -5; elev <= (L.dual ? 75 : 40); elev += 5)
      for (let li = -3; li <= 3; li++) {
        const dist = di * 0.05;
        const lat = li * 0.04;
        const e = (elev * Math.PI) / 180;
        const eye = add(stage, [lat, Math.sin(e) * dist, Math.cos(e) * dist]);
        cands.push(scoreEye(L, eye, obj, hfovDeg, aspect, stage));
      }
  cands.sort((a, b) => b.score - a.score);
  const best = cands[0];
  // ABSOLUTE threshold + seam crossing (Reviewer C H-2: a relative threshold made the volume and the
  // recommended angle jump with the Safari toolbar height and admitted non-crossing candidates)
  const good = cands.filter((c) => c.crosses && c.score >= GOOD_SCORE);
  const rng = (f: (c: EyeScore) => number): [number, number] => (good.length ? [Math.min(...good.map(f)), Math.max(...good.map(f))] : [NaN, NaN]);
  return {
    best,
    distance: rng((c) => c.distFromStage),
    height: rng((c) => c.eye[1] - stage[1]),
    lateral: rng((c) => c.eye[0] - stage[0]),
    goodCount: good.length,
  };
}

/** Recommended hinge angle: the angle with the largest robust viewing volume (ties → better best score). */
export function recommendHingeAngle(layoutAt: (deg: number) => SpatialLayout, obj: (L: SpatialLayout) => ProofObject, hfovDeg: number, candidates = [90, 100, 105, 110, 115, 120, 135]): { angle: number; table: { angle: number; goodCount: number; best: number }[] } {
  const table = candidates.map((a) => {
    const L = layoutAt(a);
    const v = computeViewingVolume(L, obj(L), hfovDeg);
    return { angle: a, goodCount: v.goodCount, best: v.best.score };
  });
  const top = [...table].sort((x, y) => y.goodCount * y.best - x.goodCount * x.best)[0];
  return { angle: top.angle, table };
}
