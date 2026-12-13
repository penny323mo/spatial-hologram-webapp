import './ui/styles.css';
import './ui/setup.css';
import { App } from './app';
import { buildSpatialReport, BUILD_SHA, downloadReport, NO_HISTORY_NOTE, SpatialRecorder } from './diagnostics/spatial-report';
import { SetupController } from './setup/setup-controller';
import { AppUI } from './ui/app-ui';
import { toast } from './ui/dom';
import { SetupUI } from './ui/setup-ui';
import { ShowControls } from './ui/show-controls';
import { ConsumerUI } from './ui/consumer-ui';
import * as vc from './setup/visual-calibration';
import './ui/consumer.css';

const stage = document.getElementById('stage')!;
try {
  const app = new App(stage);
  const ui = new AppUI(app);
  const setup = new SetupController(app);
  const recorder = new SpatialRecorder();
  // Directive 04.2 WP-01: after calibration the controls stay visible (never only a static picture)
  const setupUi = new SetupUI(app, setup, () => ui.setHidden(false), () => ui.onExportReport?.());
  ui.onRecalibrate = () => setupUi.recalibrate();
  setupUi.onPreviewHide = () => ui.setHidden(true);
  const show = new ShowControls(app, setup, { setHidden: (x) => ui.setHidden(x), toggleSettings: () => ui.toggleSettings(), closeSheets: () => ui.closeSheet(), openImport: () => ui.openImport(), recalibrate: () => setupUi.recalibrate() });
  const consumer = new ConsumerUI(app, setup, setupUi, show, ui);
  ui.onExportReport = () => {
    // D07 R35: with the frame loop stopped (Home, still screens) the report carries the last show's history at once;
    // the camera is never started for an export (T1 idle / thermal rules unchanged)
    if (!app.running) {
      recorder.useHistory();
      toast(recorder.source === 'last-show' ? `已匯出最近一次展示嘅 ${recorder.samples.length} 個數據點（只存喺本機）。` : NO_HISTORY_NOTE, 'info', 6000);
      downloadReport(buildSpatialReport(app, setup, recorder));
      return;
    }
    recorder.start(10);
    toast('正在記錄 10 秒空間數據（只存喺本機）…', 'info', 10500);
    setTimeout(() => downloadReport(buildSpatialReport(app, setup, recorder)), 10200);
  };
  // D07 R42: back on Home / welcome = the show ended (the next show starts a new diagnostic history session)
  setup.onChange(() => {
    if (setup.step === 'home' || setup.step === 'welcome') recorder.endShow();
  });
  app.on((w) => {
    if (w !== 'frame') return;
    const now = performance.now();
    setup.tick(now);
    recorder.tick(app, setup);
  });
  app.start();
  if (new URLSearchParams(location.search).get('dev') === '1') app.calibration.update({ developerMode: true });
  document.documentElement.dataset.build = BUILD_SHA;
  // test & debugging handle (no secrets, local only)
  (window as unknown as { __spatial: unknown }).__spatial = {
    app, ui, setup, setupUi, recorder, show, consumer, vc,
    report: () => buildSpatialReport(app, setup, recorder),
    // Virtual Observer is code-split and only loaded on demand (developer / test tooling)
    observer: async () => new (await import('./verify/virtual-observer')).VirtualObserver(app),
    compose: async (panels: { title: string; img: string }[], lines: string[], size: number) => (await import('./verify/virtual-observer')).composeFrame(panels, lines, size),
  };
} catch (e) {
  stage.innerHTML = `<div style="padding:24px;font:15px system-ui;color:#ffd1d6">Startup failed: ${String((e as Error)?.message ?? e).replace(/</g, '&lt;')}<br><br>This app needs WebGL 2. Try a current Safari, Chrome or Firefox.</div>`;
  throw e;
}
