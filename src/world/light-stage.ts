/**
 * Upgrade U2 — 光之舞台: a bright violet room whose back wall IS the upper glass and whose floor IS the lower glass,
 * with light along the crease and one ring around the character.
 *
 * The pictures of wall and floor lie on the glass itself, so they are right from every angle, for both eyes and with any
 * calibration; only the character needs the viewer's position. On one upright screen the same room stands behind it.
 */
import * as THREE from 'three';
import type { SpatialLayout } from '../core/geometry/layout';
import type { Vec3 } from '../core/math/vec3';

/** four corners, and for each: metres sideways from the character, metres from the crease */
export interface LightQuad { p: Vec3[]; c: [number, number][] }

const len = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** a → b runs along the crease, c is the corner away from it on a's side */
function quad(a: Vec3, b: Vec3, c: Vec3, x0: number): LightQuad {
  const t = len(a, c);
  return {
    p: [a, b, [b[0] + c[0] - a[0], b[1] + c[1] - a[1], b[2] + c[2] - a[2]], c],
    c: [[a[0] - x0, 0], [b[0] - x0, 0], [b[0] - x0, t], [c[0] - x0, t]],
  };
}

export function lightStageQuads(L: SpatialLayout, U: number): { wall: LightQuad; floor: LightQuad; ringT: number; ringR: number } {
  const A = L.stageAnchor;
  if (L.dual) {
    const { upper: up, lower: lo } = L.dual;
    const far: Vec3 = [lo.pb[0] + lo.pc[0] - lo.pa[0], lo.pb[1] + lo.pc[1] - lo.pa[1], lo.pb[2] + lo.pc[2] - lo.pa[2]];
    const ringT = Math.abs(A[2] - lo.pc[2]);
    const depth = len(lo.pa, lo.pc);
    // the ring stays on the lower glass: never cut by the crease or by the near edge
    return { wall: quad(up.pa, up.pb, up.pc, A[0]), floor: quad(lo.pc, far, lo.pa, A[0]), ringT, ringR: Math.min(U * 0.42, ringT * 0.94, (depth - ringT) * 0.94) };
  }
  const back = A[2] - U * 0.9, x = U * 7;
  const l: Vec3 = [A[0] - x, A[1], back], r: Vec3 = [A[0] + x, A[1], back];
  return {
    wall: quad(l, r, [l[0], A[1] + L.viewportM.h + U * 7, back], A[0]),
    floor: quad(l, r, [l[0], A[1], L.defaultEye[2] * 0.95], A[0]), // on to the viewer: it fills the lower edge of the window
    ringT: U * 0.9,
    ringR: U * 0.42,
  };
}

const vert = /* glsl */ `
attribute vec3 aSurf; // metres sideways, metres from the crease, 1 = floor
varying vec3 vS;
void main(){ vS = aSurf; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const frag = /* glsl */ `
uniform float uU, uRingT, uRingR, uPitch;
varying vec3 vS;
float noise(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 p = vS.xy / uU;
  float side = exp(-p.x * p.x * 0.55);
  float crease = exp(-p.y * 2.6);
  // light rises from the crease; a wide glow behind the character and around its feet
  float c = (p.y - (vS.z > 0.5 ? uRingT / uU : 0.55)) * 1.15;
  float glow = exp(-(p.x * p.x * 0.9 + c * c));
  float g = clamp(crease * (0.35 + 0.5 * side) + glow * 0.42, 0.0, 1.0);
  vec3 col = mix(vec3(0.085, 0.065, 0.25), vec3(0.45, 0.35, 0.93), g);
  col += vec3(0.42, 0.38, 0.32) * exp(-p.y * 22.0) * (0.35 + 0.65 * side);
  // dots: one grid on both surfaces, counted from the character's centreline and from the crease
  vec2 q = vS.xy / uPitch + vec2(0.0, 0.5);
  float d = length(fract(q + 0.5) - 0.5);
  float aa = max(fwidth(q.x), fwidth(q.y));
  float dot0 = (1.0 - smoothstep(0.15 - aa * 0.5, 0.15 + aa, d)) * clamp(1.6 - aa * 2.0, 0.0, 1.0);
  col = mix(col, vec3(0.86, 0.84, 1.0), dot0 * (0.32 + 0.5 * g));
  if (vS.z > 0.5) {
    float r = abs(length(vS.xy - vec2(0.0, uRingT)) - uRingR);
    float w = max(uU * 0.008, fwidth(r));
    col += vec3(0.5, 0.45, 0.6) * exp(-r / (uU * 0.045)) * 0.6;
    col = mix(col, vec3(1.0), 1.0 - smoothstep(w * 0.6, w * 1.6, r));
  }
  gl_FragColor = vec4(col + (noise(gl_FragCoord.xy) - 0.5) / 255.0, 1.0); // no colour bands
}`;

export class LightStage {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(24), 3));
    g.setAttribute('aSurf', new THREE.Float32BufferAttribute(new Float32Array(24), 3));
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    // the background of everything: drawn first, hides nothing (an arm may reach through the wall's plane)
    const m = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, side: THREE.DoubleSide, depthTest: false, depthWrite: false, uniforms: { uU: { value: 1 }, uRingT: { value: 0 }, uRingR: { value: 0 }, uPitch: { value: 0.0048 } } });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'light-stage';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    this.mesh.visible = false;
  }

  /** in place: follows a live hinge without a new geometry or shader */
  relayout(L: SpatialLayout, U: number): void {
    const { wall, floor, ringT, ringR } = lightStageQuads(L, U);
    const pos = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const surf = this.mesh.geometry.getAttribute('aSurf') as THREE.BufferAttribute;
    [wall, floor].forEach((q, k) => q.p.forEach((p, i) => {
      pos.setXYZ(k * 4 + i, p[0], p[1], p[2]);
      surf.setXYZ(k * 4 + i, q.c[i][0], q.c[i][1], k);
    }));
    pos.needsUpdate = surf.needsUpdate = true;
    const u = this.mesh.material.uniforms;
    u.uU.value = U;
    u.uRingT.value = ringT;
    u.uRingR.value = ringR;
    u.uPitch.value = L.dual ? 0.0048 : Math.max(0.0048, U * 0.07);
  }
}
