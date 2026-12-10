/**
 * Calibration UI — every parameter of the Spatial Calibration Engine, live. Switches the
 * scene to the Geometry Lab (reference pattern) while open.
 *  - HINGE (WP-HINGE): mode, live angle/source/confidence/rate/age, provider availability,
 *    tabletop IMU wizard, manual presets + custom slider, recalibrate/reset.
 *  - CAMERA (WP-UDC): the ACTIVE camera's own profile (never shared across cameras).
 */
import type { App } from '../app';
import { DEVICE_PROFILES, HINGE_PRESETS, type Calibration, type CameraProfile, type DeviceProfileId, type HingeMode } from '../calibration/calibration';
import { fitImuModel, type ImuCalibrationPoint } from '../hinge/angle-math';
import { currentOrientation } from '../hinge/providers';
import { h, toast } from './dom';

type NumKey = { [K in keyof Calibration]: Calibration[K] extends number ? K : never }[keyof Calibration];
type CamNumKey = { [K in keyof CameraProfile]: CameraProfile[K] extends number ? K : never }[keyof CameraProfile];

const HINGE_MODES: { id: HingeMode; label: string }[] = [
  { id: 'auto', label: 'Auto detection' },
  { id: 'direct', label: 'Direct sensor' },
  { id: 'imu', label: 'Tabletop IMU' },
  { id: 'manual', label: 'Manual' },
  { id: 'fixed', label: 'Fixed' },
];

export function buildCalibrationPanel(app: App, sheet: HTMLElement, close: () => void): () => void {
  const c = () => app.cal;
  const upd = (p: Partial<Calibration>) => app.calibration.update(p);
  const role = () => app.tracking.identity.role;
  const cam = () => c().cameraProfiles[role()];
  const syncers: (() => void)[] = [];

  const sliderRow = (label: string, get: () => number, set: (v: number) => void, min: number, max: number, step: number, fmt: (v: number) => string) => {
    const out = h('output', { class: 'mono' });
    const input = h('input', { type: 'range', min, max, step, 'aria-label': label }) as HTMLInputElement;
    input.addEventListener('input', () => set(Number(input.value)));
    syncers.push(() => {
      if (document.activeElement !== input) input.value = String(get());
      out.textContent = fmt(get());
    });
    return h('div', { class: 'row' }, h('label', {}, label), input, out);
  };
  const slider = (label: string, key: NumKey, min: number, max: number, step: number, fmt: (v: number) => string) =>
    sliderRow(label, () => c()[key] as number, (v) => upd({ [key]: v } as Partial<Calibration>), min, max, step, fmt);
  const camSlider = (label: string, key: CamNumKey, min: number, max: number, step: number, fmt: (v: number) => string) =>
    sliderRow(label, () => cam()[key] as number, (v) => app.calibration.updateCamera(role(), { [key]: v }), min, max, step, fmt);

  // ---------------- HINGE ----------------
  const modeRow = h('div', { class: 'seg', 'data-testid': 'hinge-modes' });
  for (const m of HINGE_MODES) {
    const b = h('button', { onclick: () => upd({ hingeMode: m.id }) }, m.label);
    modeRow.append(b);
    syncers.push(() => b.setAttribute('aria-pressed', String(c().hingeMode === m.id)));
  }
  const live = h('div', { class: 'note mono', 'data-testid': 'hinge-live' });
  const providers = h('table', { class: 'avail mono' });
  syncers.push(() => {
    const s = app.angle;
    const st = app.hinge.stats(performance.now());
    live.textContent = s
      ? `Angle ${s.angleDegrees.toFixed(1)}° · ${s.source}${s.isStale ? ' (STALE)' : ''} · conf ${s.confidence.toFixed(2)} · ${s.isCalibrated ? 'calibrated' : 'uncalibrated'} · ${st.rateHz} Hz · age ${st.ageMs === null ? '—' : `${st.ageMs.toFixed(0)} ms`}`
      : 'Angle —';
    providers.innerHTML = '';
    for (const p of app.hinge.availabilityTable())
      providers.append(h('tr', {}, h('td', {}, `${p.id} ${p.label}`), h('td', { class: `st-${p.availability.status}` }, p.availability.status), h('td', { class: 'note' }, 'detail' in p.availability ? (p.availability.detail ?? '') : '')));
  });

  const presetRow = h('div', { class: 'seg' });
  for (const a of HINGE_PRESETS) {
    const b = h('button', { onclick: () => upd({ hingeAngleDeg: a, manualAngleSet: true, ...(c().hingeMode === 'fixed' ? {} : {}) }) }, `${a}°`);
    presetRow.append(b);
    syncers.push(() => b.setAttribute('aria-pressed', String(c().hingeAngleDeg === a)));
  }

  // Tabletop IMU wizard (flat 180° → 90° → verify 135°)
  const imu = app.hinge.providers.p2;
  const imuStatus = h('div', { class: 'note mono', 'data-testid': 'imu-status' });
  const points: ImuCalibrationPoint[] = [];
  let validation: ImuCalibrationPoint | null = null;
  const capture = (angle: number, isValidation = false) => {
    if (imu.permission !== 'granted') return toast('Enable the motion sensor first.', 'error');
    const pitch = imu.freshPitch();
    if (pitch === null) return toast('No fresh motion data (last reading too old) — keep the page open and try again.', 'error');
    if (!imu.lastLevel) return toast('The hinge is not level (phone tilted sideways) — put it flat on a level table.', 'error');
    if (!imu.lastAtRest) return toast('The phone is moving — rest the lower half flat and still, then capture again.', 'error');
    const pt = { angle, pitch };
    if (isValidation) validation = pt;
    else {
      const i = points.findIndex((p) => p.angle === angle);
      if (i >= 0) points[i] = pt;
      else points.push(pt);
    }
    const r = fitImuModel(points, validation ?? undefined);
    if (!r.ok) imuStatus.textContent = `Captured ${points.map((p) => `${p.angle}°`).join(', ')} — ${r.reason}`;
    else {
      imuStatus.textContent = `Model: θ = ${r.model.slope.toFixed(3)}·φ + ${r.model.offset.toFixed(1)}${r.model.validationErrorDeg === null ? ' — now verify at 135°' : ` · validation error ${r.model.validationErrorDeg.toFixed(1)}°`}`;
      if (r.model.validationErrorDeg !== null) {
        // a model over the 3° target is stored for inspection but NOT usable (provider reports NEEDS_CALIBRATION)
        upd({ imuModel: r.model, imuScreenOrientation: currentOrientation() });
        toast(r.model.validationErrorDeg <= 3 ? 'IMU model validated (≤3°).' : `Validation error ${r.model.validationErrorDeg.toFixed(1)}° exceeds the 3° target — model NOT used. Recapture.`, r.model.validationErrorDeg <= 3 ? 'info' : 'error');
      }
    }
  };
  syncers.push(() => {
    if (!imuStatus.textContent || imuStatus.dataset.live === '1') {
      imuStatus.dataset.live = '1';
      imuStatus.textContent = `Motion sensor: ${imu.permission} · events ${imu.eventRate}/s · pitch ${imu.lastPitch === null ? '—' : `${imu.lastPitch.toFixed(1)}°`} · ${imu.lastAtRest ? 'at rest' : 'moving'}${c().imuModel ? ` · model err ${c().imuModel!.validationErrorDeg?.toFixed(1) ?? '?'}°` : ' · no model'}`;
    }
  });
  const imuBox = h('div', {},
    h('p', { class: 'note' }, 'Only for: lower half resting FLAT and STILL on a table. Works only if the phone’s motion sensor moves with the upper display — the wizard detects and refuses otherwise. Estimated angle, never labelled as a sensor reading.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn', 'data-testid': 'imu-permission', onclick: async () => { const ok = await imu.requestPermission(); toast(ok ? 'Motion sensor enabled.' : 'Motion sensor unavailable or denied.', ok ? 'info' : 'error'); if (ok) void app.hinge.select('motion permission granted'); } }, 'Enable motion sensor'),
      h('button', { class: 'btn', onclick: () => { imuStatus.dataset.live = ''; capture(180); } }, '1 · Capture flat (180°)'),
      h('button', { class: 'btn', onclick: () => { imuStatus.dataset.live = ''; capture(90); } }, '2 · Capture 90°'),
      h('button', { class: 'btn', onclick: () => { imuStatus.dataset.live = ''; capture(135, true); } }, '3 · Verify 135°'),
      h('button', { class: 'btn danger', onclick: () => { points.length = 0; validation = null; imuStatus.dataset.live = '1'; upd({ imuModel: null, imuScreenOrientation: null }); } }, 'Reset IMU')),
    imuStatus,
  );

  // ---------------- DISPLAY ----------------
  const dispRow = h('div', { class: 'seg' });
  for (const [m, label] of [['auto', 'Auto'], ['dual', 'Dual plane (fold)'], ['single', 'Single plane']] as const) {
    const b = h('button', { onclick: () => upd({ displayMode: m }) }, label);
    dispRow.append(b);
    syncers.push(() => b.setAttribute('aria-pressed', String(c().displayMode === m)));
  }
  const profileSel = h('select', { 'aria-label': 'Device profile' }) as HTMLSelectElement;
  for (const p of Object.values(DEVICE_PROFILES)) profileSel.append(h('option', { value: p.id }, p.label));
  profileSel.addEventListener('change', () => {
    const p = DEVICE_PROFILES[profileSel.value as DeviceProfileId];
    upd({ deviceProfile: p.id, mmPerCssPx: p.mmPerCssPx, deviceConfirmed: true }); // developer choice = confirmed (Round-2 N4)
  });
  syncers.push(() => (profileSel.value = c().deviceProfile));
  const cardBar = h('div', { style: 'height:14px;border-radius:4px;background:linear-gradient(90deg,#35e0ff,#ff4fd8);margin:6px 0;max-width:100%' });
  syncers.push(() => (cardBar.style.width = `${85.6 / c().mmPerCssPx}px`));
  const foldInfo = h('div', { class: 'note mono' });
  syncers.push(() => {
    const L = app.layout;
    foldInfo.textContent = L.mode === 'dual' ? `Fold @ ${L.foldYCss?.toFixed(0)} css px · source: ${L.foldSource}` : 'Single-plane mode (no fold).';
  });

  // ---------------- CAMERA (active camera's own profile) ----------------
  const camHeader = h('div', { class: 'note mono', 'data-testid': 'camera-profile-header' });
  syncers.push(() => {
    const id = app.tracking.identity;
    const p = cam();
    camHeader.textContent = `Editing profile: ${id.role.toUpperCase()}${id.identified ? '' : ' (camera not identified — assign it in Tracking)'} · ${p.calibrated ? `calibrated ${p.calibratedAt?.slice(0, 10)}` : 'UNCALIBRATED'} · plane ${p.plane}`;
  });
  const rotSel = h('select', { 'aria-label': 'Camera rotation' }) as HTMLSelectElement;
  for (const r of [0, 90, 180, 270]) rotSel.append(h('option', { value: r }, `${r}°`));
  rotSel.addEventListener('change', () => app.calibration.updateCamera(role(), { rotation: Number(rotSel.value) as 0 | 90 | 180 | 270 }));
  syncers.push(() => (rotSel.value = String(cam().rotation)));
  const mirror = h('input', { type: 'checkbox', 'aria-label': 'Mirror X' }) as HTMLInputElement;
  mirror.addEventListener('change', () => app.calibration.updateCamera(role(), { mirrorX: mirror.checked }));
  syncers.push(() => (mirror.checked = cam().mirrorX));
  const planeSel = h('select', { 'aria-label': 'Camera display plane' }) as HTMLSelectElement;
  planeSel.append(h('option', { value: 'upper' }, 'upper display'), h('option', { value: 'lower' }, 'lower display'));
  planeSel.addEventListener('change', () => app.calibration.updateCamera(role(), { plane: planeSel.value as 'upper' | 'lower' }));
  syncers.push(() => (planeSel.value = cam().plane));
  const distInput = h('input', { type: 'number', min: 15, max: 120, value: 40, 'aria-label': 'Distance cm' }) as HTMLInputElement;
  const distBtn = h('button', {
    class: 'btn',
    onclick: () => {
      const s = app.tracking.calibrateDistance(Number(distInput.value) / 100);
      if (s === null) toast('Distance calibration needs LIVE CAMERA with a tracked face.', 'error');
      else {
        app.calibration.updateCamera(role(), { depthScale: s, distanceCalibrated: true });
        toast(`Depth scale for ${role()} camera set to ${s.toFixed(3)}`);
      }
    },
  }, 'Capture');

  sheet.innerHTML = '';
  sheet.append(
    h('h2', {}, 'Spatial calibration', h('button', { class: 'x', 'aria-label': 'Close', onclick: close }, '×')),
    h('p', { class: 'note' }, 'The Geometry Lab is shown while calibrating. Green/amber crosses are drawn ON the glass: they must not move when your head moves. The floor grid must continue straight across the fold.'),
    h('h3', {}, 'Hinge angle (0° closed · 90° perpendicular · 180° flat)'),
    modeRow,
    live,
    providers,
    h('h3', {}, 'Manual angle'),
    presetRow,
    sliderRow('Custom angle', () => c().hingeAngleDeg, (v) => upd({ hingeAngleDeg: v, manualAngleSet: true }), 0, 180, 1, (v) => `${v.toFixed(0)}°`),
    slider('Fixed safe angle', 'fixedAngleDeg', 30, 180, 1, (v) => `${v.toFixed(0)}°`),
    h('h3', {}, 'Tabletop IMU estimate'),
    imuBox,
    h('h3', {}, 'Display'),
    h('div', { class: 'row' }, h('label', {}, 'Device profile'), profileSel),
    dispRow,
    h('h3', {}, 'Fold line'),
    foldInfo,
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => upd({ foldYCss: null }) }, 'Auto (API / estimate)'), h('span', { class: 'note' }, 'or drag the magenta line on screen.')),
    slider('Hinge gap', 'hingeGapMm', 0, 12, 0.1, (v) => `${v.toFixed(1)} mm`),
    h('h3', {}, 'Physical scale'),
    h('p', { class: 'note' }, 'Hold a bank/ID card (85.6 mm) against the screen and adjust until the bar matches its long edge.'),
    cardBar,
    slider('mm per CSS px', 'mmPerCssPx', 0.08, 0.4, 0.0005, (v) => v.toFixed(4)),
    slider('World scale', 'worldScale', 0.4, 2.5, 0.01, (v) => `×${v.toFixed(2)}`),
    h('h3', {}, 'Camera (active camera profile)'),
    camHeader,
    h('div', { class: 'row' }, h('label', {}, 'Embedded in'), planeSel),
    camSlider('Offset X', 'xMm', -80, 80, 0.5, (v) => `${v.toFixed(1)} mm`),
    camSlider('Distance from fold', 'yMm', -1, 200, 0.5, (v) => (v < 0 ? 'default' : `${v.toFixed(1)} mm`)),
    camSlider('Pitch', 'pitchDeg', -30, 30, 0.5, (v) => `${v.toFixed(1)}°`),
    camSlider('Horizontal FOV', 'hfovDeg', 35, 110, 0.5, (v) => `${v.toFixed(1)}°`),
    camSlider('Distortion k1', 'k1', -0.3, 0.3, 0.005, (v) => v.toFixed(3)),
    h('div', { class: 'row' }, h('label', {}, 'Frame rotation'), rotSel, h('label', { style: 'flex:0 0 auto' }, 'Mirror X'), mirror),
    h('h3', {}, 'Viewer'),
    slider('Eye distance (IPD)', 'ipdMm', 50, 75, 0.5, (v) => `${v.toFixed(1)} mm`),
    h('div', { class: 'row' }, h('label', {}, 'I am this far (cm)'), distInput, distBtn),
    camSlider('Depth scale', 'depthScale', 0.25, 4, 0.005, (v) => v.toFixed(3)),
    slider('Smoothing (cutoff)', 'smoothMinCutoff', 0.1, 5, 0.05, (v) => `${v.toFixed(2)} Hz`),
    slider('Responsiveness (β)', 'smoothBeta', 0, 0.5, 0.005, (v) => v.toFixed(3)),
    h('div', { class: 'row', style: 'margin-top:14px' },
      h('button', { class: 'btn', onclick: () => { void app.hinge.select('recalibrate'); toast('Hinge source re-evaluated.'); } }, 'Recalibrate (re-detect)'),
      h('button', { class: 'btn danger', onclick: () => { app.calibration.reset(); toast('Calibration restored to defaults'); } }, 'Restore defaults')),
    h('p', { class: 'note' }, 'Changes are saved automatically on this device.'),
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
