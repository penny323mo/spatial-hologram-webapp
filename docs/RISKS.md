# RISKS & API RESEARCH

## API status matrix — iPhone Duo / Safari 27.x (researched 2026-12-10)

| API | Status | Evidence / note |
|---|---|---|
| getUserMedia (front camera) | SUPPORTED (iOS Safari since 11; HTTPS required) | Standard WebKit; PWA standalone camera permission behaviour UNVERIFIED on Duo |
| WebGL 2 | SUPPORTED | WebKit since Safari 15 |
| WebAssembly + SIMD | SUPPORTED | Required by MediaPipe `vision_wasm_internal` |
| Device Posture API | **EXPERIMENTAL** — Safari 27.1, behind feature flag, off by default; values `folded`/`continuous` only | webkit.org/blog/18486 (2026-10-23) |
| Viewport Segments API | **EXPERIMENTAL** — Safari 27.1, behind feature flag, off by default; `window.viewport.segments`, `env(viewport-segment-*)` | webkit.org/blog/18486 |
| Hinge angle | **UNSUPPORTED** — no web API | No source exposes it |
| DeviceOrientation | SUPPORTED (permission prompt on iOS) — not used for hinge (cannot measure angle between halves) | |
| Screen Wake Lock | SUPPORTED in Safari 16.4+; behaviour on Duo UNVERIFIED | used best-effort |
| Element Fullscreen | UNSUPPORTED on iPhone for non-video elements (iPad supports) — app falls back to "Add to Home Screen" guidance | |
| Service Worker / Cache Storage | SUPPORTED; **iOS may evict** after inactivity; `storage.persist()` requested and result shown | |
| MediaPipe GPU delegate | UNVERIFIED on Duo; reported wrong-output issues on iOS WebKit for other tasks | CPU default (D-005) |
| Under-display camera position / FOV | **UNVERIFIED** — Apple has not published | calibratable defaults |
| devicePixelRatio = 3 on Duo inner display | **UNVERIFIED** (inferred from 2670 px / 890 CSS) | mm-per-px calibratable with card ruler |

Sources: WebKit "WebKit Features for Safari 27.1" (https://webkit.org/blog/18486/webkit-features-for-safari-27-1/); PPC Land Safari 27.1 viewport sizes (https://ppc.land/safari-27-1-on-iphone-duo-runs-web-pages-from-382-to-951-pixels-wide/); MacRumors iPhone Duo roundup (https://www.macrumors.com/roundup/iphone-duo/).

## Risk register

| ID | Risk | Impact | Likelihood | Mitigation | Status |
|---|---|---|---|---|---|
| R-01 | Inner under-display camera position/FOV unknown → biased eye position | Parallax mis-scaled | High | Calibration: camera X/Y/pitch/FOV, distance capture | Open — device |
| R-02 | Hinge angle must be set manually; wrong angle breaks the illusion | High | Medium | Presets, live lab fiducials, onboarding step | Open — inherent |
| R-03 | Main-thread inference causes frame drops on device | Medium | Medium | Adaptive tracking Hz; worker port later (D-006) | Open — device |
| R-04 | Safari memory limit with 10.9 MB VRM + 15 MB WASM + 3.7 MB model | Crash/reload | Low-Med | Lazy load character & tracker; dispose; telemetry | Open — device |
| R-05 | iOS evicts SW cache → offline lost | Offline fails | Medium | persist() request; status shows; re-cache on next online visit | Mitigated |
| R-06 | Fold estimate wrong without Segments API (toolbars) | Seam misplaced | High w/o flag | Draggable fold line; segments when flag on | Mitigated |
| R-07 | Monocular depth error | Wrong motion scale | High | Distance calibration, IPD setting; spec-compliant labelling | Mitigated |
| R-08 | Front camera image orientation differs in landscape / PWA | Mirrored/rotated tracking | Medium | Rotation + mirror calibration | Open — device |
| R-09 | Experimental APIs change shape | Detection breaks | Medium | Feature detection, try/catch, never required | Mitigated |
| R-10 | Headless CI GPU ≠ device GPU | False confidence | Certain | Performance never claimed from CI; DEVICE_VALIDATION_PENDING | Recorded |
| R-11 | Single-viewer illusion; others see distortion | UX expectation | Certain | Onboarding states it explicitly | Accepted |
| R-12 | Content cannot exceed physical display frame | Character clipped at edges | Certain | Character scaled to upper display height ×0.82×1.05 | Accepted |
