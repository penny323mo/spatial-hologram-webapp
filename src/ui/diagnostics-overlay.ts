import type { App } from '../app';
import { readPosture, readSegments } from '../device/capabilities';
import { h } from './dom';

export class DiagnosticsOverlay {
  readonly el = h('div', { class: 'diag mono', 'aria-label': 'Developer diagnostics' });
  private table = h('table');
  private foot = h('p', { class: 'note', style: 'margin:4px 0 0;font-size:9.5px' }, '* frame-callback→render, software only; excludes camera exposure & display scan-out. † heuristic.');
  private apis = h('table');
  private preview: HTMLVideoElement | null = null;
  private lastAt = 0;
  visible = false;

  constructor(private app: App) {
    this.el.append(h('div', { class: 'hdr' }, 'DIAGNOSTICS'), this.table, this.foot, h('div', { class: 'hdr' }, 'DEVICE APIs (runtime-detected)'), this.apis);
    for (const [k, v] of Object.entries(app.capabilities))
      this.apis.append(h('tr', {}, h('td', {}, k), h('td', { style: `color:${v === 'DETECTED' ? '#8dff6a' : 'rgba(220,236,255,.38)'}` }, v)));
  }

  toggle(force?: boolean): void {
    this.visible = force ?? !this.visible;
    this.el.classList.toggle('show', this.visible);
    if (!this.visible && this.preview) {
      this.preview.srcObject = null;
      this.preview.remove();
      this.preview = null;
    }
  }

  update(now: number): void {
    if (!this.visible || now - this.lastAt < 250) return;
    this.lastAt = now;
    const a = this.app;
    const st = a.tracking.stats;
    const live = a.tracking.mode === 'LIVE CAMERA';
    const e = a.eye;
    const cm = (v: number) => (v * 100).toFixed(1);
    const segs = readSegments();
    const buf = a.renderer.drawingBufferSize;
    const rows: [string, string][] = [
      ['FPS', `${a.perf.fps}`],
      ['Frame time', `${a.perf.frameMs.toFixed(1)} ms`],
      ['Tracking mode', a.tracking.mode],
      ['Tracking status', live ? st.status : '—'],
      ['Tracking freq', live ? `${st.hz} Hz` : '—'],
      ['Inference', live ? `${st.inferenceMs.toFixed(1)} ms (${a.tracking.tracker.delegate})` : '—'],
      ['SW latency*', live ? `${st.latencyMs.toFixed(0)} ms` : '—'],
      ['Confidence†', live ? st.confidence.toFixed(2) : '—'],
      ['Faces', live ? String(st.faces) : '—'],
      ['Low light', live ? (st.lowLight ? 'YES' : 'no') : '—'],
      ['Eye (cm)', `${cm(e[0])}, ${cm(e[1])}, ${cm(e[2])}`],
      ['Hinge angle', `${a.cal.hingeAngleDeg.toFixed(0)}° (manual)`],
      ['Posture API', readPosture()],
      ['Segments', segs.length ? segs.map((s) => `${s.w}×${s.h}@${s.y}`).join(' | ') : 'none'],
      ['Layout', `${a.layout.mode} · fold ${a.layout.foldSource}`],
      ['Render res', `${buf.w}×${buf.h} @${a.renderer.pixelRatio.toFixed(2)}x`],
      ['Quality', `L${a.perf.current.level} (${a.perf.preference})`],
      ['Ctx losses', String(a.renderer.contextLossCount)],
      ['Camera frame', live ? `${st.frame.w}×${st.frame.h}` : '—'],
      ['Offline', a.offline.label()],
    ];
    this.table.innerHTML = '';
    for (const [k, v] of rows) this.table.append(h('tr', {}, h('td', {}, k), h('td', {}, v)));
    if (live && a.tracking.camera.state === 'active' && !this.preview) {
      this.preview = h('video', { muted: true, playsinline: true, autoplay: true }) as HTMLVideoElement;
      this.preview.muted = true;
      this.preview.srcObject = a.tracking.camera.video.srcObject;
      this.el.append(this.preview);
      void this.preview.play().catch(() => {});
    }
    if (!live && this.preview) {
      this.preview.remove();
      this.preview = null;
    }
  }
}
