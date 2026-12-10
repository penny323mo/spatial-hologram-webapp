/**
 * Consumer UI (Traditional Chinese): home screen + Spatial Setup Assistant + guidance HUD.
 * No technical sliders here — those live in Developer Mode only.
 */
import type { App } from '../app';
import type { SetupController } from '../setup/setup-controller';
import type { CheckStatus } from '../setup/readiness';
import { h, toast } from './dom';

const ICON = {
  tabletop: `<svg viewBox="0 0 120 80" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M14 66h92" stroke="#35e0ff" stroke-width="4"/><path d="M60 66 L44 16" stroke="#8dff6a" stroke-width="4"/><path d="M22 74h76" stroke="#ffffff22" stroke-width="2"/><text x="66" y="30" fill="#ffc14d" font-size="10" font-family="system-ui">θ</text></svg>`,
  flat: `<svg viewBox="0 0 120 80" fill="none" stroke-linecap="round"><path d="M10 60h100" stroke="#8dff6a" stroke-width="4"/><path d="M60 54v12" stroke="#ff4fd8" stroke-width="1.5" stroke-dasharray="2 3"/></svg>`,
  phone: `<svg viewBox="0 0 120 80" fill="none"><rect x="44" y="8" width="32" height="64" rx="6" stroke="#e8f4ff" stroke-width="3"/></svg>`,
};

const STATUS_COLOR: Record<CheckStatus, string> = { PASS: 'ok', ADJUST: 'amber', UNVERIFIED: 'amber', UNAVAILABLE: 'grey', FAIL: 'red' };
const CHECK_LABEL: Record<string, string> = { axis: '方向', position: '位置', latency: '延遲', device: '裝置', hinge: '角度', cameraPosition: '鏡頭位置', cameraIdentity: '鏡頭', face: '人面', distance: '距離', horizontal: '水平', vertical: '高度', lighting: '光線', projection: '投影' };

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

export class SetupUI {
  private home = h('div', { class: 'home', role: 'dialog', 'aria-label': '開始' });
  private panel = h('div', { class: 'setup', role: 'dialog', 'aria-label': '空間設定助手' });
  private hud = h('div', { class: 'guide-hud', 'aria-live': 'polite' });
  private lastStep = '';
  private noFaceSince: number | null = null;
  private showHint = h('div', { class: 'show-hint', 'aria-live': 'polite' });
  private offSince: number | null = null;

  constructor(private app: App, private setup: SetupController, private onShow: () => void) {
    document.body.append(this.home, this.panel, this.hud, this.showHint);
    setup.onChange(() => this.render());
    app.on((w) => {
      if (w === 'tracking' || w === 'hinge') this.render();
    });
    this.render();
    // the camera step depends on time (no-face hint after 8 s) → refresh once per second
    setInterval(() => {
      if (this.setup.step === 'camera') this.render();
    }, 1000);
  }

  open(step: 'home' | 'device' | 'camera' | 'position' = 'home'): void {
    this.setup.go(step);
  }

  private start(): void {
    const c = this.app.cal;
    // returning users: skip what is already known; never repeat the full setup every launch
    if (!c.deviceConfirmed) return this.setup.go('device');
    if (!c.setupComplete) return this.setup.go('placement');
    void this.app.setTrackingMode('LIVE CAMERA');
    this.setup.go('position');
  }

  render(): void {
    const s = this.setup;
    const app = this.app;
    const step = s.step;
    document.body.dataset.setup = step;
    this.home.style.display = step === 'home' ? '' : 'none';
    this.panel.style.display = ['device', 'placement', 'hinge', 'camera'].includes(step) ? '' : 'none';
    this.hud.style.display = step === 'position' ? '' : 'none';
    if (step === 'show' && this.lastStep !== 'show') {
      // F-04: "ready" only when the readiness engine says so — never after skip / simulation
      if (s.state?.ready && app.tracking.mode === 'LIVE CAMERA') toast('準備好！而家可以自然咁望住手機上嘅立體物件。', 'info', 4000);
      else toast(app.tracking.mode === 'LIVE CAMERA' ? '⚠ 未完成校準：立體效果未必正確。撳「重新校準」完成設定。' : '⚠ 模擬模式：冇真實頭部追蹤，冇真正視差。', 'info', 6000);
      this.onShow();
    }
    this.lastStep = step;
    if (step === 'home') return this.renderHome();
    if (step === 'position') return this.renderHud();
    if (step === 'show') return this.renderShowHint();
    this.showHint.classList.remove('on');
    // build OFF-SCREEN and swap only when the content changed: the camera step re-renders every second
    // and on tracking events; replacing identical buttons each time can swallow a tap on a slow device
    // (found by verify-live on the CI runner: 開啟鏡頭 detached before the click landed)
    const live = this.panel;
    const scratch = h('div', {});
    this.panel = scratch;
    try {
    const steps = ['device', 'placement', 'hinge', 'camera'];
    const dots = h('div', { class: 'steps' }, ...steps.map((_x, i) => h('i', { class: i <= steps.indexOf(step) ? 'on' : '' })));
    this.panel.append(dots);
    if (step === 'device') {
      const r = s.recognition;
      const isDuo = r.device === 'iphone-duo-inner';
      this.panel.append(
        h('h2', {}, '你用緊咩裝置？'),
        h('p', { class: 'note' }, isDuo ? `偵測到：iPhone Duo 內屏（可信度 ${Math.round(r.confidence * 100)}%）。網頁無法直接讀取裝置型號，請確認一次。` : '未能確定裝置型號（網頁無法直接讀取），請揀一次，之後會記住。'),
        h('div', { class: 'choice' },
          h('button', { class: `choice-card ${isDuo ? 'suggest' : ''}`, 'data-testid': 'choose-duo', onclick: () => { s.confirmDevice(true); s.go('placement'); }, html: `${ICON.tabletop}<b>iPhone Duo 半摺</b><span>下半部平放、上半部打開</span>` }),
          h('button', { class: 'choice-card', 'data-testid': 'choose-phone', onclick: () => { s.confirmDevice(false); s.go('camera'); }, html: `${ICON.phone}<b>普通手機 / 平板 / 電腦</b><span>單一屏幕「窗口」模式</span>` })),
      );
    } else if (step === 'placement') {
      this.panel.append(
        h('h2', {}, '擺好手機'),
        h('div', { class: 'illus', html: ICON.tabletop }),
        h('ol', { class: 'steps-list' },
          h('li', {}, '打開手機，內屏向住你'),
          h('li', {}, '將其中一半平放喺枱面，另一半向上打開（鏡頭喺向上嗰一半）'),
          h('li', {}, '畫面要直向顯示，摺位係橫向'),
          h('li', {}, '手機保持穩定，唔好拎喺手')),
        h('p', { class: 'note' }, '如果之後一直搵唔到你個樣，試下將手機掉轉 180°（換另一半向上）。'),
        h('button', { class: 'btn primary big', 'data-testid': 'placement-done', onclick: () => { s.confirmPlacement(); s.computeRecommendations(); s.go('hinge'); } }, '已經擺好'),
      );
    } else if (step === 'hinge') {
      const rec = s.recommendedAngle;
      const ang = app.angle;
      const sensor = ang && (ang.source === 'DIRECT_SENSOR_READING' || ang.source === 'ESTIMATED_ANGLE');
      const choose = (deg: number) => {
        app.calibration.update({ hingeAngleDeg: deg, manualAngleSet: true, hingeMode: sensor ? app.cal.hingeMode : 'manual' });
        s.go('camera');
      };
      this.panel.append(h('h2', {}, `建議將手機打開至約 ${rec}°`), h('div', { class: 'illus', html: angleDiagram(rec) }));
      if (sensor) {
        const d = ang!.angleDegrees - rec;
        this.panel.append(
          h('p', { class: 'big-msg' }, Math.abs(d) <= 6 ? '✓ 角度合適' : d < 0 ? '請再打開少少' : '請稍微合埋少少'),
          h('p', { class: 'note mono' }, `目前約 ${ang!.angleDegrees.toFixed(0)}° · 來源 ${angleSourceLabel(ang!.source)}`),
          h('button', { class: 'btn primary big', onclick: () => s.go('camera') }, '下一步'),
        );
      } else {
        this.panel.append(
          h('p', { class: 'note' }, '網頁無法直接讀取摺疊角度。請按照上圖打開手機，然後揀最接近嘅角度（你確認嘅角度唔會標示為感應器讀數）。'),
          h('div', { class: 'choice three' },
            ...[90, rec, 135].filter((v, i, a) => a.indexOf(v) === i).map((deg) =>
              h('button', { class: `choice-card ${deg === rec ? 'suggest' : ''}`, 'data-testid': `angle-${deg}`, onclick: () => choose(deg), html: `${angleDiagram(deg)}<b>約 ${deg}°${deg === rec ? '（建議）' : ''}</b>` }))),
        );
      }
    } else if (step === 'camera') {
      this.renderCamera();
    }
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

  private renderHome(): void {
    this.home.innerHTML = '';
    this.home.append(h('div', { class: 'home-inner' },
      h('h1', { html: '口袋<em>空間舞台</em>' }),
      h('p', {}, '將 iPhone Duo 半摺放喺枱面，跟住簡單提示調整，就會見到彷彿企喺手機上嘅立體物件。'),
      h('button', { class: 'btn primary hero', 'data-testid': 'start-show', onclick: () => this.start() }, '開始空間展示'),
      h('p', { class: 'note' }, '鏡頭影像只喺本機處理，唔會上載或儲存。呢個係單一觀看者嘅透視錯覺，唔係真正全息投影。'),
      h('button', { class: 'linklike', 'data-testid': 'open-dev', onclick: () => { this.app.calibration.update({ developerMode: true }); this.setup.go(this.app.cal.deviceConfirmed ? 'show' : 'device'); } }, '開發者模式')));
  }

  private renderCamera(): void {
    const app = this.app;
    const s = this.setup;
    const t = app.tracking;
    const st = t.stats;
    const live = t.mode === 'LIVE CAMERA';
    const cs = t.camera.settings;
    this.panel.append(h('h2', {}, '鏡頭設定'));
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
      ok(tracking && st.faces >= 1 ? true : null, '雙眼'),
      ok(!st.lowLight, '光線', st.lowLight ? '太暗' : ''),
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
    // escape hatch: camera-position FAIL (contradiction / stale axis) → redo axis + side
    const camFail = this.setup.guidanceInput().cameraPosition === 'FAIL' && app.cal.cameraSideWhenUp !== 'unknown';
    if (camFail) {
      this.panel.append(h('p', { class: 'note warn' }, '鏡頭方向或位置同偵測結果唔一致。'), h('button', { class: 'btn primary big', 'data-testid': 'redo-camera', onclick: () => s.redoCamera() }, '重新設定鏡頭'));
      return;
    }
    // (a) motion-driven axis calibration (Directive 03 §2), then the direction self-check (§4)
    if (!cp.axisCalibrated || s.axisActive) {
      const st2 = s.axisStatus;
      if (!s.axisActive) {
        if (st2?.state === 'FAILED') this.panel.append(h('p', { class: 'note warn', 'data-testid': 'axis-failed' }, st2.failure ?? '校正失敗'));
        this.panel.append(
          h('p', {}, '自動校正鏡頭方向：跟住提示將成個頭向左、返中間、向右、返中間，最後再向左少少作驗證。每一步移好之後停定就得，唔使趕。'),
          h('button', { class: 'btn primary big', 'data-testid': 'axis-test', onclick: () => s.startAxisTest() }, st2?.state === 'FAILED' ? '重新開始' : '開始'));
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
    if (!cp.directionConfirmed) {
      const dot = h('i', { class: 'dir-dot' });
      const track = h('div', { class: 'dir-track', 'data-testid': 'dir-track' }, h('span', { class: 'dir-l' }, '你嘅左'), dot, h('span', { class: 'dir-r' }, '你嘅右'));
      const upd = () => {
        if (!dot.isConnected) return;
        const x = app.eye[0] - app.layout.stageAnchor[0];
        dot.style.left = `${50 + Math.max(-1, Math.min(1, x / 0.12)) * 45}%`;
        requestAnimationFrame(upd);
      };
      requestAnimationFrame(upd);
      this.panel.append(
        h('h3', {}, '方向檢查'),
        h('p', {}, '慢慢將成個頭向你自己嘅左邊、再向右邊平移。個點代表你嘅位置：你向左，個點應該向左；你向右，個點應該向右。'),
        track,
        h('div', { class: 'choice three' },
          h('button', { class: 'choice-card suggest', 'data-testid': 'dir-correct', disabled: !s.directionExplored, onclick: () => s.directionAnswer('correct') }, s.directionExplored ? '方向正確' : '請先左右移動'),
          h('button', { class: 'choice-card', 'data-testid': 'dir-reversed', onclick: () => s.directionAnswer('reversed') }, '方向相反'),
          h('button', { class: 'choice-card', 'data-testid': 'dir-redo', onclick: () => s.directionAnswer('redo') }, '重新校準')));
      return;
    }
    // (b) camera side: infer, then ONE confirmation
    if (app.cal.cameraSideWhenUp === 'unknown' && app.layout.mode === 'dual') {
      if (s.side.collecting) {
        this.panel.append(h('p', { class: 'big-msg' }, '請坐喺手機正前方中間，望住舞台…'));
        return;
      }
      const inferred = s.side.inferred;
      if (s.pendingOpposite) {
        const zh = (x: string) => (x === 'left' ? '左邊' : '右邊');
        this.panel.append(
          h('p', { class: 'big-msg' }, `偵測結果係${zh(inferred)}，你揀咗${zh(s.pendingOpposite)}。確定？`),
          h('div', { class: 'choice' },
            h('button', { class: 'choice-card', 'data-testid': 'side-force', onclick: () => s.confirmSide(s.pendingOpposite!, true) }, `確定係${zh(s.pendingOpposite)}`),
            h('button', { class: 'choice-card suggest', onclick: () => s.confirmSide(inferred as 'left' | 'right') }, `用偵測結果（${zh(inferred)}）`)));
        return;
      }
      const sideZh = (x: string) => (x === 'left' ? '左邊' : '右邊');
      if (!s.side.xs.length) {
        this.panel.append(h('p', {}, '而家判斷鏡頭喺屏幕邊一邊：請坐正喺手機正前方。'), h('button', { class: 'btn primary big', 'data-testid': 'side-infer', onclick: () => s.startSideInference() }, '開始'));
        return;
      }
      this.panel.append(
        h('p', { class: 'big-msg' }, inferred === 'unknown' ? '鏡頭喺屏幕邊一邊？' : `鏡頭似乎喺屏幕${sideZh(inferred)}，啱唔啱？`),
        h('div', { class: 'choice' },
          h('button', { class: `choice-card ${inferred === 'left' ? 'suggest' : ''}`, 'data-testid': 'side-left', onclick: () => s.confirmSide('left') }, '◀︎ 左邊'),
          h('button', { class: `choice-card ${inferred === 'right' ? 'suggest' : ''}`, 'data-testid': 'side-right', onclick: () => s.confirmSide('right') }, '右邊 ▶︎')),
      );
      return;
    }
    // (c) fold-offset alignment (F-07): the lens distance from the fold is only ESTIMATED (±25 mm)
    if (app.layout.mode === 'dual' && app.cal.deviceProfile === 'iphone-duo-inner' && !app.cal.cameraFoldAligned && !s.foldStepDone) {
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

  /** show mode: if the viewer leaves the good region for > 2 s, fade in ONE instruction */
  private renderShowHint(): void {
    const st = this.setup.state;
    const now = performance.now();
    const live = this.app.tracking.mode === 'LIVE CAMERA';
    const off = live && st && !st.ready && st.instruction;
    if (off) this.offSince ??= now;
    else this.offSince = null;
    const on = off && this.offSince !== null && now - this.offSince > 2000;
    this.showHint.textContent = on ? st!.instruction! : '';
    this.showHint.classList.toggle('on', !!on);
  }

  private renderHud(): void {
    const s = this.setup;
    const st = s.state;
    const v = s.volume;
    this.hud.innerHTML = '';
    const pills = h('div', { class: 'pills' });
    for (const c of st?.checks ?? []) {
      if (!CHECK_LABEL[c.id]) continue;
      pills.append(h('span', { class: `pill ${STATUS_COLOR[c.status]}`, title: c.status }, CHECK_LABEL[c.id]));
    }
    const eye = this.app.eye;
    const a = this.app.layout.stageAnchor;
    const dist = Math.hypot(eye[0] - a[0], eye[1] - a[1], eye[2] - a[2]);
    const tracking = this.app.tracking.stats.status === 'tracking';
    const round5 = (m: number) => Math.round((m * 100) / 5) * 5;
    const camFail = st?.checks.find((c) => c.id === 'cameraPosition' && c.status === 'FAIL');
    this.hud.append(
      h('div', { class: 'guide-msg', 'data-testid': 'guide-instruction' }, st?.instruction ?? '…'),
      ...(camFail ? [h('button', { class: 'btn primary', onclick: () => this.setup.redoCamera() }, '重新設定鏡頭位置')] : []),
      h('div', { class: 'guide-sub' },
        tracking ? `估算距離（由舞台中心計）：約 ${round5(dist)} 厘米` : '未追蹤到人面',
        v && Number.isFinite(v.distance[0]) ? ` · 建議 ${round5(v.distance[0])}–${round5(v.distance[1])} 厘米` : '',
        this.app.cal.cameraProfiles[this.app.tracking.identity.role].calibrated ? '' : '（單鏡頭估算，非精確量度）'),
      pills,
      st?.ready && this.app.tracking.mode === 'LIVE CAMERA' ? h('div', { class: 'guide-ready' }, st.kind === 'sensor' ? '準備好' : '準備好（引導校準）') : h('div', { class: 'guide-progress' }, h('i', { style: `width:${Math.min(100, ((st?.stableForMs ?? 0) / 1800) * 100)}%` })),
      h('button', { class: 'btn small', onclick: () => s.go('show') }, '略過'),
    );
  }
}
