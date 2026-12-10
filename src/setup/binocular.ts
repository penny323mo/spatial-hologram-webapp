/**
 * Binocular reality check (Directive 02 §11 / RC-09).
 * The phone shows ONE perspective image (for the cyclopean eye). For a world point X seen through
 * display pixel P, each real eye converges on P (on the glass), not on X. The stereo conflict is
 * the difference in vergence angle between X and P:
 *     conflict = |∠(L, X, R) − ∠(L, P, R)|   ≈  IPD · |dist(E,P) − dist(E,X)| / d²
 * It is zero for points ON a display surface and grows with the point's distance from the glass
 * and with 1/d². Motion parallax says "here", stereopsis says "on the glass" — the core limit of a
 * single-image head-tracked display.
 */
import type { SpatialLayout } from '../core/geometry/layout';
import { type Vec3, cross, dot, length, normalize, sub } from '../core/math/vec3';

function vergence(L: Vec3, R: Vec3, X: Vec3): number {
  const a = normalize(sub(L, X));
  const b = normalize(sub(R, X));
  return Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
}

/** intersection of the cyclopean ray E→X with the first display it crosses (null if none) */
export function displayPoint(L: SpatialLayout, E: Vec3, X: Vec3): Vec3 | null {
  const d = sub(X, E);
  let best: Vec3 | null = null;
  let bestT = Infinity;
  for (const p of L.planes) {
    const e1 = sub(p.plane.pb, p.plane.pa);
    const e2 = sub(p.plane.pc, p.plane.pa);
    const n = cross(e1, e2);
    const den = dot(n, d);
    if (Math.abs(den) < 1e-12) continue;
    const t = dot(n, sub(p.plane.pa, E)) / den;
    if (t <= 0) continue;
    const P: Vec3 = [E[0] + d[0] * t, E[1] + d[1] * t, E[2] + d[2] * t];
    const rel = sub(P, p.plane.pa);
    const u = dot(rel, e1) / dot(e1, e1);
    const v = dot(rel, e2) / dot(e2, e2);
    if (u < 0 || u > 1 || v < 0 || v > 1) continue;
    if (t < bestT) {
      bestT = t;
      best = P;
    }
  }
  return best;
}

/** stereo conflict in degrees for world point X seen by an eye pair centred at E (horizontal IPD) */
export function conflictDeg(L: SpatialLayout, E: Vec3, X: Vec3, ipdM = 0.063): number | null {
  const P = displayPoint(L, E, X);
  if (!P) return null;
  const Le: Vec3 = [E[0] - ipdM / 2, E[1], E[2]];
  const Re: Vec3 = [E[0] + ipdM / 2, E[1], E[2]];
  return (Math.abs(vergence(Le, Re, X) - vergence(Le, Re, P)) * 180) / Math.PI;
}

export function meanConflictDeg(L: SpatialLayout, E: Vec3, pts: Vec3[], ipdM = 0.063): number {
  const cs = pts.map((p) => conflictDeg(L, E, p, ipdM)).filter((c): c is number => c !== null);
  return cs.length ? cs.reduce((a, b) => a + b, 0) / cs.length : NaN;
}

export const distance = (a: Vec3, b: Vec3) => length(sub(a, b));

/** worst (largest) conflict over the object points — the head, not the zero-conflict feet (Reviewer D) */
export function maxConflictDeg(L: SpatialLayout, E: Vec3, pts: Vec3[], ipdM = 0.063): number {
  const cs = pts.map((p) => conflictDeg(L, E, p, ipdM)).filter((c): c is number => c !== null);
  return cs.length ? Math.max(...cs) : NaN;
}
