/**
 * Directive 06 — the consumer app shell (docs/DIRECTIVE_06_SPEC.md): Welcome · 校準完成 · Home · Experience
 * Builder (場景 → 角色及動作 → 體驗設定) · immersive show bar (≤ 5 controls) · 切換內容 / 設定 sheets.
 * Layout: upper display = visual, lower display = operations, nothing on the Hinge Exclusion Zone, nothing
 * over the Character Protected Area (fold-layout.ts, protected-area.ts). Controls are built ONCE; selections
 * only update their state (no rebuild, no lost focus, no repeated download).
 */
import { CHARACTERS, type App, type CharacterEntry } from '../app';
import { ACTION_MOTIONS, DANCE_MOTIONS, MOTION_LABEL, type ProceduralMotion } from '../character/procedural-motion';
import type { ConsumerScene, ProofScene } from '../scenes/proof-scene';
import { initialStep } from '../setup/flow';
import type { SetupController } from '../setup/setup-controller';
import type { AppUI } from './app-ui';
import { downloadJson, h, icon, toast } from './dom';
import { DOCK_SHORT_PX, DOCK_TINY_PX, dockBox, foldZones, needsPortrait, type FoldZones } from './fold-layout';
import { ProtectedArea } from './protected-area';
import { ScreenWake } from './screen-wake';
import type { SetupUI } from './setup-ui';
import type { ShowControls } from './show-controls';
import type { Vec3 } from '../core/math/vec3';
import type { FaceLightMode } from '../calibration/calibration';
import type { QualityPreference } from '../perf/adaptive-performance';

const PREFS_KEY = 'spatial-hologram.experience';
const WELCOMED_KEY = 'spatial-hologram.welcomed';
type Cat = 'stand' | 'interact' | 'dance';
const MOTION_CATS: Record<Cat, ProceduralMotion[]> = { stand: ['Idle', 'Static', 'Turn'], interact: ['Wave', 'Greeting', 'Reach', 'Step'], dance: [...DANCE_MOTIONS] };
const CAT_LABEL: Record<Cat, string> = { stand: '站立', interact: '互動', dance: '舞蹈' };
const motionLabel = (m: ProceduralMotion) => (m === 'Static' ? '自然站立' : MOTION_LABEL[m]);
const motionId = (m: string) => m.replace(/[^A-Za-z]/g, '');
const SCENES: { id: ConsumerScene; title: string; sub: string }[] = [
  { id: 'light', title: '光之舞台', sub: '紫色光牆 · 發光圓環' },
  { id: 'dots', title: '點陣舞台', sub: '黑色空間 · 連續點陣地面' },
  { id: 'meadow', title: '花園舞台', sub: '草地、花、石燈籠' },
  { id: 'garden', title: '蝴蝶花園', sub: '蝴蝶喺花之間飛' },
];
const STEP_TITLE = ['揀場景', '揀角色同動作', '體驗設定'];
/** hands-free steps: the phone stands on the table and is only looked at → the screen must not lock itself */
const KEEP_AWAKE = new Set(['show', 'position', 'camera', 'plane', 'vcal']);
const LIBRARY_CREDIT = '人面模型：Google MediaPipe（Apache-2.0）；three.js、three-vrm（MIT）。';

interface Prefs {
  scene: ConsumerScene;
  motion: ProceduralMotion;
  tracking: boolean;
  controls: boolean;
  shown: boolean;
}
function loadPrefs(): Prefs {
  const d: Prefs = { scene: 'dots', motion: 'Idle', tracking: true, controls: true, shown: false };
  try {
    const r = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}');
    return {
      scene: SCENES.some((s) => s.id === r.scene) ? r.scene : d.scene,
      motion: [...ACTION_MOTIONS, ...DANCE_MOTIONS].includes(r.motion) ? r.motion : d.motion,
      tracking: r.tracking !== false,
      controls: r.controls !== false,
      shown: r.shown === true,
    };
  } catch {
    return d;
  }
}

const BASE = import.meta.env.BASE_URL;

export class ConsumerUI {
  private welcome = h('section', { class: 'cscreen', 'data-testid': 'welcome', 'aria-label': '歡迎' });
  private done = h('section', { class: 'cscreen', 'data-testid': 'cal-done', 'aria-label': '校準完成' });
  private home = h('section', { class: 'cscreen', 'data-testid': 'home', 'aria-label': '主畫面' });
  private builder = h('section', { class: 'builder glass-panel', 'data-testid': 'builder', 'aria-label': '內容設定' });
  private bar = h('nav', { class: 'cbar glass-panel', 'data-testid': 'consumer-bar', role: 'toolbar', 'aria-label': '展示操作' });
  private sheet = h('section', { class: 'csheet glass-panel', 'data-testid': 'consumer-sheet', role: 'dialog' });
  private devBadge = h('button', { class: 'dev-badge', 'data-testid': 'dev-badge', type: 'button' }, '開發者模式 · 撳一下關閉');
  private turnBack = h('section', { class: 'turn-back', 'data-testid': 'turn-back', role: 'alert', hidden: '' },
    h('div', { class: 'turn-phone', 'aria-hidden': 'true' }), h('h1', {}, '請將手機轉返直向'), h('p', {}, '摺痕要打橫：上半做牆，下半做地，立體效果先啱。'));
  private safeProbe = h('div', { class: 'safe-probe', 'aria-hidden': 'true' });
  private prefs = loadPrefs();
  private bStep = 0;
  private cat: Cat = 'stand';
  private simOnly = false;
  private sheetKind: 'switch' | 'settings' | null = null;
  private lastStep = '';
  private advOpen = false;
  private clearArmed = false;
  readonly cpa = new ProtectedArea();
  private readonly wake = new ScreenWake();
  private layoutVersion = 0;
  zones: FoldZones | null = null;
  dock: ReturnType<typeof dockBox> | null = null;

  constructor(private app: App, private setup: SetupController, private setupUi: SetupUI, private show: ShowControls, private appUi: AppUI) {
    document.body.append(this.safeProbe, this.welcome, this.done, this.home, this.builder, this.sheet, this.bar, this.turnBack, this.devBadge);
    this.buildWelcome();
    this.buildDone();
    this.buildHome();
    this.buildBuilder();
    this.buildBar();
    this.devBadge.addEventListener('click', () => app.calibration.update({ developerMode: false }));
    setupUi.onSimulate = () => this.openBuilder(true);
    appUi.onEmptyTap = () => this.emptyTap();
    appUi.floorTurns = () => (setup.step === 'show' || setup.step === 'builder') && this.ps.rotatable;
    setup.onChange(() => this.render());
    app.on((w) => {
      if (w === 'layout') {
        this.layoutVersion++;
        this.render(); // calibration / developer-mode changes arrive as a relayout
      }
      if (w === 'frame') {
        this.sampleCpa();
        this.blurWatch();
      }
      if (w === 'character' || w === 'character-progress' || w === 'scene' || w === 'play' || w === 'quality') this.sync();
      if (w === 'offline' && this.sheetKind === 'settings') this.renderSheet(); // a new version is waiting
    });
    window.visualViewport?.addEventListener('resize', () => this.applyLayout());
    // cold start (AC-UX-08): calibrated → Home; never set up → Welcome once
    let welcomed = false;
    try {
      welcomed = localStorage.getItem(WELCOMED_KEY) === '1';
    } catch { /* private mode */ }
    if (setup.step === 'home' && initialStep({ calibrated: setupUi.calibrated, deviceConfirmed: app.cal.deviceConfirmed, welcomed }) === 'welcome') setup.go('welcome');
    this.applyLayout();
    if (this.softwareRaster()) this.dropBlur('software-raster');
    this.render();
  }

  private get ps(): ProofScene {
    return this.app.scenes.proof as ProofScene;
  }
  private savePrefs(p: Partial<Prefs>): void {
    this.prefs = { ...this.prefs, ...p };
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch { /* private mode */ }
  }
  private markWelcomed(): void {
    try {
      localStorage.setItem(WELCOMED_KEY, '1');
    } catch { /* private mode */ }
  }

  // ------------------------------------------------------------------ layout (HEZ + CPA → CSS variables)
  private safe(): { top: number; bottom: number } {
    const cs = getComputedStyle(this.safeProbe);
    return { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
  }
  /** D07 R48 / R49 (§15): the viewing-position step uses the Character Protected Area as well (its HUD lives in the dock) */
  private charOnStage(): boolean {
    const st = this.setup.step;
    return (st === 'builder' || st === 'show' || st === 'position') && this.app.active.id === 'proof' && this.ps.showingCharacter;
  }
  applyLayout(): void {
    const L = this.app.layout;
    if (!L) return;
    const H = this.app.viewport.h;
    const sa = this.safe();
    const upper = L.planes.find((p) => p.id === 'upper')?.rect ?? null;
    const lower = L.planes.find((p) => p.id === 'lower')?.rect ?? null;
    const z = foldZones({ mode: L.mode, foldYCss: L.foldYCss, foldSource: L.foldSource, bendBand: L.bendBand, upperRect: upper, lowerRect: lower, H, safeTop: sa.top, safeBottom: sa.bottom });
    const d = dockBox(z, this.charOnStage() ? this.cpa.rect : null, H, sa.bottom);
    this.zones = z;
    this.dock = d;
    const r = document.documentElement;
    const px = (n: number | null) => `${Math.round(n ?? 0)}px`;
    r.style.setProperty('--upper-top', px(z.upper[0]));
    r.style.setProperty('--upper-bottom', px(z.upper[1]));
    r.style.setProperty('--hez-top', px(z.hezTop ?? z.upper[1]));
    r.style.setProperty('--hez-bottom', px(z.hezBottom ?? z.lower[0]));
    r.style.setProperty('--lower-top', px(z.lower[0]));
    r.style.setProperty('--lower-bottom', px(z.lower[1]));
    r.style.setProperty('--dock-top', px(d.top));
    r.style.setProperty('--dock-bottom', px(d.bottom));
    r.style.setProperty('--dock-h', px(d.height));
    r.style.setProperty('--dock-inset', px(H - d.bottom));
    r.dataset.fold = z.fold;
    document.body.classList.toggle('dock-compact', d.compact);
    document.body.classList.toggle('dock-short', d.height < DOCK_SHORT_PX);
    document.body.classList.toggle('dock-tiny', d.height < DOCK_TINY_PX);
    const still = ['home', 'welcome', 'done'].includes(this.setup.step);
    this.turnBack.hidden = still || this.app.cal.developerMode || !needsPortrait(L.mode, this.app.viewport.w, H, navigator.maxTouchPoints > 0);
  }
  /** Character Protected Area: the posed skeleton through the real projection (≤ 4 Hz) */
  private lastCpaAt = 0;
  private sampleCpa(): void {
    if (!this.charOnStage()) return;
    const now = performance.now();
    if (now - this.lastCpaAt < 250) return;
    this.lastCpaAt = now;
    const ch = this.app.character;
    const vrm = ch.vrm;
    if (!vrm) return;
    const U = this.ps.unit;
    const pts: Vec3[] = [];
    const v = this.ps.charHolder.position.clone();
    const add = (name: string, dy = 0, ring = 0) => {
      const n = vrm.humanoid.getRawBoneNode(name as never);
      if (!n) return;
      n.getWorldPosition(v);
      pts.push([v.x, v.y + dy, v.z]);
      // shoes reach past the joints: on the (flat) lower display the toe cap TOWARD the viewer is what reaches
      // lowest on screen — a horizontal ring around the foot covers any facing direction
      if (ring) for (const [dx, dz] of [[ring, 0], [-ring, 0], [0, ring], [0, -ring], [ring * 0.7, ring * 0.7], [-ring * 0.7, ring * 0.7]]) pts.push([v.x + dx, v.y + dy, v.z + dz]);
    };
    add('head', U * 0.13);
    add('neck');
    add('hips');
    for (const s of ['left', 'right']) {
      add(`${s}Hand`);
      add(`${s}LowerArm`);
      add(`${s}LowerLeg`);
      add(`${s}Foot`);
      add(`${s}Foot`, -U * 0.06, U * 0.06); // sole + shoe outline incl. platform shoes (visual review 2026-12-12)
      add(`${s}Toes`, -U * 0.03, U * 0.06);
    }
    const key = `${this.app.characterUrl}|${this.ps.consumerScene}|${this.layoutVersion}`;
    if (this.cpa.update(key, pts, this.app.eye as Vec3, this.app.layout.planes)) this.applyLayout();
  }
  /** for tests / evidence */
  get state() {
    return { zones: this.zones, dock: this.dock, cpa: this.cpa.rect, bStep: this.bStep, simOnly: this.simOnly, sheet: this.sheetKind, prefs: this.prefs, blurFallback: this.blurFallback, blurFallbackWhy: this.blurFallbackWhy };
  }

  /**
   * Directive 06 AC-UX-14b (spec §S10): a compositor without GPU raster re-blurs every frame on the CPU — measured
   * 25 frames in 4 s (p95 1.4 s) with the settings sheet open vs 75 without blur. If a glass panel is up and fewer
   * under 7.5 fps or stalls > 400 ms in two 2 s windows in a row, this session drops the blur (translucency, stroke and text shadow stay). GPU
   * compositors (16–33 ms frames) never reach the trigger.
   */
  blurFallback = false;
  /** software GL (SwiftShader / llvmpipe) means no GPU raster for the compositor either: no blur from the start */
  private softwareRaster(): boolean {
    try {
      const gl = this.app.renderer.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      return /swiftshader|llvmpipe|software|softpipe/i.test(name);
    } catch {
      return false;
    }
  }
  private dropBlur(why: 'software-raster' | 'slow-frames'): void {
    this.blurFallback = true;
    this.blurFallbackWhy = why;
    document.documentElement.style.setProperty('--panel-blur', '0px');
    document.documentElement.dataset.blur = 'fallback';
  }
  blurFallbackWhy: '' | 'software-raster' | 'slow-frames' = '';
  private glassUp(): boolean {
    return !this.builder.hidden || (!this.bar.hidden && !document.body.classList.contains('ui-hidden')) || !!this.sheetKind;
  }
  private blurWatching = false;
  /** runs only while a glass panel is up: a still screen has no animation loop at all (review 2026-12-22 V15) */
  private blurWatch(): void {
    if (this.blurWatching || this.blurFallback || !this.glassUp()) return;
    this.blurWatching = true;
    let frames = 0;
    let maxGap = 0;
    let bad = 0;
    let t0 = performance.now();
    let last = t0;
    const tick = () => {
      if (this.blurFallback || !this.glassUp()) {
        this.blurWatching = false;
        return;
      }
      const now = performance.now();
      if (document.visibilityState === 'hidden') {
        frames = 0;
        maxGap = 0;
        bad = 0;
        t0 = now;
      } else {
        frames++;
        maxGap = Math.max(maxGap, now - last);
        if (now - t0 >= 2000) {
          // a window is bad when it is under 7.5 fps or has a > 400 ms stall; a one-off stall (a character
          // download / parse) spoils one window only — two bad windows in a row mean the blur cannot be afforded
          bad = frames < 15 || maxGap > 400 ? bad + 1 : 0;
          if (bad >= 2) {
            this.blurWatching = false;
            return this.dropBlur('slow-frames');
          }
          frames = 0;
          maxGap = 0;
          t0 = now;
        }
      }
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // ------------------------------------------------------------------ navigation
  render(): void {
    const st = this.setup.step;
    const dev = this.app.cal.developerMode;
    this.welcome.hidden = st !== 'welcome';
    this.done.hidden = st !== 'done';
    this.home.hidden = st !== 'home';
    this.builder.hidden = st !== 'builder';
    this.bar.hidden = st !== 'show' || dev;
    this.devBadge.hidden = !dev;
    if (this.sheetKind && !(st === 'show' || (st === 'home' && this.sheetKind === 'settings'))) this.closeSheet();
    // still screens never keep the camera open (one stream, only for calibration and the show) — once, on entry
    const still = st === 'home' || st === 'welcome' || st === 'done';
    if (still && st !== this.lastStep && this.app.tracking.mode === 'LIVE CAMERA') void this.app.setTrackingMode('STATIC VIEW');
    this.lastStep = st;
    if (st === 'done') this.renderDone();
    if (st === 'home') this.renderHome();
    if (st !== 'builder' && st !== 'show' && st !== 'position') this.cpa.reset();
    this.wake.set(KEEP_AWAKE.has(st));
    this.applyLayout();
    this.sync();
    this.blurWatch();
  }

  /** Home / Welcome 開始體驗 (and every skip / camera-denied path): the builder, never the show */
  openBuilder(sim = false, keepStep = false): void {
    this.markWelcomed();
    if (!keepStep) this.bStep = 0; // a new experience starts at 1/3; 返回內容設定 keeps where the user was
    this.simOnly = sim || !(this.setupUi.calibrated || this.setupUi.creaseOnly); // §12.2: crease-only → crease step at 開始展示
    const a = this.app;
    // D07 R34: the builder edits a DRAFT of the last confirmed show; only 開始展示 commits it
    this.draft = { tracking: this.prefs.tracking, controls: this.prefs.controls };
    this.showSnap = { eyeFollow: this.ps.eyeFollow, watch: this.ps.watchViewer, yaw: this.ps.userYaw };
    if (a.active.id !== 'proof') a.setScene('proof');
    const ps = this.ps;
    if (ps.perf) ps.stopPerformance();
    if (ps.consumerScene !== this.prefs.scene) ps.setConsumerScene(this.prefs.scene);
    if (a.characterState === 'idle') a.loadPreferredCharacter();
    if (!ps.plays(this.prefs.motion) || ps.hero !== 'static') ps.playMotion(this.prefs.motion);
    if (!a.playing) a.togglePlay();
    if (a.tracking.mode !== 'STATIC VIEW') void a.setTrackingMode('STATIC VIEW'); // the preview needs no camera
    this.appUi.setHidden(false);
    this.cat = MOTION_CATS.dance.includes(this.prefs.motion) ? 'dance' : MOTION_CATS.interact.includes(this.prefs.motion) ? 'interact' : 'stand';
    void this.refreshCached();
    this.setup.go('builder');
  }
  private async startShow(): Promise<void> {
    const a = this.app;
    // D07 R42 (§12.7): a confirmed 開始展示 (incl. 繼續上次展示) is a new show = a new diagnostic session
    this.setup.beginShowSession();
    // D07 R34: 開始展示 commits the draft as the last show (scene, motion, character, switches)
    this.savePrefs({ shown: true, motion: this.ps.charMotion as ProceduralMotion, scene: this.ps.consumerScene, tracking: this.draft.tracking, controls: this.draft.controls });
    if (!a.importedCharacter) {
      a.rememberCharacter(a.characterUrl);
      // D07 R41: the builder's choice still downloading → stored when it lands (a failure keeps the one above)
      a.commitCharacterOnLoad();
    }
    this.showSnap = null;
    this.setupUi.hidePending = !this.prefs.controls;
    if (this.simOnly) {
      await a.setTrackingMode('MANUAL SIMULATION');
      a.tracking.simAuto = true;
      this.setup.go('show');
    } else if (!this.draft.tracking) {
      await a.setTrackingMode('STATIC VIEW');
      this.setup.go('show');
    } else this.setupUi.startShowEntry();
  }
  /** D07 R34: the builder draft and the last confirmed show */
  private draft: { tracking: boolean; controls: boolean } = { tracking: true, controls: true };
  private showSnap: { eyeFollow: boolean; watch: boolean; yaw: number } | null = null;
  /** leaving the builder without 開始展示: the last show comes back (scene, character, motion, direction, switches) */
  private discardDraft(): void {
    const a = this.app, ps = this.ps;
    a.cancelCharacterLoad();
    if (ps.consumerScene !== this.prefs.scene) ps.setConsumerScene(this.prefs.scene);
    if (!ps.plays(this.prefs.motion)) ps.playMotion(this.prefs.motion);
    const want = a.preferredCharacter();
    if (!a.importedCharacter && a.characterUrl !== want.url) void a.loadCharacter(want.url, want.label, false, false);
    const snap = this.showSnap;
    if (snap) {
      if (ps.eyeFollow !== snap.eyeFollow) ps.setEyeFollow(snap.eyeFollow);
      if (ps.watchViewer !== snap.watch) ps.setWatchViewer(snap.watch);
      ps.restoreYaw(snap.yaw);
    }
    this.showSnap = null;
    this.draft = { tracking: this.prefs.tracking, controls: this.prefs.controls };
    a.markDirty();
  }
  private resume(): void {
    this.openBuilder(false, true);
    void this.startShow();
  }

  // ------------------------------------------------------------------ screens
  private cover(): HTMLElement {
    const c = this.app.preferredCharacter();
    return h('div', { class: 'cover', 'data-testid': 'home-cover' }, h('img', { src: `${BASE}characters/thumbs/${c.id}.jpg`, alt: c.label, draggable: 'false' }));
  }
  private buildWelcome(): void {
    this.welcome.append(
      h('div', { class: 'cs-upper' }, h('h1', { class: 'brand', html: '口袋<em>空間舞台</em>' }), this.cover(), h('p', { class: 'tagline' }, '細細個角色，企喺你部手機上面')),
      h('div', { class: 'cs-lower' },
        h('p', { class: 'cs-text' }, '將 iPhone Duo 半摺放喺枱面。先用一分鐘設定鏡頭同擺位，之後揀場景同角色。'),
        h('button', { class: 'btn primary cs-primary', 'data-testid': 'welcome-start', type: 'button', onclick: () => { this.markWelcomed(); this.setupUi.startCalibration(); } }, '開始設定'),
        h('button', { class: 'btn cs-secondary', 'data-testid': 'welcome-demo', type: 'button', onclick: () => this.openBuilder(true) }, '先試模擬模式（唔使鏡頭）'),
        h('p', { class: 'cs-note' }, '鏡頭影像只喺本機處理，唔會上載或儲存。呢個係單一觀看者嘅透視錯覺，唔係真正全息投影。')),
    );
  }
  private doneSummary = h('ul', { class: 'cs-summary', 'data-testid': 'cal-summary' });
  private doneMark = h('div', { class: 'done-mark', 'aria-hidden': 'true' }, '✓');
  private doneTitle = h('h1', { class: 'cs-title', 'data-testid': 'done-title' }, '校準完成');
  private buildDone(): void {
    this.done.append(
      h('div', { class: 'cs-upper' }, this.doneMark, this.doneTitle, this.doneSummary),
      h('div', { class: 'cs-lower' },
        h('p', { class: 'cs-text' }, '下一步：揀場景、角色同動作，再開始展示。'),
        h('button', { class: 'btn primary cs-primary', 'data-testid': 'done-home', type: 'button', onclick: () => this.setup.go('home') }, '返回主畫面')),
    );
  }
  private renderDone(): void {
    const c = this.app.cal;
    const L = this.app.layout;
    const side = L.cameraMount?.side;
    // §C11 R20: an estimate (用估算值繼續) is never presented as a completed calibration; D07 R31: title, mark and
    // confidence all come from the ONE result of the run that just ended
    const rr = this.setup.runResult;
    const est = rr ? rr.kind === 'estimated' : this.setup.visualConfidence() === 'estimated';
    const conf = rr ? rr.confidence : this.setup.visualConfidence();
    const adv = rr ? rr.method === 'advanced' : this.setup.mode === 'advanced';
    this.doneMark.textContent = est ? '≈' : '✓';
    // D08 §2.5: a basic result is named as such (never 精確 / HIGH)
    this.doneTitle.textContent = est ? '用估算值繼續（未校準）' : conf === 'basic' ? '校準完成（基本）' : '校準完成';
    this.doneSummary.replaceChildren(
      h('li', {}, `鏡頭：${side === 'left' ? '左側' : side === 'right' ? '右側' : '已確認'}`),
      h('li', {}, `摺角：約 ${Math.round(this.app.angle?.angleDegrees ?? c.hingeAngleDeg)}°`),
      h('li', {}, L.foldSource === 'calibrated' ? '摺痕：已對準' : L.foldSource === 'viewport-segments' ? '摺痕：系統提供' : '摺痕：估算'),
      h('li', { 'data-testid': 'cal-confidence' }, `校準可信程度：${{ high: '高', medium: '中', estimated: '估算', basic: '基本' }[conf]}${adv && !est ? '（進階校準）' : ''}`),
      // D08 R50: the cross-check is named only when it happened (a quick-calibration result); basic says what it is
      ...(rr?.method === 'visual' && rr.kind === 'calibrated' ? [h('li', { 'data-testid': 'cal-crosscheck' }, conf === 'basic' ? '多視點確認：基本（中間已驗證；左右只喺鏡頭模型假設下一致）' : '多視點確認：三個位置交叉驗證完成')] : []),
      // IPD / viewing distance cannot be checked by any visual target (§C11.4): always shown as an estimate
      ...(this.setup.mode === 'normal' ? [h('li', { 'data-testid': 'cal-distance' }, `觀看距離：估算（眼距假設 ${Math.round(c.ipdMm)} mm）`)] : []),
      // §C12 UX: a hint only — no monocular mode, nothing written (never half the IPD into the camera offset)
      h('li', { class: 'note', 'data-testid': 'one-eye-hint' }, '提示：閉上一隻眼睇，有時更容易感受到空間效果。'),
    );
  }
  private homeCover = h('div', { class: 'cover-slot' });
  private homeStatus = h('button', { class: 'cal-status', 'data-testid': 'home-cal-status', type: 'button' });
  private homeResume = h('button', { class: 'btn cs-secondary', 'data-testid': 'home-resume', type: 'button' }, '繼續上次展示');
  private buildHome(): void {
    this.homeStatus.addEventListener('click', () => (this.setupUi.calibrated || this.setupUi.creaseOnly ? this.openSheet('settings') : this.setupUi.startCalibration()));
    this.homeResume.addEventListener('click', () => this.resume());
    this.home.append(
      h('div', { class: 'cs-upper' }, h('h1', { class: 'brand', html: '口袋<em>空間舞台</em>' }), this.homeCover),
      h('div', { class: 'cs-lower' },
        this.homeStatus,
        h('button', { class: 'btn primary cs-primary', 'data-testid': 'home-start', type: 'button', onclick: () => this.openBuilder(false) }, '開始體驗'),
        h('div', { class: 'cs-row' }, this.homeResume, h('button', { class: 'btn cs-secondary', 'data-testid': 'home-settings', type: 'button', onclick: () => this.openSheet('settings') }, '設定'))),
    );
  }
  private coverKey = '';
  private renderHome(): void {
    // rebuilt only when the remembered character changes (render() runs on every tracking / setup update)
    const key = this.app.preferredCharacter().id;
    if (key !== this.coverKey) {
      this.coverKey = key;
      this.homeCover.replaceChildren(this.cover());
    }
    const ok = this.setupUi.calibrated;
    // D07 §12.2: only the crease line is missing for this viewport height → the short crease step, not a recalibration
    const crease = !ok && this.setupUi.creaseOnly;
    this.homeStatus.textContent = ok ? (this.setupUi.calibratedBasic ? '● 已校準（基本）· 頭部追蹤可用' : '● 已校準 · 頭部追蹤可用') : crease ? '● 已校準 · 畫面高度改變咗，開始展示前會請你再對準摺痕' : '○ 未校準 · 撳呢度開始校準（而家可以用模擬模式）';
    this.homeStatus.classList.toggle('ok', ok || crease);
    this.homeResume.hidden = !this.prefs.shown;
  }

  // ------------------------------------------------------------------ builder (built once, synced)
  private bTitle = h('h2', { class: 'b-title' });
  private bStepLabel = h('span', { class: 'b-step', 'data-testid': 'builder-step' });
  private bSim = h('span', { class: 'b-sim', 'data-testid': 'builder-sim' }, '模擬模式 · 冇真實頭部追蹤，冇真正視差');
  private bSections: HTMLElement[] = [];
  private bBack!: HTMLButtonElement;
  private bNext!: HTMLButtonElement;
  private bGo!: HTMLButtonElement;
  private sceneCards: Record<string, HTMLButtonElement> = {};
  private charCards: Record<string, { btn: HTMLButtonElement; bar: HTMLElement }> = {};
  private charState = h('p', { class: 'b-note', 'data-testid': 'char-state' });
  private charRetry = h('button', { class: 'btn', 'data-testid': 'char-retry', type: 'button' }, '再試一次');
  private errKey = '';
  /** the licence credit of the character on stage or being loaded (some licences require it, docs/ASSETS.md) */
  private charCredit = h('p', { class: 'b-note', 'data-testid': 'char-credit' });
  private catTabs: Record<string, HTMLButtonElement> = {};
  private motionRow = h('div', { class: 'chip-row', role: 'listbox', 'aria-label': '動作' });
  private motionChips: Record<string, HTMLButtonElement> = {};
  private switches: Record<string, HTMLButtonElement> = {};
  private facingBtns: Record<string, HTMLButtonElement> = {};
  private adv = h('div', { class: 'adv', 'data-testid': 'adv-panel' });
  private advBtn = h('button', { class: 'adv-toggle', 'data-testid': 'adv-toggle', type: 'button', 'aria-expanded': 'false' }, '進階設定 ▾');
  private qBtns: Record<string, HTMLButtonElement> = {};
  private fpsBtns: Record<string, HTMLButtonElement> = {};

  private sw(id: string, label: string, sub: string, run: (on: boolean) => void): HTMLElement {
    const b = h('button', { class: 'switch', role: 'switch', 'aria-checked': 'false', 'data-testid': id, type: 'button' }, h('i', {})) as HTMLButtonElement;
    b.addEventListener('click', () => {
      run(b.getAttribute('aria-checked') !== 'true');
      this.sync();
    });
    this.switches[id] = b;
    return h('label', { class: 'sw-row' }, h('span', {}, h('b', {}, label), h('small', {}, sub)), b);
  }
  private buildBuilder(): void {
    const a = this.app;
    // 1/3 scene
    const sceneRow = h('div', { class: 'card-row' });
    for (const s of SCENES) {
      const b = h('button', { class: 'scene-card', 'data-testid': `scene-card-${s.id}`, type: 'button', 'aria-pressed': 'false' },
        h('img', { src: `${BASE}scenes/thumbs/${s.id}.jpg`, alt: '', draggable: 'false' }), h('b', {}, s.title), h('small', {}, s.sub)) as HTMLButtonElement;
      b.addEventListener('click', () => {
        this.ps.setConsumerScene(s.id); // D07 R34: a preview — stored when the show starts
        a.markDirty();
        this.sync();
      });
      this.sceneCards[s.id] = b;
      sceneRow.append(b);
    }
    // 2/3 character + motion
    const charRow = h('div', { class: 'card-row' });
    for (const c of CHARACTERS) {
      const bar = h('i', { class: 'dl-bar', 'data-testid': `char-progress-${c.id}` });
      const tag = h('em', { class: 'dl-tag', 'data-testid': `char-net-${c.id}` });
      this.cacheTags[c.id] = tag;
      const b = h('button', { class: 'char-card2', 'data-testid': `char-card-${c.id}`, type: 'button', 'aria-pressed': 'false' },
        h('img', { src: `${BASE}characters/thumbs/${c.id}.jpg`, alt: '', draggable: 'false' }), h('b', {}, c.label), h('small', {}, c.kind), tag, bar) as HTMLButtonElement;
      b.addEventListener('click', () => this.pick(c));
      this.charCards[c.id] = { btn: b, bar };
      charRow.append(b);
    }
    this.charRetry.addEventListener('click', () => {
      const c = CHARACTERS.find((x) => x.url === a.characterDownload?.url || x.url === a.loadingUrl || x.url === this.lastPicked) ?? a.preferredCharacter();
      void a.loadCharacter(c.url, c.label, false, this.setup.step !== 'builder');
    });
    // D07 R33: which characters are in the offline cache (refreshed when the builder opens and after a download)
    a.on((w) => { if (w === 'character') void this.refreshCached(); });
    addEventListener('online', () => this.sync());
    addEventListener('offline', () => this.sync());
    const tabs = h('div', { class: 'seg tabs', role: 'tablist' });
    for (const k of Object.keys(MOTION_CATS) as Cat[]) {
      const t = h('button', { role: 'tab', 'data-testid': `motion-cat-${k}`, type: 'button' }, CAT_LABEL[k]) as HTMLButtonElement;
      t.addEventListener('click', () => {
        this.cat = k;
        this.sync();
      });
      this.catTabs[k] = t;
      tabs.append(t);
    }
    for (const m of [...ACTION_MOTIONS, ...DANCE_MOTIONS]) {
      const c = h('button', { class: 'chip', 'data-testid': `motion-${motionId(m)}`, type: 'button', 'aria-pressed': 'false' }, motionLabel(m)) as HTMLButtonElement;
      c.addEventListener('click', () => {
        this.ps.playMotion(m); // D07 R34: a preview — stored when the show starts
        if (!a.playing) a.togglePlay();
        this.sync();
      });
      this.motionChips[m] = c;
    }
    // 3/3 settings
    const facing = h('div', { class: 'seg', 'data-testid': 'facing-choice' });
    for (const [k, label] of [['me', '面向我'], ['front', '正面'], ['left', '左側'], ['right', '右側'], ['back', '背面']] as const) {
      const b = h('button', { 'data-testid': `opt-facing-${k}`, type: 'button' }, label) as HTMLButtonElement;
      b.addEventListener('click', () => {
        this.ps.setFacing(k);
        a.markDirty();
        this.sync();
      });
      this.facingBtns[k] = b;
      facing.append(b);
    }
    const q = h('div', { class: 'seg' });
    for (const [k, label] of [['auto', '自動'], ['high', '高'], ['medium', '中'], ['low', '低']] as const) {
      const b = h('button', { 'data-testid': `quality-${k}`, type: 'button' }, label) as HTMLButtonElement;
      b.addEventListener('click', () => { a.setQualityPreference(k as QualityPreference); this.sync(); });
      this.qBtns[k] = b;
      q.append(b);
    }
    const fps = h('div', { class: 'seg' });
    for (const f of [30, 60] as const) {
      const b = h('button', { 'data-testid': `builder-fps-${f}`, type: 'button' }, f === 30 ? '省電 30 FPS' : '流暢 60 FPS') as HTMLButtonElement;
      b.addEventListener('click', () => { a.setTargetFps(f); this.sync(); });
      this.fpsBtns[f] = b;
      fps.append(b);
    }
    this.adv.append(h('h3', {}, '畫質'), q, h('h3', {}, '幀率'), fps);
    this.advBtn.addEventListener('click', () => {
      this.advOpen = !this.advOpen;
      this.sync();
    });
    this.bSections = [
      h('div', { class: 'b-sec', 'data-testid': 'builder-scene' }, sceneRow),
      h('div', { class: 'b-sec', 'data-testid': 'builder-character' }, charRow, this.charState, this.charRetry, tabs, this.motionRow, this.charCredit),
      h('div', { class: 'b-sec', 'data-testid': 'builder-settings' },
        this.sw('opt-tracking', '頭部追蹤', '用前置鏡頭跟住你嘅視點（立體效果嚟源）', (on) => { this.draft.tracking = on; }),
        this.sw('opt-watch', '一直望住我', '角色會轉身面向你', (on) => this.ps.setWatchViewer(on)),
        this.sw('opt-eyes', '眼神跟隨', '眼睛同頭跟住你', (on) => this.ps.setEyeFollow(on)),
        this.sw('opt-controls', '顯示操作列', '關咗都可以輕觸畫面叫返出嚟', (on) => { this.draft.controls = on; }),
        h('h3', {}, '角色方向（亦可以喺畫面下半部左右拖動）'), facing,
        this.advBtn, this.adv),
    ];
    this.bBack = h('button', { class: 'btn', 'data-testid': 'builder-back', type: 'button' }, '上一步') as HTMLButtonElement;
    this.bNext = h('button', { class: 'btn primary', 'data-testid': 'builder-next', type: 'button' }, '下一步') as HTMLButtonElement;
    this.bGo = h('button', { class: 'btn primary', 'data-testid': 'builder-go', type: 'button' }, '開始展示') as HTMLButtonElement;
    this.bBack.addEventListener('click', () => {
      if (this.bStep === 0) {
        this.discardDraft();
        return this.setup.go('home');
      }
      this.bStep--;
      this.sync();
    });
    this.bNext.addEventListener('click', () => {
      this.bStep = Math.min(2, this.bStep + 1);
      this.sync();
    });
    this.bGo.addEventListener('click', () => void this.startShow());
    this.builder.append(
      h('header', { class: 'b-head' }, this.bStepLabel, this.bTitle, this.bSim),
      h('div', { class: 'b-body' }, ...this.bSections),
      h('footer', { class: 'b-nav' }, this.bBack, this.bNext, this.bGo),
    );
  }
  private lastPicked = '';
  private cacheTags: Record<string, HTMLElement> = {};
  private cachedChars = new Set<string>();
  private async refreshCached(): Promise<void> {
    if (typeof caches === 'undefined') return;
    const next = new Set<string>();
    for (const c of CHARACTERS) {
      try {
        if (await caches.match(`${BASE}${c.url}`, { ignoreSearch: true })) next.add(c.url);
      } catch { /* cache storage unavailable */ }
    }
    if ([...next].join() !== [...this.cachedChars].join()) {
      this.cachedChars = next;
      this.sync();
    }
  }
  /** one tap: load (download once, cached afterwards) — never re-downloads a loaded character */
  private pick(c: CharacterEntry): void {
    this.lastPicked = c.url;
    // D07 R34: a builder preview is remembered when the show starts; R41: a switch IN the show is remembered once it
    // is on stage (loadCharacter stores it only on success, and only while it is still the current request)
    this.show.pickCharacter(c, this.setup.step === 'show');
    this.sync();
  }

  // ------------------------------------------------------------------ show bar + sheets
  private barBtns: Record<string, HTMLButtonElement> = {};
  private buildBar(): void {
    const b = (id: string, ic: string, label: string, run: () => void) => {
      const el = h('button', { class: 'cbtn', 'data-testid': id, type: 'button', 'aria-label': label }, icon(ic), h('span', {}, label)) as HTMLButtonElement;
      el.addEventListener('click', run);
      this.barBtns[id] = el;
      return el;
    };
    this.bar.append(
      b('bar-back', 'back', '返回', () => { this.closeSheet(); void this.show.exit(); }),
      b('bar-play', 'pause', '暫停', () => { this.app.togglePlay(); this.sync(); }),
      b('bar-switch', 'swap', '切換', () => this.toggleSheet('switch')),
      b('bar-more', 'more', '更多', () => this.toggleSheet('settings')),
      b('bar-hide', 'hide', '隱藏', () => { this.closeSheet(); this.appUi.setHidden(true); }),
    );
  }
  private toggleSheet(k: 'switch' | 'settings'): void {
    if (this.sheetKind === k) return this.closeSheet();
    this.openSheet(k);
  }
  openSheet(k: 'switch' | 'settings'): void {
    this.sheetKind = k;
    this.clearArmed = false;
    // a settings sheet over the show draws at ≤ 20 fps (T1 state C); 切換內容 keeps the preview smooth
    this.app.covered = k === 'settings' && this.setup.step === 'show';
    this.renderSheet();
    this.sheet.classList.add('open');
    this.sync();
    this.blurWatch();
  }
  closeSheet(): void {
    if (!this.sheetKind) return;
    this.sheetKind = null;
    this.app.covered = false;
    this.sheet.classList.remove('open');
    this.sync();
  }
  private emptyTap(): boolean {
    if (this.setup.step !== 'show' || this.app.cal.developerMode) return false;
    if (this.sheetKind) {
      this.closeSheet();
      return true;
    }
    const hidden = document.body.classList.contains('ui-hidden');
    this.appUi.setHidden(!hidden);
    return true;
  }
  private sheetKey = '';
  private swTab: 'char' | 'motion' | 'facing' = 'motion';
  private renderSheet(): void {
    const k = this.sheetKind;
    if (!k) return;
    const a = this.app;
    const ps = this.ps;
    const key = [k, this.swTab, this.setup.step, a.cal.developerMode, this.clearArmed, this.setupUi.calibrated, this.setupUi.creaseOnly, a.offline.updateAvailable].join('|');
    if (key === this.sheetKey && this.sheet.childNodes.length) return;
    this.sheetKey = key;
    const close = h('button', { class: 'x', 'data-testid': 'sheet-close', type: 'button', 'aria-label': '關閉', onclick: () => this.closeSheet() }, '×');
    if (k === 'switch') {
      const chars = h('div', { class: 'chip-row' }, ...CHARACTERS.map((c) => {
        const b = h('button', { class: 'chip thumb', 'data-testid': `sw-char-${c.id}`, type: 'button', 'aria-pressed': 'false', onclick: () => this.pick(c) }, h('img', { src: `${BASE}characters/thumbs/${c.id}.jpg`, alt: '' }), c.label) as HTMLButtonElement;
        return b;
      }));
      const motions = h('div', { class: 'chip-row' }, ...[...ACTION_MOTIONS, ...DANCE_MOTIONS].map((m) => h('button', { class: 'chip', 'data-testid': `sw-motion-${motionId(m)}`, type: 'button', 'aria-pressed': 'false', onclick: () => { ps.playMotion(m); this.savePrefs({ motion: m }); if (!a.playing) a.togglePlay(); this.sync(); } }, motionLabel(m))));
      const facing = h('div', { class: 'chip-row' },
        h('button', { class: 'chip', 'data-testid': 'sw-watch', type: 'button', 'aria-pressed': 'false', onclick: () => { ps.setWatchViewer(!ps.watchViewer); this.sync(); } }, '一直望住我'),
        ...(['me', 'front', 'left', 'right', 'back'] as const).map((f) => h('button', { class: 'chip', 'data-testid': `sw-facing-${f}`, type: 'button', onclick: () => { ps.setFacing(f); a.markDirty(); } }, { me: '面向我', front: '正面', left: '左側', right: '右側', back: '背面' }[f])));
      // one row at a time (tabs): the sheet stays short enough for the space under the character's feet
      const rows = { char: chars, motion: motions, facing } as const;
      const tabs = h('div', { class: 'seg sw-tabs', role: 'tablist' }, ...(['char', 'motion', 'facing'] as const).map((t) =>
        h('button', { type: 'button', role: 'tab', 'data-testid': `sw-tab-${t}`, 'aria-selected': String(this.swTab === t), onclick: () => { this.swTab = t; this.sheetKey = ''; this.renderSheet(); } }, { char: '角色', motion: '動作', facing: '方向' }[t])));
      this.sheet.replaceChildren(h('h2', {}, tabs, close), rows[this.swTab]);
    } else {
      const inShow = this.setup.step === 'show';
      const seg = (id: string, opts: [string, string][], cur: string, run: (v: string) => void) => h('div', { class: 'seg', 'data-testid': id }, ...opts.map(([v, label]) => h('button', { type: 'button', 'data-testid': `${id}-${v}`, 'aria-pressed': String(cur === v), onclick: () => { run(v); this.sheetKey = ''; this.renderSheet(); } }, label)));
      this.sheet.replaceChildren(
        h('h2', {}, '設定', close),
        ...(a.offline.updateAvailable ? [h('div', { class: 'cs-row' }, h('button', { class: 'btn primary', 'data-testid': 'set-update', type: 'button', onclick: () => a.offline.applyUpdate() }, '更新到新版本'))] : []),
        ...(inShow ? [h('div', { class: 'cs-row' },
          h('button', { class: 'btn', 'data-testid': 'set-builder', type: 'button', onclick: () => { this.closeSheet(); this.openBuilder(this.simOnly, true); } }, '返回內容設定'),
          h('button', { class: 'btn', 'data-testid': 'set-home', type: 'button', onclick: () => { this.closeSheet(); void this.show.exit(); } }, '返回主畫面'))] : []),
        h('h3', {}, '畫質'), seg('set-quality', [['auto', '自動'], ['high', '高'], ['medium', '中'], ['low', '低']], a.perf.preference, (v) => a.setQualityPreference(v as QualityPreference)),
        h('h3', {}, '幀率'), seg('set-fps', [['30', '省電 30 FPS'], ['60', '流暢 60 FPS']], String(a.targetFps), (v) => a.setTargetFps(v === '60' ? 60 : 30)),
        h('h3', {}, '人面補光（暗環境用）'), seg('set-light', [['off', '關'], ['low', '低'], ['medium', '中'], ['auto', '自動']], a.cal.faceLight, (v) => a.calibration.update({ faceLight: v as FaceLightMode })),
        h('h3', {}, '校準'),
        h('p', { class: 'b-note', 'data-testid': 'set-cal-status' }, this.setupUi.calibrated ? '已校準。鏡頭位置、摺角或者擺位改變咗就要重新校準。' : this.setupUi.creaseOnly ? '已校準。畫面高度改變咗：開始展示前會請你再對準摺痕（唔使重新校準）。' : '未校準：而家只可以用模擬模式。'),
        h('div', { class: 'cs-row' },
          h('button', { class: 'btn', 'data-testid': 'set-recalibrate', type: 'button', onclick: () => { this.closeSheet(); if (ps.perf) ps.stopPerformance(); this.setup.mode = 'normal'; this.setupUi.recalibrate(); } }, this.setupUi.calibrated || this.setupUi.creaseOnly ? '重新校準' : '開始校準'),
          h('button', { class: 'btn', 'data-testid': 'set-advanced', type: 'button', onclick: () => { this.closeSheet(); if (ps.perf) ps.stopPerformance(); this.setup.mode = 'advanced'; this.setupUi.recalibrate(); } }, '進階校準')),
        h('h3', {}, '資料'),
        h('div', { class: 'cs-row' },
          h('button', { class: 'btn', 'data-testid': 'export-report', type: 'button', onclick: () => this.appUi.onExportReport() }, '匯出診斷報告'),
          // D08 review 1 B: the last calibration run's summary — also after 取消 or a reload (allow-list, R36)
          h('button', { class: 'btn', 'data-testid': 'export-cal-summary', type: 'button', onclick: () => { const sum = this.setup.vcalLastSummary(); if (!sum) return toast('未有校準記錄可以匯出。'); downloadJson(`spatial-calibration-summary-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, sum); } }, '匯出校準摘要'),
          this.clearArmed
            ? h('button', { class: 'btn danger', 'data-testid': 'set-clear-confirm', type: 'button', onclick: () => this.clearData() }, '確認清除（校準同偏好會刪除）')
            : h('button', { class: 'btn danger', 'data-testid': 'set-clear', type: 'button', onclick: () => { this.clearArmed = true; this.sheetKey = ''; this.renderSheet(); } }, '清除本機資料')),
        h('p', { class: 'b-note' }, '診斷報告只包含數值（唔包含影像或人面資料），只會儲存喺你部機。'),
        h('h3', {}, '進階'),
        h('div', { class: 'cs-row' },
          h('button', { class: 'btn', 'data-testid': 'set-import', type: 'button', onclick: () => this.appUi.openImport() }, '匯入角色（VRM / GLB）'),
          h('button', { class: 'btn', 'data-testid': 'toggle-dev', type: 'button', 'aria-pressed': String(a.cal.developerMode), onclick: () => { a.calibration.update({ developerMode: !a.cal.developerMode }); this.closeSheet(); this.render(); } }, a.cal.developerMode ? '關閉開發者模式' : '開發者模式')),
        h('h3', {}, '授權'),
        h('p', { class: 'b-note', 'data-testid': 'set-credits' }, `角色：${CHARACTERS.map((c) => c.credit).join('、')}。${LIBRARY_CREDIT}`),
      );
    }
    this.sync();
  }
  private clearData(): void {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('spatial-hologram.')) localStorage.removeItem(k);
    } catch { /* private mode */ }
    location.reload();
  }

  // ------------------------------------------------------------------ state → controls (no rebuild)
  private sync(): void {
    const a = this.app;
    const ps = this.ps;
    const pressed = (el: HTMLElement | undefined, on: boolean, attr = 'aria-pressed') => {
      if (!el) return;
      const v = String(on);
      if (el.getAttribute(attr) !== v) el.setAttribute(attr, v);
    };
    // builder
    this.bSections.forEach((s, i) => (s.hidden = i !== this.bStep));
    this.bStepLabel.textContent = `${this.bStep + 1}/3`;
    this.bTitle.textContent = STEP_TITLE[this.bStep];
    this.bSim.hidden = !this.simOnly;
    this.bNext.hidden = this.bStep === 2;
    this.bGo.hidden = this.bStep !== 2;
    for (const s of SCENES) pressed(this.sceneCards[s.id], ps.consumerScene === s.id);
    for (const c of CHARACTERS) {
      const card = this.charCards[c.id];
      const loading = a.loadingUrl === c.url && a.characterDownload?.state === 'loading';
      pressed(card.btn, !a.importedCharacter && a.characterUrl === c.url && a.characterState === 'ready');
      card.btn.classList.toggle('loading', loading);
      card.bar.style.width = loading ? `${Math.round(a.characterProgress * 100)}%` : '0%';
    }
    // D07 R33: the requested download (characterDownload) is reported separately from the character on stage
    const dl = a.characterDownload;
    const err = dl?.state === 'error' || a.characterState === 'error';
    const fetched = dl && !this.cachedChars.has(dl.url) ? CHARACTERS.find((c) => c.url === dl.url) : undefined; // not the user's own file, not one already on the phone
    const text = dl?.state === 'loading' ? (fetched ? `下載角色中… ${Math.round(a.characterProgress * 100)}%（第一次約 ${fetched.mb} MB，之後離線都用得）` : '載入角色中…')
      : dl?.state === 'error' ? a.characterFailure
      : a.characterState === 'error' ? `載入失敗：${a.characterError || '網絡問題'}` : '';
    if (this.charState.textContent !== text) this.charState.textContent = text;
    this.charRetry.hidden = !err;
    const credit = a.importedCharacter && !a.loadingUrl ? '' : CHARACTERS.find((c) => c.url === (a.loadingUrl || a.characterUrl))?.credit ?? '';
    if (this.charCredit.textContent !== credit) this.charCredit.textContent = credit;
    // D07 R33: a new failure brings the message + 再試一次 into the builder body's visible area (the body scrolls,
    // the builder never moves over the character / the crease)
    const errKey = err && !this.builder.hidden && this.bStep === 1 ? `${dl?.url ?? ''}|${text}` : '';
    if (errKey && errKey !== this.errKey) this.charRetry.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.errKey = errKey;
    // 已下載 (in the offline cache) / 需要連線 (not cached while offline) — from the Cache Storage, no request
    for (const c of CHARACTERS) {
      const tag = this.cacheTags[c.id];
      const t = this.cachedChars.has(c.url) ? '已下載' : !navigator.onLine ? '需要連線' : '';
      if (tag && tag.textContent !== t) tag.textContent = t;
    }
    for (const k of Object.keys(this.catTabs)) pressed(this.catTabs[k], k === this.cat, 'aria-selected');
    const want = MOTION_CATS[this.cat];
    if (this.motionRow.dataset.cat !== this.cat) {
      this.motionRow.dataset.cat = this.cat;
      this.motionRow.replaceChildren(...want.map((m) => this.motionChips[m]));
    }
    const cur = ps.hero === 'static' ? ps.charMotion : ps.charMotion;
    for (const [m, el] of Object.entries(this.motionChips)) pressed(el, cur === m);
    const trackingOk = !this.simOnly;
    const tr = this.switches['opt-tracking'];
    if (tr) {
      tr.disabled = !trackingOk;
      pressed(tr, trackingOk && this.draft.tracking, 'aria-checked');
      const sub = tr.parentElement?.querySelector('small');
      const text = trackingOk ? '用前置鏡頭跟住你嘅視點（立體效果嚟源）' : '未校準：模擬模式冇頭部追蹤（主畫面撳「未校準」去校準）';
      if (sub && sub.textContent !== text) sub.textContent = text;
    }
    pressed(this.switches['opt-watch'], ps.watchViewer, 'aria-checked');
    pressed(this.switches['opt-eyes'], ps.eyeFollow, 'aria-checked');
    pressed(this.switches['opt-controls'], this.draft.controls, 'aria-checked');
    this.adv.hidden = !this.advOpen;
    this.advBtn.setAttribute('aria-expanded', String(this.advOpen));
    for (const [k, b] of Object.entries(this.qBtns)) pressed(b, a.perf.preference === k);
    for (const [k, b] of Object.entries(this.fpsBtns)) pressed(b, String(a.targetFps) === k);
    // show bar
    const play = this.barBtns['bar-play'];
    if (play) {
      const label = a.playing ? '暫停' : '播放';
      if (play.lastElementChild?.textContent !== label) {
        play.replaceChildren(icon(a.playing ? 'pause' : 'play'), h('span', {}, label));
        play.setAttribute('aria-label', label);
      }
    }
    pressed(this.barBtns['bar-switch'], this.sheetKind === 'switch');
    pressed(this.barBtns['bar-more'], this.sheetKind === 'settings');
    // switch sheet state
    if (this.sheetKind === 'switch') {
      for (const c of CHARACTERS) pressed(this.sheet.querySelector<HTMLElement>(`[data-testid="sw-char-${c.id}"]`) ?? undefined, !a.importedCharacter && a.characterUrl === c.url);
      for (const m of [...ACTION_MOTIONS, ...DANCE_MOTIONS]) pressed(this.sheet.querySelector<HTMLElement>(`[data-testid="sw-motion-${motionId(m)}"]`) ?? undefined, cur === m);
      pressed(this.sheet.querySelector<HTMLElement>('[data-testid="sw-watch"]') ?? undefined, ps.watchViewer);
    }
  }
}
