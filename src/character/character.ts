/**
 * Character Animation Engine — loads VRM (preferred) or plain glTF/GLB characters, normalises
 * their size to the physical stage, and drives them with either:
 *   - procedural skeletal motions authored in code (original, no third-party mocap), or
 *   - the model's own embedded animation clips (imported GLB).
 * Interaction (look-at, reactions) is layered on top and never touches projection logic.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm';
import { FootPlanter, type LegBones } from './foot-planter';
import { blendPose, fadeShift, proceduralPose, PROCEDURAL_MOTIONS, type Pose, type ProceduralMotion } from './procedural-motion';

export interface CharacterInfo {
  name: string;
  author: string;
  license: string;
  kind: 'vrm' | 'gltf';
}

/** a model file can name other files: only its own data (blob:, data:) and this site's files are loaded — never another host */
export function modelAssetUrl(url: string, origin: string): string {
  if (/^(blob|data):/i.test(url)) return url;
  try {
    if (new URL(url, origin).origin === new URL(origin).origin) return url;
  } catch { /* not an address */ }
  return 'data:,'; // nothing is requested; the file is reported missing like in a damaged model
}

/**
 * 0..1 of a character file. `total` is the server's length: for a compressed answer it counts the compressed bytes while
 * `loaded` counts the unpacked ones (GitHub Pages: 157 %), so the known file size comes first. 1 is said by the caller,
 * when the character is really there.
 */
export function downloadProgress(loaded: number, total: number, bytes = 0): number {
  const full = bytes || total;
  return full > 0 ? Math.min(0.99, loaded / full) : 0;
}

export class Character {
  readonly root = new THREE.Group();
  vrm: VRM | null = null;
  gltfScene: THREE.Object3D | null = null;
  info: CharacterInfo | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private clips: THREE.AnimationClip[] = [];
  private action: THREE.AnimationAction | null = null;
  motion = 'Dance: Groove';
  playing = true;
  private nativeHeight = 1.6;
  private lookTarget = new THREE.Object3D();
  private blinkT = 0;
  private nextBlink = 2;
  private reaction: { name: ProceduralMotion; t: number } | null = null;
  headFollow = 0; // 0..1 how much the head turns towards the viewer
  /** resting smile (0..1, 'happy' expression floor) — Directive 05.1 presentation */
  smile = 0;
  /** Static Character Reference Mode: no blink, no eye/head follow, no time-based motion */
  staticMode = false;

  setStatic(on: boolean): void {
    this.staticMode = on;
    if (on) {
      this.headFollow = 0;
      this.reaction = null;
    }
    if (this.vrm?.lookAt) {
      this.vrm.lookAt.target = on || !this.gaze ? null : this.lookTarget;
      if (on) this.vrm.lookAt.reset(); // eyes straight ahead (no gaze following)
    }
  }
  private time = 0;
  /** cross-fade from the previous motion (Directive 04.2 WP-02: smooth transitions) */
  /** cross-fade source: a motion, or (fade interrupted by another choice) the frozen blended pose */
  private fade: { from: ProceduralMotion; fromPose: Pose | null; t: number; d: number; shift: ReturnType<typeof fadeShift> | null } | null = null;
  private lastPose: Pose | null = null;
  /** +1 for VRM1, -1 for VRM0 (mirrored normalized x / z axes) */
  private axisSign = 1;
  /** keep the lowest foot on the stage (no floor penetration / floating) */
  groundLock = true;
  private baseY = 0;
  private restFootY = 0;
  /** last ground-lock correction (model units, diagnostics / tests) */
  groundOffset = 0;

  /** restart the motion clock (replay; identical start state for controlled comparisons) */
  resetTime(): void {
    this.time = 0;
    this.fade = null;
    this.reaction = null;
  }
  /** jump the motion clock (performance seek): the current motion's pose at `time`, no cross-fade */
  seek(time: number): void {
    this.time = time;
    this.fade = null;
    this.planter.reset(); // the feet stand where the pose puts them, not where the previous motion left them
    this.reaction = null;
  }
  get transitioning(): boolean {
    return this.fade !== null;
  }
  get reacting(): boolean {
    return this.reaction !== null;
  }
  get motionTime(): number {
    return this.time;
  }

  constructor() {
    this.root.name = 'character';
    this.lookTarget.name = 'look-target';
  }

  get loaded(): boolean {
    return !!(this.vrm || this.gltfScene);
  }

  private loading: THREE.LoadingManager | null = null;
  /** stop the download in flight (its load() rejects); without one, or in a browser that cannot abort it, nothing happens */
  cancelLoad(): void {
    this.loading?.abort();
    this.loading = null;
  }
  /**
   * @param onProgress download progress (bytes loaded, total or 0 when the server sends no length)
   * @param stillWanted checked after the download: a superseded request releases its model and throws
   */
  async load(url: string, label?: string, onProgress?: (loaded: number, total: number) => void, stillWanted: () => boolean = () => true): Promise<CharacterInfo> {
    this.cancelLoad(); // one download at a time: a newer choice stops the older one
    const manager = (this.loading = new THREE.LoadingManager());
    manager.setURLModifier((u) => modelAssetUrl(u, location.origin));
    const loader = new GLTFLoader(manager);
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const gltf = await loader.loadAsync(url, (e) => onProgress?.(e.loaded, e.lengthComputable ? e.total : 0));
    if (!stillWanted()) {
      VRMUtils.deepDispose(gltf.scene);
      throw new Error('superseded');
    }
    this.unload(); // the previous model's geometries / materials / textures are released (one model in memory)
    const vrm = gltf.userData.vrm as VRM | undefined;
    let obj: THREE.Object3D;
    if (vrm) {
      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.combineSkeletons(gltf.scene);
      VRMUtils.rotateVRM0(vrm); // VRM0 faces -Z; VRM1 faces +Z (towards the viewer)
      // the normalized bones of a VRM0 model keep its -Z frame: x / z rotations (and hip x / z offsets)
      // are mirrored relative to VRM1 (same handling as the three-vrm mixamo example)
      this.axisSign = vrm.meta?.metaVersion === '0' ? -1 : 1;
      this.vrm = vrm;
      obj = vrm.scene;
      if (vrm.lookAt) {
        vrm.lookAt.target = this.staticMode ? null : this.lookTarget;
        if (this.staticMode) vrm.lookAt.reset();
      }
      const meta = vrm.meta as unknown as Record<string, unknown>;
      this.info = {
        kind: 'vrm',
        name: String(meta.name ?? meta.title ?? label ?? 'VRM'),
        author: Array.isArray(meta.authors) ? meta.authors.join(', ') : String(meta.author ?? 'unknown'),
        license: String(meta.licenseUrl ?? meta.licenseName ?? meta.otherLicenseUrl ?? 'see model'),
      };
    } else {
      obj = gltf.scene;
      this.gltfScene = obj;
      this.clips = gltf.animations;
      if (this.clips.length) this.mixer = new THREE.AnimationMixer(obj);
      this.info = { kind: 'gltf', name: label ?? 'glTF model', author: 'unknown', license: 'user-supplied' };
    }
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false; // skinned bounds are unreliable under procedural motion
      }
    });
    // measure natural height
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    this.nativeHeight = Math.max(0.1, box.max.y - box.min.y);
    obj.position.y -= box.min.y;
    this.baseY = obj.position.y;
    this.root.add(obj);
    this.restFootY = this.footY() ?? 0;
    this.legs = null;
    this.restSole = { left: this.soleY('left') ?? this.restFootY, right: this.soleY('right') ?? this.restFootY };
    this.planter.reset();
    const first = this.motions()[0];
    this.setMotion(this.motions().includes(this.motion) ? this.motion : first);
    return this.info;
  }

  unload(): void {
    if (this.vrm) {
      VRMUtils.deepDispose(this.vrm.scene);
      this.root.remove(this.vrm.scene);
    }
    if (this.gltfScene) {
      VRMUtils.deepDispose(this.gltfScene); // geometries, materials AND their textures
      this.root.remove(this.gltfScene);
    }
    this.mixer?.stopAllAction();
    this.vrm = null;
    this.gltfScene = null;
    this.mixer = null;
    this.clips = [];
    this.action = null;
  }

  /** scale so the character is `height` metres tall */
  setHeight(height: number): void {
    const k = height / this.nativeHeight;
    this.root.scale.setScalar(k);
    this.scalePhysics(k);
  }
  /** originals of the scale-dependent VRM settings (so repeated setHeight never compounds) */
  private physicsBase = new WeakMap<object, number[]>();
  /**
   * three-vrm spring bones add stiffness / gravity / hit radius in ABSOLUTE world metres, and MToon
   * 'worldCoordinates' outlines are absolute metres: on a miniature character (×0.04) they act ~25× too
   * strong (hair flies up, outlines turn into thick bands). Scale them with the model.
   */
  private scalePhysics(k: number): void {
    const vrm = this.vrm;
    if (!vrm) return;
    const base = (o: object, now: number[]) => {
      let b = this.physicsBase.get(o);
      if (!b) this.physicsBase.set(o, (b = now));
      return b;
    };
    const joints = (vrm.springBoneManager as unknown as { joints?: Set<{ settings: { stiffness: number; gravityPower: number; hitRadius: number } }> } | undefined)?.joints;
    if (joints) {
      for (const j of joints) {
        const b = base(j.settings, [j.settings.stiffness, j.settings.gravityPower, j.settings.hitRadius]);
        j.settings.stiffness = b[0] * k;
        j.settings.gravityPower = b[1] * k;
        j.settings.hitRadius = b[2] * k;
      }
      // collider sphere / capsule radii are absolute metres too (offsets and capsule tails are local and
      // scale with the bones): unscaled, a 1.6 m model's head collider pushes the miniature hair outwards
      const colliders = (vrm.springBoneManager as unknown as { colliders?: Set<{ shape: { radius?: number } }> } | undefined)?.colliders;
      for (const c of colliders ?? []) {
        if (typeof c.shape.radius !== 'number') continue;
        c.shape.radius = base(c.shape, [c.shape.radius])[0] * k;
      }
      vrm.springBoneManager?.reset();
    }
    vrm.scene.traverse((o) => {
      const ms = (o as THREE.Mesh).material;
      for (const m of Array.isArray(ms) ? ms : ms ? [ms] : []) {
        const mt = m as unknown as { isMToonMaterial?: boolean; outlineWidthMode?: string; outlineWidthFactor: number };
        if (!mt.isMToonMaterial || mt.outlineWidthMode !== 'worldCoordinates') continue;
        mt.outlineWidthFactor = base(m, [mt.outlineWidthFactor])[0] * k;
      }
    });
  }

  motions(): string[] {
    if (this.vrm) return [...PROCEDURAL_MOTIONS];
    if (this.clips.length) return this.clips.map((c) => `Clip: ${c.name || 'untitled'}`);
    return [];
  }

  setMotion(name: string): void {
    if (this.vrm && name !== this.motion && (PROCEDURAL_MOTIONS as readonly string[]).includes(this.motion) && (PROCEDURAL_MOTIONS as readonly string[]).includes(name))
      this.fade = this.playing
        ? // fade from the pose ON SCREEN (PR #7 review: playMotion resets the clock first, so the old motion
          // re-evaluated at t = 0 was a different pose → a one-frame jump of up to 2.3 rad)
          { from: this.motion as ProceduralMotion, fromPose: this.lastPose, t: 0, d: 0.45, shift: null }
        : null; // paused: show the chosen motion's pose at once (a fade could never advance)
    this.motion = name;
    if (this.mixer && name.startsWith('Clip: ')) {
      const clip = this.clips.find((c) => `Clip: ${c.name || 'untitled'}` === name);
      if (clip) {
        this.action?.fadeOut(0.3);
        this.action = this.mixer.clipAction(clip).reset().fadeIn(0.3).play();
      }
    }
  }

  react(name: ProceduralMotion = 'Greeting'): void {
    if (this.vrm) this.reaction = { name, t: 0 };
  }

  /** Directive 06 眼神跟隨 off: the eyes look straight ahead (no gaze following); on: they follow the target */
  private gaze = true;
  setGazeFollow(on: boolean): void {
    if (on === this.gaze) return;
    this.gaze = on;
    if (!this.vrm?.lookAt) return;
    this.vrm.lookAt.target = on && !this.staticMode ? this.lookTarget : null;
    if (!on) this.vrm.lookAt.reset();
  }
  setLookTarget(world: THREE.Vector3): void {
    this.lookTarget.position.copy(world);
    this.lookTarget.updateMatrixWorld();
  }

  update(dt: number): void {
    if (!this.loaded) return;
    const step = this.playing && !this.staticMode ? dt : 0;
    this.time += step;
    if (this.mixer) this.mixer.update(step);
    const vrm = this.vrm;
    if (!vrm) return;
    const h = vrm.humanoid;
    let motion = this.motion as ProceduralMotion;
    let weight = 1;
    if (this.reaction) {
      this.reaction.t += dt;
      motion = this.reaction.name;
      const d = 2.4;
      weight = Math.min(1, this.reaction.t / 0.25, (d - this.reaction.t) / 0.4);
      if (this.reaction.t >= d) this.reaction = null;
    }
    let pose = proceduralPose(motion, this.time, this.reaction?.t ?? 0);
    if (this.fade && !this.reaction) {
      // the cross-fade advances whenever playback runs — also into the static pose (whose clock is frozen)
      this.fade.t += this.playing ? dt : 0;
      const w = Math.min(1, this.fade.t / this.fade.d);
      const e = w * w * (3 - 2 * w); // smoothstep
      const from = this.fade.fromPose ?? proceduralPose(this.fade.from, this.time);
      this.fade.shift ??= fadeShift(from, pose);
      pose = blendPose(from, pose, e, this.fade.shift);
      if (w >= 1) this.fade = null;
    }
    // the pose actually shown (a reaction is scaled by its weight below)
    this.lastPose = weight < 1 ? { ...pose, rot: Object.fromEntries(Object.entries(pose.rot).map(([k, r]) => [k, [r![0] * weight, r![1] * weight, r![2] * weight]])) } : pose;
    // reset then apply
    for (const bone of Object.keys(pose.rot) as VRMHumanBoneName[]) {
      const node = h.getNormalizedBoneNode(bone);
      if (!node) continue;
      const [x, y, z] = pose.rot[bone]!;
      const k = this.axisSign;
      node.rotation.set(x * weight * k, y * weight, z * weight * k);
    }
    const hips = h.getNormalizedBoneNode('hips');
    if (hips) {
      const rest = h.normalizedRestPose.hips?.position ?? [0, 0, 0];
      hips.position.set(rest[0] + pose.hips[0] * this.axisSign, rest[1] + pose.hips[1], rest[2] + pose.hips[2] * this.axisSign);
    }
    // head follows viewer (companion) — applied on neck/head in normalized space
    if (this.headFollow > 0 && !this.staticMode) this.applyHeadFollow(dt);
    // expressions
    const em = vrm.expressionManager;
    if (em && this.staticMode) {
      em.setValue('blink', 0);
      em.setValue('happy', pose.happy);
    } else if (em) {
      this.blinkT += dt;
      let blink = 0;
      if (this.blinkT > this.nextBlink) {
        const k = (this.blinkT - this.nextBlink) / 0.15;
        blink = k < 1 ? Math.sin(k * Math.PI) : 0;
        if (k >= 1) {
          this.blinkT = 0;
          this.nextBlink = 1.8 + Math.random() * 3;
        }
      }
      em.setValue('blink', blink);
      em.setValue('happy', Math.max(this.smile, pose.happy * (this.reaction ? 1 : 0.6)));
    }
    vrm.update(dt);
    if (this.groundLock) this.applyGroundLock();
    this.plantFeet(dt);
  }

  // ---- Directive 06-S: foot planting (supporting foot fixed on the stage; legs follow by IK) ----
  readonly planter = new FootPlanter();
  private legs: Record<'left' | 'right', LegBones | null> | null = null;
  private restSole = { left: 0, right: 0 };
  /** one foot's sole (lowest of foot / toes) in the character root's frame */
  private soleY(side: 'left' | 'right'): number | null {
    const vrm = this.vrm;
    if (!vrm) return null;
    const v = new THREE.Vector3();
    let min = Infinity;
    for (const b of [`${side}Foot`, `${side}Toes`] as VRMHumanBoneName[]) {
      const n = vrm.humanoid.getRawBoneNode(b);
      if (!n) continue;
      n.getWorldPosition(v);
      this.root.worldToLocal(v);
      min = Math.min(min, v.y);
    }
    return Number.isFinite(min) ? min : null;
  }
  private plantFeet(dt: number): void {
    const vrm = this.vrm;
    if (!vrm || !this.planter.enabled) return;
    const h = vrm.humanoid;
    const leg = (s: 'left' | 'right'): LegBones | null => {
      const upper = h.getRawBoneNode(`${s}UpperLeg` as VRMHumanBoneName), lower = h.getRawBoneNode(`${s}LowerLeg` as VRMHumanBoneName), foot = h.getRawBoneNode(`${s}Foot` as VRMHumanBoneName);
      return upper && lower && foot ? { upper, lower, foot, toes: h.getRawBoneNode(`${s}Toes` as VRMHumanBoneName) } : null;
    };
    this.legs ??= { left: leg('left'), right: leg('right') };
    vrm.scene.updateMatrixWorld(true);
    const ws = vrm.scene.getWorldScale(new THREE.Vector3()).y;
    // root-local units are model metres scaled by the root: convert the sole height back to model metres
    const rs = this.root.getWorldScale(new THREE.Vector3()).y || 1;
    // knee pole: the feet's own forward (toes − ankle), else the root's +Z
    const fwd = new THREE.Vector3();
    for (const l of [this.legs.left, this.legs.right]) if (l?.toes) fwd.add(l.toes.getWorldPosition(new THREE.Vector3()).sub(l.foot.getWorldPosition(new THREE.Vector3())));
    fwd.setY(0);
    if (fwd.lengthSq() < 1e-12) fwd.set(0, 0, 1).applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion())).setY(0);
    fwd.normalize();
    this.planter.update(dt, this.legs, (s) => ((this.soleY(s) ?? 0) - this.restSole[s]) * (rs / ws), ws, fwd);
  }

  /** lowest foot-bone height in the character root's (unscaled) frame */
  private footY(): number | null {
    const vrm = this.vrm;
    if (!vrm) return null;
    vrm.scene.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    let min = Infinity;
    for (const b of ['leftFoot', 'rightFoot', 'leftToes', 'rightToes'] as VRMHumanBoneName[]) {
      const n = vrm.humanoid.getRawBoneNode(b);
      if (!n) continue;
      n.getWorldPosition(v);
      this.root.worldToLocal(v);
      min = Math.min(min, v.y);
    }
    return Number.isFinite(min) ? min : null;
  }

  /** shift the model so the lowest foot sits at its rest height (feet on the stage, never through it) */
  private applyGroundLock(): void {
    const vrm = this.vrm!;
    vrm.scene.position.y = this.baseY;
    const y = this.footY();
    if (y === null) return;
    this.groundOffset = this.restFootY - y;
    vrm.scene.position.y = this.baseY + this.groundOffset;
    vrm.scene.updateMatrixWorld(true);
  }

  // smoothed head-follow state: the eyes (VRM lookAt) move at once, head / neck follow with a lag
  private hfYaw = 0;
  private hfPitch = 0;
  private hfW = 0;
  /** 0..1: how much the viewer is inside the natural follow range (exposed for tests) */
  get followWeight(): number {
    return this.hfW;
  }
  private applyHeadFollow(dt: number): void {
    const vrm = this.vrm!;
    const head = vrm.humanoid.getRawBoneNode('head');
    if (!head) return;
    const headPos = new THREE.Vector3();
    head.getWorldPosition(headPos);
    const toEye = this.lookTarget.position.clone().sub(headPos);
    // into character-root local frame (includes the user's / animation yaw of the holder)
    const inv = new THREE.Quaternion();
    this.root.getWorldQuaternion(inv).invert();
    toEye.applyQuaternion(inv);
    const raw = Math.atan2(toEye.x, toEye.z);
    // natural range: full follow up to ~57°, fading out by ~92° (a viewer behind the character is not
    // followed: no head twist over the shoulder; the gaze returns forward)
    const a = Math.abs(raw);
    const inRange = a < 1.0 ? 1 : a > 1.6 ? 0 : 1 - (a - 1.0) / 0.6;
    const yaw = THREE.MathUtils.clamp(raw, -0.9, 0.9) * inRange;
    const pitch = THREE.MathUtils.clamp(Math.atan2(toEye.y, Math.hypot(toEye.x, toEye.z)), -0.5, 0.6) * inRange;
    const al = 1 - Math.exp(-Math.max(0, dt) / 0.22);
    this.hfYaw += (yaw - this.hfYaw) * al;
    this.hfPitch += (pitch - this.hfPitch) * al;
    this.hfW += (inRange - this.hfW) * al;
    // eyes: follow only inside the range (otherwise straight ahead)
    if (vrm.lookAt) {
      const want = inRange > 0.35 && this.gaze ? this.lookTarget : null;
      if (vrm.lookAt.target !== want) {
        vrm.lookAt.target = want;
        if (!want) vrm.lookAt.reset();
      }
    }
    const k = this.headFollow;
    const neck = vrm.humanoid.getNormalizedBoneNode('neck');
    const hd = vrm.humanoid.getNormalizedBoneNode('head');
    if (neck) {
      neck.rotation.y += this.hfYaw * 0.4 * k;
      neck.rotation.x += -this.hfPitch * 0.35 * k * this.axisSign;
    }
    if (hd) {
      hd.rotation.y += this.hfYaw * 0.5 * k;
      hd.rotation.x += -this.hfPitch * 0.45 * k * this.axisSign;
    }
  }

  dispose(): void {
    this.unload();
  }
}
