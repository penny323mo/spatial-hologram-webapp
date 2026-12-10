import './ui/styles.css';
import { App } from './app';
import { AppUI } from './ui/app-ui';

const stage = document.getElementById('stage')!;
try {
  const app = new App(stage);
  const ui = new AppUI(app);
  app.start();
  // test & debugging handle (no secrets, local only)
  (window as unknown as { __spatial: unknown }).__spatial = { app, ui };
} catch (e) {
  stage.innerHTML = `<div style="padding:24px;font:15px system-ui;color:#ffd1d6">Startup failed: ${String((e as Error)?.message ?? e).replace(/</g, '&lt;')}<br><br>This app needs WebGL 2. Try a current Safari, Chrome or Firefox.</div>`;
  throw e;
}
