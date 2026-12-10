/**
 * Calibration UI — every parameter of the Spatial Calibration Engine, live. Switches the
 * scene to the Geometry Lab (reference pattern) while open.
 */
import type { App } from '../app';
import { DEVICE_PROFILES, HINGE_PRESETS, type Calibration, type DeviceProfileId } from '../calibration/calibration';
import { h, toast } from './dom';

type NumKey = { [K in keyof Calibration]: Calibration[K] extends number ? K : never }[keyof Calibration];

export function buildCalibrationPanel(app: App, sheet: HTMLElement, close: () => void): () => void {
  const c = () => app.cal;
  const upd = (p: Partial<Calibration>) => app.calibration.update(p);

  const slider = (label: string, key: NumKey, min: number, max: number, step: number, fmt: (v: number) => string) => {
    const out = h('output', { class: 'mono' });
    const input = h('input', { type: 'range', min, max, step, 'aria-label': label }) as HTMLInputElement;
    const sync = () => {
      input.value = String(c()[key]);
      out.textContent = fmt(c()[key] as number);
    };
    input.addEventListener('input', () => upd({ [key]: Number(input.value) } as Partial<Calibration>));
    syncers.push(sync);
    return h('div', { class: 'row' }, h('label', {}, label), input, out);
  };
  const syncers: (() => void)[] = [];

  const presetRow = h('div', { class: 'seg' });
  for (const a of HINGE_PRESETS) {
    const b = h('button', { onclick: () => upd({ hingeAngleDeg: a }) }, `${a}°`);
    presetRow.append(b);
    syncers.push(() => b.setAttribute('aria-pressed', String(c().hingeAngleDeg === a)));
  }

  const modeRow = h('div', { class: 'seg' });
  for (const [m, label] of [['auto', 'Auto'], ['dual', 'Dual plane (fold)'], ['single', 'Single plane']] as const) {
    const b = h('button', { onclick: () => upd({ displayMode: m }) }, label);
    modeRow.append(b);
    syncers.push(() => b.setAttribute('aria-pressed', String(c().displayMode === m)));
  }

  const profileSel = h('select', { 'aria-label': 'Device profile' }) as HTMLSelectElement;
  for (const p of Object.values(DEVICE_PROFILES)) profileSel.append(h('option', { value: p.id }, p.label));
  profileSel.addEventListener('change', () => {
    const p = DEVICE_PROFILES[profileSel.value as DeviceProfileId];
    upd({ deviceProfile: p.id, mmPerCssPx: p.mmPerCssPx, cameraHfovDeg: p.hfovDeg });
  });
  syncers.push(() => (profileSel.value = c().deviceProfile));

  const rotSel = h('select', { 'aria-label': 'Camera rotation' }) as HTMLSelectElement;
  for (const r of [0, 90, 180, 270]) rotSel.append(h('option', { value: r }, `${r}°`));
  rotSel.addEventListener('change', () => upd({ cameraRotation: Number(rotSel.value) as 0 | 90 | 180 | 270 }));
  syncers.push(() => (rotSel.value = String(c().cameraRotation)));

  const mirror = h('input', { type: 'checkbox', 'aria-label': 'Mirror X' }) as HTMLInputElement;
  mirror.addEventListener('change', () => upd({ mirrorX: mirror.checked }));
  syncers.push(() => (mirror.checked = c().mirrorX));

  // Physical scale: match an ID-1 card (85.60 mm) against an on-screen bar.
  const cardBar = h('div', { style: 'height:14px;border-radius:4px;background:linear-gradient(90deg,#35e0ff,#ff4fd8);margin:6px 0' });
  syncers.push(() => (cardBar.style.width = `${85.6 / c().mmPerCssPx}px`));

  const foldInfo = h('div', { class: 'note mono' });
  syncers.push(() => {
    const L = app.layout;
    foldInfo.textContent = L.mode === 'dual'
      ? `Fold @ ${L.foldYCss?.toFixed(0)} css px · source: ${L.foldSource}`
      : 'Single-plane mode (no fold).';
  });

  const distInput = h('input', { type: 'number', min: 15, max: 120, value: 30, 'aria-label': 'Distance cm' }) as HTMLInputElement;
  const distBtn = h('button', {
    class: 'btn',
    onclick: () => {
      const s = app.tracking.calibrateDistance(Number(distInput.value) / 100);
      if (s === null) toast('Distance calibration needs LIVE CAMERA with a tracked face.', 'error');
      else {
        upd({ depthScale: s });
        toast(`Depth scale set to ${s.toFixed(3)}`);
      }
    },
  }, 'Capture');

  sheet.innerHTML = '';
  sheet.append(
    h('h2', {}, 'Spatial calibration', h('button', { class: 'x', 'aria-label': 'Close', onclick: close }, '×')),
    h('p', { class: 'note' }, 'The Geometry Lab is shown while calibrating. Green/amber crosses are drawn ON the glass: they must not move when your head moves. The floor grid must continue straight across the fold.'),
    h('h3', {}, 'Display'),
    h('div', { class: 'row' }, h('label', {}, 'Device profile'), profileSel),
    modeRow,
    h('h3', {}, 'Hinge (interior angle; 180° = flat)'),
    presetRow,
    slider('Hinge angle', 'hingeAngleDeg', 60, 180, 1, (v) => `${v.toFixed(0)}°`),
    h('h3', {}, 'Fold line'),
    foldInfo,
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => upd({ foldYCss: null }) }, 'Auto (API / estimate)'),
      h('span', { class: 'note' }, 'or drag the magenta line on screen.')),
    slider('Hinge gap', 'hingeGapMm', 0, 12, 0.1, (v) => `${v.toFixed(1)} mm`),
    h('h3', {}, 'Physical scale'),
    h('p', { class: 'note' }, 'Hold a bank/ID card (85.6 mm) against the screen and adjust until the bar matches its long edge.'),
    cardBar,
    slider('mm per CSS px', 'mmPerCssPx', 0.08, 0.4, 0.0005, (v) => v.toFixed(4)),
    slider('World scale', 'worldScale', 0.4, 2.5, 0.01, (v) => `×${v.toFixed(2)}`),
    h('h3', {}, 'Front camera'),
    slider('Offset X', 'cameraXmm', -80, 80, 0.5, (v) => `${v.toFixed(1)} mm`),
    slider('Height above fold', 'cameraYmm', -1, 200, 0.5, (v) => (v < 0 ? 'profile' : `${v.toFixed(1)} mm`)),
    slider('Pitch', 'cameraPitchDeg', -30, 30, 0.5, (v) => `${v.toFixed(1)}°`),
    slider('Horizontal FOV', 'cameraHfovDeg', 35, 110, 0.5, (v) => `${v.toFixed(1)}°`),
    h('div', { class: 'row' }, h('label', {}, 'Frame rotation'), rotSel, h('label', { style: 'flex:0 0 auto' }, 'Mirror X'), mirror),
    h('h3', {}, 'Viewer'),
    slider('Eye distance (IPD)', 'ipdMm', 50, 75, 0.5, (v) => `${v.toFixed(1)} mm`),
    h('div', { class: 'row' }, h('label', {}, 'I am this far (cm)'), distInput, distBtn),
    slider('Depth scale', 'depthScale', 0.25, 4, 0.005, (v) => v.toFixed(3)),
    slider('Smoothing (cutoff)', 'smoothMinCutoff', 0.1, 5, 0.05, (v) => `${v.toFixed(2)} Hz`),
    slider('Responsiveness (β)', 'smoothBeta', 0, 0.5, 0.005, (v) => v.toFixed(3)),
    h('div', { class: 'row', style: 'margin-top:14px' },
      h('button', { class: 'btn danger', onclick: () => { app.calibration.reset(); toast('Calibration restored to defaults'); } }, 'Restore defaults'),
      h('span', { class: 'note' }, 'Changes are saved automatically on this device.')),
  );
  const sync = () => syncers.forEach((s) => s());
  sync();
  return sync;
}

/** draggable magenta fold line */
export function attachFoldLine(app: App): HTMLElement {
  const handle = h('div', { class: 'handle', role: 'slider', 'aria-label': 'Fold line position' }, '⇕ FOLD');
  const line = h('div', { class: 'fold-line' }, handle);
  let dragging = false;
  handle.addEventListener('pointerdown', (e) => {
    dragging = true;
    handle.setPointerCapture(e.pointerId);
    e.stopPropagation();
  });
  handle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    if (app.layout.mode !== 'dual') app.calibration.update({ displayMode: 'dual' });
    app.calibration.update({ foldYCss: Math.round(e.clientY) });
  });
  handle.addEventListener('pointerup', () => (dragging = false));
  return line;
}
