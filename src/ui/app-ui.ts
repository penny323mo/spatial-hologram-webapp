/**
 * User Interface — minimal, hideable chrome. Every control is wired to a real function.
 */
import type { App, SceneId } from '../app';
import type { QualityPreference } from '../perf/adaptive-performance';
import type { TrackingMode } from '../tracking/tracking-manager';
import { attachFoldLine, buildCalibrationPanel } from './calibration-panel';
import { DiagnosticsOverlay } from './diagnostics-overlay';
import { h, icon, toast } from './dom';
import { resetOnboarding, showOnboarding } from './onboarding';

type SheetId = 'scenes' | 'motion' | 'tracking' | 'calibrate' | 'settings';

const SCENES: { id: SceneId; title: string; sub: string }[] = [
  { id: 'lab', title: '01 · Geometry Lab', sub: 'Projection validation' },
  { id: 'dancer', title: '02 · Holographic Dancer', sub: 'Stage, dance, light' },
  { id: 'companion', title: '03 · Spatial Companion', sub: 'Looks at you · tap to interact' },
];
const MODES: { id: TrackingMode; sub: string }[] = [
  { id: 'LIVE CAMERA', sub: 'Front camera, on-device' },
  { id: 'MANUAL SIMULATION', sub: 'Drag a virtual eye' },
  { id: 'STATIC VIEW', sub: 'Fixed default viewpoint' },
];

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
      h('button', { class: 'restore', 'aria-label': 'Show controls', onclick: () => this.setHidden(false) }, icon('show')),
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
    showOnboarding({
      enableCamera: async () => {
        await app.setTrackingMode('LIVE CAMERA');
        return app.tracking.camera.state === 'active';
      },
      simulate: () => void app.setTrackingMode('MANUAL SIMULATION'),
      calibrate: () => this.toggleSheet('calibrate'),
    });
  }

  private buildDock(): HTMLElement {
    const b = (name: string, label: string, run: () => void, testid?: string) =>
      h('button', { 'aria-label': label, title: label, onclick: run, 'data-testid': testid ?? name }, icon(name));
    this.playBtn = b('pause', 'Pause', () => this.app.togglePlay(), 'play') as HTMLButtonElement;
    return h('nav', { class: 'dock', 'aria-label': 'Controls' },
      b('scenes', 'Scenes', () => this.toggleSheet('scenes')),
      this.playBtn,
      b('motion', 'Motion', () => this.toggleSheet('motion')),
      b('eye', 'Tracking mode', () => this.toggleSheet('tracking'), 'tracking'),
      h('span', { class: 'sep' }),
      b('calibrate', 'Calibrate', () => this.toggleSheet('calibrate')),
      b('settings', 'Settings', () => this.toggleSheet('settings')),
      b('hide', 'Hide controls', () => this.setHidden(true)),
    );
  }

  setHidden(hidden: boolean): void {
    if (hidden) this.closeSheet();
    document.body.classList.toggle('ui-hidden', hidden);
  }

  private toggleSheet(id: SheetId): void {
    if (this.openSheet === id) return this.closeSheet();
    this.closeSheet();
    this.openSheet = id;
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

  private closeSheet(): void {
    if (this.openSheet === 'calibrate') {
      document.body.classList.remove('calibrating');
      this.calibSync = null;
      if (this.sceneBeforeCalib) this.app.setScene(this.sceneBeforeCalib);
      this.sceneBeforeCalib = null;
    }
    this.openSheet = null;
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
        s.append(title('Scenes'), h('div', { class: 'cards' }, ...SCENES.map((x) =>
          card(x.title, x.sub, a.active.id === x.id, () => { a.setScene(x.id); this.renderSheet(); }, `scene-${x.id}`))));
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
        s.append(h('p', { class: 'note' }, 'Camera frames are processed in memory on this device only — never uploaded or saved.'));
        break;
      }
      case 'settings': {
        const q = h('div', { class: 'seg' }, ...(['auto', 'high', 'medium', 'low'] as QualityPreference[]).map((p) =>
          h('button', { 'aria-pressed': String(a.perf.preference === p), onclick: () => { a.setQualityPreference(p); this.renderSheet(); } }, p[0].toUpperCase() + p.slice(1))));
        const info = a.character.info;
        s.append(
          title('Settings'),
          h('h3', {}, 'Render quality'), q,
          h('p', { class: 'note mono' }, `Current L${a.perf.current.level}: particles ${a.perf.current.particles}, shadows ${a.perf.current.shadows}, reflection ${a.perf.current.reflection ? 'on' : 'off'}, pixel ratio ≤ ${a.perf.current.pixelRatioCap}, tracking ${a.perf.current.trackingHz} Hz`),
          h('h3', {}, 'Character'),
          h('p', { class: 'note' }, info ? `${info.name} — ${info.author} · ${info.license}` : a.characterState === 'loading' ? 'Loading…' : 'Not loaded (opens with Dancer / Companion).'),
          h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: () => this.fileInput.click(), 'data-testid': 'import-model' }, 'Import VRM / GLB…'),
            h('button', { class: 'btn', onclick: () => void a.loadCharacter('characters/seed-san.vrm', 'Seed-san') }, 'Default character')),
          h('p', { class: 'note' }, 'Imported models stay on this device (not uploaded). Use only models you have the rights to.'),
          h('h3', {}, 'Display'),
          h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: () => this.immersive() }, 'Immersive / fullscreen'),
            h('button', { class: 'btn', onclick: () => { this.diag.toggle(); this.renderSheet(); }, 'data-testid': 'toggle-diagnostics' }, this.diag.visible ? 'Hide diagnostics' : 'Developer diagnostics')),
          h('h3', {}, 'Data'),
          h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: () => a.telemetry.export(a.diagnosticsSnapshot()) }, 'Export diagnostics JSON'),
            h('button', { class: 'btn', onclick: () => { resetOnboarding(); this.closeSheet(); showOnboarding({ enableCamera: async () => { await a.setTrackingMode('LIVE CAMERA'); return true; }, simulate: () => void a.setTrackingMode('MANUAL SIMULATION'), calibrate: () => this.toggleSheet('calibrate') }, true); } }, 'Replay intro')),
          h('h3', {}, 'Offline'),
          h('p', { class: 'note mono', 'data-testid': 'offline-detail' }, `${a.offline.label()}${a.offline.state.kind === 'ready' ? ` · ${a.offline.state.total} files · v${a.offline.state.version}` : ''}${a.offline.persisted === false ? ' · storage may be evicted by iOS' : ''}`),
          ...(a.offline.updateAvailable ? [h('button', { class: 'btn primary', onclick: () => a.offline.applyUpdate() }, 'Update available — reload')] : []),
          h('p', { class: 'note' }, 'Character: “Seed-san” © VirtualCast, Inc. — VRM Public License 1.0. Face model: Google MediaPipe (Apache-2.0).'),
        );
        break;
      }
    }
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
    this.setHidden(true);
    try {
      await (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<unknown> } }).wakeLock?.request('screen');
    } catch {
      /* not critical */
    }
  }

  private async importModel(): Promise<void> {
    const f = this.fileInput.files?.[0];
    this.fileInput.value = '';
    if (!f) return;
    if (f.size > 120 * 1024 * 1024) return toast('Model is larger than 120 MB — too big for mobile Safari memory.', 'error');
    await this.app.loadCharacter(URL.createObjectURL(f), f.name.replace(/\.(vrm|glb|gltf)$/i, ''), true);
    if (this.app.active.id === 'lab') this.app.setScene('dancer');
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
    this.simpad.append(h('b', {}, 'SIMULATED EYE'), pad, h('label', {}, 'Distance', z), h('label', {}, auto, ' auto orbit'));
  }

  private attachCanvasGestures(): void {
    const c = this.app.renderer.canvas;
    let down: { x: number; y: number; t: number } | null = null;
    let lastTap = 0;
    c.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY, t: performance.now() }));
    c.addEventListener('pointerup', (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const dur = performance.now() - down.t;
      down = null;
      if (moved > 12 || dur > 600) return;
      if (this.openSheet) return this.closeSheet();
      const now = performance.now();
      if (now - lastTap < 320) {
        this.setHidden(!document.body.classList.contains('ui-hidden'));
        lastTap = 0;
        return;
      }
      lastTap = now;
      this.app.tap(e.clientX, e.clientY);
    });
  }

  private onApp(what: string): void {
    if (what === 'frame') {
      this.diag.update(performance.now());
      return;
    }
    if (what === 'context-lost') toast('Graphics context lost — restoring…', 'error');
    if (what === 'context-restored') toast('Graphics restored.');
    if (what === 'character-error') toast(`Model failed to load: ${this.app.characterError}`, 'error', 6000);
    if (what === 'layout' || what === 'quality') this.calibSync?.();
    this.refresh();
    if (this.openSheet && this.openSheet !== 'calibrate' && (what === 'tracking' || what === 'character' || what === 'offline' || what === 'scene')) this.renderSheet();
  }

  private refresh(): void {
    const a = this.app;
    const st = a.tracking.stats;
    const mode = a.tracking.mode;
    this.modeChip.dataset.mode = mode;
    let sub = '';
    if (mode === 'LIVE CAMERA') {
      sub = { off: '', starting: 'starting', 'loading-model': 'loading model', tracking: 'tracking', searching: 'no face', lost: 'face lost', error: 'error' }[st.status];
    }
    this.modeChip.replaceChildren(h('span', { class: 'dot' }), mode, sub ? h('span', { class: 'sub' }, `· ${sub}`) : '');
    const warn = mode === 'LIVE CAMERA' && st.status === 'error' ? 'camera unavailable' : mode === 'LIVE CAMERA' && st.lowLight ? 'low light' : '';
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
      toast(st.statusDetail || 'Camera error', 'error', 6000, { label: 'Use simulation', run: () => void a.setTrackingMode('MANUAL SIMULATION') });
    }
    if (st.status !== 'error') this.errShown = false;
  }
  private errShown = false;
}
