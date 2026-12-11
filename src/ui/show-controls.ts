/**
 * Directive 04.2 WP-01: post-calibration show controls for ordinary users (no developer mode).
 * After calibration the idle character stays visible together with these controls; nothing is
 * auto-hidden. 「隱藏介面」 enters immersive mode (a tap on empty space or the restore button
 * brings the controls back). 「退出展示」 returns home and releases the camera and render loop.
 */
import { DEFAULT_CHARACTER, type App } from '../app';
import { ACTION_MOTIONS, DANCE_MOTIONS, MOTION_LABEL, type ProceduralMotion } from '../character/procedural-motion';
import { REF_LAYOUT_LABEL, REF_PRESET_LABEL, type RefLayout, type RefPreset } from '../scenes/depth-refs';
import { PERFORMANCE_DURATION } from '../scenes/performance';
import { BACKDROPS, BACKDROP_LABEL, PERCEPTUAL_TESTS, PERCEPTUAL_TEST_LABEL, type ProofScene } from '../scenes/proof-scene';
import type { SetupController } from '../setup/setup-controller';
import { h } from './dom';

type Panel = 'character' | 'motion' | 'dance' | 'scene' | null;

export interface ShowHost {
  setHidden(hidden: boolean): void;
  toggleSettings(): void;
  closeSheets(): void;
  openImport(): void;
  recalibrate(): void;
}

export class ShowControls {
  readonly el = h('div', { class: 'show-bar', 'data-testid': 'show-bar', role: 'toolbar', 'aria-label': '展示操作' });
  private panel = h('div', { class: 'show-panel', 'data-testid': 'show-panel', role: 'dialog' });
  private open: Panel = null;

  constructor(private app: App, private setup: SetupController, private host: ShowHost) {
    document.body.append(this.panel, this.el);
    app.on((w) => {
      if (w === 'character' || w === 'scene' || w === 'play') this.render();
    });
    setup.onChange(() => this.render());
    // performance progress label (cheap: 4 Hz)
    setInterval(() => {
      if (this.ps.perf) this.render();
    }, 250);
    this.render();
  }

  private get ps(): ProofScene {
    return this.app.scenes.proof as ProofScene;
  }

  /** the Reference Stage must be the active scene for character controls */
  private onStage(): ProofScene {
    if (this.app.active.id !== 'proof') this.app.setScene('proof');
    if (this.app.characterState === 'idle') void this.app.loadCharacter(DEFAULT_CHARACTER.url, DEFAULT_CHARACTER.label);
    return this.ps;
  }

  startPerformance(): void {
    const ps = this.onStage();
    if (ps.perf && !ps.perf.done) {
      ps.stopPerformance();
      ps.playMotion('Idle');
    } else ps.startPerformance();
    if (!this.app.playing) this.app.togglePlay();
    this.close();
    this.render();
  }

  replay(): void {
    const ps = this.onStage();
    if (ps.perf) ps.startPerformance();
    else if (ps.perceptualTest) ps.applyPerceptualTest(ps.perceptualTest);
    else this.app.character.resetTime();
    if (!this.app.playing) this.app.togglePlay();
    this.render();
  }

  /** leave the show: home screen, camera tracks stopped, tracking + render loop stopped, calibration kept */
  async exit(): Promise<void> {
    this.close();
    this.host.closeSheets();
    // leave a performance cleanly: back to the chosen motion (not the last performance beat)
    if (this.ps.perf) {
      this.ps.stopPerformance();
      this.ps.playMotion(this.ps.charMotion);
    }
    if (!this.app.playing) this.app.togglePlay(); // re-entry starts playing, not paused
    this.setup.cancelSession();
    this.setup.go('home');
    await this.app.setTrackingMode('STATIC VIEW');
    this.app.suspend();
  }

  private toggle(p: Panel): void {
    this.open = this.open === p ? null : p;
    this.render();
  }
  close(): void {
    this.open = null;
    this.render();
  }

  /** buttons are created ONCE; render() only updates text / state (a rebuilt node swallows taps) */
  private btns: Record<string, HTMLButtonElement> | null = null;
  private panelKey = '';

  private buildBar(): Record<string, HTMLButtonElement> {
    const btn = (id: string, run: () => void) => h('button', { class: 'show-btn', 'data-testid': id, onclick: run }) as HTMLButtonElement;
    const a = this.app;
    const b = {
      perform: btn('show-perform', () => this.startPerformance()),
      pause: btn('show-pause', () => { a.togglePlay(); this.render(); }),
      replay: btn('show-replay', () => this.replay()),
      hide: btn('show-hide', () => { this.close(); this.host.setHidden(true); }),
      exit: btn('show-exit', () => void this.exit()),
      character: btn('show-character', () => this.toggle('character')),
      motion: btn('show-motion', () => this.toggle('motion')),
      dance: btn('show-dance', () => this.toggle('dance')),
      scene: btn('show-scene', () => this.toggle('scene')),
      recal: btn('show-recalibrate', () => {
        this.close();
        if (this.ps.perf) {
          this.ps.stopPerformance();
          this.ps.playMotion(this.ps.charMotion);
        }
        this.host.recalibrate();
      }),
      settings: btn('show-settings', () => { this.close(); this.host.toggleSettings(); }),
    };
    this.el.replaceChildren(
      h('div', { class: 'show-row' }, b.perform, b.pause, b.replay, b.hide, b.exit),
      h('div', { class: 'show-row' }, b.character, b.motion, b.dance, b.scene, b.recal, b.settings),
    );
    return b;
  }

  render(): void {
    const a = this.app;
    const ps = this.ps;
    const visible = this.setup.step === 'show';
    this.el.style.display = visible ? '' : 'none';
    if (!visible) this.open = null;
    const b = (this.btns ??= this.buildBar());
    const perfOn = !!ps.perf && !ps.perf.done;
    const set = (el: HTMLButtonElement, text: string, on: boolean) => {
      if (el.textContent !== text) el.textContent = text;
      const v = String(on);
      if (el.getAttribute('aria-pressed') !== v) el.setAttribute('aria-pressed', v);
    };
    set(b.perform, perfOn ? `停止表演 ${Math.ceil(PERFORMANCE_DURATION - ps.perf!.t)}s` : '▶ 開始表演', perfOn);
    set(b.pause, a.playing ? '❚❚ 暫停' : '▶ 繼續', !a.playing);
    set(b.replay, '↺ 重新播放', false);
    set(b.hide, '隱藏介面', false);
    set(b.exit, '退出展示', false);
    set(b.character, '角色', this.open === 'character');
    set(b.motion, '動作', this.open === 'motion');
    set(b.dance, '舞蹈', this.open === 'dance');
    set(b.scene, '場景', this.open === 'scene');
    set(b.recal, '重新校準', false);
    set(b.settings, '設定', false);
    this.renderPanel();
  }

  private renderPanel(): void {
    const a = this.app;
    const ps = this.ps;
    const p = this.panel;
    p.classList.toggle('open', this.open !== null && this.setup.step === 'show');
    if (!this.open) {
      this.panelKey = '';
      return void p.replaceChildren();
    }
    // rebuild only when what the panel shows changed (never per controller tick)
    const key = [this.open, a.active.id, a.characterState, a.character.info?.name, a.importedCharacter, ps.hero, ps.charMotion, !!ps.perf, ps.perceptualTest, ps.backdrop, ps.dotsHidden, ps.depthRefsOn, ps.refPreset, ps.refLayout, ps.gardenActive].join('|');
    if (key === this.panelKey) return;
    this.panelKey = key;
    const choice = (id: string, label: string, on: boolean, run: () => void) =>
      h('button', { class: 'show-choice', 'data-testid': id, 'aria-pressed': String(on), onclick: () => { run(); this.render(); } }, label);
    const head = (t: string) => h('h3', {}, t);
    const cur = ps.hero === 'static' ? 'Static' : ps.charMotion;
    const motionBtn = (m: ProceduralMotion) => choice(`motion-${m.replace(/[^A-Za-z]/g, '')}`, MOTION_LABEL[m], a.active.id === 'proof' && !ps.perf && cur === m, () => this.onStage().playMotion(m));
    switch (this.open) {
      case 'character': {
        const info = a.character.info;
        const builtIn = a.characterState === 'ready' && !a.importedCharacter;
        p.replaceChildren(
          head('角色'),
          h('p', { class: 'note', 'data-testid': 'character-current' }, a.characterState === 'loading' ? '載入中…' : info ? `而家：${info.name}` : '未載入'),
          h('div', { class: 'show-choices' },
            choice('character-builtin', '原裝角色（Seed-san）', builtIn, () => {
              const wasIdle = a.characterState === 'idle';
              this.onStage(); // starts the built-in load when nothing is loaded
              if (!wasIdle && a.characterState !== 'loading' && (a.importedCharacter || !a.character.loaded)) void a.loadCharacter(DEFAULT_CHARACTER.url, DEFAULT_CHARACTER.label);
              if (ps.hero === 'geometry') ps.setHero('static');
            }),
            choice('character-import', '匯入 VRM / GLB…', false, () => { this.onStage(); this.host.openImport(); }),
            ...(a.importedCharacter ? [choice('character-back', '切回原裝角色', false, () => void a.loadCharacter(DEFAULT_CHARACTER.url, DEFAULT_CHARACTER.label))] : [])),
          h('p', { class: 'note' }, '原裝角色：「Seed-san」© VirtualCast, Inc.（VRM Public License 1.0）。匯入嘅模型只會留喺你部機，請只用你有權使用嘅模型。'),
        );
        break;
      }
      case 'motion':
        p.replaceChildren(head('動作'), h('div', { class: 'show-choices' }, ...ACTION_MOTIONS.map(motionBtn)),
          h('p', { class: 'note' }, '輕觸角色，佢會同你打招呼。暫停時頭部追蹤照常運作。'));
        break;
      case 'dance':
        p.replaceChildren(head('舞蹈'), h('div', { class: 'show-choices' }, ...DANCE_MOTIONS.map(motionBtn)));
        break;
      case 'scene': {
        p.replaceChildren(
          head('立體感對照（雙眼正常觀看為主）'),
          h('div', { class: 'show-choices' }, ...PERCEPTUAL_TESTS.map((t) => choice(`ptest-${t}`, PERCEPTUAL_TEST_LABEL[t], a.active.id === 'proof' && ps.perceptualTest === t, () => this.onStage().applyPerceptualTest(t)))),
          head('背景'),
          h('div', { class: 'show-choices' }, ...BACKDROPS.map((b) => choice(`show-backdrop-${b}`, BACKDROP_LABEL[b], ps.backdrop === b && !ps.dotsHidden, () => this.onStage().setBackdrop(b)))),
          head('深度參考柱'),
          h('div', { class: 'show-choices' },
            choice('refs-off', '關', !ps.depthRefsOn, () => this.onStage().setDepthRefs(false)),
            ...(['A', 'B', 'C'] as RefPreset[]).map((r) => choice(`refs-${r}`, REF_PRESET_LABEL[r], ps.depthRefsOn && ps.refPreset === r, () => { const s = this.onStage(); s.setDepthRefs(true); s.setRefPreset(r); })),
            ...(['baseline', 'spread'] as RefLayout[]).map((l) => choice(`refs-layout-${l}`, REF_LAYOUT_LABEL[l], ps.refLayout === l, () => this.onStage().setRefLayout(l)))),
          head('生態（Directive 04.2A）'),
          h('div', { class: 'show-choices' },
            choice('garden-off', '關', !ps.gardenActive, () => this.onStage().setGarden(false)),
            choice('garden-on', '蝴蝶花園', ps.gardenActive, () => {
              const s = this.onStage();
              if (s.backdrop === 'black' || s.backdrop === 'surface') s.setBackdrop('world');
              s.setGarden(true);
            })),
          h('div', { class: 'show-choices' },
            choice('scene-proof', '參考舞台', a.active.id === 'proof', () => a.setScene('proof')),
            choice('scene-depth', '光球測試', a.active.id === 'depth', () => {
              // leaving the stage ends a running performance (it would freeze and the bar would still count down)
              if (ps.perf) {
                ps.stopPerformance();
                ps.playMotion(ps.charMotion);
              }
              a.setScene('depth');
            })),
          ...(a.layout.mode === 'dual' && a.layout.foldSource !== 'viewport-segments'
            ? [head('摺位'), h('div', { class: 'show-choices' }, choice('crease-redo', '重新對準摺痕', false, () => {
                this.close();
                this.setup.creaseNext = 'show';
                this.setup.go('crease');
              }))]
            : []),
          h('p', { class: 'note' }, '普通屏幕冇辦法分開左右眼影像：立體感嚟自透視、移頭視差、遮擋、陰影同光影，唔係光學裸眼 3D。'),
        );
        break;
      }
    }
  }
}
