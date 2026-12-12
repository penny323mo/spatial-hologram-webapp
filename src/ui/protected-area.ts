/**
 * Directive 06 §5.2 — Character Protected Area (CPA): the screen rect the character can occupy, from the REAL
 * projection (eye → posed skeleton point → the display plane the ray crosses), over the current eye and a
 * fixed set of viewpoints. The rect only grows for one (character, scene, layout) key, so the UI never
 * jitters with the motion; a new key starts again. UI controls are placed outside it — the character and the
 * projection are never moved or rescaled to make room.
 */
import type { RenderPlane } from '../core/geometry/layout';
import { cross, dot, sub, type Vec3 } from '../core/math/vec3';
import type { ScreenRect } from './fold-layout';

/** centre, left / right, low / high viewpoints (metres, world) */
export const CPA_EYES: Vec3[] = [[0, 0.25, 0.42], [-0.08, 0.25, 0.42], [0.08, 0.25, 0.42], [0, 0.18, 0.35], [0, 0.32, 0.5]];
export const CPA_PAD = 12;

/** CSS position of world point P seen from eye E on whichever display plane the E→P ray crosses */
export function projectToScreen(P: Vec3, E: Vec3, planes: readonly Pick<RenderPlane, 'plane' | 'rect'>[]): [number, number] | null {
  const d = sub(P, E);
  for (const p of planes) {
    const u = sub(p.plane.pb, p.plane.pa);
    const v = sub(p.plane.pc, p.plane.pa);
    const n = cross(u, v);
    const den = dot(n, d);
    if (Math.abs(den) < 1e-12) continue;
    const t = dot(n, sub(p.plane.pa, E)) / den;
    if (t <= 0) continue;
    const X: Vec3 = [E[0] + d[0] * t, E[1] + d[1] * t, E[2] + d[2] * t];
    const w = sub(X, p.plane.pa);
    const su = dot(w, u) / dot(u, u);
    const sv = dot(w, v) / dot(v, v);
    if (su < -0.01 || su > 1.01 || sv < -0.01 || sv > 1.01) continue;
    return [p.rect.x + su * p.rect.w, p.rect.y + (1 - sv) * p.rect.h];
  }
  return null;
}

export class ProtectedArea {
  key = '';
  rect: ScreenRect | null = null;
  reset(): void {
    this.key = '';
    this.rect = null;
  }
  /** add the points seen from the current eye and the fixed viewpoints; returns true when the rect grew */
  update(key: string, points: readonly Vec3[], eye: Vec3, planes: readonly Pick<RenderPlane, 'plane' | 'rect'>[]): boolean {
    if (key !== this.key) {
      this.key = key;
      this.rect = null;
    }
    const prev = this.rect ? { ...this.rect } : null;
    let r = this.rect ? { left: this.rect.left + CPA_PAD, top: this.rect.top + CPA_PAD, right: this.rect.right - CPA_PAD, bottom: this.rect.bottom - CPA_PAD } : null;
    for (const e of [eye, ...CPA_EYES]) {
      for (const P of points) {
        const s = projectToScreen(P, e, planes);
        if (!s) continue;
        if (!r) r = { left: s[0], top: s[1], right: s[0], bottom: s[1] };
        else r = { left: Math.min(r.left, s[0]), top: Math.min(r.top, s[1]), right: Math.max(r.right, s[0]), bottom: Math.max(r.bottom, s[1]) };
      }
    }
    if (!r) return false;
    this.rect = { left: r.left - CPA_PAD, top: r.top - CPA_PAD, right: r.right + CPA_PAD, bottom: r.bottom + CPA_PAD };
    return !prev || this.rect.left < prev.left - 0.5 || this.rect.top < prev.top - 0.5 || this.rect.right > prev.right + 0.5 || this.rect.bottom > prev.bottom + 0.5;
  }
}
