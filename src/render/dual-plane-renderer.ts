/**
 * Dual-Plane Renderer — ONE WebGL canvas, one scene, N off-axis cameras (one per physical
 * display segment) rendered into scissored viewports. All cameras share the same world and
 * the same eye; only their screen planes differ.
 */
import * as THREE from 'three';
import type { SpatialLayout } from '../core/geometry/layout';
import type { Vec3 } from '../core/math/vec3';
import { OffAxisCamera } from './off-axis-camera';

export interface RenderHooks {
  /** optional pass before the main scene, per plane (e.g. planar floor reflection) */
  prePass?: (renderer: THREE.WebGLRenderer, camera: OffAxisCamera, planeId: string) => void;
}

export class DualPlaneRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly cameras = new Map<string, OffAxisCamera>();
  contextLost = false;
  contextLossCount = 0;
  pixelRatio = 1;
  near = 0.003;
  far = 30;
  /** per-plane near override (verification fault injection only) */
  nearOverride = new Map<string, number>();
  private onLost: () => void = () => {};
  private onRestored: () => void = () => {};

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // rendered once per frame, not per plane
    this.renderer.autoClear = false;
    this.renderer.localClippingEnabled = true; // per-material clip planes (floor pool stays on the lower display)
    this.canvas = this.renderer.domElement;
    this.canvas.id = 'spatial-canvas';
    container.appendChild(this.canvas);
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); // allow restoration
      this.contextLost = true;
      this.contextLossCount++;
      this.onLost();
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.onRestored();
    });
  }

  onContextEvents(lost: () => void, restored: () => void): void {
    this.onLost = lost;
    this.onRestored = restored;
  }

  resize(w: number, h: number, pixelRatio: number): void {
    this.pixelRatio = pixelRatio;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
  }

  get drawingBufferSize(): { w: number; h: number } {
    return { w: this.canvas.width, h: this.canvas.height };
  }

  render(scene: THREE.Scene, layout: SpatialLayout, eye: Vec3, viewportH: number, hooks: RenderHooks = {}): void {
    if (this.contextLost) return;
    const r = this.renderer;
    r.setScissorTest(false);
    r.setClearColor(0x000000, 1);
    r.clear(true, true, true);
    r.shadowMap.needsUpdate = r.shadowMap.enabled;
    r.setScissorTest(true);
    for (const p of layout.planes) {
      let cam = this.cameras.get(p.id);
      if (!cam) {
        cam = new OffAxisCamera();
        this.cameras.set(p.id, cam);
      }
      cam.apply(p.plane, eye, this.nearOverride.get(p.id) ?? this.near, this.far);
      const glY = viewportH - (p.rect.y + p.rect.h);
      r.setViewport(p.rect.x, glY, p.rect.w, p.rect.h);
      r.setScissor(p.rect.x, glY, p.rect.w, p.rect.h);
      r.clear(true, true, false);
      hooks.prePass?.(r, cam, p.id);
      r.render(scene, cam);
      r.shadowMap.needsUpdate = false;
    }
    r.setScissorTest(false);
  }

  /** Debug/test helper: force a context loss through the standard extension. */
  simulateContextLoss(restoreAfterMs = 800): boolean {
    const ext = this.renderer.getContext().getExtension('WEBGL_lose_context');
    if (!ext) return false;
    ext.loseContext();
    setTimeout(() => ext.restoreContext(), restoreAfterMs);
    return true;
  }

  dispose(): void {
    this.renderer.dispose();
  }
}
