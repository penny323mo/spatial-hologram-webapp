/**
 * SCENE 01 — Spatial Geometry Lab. Pure geometry for validating the projection:
 *  - in-plane fiducials (zero depth): must stay pinned to the glass for ANY eye position
 *  - floor grid that continues from the lower display through the upper display
 *  - objects above the floor, below the floor ("pit"), floating, and spanning the fold
 *  - world axes at the hinge centre, 1 cm ruler along the hinge
 */
import * as THREE from 'three';
import type { ScreenPlane } from '../core/math/kooima';
import type { QualitySettings } from '../perf/adaptive-performance';
import type { SceneContext, SpatialScene } from './scene-types';

const NEON = { cyan: 0x35e0ff, magenta: 0xff4fd8, amber: 0xffc14d, lime: 0x8dff6a, white: 0xe8f4ff };

function lineMat(color: number, opacity = 1) {
  return new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity, fog: false });
}

function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    m.geometry?.dispose?.();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose?.();
  });
}

export class GeometryLab implements SpatialScene {
  readonly id = 'lab' as const;
  readonly title = 'Spatial Geometry Lab';
  readonly root = new THREE.Group();
  private dynamic = new THREE.Group();
  private fiducials = new THREE.Group();
  private spinners: THREE.Object3D[] = [];
  private floater: THREE.Object3D | null = null;
  private baseY = 0;
  private motion = 'Animate';

  constructor() {
    this.root.name = 'geometry-lab';
    this.root.add(this.dynamic, this.fiducials);
    this.root.add(new THREE.HemisphereLight(0xbfe9ff, 0x1a1030, 1.3));
    const d = new THREE.DirectionalLight(0xffffff, 1.6);
    d.position.set(0.3, 1, 0.6);
    this.root.add(d);
  }

  motions(): string[] {
    return ['Animate', 'Freeze'];
  }
  currentMotion(): string {
    return this.motion;
  }
  setMotion(name: string): void {
    this.motion = name;
  }
  setQuality(_q: QualitySettings): void {}

  relayout(ctx: SceneContext): void {
    disposeTree(this.dynamic);
    this.dynamic.clear();
    this.spinners = [];
    const g = this.dynamic;
    const u = ctx.unit;
    const L = ctx.layout;
    const W = L.viewportM.w;
    const front = L.dual ? L.dual.lower.pa[2] : u; // near edge of lower display
    const cm = 0.01;

    // 1) Floor grid on y=0 — 1 cm cells, from the near edge of the lower display to far behind.
    const gridPts: number[] = [];
    const xMax = Math.ceil(W / 2 / cm + 6) * cm;
    for (let x = -xMax; x <= xMax + 1e-9; x += cm) gridPts.push(x, 0, front, x, 0, -0.4);
    for (let z = Math.floor(front / cm) * cm; z >= -0.4; z -= cm) gridPts.push(-xMax, 0, z, xMax, 0, z);
    const grid = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(gridPts, 3)), lineMat(0x1f6f8f, 0.75));
    g.add(grid);

    // 2) In-plane fiducials: crosses + frame drawn exactly ON each display plane (zero depth).
    this.updateGeometry(L);

    // 3) Axes at hinge centre
    const ax = (to: [number, number, number], c: number) =>
      new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(...to)]), lineMat(c));
    g.add(ax([u * 0.5, 0, 0], 0xff5050), ax([0, u * 0.5, 0], 0x50ff7a), ax([0, 0, u * 0.5], 0x5aa0ff));

    // 4) 1 cm ruler ticks along the hinge (x axis)
    const ticks: number[] = [];
    for (let x = -Math.floor(W / 2 / cm) * cm; x <= W / 2; x += cm) {
      const big = Math.abs(Math.round(x / cm)) % 5 === 0;
      ticks.push(x, 0, 0, x, 0, big ? 0.004 : 0.002);
    }
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(ticks, 3)), lineMat(NEON.white)));

    const zMid = L.dual ? front * 0.45 : -u * 0.3;
    const s = u * 0.22;
    // 5) Cube standing on the floor (pop-out)
    const cube = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), new THREE.MeshStandardMaterial({ color: 0x1a3a66, emissive: 0x0b1d33, roughness: 0.35, metalness: 0.2 }));
    cube.position.set(-W * 0.22, s / 2, zMid);
    cube.add(new THREE.LineSegments(new THREE.EdgesGeometry(cube.geometry), lineMat(NEON.cyan)));
    g.add(cube);
    // 6) A pit sunk BELOW the lower display (negative y) — must look like a hole in the glass.
    const pit = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(s, s, s)), lineMat(NEON.magenta));
    pit.position.set(W * 0.22, -s / 2, zMid);
    g.add(pit);
    const pitFloor = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ color: 0x3a0b38 }));
    pitFloor.rotation.x = -Math.PI / 2;
    pitFloor.position.set(W * 0.22, -s, zMid);
    g.add(pitFloor);
    // 7) Floating sphere in front of the upper display
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(s * 0.45, 32, 16), new THREE.MeshStandardMaterial({ color: 0xffb347, emissive: 0x442200, roughness: 0.25, metalness: 0.4 }));
    sphere.add(new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.SphereGeometry(s * 0.47, 12, 6)), lineMat(NEON.amber, 0.35)));
    this.baseY = u * 0.55;
    sphere.position.set(0, this.baseY, zMid * 0.6);
    this.floater = sphere;
    g.add(sphere);
    // 8) Straight rod lying on the floor crossing the fold (lower display → behind upper display)
    const rodGeo = new THREE.CylinderGeometry(u * 0.012, u * 0.012, 1, 12);
    rodGeo.rotateX(Math.PI / 2);
    const rod = new THREE.Mesh(rodGeo, new THREE.MeshStandardMaterial({ color: 0x35e0ff, emissive: 0x0d4a5c }));
    const z0 = front * 0.9;
    const z1 = -u * 1.2;
    rod.scale.z = z0 - z1;
    rod.position.set(W * 0.05, u * 0.012, (z0 + z1) / 2);
    g.add(rod);
    // 9) Tall standing arch straddling the hinge region
    const arch = new THREE.Mesh(new THREE.TorusGeometry(u * 0.42, u * 0.015, 10, 64, Math.PI), new THREE.MeshStandardMaterial({ color: 0xff4fd8, emissive: 0x4a0c40 }));
    arch.position.set(0, 0, front * 0.12);
    g.add(arch);
    // 10) A diagonal 3-D line through space crossing both displays' frusta
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-W * 0.45, u * 0.02, front * 0.85), new THREE.Vector3(W * 0.45, u * 0.7, -u * 0.8)]), lineMat(NEON.white)));
    // 11) Distant pillars for depth cueing
    for (let i = -2; i <= 2; i++) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(u * 0.06, u * 1.4, u * 0.06), new THREE.MeshStandardMaterial({ color: 0x223355, emissive: 0x08101f }));
      pillar.position.set(i * W * 0.3, u * 0.7, -u * 2.2);
      pillar.add(new THREE.LineSegments(new THREE.EdgesGeometry(pillar.geometry), lineMat(0x3b6ea8)));
      g.add(pillar);
    }
    // 12) Rotating octahedron on the floor (motion reference)
    const oct = new THREE.Mesh(new THREE.OctahedronGeometry(s * 0.4), new THREE.MeshStandardMaterial({ color: 0x8dff6a, emissive: 0x153d0c, flatShading: true }));
    oct.position.set(-W * 0.05, s * 0.45, -u * 0.5);
    this.spinners.push(oct);
    g.add(oct);
  }

  /** hinge moved: only the in-plane fiducials depend on the plane poses */
  updateGeometry(L: SceneContext['layout']): void {
    disposeTree(this.fiducials);
    this.fiducials.clear();
    for (const p of L.planes) this.fiducials.add(this.planeFiducials(p.plane, p.id === 'lower' ? NEON.amber : NEON.lime));
  }

  private planeFiducials(p: ScreenPlane, color: number): THREE.Group {
    const grp = new THREE.Group();
    const A = new THREE.Vector3(...p.pa);
    const B = new THREE.Vector3(...p.pb);
    const C = new THREE.Vector3(...p.pc);
    const r = B.clone().sub(A);
    const up = C.clone().sub(A);
    const D = A.clone().add(r).add(up);
    const at = (u: number, v: number) => A.clone().addScaledVector(r, u).addScaledVector(up, v);
    // frame inset 1.5 %
    const e = 0.015;
    grp.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([at(e, e), at(1 - e, e), at(1 - e, 1 - e), at(e, 1 - e)]), lineMat(color, 0.7)));
    // corner crosses + centre cross, each 4 mm
    const len = 0.004;
    const rn = r.clone().normalize().multiplyScalar(len);
    const un = up.clone().normalize().multiplyScalar(len);
    const pts: THREE.Vector3[] = [];
    for (const [u, v] of [[0.08, 0.1], [0.92, 0.1], [0.08, 0.9], [0.92, 0.9], [0.5, 0.5]]) {
      const c = at(u, v);
      pts.push(c.clone().sub(rn), c.clone().add(rn), c.clone().sub(un), c.clone().add(un));
    }
    grp.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), lineMat(color)));
    void D;
    return grp;
  }

  update(dt: number, t: number): void {
    if (this.motion === 'Freeze') return;
    for (const s of this.spinners) {
      s.rotation.y += dt * 0.8;
      s.rotation.x += dt * 0.3;
    }
    if (this.floater) this.floater.position.y = this.baseY + Math.sin(t * 1.2) * this.baseY * 0.12;
  }
}
