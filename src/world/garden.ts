/**
 * Directive 04.2A WP-01 — Butterfly Garden. Lives INSIDE the proof scene's stage group (shared lights,
 * shadow map, depth buffer and physical scale with the character and the reference posts).
 * Local units: character heights U (root.scale = unit), stage-local axes (x right, y up, z to the viewer).
 *
 * Ground: a meadow patch on the lower display (y = ground) and a SUNKEN meadow behind the fold
 * (y = floorY) — two terraces, never one sheet across the crease (Owner O-2). Flowers are perches;
 * butterflies also land on post caps and on an extended fingertip of the character.
 */
import * as THREE from 'three';
import { buildButterfly, disposeButterflyTextures, poseButterfly, SPECIES, type ButterflyRig } from './butterfly';
import { createFlight, scare, stepFlight, type Capsule, type FlightState, type FlightWorld, type Perch, type V3 } from './flight';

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
}

interface Bug {
  rig: ButterflyRig;
  f: FlightState;
  hind: number;
  shadow: THREE.Mesh;
}

const SPAN = 0.2; // wingspan in U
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

  /** rebuild the scenery for a new stage frame; the butterflies keep flying */
  relayout(f: GardenFrame, unit: number): void {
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
    const perches: Perch[] = [...this.flowerPerches];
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
    for (const b of this.bugs) {
      b.rig.dispose();
      b.shadow.geometry.dispose();
      (b.shadow.material as THREE.Material).dispose();
    }
    disposeButterflyTextures();
    shadowTex?.dispose();
    shadowTex = null;
  }

  private disposeScenery(): void {
    this.scenery.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose?.();
    });
    this.scenery.clear();
  }

  private buildScenery(f: GardenFrame): void {
    this.disposeScenery();
    const rnd = (() => {
      let r = this.seed * 977 + 5;
      return () => (r = (r * 16807) % 2147483647) / 2147483647;
    })();
    const W = f.x1 - f.x0;
    // terraces: front meadow on the lower display, sunken meadow behind the fold
    const soil = (x0: number, x1: number, z0: number, z1: number, y: number, color: number) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 48, 32);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setZ(i, (rnd() - 0.5) * 0.012); // gentle relief
      g.computeVertexNormals();
      // mottled meadow: per-vertex moss / soil / dry-grass variation (no flat sheet of one colour)
      const base = new THREE.Color(color);
      const tint = [new THREE.Color(0x3b2a1a), new THREE.Color(0x56702e), new THREE.Color(0x1a2614)];
      const col = new Float32Array(p.count * 3);
      const c = new THREE.Color();
      const ph = [rnd() * 6, rnd() * 6, rnd() * 6];
      for (let i = 0; i < p.count; i++) {
        // smooth patches (sum of sines over the ground position), not per-vertex noise
        const x = p.getX(i) * 7;
        const y = p.getY(i) * 7;
        const n = (k: number) => 0.5 + 0.25 * Math.sin(x * (0.9 + k * 0.4) + ph[k]) * Math.cos(y * (1.1 - k * 0.2) + ph[(k + 1) % 3]) + 0.25 * Math.sin((x + y) * 0.6 + ph[k] * 2);
        c.copy(base).lerp(tint[0], n(0) * 0.45).lerp(tint[1], n(1) * 0.35).lerp(tint[2], n(2) * 0.3);
        col.set([c.r, c.g, c.b], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95 }));
      m.rotation.x = -Math.PI / 2;
      m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
      m.receiveShadow = true;
      m.name = 'garden-ground';
      this.scenery.add(m);
    };
    soil(f.x0, f.x1, f.foldZ, f.nearZ, f.groundY + 0.002, 0x1e2a16);
    soil(f.x0 - W * 0.2, f.x1 + W * 0.2, f.backZ - 0.1, f.foldZ, f.floorY, 0x15200f);
    // grass: instanced tapered blades with a wind sway in the vertex shader
    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.05, 0, 0, 0.05, 0, 0, -0.03, 0.5, 0, 0.03, 0.5, 0, 0, 1, 0], 3));
    // darker root, lighter tip
    blade.setAttribute('color', new THREE.Float32BufferAttribute([0.35, 0.45, 0.3, 0.35, 0.45, 0.3, 0.75, 0.9, 0.6, 0.75, 0.9, 0.6, 1, 1, 0.8], 3));
    blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
    blade.computeVertexNormals();
    const gm = new THREE.MeshStandardMaterial({ color: 0x5f9a42, vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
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
    const N = 1600;
    const grass = new THREE.InstancedMesh(blade, gm, N);
    grass.name = 'garden-grass';
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    let n = 0;
    for (let i = 0; i < N * 3 && n < N; i++) {
      const back = rnd() < 0.55;
      const x = f.x0 - (back ? W * 0.15 : 0) + rnd() * (W + (back ? W * 0.3 : 0));
      const z = back ? f.backZ + rnd() * (f.foldZ - f.backZ - 0.02) : f.foldZ + 0.02 + rnd() * (f.nearZ - f.foldZ - 0.04);
      if (!back && Math.hypot(x, z) < 0.42) continue; // keep the character's stage clear
      const y = back ? f.floorY : f.groundY;
      q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.4, rnd() * Math.PI, (rnd() - 0.5) * 0.4));
      const s = 0.045 + rnd() * 0.08;
      m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s));
      grass.setMatrixAt(n++, m4);
    }
    grass.count = n;
    grass.receiveShadow = true;
    this.scenery.add(grass);
    // stones
    for (let i = 0; i < 6; i++) {
      const g = new THREE.IcosahedronGeometry(1, 1);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) p.setXYZ(k, p.getX(k) * (0.85 + rnd() * 0.3), p.getY(k) * (0.55 + rnd() * 0.2), p.getZ(k) * (0.85 + rnd() * 0.3));
      g.computeVertexNormals();
      const st = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x6d6a64, roughness: 0.85, flatShading: true }));
      const back = i >= 3;
      const s = 0.03 + rnd() * 0.04;
      let x = f.x0 + rnd() * W;
      const z = back ? f.backZ + 0.1 + rnd() * (f.foldZ - f.backZ - 0.2) : f.foldZ + 0.08 + rnd() * (f.nearZ - f.foldZ - 0.16);
      if (!back && Math.abs(x) < 0.4) x = Math.sign(x || 1) * (0.4 + rnd() * 0.2);
      st.scale.setScalar(s);
      st.position.set(x, (back ? f.floorY : f.groundY) + s * 0.3, z);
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
      const base = back ? f.floorY : f.groundY;
      const h = 0.22 + rnd() * 0.18 + (back ? 0.15 : 0);
      const top = this.buildFlower(colors[i], h, rnd);
      top.position.set(x, base, z);
      this.scenery.add(top);
      this.flowerPerches.push({ id: `flower-${i}`, pos: [x, base + h + 0.012, z] });
    }
  }

  private buildFlower(color: number, h: number, rnd: () => number): THREE.Group {
    const g = new THREE.Group();
    g.name = 'garden-flower';
    const lean = (rnd() - 0.5) * 0.05;
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(lean, h * 0.5, -lean), new THREE.Vector3(0, h, 0));
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x3f7a2e, roughness: 0.7 });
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
    const petalMat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.12 });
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
    const c = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 8), new THREE.MeshStandardMaterial({ color: 0x5a3a12, roughness: 0.9 }));
    c.scale.y = 0.6;
    head.add(c);
    g.add(head);
    return g;
  }
}
