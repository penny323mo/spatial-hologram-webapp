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
      ['FPS (render / target)', `${a.perf.fps} / ${a.covered ? 20 : a.targetFps}`],
      ['Frame time', `${a.perf.frameMs.toFixed(1)} ms · p50 ${a.perf.frameStats().median} · p95 ${a.perf.frameStats().p95}`],
      ['Proj. updates', `${a.projectionUpdateHz} /s`],
      ['Idle', `${Math.round(a.loopStats.idleMs / 1000)} s · renders ${a.loopStats.renders}`],
      ['Tracking mode', a.tracking.mode],
      ['Tracking status', live ? st.status : '—'],
      ['Tracking freq', live ? `${st.hz} Hz` : '—'],
      ['Inference', live ? `${st.inferenceMs.toFixed(1)} ms (${a.tracking.tracker.delegate})` : '—'],
      ['SW latency*', live ? `${st.latencyMs.toFixed(0)} ms` : '—'],
      ['Confidence†', live ? st.confidence.toFixed(2) : '—'],
      ['Faces', live ? String(st.faces) : '—'],
      ['Low light', live ? (st.lowLight ? 'YES' : 'no') : '—'],
      ['Eye (cm)', `${cm(e[0])}, ${cm(e[1])}, ${cm(e[2])}`],
      ['Posture API', readPosture()],
      ['Segments', segs.length ? segs.map((s) => `${s.w}×${s.h}@${s.y}`).join(' | ') : 'none'],
      ['Layout', `${a.layout.mode} · fold ${a.layout.foldSource}`],
      ['Render res', `${buf.w}×${buf.h} @${a.renderer.pixelRatio.toFixed(2)}x`],
      ['Quality', `L${a.perf.current.level} (${a.perf.preference})`],
      ['Ctx losses', String(a.renderer.contextLossCount)],
      ['Camera frame', live ? `${st.frame.w}×${st.frame.h}` : '—'],
      ['Offline', a.offline.label()],
    ];
    const U = 'UNAVAILABLE';
    const ang = a.angle;
    const hs = a.hinge.stats(now);
    const prov = a.hinge.availabilityTable();
    const pst = (id: string) => prov.find((p) => p.id === id)?.availability.status ?? U;
    const imuModel = a.cal.imuModel;
    const cs = a.tracking.camera.settings;
    const id = a.tracking.identity;
    const cp = a.cal.cameraProfiles[id.role];
    const L = a.layout;
    const f3 = (v: readonly number[]) => v.map((x) => (x * 100).toFixed(1)).join(', ');
    const deg = (v: readonly number[]) => v.map((x) => x.toFixed(2)).join(', ');
    const hinge: [string, string][] = [
      ['Physical angle', ang ? `${ang.angleDegrees.toFixed(1)}° ${({ DIRECT_SENSOR_READING: '(sensor)', ESTIMATED_ANGLE: '(estimated)', MANUALLY_CALIBRATED: '(manual)', FIXED_ANGLE: '(assumed)', UNAVAILABLE: '' } as Record<string, string>)[ang.source]}${ang.isStale ? ' STALE' : ''}` : U],
      ['Angle source', ang ? `${ang.source} (${ang.provider})` : U],
      ['Angle confidence', ang ? ang.confidence.toFixed(2) : U],
      ['Angle update rate', ang && (ang.source === 'DIRECT_SENSOR_READING' || ang.source === 'ESTIMATED_ANGLE') ? `${hs.rateHz} Hz` : `${hs.rateHz} Hz (no sensor)`],
      ['Angle data age', hs.ageMs === null ? U : `${hs.ageMs.toFixed(0)} ms`],
      ['Calibration error', imuModel?.validationErrorDeg != null ? `${imuModel.validationErrorDeg.toFixed(1)}° (IMU)` : U],
      ['Native API', pst('P1-native')],
      ['Web API', pst('P0-web')],
      ['IMU', `${pst('P2-imu')} · ${a.hinge.providers.p2.eventRate}/s`],
    ];
    const camera: [string, string][] = [
      ['Active camera', cs ? `${cs.label || 'unlabeled'}` : U],
      ['Camera role', `${id.role}${id.identified ? '' : ' (unidentified)'}`],
      ['Facing mode', cs?.facingMode ?? U],
      ['Actual resolution', cs?.width ? `${cs.width}×${cs.height}` : U],
      ['Actual capture FPS', st.captureFps !== null && live ? `${st.captureFps} (setting ${cs?.frameRate?.toFixed(0) ?? '?'})` : cs?.frameRate ? `${cs.frameRate.toFixed(0)} (setting)` : U],
      ['Estimated FOV', `${cp.hfovDeg.toFixed(1)}° (${cp.calibrated ? 'calibrated' : 'default'})`],
      ['Camera profile', `${id.role} v${cp.version}${cp.calibrated ? '' : ' UNCALIBRATED'}`],
      ['Dynamic crop test', a.tracking.framing.verdict],
      ['Auto framing ctrl', cs ? cs.framingControls.filter((k) => k !== 'zoom').join(',') || 'not exposed' : U],
      ['Face det. rate', live ? `${(st.detectionRate * 100).toFixed(0)}%` : U],
      ['Landmark jitter', live && st.landmarkJitterMm !== null ? `${st.landmarkJitterMm.toFixed(1)} mm est.` : U],
      ['Tracking losses', live ? String(st.lossCount) : U],
      ['Dropped frames', live ? String(st.droppedFrames) : U],
      ['Face light', `${a.cal.faceLight} · ${a.faceLightCtl.level.toFixed(2)}`],
    ];
    const fusion: [string, string][] = [
      ['Camera world pos', `${f3(L.camera.position)} cm`],
      ['Camera out-axis', deg(L.camera.out)],
      ['Eye (world)', `${f3(e)} cm`],
      ['Upper plane top', L.dual ? `${f3(L.dual.upper.pc)} cm` : 'single plane'],
      ['Hinge transform', L.dual ? `u=(${deg(L.dual.upperUp)}) @${L.hingeAngleDeg.toFixed(1)}°` : U],
      ['Cam→world (R)', `[${deg(L.camera.right)} | ${deg(L.camera.up)} | ${deg(L.camera.out)}]`],
      ['Projection updates', `${a.projectionUpdateHz} /s`],
      ['Timestamp sync', live && st.fusionAngleDeg !== null ? `θcapture ${st.fusionAngleDeg.toFixed(1)}° · skew ${st.fusionSkewDeg?.toFixed(2)}°` : 'n/a (no live frames)'],
      ['Frame snapshot', a.snapshot ? `#${a.snapshot.frameId} θ ${a.snapshot.hingeAngleDeg.toFixed(1)}°` : U],
    ];
    this.table.innerHTML = '';
    const sect = (title: string, list: [string, string][]) => {
      if (title) this.table.append(h('tr', {}, h('td', { colspan: 2, class: 'hdr', style: 'text-align:left' }, title)));
      for (const [k, v] of list) this.table.append(h('tr', {}, h('td', {}, k), h('td', {}, v)));
    };
    sect('', rows);
    sect('HINGE', hinge);
    sect('CAMERA', camera);
    sect('FUSION', fusion);
    if (live && a.tracking.camera.state === 'active' && !this.preview) {
      this.preview = h('video', { muted: true, playsinline: true, autoplay: true }) as HTMLVideoElement;
      this.preview.muted = true;
      this.preview.srcObject = a.tracking.camera.video.srcObject;
      this.el.append(this.preview);
      void this.preview.play().catch(() => {});
    }
    // follow camera switches: never show a stopped/old stream while identifying cameras
    if (this.preview && this.preview.srcObject !== a.tracking.camera.video.srcObject) {
      this.preview.srcObject = a.tracking.camera.video.srcObject;
      void this.preview.play().catch(() => {});
    }
    if (!live && this.preview) {
      this.preview.remove();
      this.preview = null;
    }
  }
}
