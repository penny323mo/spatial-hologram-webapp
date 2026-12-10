/**
 * Lighting & Effects Engine — the shared holographic stage: shader floor with planar
 * reflection, contact shadow, neon ring, volumetric-looking beams, floating particles.
 * Everything is authored relative to `unit` so it scales with the physical display.
 */
import * as THREE from 'three';
import type { QualitySettings } from '../perf/adaptive-performance';
import type { OffAxisCamera } from '../render/off-axis-camera';
import type { SceneContext } from './scene-types';

const floorVert = /* glsl */ `
varying vec2 vXZ;
varying vec3 vWorld;
void main(){
  vec4 w = modelMatrix * vec4(position,1.0);
  vWorld = w.xyz;
  vXZ = position.xy;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const floorFrag = /* glsl */ `
uniform float uR;      // stage radius
uniform float uTime;
uniform float uReflect; // 0..1 how much reflection shows through the stage disc
uniform vec3 uA; uniform vec3 uB;
varying vec2 vXZ;
void main(){
  float r = length(vXZ);
  float n = r / uR;
  // outer ground: dark, faint grid in physical metres, fades with distance
  float cell = uR * 0.25;
  vec2 g = abs(fract(vXZ / cell - 0.5) - 0.5) / fwidth(vXZ / cell);
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  float fade = exp(-max(n - 1.0, 0.0) * 0.55);
  vec3 ground = vec3(0.012, 0.016, 0.03) + uA * line * 0.22 * fade;
  // stage disc
  float ring = smoothstep(0.015, 0.0, abs(n - 0.96)) ;
  float ring2 = smoothstep(0.01, 0.0, abs(n - 0.72 - 0.02 * sin(uTime * 1.6)));
  float pulse = 0.5 + 0.5 * sin(uTime * 2.0 - n * 9.0);
  float ang = atan(vXZ.y, vXZ.x);
  float ticks = smoothstep(0.8, 1.0, sin(ang * 48.0)) * smoothstep(0.86, 0.9, n) * smoothstep(0.95, 0.91, n);
  vec3 stage = mix(vec3(0.02, 0.03, 0.06), vec3(0.03, 0.06, 0.10), 1.0 - n);
  stage += uA * (ring * 1.6 + ring2 * 0.7 + ticks * 0.6) + uB * pulse * 0.05 * (1.0 - n);
  float inside = smoothstep(1.02, 0.98, n);
  vec3 col = mix(ground, stage, inside);
  float alpha = mix(1.0, 1.0 - uReflect, inside * (1.0 - ring));
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

function radialTexture(inner: string, outer: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, inner);
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Stage {
  readonly group = new THREE.Group();
  readonly floor: THREE.Mesh<THREE.CircleGeometry, THREE.ShaderMaterial>;
  readonly blob: THREE.Mesh;
  readonly shadowCatcher: THREE.Mesh;
  readonly key: THREE.DirectionalLight;
  private particles: THREE.Points;
  private particleSpeed: Float32Array;
  private beams: THREE.Mesh[] = [];
  private rims: THREE.PointLight[] = [];
  private unit = 0.08;
  private quality!: QualitySettings;
  /** objects whose mirror image appears in the floor */
  readonly reflectables: THREE.Object3D[] = [];
  private reflectHidden: THREE.Object3D[] = [];

  constructor(parent: THREE.Object3D) {
    const floorMat = new THREE.ShaderMaterial({
      vertexShader: floorVert,
      fragmentShader: floorFrag,
      transparent: true,
      depthWrite: true,
      uniforms: {
        uR: { value: 0.05 },
        uTime: { value: 0 },
        uReflect: { value: 0.45 },
        uA: { value: new THREE.Color(0x35e0ff) },
        uB: { value: new THREE.Color(0xb46bff) },
      },
    });
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(1, 96), floorMat);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.renderOrder = -1;
    this.group.add(this.floor);

    this.blob = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: radialTexture('rgba(0,0,0,0.85)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }),
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.renderOrder = 1;
    this.group.add(this.blob);

    this.shadowCatcher = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.ShadowMaterial({ opacity: 0.55 }));
    this.shadowCatcher.rotation.x = -Math.PI / 2;
    this.shadowCatcher.receiveShadow = true;
    this.shadowCatcher.renderOrder = 2;
    this.group.add(this.shadowCatcher);

    this.group.add(new THREE.HemisphereLight(0x9fd8ff, 0x140a24, 0.9));
    this.key = new THREE.DirectionalLight(0xffffff, 2.2);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.bias = -0.0004;
    this.group.add(this.key, this.key.target);
    for (const c of [0x35e0ff, 0xd16bff]) {
      const l = new THREE.PointLight(c, 0.0, 0, 2);
      this.rims.push(l);
      this.group.add(l);
    }

    const beamMat = new THREE.MeshBasicMaterial({
      map: radialTexture('rgba(120,220,255,0.35)', 'rgba(120,220,255,0)'),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 24, 1, true), beamMat.clone());
      this.beams.push(b);
      this.group.add(b);
    }

    const N = 600;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.particleSpeed = new Float32Array(N);
    this.particles = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: 1,
        map: radialTexture('rgba(190,240,255,1)', 'rgba(120,200,255,0)'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
        fog: false,
      }),
    );
    this.particles.frustumCulled = false;
    this.group.add(this.particles);
    parent.add(this.group);
  }

  relayout(ctx: SceneContext): void {
    const u = (this.unit = ctx.unit);
    const a = ctx.layout.stageAnchor;
    this.group.position.set(a[0], a[1], a[2]);
    const R = u * 0.62;
    this.floor.scale.setScalar(u * 40);
    this.floor.material.uniforms.uR.value = R;
    this.blob.scale.set(u * 0.45, u * 0.32, 1);
    this.blob.position.y = u * 0.0015;
    this.shadowCatcher.scale.setScalar(R);
    this.shadowCatcher.position.y = u * 0.002;
    this.key.position.set(u * 0.6, u * 2.2, u * 1.4);
    const cam = this.key.shadow.camera;
    cam.left = cam.bottom = -u;
    cam.right = cam.top = u;
    cam.near = u * 0.5;
    cam.far = u * 5;
    cam.updateProjectionMatrix();
    this.rims[0].position.set(-u * 0.7, u * 0.9, -u * 0.4);
    this.rims[1].position.set(u * 0.7, u * 0.6, -u * 0.5);
    this.rims.forEach((l) => (l.intensity = u * u * 25));
    this.beams.forEach((b, i) => {
      const x = (i - 1) * u * 0.55;
      b.scale.set(u * 0.28, u * 2.2, u * 0.28);
      b.position.set(x, u * 1.1, -u * 0.35);
      b.rotation.z = (i - 1) * -0.18;
    });
    const pos = this.particles.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.random()) * R * 1.1;
      pos.setXYZ(i, Math.cos(ang) * rr, Math.random() * u * 1.6, Math.sin(ang) * rr);
      this.particleSpeed[i] = (0.04 + Math.random() * 0.08) * u;
    }
    pos.needsUpdate = true;
    (this.particles.material as THREE.PointsMaterial).size = u * 0.022;
  }

  setQuality(q: QualitySettings, renderer?: THREE.WebGLRenderer): void {
    this.quality = q;
    this.particles.visible = q.particles > 0;
    this.particles.geometry.setDrawRange(0, q.particles);
    const map = q.shadows === 'map';
    this.key.castShadow = map;
    this.shadowCatcher.visible = map;
    this.blob.visible = true;
    (this.blob.material as THREE.MeshBasicMaterial).opacity = map ? 0.55 : 1;
    if (renderer) renderer.shadowMap.enabled = map;
    this.floor.material.uniforms.uReflect.value = q.reflection ? 0.42 : 0.0;
  }

  /** place the contact shadow under an actor */
  followActor(localX: number, localZ: number): void {
    this.blob.position.x = localX;
    this.blob.position.z = localZ;
  }

  update(dt: number, t: number): void {
    this.floor.material.uniforms.uTime.value = t;
    this.beams.forEach((b, i) => {
      (b.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.25 * Math.sin(t * 1.3 + i * 2.1);
      b.rotation.z = (i - 1) * -0.18 + Math.sin(t * 0.5 + i) * 0.12;
    });
    if (this.particles.visible) {
      const pos = this.particles.geometry.getAttribute('position') as THREE.BufferAttribute;
      const top = this.unit * 1.6;
      for (let i = 0; i < this.quality.particles; i++) {
        let y = pos.getY(i) + this.particleSpeed[i] * dt;
        if (y > top) y = 0;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }
  }

  /**
   * Planar reflection about the floor (y = stage height) — rendered BEFORE the main pass into the
   * same viewport. The floor is then alpha-blended over it. Only meaningful for planes looking
   * down at the floor.
   */
  reflectPass(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: OffAxisCamera): void {
    if (!this.quality?.reflection || this.reflectables.length === 0) return;
    const shadowNeeds = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    this.reflectHidden.length = 0;
    for (const o of [this.floor, this.blob, this.shadowCatcher, this.particles, ...this.beams])
      if (o.visible) {
        o.visible = false;
        this.reflectHidden.push(o);
      }
    const y0 = this.group.position.y;
    const saved = scene.matrixAutoUpdate;
    scene.matrixAutoUpdate = false;
    scene.matrix.makeTranslation(0, y0, 0).multiply(new THREE.Matrix4().makeScale(1, -1, 1)).multiply(new THREE.Matrix4().makeTranslation(0, -y0, 0));
    scene.updateMatrixWorld(true);
    renderer.render(scene, camera);
    scene.matrix.identity();
    scene.updateMatrixWorld(true);
    scene.matrixAutoUpdate = saved;
    this.reflectHidden.forEach((o) => (o.visible = true));
    renderer.shadowMap.needsUpdate = shadowNeeds;
  }
}
