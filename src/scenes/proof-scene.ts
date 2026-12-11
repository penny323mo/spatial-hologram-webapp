/**
 * SCENE 00 — Reference Stage (Directive 03 §5/§6) built on the Spatial Illusion Proof (Directive 02 §8).
 *
 * Hero object: 'static' (licensed VRM character in a fixed pose — no dance, no gaze/head follow, no
 * auto-turn), 'dance' (same character dancing) or 'geometry' (P01–P04 engineering objects).
 * Backdrop (WebGL points in TRUE world coordinates — never a CSS background):
 *   A 'surface' — dots fixed ON the physical upper and lower display surfaces
 *   B 'world'   — dots on the real table plane (y = 0) extending behind the upper display, a back
 *                 wall and sparse floating dust: full world-space parallax
 *   C 'hybrid'  — fixed stage dots on the lower display + a world-space dot wall at moderate depth
 *                 behind the upper display, glowing stage, contact shadow, reflection
 *   D 'black'   — the Directive 02 pure-black control
 * Switching hero/backdrop only toggles visibility: object, position, eye, calibration, hinge and
 * physical scale stay identical, so the Owner compares like with like.
 *
 * Original Directive 02 notes:
 * Pure black world, one static object, a soft light pool on the lower display, a real contact
 * shadow. No grid, no axes, no auto-rotation, no particles, no look-at. Objects are anchored to the
 * physical lower display and sized to cross the fold (top projects onto the upper display from the
 * recommended viewing position — see ViewingVolume).
 */
import * as THREE from 'three';
import type { Vec3 } from '../core/math/vec3';
import type { Character } from '../character/character';
import type { OffAxisCamera } from '../render/off-axis-camera';
import type { QualitySettings } from '../perf/adaptive-performance';
import type { SceneContext, SpatialScene } from './scene-types';

export const PROOF_VARIANTS = ['P01 站立柱體', 'P02 立方體', 'P03 浮空球體', 'P04 站立人形'] as const;
export type ProofVariant = (typeof PROOF_VARIANTS)[number];

/** proof object height relative to the upper display height. Chosen by geometry/binocular analysis
 *  (Reviewer A/D: a taller object put ~90 % of its image on the upright display). The reference
 *  video's proportion is UNVERIFIED (frames not analysed). */
export const PROOF_HEIGHT_FACTOR = 0.8;

export const HEROES = ['static', 'dance', 'geometry'] as const;
export type Hero = (typeof HEROES)[number];
export const HERO_LABEL: Record<Hero, string> = { static: '靜止角色', dance: '跳舞角色', geometry: '幾何驗證物件' };
export const BACKDROPS = ['surface', 'black', 'world', 'hybrid'] as const;
export type Backdrop = (typeof BACKDROPS)[number];
/** consumer labels (Directive 03 §5): 原片風格 = A surface, 純黑 = D, 空間點陣 = B, 混合點陣 = C */
export const BACKDROP_LABEL: Record<Backdrop, string> = { surface: '原片風格', black: '純黑', world: '空間點陣', hybrid: '混合點陣' };
/** Directive 04 WP-06/08: stage style (thin luminous rings = default; the old solid base for A/B) */
export const STAGE_STYLES = ['rings', 'pedestal'] as const;
export type StageStyle = (typeof STAGE_STYLES)[number];
export const STAGE_LABEL: Record<StageStyle, string> = { rings: '光環舞台', pedestal: '實心底座' };
/** Directive 04 WP-07: 立體感測試 sub-tests */
export const DEPTH_TESTS = ['sphere', 'rod', 'cube', 'three'] as const;
export type DepthTest = (typeof DEPTH_TESTS)[number];
export const DEPTH_TEST_LABEL: Record<DepthTest, string> = { sphere: '光球路徑', rod: '跨摺位長柱', cube: '彩色立方體', three: '三個深度' };

/** physical dot pitch on/near the displays (m) */
const DOT_PITCH = 0.0045;

const dotVert = /* glsl */ `
attribute float aBright;
uniform float uSize;      // dot diameter in metres
uniform float uViewportH; // current viewport height in device px
varying float vBright;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  // physically sized: diameter (m) × focal length (px) / depth — correct for off-axis frusta
  gl_PointSize = max(1.5, uSize * projectionMatrix[1][1] * uViewportH * 0.5 / max(1e-4, -mv.z));
  vBright = aBright;
}`;
const dotFrag = /* glsl */ `
uniform vec3 uColor;
varying float vBright;
void main(){
  float d = length(gl_PointCoord - 0.5) * 2.0;
  // crisp bright core + soft halo (the reference dots read as small, clearly white points)
  float core = smoothstep(0.62, 0.3, d);
  float halo = smoothstep(1.0, 0.3, d) * 0.35;
  float a = (core + halo) * vBright;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor * a, a);
}`;

function dotsMaterial(sizeM: number, color = 0xcfe6ff): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: dotVert,
    fragmentShader: dotFrag,
    uniforms: { uSize: { value: sizeM }, uViewportH: { value: 1000 }, uColor: { value: new THREE.Color(color) } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

const _vp = new THREE.Vector4();
function makeDots(points: number[], bright: number[], sizeM: number, name: string): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute('aBright', new THREE.Float32BufferAttribute(bright, 1));
  const pts = new THREE.Points(g, dotsMaterial(sizeM));
  pts.name = name;
  pts.frustumCulled = false;
  pts.renderOrder = 2;
  pts.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(_vp);
    (pts.material as THREE.ShaderMaterial).uniforms.uViewportH.value = _vp.w;
  };
  return pts;
}

/** dots on the quad pa→pb (u) × pa→pc (v), pushed `lift` metres toward the viewer along its normal */
function quadGrid(pa: Vec3, pb: Vec3, pc: Vec3, pitch: number, lift: number, out: number[], bright: number[], fade: (p: Vec3) => number): void {
  const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
  const v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
  const lu = Math.hypot(u[0], u[1], u[2]);
  const lv = Math.hypot(v[0], v[1], v[2]);
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const ln = Math.hypot(n[0], n[1], n[2]) || 1;
  const nu = Math.floor(lu / pitch);
  const nv = Math.floor(lv / pitch);
  const ou = (lu - nu * pitch) / 2;
  const ov = (lv - nv * pitch) / 2;
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      const a = (ou + i * pitch) / lu;
      const b = (ov + j * pitch) / lv;
      const p: Vec3 = [pa[0] + u[0] * a + v[0] * b + (n[0] / ln) * lift, pa[1] + u[1] * a + v[1] * b + (n[1] / ln) * lift, pa[2] + u[2] * a + v[2] * b + (n[2] / ln) * lift];
      out.push(...p);
      bright.push(fade(p));
    }
}

function glowRingTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  // two concentric glowing rings (as in the reference video, OBSERVED 2026-12-11)
  const grd = g.createRadialGradient(128, 128, 30, 128, 128, 128);
  grd.addColorStop(0, 'rgba(0,0,0,0)');
  grd.addColorStop(0.42, 'rgba(90,160,255,0.0)');
  grd.addColorStop(0.5, 'rgba(150,210,255,0.6)');
  grd.addColorStop(0.58, 'rgba(60,120,220,0.08)');
  grd.addColorStop(0.72, 'rgba(120,190,255,0.35)');
  grd.addColorStop(0.8, 'rgba(210,240,255,0.95)');
  grd.addColorStop(0.88, 'rgba(120,190,255,0.3)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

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

/** soft dark ellipse for mesh-based contact shadows (visible on every quality profile) */
function blobTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(0,0,0,1)');
  grd.addColorStop(0.45, 'rgba(0,0,0,0.75)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** thin flat quad (width w) from a to b, lifted along n — for surface markers */
function strip(a: Vec3, b: Vec3, n: Vec3, w: number, out: number[]): void {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const s = [d[1] * n[2] - d[2] * n[1], d[2] * n[0] - d[0] * n[2], d[0] * n[1] - d[1] * n[0]];
  const ls = Math.hypot(s[0], s[1], s[2]) || 1;
  const o = s.map((v) => (v / ls) * (w / 2));
  const p = (q: Vec3, k: number) => [q[0] + o[0] * k, q[1] + o[1] * k, q[2] + o[2] * k];
  out.push(...p(a, -1), ...p(b, -1), ...p(b, 1), ...p(a, -1), ...p(b, 1), ...p(a, 1));
}

// low roughness → view-dependent highlights that move correctly with the head (a true monocular cue)
const matte = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.08 });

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
  // stride: one leg forward (depth cue), whole figure in a 3/4 turn
  legL.rotation.x = -0.18;
  legL.position.z += u * 0.25;
  footL.position.z += u * 0.5;
  legR.rotation.x = 0.12;
  legR.position.z -= u * 0.15;
  footR.position.z -= u * 0.3;
  g.add(legL, legR, torso, armL, armR, neck, head, footL, footR);
  g.rotation.y = -0.45;
  return g;
}

export class ProofScene implements SpatialScene {
  readonly id: 'proof' | 'depth';
  readonly title: string;
  hero: Hero = 'static';
  stageStyle: StageStyle = 'rings';
  shadowsOn = true;
  depthRefsOn = true;
  depthTest: DepthTest = 'sphere';
  /** freezes the depth-test animation only; head tracking / projection keep running */
  paused = false;
  private thinRings = new THREE.Group();
  private blobs: THREE.Mesh[] = [];
  private blobGroup = new THREE.Group();
  private refs = new THREE.Group();
  private markers = new THREE.Group();
  private centreTarget = new THREE.Group();
  private tests = new THREE.Group();
  private sphere: THREE.Mesh | null = null;
  private spherePath: THREE.CatmullRomCurve3 | null = null;
  private sphereT = 0;
  private foldRelZ = -0.03;
  backdrop: Backdrop = 'hybrid';
  private charHolder = new THREE.Group();
  private charShown = false;
  private dots: Record<'surface' | 'world' | 'hybrid', THREE.Group> = { surface: new THREE.Group(), world: new THREE.Group(), hybrid: new THREE.Group() };
  private ring: THREE.Mesh;
  /** 原片風格: the lower display is a dark-grey floor (reference video, OBSERVED), not black */
  private lowerFill = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x24262d }));
  private maskMode = false;
  private reflectOn = true;
  readonly root = new THREE.Group();
  private stage = new THREE.Group();
  private object = new THREE.Group();
  private pool: THREE.Mesh;
  private catcher: THREE.Mesh;
  private key: THREE.DirectionalLight;
  private fill: THREE.DirectionalLight;
  private rim: THREE.PointLight;
  private pedestal: THREE.Mesh;
  /** keeps the floor pool/shadow on the LOWER display only (z ≥ fold): nothing visible "behind the
   *  glass" through the upper display (Reviewer D C1 — a window cue) */
  readonly floorClip = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  variant: ProofVariant = 'P04 站立人形';
  /** world-space points used by the viewing-volume engine (feet … top) */
  proofPoints: Vec3[] = [];
  private unit = 0.07;
  private pedH = 0.003;

  constructor(private readonly character?: Character, id: 'proof' | 'depth' = 'proof') {
    this.id = id;
    this.title = id === 'depth' ? '立體感測試' : '參考舞台';
    if (id === 'depth') this.backdrop = 'surface';
    this.root.name = id === 'depth' ? 'depth-scene' : 'proof-scene';
    this.ring = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshBasicMaterial({ map: glowRingTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 1;
    this.pool = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshBasicMaterial({ map: poolTexture(), clippingPlanes: [this.floorClip] }));
    this.pool.rotation.x = -Math.PI / 2;
    this.catcher = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.ShadowMaterial({ opacity: 0.8, clippingPlanes: [this.floorClip] }));
    this.catcher.rotation.x = -Math.PI / 2;
    this.catcher.receiveShadow = true;
    // less washed-out (Directive 04 E): lower key / fill / ambient keep the shading visible
    this.key = new THREE.DirectionalLight(0xffffff, 1.5);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.bias = -0.0005;
    // low pedestal ON the lower display: close to the glass → tiny binocular conflict, strong perspective
    this.pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.04, 1, 48), new THREE.MeshStandardMaterial({ color: 0x2a3140, roughness: 0.35, metalness: 0.3 }));
    this.pedestal.castShadow = true;
    this.pedestal.receiveShadow = true;
    this.fill = new THREE.DirectionalLight(0xbfd0ff, 0.35);
    this.rim = new THREE.PointLight(0x7fd8ff, 0, 0, 2);
    // thin concentric luminous rings (0.6–1.0 mm wide, 0.2 mm above the glass): no solid base
    for (const [r, w, op] of [[0.3, 0.012, 0.95], [0.38, 0.008, 0.7], [0.46, 0.006, 0.45]] as const) {
      const m = new THREE.Mesh(new THREE.RingGeometry(r - w / 2, r + w / 2, 96), new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending, clippingPlanes: [this.floorClip] }));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 2;
      m.userData.r = r;
      this.thinRings.add(m);
    }
    this.thinRings.name = 'thin-rings';
    // contact shadows: [0] left foot, [1] right foot, [2] body/footprint, [3] depth-test object
    const bt = blobTexture();
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: bt, transparent: true, opacity: 0.5, depthWrite: false, clippingPlanes: [this.floorClip] }));
      b.rotation.x = -Math.PI / 2;
      b.renderOrder = 1;
      b.name = ['blob-foot-l', 'blob-foot-r', 'blob-body', 'blob-object'][i];
      this.blobs.push(b);
      this.blobGroup.add(b);
    }
    this.blobGroup.name = 'contact-shadows';
    this.refs.name = 'depth-refs';
    this.markers.name = 'surface-markers';
    this.centreTarget.name = 'centre-target';
    this.centreTarget.visible = false;
    this.tests.name = 'depth-tests';
    this.stage.add(this.pool, this.catcher, this.ring, this.thinRings, this.pedestal, this.object, this.charHolder, this.blobGroup, this.tests, this.key, this.key.target, this.fill, this.fill.target, this.rim);
    this.lowerFill.renderOrder = -1;
    this.root.add(this.lowerFill, this.stage, this.refs, this.markers, this.centreTarget, this.dots.surface, this.dots.world, this.dots.hybrid, new THREE.HemisphereLight(0xcfd8ff, 0x0a0a10, 0.18));
    this.applyBackdrop();
  }

  setHero(h: Hero): void {
    this.hero = h;
    this.build();
  }
  setBackdrop(b: Backdrop): void {
    this.backdrop = b;
    this.applyBackdrop();
  }
  setStageStyle(st: StageStyle): void {
    this.stageStyle = st;
    this.applyStageStyle();
    this.build();
  }
  setShadows(on: boolean): void {
    this.shadowsOn = on;
    this.applyBackdrop();
  }
  setDepthRefs(on: boolean): void {
    this.depthRefsOn = on;
    this.applyBackdrop();
  }
  setDepthTest(t: DepthTest): void {
    this.depthTest = t;
    this.build();
  }
  /** fixed target ON the upper display at the screen centreline (X = 0) — setup only */
  setCentreTarget(on: boolean): void {
    this.centreTarget.visible = on && !this.maskMode;
  }
  private applyStageStyle(): void {
    const ped = this.stageStyle === 'pedestal';
    this.pedH = ped ? this.unit * 0.045 : 0;
    this.pedestal.visible = ped && !this.maskMode;
    this.pedestal.scale.set(this.unit * 0.24, Math.max(this.pedH, 1e-6), this.unit * 0.24);
    this.pedestal.position.y = this.pedH / 2;
  }
  private applyBackdrop(): void {
    const m = this.maskMode;
    this.dots.surface.visible = !m && this.backdrop === 'surface';
    this.lowerFill.visible = !m && this.backdrop === 'surface';
    this.dots.world.visible = !m && this.backdrop === 'world';
    this.dots.hybrid.visible = !m && this.backdrop === 'hybrid';
    // glowing stage + reflection belong to the dot stages; the black control keeps the plain pool
    this.ring.visible = !m && this.backdrop !== 'black';
    this.thinRings.visible = !m && this.stageStyle === 'rings';
    this.blobGroup.visible = !m && this.shadowsOn;
    this.catcher.visible = !m && this.shadowsOn;
    this.refs.visible = !m && this.depthRefsOn && this.backdrop !== 'black';
    this.markers.visible = !m && this.id === 'depth';
    this.reflectOn = !m && (this.backdrop === 'hybrid' || this.backdrop === 'world');
    // the pool lets the mirrored pass show through only where a reflection is drawn
    const pm = this.pool.material as THREE.MeshBasicMaterial;
    // on the grey reference floor the pool is LIGHT added to the floor (its black edge must not cover it)
    const additive = this.backdrop === 'surface';
    pm.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    pm.transparent = this.reflectOn || additive;
    pm.opacity = this.reflectOn ? 0.78 : 1;
    pm.depthWrite = !additive;
    pm.needsUpdate = true;
  }
  /** true when the character hero is actually displayed (loaded) */
  get showingCharacter(): boolean {
    return this.charShown;
  }

  /** the character is SHARED with Dancer/Companion: only the active stage may pose it (review H-1) */
  private isActive = false;
  activate(): void {
    this.isActive = true;
    if (this.character && this.hero !== 'geometry') this.build();
  }
  deactivate(): void {
    this.isActive = false;
    // the character is shared: never leave it frozen for the Dancer / Companion scenes (review H-1)
    this.character?.setStatic(false);
    if (this.character && this.character.root.parent === this.charHolder) this.charHolder.remove(this.character.root);
    this.charShown = false;
  }

  prePass(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: OffAxisCamera, planeId: string): void {
    // floor reflection (lower display only): render the scene mirrored about the table plane first;
    // the semi-transparent pool is blended over it in the main pass
    if (planeId !== 'lower' || !this.reflectOn) return;
    const hide = [this.pool, this.catcher, this.ring, this.thinRings, this.blobGroup, this.markers, this.centreTarget, this.dots.surface, this.dots.world, this.dots.hybrid].filter((o) => o.visible);
    hide.forEach((o) => (o.visible = false));
    const shadowNeeds = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    const saved = scene.matrixAutoUpdate;
    scene.matrixAutoUpdate = false;
    scene.matrix.makeScale(1, -1, 1); // the table plane is y = 0
    scene.updateMatrixWorld(true);
    renderer.render(scene, camera);
    scene.matrix.identity();
    scene.updateMatrixWorld(true);
    scene.matrixAutoUpdate = saved;
    hide.forEach((o) => (o.visible = true));
    renderer.shadowMap.needsUpdate = shadowNeeds;
  }

  motions(): string[] {
    return this.id === 'depth' ? DEPTH_TESTS.map((t) => DEPTH_TEST_LABEL[t]) : [...PROOF_VARIANTS];
  }
  currentMotion(): string {
    return this.id === 'depth' ? DEPTH_TEST_LABEL[this.depthTest] : this.variant;
  }
  setMotion(name: string): void {
    const dt = DEPTH_TESTS.find((t) => DEPTH_TEST_LABEL[t] === name || t === name);
    if (this.id === 'depth' && dt) return this.setDepthTest(dt);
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
    // world clip plane at the fold (pool/shadow only where the lower display is)
    this.floorClip.set(new THREE.Vector3(0, 0, 1), -Math.max(0, ctx.layout.dual ? ctx.layout.dual.lower.pc[2] : -1));
    this.applyStageStyle();
    const L = ctx.layout;
    this.foldRelZ = (L.dual ? Math.min(L.dual.lower.pa[2], L.dual.lower.pc[2]) : 0) - a[2];
    for (const m of this.thinRings.children) {
      m.scale.setScalar(this.unit);
      m.position.y = 0.0002;
    }
    this.buildRefs(ctx);
    this.refsAngle = ctx.layout.hingeAngleDeg;
    // key light from BEHIND and above → the contact shadow falls forward onto the lower display
    this.key.position.set(this.unit * 0.25, this.unit * 2.4, -this.unit * 1.1);
    this.fill.position.set(-this.unit * 0.6, this.unit * 1.2, this.unit * 2);
    this.rim.position.set(this.unit * 0.5, this.unit * 0.9, -this.unit * 0.4);
    this.rim.intensity = this.unit * this.unit * 40;
    const cam = this.key.shadow.camera;
    cam.left = cam.bottom = -this.unit;
    cam.right = cam.top = this.unit;
    cam.near = this.unit * 0.2;
    cam.far = this.unit * 5;
    cam.updateProjectionMatrix();
    this.ring.scale.setScalar(this.unit * 0.42);
    this.ring.position.y = 0.0003;
    (this.ring.material as THREE.MeshBasicMaterial).clippingPlanes = [this.floorClip];
    this.buildDots(ctx);
    this.build();
  }

  private disposeGroup(g: THREE.Group): void {
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
    });
    g.clear();
  }

  /** foreground / background reference posts, centre target and surface markers (world space) */
  private buildRefs(ctx: Pick<SceneContext, 'layout'>): void {
    const targetOn = this.centreTarget.visible;
    this.disposeGroup(this.refs);
    this.disposeGroup(this.markers);
    this.disposeGroup(this.centreTarget);
    const L = ctx.layout;
    if (!L.dual) return;
    const U = this.unit;
    const up = L.dual.upper;
    const lo = L.dual.lower;
    const xs = [Math.min(up.pa[0], up.pb[0]), Math.max(up.pa[0], up.pb[0])];
    const W = xs[1] - xs[0];
    const foldZ = Math.min(lo.pa[2], lo.pc[2]);
    const nearZ = Math.max(lo.pa[2], lo.pc[2]);
    const post = (x: number, z: number, hgt: number, color: number) => {
      const g = new THREE.Group();
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0007, 0.0007, hgt, 12), new THREE.MeshStandardMaterial({ color: 0x8c96a8, roughness: 0.4, metalness: 0.2 }));
      rod.position.y = hgt / 2;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.0018, 16, 12), new THREE.MeshBasicMaterial({ color }));
      cap.position.y = hgt;
      g.add(rod, cap);
      g.position.set(x, 0, z);
      return g;
    };
    // foreground: near the viewer edge, front-left; background: two posts behind the fold
    this.refs.add(post(xs[0] + W * 0.16, nearZ - (nearZ - foldZ) * 0.12, U * 0.22, 0x7fd8ff));
    this.refs.add(post(xs[0] + W * 0.2, foldZ - U * 0.55, U * 0.75, 0xffc14d));
    this.refs.add(post(xs[1] - W * 0.14, foldZ - U * 0.3, U * 0.5, 0xff8ad8));
    // centre target ON the upper display at X = 0 (the screen centre, not the lens)
    {
      const u = [up.pb[0] - up.pa[0], up.pb[1] - up.pa[1], up.pb[2] - up.pa[2]];
      const v = [up.pc[0] - up.pa[0], up.pc[1] - up.pa[1], up.pc[2] - up.pa[2]];
      const a = Math.abs(u[0]) > 1e-9 ? (0 - up.pa[0]) / u[0] : 0.5;
      const c: Vec3 = [up.pa[0] + u[0] * a + v[0] * 0.55, up.pa[1] + u[1] * a + v[1] * 0.55, up.pa[2] + u[2] * a + v[2] * 0.55];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const ln = Math.hypot(n[0], n[1], n[2]) || 1;
      const nn: Vec3 = [n[0] / ln, n[1] / ln, n[2] / ln];
      const lift = (q: Vec3): Vec3 => [q[0] + nn[0] * 0.0006, q[1] + nn[1] * 0.0006, q[2] + nn[2] * 0.0006];
      const lu = Math.hypot(u[0], u[1], u[2]);
      const lv = Math.hypot(v[0], v[1], v[2]);
      const uu = u.map((x) => x / lu);
      const vv = v.map((x) => x / lv);
      const at = (du: number, dv: number): Vec3 => lift([c[0] + uu[0] * du + vv[0] * dv, c[1] + uu[1] * du + vv[1] * dv, c[2] + uu[2] * du + vv[2] * dv]);
      const pts: number[] = [];
      const R = 0.007;
      strip(at(-R * 1.4, 0), at(R * 1.4, 0), nn, 0.0008, pts);
      strip(at(0, -R * 1.4), at(0, R * 1.4), nn, 0.0008, pts);
      for (let i = 0; i < 32; i++) {
        const t0 = (i / 32) * Math.PI * 2;
        const t1 = ((i + 1) / 32) * Math.PI * 2;
        strip(at(Math.cos(t0) * R, Math.sin(t0) * R), at(Math.cos(t1) * R, Math.sin(t1) * R), nn, 0.0007, pts);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false, transparent: true }));
      m.renderOrder = 10;
      this.centreTarget.add(m);
    }
    // surface markers (立體感測試): small crosses fixed ON both display surfaces
    {
      const pts: number[] = [];
      const quad = (pl: typeof up, cs: [number, number][]) => {
        const u = [pl.pb[0] - pl.pa[0], pl.pb[1] - pl.pa[1], pl.pb[2] - pl.pa[2]];
        const v = [pl.pc[0] - pl.pa[0], pl.pc[1] - pl.pa[1], pl.pc[2] - pl.pa[2]];
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const ln = Math.hypot(n[0], n[1], n[2]) || 1;
        const nn: Vec3 = [n[0] / ln, n[1] / ln, n[2] / ln];
        const lu = Math.hypot(u[0], u[1], u[2]);
        const lv = Math.hypot(v[0], v[1], v[2]);
        for (const [a, b] of cs) {
          const at = (du: number, dv: number): Vec3 => {
            const q = (k: number) => pl.pa[k] + u[k] * a + v[k] * b + (u[k] / lu) * du + (v[k] / lv) * dv + nn[k] * 0.0004;
            return [q(0), q(1), q(2)];
          };
          strip(at(-0.004, 0), at(0.004, 0), nn, 0.0007, pts);
          strip(at(0, -0.004), at(0, 0.004), nn, 0.0007, pts);
        }
      };
      quad(lo, [[0.12, 0.15], [0.88, 0.15], [0.12, 0.85], [0.88, 0.85]]);
      quad(up, [[0.12, 0.15], [0.88, 0.15], [0.12, 0.85], [0.88, 0.85]]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this.markers.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x8dff6a, side: THREE.DoubleSide })));
    }
    this.centreTarget.visible = targetOn;
  }

  /** hinge angle changed (cheap path, no relayout): surface-fixed markers must stay ON the glass (review M-2) */
  private refsAngle = NaN;
  updateGeometry(layout: SceneContext['layout']): void {
    if (Math.abs(layout.hingeAngleDeg - this.refsAngle) < 0.5) return;
    this.refsAngle = layout.hingeAngleDeg;
    this.buildRefs({ layout });
  }

  /** world points of the depth-test objects relative to the stage (U = character height) */
  private buildTests(H: number): number {
    this.disposeGroup(this.tests);
    this.sphere = null;
    this.spherePath = null;
    if (this.id !== 'depth') return H;
    const fz = this.foldRelZ;
    switch (this.depthTest) {
      case 'sphere': {
        const r = H * 0.07;
        const sp = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffa630, emissiveIntensity: 1.2, roughness: 0.3 }));
        sp.name = 'depth-sphere';
        const light = new THREE.PointLight(0xffb85a, H * H * 30, H * 1.5, 2);
        sp.add(light);
        this.sphere = sp;
        this.tests.add(sp);
        const P = (x: number, y: number, z: number) => new THREE.Vector3(x * H, y * H, z * H);
        this.spherePath = new THREE.CatmullRomCurve3([
          P(0, 0.55, -0.45), // behind the character
          P(0.42, 0.55, -0.05), // past its side
          P(0.12, 0.5, 0.3), // in front of the torso
          P(0, 0.7, 0.75), // towards the viewer
          P(-0.2, 0.06, 0.55), // down to the lower display (shadow grows / darkens)
          new THREE.Vector3(-0.35 * H, 1.05 * H, Math.max(fz, -H * 0.6)), // up across the fold
          P(-0.25, 0.75, -0.4), // behind again
        ], true, 'centripetal');
        this.placeSphere();
        return H * 1.1;
      }
      case 'rod': {
        // vertical rod standing near the fold: its image crosses the crease
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(H * 0.03, H * 0.03, H * 1.25, 24), matte(0xe6e9ef));
        rod.position.set(H * 0.25, H * 0.625, Math.min(-H * 0.05, fz + H * 0.08));
        this.tests.add(rod);
        return H * 1.25;
      }
      case 'cube': {
        const sz = H * 0.42;
        const cube = new THREE.Mesh(new THREE.BoxGeometry(sz, sz, sz), [matte(0xe85d75), matte(0x47c26b), matte(0xf2f2f2), matte(0x3a3f4a), matte(0x5aa0ff), matte(0xffb347)]);
        cube.position.y = sz / 2;
        cube.rotation.y = 0.6;
        this.tests.add(cube);
        return sz;
      }
      case 'three': {
        const ball = (x: number, z: number, c: number) => {
          const b = new THREE.Mesh(new THREE.SphereGeometry(H * 0.12, 32, 20), matte(c));
          b.position.set(x, H * 0.12, z);
          return b;
        };
        this.tests.add(ball(-H * 0.3, H * 0.45, 0x5aa0ff), ball(0, 0, 0x8dff6a), ball(H * 0.3, Math.max(fz - H * 0.35, -H * 0.8), 0xff6a8a));
        return H * 0.24;
      }
    }
  }

  private placeSphere(): void {
    if (!this.sphere || !this.spherePath) return;
    const p = this.spherePath.getPointAt(this.sphereT % 1);
    this.sphere.position.copy(p);
  }

  /** mesh contact shadows: per foot from the VRM bones, else one footprint / object blob */
  private updateBlobs(): void {
    const U = this.unit;
    const [fl, fr, body, obj] = this.blobs;
    const set = (b: THREE.Mesh, x: number, z: number, hgt: number, r: number, op: number) => {
      const k = Math.min(1, Math.max(0, hgt) / (U * 0.3));
      b.visible = true;
      b.position.set(x, 0.0004 + this.pedH, z);
      b.scale.set(r * (1 - k * 0.45), r * (1 - k * 0.45) * 0.75, 1);
      (b.material as THREE.MeshBasicMaterial).opacity = op * (1 - k * 0.85);
    };
    fl.visible = fr.visible = body.visible = obj.visible = false;
    const vrm = this.charShown ? this.character?.vrm : null;
    if (vrm) {
      const v = new THREE.Vector3();
      const foot = (b: THREE.Mesh, name: 'leftFoot' | 'rightFoot') => {
        const n = vrm.humanoid.getRawBoneNode(name);
        if (!n) return;
        n.getWorldPosition(v);
        this.stage.worldToLocal(v);
        set(b, v.x, v.z, v.y - this.pedH, U * 0.16, 0.62);
      };
      foot(fl, 'leftFoot');
      foot(fr, 'rightFoot');
      set(body, 0, 0, 0, U * 0.36, 0.38);
    } else if (this.id !== 'depth' || this.depthTest === 'sphere') {
      set(body, 0, 0, 0, U * 0.36, 0.45);
    } else if (this.depthTest === 'cube' || this.depthTest === 'rod') {
      const o = this.tests.children[0];
      if (o) set(body, o.position.x, o.position.z, 0, U * (this.depthTest === 'cube' ? 0.6 : 0.12), 0.55);
    }
    if (this.sphere) {
      const p = this.sphere.position;
      const k = Math.exp(-p.y / (U * 0.4));
      obj.visible = true;
      obj.position.set(p.x, 0.0005, p.z);
      obj.scale.set(U * 0.14 * (1 + (p.y / U) * 1.5), U * 0.14 * (1 + (p.y / U) * 1.5), 1);
      (obj.material as THREE.MeshBasicMaterial).opacity = 0.65 * k;
    }
  }

  private buildDots(ctx: SceneContext): void {
    for (const g of Object.values(this.dots)) {
      g.children.forEach((c) => {
        (c as THREE.Points).geometry.dispose();
        ((c as THREE.Points).material as THREE.Material).dispose();
      });
      g.clear();
    }
    const L = ctx.layout;
    const st = L.stageAnchor;
    const U = this.unit;
    // depth attenuation: brightness falls with distance from the stage centre
    const fade = (k: number) => (p: Vec3) => Math.max(0.3, Math.exp(-Math.hypot(p[0] - st[0], p[1] - st[1], p[2] - st[2]) / (U * k)));
    const size = 0.0011;
    const add = (g: THREE.Group, pts: number[], br: number[], name: string, sz = size) => pts.length && g.add(makeDots(pts, br, sz, name));
    if (!L.dual) {
      // single plane (window mode): a world floor + wall behind the screen
      const a: number[] = [];
      const b: number[] = [];
      const w = L.viewportM.w;
      for (let x = -w; x <= w; x += DOT_PITCH * 1.5) for (let z = -U * 1.5; z <= 0; z += DOT_PITCH * 1.5) { a.push(x, -L.viewportM.h / 2, z); b.push(fade(2.2)([x, -L.viewportM.h / 2, z])); }
      add(this.dots.world, a, b, 'world-floor');
      add(this.dots.hybrid, a, b, 'hybrid-floor');
      add(this.dots.surface, a, b, 'surface-floor');
      return;
    }
    const up = L.dual.upper;
    const lo = L.dual.lower;
    // dark-grey floor exactly on the lower display surface (0.1 mm up; under the pool/ring)
    {
      const d = [lo.pa, lo.pb, lo.pc].map((q) => [q[0], q[1] + 0.0001, q[2]]);
      const pd = [d[1][0] + d[2][0] - d[0][0], d[1][1] + d[2][1] - d[0][1], d[1][2] + d[2][2] - d[0][2]];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([...d[0], ...d[1], ...pd, ...d[2]], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      this.lowerFill.geometry.dispose();
      this.lowerFill.geometry = g;
    }
    // ---- A: fixed on the PHYSICAL surfaces (0.3 mm toward the viewer) --------------------------
    {
      const a: number[] = [];
      const b: number[] = [];
      quadGrid(lo.pa, lo.pb, lo.pc, DOT_PITCH, 0.0003, a, b, fade(2.6));
      quadGrid(up.pa, up.pb, up.pc, DOT_PITCH, 0.0003, a, b, fade(2.6));
      add(this.dots.surface, a, b, 'surface-dots');
    }
    // geometry of the space behind the upper display
    const xs = [Math.min(up.pa[0], up.pb[0]), Math.max(up.pa[0], up.pb[0])];
    const W = xs[1] - xs[0];
    const foldZ = lo.pc[2] < lo.pa[2] ? lo.pc[2] : lo.pa[2];
    const nearZ = Math.max(lo.pa[2], lo.pc[2]);
    const upH = Math.hypot(up.pc[0] - up.pa[0], up.pc[1] - up.pa[1], up.pc[2] - up.pa[2]);
    // ---- B: TRUE world-space dots ----------------------------------------------------------
    {
      const a: number[] = [];
      const b: number[] = [];
      const back = foldZ - upH * 0.9; // back wall depth behind the fold
      const p = DOT_PITCH * 1.25;
      // table plane y = 0: from the viewer edge of the lower display to the back wall (behind the upper display)
      for (let x = xs[0] - W * 0.6; x <= xs[1] + W * 0.6; x += p) for (let z = back; z <= nearZ; z += p) { a.push(x, 0, z); b.push(fade(2.4)([x, 0, z])); }
      // back wall
      for (let x = xs[0] - W * 0.6; x <= xs[1] + W * 0.6; x += p) for (let y = p; y <= upH * 1.4; y += p) { a.push(x, y, back); b.push(fade(2.4)([x, y, back]) * 0.8); }
      add(this.dots.world, a, b, 'world-dots');
      // sparse floating dust in the volume (deterministic, static)
      const d: number[] = [];
      const db: number[] = [];
      let r = 7;
      const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 140; i++) {
        const q: Vec3 = [xs[0] - W * 0.4 + rnd() * W * 1.8, U * 0.1 + rnd() * U * 1.3, back + rnd() * (st[2] + U * 0.3 - back)];
        d.push(...q);
        db.push(0.55 * fade(2)(q));
      }
      add(this.dots.world, d, db, 'world-dust', size * 0.8);
    }
    // ---- C: hybrid — fixed stage dots on the lower display + world wall at moderate depth -------
    {
      const a: number[] = [];
      const b: number[] = [];
      quadGrid(lo.pa, lo.pb, lo.pc, DOT_PITCH, 0.0003, a, b, fade(2.0));
      const wallZ = foldZ - upH * 0.45;
      const p = DOT_PITCH * 1.1;
      for (let x = xs[0] - W * 0.3; x <= xs[1] + W * 0.3; x += p) for (let y = p * 0.5; y <= upH * 1.2; y += p) { a.push(x, y, wallZ); b.push(fade(2.2)([x, y, wallZ]) * 0.9); }
      // table plane between the fold and the wall (continuity of the floor behind the crease)
      for (let x = xs[0] - W * 0.3; x <= xs[1] + W * 0.3; x += p) for (let z = wallZ + p; z < foldZ; z += p) { a.push(x, 0, z); b.push(fade(2.2)([x, 0, z])); }
      add(this.dots.hybrid, a, b, 'hybrid-dots');
    }
    this.applyBackdrop();
  }

  private build(): void {
    this.object.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
    });
    this.object.clear();
    const H = this.unit;
    let top = H;
    const ch = this.character;
    const testTop = this.buildTests(H);
    const wantChar = this.hero !== 'geometry' && !!ch?.loaded && (this.id !== 'depth' || this.depthTest === 'sphere');
    if (ch && ch.root.parent === this.charHolder && !wantChar) this.charHolder.remove(ch.root);
    this.charShown = wantChar && this.isActive; // diagnostics must not claim the character while another scene owns it
    if (wantChar && ch) {
      // inactive (e.g. relayout of all scenes while Dancer is shown): keep the slot, leave the character alone
      if (this.isActive) {
        ch.setStatic(this.hero === 'static');
        ch.setMotion(this.hero === 'static' ? 'Static' : 'Dance: Groove');
        ch.headFollow = 0; // never follows the viewer on this stage
        ch.root.position.set(0, 0, 0);
        ch.setHeight(H);
        if (ch.root.parent !== this.charHolder) this.charHolder.add(ch.root);
      }
      // a 3/4 turn gives clear front/back occlusion and an unambiguous facing direction
      this.charHolder.rotation.y = -0.35;
      this.charHolder.position.y = this.pedH;
      if (this.isActive) ch.update(0);
    } else if (this.id === 'depth' && this.depthTest !== 'sphere') {
      top = testTop;
    } else switch (this.hero === 'geometry' ? this.variant : 'P04 站立人形') {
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
    this.object.position.y = this.pedH; // stands on the pedestal (rings: on the glass)
    [this.object, this.tests].forEach((g) => g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true; // self-shadowing
      }
    }));
    if (this.sphere) this.sphere.castShadow = true;
    const s = this.stage.position;
    this.proofPoints = [
      [s.x, s.y + this.pedH, s.z],
      [s.x, s.y + this.pedH + top / 2, s.z],
      [s.x, s.y + this.pedH + top, s.z],
    ];
  }

  /** silhouette mode for the Virtual Observer: only the proof object is drawn */
  setMaskMode(on: boolean): void {
    this.maskMode = on;
    this.pool.visible = !on;
    this.catcher.visible = !on;
    this.pedestal.visible = !on && this.stageStyle === 'pedestal';
    if (on) this.centreTarget.visible = false;
    this.applyBackdrop();
  }

  update(dt: number): void {
    // static hero / geometry: nothing moves (no rotation, float, look-at). Only the dance hero and the
    // depth-test sphere animate; the camera NEVER auto-rotates (projection follows the head only)
    const ch = this.character;
    if (ch) {
      const want = this.hero !== 'geometry' && ch.loaded && (this.id !== 'depth' || this.depthTest === 'sphere');
      if (want !== this.charShown && this.isActive) this.build(); // character finished loading (or was unloaded)
      if (this.charShown) ch.update(this.hero === 'dance' ? dt : 0);
    }
    if (this.sphere && !this.paused) {
      this.sphereT = (this.sphereT + dt / 12) % 1;
      this.placeSphere();
    }
    this.updateBlobs();
  }

  /** current sphere position in WORLD coordinates (tests / evidence) */
  get sphereWorld(): Vec3 | null {
    if (!this.sphere) return null;
    const v = this.sphere.getWorldPosition(new THREE.Vector3());
    return [v.x, v.y, v.z];
  }
  setSpherePhase(t: number): void {
    this.sphereT = ((t % 1) + 1) % 1;
    this.placeSphere();
    this.updateBlobs();
  }
}
