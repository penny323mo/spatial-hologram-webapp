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
import { SPHERE_RADIUS_H, sphereMinCentreY, spherePath } from './depth-paths';
import { LightStage } from '../world/light-stage';
import { LATTICE_BACK_M, latticeBrightness, latticePoints } from '../world/ground-lattice';
import { buildPost, REF_PRESETS, refPosts, type RefLayout, type RefOptions, type RefPreset } from './depth-refs';
import { PERF_SPHERE_RADIUS, PERFORMANCE_DURATION, performanceState, REST_YAW, type PerformanceState } from './performance';
import type { ProceduralMotion } from '../character/procedural-motion';
import { Garden, type GardenFrame } from '../world/garden';
import type { Vec3 } from '../core/math/vec3';
import type { Character } from '../character/character';
import type { OffAxisCamera } from '../render/off-axis-camera';
import type { QualitySettings } from '../perf/adaptive-performance';
import type { SceneContext, SpatialScene } from './scene-types';

const WATCH_KEY = 'spatial-hologram.watch-viewer';
const EYE_KEY = 'spatial-hologram.eye-follow';
export const PROOF_VARIANTS = ['P01 站立柱體', 'P02 立方體', 'P03 浮空球體', 'P04 站立人形'] as const;
export type ProofVariant = (typeof PROOF_VARIANTS)[number];

/** proof object height relative to the upper display height. Chosen by geometry/binocular analysis
 *  (Reviewer A/D: a taller object put ~90 % of its image on the upright display). The reference
 *  video's proportion is UNVERIFIED (frames not analysed). */
export const PROOF_HEIGHT_FACTOR = 0.8;

export const HEROES = ['static', 'dance', 'geometry'] as const;
export type Hero = (typeof HEROES)[number];
export const HERO_LABEL: Record<Hero, string> = { static: '靜止角色', dance: '跳舞角色', geometry: '幾何驗證物件' };
export const BACKDROPS = ['surface', 'black', 'world', 'hybrid', 'lattice'] as const;
export type Backdrop = (typeof BACKDROPS)[number];
/** consumer labels (Directive 03 §5): 原片風格 = A surface, 純黑 = D, 空間點陣 = B, 混合點陣 = C */
export const BACKDROP_LABEL: Record<Backdrop, string> = { surface: '原片風格', black: '純黑', world: '空間點陣', hybrid: '混合點陣', lattice: '點陣舞台' };
/** Directive 06-S: consumer scenes (the dot stage is also the engineering baseline) */
export const CONSUMER_SCENES = ['light', 'dots', 'meadow', 'garden'] as const;
export type ConsumerScene = (typeof CONSUMER_SCENES)[number];
/** Directive 04 WP-06/08: stage style (thin luminous rings = default; the old solid base for A/B) */
export const STAGE_STYLES = ['rings', 'pedestal'] as const;
export type StageStyle = (typeof STAGE_STYLES)[number];
export const STAGE_LABEL: Record<StageStyle, string> = { rings: '光環舞台', pedestal: '實心底座' };
/** Directive 04 WP-07: 立體感測試 sub-tests */
export const DEPTH_TESTS = ['sphere', 'rod', 'cube', 'three'] as const;
export type DepthTest = (typeof DEPTH_TESTS)[number];
export const DEPTH_TEST_LABEL: Record<DepthTest, string> = { sphere: '光球路徑', rod: '跨摺位長柱', cube: '彩色立方體', three: '三個深度' };
/** Directive 04.2 WP-06: controlled perceptual tests (only the declared variable changes) */
export const PERCEPTUAL_TESTS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
export type PerceptualTest = (typeof PERCEPTUAL_TESTS)[number];
export const PERCEPTUAL_TEST_LABEL: Record<PerceptualTest, string> = {
  A: 'A 靜止角色 · 無點陣', B: 'B 靜止角色 · 空間點陣', C: 'C 跳舞角色 · 無點陣', D: 'D 跳舞角色 · 空間點陣',
  E: 'E 動態角色 · 混合點陣 · 立體參考柱', F: 'F 完整立體演出',
};

/** physical dot pitch on/near the displays (m) */
const DOT_PITCH = 0.0045;
/** world floor depth below the lower glass, in character heights (Directive 04.2A WP-00b) */
const FLOOR_SINK_U = 0.3;
/** deterministic jitter source (Park–Miller) */
function seeded(seed: number): () => number {
  let r = seed;
  return () => (r = (r * 16807) % 2147483647) / 2147483647;
}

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
  /** WP-03 post design (default: the volumetric prototype C) and layout */
  refOptions: RefOptions = { ...REF_PRESETS.C };
  refLayout: RefLayout = 'spread';
  private lastLayout: SceneContext['layout'] | null = null;
  depthTest: DepthTest = 'sphere';
  /** freezes the depth-test animation only; head tracking / projection keep running */
  paused = false;
  /** motion used when the character is animated (hero 'dance') */
  charMotion: ProceduralMotion = 'Dance: Groove';
  /** Signature 3D Performance clock (null = not running) */
  perf: { t: number; done: boolean } | null = null;
  perfState: PerformanceState | null = null;
  private perfSphere: THREE.Mesh;
  /** the sphere's light lives on the stage permanently (a light appearing/disappearing changes the light
   *  count → every lit shader recompiles mid-performance); only its intensity and position change */
  private perfLight = new THREE.PointLight(0xffb85a, 0, 0, 2);
  /** hide every dot layer without touching anything else (controlled tests A/C) */
  dotsHidden = false;
  /** fixed reflection for controlled tests (null = the backdrop's default) */
  reflectionOverride: boolean | null = null;
  perceptualTest: PerceptualTest | null = null;
  private thinRings = new THREE.Group();
  private blobs: THREE.Mesh[] = [];
  private blobGroup = new THREE.Group();
  private refs = new THREE.Group();
  private markers = new THREE.Group();
  private centreTarget = new THREE.Group();
  private tests = new THREE.Group();
  private sphere: THREE.Mesh | null = null;
  private spherePath: THREE.CatmullRomCurve3 | null = null;
  private sphereH = 0;
  private sphereT = 0;
  private foldRelZ = -0.03;
  backdrop: Backdrop = 'hybrid';
  readonly charHolder = new THREE.Group();
  private charShown = false;
  private dots: Record<'surface' | 'world' | 'hybrid' | 'lattice', THREE.Group> = { surface: new THREE.Group(), world: new THREE.Group(), hybrid: new THREE.Group(), lattice: new THREE.Group() };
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
  /** character height on stage (m) — read by the consumer shell (D06 protected area) */
  unit = 0.07;
  private pedH = 0.003;
  /** Directive 04.2A WP-01: butterfly garden living in this stage (shared lights / shadows / depth) */
  garden: Garden | null = null;
  private gardenOn = false;
  /** U2: 光之舞台 (its room is on stage only in the show, never behind a calibration picture) */
  private lightOn = false;
  private readonly light = new LightStage();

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
    this.perfSphere = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffa630, emissiveIntensity: 0.9, roughness: 0.3 }));
    this.perfSphere.name = 'performance-sphere';
    this.perfSphere.visible = false;
    this.perfSphere.castShadow = true;
    this.perfLight.name = 'performance-light';
    this.stage.add(this.pool, this.catcher, this.ring, this.thinRings, this.pedestal, this.object, this.charHolder, this.blobGroup, this.tests, this.perfSphere, this.perfLight, this.key, this.key.target, this.fill, this.fill.target, this.rim);
    this.lowerFill.renderOrder = -1;
    this.root.add(this.light.mesh, this.lowerFill, this.stage, this.refs, this.markers, this.centreTarget, this.dots.surface, this.dots.world, this.dots.hybrid, this.dots.lattice, new THREE.HemisphereLight(0xcfd8ff, 0x0a0a10, 0.18));
    this.applyBackdrop();
  }

  setHero(h: Hero): void {
    this.switchHero(h);
    this.build();
  }
  private switchHero(h: Hero): void {
    const decor = (h === 'geometry') !== (this.hero === 'geometry');
    this.hero = h;
    if (decor) this.syncGarden(); // the geometry validation objects stand on the engineering stage
  }
  setBackdrop(b: Backdrop): void {
    this.backdrop = b;
    // a manual backdrop choice leaves the controlled test (dots and reflection back to normal)
    if (this.perceptualTest !== null) this.depthRefsOn = !this.presentation; // SC-05
    this.dotsHidden = false;
    this.reflectionOverride = null;
    this.perceptualTest = null;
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
  /** any manual choice leaves a controlled test: its overrides (dots hidden, reflection off) end */
  leaveTest(): void {
    if (this.perceptualTest === null) return;
    this.perceptualTest = null;
    this.dotsHidden = false;
    this.reflectionOverride = null;
    this.depthRefsOn = !this.presentation; // SC-05: a test's posts end with the test
    this.syncGarden();
  }
  setDepthRefs(on: boolean): void {
    this.leaveTest();
    this.depthRefsOn = on;
    this.applyBackdrop();
  }
  setRefOptions(o: Partial<RefOptions>): void {
    this.leaveTest();
    this.refOptions = { ...this.refOptions, ...o };
    if (this.lastLayout) this.buildRefs({ layout: this.lastLayout });
    this.applyBackdrop();
  }
  setRefPreset(p: RefPreset): void {
    this.setRefOptions(REF_PRESETS[p]);
  }
  get refPreset(): RefPreset | null {
    const o = this.refOptions;
    return (Object.keys(REF_PRESETS) as RefPreset[]).find((k) => { const r = REF_PRESETS[k]; return r.lit === o.lit && r.size === o.size && r.base === o.base && r.shadow === o.shadow; }) ?? null;
  }
  setRefLayout(l: RefLayout): void {
    this.leaveTest();
    this.refLayout = l;
    if (this.lastLayout) this.buildRefs({ layout: this.lastLayout });
    this.applyBackdrop();
  }
  setDepthTest(t: DepthTest): void {
    this.depthTest = t;
    this.build();
  }
  /** fixed target ON the upper display at the screen centreline (X = 0) — setup only */
  private calibrating = false;
  setCentreTarget(on: boolean): void {
    this.centreTarget.visible = on && !this.maskMode;
    // calibration steps show the centre target on a plain stage (no decor: clearer, and cheaper per frame)
    if (on !== this.calibrating) {
      this.calibrating = on;
      this.syncGarden();
    }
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
    const dh = this.dotsHidden;
    this.dots.surface.visible = !m && !dh && this.backdrop === 'surface';
    this.lowerFill.visible = !m && this.backdrop === 'surface';
    this.dots.world.visible = !m && !dh && this.backdrop === 'world';
    this.dots.hybrid.visible = !m && !dh && this.backdrop === 'hybrid';
    this.dots.lattice.visible = !m && !dh && this.backdrop === 'lattice';
    this.updateFloorClip();
    // glowing stage + reflection belong to the dot stages; the black control keeps the plain pool
    this.ring.visible = !m && this.backdrop !== 'black';
    this.thinRings.visible = !m && this.stageStyle === 'rings';
    this.blobGroup.visible = !m && this.shadowsOn && !this.planeCalibration; // no shadow of the hidden character on the lines
    this.catcher.visible = !m && this.shadowsOn;
    // Directive 06-S SC-05: engineering posts never in the consumer presentation (developer mode only)
    this.refs.visible = !m && this.depthRefsOn && this.backdrop !== 'black' && !this.presentation;
    this.markers.visible = !m && this.id === 'depth';
    this.reflectOn = !m && (this.reflectionOverride ?? (this.backdrop === 'hybrid' || this.backdrop === 'world'));
    // the pool lets the mirrored pass show through only where a reflection is drawn
    const pm = this.pool.material as THREE.MeshBasicMaterial;
    // on the grey reference floor the pool is LIGHT added to the floor (its black edge must not cover it)
    const additive = this.backdrop === 'surface';
    pm.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    pm.transparent = this.reflectOn || additive;
    pm.opacity = this.reflectOn ? 0.78 : 1;
    pm.depthWrite = !additive;
    pm.needsUpdate = true;
    this.pool.visible = !m;
    if (this.garden && !m) {
      // the garden has its own lit ground that receives the shared shadows: no pool / rings / reflection
      this.pool.visible = this.ring.visible = this.thinRings.visible = this.catcher.visible = false;
      this.reflectOn = false;
    }
    const light = this.lightWanted && !m;
    this.light.mesh.visible = light;
    if (light) {
      // the room has its own floor, dots and ring; the character stands in a round soft shadow (updateBlobs)
      this.pool.visible = this.ring.visible = this.thinRings.visible = this.catcher.visible = this.dots.lattice.visible = false;
    }
  }
  private get lightWanted(): boolean {
    return this.lightOn && !this.garden && this.presentation && this.perceptualTest === null && this.hero !== 'geometry' && !this.calibrating && !this.planeCalibration;
  }
  /** U2: the light stage is being shown */
  get lightShown(): boolean {
    return this.light.mesh.visible;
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
  /** T1-3 / T1-4 / T1-5: the quality level also sets the show stage's load (grass LOD, shadow-map tier) */
  private quality: QualitySettings | null = null;
  setQuality(q: QualitySettings): void {
    this.quality = q;
    this.garden?.setGrassBlades(q.grassBlades);
    this.applyShadowTier();
  }
  /** key-light shadow-map size for the current tier (blob = the map pass is off; size kept); no recompile */
  private applyShadowTier(): void {
    // T1-R12: blob tier = the key light stops casting. Turning only the renderer's shadow pass off left every
    // material compiled WITH shadows, still sampling the last rendered map (512 → blob kept the 512 shadows).
    // castShadow changes the lights' hash → three recompiles the materials once per switch.
    const blob = this.quality !== null && this.quality.shadowMapSize === 0;
    this.key.castShadow = !blob;
    const tier = this.quality?.shadowMapSize || 2048;
    const mapSize = this.garden ? tier : Math.min(1024, tier);
    if (blob || this.key.shadow.mapSize.x !== mapSize) {
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null;
    }
    if (!blob) this.key.shadow.mapSize.set(mapSize, mapSize);
  }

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
    this.foldClipZ = Math.max(0, ctx.layout.dual ? ctx.layout.dual.lower.pc[2] : -1);
    this.updateFloorClip();
    if (this.planeCalibration) queueMicrotask(() => this.buildPlaneGuides());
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
    this.light.relayout(L, this.unit);
    this.build();
    this.applyGardenLayout();
  }

  // ---- Directive 04.2A WP-01: butterfly garden ------------------------------------------------------
  /**
   * world clip plane at the fold. Engineering backdrops keep the pool / shadow / rings on the lower display only;
   * Directive 06-S: on the continuous ground (dot stage, consumer presentation) the stage disc runs on behind the
   * crease — a clip at the fold drew a hard edge exactly on the crease (SC-02 / IMG_0750).
   */
  private foldClipZ = 0;
  private updateFloorClip(): void {
    const continuous = this.backdrop === 'lattice' || this.presentation;
    this.floorClip.set(new THREE.Vector3(0, 0, 1), continuous ? 1e3 : -this.foldClipZ);
  }
  // ---- Directive 06-S §S5 Stage B / C: visual plane alignment (lattice + guide lines + rings, no character) ----
  private planeGuides = new THREE.Group();
  private planePrev: { backdrop: Backdrop; decorOff: boolean } | null = null;
  planeCalibration = false;
  /** world extent of the Stage B references (for the UI clearance check) */
  planeRefPoints: Vec3[] = [];
  setPlaneCalibration(on: boolean): void {
    if (on === this.planeCalibration) return;
    this.planeCalibration = on;
    if (on) {
      this.planePrev = { backdrop: this.backdrop, decorOff: this.decorOff };
      this.decorOff = true;
      this.backdrop = 'lattice';
      this.dotsHidden = false;
    } else if (this.planePrev) {
      this.backdrop = this.planePrev.backdrop;
      this.decorOff = this.planePrev.decorOff;
      this.planePrev = null;
    }
    this.charHolder.visible = !on;
    this.syncGarden();
    this.applyBackdrop();
    this.buildPlaneGuides();
  }
  /** Directive 06-C: which calibration picture is on stage ('lines' = STEP 2 / Stage B, 'ground' = STEP 3, 'sight' = STEP 4) */
  calibView: '' | 'lines' | 'ground' | 'sight' = '';
  /** STEP 4: the sight line's lateral position (m, world) */
  sightX = 0;
  setCalibView(kind: '' | 'lines' | 'ground' | 'sight', sightX = 0): void {
    if (kind && !this.planeCalibration) this.setPlaneCalibration(true);
    this.calibView = kind || (this.planeCalibration ? 'lines' : '');
    this.sightX = sightX;
    if (!kind && this.planeCalibration) this.setPlaneCalibration(false);
    else this.buildPlaneGuides();
  }
  private buildPlaneGuides(): void {
    this.disposeGroup(this.planeGuides);
    this.planeRefPoints = [];
    if (!this.root.children.includes(this.planeGuides)) this.root.add(this.planeGuides);
    const L = this.lastLayout;
    this.planeGuides.visible = this.planeCalibration;
    if (!this.planeCalibration || !L) return;
    const kind = this.calibView || 'lines';
    const A = L.stageAnchor;
    const fold = L.dual ? Math.min(L.dual.lower.pa[2], L.dual.lower.pc[2]) : A[2] - 0.05;
    const mat = new THREE.MeshBasicMaterial({ color: 0x7fe9ff, transparent: true, opacity: 0.9, depthWrite: false });
    const y = A[1] + 0.0003;
    const seg = (p: Vec3, q: Vec3, w = 0.0012, m = mat) => {
      const len = Math.hypot(q[0] - p[0], q[2] - p[2]);
      const g = new THREE.PlaneGeometry(w, len);
      g.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set((p[0] + q[0]) / 2, y, (p[2] + q[2]) / 2);
      mesh.rotation.y = Math.atan2(q[0] - p[0], q[2] - p[2]);
      mesh.name = 'plane-guide-line';
      this.planeGuides.add(mesh);
      this.planeRefPoints.push([p[0], A[1], p[2]], [q[0], A[1], q[2]]);
    };
    const ring = (c: Vec3, r: number, m = mat) => {
      const g = new THREE.RingGeometry(r - 0.0006, r + 0.0006, 96);
      g.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(c[0], y, c[2]);
      mesh.name = 'plane-guide-ring';
      this.planeGuides.add(mesh);
      this.planeRefPoints.push([c[0] - r, A[1], c[2]], [c[0] + r, A[1], c[2]], [c[0], A[1], c[2] + r], [c[0], A[1], c[2] - r]);
    };
    const z0 = A[2] + 0.03, z1 = fold - 0.12;
    if (kind === 'lines') {
      // centre + side lines, diagonals across the crease, rings and a cross (spec §C3 STEP 2)
      for (const dx of [-0.02, 0, 0.02]) seg([A[0] + dx, 0, z0], [A[0] + dx, 0, z1]);
      for (const s of [-1, 1]) seg([A[0] - s * 0.03, 0, fold + 0.03], [A[0] + s * 0.03, 0, fold - 0.03]);
      for (const r of [0.01, 0.02, 0.03]) ring(A, r);
      seg([A[0] - 0.03, 0, A[2]], [A[0] + 0.03, 0, A[2]]);
    } else if (kind === 'ground') {
      // a real sphere resting on the ground behind the crease, with its contact shadow, plus two reference lines
      for (const dx of [-0.03, 0.03]) seg([A[0] + dx, 0, z0], [A[0] + dx, 0, z1]);
      ring(A, 0.03);
      const r = 0.008;
      const c: Vec3 = [A[0], A[1] + r, fold - 0.035];
      const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), new THREE.MeshStandardMaterial({ color: 0xbfe9ff, emissive: 0x2a6f8a, emissiveIntensity: 0.6, roughness: 0.35 }));
      ball.position.set(c[0], c[1], c[2]);
      ball.name = 'calib-sphere';
      // on the black stage a dark shadow alone is invisible: a soft lit floor patch with the dark contact
      // shadow inside it shows where the ball touches the ground
      const glow = new THREE.Mesh(new THREE.CircleGeometry(r * 3.2, 48), new THREE.MeshBasicMaterial({ color: 0x2c5f78, transparent: true, opacity: 0.55, depthWrite: false }));
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(c[0], A[1] + 0.0002, c[2]);
      const shadow = new THREE.Mesh(new THREE.CircleGeometry(r * 1.1, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false }));
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(c[0], A[1] + 0.0004, c[2]);
      this.planeGuides.add(glow, ball, shadow);
      this.planeRefPoints.push([c[0] - r, A[1], c[2]], [c[0] + r, A[1] + 2 * r, c[2]]);
    } else {
      // STEP 4 gun sight: ring on the lower glass (near) → line → star far behind the crease
      const x = this.sightX;
      const front: Vec3 = [x, 0, fold + 0.04], back: Vec3 = [x, 0, fold - 0.1];
      seg(front, back, 0.0015);
      ring(front, 0.006);
      const star = new THREE.Mesh(new THREE.SphereGeometry(0.003, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff2a8 }));
      star.position.set(back[0], A[1] + 0.003, back[2]);
      star.name = 'calib-star';
      this.planeGuides.add(star);
    }
  }
  /** Directive 06-S: the dot stage shows no meadow decor */
  private decorOff = false;
  get consumerScene(): ConsumerScene {
    return this.gardenOn ? 'garden' : this.lightOn ? 'light' : this.decorOff ? 'dots' : 'meadow';
  }
  /** consumer scene choice: 光之舞台 / 點陣舞台 / 花園舞台 / 蝴蝶花園 (all on the same y = 0 ground) */
  setConsumerScene(id: ConsumerScene): void {
    this.leaveTest();
    this.lightOn = id === 'light';
    this.decorOff = id === 'dots' || id === 'light'; // the calibration steps of the light stage show the dot stage
    this.gardenOn = id === 'garden';
    this.backdrop = this.decorOff ? 'lattice' : 'black';
    this.dotsHidden = false;
    this.reflectionOverride = null;
    this.syncGarden();
    this.applyBackdrop();
  }
  setGarden(on: boolean): void {
    // entering the garden ends a controlled A–F test (its hidden dots / reflection override must not stay,
    // and a replay must not re-apply the test, which would switch the garden off again)
    if (on) this.leaveTest();
    this.gardenOn = on;
    this.syncGarden();
  }
  /**
   * one garden object at most: the butterfly garden (3 butterflies), or — in the show presentation —
   * the natural stage decor (same meadow, flowers, stones, lanterns, branch; no butterflies). Leaving
   * releases every geometry / material / texture it created.
   */
  refreshDecor(): void {
    this.syncGarden();
  }
  private syncGarden(): void {
    const decor = this.presentation && !this.perceptualTest && this.hero !== 'geometry' && !this.calibrating && !this.decorOff;
    // calibration pictures and the centre target stand on the plain stage: a garden cut the very lines to be judged
    const want = this.calibrating || this.planeCalibration ? -1 : this.gardenOn ? 3 : decor ? 0 : -1;
    const have = this.garden ? this.garden.butterflyCount : -1;
    if (want !== have) {
      if (this.garden) {
        this.stage.remove(this.garden.root);
        this.garden.dispose();
        this.garden = null;
      }
      if (want >= 0) {
        this.garden = new Garden(want, 1);
        if (this.quality) this.garden.setGrassBlades(this.quality.grassBlades);
        this.stage.add(this.garden.root);
      }
    }
    this.applyGardenLayout();
    this.applyBackdrop();
  }

  // ---- Directive 05.1: show presentation (consumer) vs engineering (developer) -------------------
  /** consumer show: natural decor instead of markers, a living character facing the viewer */
  presentation = false;
  setPresentation(on: boolean): void {
    if (on === this.presentation) return;
    this.presentation = on;
    if (on) {
      this.depthRefsOn = false; // S1: no thin posts / coloured spheres
      this.backdrop = this.decorOff ? 'lattice' : 'black'; //  S1 (D06-S: the chosen consumer scene is kept)
    } else {
      this.depthRefsOn = true;
      this.backdrop = 'hybrid';
    }
    this.syncGarden();
    if (this.lastLayout) this.build();
  }
  // ---- Directive 05: character orientation --------------------------------------------------------
  // Independent state: model correction (VRM 0.x turned at load, Character) · USER yaw (here, persists
  // through relayout / motion / pause / quality) · ANIMATION yaw (performance timeline) · head / eye
  // follow (Character, from the eye world position) · viewer position · projection (never touched).
  // Presentation: holder yaw = user yaw + (performance yaw − its rest yaw), so a performance starts and
  // ends at the user's angle. Engineering mode / controlled tests keep the fixed 3/4 reference angle.
  /** user-controlled yaw in rad; 0 = facing the calibrated centre viewing position (character on the
   *  centreline). Continuous: full turns accumulate, never wrapped. */
  userYaw = 0;
  private yawGoal: number | null = null;
  private yawClock = 0;
  private tmpPos = new THREE.Vector3();
  private lastEyeW: readonly [number, number, number] | null = null;
  /** a drag / direction button can turn the character (presentation, character on stage, no test) */
  get rotatable(): boolean {
    return this.live && this.charShown;
  }
  /** a ray that grabs the character for rotation (a little wider than the tap target) */
  grabsCharacter(ray: THREE.Ray): boolean {
    return this.rotatable && this.bodyT(ray, 0.22) < Infinity;
  }
  /**
   * 「一直望住我」: the character keeps turning (body, then head and eyes) to face the viewer's tracked eye.
   * Off by default; a manual drag or a fixed direction switches it off (the user's choice wins).
   */
  watchViewer = (() => {
    try {
      return localStorage.getItem(WATCH_KEY) === '1';
    } catch {
      return false;
    }
  })();
  /** Directive 06: 眼神跟隨 — eyes and head follow the viewer (consumer option, remembered) */
  eyeFollow = (() => {
    try {
      return localStorage.getItem(EYE_KEY) !== '0';
    } catch {
      return true;
    }
  })();
  setEyeFollow(on: boolean): void {
    this.eyeFollow = on;
    if (this.character && this.charShown) this.character.headFollow = on && this.live ? 0.8 : 0;
    try {
      localStorage.setItem(EYE_KEY, on ? '1' : '0');
    } catch { /* storage blocked */ }
  }
  setWatchViewer(on: boolean): void {
    this.watchViewer = on;
    this.yawGoal = null;
    this.yawClock = performance.now();
    try {
      localStorage.setItem(WATCH_KEY, on ? '1' : '0');
    } catch { /* storage blocked */ }
  }
  /** D07 R34: back to a remembered character direction (an abandoned builder preview) */
  restoreYaw(yaw: number): void {
    this.yawGoal = null;
    this.userYaw = yaw;
    this.applyYaw();
  }
  rotateCharacterBy(d: number): void {
    if (!this.rotatable) return;
    if (this.watchViewer) this.setWatchViewer(false);
    this.yawGoal = null;
    this.userYaw += d;
    this.applyYaw();
  }
  /** quick directions; 'me' = towards the viewer's current eye position (once, not continuously) */
  setFacing(kind: 'front' | 'left' | 'right' | 'back' | 'me'): void {
    if (kind !== 'me' && this.watchViewer) this.setWatchViewer(false);
    let want = { front: 0, left: -Math.PI / 2, right: Math.PI / 2, back: Math.PI, me: 0 }[kind];
    if (kind === 'me' && this.lastEyeW) {
      const p = this.charHolder.getWorldPosition(new THREE.Vector3());
      want = Math.atan2(this.lastEyeW[0] - p.x, this.lastEyeW[2] - p.z);
    }
    const d = THREE.MathUtils.euclideanModulo(want - this.userYaw + Math.PI, Math.PI * 2) - Math.PI; // shortest way round
    this.yawGoal = this.userYaw + d;
    this.yawClock = performance.now();
  }
  /**
   * T1-6: what still moves while the show is PAUSED. Motion cross-fades, tap reactions and performances
   * advance on animation time (frozen while paused) — only the direction easing runs on wall-clock time.
   * T1-A-R08: 一直望住我's body turn (wall-clock easing) is reported while it is still converging — an eye
   * update alone draws one frame only.
   */
  busy(): boolean {
    return this.yawGoal !== null || (this.watchViewer && this.rotatable && this.watchSettling);
  }
  /** 一直望住我: the body is still turning towards the viewer */
  private watchSettling = false;
  private applyYaw(): void {
    this.charHolder.rotation.y = this.live ? this.userYaw + (this.perfState ? this.perfState.yaw - REST_YAW : 0) : this.perfState?.yaw ?? REST_YAW;
  }
  /** wall-clock easing towards a direction button's target (also while the show is paused) */
  private stepYaw(): void {
    if (this.watchViewer && this.rotatable && this.lastEyeW) {
      this.yawGoal = null; // 面向我 is already being done: a goal left open kept a paused show drawing
      // continuous: ease the body towards the viewer (≈ 0.45 s), the shortest way round
      const now = performance.now();
      const dt = Math.min(0.1, (now - this.yawClock) / 1000);
      this.yawClock = now;
      const p = this.charHolder.getWorldPosition(this.tmpPos);
      const want = Math.atan2(this.lastEyeW[0] - p.x, this.lastEyeW[2] - p.z);
      const d = THREE.MathUtils.euclideanModulo(want - this.userYaw + Math.PI, Math.PI * 2) - Math.PI;
      this.userYaw += d * (1 - Math.exp(-dt / 0.45));
      this.watchSettling = Math.abs(d) > 1e-3;
      this.applyYaw();
      return;
    }
    if (this.yawGoal === null) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.yawClock) / 1000);
    this.yawClock = now;
    this.userYaw += (this.yawGoal - this.userYaw) * (1 - Math.exp(-dt / 0.12));
    if (Math.abs(this.yawGoal - this.userYaw) < 1e-3) {
      this.userYaw = this.yawGoal;
      this.yawGoal = null;
    }
    this.applyYaw();
  }

  /** the character is alive (breathing, blinking, smiling, eye contact) — not in controlled tests */
  private get live(): boolean {
    return this.presentation && !this.perceptualTest;
  }
  get gardenActive(): boolean {
    return this.gardenOn;
  }
  /** the garden frame in stage-local character heights */
  private gardenFrame(): GardenFrame | null {
    const L = this.lastLayout;
    if (!L) return null;
    const U = this.unit;
    const a = this.stage.position;
    if (!L.dual) {
      // one upright window (review 2026-12-22 W01): the folded stage's depths around the character; the ground goes on
      // towards the viewer and to the sides, so that it fills the window's lower edge also for an eye far below / beside
      const half = L.viewportM.w / 2 / U;
      return { x0: -half, x1: half, foldZ: -0.55, nearZ: 0.7, backZ: -1.7, topY: (L.viewportM.h - a.y) / U, groundY: 0, floorY: 0, side: 1.7, groundZ: (L.defaultEye[2] * 0.95 - a.z) / U };
    }
    const up = L.dual.upper;
    const lo = L.dual.lower;
    const foldZ = Math.min(lo.pa[2], lo.pc[2]);
    const nearZ = Math.max(lo.pa[2], lo.pc[2]);
    const upH = Math.hypot(up.pc[0] - up.pa[0], up.pc[1] - up.pa[1], up.pc[2] - up.pa[2]);
    const topY = Math.max(up.pa[1], up.pb[1], up.pc[1]);
    const groundY = -a.y / U;
    return {
      x0: (Math.min(up.pa[0], up.pb[0]) - a.x) / U, x1: (Math.max(up.pa[0], up.pb[0]) - a.x) / U,
      foldZ: (foldZ - a.z) / U, nearZ: (nearZ - a.z) / U, backZ: (foldZ - upH * 0.9 - a.z) / U,
      // Directive 06-S: ONE ground level front and back (the sunken back terrace of D04.2A O-2 is superseded)
      topY: (topY - a.y) / U, groundY, floorY: groundY,
    };
  }
  private applyGardenLayout(): void {
    // the shared key light's shadow frustum covers the whole garden while it is on
    const cam = this.key.shadow.camera;
    const k = this.garden ? 2.6 : 1;
    cam.left = cam.bottom = -this.unit * k;
    cam.right = cam.top = this.unit * k;
    cam.far = this.unit * (this.garden ? 8 : 5);
    // the cyan rim outlines the engineering objects. In the show it is off, on every stage: it made the near meadow cyan
    // and the far one not, and it bleached the character on the dot stage (U1). The frontal fill lights the character
    // instead: a DIRECTIONAL light shades both meadow terraces identically (same normal), so no colour step at the fold
    const show = !!this.garden || (this.presentation && this.hero !== 'geometry' && this.perceptualTest === null);
    this.rim.intensity = show ? 0 : this.unit * this.unit * 40; // MToon characters keep their own rim
    this.fill.intensity = show ? 1.0 : 0.35;
    cam.updateProjectionMatrix();
    // a wider frustum over a lit, slightly relief-mapped ground needs a normal-offset bias (no acne)
    this.key.shadow.normalBias = this.garden ? this.unit * 0.012 : 0;
    this.applyShadowTier();
    const f = this.gardenFrame();
    if (this.garden && f) this.garden.relayout(f, this.unit);
  }
  /** per frame: the character, the posts and an extended fingertip feed the garden's flight world */
  private feedGarden(): void {
    const g = this.garden!;
    g.root.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    const local = (o: THREE.Object3D): [number, number, number] => {
      o.getWorldPosition(v);
      g.root.worldToLocal(v);
      return [v.x, v.y, v.z];
    };
    const caps: { x: number; z: number; y0: number; y1: number; r: number }[] = [];
    const ch = this.character;
    if (this.charShown && ch) {
      const c = local(this.charHolder);
      caps.push({ x: c[0], z: c[2], y0: c[1], y1: c[1] + 1.02, r: 0.2 });
      const tip = ch.vrm?.humanoid.getRawBoneNode('rightIndexDistal' as never) ?? ch.vrm?.humanoid.getRawBoneNode('rightHand' as never);
      const p = tip ? local(tip) : null;
      // only a hand held OUT from the body is a perch (not a hand hanging at the hip)
      g.setPerch('finger', p && Math.hypot(p[0] - c[0], p[2] - c[2]) > 0.26 ? [p[0], p[1] + 0.01, p[2]] : null);
    } else g.setPerch('finger', null);
    for (const post of this.refs.children) {
      const cap = post.getObjectByName('ref-cap');
      const id = post.name;
      if (!this.refs.visible || !cap) {
        g.setPerch(id, null);
        continue;
      }
      const top = local(cap);
      const base = local(post);
      caps.push({ x: base[0], z: base[2], y0: base[1], y1: top[1], r: 0.05 });
      g.setPerch(id, [top[0], top[1] + 0.03, top[2]]);
    }
    g.setObstacles(caps);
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
    this.lastLayout = L;
    this.buildCentreTarget(L.dual?.upper ?? L.planes[0].plane);
    this.centreTarget.visible = targetOn;
    if (!L.dual) return;
    const U = this.unit;
    const up = L.dual.upper;
    const lo = L.dual.lower;
    const xs = [Math.min(up.pa[0], up.pb[0]), Math.max(up.pa[0], up.pb[0])];
    const foldZ = Math.min(lo.pa[2], lo.pc[2]);
    const nearZ = Math.max(lo.pa[2], lo.pc[2]);
    // Directive 04.2 WP-03: A/B/C post designs and two position layouts (all in world coordinates)
    const v = [up.pc[0] - up.pa[0], up.pc[1] - up.pa[1], up.pc[2] - up.pa[2]];
    const tilt = Math.atan2(-v[2], v[1]); // upper display leaning back from vertical
    for (const p of refPosts({ x0: xs[0], x1: xs[1], foldZ, nearZ, U, tilt, floorY: -FLOOR_SINK_U * U }, this.refLayout))
      this.refs.add(buildPost(p, this.refOptions, (p.baseY ?? 0) < 0 ? [] : [this.floorClip])); // posts on the sunken floor are not on the lower glass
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
  }
  /** centre target ON the display (the upper one of two) at X = 0 — the screen centre, not the lens */
  private buildCentreTarget(up: SceneContext['layout']['planes'][number]['plane']): void {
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

  /** hinge angle changed (cheap path, no relayout): surface-fixed markers must stay ON the glass (review M-2) */
  private refsAngle = NaN;
  updateGeometry(layout: SceneContext['layout']): void {
    // surface dots sit 0.3 mm in front of the glass; ≤ 0.1° of lag adds ≤ 0.1°·(plane height ≈ 0.12 m) ≈ 0.2 mm
    // → ≤ 0.5 mm off the glass in total (AC-D42-08)
    // Directive 04.2 WP-04: surface dots are fixed ON the glass → follow a live hinge change. Updated IN
    // PLACE (same count, same material): no dispose → no shader recompile while the hinge moves.
    if (Math.abs(layout.hingeAngleDeg - this.surfaceAngle) >= 0.1) {
      this.surfaceAngle = layout.hingeAngleDeg;
      this.updateSurfaceDots(layout);
      this.light.relayout(layout, this.unit);
    }
    if (Math.abs(layout.hingeAngleDeg - this.refsAngle) < 0.5) return;
    this.refsAngle = layout.hingeAngleDeg;
    this.buildRefs({ layout });
  }
  private surfaceAngle = NaN;
  private surfacePoints(L: SceneContext['layout']): { a: number[]; b: number[] } | null {
    if (!L.dual) return null;
    const st = L.stageAnchor;
    const U = this.unit;
    const fade = (p: Vec3) => Math.max(0.3, Math.exp(-Math.hypot(p[0] - st[0], p[1] - st[1], p[2] - st[2]) / (U * 2.6)));
    const a: number[] = [];
    const b: number[] = [];
    quadGrid(L.dual.lower.pa, L.dual.lower.pb, L.dual.lower.pc, DOT_PITCH, 0.0003, a, b, fade);
    quadGrid(L.dual.upper.pa, L.dual.upper.pb, L.dual.upper.pc, DOT_PITCH, 0.0003, a, b, fade);
    return { a, b };
  }
  private updateSurfaceDots(L: SceneContext['layout']): void {
    const pts = this.dots.surface.children.find((c) => c.name === 'surface-dots') as THREE.Points | undefined;
    const s = this.surfacePoints(L);
    if (!pts || !s) return;
    const pos = pts.geometry.getAttribute('position') as THREE.BufferAttribute;
    const br = pts.geometry.getAttribute('aBright') as THREE.BufferAttribute;
    if (pos.array.length !== s.a.length) return void this.buildDots({ layout: L }); // plane size changed: full rebuild
    (pos.array as Float32Array).set(s.a);
    (br.array as Float32Array).set(s.b);
    pos.needsUpdate = true;
    br.needsUpdate = true;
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
        const r = H * SPHERE_RADIUS_H;
        const sp = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffa630, emissiveIntensity: 1.2, roughness: 0.3 }));
        sp.name = 'depth-sphere';
        const light = new THREE.PointLight(0xffb85a, H * H * 30, H * 1.5, 2);
        sp.add(light);
        this.sphere = sp;
        this.tests.add(sp);
        this.spherePath = spherePath(H, fz);
        this.sphereH = H;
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
    // never below the floor, whatever the spline does between control points
    this.sphere.position.y = Math.max(p.y, sphereMinCentreY(this.sphereH));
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
      const mid = [0, 0];
      let nf = 0;
      const foot = (b: THREE.Mesh, name: 'leftFoot' | 'rightFoot') => {
        const n = vrm.humanoid.getRawBoneNode(name);
        if (!n) return;
        n.getWorldPosition(v);
        this.stage.worldToLocal(v);
        set(b, v.x, v.z, v.y - this.pedH, U * 0.16, 0.62);
        mid[0] += v.x;
        mid[1] += v.z;
        nf++;
      };
      foot(fl, 'leftFoot');
      foot(fr, 'rightFoot');
      // Directive 06-S AC-SC-02: the body's soft shadow stays under the feet (a dance step moves it with them)
      set(body, nf ? mid[0] / nf : 0, nf ? mid[1] / nf : 0, 0, U * (this.lightShown ? 0.62 : 0.36), this.lightShown ? 0.72 : 0.38);
    } else if (this.id !== 'depth' || this.depthTest === 'sphere') {
      set(body, 0, 0, 0, U * 0.36, 0.45);
    } else if (this.depthTest === 'cube' || this.depthTest === 'rod') {
      const o = this.tests.children[0];
      if (o) set(body, o.position.x, o.position.z, 0, U * (this.depthTest === 'cube' ? 0.6 : 0.12), 0.55);
    }
    const sph = this.sphere ?? (this.perfSphere.visible ? this.perfSphere : null);
    if (sph) {
      const p = sph.position;
      const k = Math.exp(-p.y / (U * 0.4));
      obj.visible = true;
      obj.position.set(p.x, 0.0005, p.z);
      obj.scale.set(U * 0.14 * (1 + (p.y / U) * 1.5), U * 0.14 * (1 + (p.y / U) * 1.5), 1);
      (obj.material as THREE.MeshBasicMaterial).opacity = 0.65 * k;
    }
  }

  private buildDots(ctx: Pick<SceneContext, 'layout'>): void {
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
      const lt = this.latticeDots(st, U, -w, w, st[2] + U * 1.5, st[2] - U * 6);
      add(this.dots.lattice, lt.a, lt.b, 'lattice-ground', size * 0.9);
      add(this.dots.lattice, lt.ma, lt.mb, 'lattice-motes', size * 0.8);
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
      const s = this.surfacePoints(L)!;
      add(this.dots.surface, s.a, s.b, 'surface-dots');
      this.surfaceAngle = L.hingeAngleDeg;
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
      // Directive 04.2A WP-00b (Owner O-2): the floor is SUNK below the lower glass (a valley around the
      // glass-level stage) instead of lying on it, and every layer is jittered — a regular grid that lines
      // up with both displays reads as the flat device surface. Pitch still grows with distance.
      const jit = seeded(23);
      for (let z = nearZ; z >= back; ) {
        const k = 1 + Math.max(0, (foldZ - z) / (foldZ - back)) * 0.8;
        const pz = p * k;
        for (let x = xs[0] - W * 0.6; x <= xs[1] + W * 0.6; x += pz) {
          const q: Vec3 = [x + (jit() - 0.5) * pz * 0.8, -FLOOR_SINK_U * U, z + (jit() - 0.5) * pz * 0.8];
          a.push(...q);
          b.push(fade(2.4)(q));
        }
        z -= pz;
      }
      add(this.dots.world, a, b, 'world-floor');
      // back wall (farthest layer): larger, dimmer dots, sparser
      const wa: number[] = [];
      const wb: number[] = [];
      for (let x = xs[0] - W * 0.6; x <= xs[1] + W * 0.6; x += p * 1.6) for (let y = p; y <= upH * 1.4; y += p * 1.6) {
        const q: Vec3 = [x + (jit() - 0.5) * p * 1.2, y + (jit() - 0.5) * p * 1.2, back];
        wa.push(...q);
        wb.push(fade(2.4)(q) * 0.7);
      }
      add(this.dots.world, wa, wb, 'world-wall', size * 1.5);
      // middle layer: a sparse dot curtain between the stage and the wall (its own parallax rate)
      const ma: number[] = [];
      const mb: number[] = [];
      const midZ = foldZ - upH * 0.42;
      for (let x = xs[0] - W * 0.45; x <= xs[1] + W * 0.45; x += p * 2.4) for (let y = p * 2; y <= upH * 1.15; y += p * 2.4) {
        const q: Vec3 = [x + (jit() - 0.5) * p * 1.8, y + (jit() - 0.5) * p * 1.8, midZ + (jit() - 0.5) * p * 3];
        ma.push(...q);
        mb.push(fade(2.2)(q) * 0.6);
      }
      add(this.dots.world, ma, mb, 'world-mid', size * 1.15);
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
      const f = this.foregroundDots(L, U, st, xs, W, nearZ);
      add(this.dots.world, f.a, f.b, 'world-foreground', size * 0.7);
    }
    // ---- D (Directive 06-S): the reference lattice Λ on y = 0, front AND back, one origin, no jitter ----
    {
      const lt = this.latticeDots(st, U, xs[0] - W * 0.6, xs[1] + W * 0.6, nearZ, foldZ - LATTICE_BACK_M);
      add(this.dots.lattice, lt.a, lt.b, 'lattice-ground', size * 0.9);
      add(this.dots.lattice, lt.ma, lt.mb, 'lattice-motes', size * 0.8);
    }
    // ---- C: hybrid — fixed stage dots on the lower display + world wall at moderate depth -------
    {
      const a: number[] = [];
      const b: number[] = [];
      // a SPARSE, jittered glass reference on the lower display (no dense grid that joins the upper one) …
      const ga: number[] = [];
      const gb: number[] = [];
      quadGrid(lo.pa, lo.pb, lo.pc, DOT_PITCH * 2.2, 0.0003, ga, gb, (q) => fade(2.0)(q) * 0.7);
      const jg = seeded(31);
      for (let i = 0; i < ga.length; i += 3) { ga[i] += (jg() - 0.5) * DOT_PITCH * 1.6; ga[i + 2] += (jg() - 0.5) * DOT_PITCH * 1.6; }
      add(this.dots.hybrid, ga, gb, 'hybrid-glass', size * 0.85);
      // … a wall at moderate depth and a floor SUNK behind the crease (Owner O-2: the former y = 0 table
      // plane continued the lower glass across the fold and made both screens read as one flat sheet)
      const wallZ = foldZ - upH * 0.45;
      const p = DOT_PITCH * 1.1;
      const jh = seeded(37);
      for (let x = xs[0] - W * 0.3; x <= xs[1] + W * 0.3; x += p) for (let y = p * 0.5; y <= upH * 1.2; y += p) {
        const q: Vec3 = [x + (jh() - 0.5) * p * 0.9, y + (jh() - 0.5) * p * 0.9, wallZ];
        a.push(...q);
        b.push(fade(2.2)(q) * 0.9);
      }
      add(this.dots.hybrid, a, b, 'hybrid-dots');
      const fa: number[] = [];
      const fb: number[] = [];
      for (let x = xs[0] - W * 0.3; x <= xs[1] + W * 0.3; x += p * 1.3) for (let z = wallZ + p; z < foldZ - p; z += p * 1.3) {
        const q: Vec3 = [x + (jh() - 0.5) * p, -FLOOR_SINK_U * U, z + (jh() - 0.5) * p];
        fa.push(...q);
        fb.push(fade(2.2)(q) * 0.8);
      }
      add(this.dots.hybrid, fa, fb, 'hybrid-floor');
      const f = this.foregroundDots(L, U, st, xs, W, nearZ);
      add(this.dots.hybrid, f.a, f.b, 'hybrid-foreground', size * 0.7);
    }
    this.applyBackdrop();
  }

  /** Directive 06-S §S3/S4: Λ (world-space, y = anchor height) + sparse static light motes (natural parallax,
   *  kept out of the character's column) */
  private latticeDots(st: Vec3, U: number, x0: number, x1: number, zNear: number, zFar: number): { a: number[]; b: number[]; ma: number[]; mb: number[] } {
    const a: number[] = [];
    const b: number[] = [];
    for (const q of latticePoints(st, { x0, x1, zNear, zFar })) {
      a.push(q[0], st[1], q[2]);
      b.push(latticeBrightness(q, st));
    }
    const ma: number[] = [];
    const mb: number[] = [];
    let r = 41;
    const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 70; i++) {
      const q: Vec3 = [x0 * 0.7 + rnd() * (x1 - x0) * 0.7, st[1] + U * (0.15 + rnd() * 1.2), zFar * 0.6 + rnd() * (st[2] + U * 0.6 - zFar * 0.6)];
      if (Math.abs(q[0] - st[0]) < U * 0.35 && q[2] > st[2] - U * 0.6) continue; // never in front of / around the character
      ma.push(...q);
      mb.push(0.35 * latticeBrightness(q, st, 0.25));
    }
    return { a, b, ma, mb };
  }

  /** sparse, dim foreground reference points between the stage and the viewer (nearest parallax layer),
   *  kept out of the character's column so they never cover its face */
  private foregroundDots(L: SceneContext['layout'], U: number, st: Vec3, xs: number[], W: number, nearZ: number): { a: number[]; b: number[] } {
    const a: number[] = [];
    const b: number[] = [];
    let r = 11;
    const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    for (let i = 0; a.length < 3 * 18 && i < 400; i++) {
      const x = xs[0] + rnd() * W;
      if (Math.abs(x - st[0]) < U * 0.3) continue;
      const z = st[2] + U * 0.25 + rnd() * Math.max(0.001, nearZ - st[2] - U * 0.25);
      const y = U * 0.25 + rnd() * U * 0.8;
      a.push(x, y, z);
      b.push(0.35);
    }
    void L;
    return { a, b };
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
        // presentation (Directive 05.1 C2): the "static" hero is a living idle (breathing, blinking, eye
        // contact, head follow, gentle smile); engineering mode and controlled tests keep the frozen pose
        const live = this.live;
        ch.setStatic(this.hero === 'static' && !live);
        ch.setMotion(this.hero === 'static' ? (live ? 'Idle' : 'Static') : this.perfState?.motion ?? this.charMotion);
        ch.headFollow = live && this.eyeFollow ? 0.8 : 0;
        ch.smile = live ? 0.35 : 0;
        ch.root.position.set(0, 0, 0);
        ch.setHeight(H);
        if (ch.root.parent !== this.charHolder) this.charHolder.add(ch.root);
      }
      // a 3/4 turn gives clear front/back occlusion and an unambiguous facing direction
      this.applyYaw();
      this.charHolder.position.set((this.perfState?.root[0] ?? 0) * H, this.pedH, (this.perfState?.root[2] ?? 0) * H);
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

  private lookAtEye = new THREE.Vector3();
  update(dt: number, _t = 0, ctx?: SceneContext): void {
    // static hero / geometry: nothing moves (no rotation, float, look-at). Only the dance hero and the
    // depth-test sphere animate; the camera NEVER auto-rotates (projection follows the head only)
    const ch = this.character;
    if (ch) {
      const want = this.hero !== 'geometry' && ch.loaded && (this.id !== 'depth' || this.depthTest === 'sphere');
      if (want !== this.charShown && this.isActive) this.build(); // character finished loading (or was unloaded)
      if (this.perf && this.charShown) this.stepPerformance(dt);
      // a tap reaction plays even on the static hero (then it freezes again)
      if (ctx) this.lastEyeW = ctx.eye;
      this.stepYaw();
      if (this.charShown && this.live && ctx) ch.setLookTarget(this.lookAtEye.set(ctx.eye[0], ctx.eye[1], ctx.eye[2]));
      if (this.charShown) ch.setGazeFollow(this.eyeFollow && this.live);
      if (this.charShown) ch.update(this.hero === 'dance' || this.live || ch.reacting || ch.transitioning ? dt : 0);
    }
    if (this.sphere && !this.paused) {
      this.sphereT = (this.sphereT + dt / 12) % 1;
      this.placeSphere();
    }
    this.updateBlobs();
    if (this.garden && !this.paused) {
      this.feedGarden();
      this.garden.update(dt);
    }
  }

  // ---- Directive 04.2: character motion, tap reaction, performance, controlled tests --------------
  /** is this motion really on stage? (at the start charMotion already names one while the character only stands) */
  plays(m: ProceduralMotion): boolean {
    return this.charMotion === m && this.hero === (m === 'Static' ? 'static' : 'dance');
  }
  /** animate the character with a motion (switches the hero to the animated character) */
  playMotion(m: ProceduralMotion): void {
    this.leaveTest();
    this.stopPerformance();
    this.charMotion = m;
    this.switchHero(m === 'Static' ? 'static' : 'dance');
    this.character?.resetTime();
    this.build();
  }
  /** tap: a ray hitting the character makes it react */
  /**
   * the body, not its bounding box (a box around raised arms covers most of the empty stage): the ray
   * must pass within `r` U of a body bone. Returns the distance along the ray to the body's near side.
   */
  private bodyT(ray: THREE.Ray, r: number): number {
    const ch = this.character;
    const U = this.unit;
    const v = new THREE.Vector3();
    let t = Infinity;
    if (ch?.vrm && this.charShown)
      for (const b of ['head', 'neck', 'chest', 'spine', 'hips', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand', 'leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg', 'leftFoot', 'rightFoot']) {
        const n = ch.vrm.humanoid.getRawBoneNode(b as never);
        if (!n || ray.distanceSqToPoint(n.getWorldPosition(v)) >= (U * r) ** 2) continue;
        t = Math.min(t, v.sub(ray.origin).dot(ray.direction) - U * r);
      }
    return t;
  }
  onTap(ray: THREE.Ray): boolean {
    const ch = this.character;
    const bodyT = this.bodyT(ray, 0.12);
    // PR #7 review item 4: a butterfly hidden BEHIND the body cannot take the tap (nearest visible first)
    if (this.garden?.onTap(ray, bodyT)) return true;
    if (bodyT === Infinity) return false;
    ch!.react('Greeting');
    return true;
  }
  startPerformance(): void {
    if (this.perceptualTest !== 'F') this.leaveTest();
    this.switchHero('dance');
    this.perf = { t: 0, done: false };
    this.perfState = performanceState(0);
    this.build();
    // identical start state whatever played before (build() may have begun a cross-fade): replay = same
    this.character?.seek(0);
  }
  stopPerformance(): void {
    if (!this.perf) return;
    this.perf = null;
    this.perfState = null;
    this.perfSphere.visible = false;
    this.perfLight.intensity = 0;
    this.applyYaw();
    this.charHolder.position.set(0, this.pedH, 0);
  }
  /** jump the performance clock (tests / evidence); applies the state immediately */
  setPerformanceTime(t: number): void {
    if (!this.perf) this.startPerformance();
    this.perf!.t = Math.min(PERFORMANCE_DURATION, Math.max(0, t));
    this.stepPerformance(0);
    // the performance and the motion clock start together → after a jump they agree again, and the
    // pose is the scripted one at t (not the start of a cross-fade from the previous motion)
    this.character?.seek(this.perf!.t);
    this.character?.update(0);
    this.updateBlobs();
  }
  private stepPerformance(dt: number): void {
    const p = this.perf!;
    p.t = Math.min(PERFORMANCE_DURATION, p.t + dt);
    const st = performanceState(p.t);
    this.perfState = st;
    const ch = this.character!;
    if (ch.motion !== st.motion) ch.setMotion(st.motion);
    const U = this.unit;
    this.applyYaw();
    this.charHolder.position.set(st.root[0] * U, this.pedH, st.root[2] * U);
    if (st.sphere) {
      this.perfSphere.visible = true;
      this.perfSphere.scale.setScalar(U * PERF_SPHERE_RADIUS);
      this.perfSphere.position.set(st.sphere[0] * U, st.sphere[1] * U + this.pedH, st.sphere[2] * U);
      this.perfLight.position.copy(this.perfSphere.position);
      this.perfLight.intensity = U * U * 25;
    } else {
      this.perfSphere.visible = false;
      this.perfLight.intensity = 0;
    }
    if (p.t >= PERFORMANCE_DURATION) p.done = true;
  }
  get performanceSphereWorld(): Vec3 | null {
    if (!this.perfSphere.visible) return null;
    const v = this.perfSphere.getWorldPosition(new THREE.Vector3());
    return [v.x, v.y, v.z];
  }

  /**
   * Controlled perceptual tests (WP-06). Fixed for every preset: character, start position and pose
   * clock, stage (rings), lighting, reflection (off), contact shadows (on), backdrop geometry, eye,
   * world scale and hinge (untouched here). Only the declared variable changes.
   */
  applyPerceptualTest(id: PerceptualTest): void {
    this.stopPerformance();
    if (this.gardenOn) this.setGarden(false); // controlled tests keep their own fixed conditions
    this.perceptualTest = id;
    this.syncGarden(); // no decor in a controlled test
    const dance = id !== 'A' && id !== 'B';
    this.stageStyle = 'rings';
    this.applyStageStyle();
    this.shadowsOn = true;
    this.reflectionOverride = false;
    this.charMotion = 'Dance: Groove';
    this.hero = dance ? 'dance' : 'static';
    if (id === 'E' || id === 'F') {
      this.backdrop = 'hybrid';
      this.dotsHidden = false;
      this.depthRefsOn = true;
      this.refOptions = { ...REF_PRESETS.C };
      this.refLayout = 'spread';
      if (this.lastLayout) this.buildRefs({ layout: this.lastLayout });
    } else {
      this.backdrop = 'world';
      this.dotsHidden = id === 'A' || id === 'C';
      this.depthRefsOn = false;
    }
    this.applyBackdrop();
    if (id === 'F') this.startPerformance();
    else {
      this.build();
      this.character?.seek(0); // same pose clock and no cross-fade, whatever test ran before
    }
  }
  /** every condition the controlled tests must hold equal (tests / report) */
  perceptualSnapshot(): Record<string, unknown> {
    const r = (v: THREE.Vector3) => [+v.x.toFixed(6), +v.y.toFixed(6), +v.z.toFixed(6)];
    return {
      character: this.character?.info?.name ?? null,
      charRoot: r(this.charHolder.position), charYaw: +this.charHolder.rotation.y.toFixed(6), charScale: +(this.character?.root.scale.x ?? 0).toFixed(6),
      stage: r(this.stage.position), stageStyle: this.stageStyle, shadows: this.shadowsOn, reflection: this.reflectOn,
      lights: [this.key, this.fill, this.rim].map((l) => [l.intensity, ...r(l.position)]),
      refsVisible: this.refs.visible, refPreset: this.refPreset, refLayout: this.refLayout,
      unit: +this.unit.toFixed(6),
    };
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
