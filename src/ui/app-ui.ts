/**
 * User Interface — minimal, hideable chrome. Every control is wired to a real function.
 */
import { type App, type SceneId } from '../app';
import { BACKDROPS, BACKDROP_LABEL, DEPTH_TESTS, DEPTH_TEST_LABEL, HEROES, HERO_LABEL, STAGE_LABEL, STAGE_STYLES, type ProofScene } from '../scenes/proof-scene';
import type { QualityPreference } from '../perf/adaptive-performance';
import { RESOLUTION_PROFILES } from '../camera/camera-engine';
import type { CameraRole, FaceLightMode, KeepOutMode, PreprocessMode, ResolutionProfileId } from '../calibration/calibration';
import type { TrackingMode } from '../tracking/tracking-manager';
import { attachFoldLine, buildCalibrationPanel } from './calibration-panel';
import { DiagnosticsOverlay } from './diagnostics-overlay';
import { h, icon, toast } from './dom';
import { resetOnboarding, showOnboarding } from './onboarding';
import { turnZone } from './turn-zone';

type SheetId = 'scenes' | 'motion' | 'tracking' | 'calibrate' | 'settings';

const SCENES: { id: SceneId; title: string; sub: string; dev?: boolean }[] = [
  { id: 'proof', title: '00 · 參考舞台', sub: '點陣舞台 · 靜止／跳舞角色 · 幾何驗證物件' },
  { id: 'depth', title: '00b · 立體感測試', sub: '光球繞角色 · 跨摺位長柱 · 彩色立方體 · 三個深度' },
  { id: 'lab', title: '01 · Geometry Lab', sub: 'Projection validation (developer)', dev: true },
  // v1 character scenes use the rejected composition (grid floor, particles) → developer-only until GATE-R7
  { id: 'dancer', title: '02 · Holographic Dancer', sub: 'v1 composition (developer)', dev: true },
  { id: 'companion', title: '03 · Spatial Companion', sub: 'v1 composition (developer)', dev: true },
];
const MODES: { id: TrackingMode; sub: string }[] = [
  { id: 'LIVE CAMERA', sub: 'Front camera, on-device' },
  { id: 'MANUAL SIMULATION', sub: 'Drag a virtual eye' },
  { id: 'STATIC VIEW', sub: 'Fixed default viewpoint' },
];

const fmtAb = (x: { frames: number; faces: number }) => (x.frames ? `${((x.faces / x.frames) * 100).toFixed(0)}% of ${x.frames}` : 'no data');

export class AppUI {
  private sheet = h('div', { class: 'sheet', role: 'dialog' });
  private openSheet: SheetId | null = null;
  private modeChip = h('div', { class: 'chip', 'data-testid': 'mode-chip' });
  private offlineChip = h('div', { class: 'chip offline', 'data-testid': 'offline-chip' });
  private warnChip = h('div', { class: 'chip warn', style: 'display:none' });
  private playBtn!: HTMLButtonElement;
  private diag: DiagnosticsOverlay;
  private simpad = h('div', { class: 'simpad' });
  private calibSync: (() => void) | null = null;
  private sceneBeforeCalib: SceneId | null = null;
  private veil = h('div', { class: 'veil', style: 'display:none' }, h('div', { class: 'spin' }));
  private fileInput = h('input', { type: 'file', accept: '.vrm,.glb,.gltf,model/gltf-binary', style: 'display:none' }) as HTMLInputElement;

  constructor(private app: App) {
    this.diag = new DiagnosticsOverlay(app);
    document.body.append(
      h('div', { class: 'hud-top' }, this.modeChip, this.warnChip, h('div', { class: 'spacer' }), this.offlineChip),
      this.buildDock(),
      h('button', { class: 'restore', 'aria-label': '顯示操作介面 Show controls', 'data-testid': 'restore-ui', onclick: () => this.setHidden(false) }, icon('show')),
      this.sheet,
      this.simpad,
      this.diag.el,
      attachFoldLine(app),
      this.veil,
      this.fileInput,
    );
    this.buildSimPad();
    this.fileInput.addEventListener('change', () => this.importModel());
    this.attachCanvasGestures();
    app.on((w) => this.onApp(w));
    this.refresh();
    // Consumer flow (home + Spatial Setup Assistant) replaces the old English onboarding.
  }

  /** set by main.ts: opens the Spatial Setup Assistant */
  onRecalibrate: () => void = () => {};
  /** set by main.ts: builds the spatial diagnostics report */
  onExportReport: () => void = () => {};
  /** Directive 06: the consumer shell handles a tap on empty stage space (true = handled) */
  onEmptyTap: (() => boolean) | null = null;
  /** U2: may a finger on the empty floor turn the character now? (the show and its builder, not the calibration steps) */
  floorTurns: (() => boolean) | null = null;

  private buildDock(): HTMLElement {
    const b = (name: string, label: string, run: () => void, testid?: string) =>
      h('button', { 'aria-label': label, title: label, onclick: run, 'data-testid': testid ?? name }, icon(name));
    this.playBtn = b('pause', 'Pause', () => this.app.togglePlay(), 'play') as HTMLButtonElement;
    const dev = (el: HTMLElement) => (el.setAttribute('data-dev', ''), el);
    return h('nav', { class: 'dock', 'aria-label': 'Controls' },
      b('scenes', '場景 Scenes', () => this.toggleSheet('scenes')),
      this.playBtn,
      dev(b('motion', 'Motion', () => this.toggleSheet('motion'))),
      dev(b('eye', 'Tracking mode', () => this.toggleSheet('tracking'), 'tracking')),
      h('span', { class: 'sep' }),
      h('button', { 'aria-label': '重新校準', title: '重新校準', onclick: () => { this.closeSheet(); this.onRecalibrate(); }, 'data-testid': 'recalibrate' }, icon('calibrate')),
      dev(b('calibrate', 'Calibrate (advanced)', () => this.toggleSheet('calibrate'), 'calibrate')),
      b('settings', '設定 Settings', () => this.toggleSheet('settings')),
      b('hide', '隱藏介面', () => this.setHidden(true)),
    );
  }

  /** consumer show controls (Directive 04.2): settings sheet + model import */
  /** consumer show bar 設定: opens the settings sheet, a second tap closes it (same as the dock) */
  toggleSettings(): void {
    this.toggleSheet('settings');
  }
  openImport(): void {
    this.fileInput.click();
  }

  setHidden(hidden: boolean): void {
    if (hidden) this.closeSheet();
    document.body.classList.toggle('ui-hidden', hidden);
  }

  private toggleSheet(id: SheetId): void {
    if (this.openSheet === id) return this.closeSheet();
    this.closeSheet();
    this.openSheet = id;
    this.app.covered = id !== 'calibrate'; // T1 state C: a sheet over the stage draws at ≤ 20 fps (calibration keeps its rate)
    this.sheet.setAttribute('data-sheet', id);
    if (id === 'calibrate') {
      document.body.classList.add('calibrating');
      if (this.app.active.id !== 'lab') {
        this.sceneBeforeCalib = this.app.active.id;
        this.app.setScene('lab');
      }
      this.calibSync = buildCalibrationPanel(this.app, this.sheet, () => this.closeSheet());
    } else this.renderSheet();
    this.sheet.classList.add('open');
    document.querySelectorAll('.dock button').forEach((el) => el.removeAttribute('aria-pressed'));
    document.querySelector(`.dock [data-testid="${id}"]`)?.setAttribute('aria-pressed', 'true');
  }

  closeSheet(): void {
    if (this.openSheet === 'calibrate') {
      document.body.classList.remove('calibrating');
      this.calibSync = null;
      if (this.sceneBeforeCalib) this.app.setScene(this.sceneBeforeCalib);
      this.sceneBeforeCalib = null;
    }
    this.openSheet = null;
    this.app.covered = false;
    this.sheet.classList.remove('open');
    document.querySelectorAll('.dock button').forEach((el) => el.removeAttribute('aria-pressed'));
  }

  private renderSheet(): void {
    const a = this.app;
    const s = this.sheet;
    s.innerHTML = '';
    const title = (t: string) => h('h2', {}, t, h('button', { class: 'x', 'aria-label': 'Close', onclick: () => this.closeSheet() }, '×'));
    const card = (t: string, sub: string, on: boolean, run: () => void, testid?: string) =>
      h('button', { class: 'card', 'aria-pressed': String(on), onclick: run, 'data-testid': testid }, h('b', {}, t), h('span', {}, sub));
    switch (this.openSheet) {
      case 'scenes':
        s.append(title('場景'), h('div', { class: 'cards' }, ...SCENES.filter((x) => !x.dev || a.cal.developerMode).map((x) =>
          card(x.title, x.sub, a.active.id === x.id, () => { a.setScene(x.id); this.renderSheet(); }, `scene-${x.id}`))));
        if (a.active.id === 'proof' || a.active.id === 'depth') {
          // Reference Stage switches (Directive 03 §5/§6): same object, position, eye, calibration,
          // hinge and scale — only the backdrop / hero changes
          const ps = a.active as ProofScene;
          s.append(
            h('h3', {}, '背景'),
            h('div', { class: 'seg', 'data-testid': 'backdrops' }, ...BACKDROPS.map((b) =>
              h('button', { 'aria-pressed': String(ps.backdrop === b), 'data-testid': `backdrop-${b}`, onclick: () => { ps.setBackdrop(b); this.renderSheet(); } }, BACKDROP_LABEL[b]))),
            h('h3', {}, '主角'),
            h('div', { class: 'seg', 'data-testid': 'heroes' }, ...HEROES.map((x) =>
              h('button', { 'aria-pressed': String(ps.hero === x), 'data-testid': `hero-${x}`, onclick: () => {
                ps.setHero(x);
                if (x !== 'geometry' && a.characterState === 'idle') a.loadPreferredCharacter();
                this.renderSheet();
              } }, HERO_LABEL[x]))));
          // Directive 04 WP-08: A/B switches — geometry, eye, calibration and scale stay identical
          const seg2 = <T extends string | boolean>(id: string, opts: readonly T[], cur: T, label: (o: T) => string, set: (o: T) => void) =>
            h('div', { class: 'seg', 'data-testid': id }, ...opts.map((o) =>
              h('button', { 'aria-pressed': String(cur === o), 'data-testid': `${id}-${String(o)}`, onclick: () => { set(o); this.renderSheet(); } }, label(o))));
          s.append(
            h('h3', {}, '舞台'), seg2('stage', STAGE_STYLES, ps.stageStyle, (o) => STAGE_LABEL[o], (o) => ps.setStageStyle(o)),
            h('h3', {}, '接觸陰影'), seg2('shadows', [true, false] as const, ps.shadowsOn, (o) => (o ? '開' : '關'), (o) => ps.setShadows(o)),
            h('h3', {}, '深度參考柱'), seg2('depthrefs', [true, false] as const, ps.depthRefsOn, (o) => (o ? '開' : '關'), (o) => ps.setDepthRefs(o)),
            h('h3', {}, '視點（診斷）'), seg2('viewpoint', ['centre', 'left', 'right'] as const, a.viewpoint, (o) => (o === 'centre' ? '雙眼中心' : o === 'left' ? '左眼' : '右眼'), (o) => (a.viewpoint = o)),
          );
          if (a.viewpoint !== 'centre') s.append(h('p', { class: 'note', 'data-testid': 'mono-note' }, '單眼模式只供比較：用單一視點渲染時，用一隻眼睇或者拍片會覺得立體感更強，因為冇兩隻眼之間嘅衝突。正常使用請保持『雙眼中心』。'));
          if (a.active.id === 'depth')
            s.append(
              h('h3', {}, '測試'), seg2('depthtests', DEPTH_TESTS, ps.depthTest, (o) => DEPTH_TEST_LABEL[o], (o) => ps.setDepthTest(o)),
              h('button', { class: 'btn', 'data-testid': 'depth-pause', 'aria-pressed': String(ps.paused), onclick: () => { ps.paused = !ps.paused; this.renderSheet(); } }, ps.paused ? '繼續動畫' : '暫停動畫（追蹤照常）'));
          if (ps.hero !== 'geometry' && !ps.showingCharacter && (a.active.id === 'proof' || ps.depthTest === 'sphere')) s.append(h('p', { class: 'note' }, a.characterState === 'error' ? '角色載入失敗，暫時顯示幾何人形。' : '角色載入中…（暫時顯示幾何人形）'));
          if (ps.hero === 'geometry')
            s.append(h('h3', {}, '驗證物件'), h('div', { class: 'seg', 'data-testid': 'proof-variants' }, ...a.active.motions().map((m) =>
              h('button', { 'aria-pressed': String(a.active.currentMotion() === m), onclick: () => { a.active.setMotion(m); this.renderSheet(); } }, m))));
        }
        break;
      case 'motion': {
        const ms = a.active.motions();
        s.append(title(`Motion — ${a.active.title}`));
        if (a.characterState === 'loading' && a.active.id !== 'lab') s.append(h('p', { class: 'note' }, 'Loading character…'));
        else if (!ms.length) s.append(h('p', { class: 'note' }, 'This model has no selectable motions.'));
        s.append(h('div', { class: 'seg' }, ...ms.map((m) =>
          h('button', { 'aria-pressed': String(a.active.currentMotion() === m), onclick: () => { a.active.setMotion(m); this.renderSheet(); } }, m))));
        break;
      }
      case 'tracking': {
        s.append(title('Tracking mode'), h('div', { class: 'cards' }, ...MODES.map((m) =>
          card(m.id, m.sub, a.tracking.mode === m.id, async () => { await a.setTrackingMode(m.id); this.renderSheet(); }, `mode-${m.id.split(' ')[0].toLowerCase()}`))));
        const st = a.tracking.stats;
        if (a.tracking.mode === 'LIVE CAMERA') {
          s.append(h('p', { class: `note ${st.status === 'error' ? 'warn' : ''}` }, `Status: ${st.status}${st.statusDetail ? ` — ${st.statusDetail}` : ''}`));
          const del = h('div', { class: 'seg' }, ...(['CPU', 'GPU'] as const).map((d) =>
            h('button', { 'aria-pressed': String(a.tracking.tracker.delegate === d), onclick: async () => {
              try { await a.tracking.tracker.load(d); toast(`Inference delegate: ${a.tracking.tracker.delegate}`); } catch (e) { toast(String(e), 'error'); }
              this.renderSheet();
            } }, `${d} inference`)));
          s.append(h('h3', {}, 'Inference delegate'), del, h('p', { class: 'note' }, 'CPU (WASM SIMD) is the default; GPU falls back to CPU automatically if it fails.'));
        }
        this.cameraSection(s);
        s.append(h('p', { class: 'note' }, 'Camera frames are processed in memory on this device only — never uploaded or saved.'));
        break;
      }
      case 'settings': {
        const q = h('div', { class: 'seg' }, ...(['auto', 'high', 'medium', 'low'] as QualityPreference[]).map((p) =>
          h('button', { 'aria-pressed': String(a.perf.preference === p), onclick: () => { a.setQualityPreference(p); this.renderSheet(); } }, ({ auto: '自動', high: '高', medium: '中', low: '低' } as Record<string, string>)[p])));
        const info = a.character.info;
        // ---- consumer settings (no technical parameters) ----
        s.append(
          title('設定'),
          h('h3', {}, '畫質'), q,
          h('h3', {}, '幀率'),
          h('div', { class: 'seg', 'data-testid': 'fps-choice' }, ...([30, 60] as const).map((f) =>
            h('button', { 'data-testid': `fps-${f}`, 'aria-pressed': String(a.targetFps === f), onclick: () => { a.setTargetFps(f); this.renderSheet(); } }, f === 30 ? '省電 30 FPS' : '流暢 60 FPS'))),
          h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: () => this.fileInput.click(), 'data-testid': 'import-model' }, '匯入角色（VRM / GLB）'),
            h('button', { class: 'btn', onclick: () => this.immersive() }, '沉浸模式')),
          h('div', { class: 'row' },
            h('button', { class: 'btn', 'data-testid': 'export-report', onclick: () => this.onExportReport() }, '匯出空間診斷報告'),
            h('button', { class: 'btn', onclick: () => { a.calibration.update({ setupComplete: false, deviceConfirmed: false, cameraSideWhenUp: 'unknown' }); this.closeSheet(); this.onRecalibrate(); } }, '重新設定')),
          h('h3', {}, '人面補光（暗環境用）'),
          h('div', { class: 'seg', 'data-testid': 'consumer-face-light' }, ...(['off', 'low', 'medium', 'auto'] as FaceLightMode[]).map((o) =>
            h('button', { 'aria-pressed': String(a.cal.faceLight === o), onclick: () => { a.calibration.update({ faceLight: o }); this.renderSheet(); } }, ({ off: '關', low: '低', medium: '中', auto: '自動' } as Record<string, string>)[o]))),
          h('p', { class: 'note' }, '診斷報告只包含數值（唔包含任何影像或人面資料），只會儲存喺你部機，由你決定係咪分享。'),
          h('div', { class: 'row' }, h('label', {}, '開發者模式'), h('button', { class: 'btn', 'data-testid': 'toggle-dev', 'aria-pressed': String(a.cal.developerMode), onclick: () => { a.calibration.update({ developerMode: !a.cal.developerMode }); this.renderSheet(); } }, a.cal.developerMode ? '關閉' : '開啟')),
        );
        if (!a.cal.developerMode) break;
        s.append(
          h('h2', { style: 'margin-top:18px' }, 'Developer'),
          h('h3', {}, 'Render quality'), q,
          h('p', { class: 'note mono' }, `Current L${a.perf.current.level}: particles ${a.perf.current.particles}, shadows ${a.perf.current.shadows}, reflection ${a.perf.current.reflection ? 'on' : 'off'}, pixel ratio ≤ ${a.perf.current.pixelRatioCap}, tracking ${a.tracking.stats.rateHz} Hz (${a.tracking.stats.rateState})`),
          h('h3', {}, 'Character'),
          h('p', { class: 'note' }, info ? `${info.name} — ${info.author} · ${info.license}` : a.characterState === 'loading' ? 'Loading…' : 'Not loaded (opens with Dancer / Companion).'),
          h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: () => this.fileInput.click(), 'data-testid': 'import-model' }, 'Import VRM / GLB…'),
            h('button', { class: 'btn', onclick: () => void a.loadCharacter('characters/seed-san.vrm', 'Seed-san') }, 'Default character')),
          h('p', { class: 'note' }, 'Imported models stay on this device (not uploaded). Use only models you have the rights to.'),
          h('h3', {}, 'Display'),
          h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: () => this.immersive() }, 'Immersive / fullscreen'),
            h('button', { class: 'btn', onclick: () => { this.diag.toggle(); this.renderSheet(); }, 'data-testid': 'toggle-diagnostics' }, this.diag.visible ? 'Hide diagnostics' : 'Developer diagnostics'),
            h('button', { class: 'btn', onclick: () => { a.geometryViz.enabled = !a.geometryViz.enabled; this.renderSheet(); }, 'data-testid': 'toggle-geometry-viz' }, a.geometryViz.enabled ? 'Hide geometry view' : 'Geometry visualization')),
          h('h3', {}, 'Data'),
          h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: () => a.telemetry.export(a.diagnosticsSnapshot()) }, 'Export diagnostics JSON'),
            h('button', { class: 'btn', onclick: () => { resetOnboarding(); this.closeSheet(); showOnboarding({ enableCamera: async () => { await a.setTrackingMode('LIVE CAMERA'); return true; }, simulate: () => void a.setTrackingMode('MANUAL SIMULATION'), calibrate: () => this.toggleSheet('calibrate') }, true); } }, 'Replay old intro (dev)')),
          h('h3', {}, 'Offline'),
          h('p', { class: 'note mono', 'data-testid': 'offline-detail' }, `${a.offline.label()}${a.offline.state.kind === 'ready' ? ` · ${a.offline.state.total} files · v${a.offline.state.version}` : ''}${a.offline.persisted === false ? ' · storage may be evicted by iOS' : ''}`),
          ...(a.offline.updateAvailable ? [h('button', { class: 'btn primary', onclick: () => a.offline.applyUpdate() }, 'Update available — reload')] : []),
          h('p', { class: 'note' }, 'Character: “Seed-san” © VirtualCast, Inc. — VRM Public License 1.0. Face model: Google MediaPipe (Apache-2.0).'),
        );
        break;
      }
    }
  }

  /** WP-UDC camera selection, identification, input profile, framing test, face light */
  private cameraSection(s: HTMLElement): void {
    const a = this.app;
    const t = a.tracking;
    const cal = a.cal;
    const live = t.mode === 'LIVE CAMERA' && t.camera.state === 'active';
    const seg = <T extends string>(opts: readonly T[], cur: T, label: (o: T) => string, set: (o: T) => void, testid?: string) =>
      h('div', { class: 'seg', 'data-testid': testid }, ...opts.map((o) => h('button', { 'aria-pressed': String(cur === o), onclick: () => { set(o); this.renderSheet(); } }, label(o))));
    s.append(h('h3', {}, 'Camera'));
    const st = t.camera.settings;
    const id = t.identity;
    s.append(h('p', { class: 'note mono', 'data-testid': 'camera-actual' }, live && st
      ? `Active: ${st.label || 'unlabeled'} · role ${id.role.toUpperCase()}${id.identified ? '' : ' (NOT IDENTIFIED)'} · actual ${st.width ?? '?'}×${st.height ?? '?'} @ ${st.frameRate?.toFixed(0) ?? '?'} fps (requested ${RESOLUTION_PROFILES[cal.resolutionProfile].label.split(' ').slice(-1)[0]}) · facing ${st.facingMode ?? 'UNAVAILABLE'}`
      : 'Camera not running — start LIVE CAMERA to list devices and read actual settings.'));
    if (live && st) s.append(h('p', { class: 'note mono' }, `Browser-reported capabilities: ${st.capabilityKeys.join(', ') || 'UNAVAILABLE'} · framing/zoom controls exposed to web: ${st.framingControls.join(', ') || 'none'}`));
    // device list with explicit user identification (never assume facingMode:user = inner)
    if (t.camera.devices.length) {
      const list = h('div', { class: 'cams' });
      for (const d of t.camera.devices) {
        const assigned = cal.cameraAssignments[d.deviceId]?.role;
        const isActive = st?.deviceId === d.deviceId;
        list.append(h('div', { class: 'row' },
          h('span', { class: 'note', style: 'flex:1 1 160px' }, `${isActive ? '● ' : ''}${d.label}${assigned ? ` → ${assigned}` : ''}`),
          h('button', { class: 'btn', onclick: async () => { a.calibration.update({ cameraSelection: `device:${d.deviceId}` }); await t.startCamera(); this.renderSheet(); } }, isActive ? 'Previewing' : 'Use / preview'),
          ...(isActive ? (['inner', 'outer', 'other'] as CameraRole[]).map((r) => h('button', { class: 'btn', 'aria-pressed': String(assigned === r), onclick: () => {
            // a role belongs to exactly one device
            const next = Object.fromEntries(Object.entries(a.cal.cameraAssignments).filter(([, v]) => v.role !== r));
            a.calibration.update({ cameraAssignments: { ...next, [d.deviceId]: { role: r, label: d.label } } });
            toast(`This camera is now the ${r.toUpperCase()} camera (its own calibration profile).`);
            this.renderSheet();
          } }, `This is ${r}`)) : [])));
      }
      s.append(h('p', { class: 'note' }, 'Preview each camera (Developer diagnostics shows the live image) and mark which one is the inner under-display camera.'), list);
    }
    s.append(h('div', { class: 'row' }, h('label', {}, cal.cameraSelection.startsWith('device:') ? 'Selection (specific device)' : 'Selection'),
      seg(['auto', 'inner', 'outer', 'other'] as const, (cal.cameraSelection.startsWith('device:') ? '' : cal.cameraSelection) as 'auto', (o) => (o === 'auto' ? 'Auto (front)' : o), async (o) => { a.calibration.update({ cameraSelection: o }); if (t.mode === 'LIVE CAMERA') await t.startCamera(); })));
    s.append(h('h3', {}, 'Input profile (requested — actual shown above)'),
      seg(['A', 'B', 'C', 'D'] as ResolutionProfileId[], cal.resolutionProfile, (o) => RESOLUTION_PROFILES[o].label, async (o) => { a.calibration.update({ resolutionProfile: o }); if (t.mode === 'LIVE CAMERA') await t.startCamera(); }, 'res-profiles'));
    if (live) {
      const stt = t.stats;
      s.append(h('p', { class: 'note mono', 'data-testid': 'camera-metrics' }, `detection ${(stt.detectionRate * 100).toFixed(0)}% · tracking ${stt.hz} Hz · capture ${stt.captureFps ?? 'UNAVAILABLE'} fps · dropped ${stt.droppedFrames} · losses ${stt.lossCount} · recovery ${stt.meanRecoveryMs === null ? '—' : `${stt.meanRecoveryMs.toFixed(0)} ms`} · jitter ${stt.landmarkJitterMm === null ? '—' : `${stt.landmarkJitterMm.toFixed(1)} mm (est.)`}`));
    }
    // framing integrity (Center Stage / auto framing)
    const fr = t.framing;
    s.append(h('h3', {}, 'Framing integrity (Center Stage / auto-framing test)'),
      h('p', { class: `note ${fr.verdict === 'DYNAMIC_CROP_DETECTED' ? 'warn' : ''}`, 'data-testid': 'framing-verdict' }, `${fr.verdict}${fr.detail ? ` — ${fr.detail}` : ''}`),
      h('button', { class: 'btn', disabled: !live || fr.verdict === 'RUNNING', onclick: () => { if (!t.startFramingTest()) toast('Start LIVE CAMERA first.', 'error'); this.renderSheet(); } }, fr.verdict === 'RUNNING' ? `Running… ${(fr.progress * 100).toFixed(0)}%` : 'Run 8-second test'),
      h('p', { class: 'note' }, 'Keep the phone still and move your head left/right. If the background moves, the camera is re-framing. Whether iOS applies Center Stage to Safari camera streams is UNVERIFIED; this test measures it. If detected, turn Center Stage off in Control Center → camera/video controls (if offered for Safari) and re-run.'));
    // face light, keep-out, preprocessing
    s.append(h('h3', {}, 'Face light (display-assisted illumination)'),
      seg(['off', 'low', 'medium', 'auto'] as FaceLightMode[], cal.faceLight, (o) => o.toUpperCase(), (o) => a.calibration.update({ faceLight: o }), 'face-light'),
      h('p', { class: 'note' }, 'Lights only the lower display’s outer edges; a web page cannot change system brightness. Effect on tracking must be A/B-measured on the device.'),
      h('div', { class: 'row' }, h('label', {}, 'Camera area'), seg(['none', 'black', 'dim'] as KeepOutMode[], cal.keepOut, (o) => (o === 'none' ? 'Normal' : o === 'black' ? 'Black patch' : 'Dim patch'), (o) => a.calibration.update({ keepOut: o }))),
      h('div', { class: 'row' }, h('label', {}, 'Low-light preprocessing'), seg(['off', 'normalize'] as PreprocessMode[], cal.preprocess, (o) => (o === 'off' ? 'Off' : 'Normalize'), (o) => a.calibration.update({ preprocess: o }))),
      h('p', { class: 'note mono', 'data-testid': 'ab-stats' }, `A/B detection: off ${fmtAb(t.abStats.off)} · normalize ${fmtAb(t.abStats.normalize)}${t.canvasFilterSupported ? '' : ' · canvas filter UNSUPPORTED here (normalize = no-op)'}`));
  }

  private async immersive(): Promise<void> {
    const el = document.documentElement;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
      else throw new Error('unsupported');
    } catch {
      toast('This browser does not allow fullscreen here. For a chrome-free view, use Share → Add to Home Screen.', 'info', 6000);
    }
    this.setHidden(true); // the screen is kept on by the consumer shell in every hands-free step (screen-wake.ts)
  }

  private async importModel(): Promise<void> {
    const f = this.fileInput.files?.[0];
    this.fileInput.value = '';
    if (!f) return;
    if (f.size > 120 * 1024 * 1024) return toast('呢個檔案大過 120 MB，手機記憶體未必夠用，請揀細啲嘅角色檔案。', 'error', 6000);
    await this.app.loadCharacter(URL.createObjectURL(f), f.name.replace(/\.(vrm|glb|gltf)$/i, ''), true);
    if (this.app.active.id === 'lab') this.app.setScene('proof');
    this.renderSheet();
  }

  private buildSimPad(): void {
    const pad = h('div', { class: 'pad', 'data-testid': 'sim-pad' });
    const knob = h('div', { class: 'knob' });
    pad.append(knob);
    const z = h('input', { type: 'range', min: 12, max: 90, value: 30, 'aria-label': 'Simulated distance (cm)' }) as HTMLInputElement;
    const auto = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
    const t = this.app.tracking;
    const setFrom = (e: PointerEvent) => {
      const r = pad.getBoundingClientRect();
      const nx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const ny = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      auto.checked = false;
      t.simAuto = false;
      const d = this.app.layout.defaultEye;
      const span = this.app.layout.mode === 'dual' ? 0.3 : Math.max(0.3, this.app.layout.viewportM.w * 1.2);
      t.simEye = [(nx - 0.5) * span, Math.max(0.02, d[1] + (0.5 - ny) * span * 0.8), Number(z.value) / 100];
      knob.style.left = `${nx * 100}%`;
      knob.style.top = `${ny * 100}%`;
    };
    let drag = false;
    pad.addEventListener('pointerdown', (e) => { drag = true; pad.setPointerCapture(e.pointerId); setFrom(e); });
    pad.addEventListener('pointermove', (e) => drag && setFrom(e));
    pad.addEventListener('pointerup', () => (drag = false));
    z.addEventListener('input', () => {
      auto.checked = false;
      t.simAuto = false;
      t.simEye = [t.simEye[0], t.simEye[1], Number(z.value) / 100];
    });
    auto.addEventListener('change', () => (t.simAuto = auto.checked));
    knob.style.left = '50%';
    knob.style.top = '50%';
    this.simpad.append(h('b', {}, '模擬視點 SIMULATED'), pad, h('label', {}, '距離', z), h('label', {}, auto, ' 自動環繞'));
  }

  /**
   * Directive 05 gesture state machine on the stage canvas (one canvas spans both displays, and the
   * pointer is captured, so a drag continues across the fold):
   *   idle → pressed (one pointer) → dragging (> 12 px, started ON the character or below the crease) → released
   *   pressed → released without moving = tap (character greeting / butterfly / double tap = hide UI)
   *   a second finger, pointercancel or lost capture → cancelled (no tap, no rotation) until all fingers lift
   * A drag turns ONLY the character (horizontal, 360°, continuous); it never counts as a tap or a double tap.
   * UI elements sit above the canvas, so operating them never reaches this handler.
   */
  gesture: 'idle' | 'pressed' | 'dragging' | 'cancelled' = 'idle';
  private attachCanvasGestures(): void {
    const c = this.app.renderer.canvas;
    let down: { id: number; x: number; y: number; lastX: number; t: number; grab: boolean } | null = null;
    const pointers = new Set<number>();
    let lastTap = 0;
    // durations from the EVENT timestamps (input time), not handler time: a slow frame must not turn a tap into a long press
    let restoredByFirst = false;
    let lockNoticeShown = false;
    const RAD_PER_PX = (Math.PI * 2) / 360; // one full turn per 360 CSS px of horizontal drag
    const cancel = () => {
      if (this.gesture !== 'idle') this.gesture = pointers.size ? 'cancelled' : 'idle';
      down = null;
    };
    c.addEventListener('pointerdown', (e) => {
      pointers.add(e.pointerId);
      if (pointers.size > 1) return cancel(); // multi-touch: never a tap or a rotation
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, t: e.timeStamp, grab: this.app.grabsCharacter(e.clientX, e.clientY) || (!!this.floorTurns?.() && turnZone(this.app.layout, e.clientY)) };
      this.gesture = 'pressed';
      try {
        c.setPointerCapture(e.pointerId);
      } catch { /* synthetic pointer */ }
    });
    c.addEventListener('pointermove', (e) => {
      if (!down || e.pointerId !== down.id) return;
      if (this.gesture === 'pressed' && down.grab && Math.abs(e.clientX - down.x) > 12) {
        this.gesture = 'dragging'; // counted from the press point: the dead zone costs no angle
      }
      // a drag that cannot turn the character (developer mode keeps the fixed reference angle, AC-09):
      // say so once instead of silently ignoring the finger (Owner 2026-12-12)
      if (this.gesture === 'pressed' && !down.grab && !lockNoticeShown && Math.abs(e.clientX - down.x) > 24 && this.app.cal.developerMode) {
        lockNoticeShown = true;
        toast('開發者模式下角色固定喺參考角度，拖動唔會旋轉。', 'info', 8000, { label: '關閉開發者模式', run: () => this.app.calibration.update({ developerMode: false }) });
      }
      if (this.gesture === 'dragging') {
        this.app.rotateCharacter((e.clientX - down.lastX) * RAD_PER_PX);
        down.lastX = e.clientX;
      }
    });
    const end = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      const d = down;
      const state = this.gesture;
      if (!pointers.size) this.gesture = 'idle';
      if (!d || e.pointerId !== d.id || state !== 'pressed') {
        if (state === 'dragging') lastTap = 0; // a drag is never the first half of a double tap
        down = null;
        return;
      }
      down = null;
      const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y);
      const dur = e.timeStamp - d.t;
      if (moved > 12 || dur > 600) return;
      if (this.openSheet) return this.closeSheet();
      const now = e.timeStamp;
      if (now - lastTap < 320) {
        // a double tap whose first tap already restored the controls keeps them (no restore → re-hide)
        if (!restoredByFirst) this.setHidden(!document.body.classList.contains('ui-hidden'));
        lastTap = 0;
        return;
      }
      lastTap = now;
      restoredByFirst = false;
      const hit = this.app.tap(e.clientX, e.clientY);
      // Directive 06: in the consumer show one tap on empty space shows / hides the controls (and closes a sheet)
      if (!hit && this.onEmptyTap?.()) {
        restoredByFirst = true;
        return;
      }
      // immersive mode: one tap on empty space brings the controls back (Directive 04.2 WP-01)
      if (!hit && document.body.classList.contains('ui-hidden')) {
        this.setHidden(false);
        restoredByFirst = true;
      }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', (e) => {
      pointers.delete(e.pointerId);
      cancel();
      if (!pointers.size) this.gesture = 'idle';
    });
    c.addEventListener('lostpointercapture', (e) => {
      // capture lost without a pointerup (e.g. the system took the touch): end the gesture without a tap
      if (down && e.pointerId === down.id && pointers.has(e.pointerId)) {
        pointers.delete(e.pointerId);
        cancel();
        if (!pointers.size) this.gesture = 'idle';
      }
    });
  }

  private lastSheetTick = 0;
  private updateOffered = false;
  private replacedOffered = false;
  private onApp(what: string): void {
    // a new build is installed and waiting: offer the service worker's own reload (consumer-visible, once)
    if (what === 'offline' && this.app.offline.updateAvailable && (!this.updateOffered || (this.app.offline.replaced && !this.replacedOffered))) {
      this.replacedOffered = this.app.offline.replaced;
      this.updateOffered = true;
      if (!document.querySelector('.toast button')) toast('有新版本可以用。', 'info', 20000, { label: '重新載入', run: () => this.app.offline.applyUpdate() }); // an offer still on screen does the same
    }
    if (what === 'frame') {
      const now = performance.now();
      this.diag.update(now);
      // live readouts (hinge angle, camera metrics) refresh at 4 Hz — never per frame
      if (now - this.lastSheetTick > 250) {
        this.lastSheetTick = now;
        this.calibSync?.();
        const live = this.sheet.querySelector('[data-testid="camera-metrics"], [data-testid="framing-verdict"]');
        if (this.openSheet === 'tracking' && live && document.activeElement?.closest('.sheet') == null && this.app.tracking.framing.verdict === 'RUNNING') this.renderSheet();
      }
      return;
    }
    if (what === 'hinge') {
      const e = this.app.lastHingeEvent;
      const dev = this.app.cal.developerMode;
      if (e && e.kind === 'fallback') toast(dev ? `Hinge source ${e.from} failed (${e.reason}) → now using ${e.to}. Last reliable angle held during the switch.` : '角度感應暫時失效，已改用你確認嘅角度。', 'error', 7000);
      else if (dev && e && e.from && e.from !== e.to) toast(`Hinge angle source: ${e.to}`);
    }
    if (what === 'context-lost') toast('畫面暫時中斷，恢復緊…', 'error');
    if (what === 'context-restored') toast('畫面已經恢復。');
    // D07 R33: one Traditional-Chinese message; the builder also shows it with 再試一次 (the character on stage stays)
    if (what === 'character-error') toast(this.app.characterFailure, 'error', 6000);
    if (what === 'layout' || what === 'quality') this.calibSync?.();
    this.refresh();
    if (this.openSheet && this.openSheet !== 'calibrate' && (what === 'tracking' || what === 'character' || what === 'offline' || what === 'scene')) this.renderSheet();
  }

  private refresh(): void {
    const a = this.app;
    document.body.classList.toggle('dev', a.cal.developerMode);
    const st = a.tracking.stats;
    const mode = a.tracking.mode;
    this.modeChip.dataset.mode = mode;
    let sub = '';
    if (mode === 'LIVE CAMERA') {
      sub = ({ off: '', starting: 'starting', 'loading-model': 'loading model', tracking: 'tracking', searching: 'no face', lost: 'face lost', interrupted: 'interrupted', error: 'error' } as Record<string, string>)[st.status] ?? '';
    }
    const zhMode: Record<string, string> = { 'LIVE CAMERA': '鏡頭追蹤', 'MANUAL SIMULATION': '模擬（冇真實追蹤）', 'STATIC VIEW': '固定視點' };
    const zhSub: Record<string, string> = { tracking: '追蹤中', 'no face': '搵唔到人面', 'face lost': '人面離開', interrupted: '鏡頭中斷', error: '錯誤', starting: '開啟中', 'loading model': '載入中' };
    const dev = a.cal.developerMode;
    this.modeChip.replaceChildren(h('span', { class: 'dot' }), dev ? mode : zhMode[mode] ?? mode, sub ? h('span', { class: 'sub' }, `· ${dev ? sub : zhSub[sub] ?? sub}`) : '');
    const warn = mode === 'LIVE CAMERA' && st.status === 'error' ? '鏡頭用唔到' : mode === 'LIVE CAMERA' && st.lowLight ? '光線太暗' : '';
    this.warnChip.style.display = warn ? '' : 'none';
    this.warnChip.textContent = warn;
    this.offlineChip.dataset.ready = String(a.offline.state.kind === 'ready');
    this.offlineChip.replaceChildren(h('span', { class: 'dot' }), a.offline.label());
    this.playBtn.replaceChildren(icon(a.playing ? 'pause' : 'play'));
    this.playBtn.setAttribute('aria-label', a.playing ? 'Pause' : 'Play');
    this.simpad.classList.toggle('show', mode === 'MANUAL SIMULATION');
    this.veil.style.display = a.characterState === 'loading' && a.active.id !== 'lab' ? '' : 'none';
    if (mode === 'LIVE CAMERA' && st.status === 'error' && !this.errShown) {
      this.errShown = true;
      // Directive 06: no engine text for consumers; the setup steps explain a camera failure themselves
      if (a.cal.developerMode) toast(st.statusDetail || 'Camera error', 'error', 6000, { label: 'Use simulation', run: () => void a.setTrackingMode('MANUAL SIMULATION') });
      else if (document.body.dataset.setup === 'show') toast('鏡頭停咗（可能權限被拒絕，或者被其他 App 佔用）。', 'error', 8000, { label: '用模擬模式', run: () => void a.setTrackingMode('MANUAL SIMULATION') });
    }
    if (st.status !== 'error') this.errShown = false;
  }
  private errShown = false;
}
