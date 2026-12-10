/**
 * SCENE 00 — Spatial Illusion Proof (Directive 02 §8).
 * Pure black world, one static object, a soft light pool on the lower display, a real contact
 * shadow. No grid, no axes, no auto-rotation, no particles, no look-at. Objects are anchored to the
 * physical lower display and sized to cross the fold (top projects onto the upper display from the
 * recommended viewing position — see ViewingVolume).
 */
import * as THREE from 'three';
import type { Vec3 } from '../core/math/vec3';
import type { QualitySettings } from '../perf/adaptive-performance';
import type { SceneContext, SpatialScene } from './scene-types';

export const PROOF_VARIANTS = ['P01 站立柱體', 'P02 立方體', 'P03 浮空球體', 'P04 站立人形'] as const;
export type ProofVariant = (typeof PROOF_VARIANTS)[number];

/** proof object height relative to the upper display height (≈ the Pocket-Hologram proportion) */
export const PROOF_HEIGHT_FACTOR = 0.95;

function poolTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, 'rgba(70,82,100,1)');
  grd.addColorStop(0.55, 'rgba(34,40,52,1)');
  grd.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const matte = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05 });

function silhouette(h: number): THREE.Group {
  // simple static humanoid (head ≈ 1/6.5 of height), feet exactly at y = 0
  const g = new THREE.Group();
  const m = matte(0xd9dee8);
  const u = h / 6.5;
  const cap = (r: number, len: number) => new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), m);
  const legL = cap(u * 0.22, u * 2.6);
  legL.position.set(-u * 0.32, u * 1.55, 0);
  const legR = legL.clone();
  legR.position.x = u * 0.32;
  const torso = cap(u * 0.55, u * 1.5);
  torso.position.set(0, u * 3.9, 0);
  torso.scale.set(1, 1, 0.65);
  const armL = cap(u * 0.16, u * 2.0);
  armL.position.set(-u * 0.82, u * 3.85, 0);
  armL.rotation.z = 0.12;
  const armR = armL.clone();
  armR.position.x = u * 0.82;
  armR.rotation.z = -0.12;
  const neck = cap(u * 0.16, u * 0.25);
  neck.position.set(0, u * 5.05, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(u * 0.55, 28, 20), m);
  head.position.set(0, u * 5.75, 0);
  head.scale.set(0.9, 1, 0.95);
  const footL = new THREE.Mesh(new THREE.BoxGeometry(u * 0.36, u * 0.18, u * 0.7), m);
  footL.position.set(-u * 0.32, u * 0.09, u * 0.15);
  const footR = footL.clone();
  footR.position.x = u * 0.32;
  g.add(legL, legR, torso, armL, armR, neck, head, footL, footR);
  return g;
}

export class ProofScene implements SpatialScene {
  readonly id = 'proof' as const;
  readonly title = '空間錯覺驗證';
  readonly root = new THREE.Group();
  private stage = new THREE.Group();
  private object = new THREE.Group();
  private pool: THREE.Mesh;
  private catcher: THREE.Mesh;
  private key: THREE.DirectionalLight;
  variant: ProofVariant = 'P04 站立人形';
  /** world-space points used by the viewing-volume engine (feet … top) */
  proofPoints: Vec3[] = [];
  private unit = 0.07;

  constructor() {
    this.root.name = 'proof-scene';
    this.pool = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshBasicMaterial({ map: poolTexture() }));
    this.pool.rotation.x = -Math.PI / 2;
    this.catcher = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.ShadowMaterial({ opacity: 0.75 }));
    this.catcher.rotation.x = -Math.PI / 2;
    this.catcher.receiveShadow = true;
    this.key = new THREE.DirectionalLight(0xffffff, 2.4);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.bias = -0.0005;
    this.stage.add(this.pool, this.catcher, this.object, this.key, this.key.target);
    this.root.add(this.stage, new THREE.HemisphereLight(0xcfd8ff, 0x0a0a10, 0.55));
  }

  motions(): string[] {
    return [...PROOF_VARIANTS];
  }
  currentMotion(): string {
    return this.variant;
  }
  setMotion(name: string): void {
    if ((PROOF_VARIANTS as readonly string[]).includes(name)) {
      this.variant = name as ProofVariant;
      this.build();
    }
  }
  setQuality(_q: QualitySettings): void {}

  relayout(ctx: SceneContext): void {
    const a = ctx.layout.stageAnchor;
    this.stage.position.set(a[0], a[1], a[2]);
    // ctx.unit = upper-display height × 1.05 × worldScale (sceneUnit)
    this.unit = (ctx.unit / 1.05) * PROOF_HEIGHT_FACTOR;
    const r = this.unit * 0.55;
    this.pool.scale.setScalar(r);
    this.pool.position.y = 0.0002;
    this.catcher.scale.setScalar(r);
    this.catcher.position.y = 0.0004;
    this.key.position.set(this.unit * 0.35, this.unit * 2.2, this.unit * 0.9);
    const cam = this.key.shadow.camera;
    cam.left = cam.bottom = -this.unit;
    cam.right = cam.top = this.unit;
    cam.near = this.unit * 0.2;
    cam.far = this.unit * 5;
    cam.updateProjectionMatrix();
    this.build();
  }

  private build(): void {
    this.object.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
    });
    this.object.clear();
    const H = this.unit;
    let top = H;
    switch (this.variant) {
      case 'P01 站立柱體': {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(H * 0.09, H * 0.09, H, 40), matte(0xe6e9ef));
        col.position.y = H / 2;
        this.object.add(col);
        break;
      }
      case 'P02 立方體': {
        const s = H * 0.5;
        const cube = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), [matte(0xe85d75), matte(0xe85d75), matte(0xf2f2f2), matte(0x3a3f4a), matte(0x5aa0ff), matte(0x5aa0ff)]);
        cube.position.y = s / 2;
        this.object.add(cube);
        top = s;
        break;
      }
      case 'P03 浮空球體': {
        const r = H * 0.2;
        const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 28), matte(0xffb347));
        ball.position.y = H * 0.55;
        this.object.add(ball);
        top = H * 0.55 + r;
        break;
      }
      default:
        this.object.add(silhouette(H));
    }
    this.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = true;
    });
    const s = this.stage.position;
    this.proofPoints = [
      [s.x, s.y, s.z],
      [s.x, s.y + top / 2, s.z],
      [s.x, s.y + top, s.z],
    ];
  }

  /** silhouette mode for the Virtual Observer: only the proof object is drawn */
  setMaskMode(on: boolean): void {
    this.pool.visible = !on;
    this.catcher.visible = !on;
  }

  update(): void {
    /* deliberately static: no rotation, no float, no look-at */
  }
}
