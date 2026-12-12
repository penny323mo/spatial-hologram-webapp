/**
 * Consumer UI (Traditional Chinese): home screen + Spatial Setup Assistant + guidance HUD.
 * No technical sliders here — those live in Developer Mode only.
 *
 * Directive 04:
 *  - order: device → placement → camera SIDE (before any calibration) → physical scale (only if
 *    unresolved) → hinge → camera (centre target → axis calibration → RETURN_TO_CENTRE → direction)
 *  - persistent controls: the guidance HUD and the setup sheet footer are created ONCE; only text /
 *    progress / status update, so a tap can never be swallowed by a re-render (WP-04)
 */
import { CHARACTERS, type App } from '../app';
import { ACTION_MOTIONS, DANCE_MOTIONS, MOTION_LABEL, type ProceduralMotion } from '../character/procedural-motion';
import type { SetupController } from '../setup/setup-controller';
import type { CheckStatus } from '../setup/readiness';
import type { ProofScene } from '../scenes/proof-scene';
import { h, toast } from './dom';

const ICON = {
  tabletop: `<svg viewBox="0 0 120 80" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M14 66h92" stroke="#35e0ff" stroke-width="4"/><path d="M60 66 L44 16" stroke="#8dff6a" stroke-width="4"/><path d="M22 74h76" stroke="#ffffff22" stroke-width="2"/><text x="66" y="30" fill="#ffc14d" font-size="10" font-family="system-ui">θ</text></svg>`,
  flat: `<svg viewBox="0 0 120 80" fill="none" stroke-linecap="round"><path d="M10 60h100" stroke="#8dff6a" stroke-width="4"/><path d="M60 54v12" stroke="#ff4fd8" stroke-width="1.5" stroke-dasharray="2 3"/></svg>`,
  phone: `<svg viewBox="0 0 120 80" fill="none"><rect x="44" y="8" width="32" height="64" rx="6" stroke="#e8f4ff" stroke-width="3"/></svg>`,
};

const STATUS_COLOR: Record<CheckStatus, string> = { PASS: 'ok', ADJUST: 'amber', UNVERIFIED: 'amber', UNAVAILABLE: 'grey', FAIL: 'red' };
const CHECK_LABEL: Record<string, string> = { axis: '方向', position: '位置', latency: '延遲', device: '裝置', geometry: '屏幕大小', hinge: '角度', cameraPosition: '鏡頭位置', cameraIdentity: '鏡頭', face: '人面', distance: '距離', horizontal: '水平', vertical: '高度', lighting: '光線', projection: '投影', orientation: '方向（直放）' };
const SIDE_ZH = (s: string) => (s === 'left' ? '左' : s === 'right' ? '右' : '？');

/** directive §7 step 2 vocabulary for the angle source */
export function angleSourceLabel(src: string | undefined): string {
  switch (src) {
    case 'DIRECT_SENSOR_READING':
      return 'DIRECT（感應器）';
    case 'ESTIMATED_ANGLE':
      return 'ESTIMATED（估算）';
    case 'MANUALLY_CALIBRATED':
      return 'USER_CONFIRMED（你確認）';
    case 'FIXED_ANGLE':
      return 'ASSUMED（假設）';
    default:
      return 'UNAVAILABLE';
  }
}

function angleDiagram(deg: number): string {
  const a = ((180 - deg) * Math.PI) / 180;
  const x = 60 - Math.cos(a) * 52;
  const y = 66 - Math.sin(a) * 52;
  return `<svg viewBox="0 0 120 80" class="angle-svg" fill="none" stroke-linecap="round"><path d="M60 66h50" stroke="#35e0ff" stroke-width="4"/><path d="M60 66 L${x.toFixed(1)} ${y.toFixed(1)}" stroke="#8dff6a" stroke-width="4"/><text x="70" y="40" fill="#ffc14d" font-size="12" font-family="system-ui">${deg}°</text></svg>`;
}

/**
 * Physical diagram as the viewer sees the half-folded phone: display centreline, camera location,
 * viewer centre, hinge and stage centre (Directive 04 §2).
 */
export function stageDiagram(side: 'left' | 'right' | 'unknown'): string {
  const camX = side === 'left' ? 36 : side === 'right' ? 124 : null;
  const t = (x: number, y: number, s: string, c = '#9fb3c8', a = 'middle') => `<text x="${x}" y="${y}" fill="${c}" font-size="8" font-family="system-ui" text-anchor="${a}">${s}</text>`;
  return `<svg viewBox="0 0 160 132" class="stage-diagram" fill="none" stroke-linecap="round" stroke-linejoin="round">
<rect x="28" y="6" width="104" height="54" rx="4" stroke="#e8f4ff" stroke-width="2"/>
<path d="M28 60 L12 98 L148 98 L132 60" stroke="#e8f4ff" stroke-width="2"/>
<path d="M26 60 H134" stroke="#ffc14d" stroke-width="2.5"/>${t(140, 63, '摺位', '#ffc14d', 'start')}
<path d="M80 6 V98" stroke="#35e0ff" stroke-width="1.2" stroke-dasharray="3 3"/>${t(80, 4.5, '螢幕中線', '#35e0ff')}
<ellipse cx="80" cy="80" rx="18" ry="4.5" stroke="#8dff6a" stroke-width="1.6"/>${t(80, 92, '舞台中心', '#8dff6a')}
<path d="M75 34 H85 M80 29 V39" stroke="#ffffff" stroke-width="1.6"/><circle cx="80" cy="34" r="6" stroke="#ffffff" stroke-width="1"/>${t(80, 50, '中央標記', '#ffffff')}
${camX !== null ? `<circle cx="${camX}" cy="${44}" r="4.5" fill="#ff4fd8"/>${t(camX, 30, '鏡頭', '#ff4fd8')}` : t(80, 22, '鏡頭位置未確定', '#ff4fd8')}
<circle cx="80" cy="118" r="7" stroke="#e8f4ff" stroke-width="1.6"/>${t(96, 121, '你（坐正中央）', '#e8f4ff', 'start')}
<path d="M80 110 V100" stroke="#e8f4ff" stroke-width="1" stroke-dasharray="2 2"/>
</svg>`;
}

export class SetupUI {
  private home = h('div', { class: 'home', role: 'dialog', 'aria-label': '開始' });
  /** setup sheet = swapped body + PERSISTENT footer */
  private sheet = h('div', { class: 'setup', role: 'dialog', 'aria-label': '空間設定助手' });
  private panel = h('div', { class: 'setup-body' });
  private foot = h('div', { class: 'setup-foot' });
  private hud = h('div', { class: 'guide-hud', 'aria-live': 'polite' });
  private lastStep = '';
  private noFaceSince: number | null = null;
  private showHint = h('div', { class: 'show-hint', 'aria-live': 'polite', role: 'status' });
  private offSince: number | null = null;
  /** instruction text → time it was dismissed (no re-display of the same warning for 5 min) */
  private dismissed = new Map<string, number>();
  private ruler: HTMLElement | null = null;
  // persistent HUD parts (created once)
  private hudMsg = h('div', { class: 'guide-msg', 'data-testid': 'guide-instruction' }, '…');
  private hudSub = h('div', { class: 'guide-sub' });
  private hudPills = h('div', { class: 'pills' });
  private hudBar = h('i', {});
  private hudProgress = h('div', { class: 'guide-progress' });
  private hudReady = h('div', { class: 'guide-ready' });
  private hudCamFix!: HTMLButtonElement;
  private hudProblems = h('div', { class: 'hud-problems', 'data-testid': 'hud-problem-list' });
  private problemsOpen = false;
  // Directive 04.2A WP-00: crease-line overlay (created ONCE; a rebuilt node would drop the drag)
  private crease = h('div', { class: 'crease', 'data-testid': 'crease-overlay', role: 'dialog', 'aria-label': '對準摺痕' });
  private creaseLine = h('div', { class: 'crease-line', 'data-testid': 'crease-line' });
  private creaseInfo = h('div', { class: 'crease-info mono', 'data-testid': 'crease-value' });

  constructor(private app: App, private setup: SetupController, private onShow: () => void, private onExport: () => void = () => {}) {
    this.sheet.append(this.panel, this.foot);
    this.foot.append(
      h('button', { class: 'btn foot-btn', 'data-testid': 'setup-skip', onclick: () => this.skip() }, '略過設定，直接展示'),
      h('button', { class: 'btn foot-btn', 'data-testid': 'setup-export', onclick: () => this.onExport() }, '匯出診斷報告'),
    );
    this.buildHud();
    this.buildCrease();
    this.showHint.addEventListener('click', () => {
      const t = this.showHint.textContent ?? '';
      if (t) this.dismissed.set(t, performance.now());
      this.showHint.classList.remove('on');
    });
    document.body.append(this.home, this.sheet, this.hud, this.showHint, this.crease);
    setup.onChange(() => this.render());
    app.on((w) => {
      if (w === 'tracking' || w === 'hinge' || w === 'layout') this.render();
      // the character picker shows the download progress / the loaded state
      else if ((w === 'character' || w === 'character-progress') && this.setup.step === 'home' && this.homeStage === 'character') this.renderHome();
    });
    this.render();
    // the camera step depends on time (no-face hint after 8 s) → refresh once per second
    setInterval(() => {
      if (this.setup.step === 'camera') this.render();
    }, 1000);
  }

  private buildCrease(): void {
    const s = this.setup;
    const card = h('div', { class: 'crease-card' },
      h('h3', {}, '對準摺痕'),
      h('p', {}, '用手指上下拖動條黃線，令佢正正壓住屏幕中間嘅摺痕（睇得到、摸得到嘅凹位）。對準咗，上下兩塊屏嘅畫面就會喺摺位接得順。'),
      h('div', { class: 'choice three' },
        h('button', { class: 'choice-card', 'data-testid': 'crease-up', 'aria-label': '向上 1 點', onclick: () => s.setCreaseY(s.creaseY - 1) }, '▲'),
        h('button', { class: 'choice-card', 'data-testid': 'crease-down', 'aria-label': '向下 1 點', onclick: () => s.setCreaseY(s.creaseY + 1) }, '▼'),
        h('button', { class: 'choice-card suggest', 'data-testid': 'crease-ok', onclick: () => s.confirmCrease() }, '對準咗')),
      h('button', { class: 'linklike', 'data-testid': 'crease-skip', onclick: () => s.skipCrease() }, '略過（用估算位置，摺位可能見到斷層）'),
      this.creaseInfo);
    this.crease.append(this.creaseLine, card);
    // drag anywhere outside the card: the line follows the finger
    let dragging = false;
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      e.preventDefault();
      s.setCreaseY(e.clientY);
    };
    this.crease.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('.crease-card')) return;
      dragging = true;
      this.crease.setPointerCapture?.(e.pointerId);
      move(e);
    });
    this.crease.addEventListener('pointermove', move);
    const end = () => (dragging = false);
    this.crease.addEventListener('pointerup', end);
    this.crease.addEventListener('pointercancel', end);
  }
  private renderCrease(): void {
    const y = this.setup.creaseY;
    this.creaseLine.style.top = `${y}px`;
    // instructions on the lower display (toasts live at the top); on top only if the line is very low
    this.crease.classList.toggle('card-low', y < this.app.viewport.h * 0.62);
    this.creaseInfo.textContent = `摺痕位置：${y.toFixed(1)} px（畫面高 ${this.app.viewport.h} px）`;
  }

  open(step: 'home' | 'device' | 'camera' | 'position' = 'home'): void {
    this.setup.go(step);
  }

  /** leave setup safely from ANY state; never marks calibration as successful */
  private skip(): void {
    this.setup.cancelSession();
    this.setup.go('show');
  }

  /** main-toolbar 重新校準: a real redo (same as the HUD button), side can be re-chosen (D04 F5) */
  recalibrate(): void {
    if (!this.app.cal.deviceConfirmed) return this.setup.go('device');
    this.setup.redoCamera();
  }

  private start(): void {
    const c = this.app.cal;
    // returning users: skip what is already known; never repeat the full setup every launch
    if (!c.deviceConfirmed) return this.setup.go('device');
    if (!c.setupComplete) return this.setup.go('placement');
    void this.app.setTrackingMode('LIVE CAMERA');
    const cp = c.cameraProfiles[this.app.tracking.identity.role];
    if (this.app.calibration.axisInvalidatedByUpgrade && !this.upgradeNoticeShown) {
      this.upgradeNoticeShown = true;
      toast('校準方式已更新（螢幕中央校準）：舊嘅鏡頭校準已失效，請重新校準一次。其他設定已保留。', 'info', 7000);
    }
    // returning user without a valid (current-method) calibration → straight to the camera step
    const centreMissing = this.app.layout.mode === 'dual' && cp.mount !== 'custom' && !cp.centreCalibrated;
    const next = cp.axisCalibrated && cp.directionConfirmed && !centreMissing ? 'position' : 'camera';
    // Directive 04.2A WP-00: earlier versions never measured the crease → returning users align it once
    if (this.setup.creaseNeeded) {
      this.setup.creaseNext = next;
      return this.setup.go('crease');
    }
    this.setup.go(next);
  }

  /** after the hinge angle: the crease line first when the browser cannot report the fold position */
  private afterHinge(): void {
    if (this.setup.creaseNeeded) {
      this.setup.creaseNext = 'camera';
      return this.setup.go('crease');
    }
    this.setup.go('camera');
  }

  /** after the side is known: the physical-scale step only when the scale is unresolved */
  private afterSide(): void {
    this.setup.go(this.app.layout.mode === 'dual' && this.app.scale.status === 'ADJUST' ? 'scale' : 'hinge');
  }

  render(): void {
    const s = this.setup;
    const app = this.app;
    const step = s.step;
    document.body.dataset.setup = step;
    // T1-A-R05: one lifecycle policy — home stops the loop after its first frame (cold start and 退出展示
    // alike); any other step resumes the ONE render loop (no-op when it is running)
    app.setLifecycle(step === 'home' ? 'home' : step === 'show' ? 'show' : 'setup');
    this.home.style.display = step === 'home' ? '' : 'none';
    this.sheet.style.display = ['device', 'placement', 'side', 'scale', 'hinge', 'camera'].includes(step) ? '' : 'none';
    this.hud.style.display = step === 'position' ? '' : 'none';
    this.crease.style.display = step === 'crease' ? '' : 'none';
    if (step === 'crease') this.renderCrease();
    // fixed centre target on the stage centreline while the viewer is asked to sit at the centre
    (app.scenes.proof as ProofScene).setCentreTarget(step === 'camera' || step === 'position');
    if (step === 'show' && this.lastStep !== 'show') {
      // F-04: "ready" only when the readiness engine says so — never after skip / simulation
      if (s.state?.ready && app.tracking.mode === 'LIVE CAMERA' && !app.tracking.synthetic) toast('準備好！而家可以自然咁望住手機上嘅立體物件。', 'info', 4000);
      else toast(app.tracking.mode === 'LIVE CAMERA' ? '⚠ 未完成校準：立體效果未必正確。撳「重新校準」完成設定。' : '⚠ 模擬模式：冇真實頭部追蹤，冇真正視差。', 'info', 6000);
      if (this.hidePending && this.onPreviewHide) this.onPreviewHide();
      else this.onShow();
      this.hidePending = false;
    }
    this.lastStep = step;
    if (step === 'home') return this.renderHome();
    if (step === 'position') return this.renderHud();
    if (step === 'show') return this.renderShowHint();
    this.showHint.classList.remove('on');
    if (step === 'crease') return;
    // build OFF-SCREEN and swap only when the content changed (Directive 03 fix); the footer is
    // outside the swapped body and never re-created (Directive 04 WP-04)
    const live = this.panel;
    const scratch = h('div', { class: 'setup-body' });
    this.panel = scratch;
    try {
      const steps = ['device', 'placement', 'side', 'hinge', 'camera'];
      const idx = steps.indexOf(step === 'scale' ? 'hinge' : step);
      this.panel.append(h('div', { class: 'steps' }, ...steps.map((_x, i) => h('i', { class: i <= idx ? 'on' : '' }))));
      if (step === 'device') this.renderDevice();
      else if (step === 'placement') this.renderPlacement();
      else if (step === 'side') this.renderSide();
      else if (step === 'scale') this.renderScale();
      else if (step === 'hinge') this.renderHinge();
      else if (step === 'camera') this.renderCamera();
    } finally {
      this.panel = live;
    }
    const html = scratch.innerHTML;
    if (html !== this.lastPanelHtml || live.childNodes.length === 0) {
      this.lastPanelHtml = html;
      live.replaceChildren(...scratch.childNodes);
    }
  }
  private lastPanelHtml = '';
  private upgradeNoticeShown = false;

  private renderDevice(): void {
    const s = this.setup;
    const r = s.recognition;
    const isDuo = r.device === 'iphone-duo-inner';
    this.panel.append(
      h('h2', {}, '你用緊咩裝置？'),
      h('p', { class: 'note' }, isDuo ? `偵測到：iPhone Duo 內屏（可信度 ${Math.round(r.confidence * 100)}%）。網頁無法直接讀取裝置型號，請確認一次。` : '未能確定裝置型號（網頁無法直接讀取），請揀一次，之後會記住。'),
      h('div', { class: 'choice' },
        h('button', { class: `choice-card ${isDuo ? 'suggest' : ''}`, 'data-testid': 'choose-duo', onclick: () => { s.confirmDevice(true); s.go('placement'); }, html: `${ICON.tabletop}<b>iPhone Duo 半摺</b><span>下半部平放、上半部打開</span>` }),
        h('button', { class: 'choice-card', 'data-testid': 'choose-phone', onclick: () => { s.confirmDevice(false); s.go('camera'); }, html: `${ICON.phone}<b>普通手機 / 平板 / 電腦</b><span>單一屏幕「窗口」模式</span>` })),
    );
  }

  private renderPlacement(): void {
    const s = this.setup;
    this.panel.append(
      h('h2', {}, '擺好手機'),
      h('div', { class: 'illus', html: ICON.tabletop }),
      h('ol', { class: 'steps-list' },
        h('li', {}, '打開手機，內屏向住你'),
        h('li', {}, '將其中一半平放喺枱面，另一半向上打開（鏡頭喺向上嗰一半）'),
        h('li', {}, '畫面要直向顯示，摺位係橫向'),
        h('li', {}, '手機保持穩定，唔好拎喺手')),
      h('p', { class: 'note' }, '如果之後一直搵唔到你個樣，試下將手機掉轉 180°（換另一半向上）。'),
      h('button', { class: 'btn primary big', 'data-testid': 'placement-done', onclick: () => { s.confirmPlacement(); s.computeRecommendations(); s.go('side'); } }, '已經擺好'),
    );
  }

  /** camera side as seen by the viewer — BEFORE any calibration (Directive 04 WP-01) */
  private renderSide(): void {
    const s = this.setup;
    const cur = this.app.layout.cameraMount?.side ?? 'unknown';
    const pick = (side: 'left' | 'right') => {
      s.sideUnsure = false;
      s.confirmSide(side, true);
      this.afterSide();
    };
    this.panel.append(
      h('h2', {}, '鏡頭喺邊一邊？'),
      h('p', {}, '由你坐嘅位置望過去，向上嗰一半螢幕嘅前置鏡頭（螢幕邊一粒細點，用緊時旁邊會有綠燈）喺左邊定右邊？'),
      h('div', { class: 'choice' },
        h('button', { class: `choice-card ${cur === 'left' ? 'suggest' : ''}`, 'data-testid': 'side-left', onclick: () => pick('left') }, '◀︎ 左邊'),
        h('button', { class: `choice-card ${cur === 'right' ? 'suggest' : ''}`, 'data-testid': 'side-right', onclick: () => pick('right') }, '右邊 ▶︎')),
      h('button', { class: 'linklike', 'data-testid': 'side-unsure', onclick: () => { s.sideUnsure = true; this.afterSide(); } }, '唔肯定 — 校準後自動偵測'),
      h('div', { class: 'illus diagram', html: stageDiagram(cur) }),
    );
  }

  /** physical scale only when the resolver could not establish it (Directive 04 WP-03) */
  private renderScale(): void {
    const app = this.app;
    const sc = app.scale;
    this.panel.append(
      h('h2', {}, '確認屏幕大小'),
      h('p', {}, `呢個畫面（${sc.layoutW}×${sc.layoutH} 點）似乎冇用晒成塊內屏，例如分割畫面或者細視窗。實際大小影響立體效果嘅準確度。`),
      h('button', { class: 'btn primary big', 'data-testid': 'scale-full', onclick: () => { app.calibration.update({ fullPanelConfirmed: true }); this.setup.go('hinge'); } }, '我已經使用完整內屏'),
      h('button', { class: 'btn big', 'data-testid': 'scale-ruler', onclick: () => this.openRuler() }, '用卡片量度（約 30 秒）'),
      h('button', { class: 'linklike', 'data-testid': 'scale-skip', onclick: () => this.setup.go('hinge') }, '略過（用估算值，效果可能較差）'),
    );
  }

  /** full-viewport ruler: the reference bar must fit on screen (never clipped inside a narrow sheet) */
  openRuler(): void {
    if (this.ruler) return;
    const app = this.app;
    const layoutW = app.scale.layoutW;
    let k = app.scale.mmPerCssPx;
    const margin = 32;
    const refMm = 85.6 / k <= window.innerWidth - margin ? 85.6 : 50;
    const bar = h('div', { class: 'ruler-bar', 'data-testid': 'ruler-bar' });
    const label = h('div', { class: 'ruler-label' });
    const upd = () => {
      bar.style.width = `${refMm / k}px`;
      label.textContent = refMm === 85.6 ? '將一張銀行卡（85.6 毫米闊）貼住螢幕，調較到白色長條同張卡一樣闊' : '用尺貼住螢幕，調較到白色長條啱啱 50 毫米長';
    };
    const close = () => {
      this.ruler?.remove();
      this.ruler = null;
    };
    this.ruler = h('div', { class: 'ruler-overlay', role: 'dialog', 'aria-label': '尺規校準', 'data-testid': 'ruler' },
      label, bar,
      h('div', { class: 'ruler-row' },
        h('button', { class: 'btn big', 'data-testid': 'ruler-minus', onclick: () => { k *= 1.004; upd(); } }, '－ 短啲'),
        h('button', { class: 'btn big', 'data-testid': 'ruler-plus', onclick: () => { k /= 1.004; upd(); } }, '＋ 長啲')),
      h('button', { class: 'btn primary big', 'data-testid': 'ruler-ok', onclick: () => { app.calibration.update({ scaleMode: 'ruler', rulerMmPerCssPx: k, rulerRefCssW: layoutW }); close(); if (this.setup.step === 'scale') this.setup.go('hinge'); } }, '一樣闊，完成'),
      h('button', { class: 'linklike', onclick: close }, '取消'));
    upd();
    document.body.append(this.ruler);
  }

  private renderHinge(): void {
    const s = this.setup;
    const app = this.app;
    const rec = s.recommendedAngle;
    const ang = app.angle;
    const sensor = ang && (ang.source === 'DIRECT_SENSOR_READING' || ang.source === 'ESTIMATED_ANGLE');
    const choose = (deg: number) => {
      app.calibration.update({ hingeAngleDeg: deg, manualAngleSet: true, hingeMode: sensor ? app.cal.hingeMode : 'manual' });
      this.afterHinge();
    };
    const sc = app.scale;
    this.panel.append(
      h('h2', {}, `建議將手機打開至約 ${rec}°`),
      h('div', { class: 'illus', html: angleDiagram(rec) }),
      h('p', { class: 'note mono', 'data-testid': 'scale-status' }, `屏幕大小：${(sc.viewportMm.w).toFixed(1)} × ${(sc.viewportMm.h).toFixed(1)} 毫米（${sc.status === 'PASS' ? '已確認' : '估算'}）`),
    );
    if (sensor) {
      const d = ang!.angleDegrees - rec;
      this.panel.append(
        h('p', { class: 'big-msg' }, Math.abs(d) <= 6 ? '✓ 角度合適' : d < 0 ? '請再打開少少' : '請稍微合埋少少'),
        h('p', { class: 'note mono' }, `目前約 ${ang!.angleDegrees.toFixed(0)}° · 來源 ${angleSourceLabel(ang!.source)}`),
        h('button', { class: 'btn primary big', onclick: () => this.afterHinge() }, '下一步'),
      );
    } else {
      this.panel.append(
        h('p', { class: 'note' }, '網頁無法直接讀取摺疊角度。請按照上圖打開手機，然後揀最接近嘅角度（你確認嘅角度唔會標示為感應器讀數）。'),
        h('div', { class: 'choice three' },
          ...[90, rec, 135].filter((v, i, a) => a.indexOf(v) === i).map((deg) =>
            h('button', { class: `choice-card ${deg === rec ? 'suggest' : ''}`, 'data-testid': `angle-${deg}`, onclick: () => choose(deg), html: `${angleDiagram(deg)}<b>約 ${deg}°${deg === rec ? '（建議）' : ''}</b>` }))),
      );
    }
  }

  /**
   * Directive 05.1 U1: once calibrated, 開始 opens a short picker (scene → character + motion →
   * settings → 開始預覽) instead of jumping straight into the show. Until then (first launch, or a
   * calibration that must be redone) 開始 goes to the calibration steps as before.
   */
  private homeStage: 'home' | 'scene' | 'character' | 'settings' = 'home';
  private hideOnStart = false;
  private useSim = false;
  private get ready(): boolean {
    const c = this.app.cal;
    if (!this.app.layout || !c.deviceConfirmed || !c.setupComplete || this.setup.creaseNeeded) return false;
    const cp = c.cameraProfiles[this.app.tracking.identity.role];
    const centreMissing = this.app.layout.mode === 'dual' && cp.mount !== 'custom' && !cp.centreCalibrated;
    return cp.axisCalibrated && cp.directionConfirmed && !centreMissing && !this.app.calibration.axisInvalidatedByUpgrade;
  }
  private pickerStep(stage: 'scene' | 'character' | 'settings'): void {
    this.homeStage = stage;
    if (this.app.characterState === 'idle') this.app.loadPreferredCharacter();
    this.renderHome();
  }
  private renderPicker(): HTMLElement {
    const a = this.app;
    const ps = a.scenes.proof as ProofScene;
    const stage = this.homeStage as 'scene' | 'character' | 'settings';
    const order = ['scene', 'character', 'settings'] as const;
    const idx = order.indexOf(stage);
    const card = (id: string, title: string, sub: string, on: boolean, run: () => void) =>
      h('button', { class: `pick-card ${on ? 'on' : ''}`, 'data-testid': id, 'aria-pressed': String(on), onclick: () => { run(); this.renderHome(); } }, h('b', {}, title), h('span', {}, sub));
    const chip = (id: string, label: string, on: boolean, run: () => void) =>
      h('button', { class: 'show-choice', 'data-testid': id, 'aria-pressed': String(on), onclick: () => { run(); this.renderHome(); } }, label);
    let body: HTMLElement;
    if (stage === 'scene') {
      body = h('div', { class: 'pick-cards' },
        card('pick-scene-stage', '花園舞台', '角色企喺草地上，花、石燈籠、樹枝圍住佢', !ps.gardenActive, () => { if (a.active.id !== 'proof') a.setScene('proof'); ps.setGarden(false); }),
        card('pick-scene-garden', '蝴蝶花園', '三隻蝴蝶喺花之間飛，可以輕觸佢哋', ps.gardenActive, () => { if (a.active.id !== 'proof') a.setScene('proof'); if (ps.backdrop === 'black' || ps.backdrop === 'surface') ps.setBackdrop('world'); ps.setGarden(true); }));
    } else if (stage === 'character') {
      const cur: ProceduralMotion = ps.hero === 'static' ? 'Static' : ps.charMotion;
      const loading = a.characterState === 'loading';
      body = h('div', {},
        h('div', { class: 'char-grid' }, ...CHARACTERS.map((c) => {
          const on = !a.importedCharacter && a.characterUrl === c.url && a.characterState === 'ready';
          const busy = a.loadingUrl === c.url;
          return h('button', {
            class: `char-card ${on ? 'on' : ''} ${busy ? 'busy' : ''}`, 'data-testid': `pick-character-${c.id}`, 'aria-pressed': String(on),
            onclick: () => {
              if (a.loadingUrl !== c.url && (a.importedCharacter || a.characterUrl !== c.url || !a.character.loaded)) void a.loadCharacter(c.url, c.label);
              this.renderHome();
            },
          },
          h('img', { src: `${import.meta.env.BASE_URL}characters/thumbs/${c.id}.jpg`, alt: c.label, loading: 'lazy' }),
          h('b', {}, c.label),
          h('span', {}, busy ? `下載中 ${Math.round(a.characterProgress * 100)}%` : c.kind),
          busy ? h('i', { class: 'char-progress', style: `width:${Math.round(a.characterProgress * 100)}%` }) : '');
        })),
        h('p', { class: 'note', 'data-testid': 'pick-character-state' }, loading ? '第一次揀要下載（約 10 MB），之後即開，離線都用得。' : a.characterState === 'error' ? `載入失敗：${a.characterError}` : ''),
        h('h3', {}, '動作'),
        h('div', { class: 'show-choices wrap' }, ...[...ACTION_MOTIONS, ...DANCE_MOTIONS].map((m) => chip(`pick-motion-${m.replace(/[^A-Za-z]/g, '')}`, m === 'Static' ? '自然站立' : MOTION_LABEL[m], cur === m, () => ps.playMotion(m)))),
        h('p', { class: 'note' }, `${CHARACTERS.map((c) => c.credit).join('；')}。`));
    } else {
      const live = !this.useSim;
      body = h('div', {},
        h('h3', {}, '頭部追蹤'),
        h('div', { class: 'show-choices wrap' },
          chip('pick-track-camera', '前置鏡頭（建議）', live, () => { this.useSim = false; }),
          chip('pick-track-sim', '冇鏡頭（模擬，冇真實視差）', !live, () => { this.useSim = true; })),
        h('h3', {}, '角色眼神'),
        h('div', { class: 'show-choices wrap' },
          chip('pick-watch-on', '一直望住我（跟住你轉身）', ps.watchViewer, () => ps.setWatchViewer(true)),
          chip('pick-watch-off', '自然（只係眼同頭跟）', !ps.watchViewer, () => ps.setWatchViewer(false))),
        h('h3', {}, '開始後'),
        h('div', { class: 'show-choices wrap' },
          chip('pick-ui-show', '顯示操作列', !this.hideOnStart, () => { this.hideOnStart = false; }),
          chip('pick-ui-hide', '隱藏介面（輕觸畫面再叫返出嚟）', this.hideOnStart, () => { this.hideOnStart = true; })),
        h('button', { class: 'linklike', 'data-testid': 'pick-recalibrate', onclick: () => { this.homeStage = 'home'; this.recalibrate(); } }, '重新校準'));
    }
    const titles = { scene: '揀場景', character: '揀角色同動作', settings: '設定' };
    return h('div', { class: 'home-inner picker', 'data-testid': `picker-${stage}` },
      h('p', { class: 'pick-steps' }, ...order.map((_s, i) => h('span', { class: i === idx ? 'on' : i < idx ? 'done' : '' }, `${i + 1}`))),
      h('h2', {}, titles[stage]),
      body,
      h('div', { class: 'pick-nav' },
        h('button', { class: 'btn', 'data-testid': 'pick-back', onclick: () => { this.homeStage = idx === 0 ? 'home' : order[idx - 1]; this.renderHome(); } }, '上一步'),
        idx < 2
          ? h('button', { class: 'btn primary', 'data-testid': 'pick-next', onclick: () => this.pickerStep(order[idx + 1]) }, '下一步')
          : h('button', { class: 'btn primary', 'data-testid': 'preview-go', onclick: () => this.startPreview() }, '開始預覽')));
  }
  private startPreview(): void {
    this.homeStage = 'home';
    this.hidePending = this.hideOnStart; // applied when the show step is entered
    if (this.useSim) {
      void this.app.setTrackingMode('MANUAL SIMULATION');
      this.setup.go('show');
    } else this.start();
  }
  private hidePending = false;
  /** set by the app UI: hide the show controls when the preview starts */
  onPreviewHide: (() => void) | null = null;

  private renderHome(): void {
    this.home.innerHTML = '';
    if (this.homeStage !== 'home' && this.ready) return void this.home.append(this.renderPicker());
    this.homeStage = 'home';
    this.home.append(h('div', { class: 'home-inner' },
      h('h1', { html: '口袋<em>空間舞台</em>' }),
      h('p', {}, '將 iPhone Duo 半摺放喺枱面，跟住簡單提示調整，就會見到彷彿企喺手機上嘅立體物件。'),
      h('button', { class: 'btn primary hero', 'data-testid': 'start-show', onclick: () => (this.ready ? this.pickerStep('scene') : this.start()) }, '開始'),
      h('p', { class: 'note' }, '鏡頭影像只喺本機處理，唔會上載或儲存。呢個係單一觀看者嘅透視錯覺，唔係真正全息投影。'),
      h('button', { class: 'linklike', 'data-testid': 'open-dev', onclick: () => { this.app.calibration.update({ developerMode: true }); this.setup.go(this.app.cal.deviceConfirmed ? 'show' : 'device'); } }, '開發者模式')));
  }

  private centreText(): string {
    const side = this.app.layout.cameraMount?.side ?? 'unknown';
    return side === 'unknown'
      ? '請坐喺螢幕正中央，望住中央標記。鏡頭位置未確定，系統會喺校準後自動偵測，毋須移近鏡頭。'
      : `請坐喺螢幕正中央，望住中央標記。鏡頭位於${SIDE_ZH(side)}側，系統會自動補償，毋須移近鏡頭。`;
  }

  private renderCamera(): void {
    const app = this.app;
    const s = this.setup;
    const t = app.tracking;
    const st = t.stats;
    const live = t.mode === 'LIVE CAMERA';
    const cs = t.camera.settings;
    const dual = app.layout.mode === 'dual';
    const side = app.layout.cameraMount?.side ?? 'unknown';
    this.panel.append(h('h2', {}, '鏡頭設定'));
    // the side comes first — it is never inferred silently and never requires a calibration
    if (dual && side === 'unknown' && !s.sideUnsure) {
      this.renderSide();
      return;
    }
    if (!live || t.camera.state !== 'active') {
      const err = t.camera.state === 'denied' || st.status === 'error';
      const parts: HTMLElement[] = [h('p', { class: 'note' }, '需要用前置鏡頭追蹤你嘅視點。影像只喺本機記憶體處理。')];
      if (err) parts.push(h('p', { class: 'note warn' }, `未能開啟鏡頭：${st.statusDetail || t.camera.error}`));
      parts.push(h('button', { class: 'btn primary big', 'data-testid': 'enable-camera', onclick: () => void app.setTrackingMode('LIVE CAMERA') }, '開啟鏡頭'));
      if (err) parts.push(h('button', { class: 'btn', onclick: () => { void app.setTrackingMode('MANUAL SIMULATION'); s.go('show'); } }, '冇鏡頭：用模擬模式（冇真實視差）'));
      this.panel.append(...parts);
      return;
    }
    const ok = (b: boolean | null, label: string, detail = '') => h('li', { class: b === null ? 'grey' : b ? 'ok' : 'red' }, `${b === null ? '…' : b ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`);
    const tracking = st.status === 'tracking';
    this.panel.append(h('ul', { class: 'checklist' },
      ok(true, '鏡頭影像', cs ? `${cs.width}×${cs.height} @ ${cs.frameRate?.toFixed(0) ?? '?'}fps` : ''),
      ok(tracking ? true : st.status === 'searching' ? false : null, '人面'),
      ok(!st.lowLight, '光線', st.lowLight ? '太暗' : ''),
      ok(dual ? side !== 'unknown' : null, '鏡頭位置', side === 'unknown' ? '校準後偵測' : `${SIDE_ZH(side)}側`),
      ok(t.framing.verdict === 'DYNAMIC_CROP_DETECTED' ? false : null, '自動構圖（Center Stage）', t.framing.verdict === 'NOT_RUN' ? '未測試' : t.framing.verdict)));
    const cp = app.cal.cameraProfiles[t.identity.role];
    if (!tracking) {
      this.noFaceSince ??= performance.now();
      this.panel.append(h('p', { class: 'big-msg' }, '請望向手機，確保個樣喺鏡頭範圍內'));
      if (performance.now() - this.noFaceSince > 8000)
        this.panel.append(h('p', { class: 'note warn' }, '搵唔到你個樣？鏡頭可能喺平放嗰一半：試下將手機掉轉 180°，再撳「重新校準」。'));
      return;
    }
    this.noFaceSince = null;
    // escape hatch: camera-position FAIL (contradiction / stale axis) → redo calibration
    const camFail = s.guidanceInput().cameraPosition === 'FAIL' && side !== 'unknown' && cp.directionConfirmed;
    if (camFail) {
      this.panel.append(h('p', { class: 'note warn' }, '鏡頭方向或位置同偵測結果唔一致。'),
        h('button', { class: 'btn primary big', 'data-testid': 'redo-camera', onclick: () => s.redoCamera() }, '重新校準'),
        h('button', { class: 'btn big', 'data-testid': 'change-side', onclick: () => s.go('side') }, '更改鏡頭位置'));
      return;
    }
    // (1) centre target + motion-driven axis calibration (Directive 03 §2) from the screen centre
    if (!cp.axisCalibrated || s.axisActive) {
      const st2 = s.axisStatus;
      if (!s.axisActive) {
        if (st2?.state === 'FAILED') this.panel.append(h('p', { class: 'note warn', 'data-testid': 'axis-failed' }, st2.failure ?? '校正失敗'));
        // the primary action stays near the top: the sheet is limited to the lower display
        this.panel.append(
          h('p', { class: 'big-msg centre-msg', 'data-testid': 'centre-instruction' }, this.centreText()),
          h('button', { class: 'btn primary big', 'data-testid': 'axis-test', onclick: () => s.startAxisTest() }, st2?.state === 'FAILED' ? '重新開始' : '開始'),
          h('p', { class: 'note' }, '之後跟住提示將成個頭向左、返中間、向右、返中間，再向左少少作驗證，最後返返中央。每一步移好之後停定就得，唔使趕。'),
          h('div', { class: 'illus diagram', html: stageDiagram(side) }),
          h('button', { class: 'linklike', 'data-testid': 'change-side', onclick: () => s.go('side') }, `鏡頭位置：${side === 'unknown' ? '自動偵測' : `${SIDE_ZH(side)}側`}（更改）`));
        return;
      }
      const arrow = st2?.state === 'LEFT' || st2?.state === 'VALIDATE' ? 'left' : st2?.state === 'RIGHT' ? 'right' : 'centre';
      this.panel.append(
        h('div', { class: `axis-anim ${arrow}`, 'aria-hidden': 'true', html: '<svg viewBox="0 0 120 60"><circle cx="60" cy="28" r="14" fill="none" stroke="#e8f4ff" stroke-width="3"/><path d="M48 52h24" stroke="#e8f4ff" stroke-width="3" stroke-linecap="round"/></svg>' }),
        h('p', { class: 'big-msg', 'data-testid': 'axis-prompt', 'data-state': st2?.state ?? '' }, st2?.prompt ?? ''),
        h('div', { class: 'guide-progress' }, h('i', { style: `width:${Math.round((st2?.progress ?? 0) * 100)}%` })),
        ...(st2?.hint ? [h('p', { class: 'note warn' }, st2.hint)] : []),
        h('button', { class: 'btn small', onclick: () => s.startAxisTest() }, '重新開始'));
      return;
    }
    // (2) RETURN_TO_CENTRE → screen-centre baseline with the NEW mapping (Directive 04 WP-01/02)
    const c = s.centre;
    if (!cp.directionConfirmed && c && c.state !== 'DONE') {
      if (c.state === 'SIDE_MISMATCH' && c.result?.suggestedSide) {
        const sug = c.result.suggestedSide;
        this.panel.append(
          h('p', { class: 'big-msg', 'data-testid': 'side-mismatch' }, side === 'unknown' ? `偵測到鏡頭喺${SIDE_ZH(sug)}側，啱唔啱？` : `偵測到鏡頭似乎喺${SIDE_ZH(sug)}側（你揀咗${SIDE_ZH(side)}側）。要改？`),
          h('div', { class: 'choice' },
            h('button', { class: 'choice-card suggest', 'data-testid': 'side-accept', onclick: () => s.resolveSideFromCentre(true) }, `係，鏡頭喺${SIDE_ZH(sug)}側`),
            h('button', { class: 'choice-card', 'data-testid': 'side-keep', onclick: () => (side === 'unknown' ? s.beginCentre() : s.resolveSideFromCentre(false)) }, side === 'unknown' ? '唔係，重新量度' : `唔改，保持${SIDE_ZH(side)}側`)),
          h('div', { class: 'illus diagram', html: stageDiagram(sug) }));
        return;
      }
      if (c.state === 'REJECTED') {
        this.panel.append(
          h('p', { class: 'note warn', 'data-testid': 'centre-rejected' }, '中央位置估算唔穩定（可能未坐正中央，或者鏡頭位置估算有偏差）。'),
          h('button', { class: 'btn primary big', 'data-testid': 'centre-retry', onclick: () => s.beginCentre() }, '再量一次'),
          h('button', { class: 'btn big', 'data-testid': 'centre-skip', onclick: () => s.applyCentre(false) }, '略過補償（用估算值）'));
        return;
      }
      this.panel.append(
        h('p', { class: 'big-msg', 'data-testid': 'centre-prompt', 'data-state': 'RETURN_TO_CENTRE' }, '請返返螢幕正中央，望住中央標記，停定'),
        ...(c.hint ? [h('p', { class: 'note warn' }, c.hint)] : []),
        h('button', { class: 'btn small', onclick: () => s.beginCentre() }, '重新量度'),
        h('div', { class: 'illus diagram', html: stageDiagram(side) }));
      return;
    }
    // (3) direction self-check: indicator and acceptance share the centre-baseline origin
    if (!cp.directionConfirmed) {
      const dot = h('i', { class: 'dir-dot' });
      const track = h('div', { class: 'dir-track', 'data-testid': 'dir-track' }, h('span', { class: 'dir-l' }, '你嘅左'), h('span', { class: 'dir-c' }, '中央'), dot, h('span', { class: 'dir-r' }, '你嘅右'));
      const upd = () => {
        if (!dot.isConnected || this.setup.step !== 'camera') return;
        const rw = app.tracking.rawWorld;
        const d = s.direction;
        if (rw && d && rw.epoch === d.epoch) dot.style.left = `${d.indicator(rw.world[0]) * 100}%`;
        requestAnimationFrame(upd);
      };
      requestAnimationFrame(upd);
      this.panel.append(
        h('h3', {}, '方向檢查'),
        h('p', {}, '由螢幕正中央開始，慢慢將成個頭向你自己嘅左邊、再向右邊平移。個點代表你嘅位置：你向左，個點向左；你向右，個點向右。'),
        track,
        h('div', { class: 'choice three' },
          h('button', { class: 'choice-card suggest', 'data-testid': 'dir-correct', disabled: !s.directionExplored, onclick: () => s.directionAnswer('correct') }, s.directionExplored ? '方向正確' : '請先左右移動'),
          h('button', { class: 'choice-card', 'data-testid': 'dir-reversed', onclick: () => s.directionAnswer('reversed') }, '方向相反'),
          h('button', { class: 'choice-card', 'data-testid': 'dir-redo', onclick: () => s.directionAnswer('redo') }, '重新校準')));
      return;
    }
    // (4) fold-offset alignment (F-07): the lens distance from the fold is only ESTIMATED (±25 mm)
    if (dual && app.cal.deviceProfile === 'iphone-duo-inner' && !app.cal.cameraFoldAligned && !s.foldStepDone) {
      s.beginFoldAlign();
      this.panel.append(
        h('h3', {}, '直線對齊'),
        h('p', {}, '舞台上會見到一條企直嘅柱。慢慢將個頭上下移動：如果柱喺摺位屈咗或者斷開，撳 ▲ 或 ▼ 直至無論你點移，條柱都係一條直線。'),
        h('div', { class: 'choice three' },
          h('button', { class: 'choice-card', 'data-testid': 'fold-up', onclick: () => s.nudgeFold(+3) }, '▲'),
          h('button', { class: 'choice-card', 'data-testid': 'fold-down', onclick: () => s.nudgeFold(-3) }, '▼'),
          h('button', { class: 'choice-card suggest', 'data-testid': 'fold-ok', onclick: () => s.confirmFold(true) }, '已經係直線')),
        h('button', { class: 'linklike', 'data-testid': 'fold-skip', onclick: () => s.confirmFold(false) }, '略過（用估算值，效果可能較差）'));
      return;
    }
    this.panel.append(h('p', { class: 'big-msg' }, '✓ 鏡頭設定完成'), h('button', { class: 'btn primary big', 'data-testid': 'to-position', onclick: () => s.go('position') }, '下一步：觀看位置'));
  }

  /** show mode: if the viewer leaves the good region for > 2 s, fade in ONE instruction (tap to dismiss) */
  private renderShowHint(): void {
    const st = this.setup.state;
    const now = performance.now();
    const live = this.app.tracking.mode === 'LIVE CAMERA';
    const off = live && st && !st.ready && st.instruction;
    if (off) this.offSince ??= now;
    else this.offSince = null;
    const d = off ? this.dismissed.get(st!.instruction!) : undefined;
    const suppressed = d !== undefined && now - d < 5 * 60_000;
    const on = off && !suppressed && this.offSince !== null && now - this.offSince > 2000;
    const text = on ? st!.instruction! : '';
    if (this.showHint.textContent !== text) this.showHint.textContent = text;
    this.showHint.classList.toggle('on', !!on);
  }

  /** guidance HUD: built ONCE (persistent controls keep their DOM identity — Directive 04 WP-04) */
  private buildHud(): void {
    const s = this.setup;
    this.hudProgress.append(this.hudBar);
    this.hudCamFix = h('button', { class: 'btn primary hud-camfix', 'data-testid': 'hud-camfix', onclick: () => s.redoCamera() }, '重新設定鏡頭位置') as HTMLButtonElement;
    const btn = (id: string, label: string, fn: () => void, primary = false) => h('button', { class: `btn hud-btn${primary ? ' primary' : ''}`, 'data-testid': id, type: 'button', onclick: fn }, label);
    this.hudProblems.hidden = true;
    this.hud.append(
      this.hudMsg,
      this.hudCamFix,
      this.hudSub,
      this.hudPills,
      this.hudProgress,
      this.hudReady,
      this.hudProblems,
      h('div', { class: 'hud-actions' },
        btn('hud-continue', '繼續展示', () => this.skip(), true),
        btn('hud-recalibrate', '重新校準', () => s.redoCamera()),
        btn('hud-problems', '查看問題', () => {
          this.problemsOpen = !this.problemsOpen;
          this.renderHud();
        }),
        btn('hud-export', '匯出診斷報告', () => this.onExport())),
    );
  }

  private setText(el: HTMLElement, t: string): void {
    if (el.textContent !== t) el.textContent = t;
  }

  /** update-only: text, status and progress — never re-creates the controls */
  private renderHud(): void {
    const s = this.setup;
    const st = s.state;
    const v = s.volume;
    const app = this.app;
    this.setText(this.hudMsg, st?.instruction ?? '…');
    const camFail = !!st?.checks.find((c) => c.id === 'cameraPosition' && c.status === 'FAIL');
    this.hudCamFix.hidden = !camFail;
    const eye = app.eye;
    const a = app.layout.stageAnchor;
    const dist = Math.hypot(eye[0] - a[0], eye[1] - a[1], eye[2] - a[2]);
    const tracking = app.tracking.stats.status === 'tracking';
    const round5 = (m: number) => Math.round((m * 100) / 5) * 5;
    this.setText(this.hudSub,
      (tracking ? `估算距離（由舞台中心計）：約 ${round5(dist)} 厘米` : '未追蹤到人面') +
      (v && Number.isFinite(v.distance[0]) ? ` · 建議 ${round5(v.distance[0])}–${round5(v.distance[1])} 厘米` : '') +
      (app.cal.cameraProfiles[app.tracking.identity.role].distanceCalibrated ? '' : '（單鏡頭估算，非精確量度）'));
    // pills and the problem list are not interactive → rebuilt only when their content changes
    const pillKey = (st?.checks ?? []).map((c) => `${c.id}:${c.status}`).join(',');
    if (this.hudPills.dataset.key !== pillKey) {
      this.hudPills.dataset.key = pillKey;
      this.hudPills.replaceChildren(...(st?.checks ?? []).filter((c) => CHECK_LABEL[c.id]).map((c) => h('span', { class: `pill ${STATUS_COLOR[c.status]}`, title: c.status }, CHECK_LABEL[c.id])));
    }
    const ready = !!st?.ready && app.tracking.mode === 'LIVE CAMERA' && !app.tracking.synthetic;
    this.hudReady.hidden = !ready;
    this.setText(this.hudReady, ready ? (st!.kind === 'sensor' ? '準備好' : '準備好（引導校準）') : '');
    this.hudProgress.hidden = ready;
    const w = `${Math.min(100, ((st?.stableForMs ?? 0) / 1800) * 100)}%`;
    if (this.hudBar.style.width !== w) this.hudBar.style.width = w;
    this.hudProblems.hidden = !this.problemsOpen;
    if (this.problemsOpen) {
      const bad = (st?.checks ?? []).filter((c) => c.status !== 'PASS');
      const key = bad.map((c) => `${c.id}:${c.status}:${c.instruction ?? ''}`).join('|') + `|${app.scale.status}`;
      if (this.hudProblems.dataset.key !== key) {
        this.hudProblems.dataset.key = key;
        this.hudProblems.replaceChildren(
          h('div', { class: 'hud-problems-title' }, bad.length ? '未通過嘅檢查：' : '所有檢查已通過'),
          ...bad.map((c) => h('div', { class: `hud-problem ${STATUS_COLOR[c.status]}` }, `${CHECK_LABEL[c.id] ?? c.id}：${c.status}${c.instruction ? ` — ${c.instruction}` : ''}`)),
        );
      }
    }
  }
}
