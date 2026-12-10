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
import { proceduralPose, PROCEDURAL_MOTIONS, type ProceduralMotion } from './procedural-motion';

export interface CharacterInfo {
  name: string;
  author: string;
  license: string;
  kind: 'vrm' | 'gltf';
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
  /** Static Character Reference Mode: no blink, no eye/head follow, no time-based motion */
  staticMode = false;

  setStatic(on: boolean): void {
    this.staticMode = on;
    if (on) {
      this.headFollow = 0;
      this.reaction = null;
    }
    if (this.vrm?.lookAt) {
      this.vrm.lookAt.target = on ? null : this.lookTarget;
      if (on) this.vrm.lookAt.reset(); // eyes straight ahead (no gaze following)
    }
  }
  private time = 0;

  constructor() {
    this.root.name = 'character';
    this.lookTarget.name = 'look-target';
  }

  get loaded(): boolean {
    return !!(this.vrm || this.gltfScene);
  }

  async load(url: string, label?: string): Promise<CharacterInfo> {
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const gltf = await loader.loadAsync(url);
    this.unload();
    const vrm = gltf.userData.vrm as VRM | undefined;
    let obj: THREE.Object3D;
    if (vrm) {
      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.combineSkeletons(gltf.scene);
      VRMUtils.rotateVRM0(vrm); // VRM0 faces -Z; VRM1 faces +Z (towards the viewer)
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
    this.root.add(obj);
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
      this.gltfScene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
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
    this.root.scale.setScalar(height / this.nativeHeight);
  }

  motions(): string[] {
    if (this.vrm) return [...PROCEDURAL_MOTIONS];
    if (this.clips.length) return this.clips.map((c) => `Clip: ${c.name || 'untitled'}`);
    return [];
  }

  setMotion(name: string): void {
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
    const pose = proceduralPose(motion, this.time, this.reaction?.t ?? 0);
    // reset then apply
    for (const bone of Object.keys(pose.rot) as VRMHumanBoneName[]) {
      const node = h.getNormalizedBoneNode(bone);
      if (!node) continue;
      const [x, y, z] = pose.rot[bone]!;
      node.rotation.set(x * weight, y * weight, z * weight);
    }
    const hips = h.getNormalizedBoneNode('hips');
    if (hips) {
      const rest = h.normalizedRestPose.hips?.position ?? [0, 0, 0];
      hips.position.set(rest[0] + pose.hips[0], rest[1] + pose.hips[1], rest[2] + pose.hips[2]);
    }
    // head follows viewer (companion) — applied on neck/head in normalized space
    if (this.headFollow > 0 && !this.staticMode) this.applyHeadFollow();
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
      em.setValue('happy', pose.happy * (this.reaction ? 1 : 0.6));
    }
    vrm.update(dt);
  }

  private applyHeadFollow(): void {
    const vrm = this.vrm!;
    const head = vrm.humanoid.getRawBoneNode('head');
    if (!head) return;
    const headPos = new THREE.Vector3();
    head.getWorldPosition(headPos);
    const toEye = this.lookTarget.position.clone().sub(headPos);
    // into character-root local frame
    const inv = new THREE.Quaternion();
    this.root.getWorldQuaternion(inv).invert();
    toEye.applyQuaternion(inv);
    const yaw = THREE.MathUtils.clamp(Math.atan2(toEye.x, toEye.z), -0.9, 0.9);
    const pitch = THREE.MathUtils.clamp(Math.atan2(toEye.y, Math.hypot(toEye.x, toEye.z)), -0.5, 0.6);
    const k = this.headFollow;
    const neck = vrm.humanoid.getNormalizedBoneNode('neck');
    const hd = vrm.humanoid.getNormalizedBoneNode('head');
    if (neck) {
      neck.rotation.y += yaw * 0.4 * k;
      neck.rotation.x += -pitch * 0.35 * k;
    }
    if (hd) {
      hd.rotation.y += yaw * 0.5 * k;
      hd.rotation.x += -pitch * 0.45 * k;
    }
  }

  dispose(): void {
    this.unload();
  }
}
