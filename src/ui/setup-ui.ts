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
import type { App } from '../app';
import type { SetupController, SetupStep } from '../setup/setup-controller';
import { afterSkip } from '../setup/flow';
import type { CheckStatus } from '../setup/readiness';
import type { ProofScene } from '../scenes/proof-scene';
import { downloadJson, h, toast } from './dom';
import { availableRoles } from '../calibration/availability';
import type { SightSide } from '../setup/setup-controller';
import { MOVE_WARN, SIGHT_PROMPT } from '../setup/visual-calibration';

/** D07 R28 (docs/DIRECTIVE_07_SPEC.md §2.1 rule 3): why the live camera cannot be used for the show */
const CAM_CHECK_MSG: Record<'uncalibrated' | 'other-device' | 'confirm' | 'devices' | 'denied' | 'error', string> = {
  confirm: '鏡頭識別資料同上次唔同（可能係瀏覽器更新咗鏡頭編號）。如果係你上次校準嗰個鏡頭，撳「係同一個鏡頭」；唔肯定就重新校準。',
  // D07 R43 (§13.1): the camera list could not be read — nothing is confirmed on no evidence; the stored calibration stays
  devices: '未能讀取鏡頭清單，暫時確認唔到呢個係咪你上次校準嗰個鏡頭（原本嘅校準冇改動）。可以重試、校準呢個鏡頭，或者用模擬模式繼續（冇真實頭部追蹤）。',
  uncalibrated: '呢個鏡頭未校準。可以重試、校準呢個鏡頭，或者用模擬模式繼續（冇真實頭部追蹤）。',
  'other-device': '而家用緊嘅鏡頭同上次校準嗰個唔同。可以重試、校準呢個鏡頭，或者用模擬模式繼續（冇真實頭部追蹤）。',
  denied: '鏡頭權限被拒絕。可以喺瀏覽器設定重新允許鏡頭再重試，或者用模擬模式繼續（冇真實頭部追蹤）。',
  error: '未能開啟鏡頭。可以重試，或者用模擬模式繼續（冇真實頭部追蹤）。',
};

const ICON = {
  tabletop: `<svg viewBox="0 0 120 80" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M14 66h92" stroke="#35e0ff" stroke-width="4"/><path d="M60 66 L44 16" stroke="#8dff6a" stroke-width="4"/><path d="M22 74h76" stroke="#ffffff22" stroke-width="2"/><text x="66" y="30" fill="#ffc14d" font-size="10" font-family="system-ui">θ</text></svg>`,
  flat: `<svg viewBox="0 0 120 80" fill="none" stroke-linecap="round"><path d="M10 60h100" stroke="#8dff6a" stroke-width="4"/><path d="M60 54v12" stroke="#ff4fd8" stroke-width="1.5" stroke-dasharray="2 3"/></svg>`,
  phone: `<svg viewBox="0 0 120 80" fill="none"><rect x="44" y="8" width="32" height="64" rx="6" stroke="#e8f4ff" stroke-width="3"/></svg>`,
};

const STATUS_COLOR: Record<CheckStatus, string> = { PASS: 'ok', ADJUST: 'amber', UNVERIFIED: 'amber', UNAVAILABLE: 'grey', FAIL: 'red' };
const STATUS_ZH: Record<CheckStatus, string> = { PASS: '通過', ADJUST: '要調整', UNVERIFIED: '未確認', UNAVAILABLE: '未量度到', FAIL: '未通過' };
const CHECK_LABEL: Record<string, string> = { axis: '方向', position: '位置', latency: '延遲', device: '裝置', geometry: '屏幕大小', hinge: '角度', cameraPosition: '鏡頭位置', cameraIdentity: '鏡頭', face: '人面', distance: '距離', horizontal: '水平', vertical: '高度', lighting: '光線', projection: '投影', visibility: '畫面範圍', orientation: '方向（直放）' };
const SIDE_ZH = (s: string) => (s === 'left' ? '左' : s === 'right' ? '右' : '？');
const SIDE_ZH_UI: Record<SightSide, string> = { centre: '中間', left: '左邊', right: '右邊' };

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

/** Directive 06 §2: the calibration steps grouped into three big steps (progress header) */
const BIG_STEP: Partial<Record<SetupStep, [number, string]>> = {
  device: [1, '擺放裝置'], placement: [1, '擺放裝置'], scale: [1, '擺放裝置'],
  side: [2, '調整鏡頭'], hinge: [2, '調整鏡頭'], crease: [2, '調整鏡頭'],
  camera: [3, '確認觀看位置'], position: [3, '確認觀看位置'],
};
export function progressLabel(step: SetupStep): string {
  const b = BIG_STEP[step];
  return b ? `第 ${b[0]}/3 步 · ${b[1]}` : '';
}

export class SetupUI {
  /** Directive 06: the upper display shows the step's illustration (visual), the lower one the text + actions */
  private stage = h('div', { class: 'setup-stage', 'data-testid': 'setup-stage', 'aria-hidden': 'true' });
  private stageBody = h('div', { class: 'setup-stage-body' });
  private stageLabel = h('div', { class: 'setup-progress', 'data-testid': 'setup-progress' });
  private lastStageHtml = '';
  // ---- Directive 06-S §S5: Stage B / C plane alignment overlay (instruction on top, ≤ 64 px bar at the bottom) ----
  private planeUi = h('div', { class: 'plane-ui', 'data-testid': 'plane-ui' });
  private planeCard = h('div', { class: 'plane-card glass-panel', 'data-testid': 'plane-card' });
  private planeBar = h('div', { class: 'plane-bar glass-panel', 'data-testid': 'plane-bar', role: 'toolbar' });
  private planeBtns: Record<string, HTMLButtonElement> = {};
  private calibRestore = h('button', { class: 'calib-restore', 'data-testid': 'calib-restore', type: 'button', 'aria-label': '顯示操作介面' });
  private buildPlane(): void {
    const s = this.setup;
    const b = (id: string, label: string, run: () => void, cls = '') => {
      const el = h('button', { class: `btn plane-btn ${cls}`, 'data-testid': id, type: 'button' }, label) as HTMLButtonElement;
      el.addEventListener('click', run);
      this.planeBtns[id] = el;
      return el;
    };
    this.planeBar.append(
      b('plane-left', '◀ 1 mm', () => s.planeNudge(-1)),
      b('plane-right', '▶ 1 mm', () => s.planeNudge(1)),
      b('plane-reset', '回復自動', () => s.planeReset()),
      b('plane-ok', '平面連續', () => s.planeToC(), 'primary'),
      b('plane-consistent', '保持一致', () => s.planeFinish('confirmed'), 'primary'),
      b('plane-inconsistent', '唔一致', () => s.planeBackToB()),
      b('plane-rehinge', '重新揀摺角', () => { s.plane = null; s.go('hinge'); }),
      b('plane-hide', '隱藏', () => document.body.classList.add('calib-hidden')),
      b('plane-skip', '略過', () => s.planeFinish('skipped')),
    );
    this.calibRestore.addEventListener('click', () => document.body.classList.remove('calib-hidden'));
    this.planeUi.append(this.planeCard, this.planeBar);
    document.body.append(this.calibRestore);
  }
  private renderPlane(): void {
    const s = this.setup;
    const p = s.plane;
    if (!p) return;
    const C = p.stage === 'C';
    const x = s.planeX - p.autoX;
    const text = C
      ? `第 3/3 步 · 平面確認（多角度）\n請慢慢向左、再向右移動，然後返回中央。點陣仍然係同一塊平地、三條直線冇屈、圓環冇郁，就撳「保持一致」。${s.planeSwept ? '' : '\n（請先左右移動）'}`
      : `第 3/3 步 · 平面確認\n請望住上下屏幕嘅點陣，調整至睇落係同一塊平坦舞台。三條直線喺摺位冇屈就撳「平面連續」。\n水平偏差：${x > 0 ? '+' : ''}${x} mm`;
    if (this.planeCard.dataset.text !== text) {
      this.planeCard.dataset.text = text;
      this.planeCard.replaceChildren(...text.split('\n').map((t, i) => h(i ? 'p' : 'b', {}, t)));
    }
    const show = (id: string, on: boolean) => { const el = this.planeBtns[id]; if (el) el.hidden = !on; };
    for (const id of ['plane-left', 'plane-right', 'plane-reset', 'plane-ok']) show(id, !C);
    for (const id of ['plane-consistent', 'plane-inconsistent']) show(id, C);
    show('plane-rehinge', C);
    this.planeBtns['plane-consistent'].disabled = !s.planeSwept;
  }
  // ---- Directive 06-C: quick visual calibration (STEP 1–4) — one question per screen, controls in the lower band ----
  private vcalUi = h('div', { class: 'plane-ui vcal-ui', 'data-testid': 'vcal-ui' });
  private vcalCard = h('div', { class: 'plane-card glass-panel', 'data-testid': 'vcal-card' });
  /** D07 R40 → D08 §2.1: the ONE STEP 4 status line (icon / progress ring + text) — part of the card, updated in place */
  private vcalRing = h('span', { class: 'vcal-ring', 'data-testid': 'vcal-ring', 'aria-hidden': 'true' });
  private vcalHoldText = h('span', { 'data-testid': 'vcal-status-text' });
  private vcalHoldEl = h('p', { class: 'vcal-hold', 'data-testid': 'vcal-hold', role: 'status' }, this.vcalRing, this.vcalHoldText);
  private vcalBar = h('div', { class: 'plane-bar glass-panel', 'data-testid': 'vcal-bar', role: 'toolbar' });
  /** R24: the ordinary exits (返回 / 取消 / 重試 / 用估算值繼續) — a slim row in the lower band, above the main bar */
  private vcalExits = h('div', { class: 'vcal-exits', 'data-testid': 'vcal-exits', role: 'toolbar' });
  private vcalBtns: Record<string, HTMLButtonElement> = {};
  /** D08 review 1 R56: the picture itself is the confirmation surface during a STEP 4 target (between the card and the
   *  controls, never under them); the sample is decided at pointerdown */
  private vcalTap = h('div', { class: 'vcal-tap', 'data-testid': 'vcal-stage-tap', 'aria-label': '見到一條直線就輕觸畫面確認' });
  private buildVcalTap(): void {
    const s = this.setup;
    const el = this.vcalTap;
    let down: { id: number; x: number; y: number } | null = null;
    const cancel = () => { if (down) { down = null; s.vcalPointerUp(false); } };
    el.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || down) return cancel(); // a second finger is not a confirmation
      down = { id: e.pointerId, x: e.clientX, y: e.clientY };
      s.vcalPointerDown('stage');
    });
    el.addEventListener('pointermove', (e) => { if (down && e.pointerId === down.id && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12) cancel(); });
    el.addEventListener('pointerup', (e) => {
      if (!down || e.pointerId !== down.id) return;
      const ok = Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 12;
      down = null;
      s.vcalPointerUp(ok);
    });
    el.addEventListener('pointercancel', cancel);
  }
  private buildVcal(): void {
    const s = this.setup;
    const app = this.app;
    const b = (id: string, label: string, run: () => void, cls = '') => {
      const el = h('button', { class: `btn plane-btn ${cls}`, 'data-testid': id, type: 'button' }, label) as HTMLButtonElement;
      el.addEventListener('click', run);
      this.vcalBtns[id] = el;
      return el;
    };
    this.vcalBar.append(
      b('vc-camera', '開啟鏡頭', () => void app.setTrackingMode('LIVE CAMERA'), 'primary'),
      b('vc-sim', '用模擬模式繼續', () => { s.cancelSession(); this.onSimulate(); }),
      b('vc-next', '坐好咗，下一步', () => s.vcalNext(), 'primary'),
      b('vc-lines-ok', '直嘅，下一步', () => s.vcalConfirmLines(), 'primary'),
      b('vc-compare', '唔直，幫我揀', () => s.vcalCompare()),
      b('vc-a', 'A', () => s.vcalShow(0)), b('vc-b', 'B', () => s.vcalShow(1)), b('vc-c', 'C', () => s.vcalShow(2)),
      b('vc-pick', '揀呢個', () => s.vcalPick(), 'primary'),
      b('vc-left', '◀', () => s.vcalNudge(-1)), b('vc-right', '▶', () => s.vcalNudge(1)),
      b('vc-undo', '復原', () => s.vcalUndo()), b('vc-auto', '自動', () => s.vcalAuto()),
      b('vc-ok', '確認', () => s.vcalConfirmLines(), 'primary'),
      b('vc-flat', '平坦', () => s.vcalGround('flat'), 'primary'),
      b('vc-bulge', '摺位凸起', () => s.vcalGround('bulge')), b('vc-dip', '摺位凹陷', () => s.vcalGround('dip')),
      b('vc-lr', '左右唔同', () => s.vcalGround('lr')), b('vc-unsure', '睇唔出', () => s.vcalGround('unsure')),
      // R61 UX: a plain fallback — the picture tap is the STEP 4 action
      b('vc-aligned', '已經係直線', () => s.vcalAligned()),
      // D08 review 3 R62: the explicit, local recovery of a refused (realign) target — the current target only
      b('vc-realign', '重新對準呢個位置', () => s.vcalRetryTarget(), 'primary'),
      b('vc-hide', '隱藏', () => document.body.classList.add('calib-hidden')),
      // D08 §2.5: the result screen — the retry the evidence points to, the basic tier (accepted by the person only)
      b('vc-use-basic', '使用基本校準', () => s.vcalUseBasic()),
      b('vc-redo', '重新確認', () => s.vcalRedo()),
      b('vc-pick-target', '揀位置重做', () => s.vcalPickTargets(true)),
      b('vc-keep', '保留原有設定', () => s.vcalCancel()),
      b('vc-retry-main', '由頭再做', () => s.vcalRetry()),
      b('vc-advanced', '進階校準', () => { s.mode = 'advanced'; s.redoCamera('camera'); }),
      // R57: 揀位置重做 — the person chooses the target (the others are kept while the binding holds)
      b('vc-pick-centre', '重做中間', () => s.vcalRedoPick('centre')), b('vc-pick-left', '重做左邊', () => s.vcalRedoPick('left')),
      b('vc-pick-right', '重做右邊', () => s.vcalRedoPick('right')), b('vc-pick-back', '返回', () => s.vcalPickTargets(false)),
    );
    // R56: 「已經係直線」 also decides its sample when the finger goes down (before any look-down after the touch)
    this.vcalBtns['vc-aligned'].addEventListener('pointerdown', () => s.vcalPointerDown('button'));
    this.buildVcalTap();
    this.vcalExits.append(
      b('vc-back', '‹ 返回', () => s.vcalBack(), 'ghost'),
      // R62c: retry THIS target (the others stay); 由頭再做 (all of STEP 4) is the old 重試, kept apart
      b('vc-retry-target', '重試呢個位置', () => s.vcalRetryTarget(), 'ghost'),
      b('vc-retry', '重試', () => s.vcalRetry(), 'ghost'),
      // D08 §2.7: the calibration summary a person can send (counts / residuals / parameters only — R36)
      b('vc-export', '匯出摘要', () => downloadJson(`spatial-calibration-summary-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, s.vcalSummary()), 'ghost'),
      b('vc-estimate', '用估算值繼續', () => s.vcalEstimate(), 'ghost'),
      b('vc-cancel', '取消', () => s.vcalCancel(), 'ghost'),
    );
    this.vcalUi.append(this.vcalTap, this.vcalCard, this.vcalExits, this.vcalBar);
  }
  private renderVcal(): void {
    const s = this.setup;
    const v = s.vcal;
    if (!v) return;
    const app = this.app;
    const live = app.tracking.mode === 'LIVE CAMERA' && app.tracking.camera.state === 'active';
    const err = app.tracking.camera.state === 'denied' || app.tracking.stats.status === 'error';
    const tracking = live && app.tracking.stats.status === 'tracking';
    const fine = v.compare && v.round >= 3;
    const dist = app.trackedEye ? Math.round(Math.hypot(...(app.trackedEye as [number, number, number]).map((x, i) => x - app.layout.stageAnchor[i])) * 100) : null;
    const lines: Record<string, string[]> = {
      natural: ['自然觀看位置', !live ? (err ? (app.tracking.camera.state === 'denied' ? '鏡頭權限被拒絕。可以喺瀏覽器設定重新允許鏡頭，或者用模擬模式繼續（冇真實頭部追蹤，冇真正視差）。' : '未能開啟鏡頭。可以再試一次，或者用模擬模式繼續（冇真實頭部追蹤，冇真正視差）。') : '需要用前置鏡頭跟住你嘅視點。影像只喺本機處理。') : tracking ? `用雙眼自然觀看就得。請坐喺螢幕正中，自然咁望住舞台（唔使坐喺鏡頭前面）。估計距離約 ${dist ?? '?'} 厘米。` : '用雙眼自然觀看就得。請望向手機，等鏡頭搵到你個樣。'],
      lines: ['直線對齊', v.note ? v.note : !v.compare ? '睇吓幾條光線、斜線同圓環過摺位嗰度係咪連續、唔屈？' : fine ? '用 ◀ ▶ 微調，直至幾條光線、斜線同圓環都連續、唔屈，然後撳「確認」。' : `撳 A、B、C 比較，揀最直、最連續嗰個，然後撳「揀呢個」。已經直就撳「確認」。（第 ${v.round + 1}/3 輪）`],
      ground: ['虛擬地面', v.note || '睇吓個地面同個球：成塊地係咪一塊平地？'],
      // R56: the picture is the confirmation surface — no need to look down for the button
      'sight-centre': ['多視點確認 · 中間（1/3）', v.note || SIGHT_PROMPT.centre],
      'sight-left': ['多視點確認 · 左邊（2/3）', v.note || SIGHT_PROMPT.left],
      'sight-right': ['多視點確認 · 右邊（3/3）', v.note || SIGHT_PROMPT.right + this.vcalSideInfo('left')],
      // R60: the result screen shows the plan's title and text — the same decision as its buttons
      review: [v.plan?.title ?? (v.solve?.outcome === 'basic' ? '基本校準可用' : v.solve ? '未能完成交叉驗證' : '未能確認'), v.picking ? '揀一個位置重做（其餘位置會保留）：' : v.note],
    };
    const [title, text] = lines[v.stage];
    const sight = v.stage.startsWith('sight-');
    const recorded = new Set(v.records.map((r) => r.side));
    const key = `${v.stage}|${text}|${v.showing}|${v.round}|${v.compare}|${[...recorded].join()}`;
    if (this.vcalCard.dataset.key !== key) {
      this.vcalCard.dataset.key = key;
      const sub = { natural: 1, lines: 2, ground: 3, 'sight-centre': 4, 'sight-left': 4, 'sight-right': 4, review: 4 }[v.stage];
      // D08 R54: STEP 4 names its target (1/3 – 3/3) with three dots (recorded ✓)
      const cur = v.stage.slice(6);
      const dots = sight ? [h('span', { class: 'vcal-dots', 'data-testid': 'vcal-dots', 'aria-label': `已記錄 ${recorded.size}/3` }, ...(['centre', 'left', 'right'] as const).map((sd) => h('i', { class: recorded.has(sd) ? 'done' : sd === cur ? 'cur' : '' }, recorded.has(sd) ? '✓' : '●')))] : [];
      // AC-UX-09: a camera that cannot start gets the same clear notice as the camera step
      this.vcalCard.replaceChildren(h('b', { 'data-testid': 'vcal-progress' }, sight ? `第 3/3 步 · ${title}` : `第 3/3 步 · ${title}（${sub}/4）`, ...dots), h('p', v.stage === 'natural' && err ? { class: 'warn', 'data-testid': 'camera-denied' } : {}, text), this.vcalHoldEl);
    }
    // D08 §2.1: ONE status line — what the controller decided (R50 / R52); the ring shows the hold progress
    const st = sight ? s.vcalStatus : null;
    this.setText(this.vcalHoldText, st ? `${st.text}${st.stuck && st.kind !== 'realign' ? ' 如果你已經移咗，可能係鏡頭設定問題：可以用「進階校準」檢查鏡頭，或者「匯出摘要」。' : ''}` : '');
    this.vcalHoldEl.dataset.kind = st?.kind ?? '';
    // A: green ✓ only for a recorded target; a confirmable still head is neutral; realign is a warning
    this.vcalHoldEl.classList.toggle('ok', st?.kind === 'recorded');
    this.vcalHoldEl.classList.toggle('ready', !!st && st.confirm && st.kind !== 'recorded');
    this.vcalHoldEl.classList.toggle('warn', st?.kind === 'realign');
    this.vcalHoldEl.classList.toggle('empty', !st);
    // R61 UX: a short, clear green frame while 「✓ …位置已成功記錄」 shows, then the next target
    this.vcalCard.classList.toggle('recorded', st?.kind === 'recorded');
    const ring = !!st && !st.confirm && (st.kind === 'tracking' || st.kind === 'moving');
    this.vcalRing.hidden = !ring;
    this.vcalRing.style.setProperty('--p', `${Math.round((st?.progress ?? 0) * 100)}%`);
    const lns = v.stage === 'lines', rev = v.stage === 'review';
    const stuck = !!st?.stuck;
    // D08 review 1 R60: the result screen shows EXACTLY the plan's actions (the text names only those)
    const plan = rev ? v.plan : null;
    const picking = rev && v.picking;
    const act = (id: string) => !!plan && !picking && (plan.actions as string[]).includes(id);
    const redoSides = rev ? s.vcalRedoSides : [];
    const offset = rev && plan?.primary === 'vc-advanced';
    const primary = picking ? '' : plan?.primary ?? (rev ? 'vc-retry-main' : '');
    const vis: Record<string, boolean> = {
      'vc-camera': v.stage === 'natural' && !live, 'vc-sim': v.stage === 'natural' && err,
      'vc-next': v.stage === 'natural' && live, 'vc-advanced': (v.stage === 'natural' && live) || act('vc-advanced') || (rev && !plan && !picking) || (sight && stuck),
      'vc-lines-ok': lns && !v.compare, 'vc-compare': lns && !v.compare,
      'vc-a': lns && v.compare && !fine, 'vc-b': lns && v.compare && !fine, 'vc-c': lns && v.compare && !fine, 'vc-pick': lns && v.compare && !fine,
      'vc-left': lns && fine, 'vc-right': lns && fine, 'vc-undo': lns && fine, 'vc-auto': lns && fine, 'vc-ok': lns && v.compare && (fine || v.round > 0),
      'vc-flat': v.stage === 'ground', 'vc-bulge': v.stage === 'ground', 'vc-dip': v.stage === 'ground', 'vc-lr': v.stage === 'ground', 'vc-unsure': v.stage === 'ground',
      'vc-aligned': sight, 'vc-hide': sight || (lns && fine), 'vc-realign': sight && st?.kind === 'realign', 'vc-retry-target': sight,
      'vc-use-basic': act('vc-use-basic'), 'vc-redo': act('vc-redo') && redoSides.length > 0, 'vc-pick-target': act('vc-pick-target'),
      'vc-retry-main': act('vc-retry-main') || (rev && !plan && !picking), 'vc-keep': act('vc-keep') || (rev && !plan && !picking && v.hadValid),
      'vc-pick-centre': picking, 'vc-pick-left': picking, 'vc-pick-right': picking, 'vc-pick-back': picking,
      // R24 exits (B: 匯出摘要 in every STEP 4 state and on the result screen)
      'vc-back': v.stage !== 'natural' && !rev, 'vc-cancel': rev ? act('vc-cancel') || (!plan && !picking && !v.hadValid) : true,
      'vc-retry': (lns && v.compare) || v.stage === 'ground' || sight,
      'vc-export': sight || (rev && !picking),
      'vc-estimate': s.canEstimate && (v.stage === 'ground' || sight || (rev ? act('vc-estimate') || (!plan && !picking) : false)),
    };
    for (const [id, el] of Object.entries(this.vcalBtns)) el.hidden = !vis[id];
    this.vcalBtns['vc-next'].disabled = !tracking;
    for (const [i, id] of (['vc-a', 'vc-b', 'vc-c'] as const).entries()) this.vcalBtns[id].setAttribute('aria-pressed', String(v.showing === i));
    // D08 R51: enabled exactly when a real sample would be recorded (stable hold or the kept sample)
    this.vcalBtns['vc-aligned'].disabled = !st?.confirm;
    for (const id of ['vc-use-basic', 'vc-redo', 'vc-keep', 'vc-retry-main', 'vc-advanced']) this.vcalBtns[id].classList.toggle('primary', id === primary);
    // R56: the picture is a confirmation surface only during a STEP 4 target, between the card and the controls
    this.vcalTap.hidden = !sight;
    if (sight) {
      const top = this.vcalCard.getBoundingClientRect().bottom + 12;
      const ctl = [this.vcalExits, this.vcalBar].map((e) => e.getBoundingClientRect().top).filter((y) => y > 0);
      this.vcalTap.style.top = `${Math.round(top)}px`;
      this.vcalTap.style.bottom = `${Math.round(innerHeight - (ctl.length ? Math.min(...ctl) : innerHeight) + 12)}px`;
    }
    this.setText(this.vcalBtns['vc-use-basic'], v.hadValid ? '改用基本校準' : '使用基本校準');
    this.setText(this.vcalBtns['vc-retry'], sight ? '由頭再做' : '重試'); // R62c: in STEP 4 it restarts all three targets
    this.setText(this.vcalBtns['vc-redo'], `重新確認${redoSides.length === 2 ? '左右' : redoSides.length === 1 ? SIDE_ZH_UI[redoSides[0]] : ''}`);
    this.vcalBtns['vc-redo'].dataset.redo = redoSides.join(',');
    // the advanced calibration is the main action only for an offset result; otherwise it is an ordinary exit
    const adv = this.vcalBtns['vc-advanced'];
    const advHome = rev && !offset ? this.vcalExits : this.vcalBar;
    if (adv.parentElement !== advHome) advHome.insertBefore(adv, advHome === this.vcalExits ? this.vcalBtns['vc-export'] : null);
    adv.classList.toggle('ghost', advHome === this.vcalExits);
    // one clear action: on the result screen the main action comes first in the bar
    if (rev && primary && this.vcalBar.querySelector('.plane-btn:not([hidden])') !== this.vcalBtns[primary]) {
      for (const id of [primary, ...['vc-use-basic', 'vc-redo', 'vc-pick-target', 'vc-keep', 'vc-retry-main'].filter((x) => x !== primary)]) this.vcalBar.append(this.vcalBtns[id]);
    }
  }
  /** D08 R54: after a side is recorded, how far it is from the centre (vs the display geometry) — a warning, no verdict */
  private vcalSideInfo(side: 'left' | 'right'): string {
    const r = this.setup.vcal?.records.find((x) => x.side === side);
    if (!r?.move || r.moveRatio === undefined) return '';
    const cm = (x: number) => (Math.abs(x) / 10).toFixed(1);
    const warn = r.moveRatio < MOVE_WARN[0] || r.moveRatio > MOVE_WARN[1];
    return `\n${SIDE_ZH_UI[side]}已記錄：距離中間 ${cm(r.move.movedMm)} 厘米（按畫面幾何預期大約 ${cm(r.move.expectedMm)} 厘米）。${warn ? `如果覺得${SIDE_ZH_UI[side]}未對準，可以撳「‹ 返回」重新確認${SIDE_ZH_UI[side]}。` : ''}`;
  }
  /** Directive 06 AC-UX-09: skip / camera denied → the content builder in simulation (set by the consumer UI) */
  onSimulate: () => void = () => {};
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
  private camVerify = h('div', { class: 'cam-verify', 'data-testid': 'cam-verify', role: 'alert' });
  private camVerifyMsg = h('p', { class: 'guide-msg', 'data-testid': 'cam-verify-msg' });
  /** D07 R39: the user's one-tap confirmation for a camera whose identity evidence is only probable / unknown */
  private camConfirm = h('button', { class: 'btn primary hud-btn', 'data-testid': 'cam-confirm', type: 'button', onclick: () => this.setup.confirmCamCheck() }, '係同一個鏡頭') as HTMLButtonElement;
  /** D07 R28 用模擬模式繼續: the user's explicit choice — a labelled simulation show (never chosen silently) */
  private async camSim(): Promise<void> {
    this.setup.cancelSession();
    this.setup.endLiveEntry(); // the explicit choice: no camera profile is used (R38b)
    await this.app.setTrackingMode('MANUAL SIMULATION');
    this.app.tracking.simAuto = true;
    this.setup.go('show');
  }
  private hudProblems = h('div', { class: 'hud-problems', 'data-testid': 'hud-problem-list' });
  private problemsOpen = false;
  /** D07 R48 (§15): 查看問題 / 收起問題 — one control opens and closes the list */
  private hudProblemsBtn!: HTMLElement;
  // Directive 04.2A WP-00: crease-line overlay (created ONCE; a rebuilt node would drop the drag)
  private crease = h('div', { class: 'crease', 'data-testid': 'crease-overlay', role: 'dialog', 'aria-label': '對準摺痕' });
  private creaseLine = h('div', { class: 'crease-line', 'data-testid': 'crease-line' });
  private creaseInfo = h('div', { class: 'crease-info mono', 'data-testid': 'crease-value' });

  constructor(private app: App, private setup: SetupController, private onShow: () => void, private onExport: () => void = () => {}) {
    this.sheet.append(this.panel, this.foot);
    this.stage.append(this.stageLabel, this.stageBody);
    this.foot.append(
      h('button', { class: 'btn foot-btn', 'data-testid': 'setup-skip', onclick: () => this.skip() }, '略過，用模擬模式'),
      h('button', { class: 'btn foot-btn', 'data-testid': 'setup-export', onclick: () => this.onExport() }, '匯出診斷報告'),
    );
    this.buildHud();
    this.buildCrease();
    this.buildPlane();
    this.buildVcal();
    this.showHint.addEventListener('click', () => {
      const t = this.showHint.textContent ?? '';
      if (t) this.dismissed.set(t, performance.now());
      this.showHint.classList.remove('on');
    });
    document.body.append(this.planeUi, this.vcalUi, this.stage, this.sheet, this.hud, this.showHint, this.crease);
    setup.onChange(() => this.render());
    app.on((w) => {
      if (w === 'tracking' || w === 'hinge' || w === 'layout') this.render();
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
      h('div', { class: 'setup-progress' }, progressLabel('crease')),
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

  /** leave setup safely from ANY state; never marks calibration as successful.
   *  Directive 06 AC-UX-09: → the content builder in simulation (never straight into the show) */
  private skip(): void {
    this.setup.cancelSession();
    if (afterSkip() === 'builder') this.onSimulate();
  }

  /** HUD 繼續展示 (show entry: into the show without READY, as before) / 稍後再試 (calibration run: back home, not calibrated) */
  private continueAnyway(): void {
    // D07 R38: 繼續展示 re-checks the camera binding at the tap (a stale check never enters the show)
    if (this.setup.purpose === 'show' && !this.setup.verifyCamBinding()) return this.renderHud();
    this.setup.cancelSession();
    if (this.setup.purpose === 'show') this.setup.go('show');
    else this.setup.go('home');
  }

  /** 重新校準 (Settings): a real redo (side can be re-chosen, D04 F5); ends on 校準完成 → Home (Directive 06 AC-UX-07) */
  recalibrate(): void {
    this.setup.purpose = 'calibrate';
    if (!this.app.cal.deviceConfirmed) return this.setup.go('device');
    this.setup.redoCamera();
  }

  /** Welcome 開始設定: the first-time calibration run (ends on 校準完成) */
  startCalibration(): void {
    this.setup.mode = 'normal'; // an advanced run that was left does not decide the next one
    this.setup.purpose = 'calibrate';
    this.start();
  }

  /** Builder 開始展示 with head tracking: the D04 viewing-position check, then the show */
  startShowEntry(): void {
    this.setup.purpose = 'show';
    this.start();
  }

  private start(): void {
    const c = this.app.cal;
    // returning users: skip what is already known; never repeat the full setup every launch
    if (!c.deviceConfirmed) return this.setup.go('device');
    if (!c.setupComplete && this.setup.purpose === 'calibrate') return this.setup.go('placement');
    void this.app.setTrackingMode('LIVE CAMERA');
    if (this.app.calibration.axisInvalidatedByUpgrade && !this.upgradeNoticeShown) {
      this.upgradeNoticeShown = true;
      toast('校準方式已更新（螢幕中央校準）：舊嘅鏡頭校準已失效，請重新校準一次。其他設定已保留。', 'info', 7000);
    }
    // D07 R28: a show entry never decides from the DEFAULT camera identity — the live camera is verified first
    // (setup.camCheck, in the viewing-position step); a calibration run uses the quick visual steps (normal) or the
    // full camera steps (advanced) (Directive 06-C)
    if (this.setup.purpose === 'show') this.setup.beginCamCheck();
    const next = this.setup.purpose === 'calibrate' ? this.setup.calibrationStep : 'position';
    // Directive 04.2A WP-00: earlier versions never measured the crease → returning users align it once
    if (this.setup.creaseNeeded) {
      this.setup.creaseNext = next;
      return this.setup.go('crease');
    }
    this.setup.go(next);
  }

  /** after the hinge angle: the crease line first when the browser cannot report the fold position */
  private afterHinge(): void {
    const next = this.setup.calibrationStep;
    if (this.setup.creaseNeeded) {
      this.setup.creaseNext = next;
      return this.setup.go('crease');
    }
    this.setup.go(next);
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
    // Directive 06: welcome / home / 校準完成 are still screens (home policy); the builder runs the loop on demand
    app.setLifecycle(step === 'home' || step === 'welcome' || step === 'done' ? 'home' : step === 'show' ? 'show' : 'setup');
    const sheetStep = ['device', 'placement', 'side', 'scale', 'hinge', 'camera'].includes(step);
    this.sheet.style.display = sheetStep ? '' : 'none';
    this.sheet.classList.toggle('compact', step === 'camera' && s.foldAligning);
    this.stage.style.display = sheetStep ? '' : 'none';
    // D07 R38: a camera that changed during the show gets the same panel over the show (the rest of the HUD hidden);
    // D07 R47 (§14.3): in the viewing-position step the panel REPLACES the guidance as well (one message, feet free)
    const camStop = this.camStop();
    const showStop = step === 'show' && camStop;
    this.hud.style.display = step === 'position' || showStop ? '' : 'none';
    this.hud.classList.toggle('cam-only', showStop || (step === 'position' && camStop));
    this.crease.style.display = step === 'crease' ? '' : 'none';
    if (step === 'crease') this.renderCrease();
    // fixed centre target on the stage centreline while the viewer is asked to sit at the centre
    (app.scenes.proof as ProofScene).setCentreTarget(step === 'camera' || step === 'position');
    if (step !== 'vcal') (app.scenes.proof as ProofScene).setPlaneCalibration(step === 'plane');
    this.vcalUi.style.display = step === 'vcal' ? '' : 'none';
    if (step === 'vcal') this.renderVcal();
    this.planeUi.style.display = step === 'plane' ? '' : 'none';
    if (step === 'plane') this.renderPlane();
    if (step !== 'plane' && step !== 'vcal' && !(step === 'camera' && s.foldAligning)) document.body.classList.remove('calib-hidden');
    if (step === 'show' && this.lastStep !== 'show') {
      // F-04: "ready" only when the readiness engine says so — never after skip / simulation
      // consumers see the state as a badge on the show bar (Directive 06: no toast over the character)
      if (app.cal.developerMode) {
        if (s.state?.ready && app.tracking.mode === 'LIVE CAMERA' && !app.tracking.synthetic) toast('準備好！而家可以自然咁望住手機上嘅立體物件。', 'info', 4000);
        else toast(app.tracking.mode === 'LIVE CAMERA' ? '⚠ 未完成校準：立體效果未必正確。撳「重新校準」完成設定。' : '⚠ 模擬模式：冇真實頭部追蹤，冇真正視差。', 'info', 6000);
      }
      if (this.hidePending && this.onPreviewHide) this.onPreviewHide();
      else this.onShow();
      this.hidePending = false;
    }
    this.lastStep = step;
    if (step === 'position') return this.renderHud();
    if (step === 'show') {
      if (showStop) {
        this.renderCamVerify();
        this.showHint.classList.remove('on'); // the panel speaks; no position hint over it
        return;
      }
      return this.renderShowHint();
    }
    this.showHint.classList.remove('on');
    if (!sheetStep) return;
    // build OFF-SCREEN and swap only when the content changed (Directive 03 fix); the footer is
    // outside the swapped body and never re-created (Directive 04 WP-04)
    const live = this.panel;
    const scratch = h('div', { class: 'setup-body' });
    this.panel = scratch;
    try {
      if (step === 'device') this.renderDevice();
      else if (step === 'placement') this.renderPlacement();
      else if (step === 'side') this.renderSide();
      else if (step === 'scale') this.renderScale();
      else if (step === 'hinge') this.renderHinge();
      else if (step === 'camera') this.renderCamera();
    } finally {
      this.panel = live;
    }
    // Directive 06 AC-UX-03: illustrations go to the upper display, text + actions stay on the lower one
    const art = h('div', {});
    scratch.querySelectorAll('.illus, .axis-anim, .dir-track').forEach((el) => art.append(el));
    const stageHtml = progressLabel(step) + art.innerHTML;
    if (stageHtml !== this.lastStageHtml) {
      this.lastStageHtml = stageHtml;
      this.stageLabel.textContent = progressLabel(step);
      this.stageBody.replaceChildren(...art.childNodes);
    }
    scratch.prepend(h('div', { class: 'setup-progress', 'data-testid': 'setup-progress-lower' }, progressLabel(step)));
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

  /** D07 R28 / R29: a valid, current-method calibration is STORED for some camera (Home status, builder 頭部追蹤,
   *  cold start → Home). No camera is needed; the live camera is verified when the show starts (setup.camCheck).
   *  The upgrade notice is not part of it. */
  get calibrated(): boolean {
    const c = this.app.cal;
    if (!this.app.layout || this.setup.creaseNeeded) return false;
    return availableRoles(c, this.app.layout.mode === 'dual').length > 0;
  }
  /** D08 §2.5: every calibrated camera was accepted at the basic tier (Home 「已校準（基本）」) */
  get calibratedBasic(): boolean {
    if (!this.calibrated) return false;
    const c = this.app.cal;
    const roles = availableRoles(c, this.app.layout.mode === 'dual');
    return roles.length > 0 && roles.every((r) => c.cameraProfiles[r].calibrationLevel === 'basic');
  }
  /** D07 §12.2: a valid stored profile whose crease line was aligned for another viewport height — only the short crease
   *  step is needed before the show (never "uncalibrated", never a recalibration) */
  get creaseOnly(): boolean {
    const c = this.app.cal;
    if (!this.app.layout || !this.setup.creaseNeeded) return false;
    return availableRoles(c, this.app.layout.mode === 'dual').length > 0;
  }
  /** applied when the show step is entered: start with the controls hidden (builder 顯示操作列 off) */
  hidePending = false;
  /** set by the app UI: hide the show controls when the show starts */
  onPreviewHide: (() => void) | null = null;

  private centreText(): string {
    if (this.app.layout.mode !== 'dual') return '請坐喺螢幕正中央，望住中央標記。';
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
      const denied = t.camera.state === 'denied' || t.camera.state === 'revoked';
      // Directive 06: a clear notice in plain Chinese (no engine text) and a way on without the camera (AC-UX-09)
      if (err) parts.push(h('p', { class: 'note warn', 'data-testid': 'camera-denied' }, denied ? '鏡頭權限被拒絕。可以喺瀏覽器設定重新允許鏡頭，或者用模擬模式繼續（冇真實頭部追蹤，冇真正視差）。' : '未能開啟鏡頭。可以再試一次，或者用模擬模式繼續（冇真實頭部追蹤，冇真正視差）。'));
      parts.push(h('button', { class: 'btn primary big', 'data-testid': 'enable-camera', onclick: () => void app.setTrackingMode('LIVE CAMERA') }, err ? '再試一次' : '開啟鏡頭'));
      if (err) parts.push(h('button', { class: 'btn big', 'data-testid': 'use-sim', onclick: () => { s.cancelSession(); this.onSimulate(); } }, '用模擬模式繼續'));
      this.panel.append(...parts);
      return;
    }
    const ok = (b: boolean | null, label: string, detail = '') => h('li', { class: b === null ? 'grey' : b ? 'ok' : 'red' }, `${b === null ? '…' : b ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`);
    const tracking = st.status === 'tracking';
    this.panel.append(h('ul', { class: 'checklist' },
      ok(true, '鏡頭影像', cs ? `${cs.width}×${cs.height} @ ${cs.frameRate?.toFixed(0) ?? '?'}fps` : ''),
      ok(tracking ? true : st.status === 'searching' ? false : null, '人面'),
      ok(!st.lowLight, '光線', st.lowLight ? '太暗' : ''),
      ...(dual ? [ok(side !== 'unknown', '鏡頭位置', side === 'unknown' ? '校準後偵測' : `${SIDE_ZH(side)}側`)] : []),
      ok(t.framing.verdict === 'DYNAMIC_CROP_DETECTED' ? false : null, '自動構圖（Center Stage）', t.framing.verdict === 'NOT_RUN' ? '未測試' : t.framing.verdict)));
    const cp = app.cal.cameraProfiles[t.identity.role];
    if (!tracking) {
      this.noFaceSince ??= performance.now();
      this.panel.append(h('p', { class: 'big-msg' }, '請望向手機，確保個樣喺鏡頭範圍內'));
      if (performance.now() - this.noFaceSince > 8000)
        this.panel.append(h('p', { class: 'note warn' }, dual ? '搵唔到你個樣？鏡頭可能喺平放嗰一半：試下將手機掉轉 180°。' : '搵唔到你個樣？試下開光啲，同埋睇吓前置鏡頭有冇被遮住。'));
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
          ...(dual ? [
            h('div', { class: 'illus diagram', html: stageDiagram(side) }),
            h('button', { class: 'linklike', 'data-testid': 'change-side', onclick: () => s.go('side') }, `鏡頭位置：${side === 'unknown' ? '自動偵測' : `${SIDE_ZH(side)}側`}（更改）`)] : []));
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
        ...(dual ? [h('div', { class: 'illus diagram', html: stageDiagram(side) })] : []));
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
      // Directive 06-S SC-06: the column must stay visible top → bottom — the text goes to the upper display's
      // top band, the controls to a compact row at the bottom, and 隱藏介面 clears both
      this.panel.append(
        h('div', { class: 'illus overlay-text' }, h('b', {}, '直線對齊'), h('span', {}, '慢慢將個頭上下移動。條柱喺摺位屈咗或者斷開，就撳 ▲ / ▼，直至點移都係一條直線。')),
        h('div', { class: 'choice four compact-row' },
          h('button', { class: 'choice-card', 'data-testid': 'calib-hide', onclick: () => document.body.classList.add('calib-hidden') }, '隱藏介面'),
          h('button', { class: 'choice-card', 'data-testid': 'fold-up', onclick: () => s.nudgeFold(+3) }, '▲'),
          h('button', { class: 'choice-card', 'data-testid': 'fold-down', onclick: () => s.nudgeFold(-3) }, '▼'),
          h('button', { class: 'choice-card suggest', 'data-testid': 'fold-ok', onclick: () => s.confirmFold(true) }, '已經係直線')),
        h('button', { class: 'linklike', 'data-testid': 'fold-skip', onclick: () => s.confirmFold(false) }, '略過（用估算值，效果可能較差）'));
      return;
    }
    this.panel.append(h('p', { class: 'big-msg' }, '✓ 鏡頭設定完成'), h('button', { class: 'btn primary big', 'data-testid': 'to-position', onclick: () => s.go(dual ? 'plane' : 'position') }, dual ? '下一步：平面確認' : '下一步：觀看位置'));
  }

  /** show mode: if the viewer leaves the good region for > 2 s, fade in ONE instruction (tap to dismiss) */
  private renderShowHint(): void {
    const st = this.setup.state;
    const now = performance.now();
    // D07 R38: the camera is being verified again (restart, back from the background, identity change)
    if (this.setup.purpose === 'show' && this.setup.camCheck?.state === 'checking') {
      this.setText(this.showHint, '確認緊鏡頭…');
      this.showHint.classList.add('on');
      return;
    }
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
    // D07 R28: the live camera could not be verified for the show → one panel, three explicit choices
    this.camVerify.append(this.camVerifyMsg, h('div', { class: 'hud-actions' },
      this.camConfirm,
      h('button', { class: 'btn primary hud-btn', 'data-testid': 'cam-retry', type: 'button', onclick: () => s.retryCamCheck() }, '重試'),
      h('button', { class: 'btn hud-btn', 'data-testid': 'cam-recalibrate', type: 'button', onclick: () => { s.mode = 'normal'; s.redoCamera(); } }, '校準呢個鏡頭'),
      h('button', { class: 'btn hud-btn', 'data-testid': 'cam-sim', type: 'button', onclick: () => void this.camSim() }, '用模擬模式繼續')));
    this.camVerify.hidden = true;
    const btn = (id: string, label: string, fn: () => void, primary = false) => h('button', { class: `btn hud-btn${primary ? ' primary' : ''}`, 'data-testid': id, type: 'button', onclick: fn }, label);
    this.hudProblems.hidden = true;
    this.hud.append(
      this.camVerify,
      this.hudMsg,
      this.hudCamFix,
      this.hudSub,
      this.hudPills,
      this.hudProgress,
      this.hudReady,
      this.hudProblems,
      h('div', { class: 'hud-actions' },
        btn('hud-continue', '繼續展示', () => this.continueAnyway(), true),
        btn('hud-recalibrate', '重新校準', () => { if (s.purpose === 'show') s.mode = 'normal'; s.redoCamera(); }),
        (this.hudProblemsBtn = btn('hud-problems', '查看問題', () => {
          this.problemsOpen = !this.problemsOpen;
          this.renderHud();
        })),
        btn('hud-export', '匯出診斷報告', () => this.onExport())),
    );
  }

  private setText(el: HTMLElement, t: string): void {
    if (el.textContent !== t) el.textContent = t;
  }

  /** D07 R28 / R38 / R39: the camera-check panel (viewing-position step and, after a camera change, over the show) */
  private camStop(): boolean {
    const cc = this.setup.purpose === 'show' ? this.setup.camCheck : null;
    return !!cc && (cc.state === 'unverified' || cc.state === 'blocked' || cc.state === 'confirm');
  }
  private renderCamVerify() {
    const cc = this.setup.purpose === 'show' ? this.setup.camCheck : null;
    const stop = this.camStop();
    this.camVerify.hidden = !stop;
    this.camConfirm.hidden = cc?.state !== 'confirm';
    if (stop) this.setText(this.camVerifyMsg, CAM_CHECK_MSG[cc!.reason ?? 'error']);
    return cc;
  }
  /** update-only: text, status and progress — never re-creates the controls */
  private renderHud(): void {
    const s = this.setup;
    const st = s.state;
    const v = s.volume;
    const app = this.app;
    this.setText(this.hudMsg, st?.instruction ?? '…');
    // D07 R28: unverified / blocked camera → the panel replaces 繼續展示 (another camera's profile is never used)
    const cc = this.renderCamVerify();
    if (cc?.state === 'checking') this.setText(this.hudMsg, '確認緊鏡頭…');
    // Directive 06: during a calibration run this button ends the session (back home, not calibrated); on the
    // way into the show it continues into the show
    const cont = this.hud.querySelector<HTMLElement>('[data-testid="hud-continue"]');
    if (cont) {
      this.setText(cont, s.purpose === 'show' ? '繼續展示' : '稍後再試，返主畫面');
      cont.hidden = !s.camEntryOk; // D07 R38b: only a verified camera (no consumer LIVE entry — developer / test: unchanged)
    }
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
    // D07 R48 (§15): the open list REPLACES the guidance (nothing stacks above it); the same control closes it
    this.hud.classList.toggle('problems-open', this.problemsOpen);
    this.setText(this.hudProblemsBtn, this.problemsOpen ? '收起問題' : '查看問題');
    if (this.problemsOpen) {
      const bad = (st?.checks ?? []).filter((c) => c.status !== 'PASS');
      const key = bad.map((c) => `${c.id}:${c.status}:${c.instruction ?? ''}`).join('|') + `|${app.scale.status}`;
      if (this.hudProblems.dataset.key !== key) {
        this.hudProblems.dataset.key = key;
        this.hudProblems.replaceChildren(
          h('div', { class: 'hud-problems-title' }, bad.length ? '未通過嘅檢查：' : '所有檢查已通過'),
          ...bad.map((c) => h('div', { class: `hud-problem ${STATUS_COLOR[c.status]}` }, `${CHECK_LABEL[c.id] ?? c.id}：${STATUS_ZH[c.status]}${c.instruction ? ` — ${c.instruction}` : ''}`)),
        );
      }
    }
  }
}
