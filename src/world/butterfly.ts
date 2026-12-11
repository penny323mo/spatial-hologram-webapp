/**
 * Directive 04.2A WP-01 — butterfly model (self-authored, no third-party asset).
 * Body: lathe-profiled thorax + tapering segmented abdomen, head with eyes, clubbed antennae,
 * proboscis coil, six legs. Wings: four independent meshes (fore/hind × left/right) cut from
 * Bézier outlines, slightly cambered, with a painted pattern texture (veins, cells, margin band,
 * spots) per species. Each wing pair hinges on the body axis and flaps independently (the hind
 * wings lag the fore wings).
 *
 * Model space: length 1 = wingspan; +Z = head direction, +Y = up, wings spread along ±X.
 */
import * as THREE from 'three';

export type Species = 'monarch' | 'morpho' | 'swallowtail';
export const SPECIES: Species[] = ['monarch', 'morpho', 'swallowtail'];

interface Palette {
  base: string;
  base2: string;
  vein: string;
  margin: string;
  spots: string;
  body: number;
  emissive: number;
}
const PALETTE: Record<Species, Palette> = {
  monarch: { base: '#f08a1c', base2: '#ffb347', vein: '#1a0d05', margin: '#140a04', spots: '#fff6e6', body: 0x1c1410, emissive: 0.22 },
  morpho: { base: '#1f7cff', base2: '#7fe3ff', vein: '#0a1a3a', margin: '#05070f', spots: '#d8f4ff', body: 0x14161f, emissive: 0.3 },
  swallowtail: { base: '#ffe27a', base2: '#fff4c2', vein: '#1b1606', margin: '#121006', spots: '#7fc8ff', body: 0x191710, emissive: 0.22 },
};

/** fore / hind wing outline (right wing, root at the origin, spreading toward +X; +Y = forward) */
function wingShape(kind: 'fore' | 'hind', sp: Species): THREE.Shape {
  const s = new THREE.Shape();
  if (kind === 'fore') {
    s.moveTo(0, 0.02);
    s.bezierCurveTo(0.08, 0.16, 0.28, 0.24, 0.47, 0.2); // costa (leading edge)
    s.bezierCurveTo(0.52, 0.18, 0.53, 0.12, 0.5, 0.06); // apex
    s.bezierCurveTo(0.42, -0.04, 0.3, -0.09, 0.18, -0.1); // outer margin
    s.bezierCurveTo(0.1, -0.1, 0.04, -0.06, 0, -0.02); // inner margin
  } else if (sp === 'swallowtail') {
    s.moveTo(0, -0.0);
    s.bezierCurveTo(0.12, 0.02, 0.3, -0.02, 0.36, -0.1);
    s.bezierCurveTo(0.37, -0.18, 0.3, -0.24, 0.24, -0.26);
    s.bezierCurveTo(0.23, -0.34, 0.21, -0.42, 0.18, -0.46); // tail
    s.bezierCurveTo(0.16, -0.42, 0.15, -0.34, 0.14, -0.28);
    s.bezierCurveTo(0.08, -0.26, 0.03, -0.16, 0, -0.06);
  } else {
    s.moveTo(0, 0);
    s.bezierCurveTo(0.14, 0.03, 0.32, -0.02, 0.38, -0.12);
    s.bezierCurveTo(0.4, -0.22, 0.3, -0.3, 0.2, -0.31);
    s.bezierCurveTo(0.1, -0.3, 0.03, -0.18, 0, -0.06);
  }
  return s;
}

const texCache = new Map<string, THREE.CanvasTexture>();
/** release the shared wing textures (when no butterfly is left) */
export function disposeButterflyTextures(): void {
  texCache.forEach((t) => t.dispose());
  texCache.clear();
}
/** painted wing pattern in the shape's own UV space (u = x / 0.55, v = (y + 0.5) / 0.75) */
function wingTexture(kind: 'fore' | 'hind', sp: Species): THREE.CanvasTexture {
  const key = `${sp}-${kind}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const P = PALETTE[sp];
  const X = (x: number) => (x / 0.55) * N;
  const Y = (y: number) => N - ((y + 0.5) / 0.75) * N;
  // base gradient from the root outward
  const grd = g.createRadialGradient(X(0), Y(0), 4, X(0), Y(0), N * 0.95);
  grd.addColorStop(0, P.base2);
  grd.addColorStop(0.55, P.base);
  grd.addColorStop(1, P.base);
  g.fillStyle = grd;
  g.fillRect(0, 0, N, N);
  // dark margin band following the outline (thick stroke of the outline, clipped to it)
  const sh = wingShape(kind, sp);
  const pts = sh.getPoints(60);
  g.save();
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(X(p.x), Y(p.y)) : g.moveTo(X(p.x), Y(p.y))));
  g.closePath();
  g.clip();
  g.strokeStyle = P.margin;
  g.lineWidth = N * (sp === 'morpho' ? 0.16 : 0.09);
  g.stroke();
  // veins radiating from the root, gently curved
  g.strokeStyle = P.vein;
  g.lineCap = 'round';
  const vc = kind === 'fore' ? 7 : 6;
  for (let i = 0; i < vc; i++) {
    const a = (kind === 'fore' ? 0.55 : -0.25) - i * (kind === 'fore' ? 0.22 : 0.27);
    g.lineWidth = N * (sp === 'monarch' ? 0.016 : 0.009);
    g.beginPath();
    g.moveTo(X(0.01), Y(0));
    g.quadraticCurveTo(X(0.22 * Math.cos(a) + 0.04), Y(0.22 * Math.sin(a)), X(0.6 * Math.cos(a)), Y(0.6 * Math.sin(a)));
    g.stroke();
  }
  // discal cell
  g.lineWidth = N * 0.012;
  g.beginPath();
  g.ellipse(X(kind === 'fore' ? 0.17 : 0.13), Y(kind === 'fore' ? 0.06 : -0.1), N * 0.12, N * 0.05, kind === 'fore' ? 0.2 : -0.6, 0, Math.PI * 2);
  g.stroke();
  // marginal spots (in the dark band)
  g.fillStyle = P.spots;
  for (let i = 0; i < pts.length; i += 5) {
    const p = pts[i];
    if (Math.hypot(p.x, p.y) < 0.2) continue;
    const k = 0.9; // slightly inside the edge
    g.beginPath();
    g.arc(X(p.x * k), Y(p.y * k), N * 0.012, 0, Math.PI * 2);
    g.fill();
  }
  if (sp === 'swallowtail' && kind === 'hind') {
    g.fillStyle = '#ff6a3d';
    g.beginPath();
    g.arc(X(0.12), Y(-0.24), N * 0.03, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}

function wingGeometry(kind: 'fore' | 'hind', sp: Species, mirror: boolean): THREE.BufferGeometry {
  const geo = new THREE.ShapeGeometry(wingShape(kind, sp), 18);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uv[i * 2] = x / 0.55;
    uv[i * 2 + 1] = (y + 0.5) / 0.75;
    // camber: a shallow arch along the span and a slight droop at the trailing edge
    const z = 0.035 * Math.sin(Math.min(1, x / 0.5) * Math.PI) - 0.02 * Math.max(0, -y);
    // shape space (x span, y chord) → model space (x span, z chord, y up)
    pos.setXYZ(i, mirror ? -x : x, z, y);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // mirrored copy: reverse the winding so computed normals still face the same side
  if (mirror && geo.index) geo.setIndex(Array.from(geo.index.array).reverse());
  geo.computeVertexNormals();
  return geo;
}

export interface ButterflyRig {
  root: THREE.Group;
  /** body attitude group (roll / pitch) */
  body: THREE.Group;
  wings: { foreL: THREE.Object3D; foreR: THREE.Object3D; hindL: THREE.Object3D; hindR: THREE.Object3D };
  legs: THREE.Object3D;
  species: Species;
  dispose(): void;
}

/** build one butterfly; `span` = wingspan in world units */
export function buildButterfly(sp: Species, span: number): ButterflyRig {
  const P = PALETTE[sp];
  const root = new THREE.Group();
  root.name = `butterfly-${sp}`;
  const body = new THREE.Group();
  body.scale.setScalar(span);
  root.add(body);
  const mats: THREE.Material[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const bodyMat = new THREE.MeshStandardMaterial({ color: P.body, roughness: 0.75, metalness: 0.05 });
  mats.push(bodyMat);
  // thorax + abdomen: lathe profile along the body axis (+Z head)
  const prof: THREE.Vector2[] = [];
  const L = 0.34;
  for (let i = 0; i <= 24; i++) {
    const t = i / 24; // 0 tail → 1 head
    const thorax = Math.exp(-(((t - 0.72) / 0.13) ** 2)) * 0.034;
    const abdomen = Math.sin(Math.min(1, t / 0.62) * Math.PI * 0.92) * 0.022 * (0.85 + 0.15 * Math.cos(t * 40)); // segment ripples
    prof.push(new THREE.Vector2(Math.max(0.002, Math.max(thorax, abdomen)), (t - 0.62) * L));
  }
  const bg = new THREE.LatheGeometry(prof, 14);
  bg.rotateX(Math.PI / 2);
  geos.push(bg);
  const torso = new THREE.Mesh(bg, bodyMat);
  torso.castShadow = true;
  body.add(torso);
  // head + eyes
  const hg = new THREE.SphereGeometry(0.026, 14, 10);
  geos.push(hg);
  const head = new THREE.Mesh(hg, bodyMat);
  head.position.set(0, 0.004, 0.14);
  body.add(head);
  const eg = new THREE.SphereGeometry(0.012, 10, 8);
  geos.push(eg);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 0.25, metalness: 0.2 });
  mats.push(eyeMat);
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(eg, eyeMat);
    e.position.set(sx * 0.018, 0.008, 0.152);
    body.add(e);
  }
  // antennae with clubs
  const antMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
  mats.push(antMat);
  for (const sx of [-1, 1]) {
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(sx * 0.008, 0.02, 0.15), new THREE.Vector3(sx * 0.05, 0.1, 0.24), new THREE.Vector3(sx * 0.09, 0.12, 0.3));
    const tg = new THREE.TubeGeometry(curve, 12, 0.0035, 5);
    geos.push(tg);
    body.add(new THREE.Mesh(tg, antMat));
    const cg = new THREE.SphereGeometry(0.009, 8, 6);
    cg.scale(1, 1, 1.8);
    geos.push(cg);
    const club = new THREE.Mesh(cg, antMat);
    club.position.copy(curve.getPoint(1));
    body.add(club);
  }
  // proboscis coil
  const coil = new THREE.CatmullRomCurve3(Array.from({ length: 14 }, (_, i) => {
    const a = i * 0.7;
    const r = 0.012 * (1 - i / 16);
    return new THREE.Vector3(0, -0.012 - r * Math.sin(a), 0.16 + r * Math.cos(a));
  }));
  const pg = new THREE.TubeGeometry(coil, 20, 0.002, 4);
  geos.push(pg);
  body.add(new THREE.Mesh(pg, antMat));
  // six legs (folded in flight, extended when landed — see `legs.visible` toggling of the pose)
  const legs = new THREE.Group();
  for (let i = 0; i < 3; i++)
    for (const sx of [-1, 1]) {
      const z = 0.1 - i * 0.035;
      const c = new THREE.CatmullRomCurve3([new THREE.Vector3(sx * 0.012, -0.012, z), new THREE.Vector3(sx * 0.05, -0.03, z + 0.01), new THREE.Vector3(sx * 0.07, -0.075, z + (i - 1) * 0.03)]);
      const lg = new THREE.TubeGeometry(c, 6, 0.0025, 4);
      geos.push(lg);
      legs.add(new THREE.Mesh(lg, antMat));
    }
  body.add(legs);
  // wings: hinge groups on the body axis; fore wings attach at the thorax front, hind just behind
  const mk = (kind: 'fore' | 'hind', mirror: boolean) => {
    const hinge = new THREE.Group();
    hinge.position.set(mirror ? -0.012 : 0.012, 0.012, kind === 'fore' ? 0.075 : 0.035);
    const tex = wingTexture(kind, sp);
    const m = new THREE.MeshStandardMaterial({
      map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: P.emissive,
      side: THREE.DoubleSide, roughness: sp === 'morpho' ? 0.35 : 0.65, metalness: sp === 'morpho' ? 0.25 : 0.0,
    });
    mats.push(m);
    const g = wingGeometry(kind, sp, mirror);
    geos.push(g);
    const w = new THREE.Mesh(g, m);
    w.castShadow = true;
    w.name = `wing-${kind}-${mirror ? 'L' : 'R'}`;
    hinge.add(w);
    body.add(hinge);
    return hinge;
  };
  const wings = { foreR: mk('fore', false), foreL: mk('fore', true), hindR: mk('hind', false), hindL: mk('hind', true) };
  return {
    root, body, wings, legs, species: sp,
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

/**
 * Pose a butterfly. `wing` = wing elevation (rad; 0 = flat open, π/2 = upright, closed together above
 * the back at ≈ 1.45); the hind wings lag (phase-delayed elevation `wingHind`).
 */
export function poseButterfly(r: ButterflyRig, wing: number, wingHind: number, yaw: number, pitch: number, roll: number, landed: boolean): void {
  r.root.rotation.set(0, yaw, 0);
  r.body.rotation.set(-pitch, 0, roll, 'YXZ');
  // the right wing (+X) rotates up around +Z (body axis) by +angle, the left by −angle
  r.wings.foreR.rotation.z = wing;
  r.wings.foreL.rotation.z = -wing;
  r.wings.hindR.rotation.z = wingHind;
  r.wings.hindL.rotation.z = -wingHind;
  // a slight forward sweep of the fore wings on the down-stroke
  r.wings.foreR.rotation.y = -0.12 * Math.cos(wing);
  r.wings.foreL.rotation.y = 0.12 * Math.cos(wing);
  r.legs.scale.y = landed ? 1 : 0.45;
}
