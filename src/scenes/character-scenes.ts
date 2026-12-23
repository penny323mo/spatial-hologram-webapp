/**
 * SCENE 02 — Holographic Dancer and SCENE 03 — Spatial Companion.
 * Both share the Stage + Character systems; they differ only in motion/interaction policy.
 * The character's WORLD position is fixed on the stage — it never moves with the viewer.
 */
import * as THREE from 'three';
import { Character } from '../character/character';
import type { ProceduralMotion } from '../character/procedural-motion';
import type { QualitySettings } from '../perf/adaptive-performance';
import type { OffAxisCamera } from '../render/off-axis-camera';
import { Stage } from './stage';
import type { SceneContext, SpatialScene } from './scene-types';

abstract class CharacterSceneBase implements SpatialScene {
  abstract readonly id: 'dancer' | 'companion';
  abstract readonly title: string;
  readonly root = new THREE.Group();
  readonly stage: Stage;
  private hitHelper = new THREE.Box3();
  private loadToken = 0;

  constructor(public readonly character: Character) {
    this.stage = new Stage(this.root);
    this.stage.reflectables.push(character.root);
  }

  /** the character is SHARED with the show stage: only the active scene may place or size it (a relayout reaches every
   *  scene — a hidden one used to leave the show's character 7.6 % too large, review 2026-12-22 V03) */
  private isActive = false;

  activate(): void {
    this.isActive = true;
    this.character.setStatic(false); // static pose belongs to the Reference Stage only
    this.stage.group.add(this.character.root);
  }
  deactivate(): void {
    this.isActive = false;
    this.stage.group.remove(this.character.root);
  }

  motions(): string[] {
    return this.character.motions();
  }
  currentMotion(): string {
    return this.character.motion;
  }
  setMotion(name: string): void {
    this.character.setMotion(name);
  }
  setQuality(q: QualitySettings): void {
    this.stage.setQuality(q);
  }

  relayout(ctx: SceneContext): void {
    this.stage.relayout(ctx);
    if (!this.isActive) return;
    this.character.setHeight(ctx.unit * 0.82);
    this.character.root.position.set(0, 0, 0);
    void this.loadToken;
  }

  update(dt: number, t: number, ctx: SceneContext): void {
    this.stage.update(dt, t);
    this.character.setLookTarget(new THREE.Vector3(...ctx.eye));
    this.character.update(dt);
  }

  prePass(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: OffAxisCamera, planeId: string): void {
    if (planeId === 'upper') return; // the upper display looks over the floor horizon; skip to save a pass
    this.stage.reflectPass(renderer, scene, camera);
  }

  onTap(ray: THREE.Ray): boolean {
    if (!this.character.loaded) return false;
    this.hitHelper.setFromObject(this.character.root);
    if (!ray.intersectsBox(this.hitHelper)) return false;
    this.reactToTap();
    return true;
  }
  protected abstract reactToTap(): void;
}

export class DancerScene extends CharacterSceneBase {
  readonly id = 'dancer' as const;
  readonly title = 'Holographic Dancer';
  activate(): void {
    super.activate();
    this.character.headFollow = 0;
    if (!this.character.motion.startsWith('Dance') && !this.character.motion.startsWith('Clip')) this.character.setMotion('Dance: Groove');
  }
  protected reactToTap(): void {
    const order: ProceduralMotion[] = ['Dance: Groove', 'Dance: Wave Arms', 'Dance: Step Spin'];
    const i = order.indexOf(this.character.motion as ProceduralMotion);
    this.character.setMotion(order[(i + 1) % order.length]);
  }
}

export class CompanionScene extends CharacterSceneBase {
  readonly id = 'companion' as const;
  readonly title = 'Spatial Companion';
  private taps = 0;
  activate(): void {
    super.activate();
    this.character.headFollow = 1;
    if (this.character.vrm) this.character.setMotion('Idle');
  }
  deactivate(): void {
    super.deactivate();
    this.character.headFollow = 0;
  }
  motions(): string[] {
    return this.character.vrm ? ['Idle', 'Greeting'] : super.motions();
  }
  protected reactToTap(): void {
    this.taps++;
    this.character.react(this.taps % 3 === 0 ? 'Dance: Wave Arms' : 'Greeting');
  }
}
