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
| Screen Wake Lock | SUPPORTED in Safari 16.4+; behaviour on Duo UNVERIFIED | best effort in every hands-free step (`src/ui/screen-wake.ts`); without it the phone's auto-lock applies |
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

## Addendum 01 risks

| ID | Risk | Impact | Likelihood | Mitigation | Status |
|---|---|---|---|---|---|
| R-13 | Web build can never read the real hinge angle | Manual/IMU only in Safari | Certain | P1 native wrapper; P2 estimate; clear labelling | Accepted |
| R-14 | IMU sits in the lower half (or system-remapped) → P2 impossible | No auto angle on web | Unknown | Wizard detects & refuses; falls back to manual | Open — device |
| R-15 | Whole-device tilt read as hinge change in P2 | Wrong geometry | Medium | at-rest guard; tabletop-only rule; confidence 0.1 while moving | Mitigated, not eliminated |
| R-16 | UIHinge update rate is system policy (may be coarse/slow) | Laggy geometry | Medium | One Euro smoothing; capture-time fusion; measure Hz | Open — device |
| R-17 | Center Stage / auto-framing active on Safari UDC stream | Head motion cancelled / depth wrong | Medium-High (Center Stage listed for the inner camera) | Framing Integrity Test → confidence × 0.4 + user guidance | Open — device |
| R-18 | UDC image quality (diffraction, low contrast) lowers landmark stability | Jitter, losses | Medium | profiles A–D, One Euro, face light, A/B preprocessing | Open — device |
| R-19 | `facingMode:user` picks the outer camera when unfolded | Wrong geometry | Unknown | explicit role assignment; unidentified flag | Mitigated |
| R-20 | Third-party plugin maintenance / API drift (iOS 27.x) | P1 breaks | Low-Med | exact pin, provider isolation, fallback | Mitigated |
| R-21 | Apple hinge API docs not retrieved first-hand | Name/signature drift | Low | confirmed from compiled plugin source; re-check against SDK headers when building | Open |
| R-22 | Capture-time/hinge clock skew (both use performance.now in WebView; native event delivery delay unknown) | Small fusion error during fast folding | Medium | history interpolation; skew shown in diagnostics | Open — device |

## Directive 02 risks
| ID | Risk | Status |
|---|---|---|
| R-23 | Binocular conflict makes the illusion weaker for two eyes than on video (physical) | Reduced versus v1 (docs/evidence/geometry/RECOMMENDATION.json); Owner judges with the one-eye/two-eye test |
| R-24 | Lens inset / from-fold / FOV estimates wrong by > 1 cm | One-tap side + auto inference; report collects data for model update |
| R-25 | iOS refuses portrait-upside-down → camera-half-down placement shows upside-down UI | Assistant asks to place camera half up; panel override in dev |
| R-26 | Fold position inside Safari (toolbars) estimated; PWA exact | Recommend Home-Screen PWA; segments API when flag on |
| R-27 | Side inference assumes the viewer sits centred | Always followed by a one-tap confirmation |
| R-28 | Reference video frames not analysed by the agent | Open action in REFERENCE_VIDEO_ANALYSIS.md |

## Directive 03 risks
| ID | Risk | Status |
|---|---|---|
| R-29 | Real MediaPipe jitter / Center Stage reframing during calibration differs from the simulation | stillness window + validation; FAILED rather than guessing; Owner test |
| R-30 | Owner's "reversed" impression has another cause (lens offset, binocular conflict) | report records method version, direction confirmation, reversals, calibrator confidence |
| R-31 | The calibration adds ~20–30 s of user effort | one-time per camera; hints instead of timers; redo button |
| R-32 | Dot backdrops add "screen surface" cues that could flatten the illusion (mode A) | four modes switchable in place for direct comparison by the Owner |
| R-33 | 10 MB VRM on first load | precached for offline; geometry fallback while loading |
| R-34 | Straight-line alignment is perceptual and optional; skipped → lens estimate ±25 mm | provenance shown in the report; cameraPosition stays UNVERIFIED |
