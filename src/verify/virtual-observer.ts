/**
 * WP-VIRTUAL-OBSERVER (Directive 02 §10–11) — synthetic physical-screen reconstruction.
 *
 *  A. GROUND TRUTH: the real 3-D proof object seen by a standard THREE.PerspectiveCamera placed at
 *     the observer eye (no Kooima, no app layout).
 *  B. PHYSICAL RECONSTRUCTION: the production renderer's ACTUAL output pixels (Kooima path) are cut
 *     per display and texture-mapped onto two physical screen quads whose corners are computed here
 *     from first principles (independent hand formula, not buildDualPlane), then viewed by the same
 *     observer camera.
 *
 * Silhouettes (object = white, everything else black) are compared inside the visible-screen mask.
 * Fault injection proves the validator detects mirrored / offset / mis-angled / mis-scaled /
 * swapped / single-plane / shifted / clipped renders. Monocular synthetic geometry only — NOT a
 * substitute for a human viewing a real iPhone Duo with two eyes.
 */
import * as THREE from 'three';
import type { App } from '../app';
import { cameraToWorld, computeLayout, worldToCamera, type SpatialLayout } from '../core/geometry/layout';
import { generalizedPerspective } from '../core/math/kooima';
import type { Vec3 } from '../core/math/vec3';
import type { ProofScene } from '../scenes/proof-scene';

export type Fault =
  | 'none' | 'mirror' | 'camera-offset' | 'wrong-angle' | 'wrong-scale' | 'swap-planes' | 'single-plane' | 'viewport-offset' | 'clipping'
  // pipeline faults (Reviewer A H2): the eye / fold come through the REAL production paths
  | 'pipeline-correct' | 'pipeline-centred-lens' | 'estimated-fold'
  // Directive 04 WP-09: camera side / lateral compensation faults (true lens on the viewer's LEFT)
  | 'wrong-side' | 'double-offset'
  // Directive 03 §9: tracking failures along a viewing path
  | 'no-tracking';

export interface ObserverOptions {
  /** extra hinge-angle error of the production render (sensitivity sweep), degrees */
  angleErrDeg?: number;
  /** extra eye-position error of the production render (sensitivity sweep), metres */
  eyeErr?: Vec3;
  /** production splits the planes this far from the true crease (Directive 04.2A WP-00 sensitivity), mm */
  foldOffsetMm?: number;
  /** colour mode (comparison video): real materials + current backdrop, wider observer FOV */
  colour?: boolean;
  /** observer FOV multiplier relative to the object-fitted FOV (colour mode) */
  fovScale?: number;
}

export interface ObserverCase {
  eye: Vec3;
  /** physical hinge angle of the simulated phone */
  angleDeg: number;
  fault?: Fault;
  size?: number;
  opts?: ObserverOptions;
}

export interface ObserverResult {
  case: ObserverCase;
  iou: number;
  gtPixels: number;
  recPixels: number;
  /** image-space errors (px at `size`) of silhouette top (head) and bottom (feet) and centroid */
  topErrPx: number;
  bottomErrPx: number;
  centroidErrPx: number;
  /** ground-truth object pixels OUTSIDE both screens (content that cannot be shown) */
  gtOutsideMask: number;
  /** observer field of view (deg) — converts pixel errors to visual angle */
  fovDeg: number;
  centroidErrDeg: number;
  images?: { gt: string; rec: string; diff: string; sideBySide: string };
  /** signed horizontal centroid offset REC − GT (px): the sign reveals a left/right reversal */
  centroidDxPx?: number;
  /** colour images (comparison video) */
  colourImages?: { gt: string; rec: string };
}

/** physical screen corners from first principles (independent of device-geometry.ts) */
function physicalScreens(L: SpatialLayout, angleDeg: number, mmPerPx: number, bendR: number, foldYcss: number, W: number, H: number) {
  const m = mmPerPx / 1000;
  const phi = ((180 - angleDeg) * Math.PI) / 180;
  const arc = (bendR / 1000) * phi / 2;
  // arc pixels approximated as plane continuation → each plane starts (c − a) from the corner
  const c = Math.max(0, (bendR / 1000) * Math.tan(phi / 2) - arc);
  const upperRows: [number, number] = [0, foldYcss]; // CSS y range (top → bottom)
  const lowerRows: [number, number] = [foldYcss, H];
  const hw = (W * m) / 2;
  const upperLen = (upperRows[1] - upperRows[0]) * m;
  const lowerLen = (lowerRows[1] - lowerRows[0]) * m;
  const u = new THREE.Vector3(0, Math.sin(phi), -Math.cos(phi));
  // corners (bl, br, tl, tr) as the viewer sees each display
  const ub = u.clone().multiplyScalar(c);
  const ut = u.clone().multiplyScalar(c + upperLen);
  const upper = [new THREE.Vector3(-hw, ub.y, ub.z), new THREE.Vector3(hw, ub.y, ub.z), new THREE.Vector3(-hw, ut.y, ut.z), new THREE.Vector3(hw, ut.y, ut.z)];
  const lower = [new THREE.Vector3(-hw, 0, c + lowerLen), new THREE.Vector3(hw, 0, c + lowerLen), new THREE.Vector3(-hw, 0, c), new THREE.Vector3(hw, 0, c)];
  void L;
  return { upper, lower, upperRows, lowerRows };
}

function quad(corners: THREE.Vector3[], tex: THREE.Texture): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  const [bl, br, tl, tr] = corners;
  g.setAttribute('position', new THREE.Float32BufferAttribute([bl, br, tr, tl].flatMap((v) => [v.x, v.y, v.z]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false }));
}

export class VirtualObserver {
  private white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private black = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
  constructor(private app: App) {}

  /**
   * Decorated consumer stage (Directive 05): the natural decor (meadow, lanterns, branch, flowers) is part of
   * the real scene. In the silhouette passes it is drawn BLACK but still writes depth — an occluder, not part
   * of the measured subject — so the subject's visible silhouette (incl. grass / branch in front of it) is
   * compared, and the "fits on the displays" check stays about the subject, not about scenery that
   * deliberately runs to the screen edges. Same treatment in the production and the ground-truth pass.
   * No decor (clean geometry stage) → nothing changes (scene.overrideMaterial = white, as before).
   */
  private paintDecor(proof: ProofScene): (() => void) | null {
    const decor = proof.garden?.root;
    if (!decor) return null;
    const saved: [THREE.Object3D, THREE.Material | THREE.Material[], boolean][] = [];
    proof.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.material) return;
      saved.push([o, m.material, o.visible]);
      let inDecor = false;
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === decor) { inDecor = true; break; }
      const transparent = ([] as THREE.Material[]).concat(m.material).some((x) => x.transparent);
      if (!m.isMesh || (inDecor && transparent)) o.visible = false; // soft shadow discs etc. do not occlude
      else m.material = inDecor ? this.black : this.white;
    });
    return () => saved.forEach(([o, mat, v]) => { (o as THREE.Mesh).material = mat; o.visible = v; });
  }

  /** Run one case. Leaves the app state as it found it. */
  run(c: ObserverCase, withImages = false): ObserverResult {
    const app = this.app;
    const size = c.size ?? 256;
    const r = app.renderer.renderer;
    const proof = app.scenes.proof as ProofScene;
    if (app.active.id !== 'proof') app.setScene('proof');
    const fault = c.fault ?? 'none';
    const cal: import('../calibration/calibration').Calibration = { ...app.physCal, displayMode: 'dual' };
    const W = app.viewport.w;
    const H = app.viewport.h;
    const base = { ...app.baseInput(), estimatedFoldY: H / 2 };
    const calTrue: import('../calibration/calibration').Calibration = { ...cal, foldYCss: H / 2 };
    // ---------------- production render (possibly faulty) ----------------
    let prodCal = calTrue;
    let prodEye: Vec3 = c.eye;
    let prodAngle = c.angleDeg;
    if (fault === 'wrong-angle') prodAngle = c.angleDeg + 20;
    if (fault === 'wrong-scale') prodCal = { ...calTrue, mmPerCssPx: calTrue.mmPerCssPx * 1.07 };
    if (fault === 'single-plane') prodCal = { ...calTrue, displayMode: 'single' };
    if (fault === 'mirror') prodEye = [-c.eye[0] + 2 * proof.proofPoints[0][0], c.eye[1], c.eye[2]];
    if (fault === 'camera-offset') prodEye = [c.eye[0] + 0.05, c.eye[1], c.eye[2]];
    // no tracking: production keeps rendering for its fixed default eye while the viewer moves
    if (fault === 'no-tracking') prodEye = computeLayout(calTrue, { ...base, hingeAngleDeg: c.angleDeg }).defaultEye;
    if (this.prodDelta) prodEye = [c.eye[0] + this.prodDelta[0], c.eye[1] + this.prodDelta[1], c.eye[2] + this.prodDelta[2]];
    if (c.opts?.angleErrDeg) prodAngle += c.opts.angleErrDeg;
    if (c.opts?.eyeErr) prodEye = [prodEye[0] + c.opts.eyeErr[0], prodEye[1] + c.opts.eyeErr[1], prodEye[2] + c.opts.eyeErr[2]];
    if (fault === 'wrong-side' || fault === 'double-offset') {
      // same lens-mount round trip with the TRUE lens on the viewer's LEFT; production either models
      // the RIGHT side or applies the lens offset a second time as a lateral correction
      const leftTrue = { ...calTrue, cameraSideWhenUp: 'left' as const, cameraPanelMode: 'upper' as const, cameraProfiles: { ...calTrue.cameraProfiles, inner: { ...calTrue.cameraProfiles.inner, mount: 'model' as const, xCorrectionMm: 0 } } };
      const eyeCam = worldToCamera(computeLayout(leftTrue, { ...base, hingeAngleDeg: c.angleDeg, cameraRole: 'inner' }), c.eye);
      const lensMm = (cal.mmPerCssPx * W) / 2 - cal.cameraEdgeInsetMm;
      const prodMountCal = fault === 'wrong-side'
        ? { ...leftTrue, cameraSideWhenUp: 'right' as const }
        : { ...leftTrue, cameraProfiles: { ...leftTrue.cameraProfiles, inner: { ...leftTrue.cameraProfiles.inner, xCorrectionMm: -lensMm } } };
      prodEye = cameraToWorld(computeLayout(prodMountCal, { ...base, hingeAngleDeg: c.angleDeg, cameraRole: 'inner' }), eyeCam);
    }
    if (fault === 'pipeline-correct' || fault === 'pipeline-centred-lens') {
      // LENS-MOUNT ROUND-TRIP (not the full eye pipeline: no estimator, no rotation/mirror, no fuseEye):
      // synthetic camera-space observation from the TRUE lens pose, converted back with the production
      // mount config. 'pipeline-correct' is an identity check; 'pipeline-centred-lens' is the real fault.
      const truthLayout = computeLayout(calTrue, { ...base, hingeAngleDeg: c.angleDeg });
      const eyeCam = worldToCamera(truthLayout, c.eye);
      const prodMountCal = fault === 'pipeline-centred-lens'
        ? { ...calTrue, cameraProfiles: { ...calTrue.cameraProfiles, inner: { ...calTrue.cameraProfiles.inner, mount: 'custom' as const, xMm: 0, yMm: calTrue.cameraFromFoldMm } } }
        : calTrue;
      prodEye = cameraToWorld(computeLayout(prodMountCal, { ...base, hingeAngleDeg: c.angleDeg }), eyeCam);
    }
    if (fault === 'estimated-fold') prodCal = { ...calTrue, foldYCss: null }; // production uses its fold ESTIMATE
    if (c.opts?.foldOffsetMm) prodCal = { ...prodCal, foldYCss: H / 2 + c.opts.foldOffsetMm / cal.mmPerCssPx };
    let L = computeLayout(prodCal, fault === 'estimated-fold' ? { ...base, estimatedFoldY: H / 2 - 30, hingeAngleDeg: prodAngle } : { ...base, hingeAngleDeg: prodAngle });
    if (fault === 'swap-planes' && L.planes.length === 2) L = { ...L, planes: [{ ...L.planes[0], rect: L.planes[1].rect }, { ...L.planes[1], rect: L.planes[0].rect }] };
    if (fault === 'viewport-offset') L = { ...L, planes: L.planes.map((p) => ({ ...p, rect: { ...p.rect, x: p.rect.x + 25 } })) };
    // clipping fault: clip content > 1.5 cm in front of the UPPER glass (with the stage at 28 % depth this
    // is most of the figure seen through the upper display — a coarse fault, Round-2 A)
    if (fault === 'clipping') {
      const up = L.planes.find((p) => p.id === 'upper');
      if (up) app.renderer.nearOverride.set('upper', generalizedPerspective(up.plane, prodEye, 0.003, 30).eyeDistance - 0.015);
    }
    // geometry of the proof object must follow the production layout's stage anchor? NO — the
    // world object is fixed in the TRUE world; production only differs in how it renders it.
    const trueLayout = computeLayout(calTrue, { ...base, hingeAngleDeg: c.angleDeg });
    proof.relayout({ layout: trueLayout, unit: app.ctx().unit, eye: c.eye, quality: app.perf.current });
    const colour = !!c.opts?.colour;
    if (!colour) proof.setMaskMode(true);
    const unpaint = colour ? null : this.paintDecor(proof);
    const savedOverride = app.scene.overrideMaterial;
    const savedBg = (app.scene.background as THREE.Color).getHex();
    app.scene.overrideMaterial = colour || unpaint ? null : this.white;
    (app.scene.background as THREE.Color).set(0x000000);
    app.renderer.render(app.scene, L, prodEye, H, colour && proof.prePass ? { prePass: (rr, cc, id) => proof.prePass(rr, app.scene, cc, id) } : undefined);
    const gl = r.getContext();
    const bw = gl.drawingBufferWidth;
    const bh = gl.drawingBufferHeight;
    const buf = new Uint8Array(bw * bh * 4);
    gl.readPixels(0, 0, bw, bh, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    app.renderer.nearOverride.clear();
    // ---------------- reconstruction (independent physical model) ----------------
    const phys = physicalScreens(trueLayout, c.angleDeg, calTrue.mmPerCssPx, calTrue.bendRadiusMm, H / 2, W, H);
    const pr = bw / W;
    const cut = (rows: [number, number]) => {
      const y0 = Math.round(rows[0] * pr);
      const y1 = Math.round(rows[1] * pr);
      const h = Math.max(1, y1 - y0);
      const data = new Uint8Array(bw * h * 4);
      // GL rows are bottom-up: CSS row y → GL row (bh − 1 − y)
      for (let j = 0; j < h; j++) {
        const glRow = bh - 1 - (y0 + (h - 1 - j));
        data.set(buf.subarray(glRow * bw * 4, (glRow + 1) * bw * 4), j * bw * 4);
      }
      const t = new THREE.DataTexture(data, bw, h, THREE.RGBAFormat);
      // the read-back pixels are already display-encoded (sRGB) — don't encode them twice
      if (c.opts?.colour) {
        t.colorSpace = THREE.SRGBColorSpace;
        // minified onto a small observer view: mipmaps so 1–2 px dots are averaged, not skipped
        t.generateMipmaps = true;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.magFilter = THREE.LinearFilter;
      }
      t.needsUpdate = true;
      return t;
    };
    const physScene = new THREE.Scene();
    physScene.background = new THREE.Color(0x000000);
    const tu = cut(phys.upperRows);
    const tl = cut(phys.lowerRows);
    // bevel strip across the inner corner: the real bent panel has pixels there (crease rows);
    // without it the model would leave a sub-millimetre notch between the two quads
    const bevelCorners = [phys.lower[2], phys.lower[3], phys.upper[0], phys.upper[1]];
    const bevel = quad(bevelCorners, tu);
    (bevel.geometry.getAttribute('uv') as THREE.BufferAttribute).set([0, 0, 1, 0, 1, 0.001, 0, 0.001]);
    physScene.add(quad(phys.upper, tu), quad(phys.lower, tl), bevel);
    const maskScene = new THREE.Scene();
    maskScene.background = new THREE.Color(0x000000);
    const solid = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    const mU = quad(phys.upper, tu);
    const mL = quad(phys.lower, tl);
    mU.material = solid;
    mL.material = solid;
    const mB = quad(bevelCorners, tu);
    mB.material = solid;
    maskScene.add(mU, mL, mB);
    // ---------------- observer camera ----------------
    // field of view fitted to the proof object (it fills ~70 % of the frame → pixel-level sensitivity)
    const s = proof.proofPoints[1];
    const objH = proof.proofPoints[2][1] - proof.proofPoints[0][1];
    const dist = Math.hypot(c.eye[0] - s[0], c.eye[1] - s[1], c.eye[2] - s[2]);
    const fov = Math.min(100, (2 * Math.atan((objH * 0.72 * (c.opts?.fovScale ?? 1)) / dist) * 180) / Math.PI);
    const cam = new THREE.PerspectiveCamera(fov, 1, 0.005, 10);
    cam.position.set(...c.eye);
    cam.lookAt(s[0], s[1], s[2]);
    cam.updateMatrixWorld();
    const rt = new THREE.WebGLRenderTarget(size, size);
    const read = (scene: THREE.Scene, override: THREE.Material | null = null) => {
      const o = scene.overrideMaterial;
      scene.overrideMaterial = override;
      r.setRenderTarget(rt);
      r.setScissorTest(false);
      r.setViewport(0, 0, size, size);
      r.setClearColor(0x000000, 1);
      r.clear(true, true, true);
      r.render(scene, cam);
      const px = new Uint8Array(size * size * 4);
      r.readRenderTargetPixels(rt, 0, 0, size, size, px);
      r.setRenderTarget(null);
      scene.overrideMaterial = o;
      return px;
    };
    const rec = read(physScene);
    const mask = read(maskScene);
    // colour GT: the whole real world (object + world-space dots), standard perspective
    if (colour) {
      const parent0 = proof.root.parent;
      const gtScene0 = new THREE.Scene();
      gtScene0.background = new THREE.Color(0x000000);
      gtScene0.add(proof.root);
      const gtc = read(gtScene0, null);
      parent0?.add(proof.root);
      app.scene.overrideMaterial = savedOverride;
      (app.scene.background as THREE.Color).set(savedBg);
      proof.relayout(app.ctx());
      [tu, tl].forEach((t) => t.dispose());
      rt.dispose();
      return { case: c, iou: NaN, gtPixels: 0, recPixels: 0, topErrPx: NaN, bottomErrPx: NaN, centroidErrPx: NaN, gtOutsideMask: 0, fovDeg: +fov.toFixed(3), centroidErrDeg: NaN, colourImages: { gt: rgbaToDataUrl(gtc, size, mask, true), rec: rgbaToDataUrl(rec, size, mask, false) } };
    }
    // ground truth: the real object, standard perspective, only where a screen is visible
    const gtScene = new THREE.Scene();
    gtScene.background = new THREE.Color(0x000000);
    const parent = proof.root.parent;
    gtScene.add(proof.root);
    const gt = read(gtScene, unpaint ? null : this.white);
    parent?.add(proof.root);
    // restore app
    unpaint?.();
    proof.setMaskMode(false);
    app.scene.overrideMaterial = savedOverride;
    (app.scene.background as THREE.Color).set(savedBg);
    proof.relayout(app.ctx());
    [tu, tl].forEach((t) => t.dispose());
    rt.dispose();
    // ---------------- metrics ----------------
    let inter = 0;
    let uni = 0;
    let gtN = 0;
    let recN = 0;
    let gtOutside = 0;
    const stat = () => ({ top: Infinity, bottom: -Infinity, sx: 0, sy: 0, n: 0 });
    const sg = stat();
    const sr = stat();
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        if (mask[i] < 128) {
          if (gt[i] > 128) gtOutside++;
          continue;
        }
        const a = gt[i] > 128;
        const b = rec[i] > 128;
        if (a) {
          gtN++;
          sg.top = Math.min(sg.top, size - y);
          sg.bottom = Math.max(sg.bottom, size - y);
          sg.sx += x;
          sg.sy += y;
          sg.n++;
        }
        if (b) {
          recN++;
          sr.top = Math.min(sr.top, size - y);
          sr.bottom = Math.max(sr.bottom, size - y);
          sr.sx += x;
          sr.sy += y;
          sr.n++;
        }
        if (a && b) inter++;
        if (a || b) uni++;
      }
    const iou = uni ? inter / uni : 0;
    const centroidErrPx = sg.n && sr.n ? Math.hypot(sg.sx / sg.n - sr.sx / sr.n, sg.sy / sg.n - sr.sy / sr.n) : size;
    const result: ObserverResult = {
      case: c,
      iou: +iou.toFixed(4),
      gtPixels: gtN,
      recPixels: recN,
      // GL rows are bottom-up: (size − y) is LARGEST at the image top (head), smallest at the feet
      topErrPx: sg.n && sr.n ? Math.abs(sg.top - sr.top) : size, // min(size − y) = head
      bottomErrPx: sg.n && sr.n ? Math.abs(sg.bottom - sr.bottom) : size, // max(size − y) = feet
      centroidErrPx: +centroidErrPx.toFixed(2),
      centroidDxPx: sg.n && sr.n ? +(sr.sx / sr.n - sg.sx / sg.n).toFixed(2) : NaN,
      gtOutsideMask: gtOutside,
      fovDeg: +fov.toFixed(3),
      centroidErrDeg: +((centroidErrPx * fov) / size).toFixed(4),
    };
    if (withImages) result.images = toImages(gt, rec, mask, size);
    return result;
  }

  /** production rendered for one eye, observed from another (binocular analysis) */
  prodDelta: Vec3 | null = null;
  runPair(renderEye: Vec3, observerEye: Vec3, angleDeg: number, size = 256, withImages = false): ObserverResult {
    this.prodDelta = [renderEye[0] - observerEye[0], renderEye[1] - observerEye[1], renderEye[2] - observerEye[2]];
    try {
      return this.run({ eye: observerEye, angleDeg, size }, withImages);
    } finally {
      this.prodDelta = null;
    }
  }

  /**
   * Binocular reality check: the phone shows ONE image (rendered for the cyclopean eye); each real
   * eye sees that same image from its own position, while true 3-D would give each eye its own view.
   */
  binocular(eye: Vec3, angleDeg: number, ipdMm: number, size = 256): { left: ObserverResult; right: ObserverResult; cyclopean: ObserverResult } {
    const half = ipdMm / 2000;
    const L: Vec3 = [eye[0] - half, eye[1], eye[2]];
    const R: Vec3 = [eye[0] + half, eye[1], eye[2]];
    return { cyclopean: this.run({ eye, angleDeg, size }), left: this.runPair(eye, L, angleDeg, size), right: this.runPair(eye, R, angleDeg, size) };
  }
}

function toImages(gt: Uint8Array, rec: Uint8Array, mask: Uint8Array, size: number) {
  const shade = (src: Uint8Array, i: number): [number, number, number] => {
    const v = src[i] > 128 ? 255 : mask[i] > 128 ? 40 : 0;
    return [v, v, v];
  };
  const diff = (i: number): [number, number, number] => {
    const a = gt[i] > 128;
    const b = rec[i] > 128;
    return [a && !b ? 255 : 0, a && b ? 200 : mask[i] > 128 ? 30 : 0, b && !a ? 255 : 0]; // red=GT only, blue=REC only, green=agree
  };
  const panels: ((i: number) => [number, number, number])[] = [(i) => shade(gt, i), (i) => shade(rec, i), diff];
  const draw = (which: number[]) => {
    const c = document.createElement('canvas');
    c.width = size * which.length;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(c.width, size);
    which.forEach((k, slot) => {
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const i = (y * size + x) * 4;
          const j = ((size - 1 - y) * c.width + slot * size + x) * 4; // flip GL rows
          const [r, g, b] = panels[k](i);
          img.data[j] = r;
          img.data[j + 1] = g;
          img.data[j + 2] = b;
          img.data[j + 3] = 255;
        }
    });
    ctx.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  };
  return { gt: draw([0]), rec: draw([1]), diff: draw([2]), sideBySide: draw([0, 1, 2]) };
}

/** RGBA (GL bottom-up) → PNG data URL; GT outside the physical screens is dimmed (cannot be shown) */
function rgbaToDataUrl(px: Uint8Array, size: number, mask: Uint8Array, dimOutside: boolean): string {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const j = ((size - 1 - y) * size + x) * 4;
      const k = dimOutside && mask[i] < 128 ? 0.22 : 1;
      img.data[j] = px[i] * k;
      img.data[j + 1] = px[i + 1] * k;
      img.data[j + 2] = px[i + 2] * k;
      img.data[j + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  // outline of the physical screens
  ctx.strokeStyle = 'rgba(255,193,77,0.55)';
  for (let y = 1; y < size - 1; y++)
    for (let x = 1; x < size - 1; x++) {
      const i = (y * size + x) * 4;
      const inside = mask[i] >= 128;
      if (inside && (mask[i + 4] < 128 || mask[i - 4] < 128 || mask[i + size * 4] < 128 || mask[i - size * 4] < 128)) ctx.strokeRect(x, size - 1 - y, 0.5, 0.5);
    }
  return c.toDataURL('image/png');
}

/** compose labelled panels into one video frame (browser canvas) */
export async function composeFrame(panels: { title: string; img: string }[], lines: string[], size: number): Promise<string> {
  const pad = 8;
  const head = 26;
  const foot = 18 * lines.length + 10;
  const c = document.createElement('canvas');
  c.width = panels.length * (size + pad) + pad;
  c.height = head + size + foot;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0b0d12';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.font = '600 15px system-ui, sans-serif';
  for (let k = 0; k < panels.length; k++) {
    const im = new Image();
    im.src = panels[k].img;
    await im.decode();
    const x = pad + k * (size + pad);
    ctx.drawImage(im, x, head);
    ctx.fillStyle = '#e8f4ff';
    ctx.fillText(panels[k].title, x, 18);
  }
  ctx.font = '13px ui-monospace, monospace';
  ctx.fillStyle = '#b8c7da';
  lines.forEach((l, i) => ctx.fillText(l, pad, head + size + 18 + i * 18));
  return c.toDataURL('image/png');
}
