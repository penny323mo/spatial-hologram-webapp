/**
 * Developer Geometry Visualization (Addendum C2): a third-person view of the physical model —
 * both display planes, hinge axis, camera position/orientation, eye, view frusta and world axes.
 * Rendered into an inset viewport of the same canvas. Hidden by default.
 */
import * as THREE from 'three';
import type { SpatialLayout } from '../core/geometry/layout';
import type { Vec3 } from '../core/math/vec3';

const V = (p: Vec3) => new THREE.Vector3(p[0], p[1], p[2]);

export class GeometryViz {
  enabled = false;
  readonly scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(40, 1, 0.005, 10);
  private lines: THREE.LineSegments;
  private eyeDot: THREE.Mesh;
  private camDot: THREE.Mesh;
  private t = 0;

  constructor() {
    this.scene.background = new THREE.Color(0x060a16);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(3 * 400), 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(3 * 400), 3));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true }));
    this.lines.frustumCulled = false;
    this.eyeDot = new THREE.Mesh(new THREE.SphereGeometry(0.008, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffc14d }));
    this.camDot = new THREE.Mesh(new THREE.SphereGeometry(0.004, 10, 6), new THREE.MeshBasicMaterial({ color: 0x35e0ff }));
    this.scene.add(this.lines, this.eyeDot, this.camDot);
  }

  private build(L: SpatialLayout, eye: Vec3): void {
    const pos: number[] = [];
    const col: number[] = [];
    const seg = (a: Vec3, b: Vec3, c: [number, number, number]) => {
      pos.push(...a, ...b);
      col.push(...c, ...c);
    };
    for (const p of L.planes) {
      const { pa, pb, pc } = p.plane;
      const pd: Vec3 = [pb[0] + pc[0] - pa[0], pb[1] + pc[1] - pa[1], pb[2] + pc[2] - pa[2]];
      const c: [number, number, number] = p.id === 'lower' ? [1, 0.75, 0.3] : [0.55, 1, 0.42];
      seg(pa, pb, c); seg(pb, pd, c); seg(pd, pc, c); seg(pc, pa, c);
      // frustum: eye → corners
      for (const q of [pa, pb, pc, pd]) seg(eye, q, [0.35, 0.35, 0.5]);
    }
    if (L.dual) seg(L.dual.hingeLeft, L.dual.hingeRight, [1, 0.3, 0.85]); // fold axis
    const o = L.camera.position;
    const k = 0.03;
    const along = (d: Vec3): Vec3 => [o[0] + d[0] * k, o[1] + d[1] * k, o[2] + d[2] * k];
    seg(o, along(L.camera.right), [1, 0.3, 0.3]);
    seg(o, along(L.camera.up), [0.3, 1, 0.3]);
    seg(o, along(L.camera.out), [0.3, 0.6, 1]);
    // world axes at origin
    seg([0, 0, 0], [0.05, 0, 0], [1, 0, 0]);
    seg([0, 0, 0], [0, 0.05, 0], [0, 1, 0]);
    seg([0, 0, 0], [0, 0, 0.05], [0, 0.4, 1]);
    const g = this.lines.geometry;
    const pa = g.getAttribute('position') as THREE.BufferAttribute;
    const ca = g.getAttribute('color') as THREE.BufferAttribute;
    (pa.array as Float32Array).fill(0).set(pos.slice(0, pa.array.length));
    (ca.array as Float32Array).set(col.slice(0, ca.array.length));
    pa.needsUpdate = ca.needsUpdate = true;
    g.setDrawRange(0, Math.min(pos.length / 3, 400));
    this.eyeDot.position.copy(V(eye));
    this.camDot.position.copy(V(o));
  }

  render(r: THREE.WebGLRenderer, L: SpatialLayout, eye: Vec3, viewportW: number, viewportH: number, dt: number): void {
    if (!this.enabled) return;
    this.build(L, eye);
    this.t += dt * 0.35;
    const w = Math.round(Math.min(viewportW * 0.46, 300));
    const h = Math.round(w * 0.8);
    const x = 10; // left side: the diagnostics panel sits on the right
    const yTop = 52;
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    const R = 0.75;
    this.cam.position.set(Math.sin(this.t) * R, 0.35, 0.15 + Math.cos(this.t) * R);
    this.cam.lookAt(0, 0.05, 0.05);
    r.setScissorTest(true);
    r.setViewport(x, viewportH - yTop - h, w, h);
    r.setScissor(x, viewportH - yTop - h, w, h);
    r.clear(true, true, false);
    r.render(this.scene, this.cam);
    r.setScissorTest(false);
  }
}
