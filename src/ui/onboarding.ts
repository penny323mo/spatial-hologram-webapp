import { h } from './dom';

const KEY = 'spatial-hologram.onboarded';

export function onboardingDone(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function resetOnboarding(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

const foldSvg = `<svg class="fold-diagram" viewBox="0 0 210 120" fill="none" stroke-linecap="round">
  <path d="M30 100 L180 100" stroke="#35e0ff" stroke-width="5"/>
  <path d="M60 100 L60 100" />
  <path d="M30 100 L10 30" stroke="#8dff6a" stroke-width="5" transform="translate(150 0) scale(-1 1) translate(-180 0)"/>
  <path d="M150 100 A22 22 0 0 0 141 82" stroke="#ffc14d" stroke-width="1.5"/>
  <text x="112" y="80" fill="#ffc14d" font-size="11" font-family="system-ui">θ ≈ 110°</text>
  <circle cx="40" cy="38" r="7" stroke="#e8f4ff" stroke-width="1.5"/><path d="M48 40 L95 70" stroke="#e8f4ff" stroke-dasharray="3 4" stroke-width="1"/>
  <text x="18" y="22" fill="#e8f4ff" font-size="10" font-family="system-ui">you</text>
  <text x="70" y="114" fill="#35e0ff" font-size="10" font-family="system-ui">lower display = stage floor</text>
</svg>`;

export interface OnboardingActions {
  enableCamera: () => Promise<boolean>;
  simulate: () => void;
  calibrate: () => void;
}

export function showOnboarding(actions: OnboardingActions, force = false): void {
  if (!force && onboardingDone()) return;
  document.querySelector('.onboard')?.remove();
  const root = h('div', { class: 'onboard', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Welcome' });
  const panel = h('div', { class: 'panel' });
  root.append(panel);
  let step = 0;
  const finish = () => {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* ignore */
    }
    root.remove();
  };
  const steps = () => h('div', { class: 'steps' }, ...[0, 1, 2].map((i) => h('i', { class: i <= step ? 'on' : '' })));
  const render = () => {
    panel.innerHTML = '';
    if (step === 0) {
      panel.append(
        steps(),
        h('h1', { html: 'A tiny stage, <em>in real space</em>.' }),
        h('p', {}, 'The two halves of your half-folded phone become two windows into one 3-D world. As you move your head, the perspective is recomputed for both displays so the scene appears to stand on the lower half.'),
        h('ul', {},
          h('li', {}, 'Single-viewer illusion — it is perspective, not a hologram, and is only correct for one pair of eyes.'),
          h('li', {}, 'Content cannot leave the physical display edges.'),
          h('li', {}, 'Works on any device; foldables get the full dual-plane effect.')),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => { step = 1; render(); } }, 'Continue')),
      );
    } else if (step === 1) {
      panel.append(
        steps(),
        h('h1', {}, 'Head tracking'),
        h('p', {}, 'The front camera finds your eyes to compute your viewpoint. All processing happens on this device: video frames are never uploaded, recorded or stored, and no face data leaves memory.'),
        h('p', {}, 'You can skip the camera and use Manual Simulation (drag a virtual eye) or a Static view instead — each mode is always labelled on screen.'),
        h('div', { class: 'actions' },
          h('button', {
            class: 'btn primary',
            onclick: async (e: Event) => {
              (e.currentTarget as HTMLButtonElement).disabled = true;
              await actions.enableCamera();
              step = 2;
              render();
            },
          }, 'Enable camera'),
          h('button', { class: 'btn', onclick: () => { actions.simulate(); step = 2; render(); } }, 'Use simulation'),
          h('button', { class: 'btn', onclick: () => { step = 2; render(); } }, 'Static view')),
      );
    } else {
      panel.append(
        steps(),
        h('h1', {}, 'Set up the fold'),
        h('div', { html: foldSvg }),
        h('p', {}, 'Hold the inner display in portrait so the fold runs left-to-right. Rest the lower half flat and open the upper half to roughly 100–120°. Sit 25–40 cm away, eyes above the lower half.'),
        h('p', {}, 'No browser API reports the hinge angle, so set it once in Calibrate (presets 90°–180°). Normal phones and desktops use a single-window mode automatically.'),
        h('div', { class: 'actions' },
          h('button', { class: 'btn primary', onclick: () => { finish(); actions.calibrate(); } }, 'Calibrate now'),
          h('button', { class: 'btn', onclick: finish }, 'Start')),
      );
    }
  };
  render();
  document.body.append(root);
}
