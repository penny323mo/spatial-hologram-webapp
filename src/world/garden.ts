/**
 * Directive 04.2A WP-01 — Butterfly Garden. Lives INSIDE the proof scene's stage group (shared lights,
 * shadow map, depth buffer and physical scale with the character and the reference posts).
 * Local units: character heights U (root.scale = unit), stage-local axes (x right, y up, z to the viewer).
 *
 * Ground (Directive 06-S, supersedes D04.2A O-2's two terraces): ONE continuous meadow over the lower display AND
 * behind the crease — one height field meadowHeight(x, z), one world-space colour field, one blade scatter. Flowers are perches;
 * butterflies also land on post caps and on an extended fingertip of the character.
 */
import * as THREE from 'three';
import { buildButterfly, disposeButterflyTextures, poseButterfly, SPECIES, type ButterflyRig } from './butterfly';
import { createFlight, scare, stepFlight, type Capsule, type FlightState, type FlightWorld, type Perch, type V3 } from './flight';

/** meadow palette shared by both terraces and the grass (tuned by measuring both displays) */
const MEADOW = { floor: 0x6f9a48, soil: 0x7a6a44, moss: 0x5a8a3c, dry: 0x9aa65a, blade: 0x86b85a };
export interface GardenFrame {
  /** stage-local, in U */
  x0: number;
  x1: number;
  foldZ: number;
  nearZ: number;
  backZ: number;
  topY: number;
  groundY: number;
  floorY: number;
  /** one upright window: how far the ground goes on beside x0 / x1 and towards the viewer (default: a little beyond the
   *  displays / the near edge of the lower display) */
  side?: number;
  groundZ?: number;
}

interface Bug {
  rig: ButterflyRig;
  f: FlightState;
  hind: number;
  shadow: THREE.Mesh;
}

const SPAN = 0.2; // wingspan in U

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Directive 06-S §S4: the ONE ground height (U, stage-local): gentle relief, exactly flat on the stage disc */
export function meadowHeight(x: number, z: number): number {
  const k = smooth(0.45, 0.95, Math.hypot(x, z));
  return k * 0.008 * (Math.sin(x * 5.3 + 1.1) * Math.cos(z * 4.7 + 0.4) + 0.6 * Math.sin(x * 9.1 - z * 7.3 + 2.0));
}
const TINT = [new THREE.Color(MEADOW.soil), new THREE.Color(MEADOW.moss), new THREE.Color(MEADOW.dry)];
const FLOOR = new THREE.Color(MEADOW.floor);
/** the ONE ground colour field (a function of the world position only — no term for "front" or "back") */
export function meadowColour(x: number, z: number, out: THREE.Color): THREE.Color {
  const X = x * 7, Y = z * 7, ph = [1.3, 4.1, 2.6];
  const n = (k: number) => 0.5 + 0.5 * Math.sin(X * (0.5 + k * 0.23) + ph[k]) * Math.cos(Y * (0.6 - k * 0.11) + ph[(k + 1) % 3]);
  return out.copy(FLOOR).lerp(TINT[0], n(0) * 0.14).lerp(TINT[1], n(1) * 0.18).lerp(TINT[2], n(2) * 0.1);
}
let shadowTex: THREE.CanvasTexture | null = null;
function softDisc(): THREE.CanvasTexture {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.85)');
  grd.addColorStop(0.6, 'rgba(0,0,0,0.35)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

export class Garden {
  readonly root = new THREE.Group();
  private scenery = new THREE.Group();
  private bugs: Bug[] = [];
  private frame: GardenFrame | null = null;
  private world: FlightWorld = { min: [-1, 0.1, -1], max: [1, 1.3, 1], obstacles: [], perches: [] };
  private flowerPerches: Perch[] = [];
  private lanternPerches: Perch[] = [];
  private extraPerches = new Map<string, V3>();
  private extraObstacles: Capsule[] = [];
  private grassTime = { value: 0 };
  private t = 0;
  private seed: number;

  constructor(count = 3, seed = 1) {
    this.root.name = 'garden';
    this.seed = seed;
    this.root.add(this.scenery);
    for (let i = 0; i < count; i++) {
      const rig = buildButterfly(SPECIES[i % SPECIES.length], SPAN);
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: softDisc(), transparent: true, depthWrite: false, opacity: 0.6 }));
      shadow.rotation.x = -Math.PI / 2;
      shadow.renderOrder = 1;
      shadow.name = 'butterfly-shadow';
      this.root.add(rig.root, shadow);
      this.bugs.push({ rig, f: createFlight(seed * 31 + i * 17 + 1, [0, 0.6, 0]), hind: 0, shadow });
    }
  }

  private frameKey = '';
  /** T1-4 grass LOD: blades drawn (a prefix of the priority-ordered instances; no rebuild, no recompile) */
  private grassBlades = 2800;
  private grass: THREE.InstancedMesh | null = null;
  private grassBuilt = 0;
  setGrassBlades(n: number): void {
    this.grassBlades = n;
    if (this.grass) this.grass.count = Math.min(this.grassBuilt, n);
  }
  /** blades drawn right now (tests / diagnostics) */
  get grassDrawn(): number {
    return this.grass?.count ?? 0;
  }
  /** rebuild the scenery for a new stage frame; the butterflies keep flying */
  relayout(f: GardenFrame, unit: number): void {
    // same frame and scale → nothing to rebuild (a rebuild disposes every decor geometry / material and
    // recompiles their shaders: a visible stall, and wasted GPU work)
    const key = JSON.stringify(f) + '|' + unit;
    if (key === this.frameKey) return;
    this.frameKey = key;
    this.root.scale.setScalar(unit);
    const first = !this.frame;
    this.frame = f;
    this.buildScenery(f);
    this.world.min = [f.x0 + 0.05, f.groundY + 0.1, f.backZ + 0.05];
    this.world.max = [f.x1 - 0.05, Math.min(f.topY, f.groundY + 1.45), f.nearZ - 0.08];
    this.refreshWorld();
    if (first)
      this.bugs.forEach((b, i) => {
        const r = (i + 1) / (this.bugs.length + 1);
        b.f.pos = [f.x0 + (f.x1 - f.x0) * r, f.groundY + 0.5 + 0.25 * r, f.backZ + 0.3 + 0.2 * i];
        b.f.target = [...b.f.pos];
      });
  }

  get butterflyCount(): number {
    return this.bugs.length;
  }
  /** obstacles other than the garden's own (character, posts) in local U */
  setObstacles(c: Capsule[]): void {
    this.extraObstacles = c;
    this.refreshWorld();
  }
  /** moving / optional perches (post caps, fingertip); null removes */
  setPerch(id: string, pos: V3 | null): void {
    if (pos) this.extraPerches.set(id, pos);
    else this.extraPerches.delete(id);
    this.refreshWorld();
  }

  private refreshWorld(): void {
    const stems: Capsule[] = this.flowerPerches.map((p) => ({ x: p.pos[0], z: p.pos[2], y0: p.pos[1] - 0.4, y1: p.pos[1] - 0.06, r: 0.02 }));
    this.world.obstacles = [...this.extraObstacles, ...stems];
    // keep perch objects stable (ids) but update positions in place
    const perches: Perch[] = [...this.flowerPerches, ...this.lanternPerches];
    for (const [id, pos] of this.extraPerches) perches.push({ id, pos });
    this.world.perches = perches;
  }

  update(dt: number): void {
    if (!this.frame) return;
    this.t += dt;
    this.grassTime.value = this.t;
    const f = this.frame;
    const step = Math.min(dt, 1 / 20);
    for (const b of this.bugs) {
      const taken = new Set(this.bugs.filter((o) => o !== b && o.f.perch).map((o) => o.f.perch!));
      stepFlight(b.f, this.world, step, { taken });
      b.hind += (b.f.wing - b.hind) * Math.min(1, step * 22); // hind wings lag the fore wings
      const landed = b.f.mode === 'landed';
      // the body rests on its legs above the perch point
      b.rig.root.position.set(b.f.pos[0], b.f.pos[1] + (landed ? 0.075 * SPAN : 0), b.f.pos[2]);
      poseButterfly(b.rig, b.f.wing, b.hind, b.f.yaw, b.f.pitch, b.f.roll, landed);
      // dynamic ground shadow: on the terrace under the insect, softer and larger with height
      const gy = b.f.pos[2] >= f.foldZ ? f.groundY : f.floorY;
      const h = Math.max(0, b.f.pos[1] - gy);
      b.shadow.position.set(b.f.pos[0], gy + 0.004, b.f.pos[2]);
      b.shadow.scale.setScalar(SPAN * (0.7 + h * 0.9));
      (b.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.08, 0.65 - h * 0.45);
    }
  }

  /**
   * tap: a ray in WORLD space. The butterfly NEAREST along the ray (within reach of it) flees; one farther
   * than `maxWorldT` (e.g. behind the character's body) is hidden and cannot take the tap.
   */
  onTap(ray: THREE.Ray, maxWorldT = Infinity): boolean {
    this.root.updateMatrixWorld();
    const inv = this.root.matrixWorld.clone().invert();
    const r = ray.clone().applyMatrix4(inv); // direction re-normalised → t in local U
    const maxT = maxWorldT / this.root.scale.x;
    let hit: Bug | null = null;
    let bestT = Infinity;
    const p = new THREE.Vector3();
    for (const b of this.bugs) {
      p.set(...b.f.pos);
      if (r.distanceToPoint(p) >= 0.16) continue;
      const t = p.sub(r.origin).dot(r.direction);
      if (t > 0 && t < maxT && t < bestT) {
        bestT = t;
        hit = b;
      }
    }
    if (!hit) return false;
    scare(hit.f, this.world, [r.origin.x, r.origin.y, r.origin.z]);
    return true;
  }

  /** test / diagnostics snapshot */
  snapshot() {
    return {
      bugs: this.bugs.map((b) => ({ species: b.rig.species, pos: [...b.f.pos], mode: b.f.mode, perch: b.f.perch, wing: b.f.wing, hind: b.hind })),
      perches: this.world.perches.map((p) => ({ id: p.id, pos: [...p.pos] })),
      obstacles: this.world.obstacles.length,
      bounds: { min: [...this.world.min], max: [...this.world.max] },
    };
  }

  dispose(): void {
    this.disposeScenery();
    this.matCache.forEach((m) => m.dispose());
    this.matCache.clear();
    for (const b of this.bugs) {
      b.rig.dispose();
      b.shadow.geometry.dispose();
      (b.shadow.material as THREE.Material).dispose();
    }
    disposeButterflyTextures();
    shadowTex?.dispose();
    shadowTex = null;
  }

  /**
   * decor materials live as long as the garden: a relayout (e.g. a new hinge angle) rebuilds geometry only.
   * Disposing them released their shader programs, so every rebuild recompiled every decor shader (a stall).
   */
  private matCache = new Map<string, THREE.Material>();
  private mat<T extends THREE.Material>(key: string, make: () => T): T {
    let m = this.matCache.get(key) as T | undefined;
    if (!m) {
      m = make();
      this.matCache.set(key, m);
    }
    return m;
  }
  private disposeScenery(): void {
    this.scenery.traverse((o) => (o as THREE.Mesh).geometry?.dispose?.());
    this.scenery.clear();
  }

  private buildScenery(f: GardenFrame): void {
    this.disposeScenery();
    const rnd = (() => {
      let r = this.seed * 977 + 5;
      return () => (r = (r * 16807) % 2147483647) / 2147483647;
    })();
    const W = f.x1 - f.x0;
    const groundZ = f.groundZ ?? f.nearZ;
    // ONE ground mesh across the crease (Directive 06-S AC-SC-09): y = groundY + 0.002 + meadowHeight(x, z),
    // colour = meadowColour(x, z); front and back are the same surface, lit by the same lights
    {
      const side = f.side ?? W * 0.2;
      const gx0 = f.x0 - side, gx1 = f.x1 + side, gz0 = f.backZ - 0.1, gz1 = groundZ;
      const g = new THREE.PlaneGeometry(gx1 - gx0, gz1 - gz0, 72, 72);
      g.rotateX(-Math.PI / 2);
      g.translate((gx0 + gx1) / 2, 0, (gz0 + gz1) / 2);
      const p = g.attributes.position as THREE.BufferAttribute;
      const col = new Float32Array(p.count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getZ(i);
        p.setY(i, f.groundY + 0.002 + meadowHeight(x, z));
        meadowColour(x, z, c);
        col.set([c.r, c.g, c.b], i * 3);
      }
      g.computeVertexNormals();
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      // Lambert (diffuse only): the colour of a patch of meadow must not depend on the viewing angle
      const m = new THREE.Mesh(g, this.mat('ground', () => new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true })));
      m.receiveShadow = true;
      m.name = 'garden-ground';
      this.scenery.add(m);
    }
    const groundAt = (x: number, z: number) => f.groundY + 0.002 + meadowHeight(x, z);
    // grass: instanced tapered blades with a wind sway in the vertex shader
    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.05, 0, 0, 0.05, 0, 0, -0.03, 0.5, 0, 0.03, 0.5, 0, 0, 1, 0], 3));
    // darker root, lighter tip
    blade.setAttribute('color', new THREE.Float32BufferAttribute([0.5, 0.55, 0.45, 0.5, 0.55, 0.45, 0.8, 0.88, 0.72, 0.8, 0.88, 0.72, 0.95, 1, 0.82], 3));
    // both windings with the GROUND's normal (up) on every vertex: a blade is lit like the meadow floor from
    // either side. With per-face normals + DoubleSide the back-lit side read black from above (lower display)
    // and bright yellow along the view (upper display), so one meadow looked like two different sheets.
    blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 0, 2, 1, 1, 2, 3, 2, 4, 3]);
    blade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    const gm = this.mat('grass', () => new THREE.MeshLambertMaterial({ color: MEADOW.blade, vertexColors: true })); // view-independent, as the floor
    const time = this.grassTime;
    gm.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float ph = instanceMatrix[3].x * 9.0 + instanceMatrix[3].z * 7.0;
        transformed.x += sin(uTime * 1.7 + ph) * 0.12 * position.y * position.y;
        transformed.z += cos(uTime * 1.3 + ph * 0.7) * 0.06 * position.y * position.y;`,
      );
    };
    const N = 2800; // the lower display looks down: enough blades that it also reads as grass, not floor
    const grass = new THREE.InstancedMesh(blade, gm, N);
    grass.name = 'garden-grass';
    const q = new THREE.Quaternion();
    // T1-4 LOD order: every prefix is a spatially even thinning, far meadow thinned before the near one (a
    // CONTINUOUS function of depth — no step at the crease), off-screen blades first of all. One uniform scatter
    // over the whole ground (Directive 06-S): the density is a function of the world position only.
    const blades: { m: THREE.Matrix4; key: number }[] = [];
    const hash = (i: number) => { const v = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return v - Math.floor(v); };
    const bladeSide = f.side ? f.side / 2 : W * 0.15;
    const bladeZ = f.nearZ + (groundZ - f.nearZ) * 0.7; // no blades right in front of the eye
    const bx0 = f.x0 - bladeSide, bx1 = f.x1 + bladeSide;
    for (let i = 0; i < N * 3 && blades.length < N; i++) {
      const x = bx0 + rnd() * (bx1 - bx0);
      const z = f.backZ + rnd() * (bladeZ - 0.02 - f.backZ);
      if (Math.hypot(x, z) < 0.2) continue; // keep the character's feet clear (a wide bare patch read as a flat floor)
      const y = groundAt(x, z) - 0.002;
      const depth = Math.min(1, Math.max(0, (f.foldZ - z) / Math.max(1e-6, f.foldZ - f.backZ)));
      q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.4, rnd() * Math.PI, (rnd() - 0.5) * 0.4));
      const s = 0.045 + rnd() * 0.08;
      const offScreen = x < f.x0 || x > f.x1;
      const u = hash(blades.length);
      blades.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.clone(), new THREE.Vector3(s, s, s)), key: offScreen ? 2 + u : u * (1 + 0.6 * depth) });
    }
    blades.sort((a, b) => a.key - b.key);
    blades.forEach((b, i) => grass.setMatrixAt(i, b.m));
    this.grass = grass;
    this.grassBuilt = blades.length;
    grass.count = Math.min(blades.length, this.grassBlades);
    grass.receiveShadow = true;
    this.scenery.add(grass);
    // stones
    for (let i = 0; i < 6; i++) {
      const g = new THREE.IcosahedronGeometry(1, 1);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) p.setXYZ(k, p.getX(k) * (0.85 + rnd() * 0.3), p.getY(k) * (0.55 + rnd() * 0.2), p.getZ(k) * (0.85 + rnd() * 0.3));
      g.computeVertexNormals();
      const st = new THREE.Mesh(g, this.mat('stone', () => new THREE.MeshStandardMaterial({ color: 0x6d6a64, roughness: 0.85, flatShading: true })));
      const back = i >= 3;
      const s = 0.03 + rnd() * 0.04;
      let x = f.x0 + rnd() * W;
      const z = back ? f.backZ + 0.1 + rnd() * (f.foldZ - f.backZ - 0.2) : f.foldZ + 0.08 + rnd() * (f.nearZ - f.foldZ - 0.16);
      if (!back && Math.abs(x) < 0.4) x = Math.sign(x || 1) * (0.4 + rnd() * 0.2);
      st.scale.setScalar(s);
      st.position.set(x, groundAt(x, z) - 0.002 + s * 0.3, z);
      st.rotation.y = rnd() * 6;
      st.castShadow = st.receiveShadow = true;
      st.name = 'garden-stone';
      this.scenery.add(st);
    }
    // flowers (perches): 3 on the front meadow, 3 on the sunken meadow
    this.flowerPerches = [];
    const colors = [0xff6fa8, 0xffd23f, 0xb48cff, 0xff8a4d, 0xffffff, 0x7fc8ff];
    for (let i = 0; i < 6; i++) {
      const back = i >= 3;
      let x = f.x0 + W * (0.12 + ((i % 3) / 3) * 0.8 + rnd() * 0.1);
      const z = back ? f.backZ + 0.15 + rnd() * (f.foldZ - f.backZ - 0.3) : f.foldZ + 0.1 + rnd() * (f.nearZ - f.foldZ - 0.2);
      if (!back && Math.abs(x) < 0.38) x = Math.sign(x || 1) * 0.38;
      const base = groundAt(x, z) - 0.002;
      const h = 0.22 + rnd() * 0.18 + (back ? 0.15 : 0);
      const top = this.buildFlower(colors[i], h, rnd);
      top.position.set(x, base, z);
      this.scenery.add(top);
      this.flowerPerches.push({ id: `flower-${i}`, pos: [x, base + h + 0.012, z] });
    }
    // Directive 05.1 S2: natural depth cues instead of engineering markers — a stone lantern on the sunken
    // meadow behind the fold, a small one at the front, and a leafy branch in the foreground (it occludes
    // and reveals as the head moves)
    const big = this.buildLantern(0.62, rnd);
    // (a narrow window: never behind the character)
    { const x = Math.min(f.x0 + W * 0.2, -0.45), z = f.backZ + (f.foldZ - f.backZ) * 0.35; big.position.set(x, groundAt(x, z) - 0.002, z); }
    big.rotation.y = 0.4;
    this.scenery.add(big);
    const small = this.buildLantern(0.3, rnd);
    { const x = Math.max(f.x1 - W * 0.16, 0.4), z = f.foldZ + (f.nearZ - f.foldZ) * 0.55; small.position.set(x, groundAt(x, z) - 0.002, z); }
    small.rotation.y = -0.3;
    this.scenery.add(small);
    this.lanternPerches = [
      { id: 'lantern-big', pos: [big.position.x, big.position.y + 0.62 * 1.02, big.position.z] },
      { id: 'lantern-small', pos: [small.position.x, small.position.y + 0.3 * 1.02, small.position.z] },
    ];
    this.scenery.add(this.buildBranch(f, rnd));
  }

  /** stone tōrō: plinth, shaft, platform, glowing fire box, curved hexagonal roof, jewel finial */
  private buildLantern(h: number, rnd: () => number): THREE.Group {
    const g = new THREE.Group();
    g.name = 'garden-lantern';
    // weathered granite with moss toward the bottom (vertex colours)
    const stone = this.mat('lantern-stone', () => new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.92, metalness: 0 }));
    const paint = (geo: THREE.BufferGeometry, y0: number) => {
      const p = geo.attributes.position as THREE.BufferAttribute;
      const col = new Float32Array(p.count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < p.count; i++) {
        // slight chisel irregularity
        p.setXYZ(i, p.getX(i) * (1 + (rnd() - 0.5) * 0.04), p.getY(i), p.getZ(i) * (1 + (rnd() - 0.5) * 0.04));
        const y = (p.getY(i) + y0) / h;
        c.setRGB(0.12, 0.115, 0.1).lerp(new THREE.Color(0x1a2410), Math.max(0, 0.55 - y) * 1.2 * rnd());
        c.multiplyScalar(0.8 + rnd() * 0.25);
        col.set([c.r, c.g, c.b], i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.computeVertexNormals();
      return geo;
    };
    const piece = (geo: THREE.BufferGeometry, y: number) => {
      const m = new THREE.Mesh(paint(geo, y), stone);
      m.position.y = y;
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      return m;
    };
    const lathe = (pts: [number, number][], seg: number) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r * h, y * h)), seg);
    piece(lathe([[0, 0], [0.2, 0], [0.21, 0.04], [0.17, 0.07], [0.12, 0.1], [0, 0.1]], 6), 0); // plinth
    piece(lathe([[0, 0], [0.07, 0], [0.06, 0.3], [0.065, 0.32], [0, 0.32]], 16), 0.1 * h); // shaft
    piece(lathe([[0, 0], [0.09, 0], [0.17, 0.05], [0.17, 0.07], [0, 0.07]], 6), 0.42 * h); // platform
    // fire box: four stone posts and warm glowing paper panels
    const boxY = 0.49 * h;
    const bh = 0.16 * h;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const post = piece(new THREE.BoxGeometry(0.035 * h, bh, 0.035 * h), boxY + bh / 2);
      post.position.x = Math.cos(a) * 0.1 * h;
      post.position.z = Math.sin(a) * 0.1 * h;
    }
    const glow = new THREE.Mesh(new THREE.BoxGeometry(0.15 * h, bh * 0.92, 0.15 * h), this.mat('lantern-glow', () => new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffa84a, emissiveIntensity: 1.6, roughness: 0.9 })));
    glow.position.y = boxY + bh / 2;
    g.add(glow);
    // no PointLight: its orange pool fell mostly on the back meadow (upper display) and tinted it differently
    // from the front meadow. The lantern glows by its emissive window only.
    // roof: a curved hexagonal cap with upturned eaves, then the jewel finial
    piece(lathe([[0, 0], [0.25, 0.0], [0.27, 0.03], [0.2, 0.05], [0.12, 0.1], [0.05, 0.15], [0, 0.16]], 6), boxY + bh);
    const jewel = piece(lathe([[0, 0], [0.04, 0.0], [0.05, 0.03], [0.035, 0.07], [0.01, 0.1], [0, 0.11]], 12), boxY + bh + 0.16 * h);
    jewel.scale.setScalar(1);
    return g;
  }

  /** a leafy branch reaching in from the near left, above the lower display (foreground occluder) */
  private buildBranch(f: GardenFrame, rnd: () => number): THREE.Group {
    const g = new THREE.Group();
    g.name = 'garden-branch';
    const zNear = f.nearZ - 0.2;
    const x0 = Math.min(f.x0, -0.78); // its tip (x0 + 0.48) stays clear of the character's face in a narrow window
    const pts = [
      new THREE.Vector3(x0 - 0.35, 1.15, zNear),
      new THREE.Vector3(x0 + 0.05, 1.02, zNear - 0.05),
      new THREE.Vector3(x0 + 0.3, 0.98, zNear - 0.12),
      new THREE.Vector3(x0 + 0.48, 0.9, zNear - 0.2),
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    const bark = this.mat('bark', () => new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.95 }));
    const main = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.014, 8), bark);
    main.castShadow = true;
    g.add(main);
    // tapering twigs
    const leafGeo = new THREE.BufferGeometry();
    // a pointed leaf with a centre fold (two triangles each side)
    leafGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.018, 0.004, 0.025, 0, 0.006, 0.07, -0.018, 0.004, 0.025], 3));
    leafGeo.setIndex([0, 1, 2, 0, 2, 3]);
    leafGeo.computeVertexNormals();
    const leafMat = this.mat('leaf', () => new THREE.MeshStandardMaterial({ color: 0x3f7a35, roughness: 0.7, side: THREE.DoubleSide }));
    const N = 90;
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, N);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const t = 0.15 + rnd() * 0.85;
      const p = curve.getPoint(t);
      p.add(new THREE.Vector3((rnd() - 0.5) * 0.08, (rnd() - 0.6) * 0.06, (rnd() - 0.5) * 0.08));
      q.setFromEuler(new THREE.Euler(rnd() * 1.2 + 0.6, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.8));
      const s = 0.7 + rnd() * 0.6;
      m4.compose(p, q, new THREE.Vector3(s, s, s));
      leaves.setMatrixAt(i, m4);
      leaves.setColorAt(i, col.setHSL(0.27 + rnd() * 0.06, 0.45 + rnd() * 0.2, 0.22 + rnd() * 0.12));
    }
    leaves.castShadow = true;
    g.add(leaves);
    return g;
  }

  private buildFlower(color: number, h: number, rnd: () => number): THREE.Group {
    const g = new THREE.Group();
    g.name = 'garden-flower';
    const lean = (rnd() - 0.5) * 0.05;
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(lean, h * 0.5, -lean), new THREE.Vector3(0, h, 0));
    const stemMat = this.mat('stem', () => new THREE.MeshStandardMaterial({ color: 0x3f7a2e, roughness: 0.7 }));
    const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.006, 6), stemMat);
    stem.castShadow = true;
    g.add(stem);
    // two leaves
    for (const s of [-1, 1]) {
      const lg = new THREE.SphereGeometry(1, 10, 6);
      lg.scale(0.045, 0.006, 0.016);
      const leaf = new THREE.Mesh(lg, stemMat);
      leaf.position.set(s * 0.03, h * (0.3 + rnd() * 0.2), 0);
      leaf.rotation.z = s * 0.5;
      leaf.castShadow = true;
      g.add(leaf);
    }
    const petalMat = this.mat(`petal-${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.55, side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.12 }));
    const pg = new THREE.SphereGeometry(1, 12, 8);
    pg.scale(0.035, 0.006, 0.015);
    pg.translate(0.034, 0, 0);
    const head = new THREE.Group();
    head.position.y = h;
    head.rotation.x = -0.25;
    const np = 7;
    for (let i = 0; i < np; i++) {
      const p = new THREE.Mesh(pg, petalMat);
      p.rotation.set(0, (i / np) * Math.PI * 2, 0.25);
      p.castShadow = true;
      head.add(p);
    }
    const c = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 8), this.mat('flower-centre', () => new THREE.MeshStandardMaterial({ color: 0x5a3a12, roughness: 0.9 })));
    c.scale.y = 0.6;
    head.add(c);
    g.add(head);
    return g;
  }
}
