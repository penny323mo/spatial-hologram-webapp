/**
 * Directive 04.2 WP-03: depth reference posts (world space) with independently switchable
 * material (lit / unlit), size (thin / thick), base and contact shadow, plus two position layouts.
 *
 *   A: existing baseline (Ø1.4 mm rod, Ø3.6 mm unlit MeshBasic cap)
 *   B: lighting isolation (same sizes; physically lit cap and rod)
 *   C: volumetric prototype (Ø2.8 mm rod with a rounded top, Ø6.0 mm lit sphere, base, contact shadow)
 *
 * Sizes are experimental starting points (Directive 04.2 §5), not final values.
 */
import * as THREE from 'three';

export interface RefOptions {
  /** physically lit materials (MeshStandardMaterial) vs the unlit baseline */
  lit: boolean;
  size: 'thin' | 'thick';
  /** small round base connecting the post to the floor */
  base: boolean;
  /** soft contact shadow + shadow casting */
  shadow: boolean;
}
export const REF_PRESETS = {
  A: { lit: false, size: 'thin', base: false, shadow: false },
  B: { lit: true, size: 'thin', base: false, shadow: false },
  C: { lit: true, size: 'thick', base: true, shadow: true },
} as const satisfies Record<string, RefOptions>;
export type RefPreset = keyof typeof REF_PRESETS;
export const REF_PRESET_LABEL: Record<RefPreset, string> = { A: 'A 原設計', B: 'B 只改受光', C: 'C 立體柱' };

/** rod / sphere radii (m) */
export const REF_SIZES = {
  thin: { rod: 0.0007, sphere: 0.0018 },
  thick: { rod: 0.0014, sphere: 0.003 },
} as const;

export type RefLayout = 'baseline' | 'spread';
export const REF_LAYOUT_LABEL: Record<RefLayout, string> = { baseline: '原位置', spread: '重新分佈' };

export interface RefPost {
  name: 'front' | 'leftBack' | 'rightBack';
  x: number;
  z: number;
  /** cap centre height above the table plane (m) */
  h: number;
  /** height of the floor the post stands on (m; default 0 = the lower glass / table plane) */
  baseY?: number;
  color: number;
}

/** stage geometry the posts are placed in (world metres, fold at the origin) */
export interface RefFrame {
  x0: number;
  x1: number;
  /** world z of the fold line and of the lower display's viewer edge */
  foldZ: number;
  nearZ: number;
  /** stage unit (character height) */
  U: number;
  /** upper display tilt back from vertical (rad); 0 at 90°, 0.436 at 115° */
  tilt: number;
  /** sunken world floor behind the fold (Directive 04.2A WP-00b); posts there stand on it */
  floorY?: number;
}

/**
 * Post positions. 'baseline' reproduces the Directive 04 layout exactly. 'spread' moves the
 * back posts clearly BEHIND the upper display (≥ 15 mm behind the glass at cap height) so each
 * post has a distinct depth and therefore a distinct relative parallax (the old right-back cap was
 * only ≈ 3.7 mm behind the upper plane).
 */
export function refPosts(f: RefFrame, layout: RefLayout): RefPost[] {
  const W = f.x1 - f.x0;
  const U = f.U;
  if (layout === 'baseline')
    return [
      { name: 'front', x: f.x0 + W * 0.16, z: f.nearZ - (f.nearZ - f.foldZ) * 0.12, h: U * 0.22, color: 0x7fd8ff },
      { name: 'leftBack', x: f.x0 + W * 0.2, z: f.foldZ - U * 0.55, h: U * 0.75, color: 0xffc14d },
      { name: 'rightBack', x: f.x1 - W * 0.14, z: f.foldZ - U * 0.3, h: U * 0.5, color: 0xff8ad8 },
    ];
  // behind the glass by at least `gap` at the cap height
  const behind = (h: number, gap: number) => f.foldZ - h * Math.tan(f.tilt) - gap;
  return [
    // front: on the lower display, nearer than the character but clear of the bottom controls
    { name: 'front', x: f.x0 + W * 0.2, z: f.nearZ - (f.nearZ - f.foldZ) * 0.38, h: U * 0.3, color: 0x7fd8ff },
    // the back posts stand on the (sunken) floor behind the fold; their caps keep the same heights
    { name: 'leftBack', x: f.x0 + W * 0.22, z: behind(U * 0.6, U * 0.45), h: U * 0.6, baseY: f.floorY ?? 0, color: 0xffc14d },
    { name: 'rightBack', x: f.x1 - W * 0.2, z: behind(U * 0.45, U * 0.3), h: U * 0.45, baseY: f.floorY ?? 0, color: 0xff8ad8 },
  ];
}

let blobTex: THREE.CanvasTexture | null = null;
function contactTexture(): THREE.CanvasTexture {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.95)');
  grd.addColorStop(0.5, 'rgba(0,0,0,0.55)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}

/** one post as a THREE group placed at (x, 0, z); the cap is named 'ref-cap' */
export function buildPost(p: RefPost, o: RefOptions, clip: THREE.Plane[] = []): THREE.Group {
  const g = new THREE.Group();
  g.name = `ref-${p.name}`;
  const sz = REF_SIZES[o.size];
  const baseH = o.base ? 0.0012 : 0;
  const by = p.baseY ?? 0;
  const ph = p.h - by; // cap height above the post's own floor
  const rodLen = Math.max(0.001, ph - baseH - sz.sphere * 0.6);
  // B changes ONLY the cap material / lighting; the thick rod (C) gets its own lit, satin material
  const rodMat = o.size === 'thick'
    ? new THREE.MeshStandardMaterial({ color: 0x9aa4b6, roughness: 0.35, metalness: 0.35 })
    : new THREE.MeshStandardMaterial({ color: 0x8c96a8, roughness: 0.4, metalness: 0.2 }); // the Directive 04 rod
  // thick: a capsule (rounded top) — real cylinder thickness with a lit side
  const rod = new THREE.Mesh(o.size === 'thick' ? new THREE.CapsuleGeometry(sz.rod, rodLen, 6, 20) : new THREE.CylinderGeometry(sz.rod, sz.rod, rodLen, 12), rodMat);
  rod.position.y = baseH + rodLen / 2;
  rod.name = 'ref-rod';
  const capMat = o.lit
    ? new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.28, metalness: 0.1, emissive: new THREE.Color(p.color).multiplyScalar(0.06) })
    : new THREE.MeshBasicMaterial({ color: p.color });
  const cap = new THREE.Mesh(new THREE.SphereGeometry(sz.sphere, o.size === 'thick' ? 40 : 16, o.size === 'thick' ? 28 : 12), capMat);
  cap.position.y = ph;
  cap.name = 'ref-cap';
  g.add(rod, cap);
  if (o.base) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(sz.rod * 2.6, sz.rod * 3.1, baseH, 32), new THREE.MeshStandardMaterial({ color: 0x3a4254, roughness: 0.45, metalness: 0.4 }));
    base.position.y = baseH / 2;
    base.name = 'ref-base';
    g.add(base);
  }
  if (o.shadow) {
    // soft contact shadow reaching well beyond the base (the post visibly stands ON the floor)
    const r = Math.max(sz.rod * 6.5, sz.sphere * 2.4);
    const b = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshBasicMaterial({ map: contactTexture(), transparent: true, opacity: 0.7, depthWrite: false, clippingPlanes: clip }));
    b.rotation.x = -Math.PI / 2;
    b.position.y = 0.0003;
    b.renderOrder = 1;
    b.name = 'ref-contact';
    g.add(b);
  }
  g.traverse((m) => {
    if ((m as THREE.Mesh).isMesh && m.name !== 'ref-contact') {
      m.castShadow = o.shadow;
      m.receiveShadow = o.lit;
    }
  });
  g.position.set(p.x, by, p.z);
  return g;
}
