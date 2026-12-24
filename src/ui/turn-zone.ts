import type { SpatialLayout } from '../core/geometry/layout';

/** U2: a finger that starts here turns the character: below the crease; on one upright screen, the lower half */
export function turnZone(L: SpatialLayout, cssY: number): boolean {
  if (L.dual) return cssY >= L.planes.find((p) => p.id === 'lower')!.rect.y;
  const r = L.planes[0].rect;
  return cssY >= r.y + r.h / 2;
}
