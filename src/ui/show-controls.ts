/**
 * Directive 04.2 WP-01: post-calibration show controls for ordinary users (no developer mode).
 * After calibration the idle character stays visible together with these controls; nothing is
 * auto-hidden. 「隱藏介面」 enters immersive mode (a tap on empty space or the restore button
 * brings the controls back). 「退出展示」 returns home and releases the camera and render loop.
 */
import { CHARACTERS, type App, type CharacterEntry } from '../app';
import { ACTION_MOTIONS, DANCE_MOTIONS, MOTION_LABEL, type ProceduralMotion } from '../character/procedural-motion';
import { REF_LAYOUT_LABEL, REF_PRESET_LABEL, type RefLayout, type RefPreset } from '../scenes/depth-refs';
import { PERFORMANCE_DURATION } from '../scenes/performance';
import { BACKDROPS, BACKDROP_LABEL, PERCEPTUAL_TESTS, PERCEPTUAL_TEST_LABEL, type ProofScene } from '../scenes/proof-scene';
import type { SetupController } from '../setup/setup-controller';
import { h } from './dom';

type Panel = 'character' | 'motion' | 'dance' | 'facing' | 'scene' | null;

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
      if (w === 'character' || w === 'character-progress' || w === 'scene' || w === 'play' || w === 'orientation' || w === 'layout') this.render();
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
    if (this.app.characterState === 'idle') this.app.loadPreferredCharacter();
    return this.ps;
  }

  /** one tap: load (downloading on first use, cached afterwards) and put the character on stage */
  /** @param remember false = a builder preview (stored when the show starts, D07 R34) */
  pickCharacter(c: CharacterEntry, remember = true): void {
    const a = this.app;
    this.onStage();
    const onStage = !a.importedCharacter && a.characterUrl === c.url && a.character.loaded;
    // D07 R32: the last choice wins — picking the character already on stage cancels another one still downloading
    if (onStage) a.cancelCharacterLoad();
    else if (a.loadingUrl !== c.url) void a.loadCharacter(c.url, c.label, false, remember);
    if (this.ps.hero === 'geometry') this.ps.setHero('static');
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
    // D07 R41: a character still downloading when the show is left never lands later (stage or storage)
    this.app.cancelCharacterLoad();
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
      facing: btn('show-facing', () => this.toggle('facing')),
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
    // Directive 05.1 U2: ONE row in the lowest band of the lower display (the character's feet project
    // above it): choices scroll sideways on the left, playback controls stay fixed on the right
    this.el.replaceChildren(
      h('div', { class: 'show-scroll' }, b.perform, b.scene, b.character, b.motion, b.dance, b.facing, b.recal, b.settings),
      h('div', { class: 'show-fixed' }, b.pause, b.replay, b.hide, b.exit),
    );
    return b;
  }

  render(): void {
    const a = this.app;
    const ps = this.ps;
    // Directive 06: this 12-control engineering bar is DEVELOPER mode only (consumers get the 5-control bar)
    const visible = this.setup.step === 'show' && this.app.cal.developerMode;
    this.el.style.display = visible ? '' : 'none';
    if (!visible) this.open = null;
    const b = (this.btns ??= this.buildBar());
    const perfOn = !!ps.perf && !ps.perf.done;
    const set = (el: HTMLButtonElement, text: string, on: boolean) => {
      if (el.textContent !== text) el.textContent = text;
      const v = String(on);
      if (el.getAttribute('aria-pressed') !== v) el.setAttribute('aria-pressed', v);
    };
    set(b.perform, perfOn ? `停止 ${Math.ceil(PERFORMANCE_DURATION - ps.perf!.t)}s` : '▶ 表演', perfOn);
    set(b.pause, a.playing ? '❚❚' : '▶', !a.playing);
    b.pause.setAttribute('aria-label', a.playing ? '暫停' : '繼續');
    set(b.replay, '↺', false);
    b.replay.setAttribute('aria-label', '重新播放');
    set(b.hide, '隱藏', false);
    b.hide.setAttribute('aria-label', '隱藏介面');
    set(b.exit, '返回', false);
    b.exit.setAttribute('aria-label', '退出展示，返回主畫面');
    set(b.character, '角色', this.open === 'character');
    set(b.motion, '動作', this.open === 'motion');
    set(b.dance, '舞蹈', this.open === 'dance');
    set(b.facing, '方向', this.open === 'facing');
    set(b.scene, '場景', this.open === 'scene');
    set(b.recal, '校準', false);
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
    const key = [this.open, ps.watchViewer, ps.rotatable, ps.presentation, a.active.id, a.characterState, a.characterUrl, a.loadingUrl, Math.round(a.characterProgress * 20), a.character.info?.name, a.importedCharacter, ps.hero, ps.charMotion, !!ps.perf, ps.perceptualTest, ps.backdrop, ps.dotsHidden, ps.depthRefsOn, ps.refPreset, ps.refLayout, ps.gardenActive].join('|');
    if (key === this.panelKey) return;
    this.panelKey = key;
    const choice = (id: string, label: string, on: boolean, run: () => void, disabled = false) =>
      h('button', { class: 'show-choice', 'data-testid': id, 'aria-pressed': String(on), disabled, onclick: () => { run(); this.render(); } }, label);
    const head = (t: string) => h('h3', {}, t);
    const cur = ps.hero === 'static' ? 'Static' : ps.charMotion;
    const motionBtn = (m: ProceduralMotion) => choice(`motion-${m.replace(/[^A-Za-z]/g, '')}`, MOTION_LABEL[m], a.active.id === 'proof' && !ps.perf && cur === m, () => this.onStage().playMotion(m));
    switch (this.open) {
      case 'character': {
        p.replaceChildren(
          head('角色'),
          h('div', { class: 'show-choices' },
            ...CHARACTERS.map((c, i) => {
              const on = !a.importedCharacter && a.characterUrl === c.url && a.characterState === 'ready';
              const loading = a.loadingUrl === c.url;
              const btn = choice(i === 0 ? 'character-builtin' : `character-${c.id}`, loading ? `${c.label} ${Math.round(a.characterProgress * 100)}%` : c.label, on || loading, () => this.pickCharacter(c));
              btn.prepend(h('img', { class: 'chip-thumb', src: `${import.meta.env.BASE_URL}characters/thumbs/${c.id}.jpg`, alt: '' }));
              return btn;
            }),
            choice('character-import', '匯入 VRM / GLB…', false, () => { this.onStage(); this.host.openImport(); })),
        );
        break;
      }
      case 'motion':
        p.replaceChildren(head('動作'), h('div', { class: 'show-choices' }, ...ACTION_MOTIONS.map(motionBtn)),
          h('p', { class: 'note' }, '輕觸角色，佢會同你打招呼。暫停時頭部追蹤照常運作。'));
        break;
      case 'facing': {
        // Directive 05: quick directions; a one-finger drag on the character turns it freely (360°)
        // the character can only turn in the show presentation without a controlled test: say WHY instead of
        // offering buttons that silently do nothing, and offer the one tap that unlocks it
        const lock = ps.rotatable ? null : !ps.presentation ? 'dev' : ps.perceptualTest ? 'test' : 'wait';
        const title = { dev: '方向：開發者模式下角色固定喺參考角度', test: '方向：立體感對照進行中，角色固定', wait: '方向：角色未上台' };
        const f = (id: 'front' | 'left' | 'right' | 'back' | 'me', label: string) => choice(`facing-${id}`, label, false, () => this.onStage().setFacing(id), !!lock);
        p.replaceChildren(head(lock ? title[lock] : '方向（喺角色或者畫面下半部左右拖動可以自由旋轉）'), h('div', { class: 'show-choices' },
          lock === 'dev' ? choice('facing-unlock', '關閉開發者模式', false, () => a.calibration.update({ developerMode: false })) : null,
          lock === 'test' ? choice('facing-unlock', '結束對照', false, () => ps.leaveTest()) : null,
          choice('watch-viewer', ps.watchViewer ? '👀 一直望住我：開' : '👀 一直望住我：關', ps.watchViewer, () => this.onStage().setWatchViewer(!ps.watchViewer), !!lock),
          f('me', '面向我'), f('front', '正面'), f('left', '左側'), f('right', '右側'), f('back', '背面')));
        break;
      }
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
