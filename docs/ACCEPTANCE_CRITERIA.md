# ACCEPTANCE CRITERIA

Each criterion names how it is verified. "Automated" = repeatable test in this repo. "Device" = iPhone Duo procedure in `DEVICE_ACCEPTANCE.md`. Thresholds may not be relaxed to pass a failing test (spec §16).

## Projection (highest priority)

| ID | Criterion | Verification |
|---|---|---|
| AC-P1 | Screen corners map to NDC corners for any eye (|err| < 1e-9) | Automated: unit `kooima.test.ts` |
| AC-P2 | Projection equals analytic ray–plane intersection | Automated: unit |
| AC-P3 | Hinge-line points map to the same x on both viewports, at bottom/top edges, for 90/105/120/135/180° and ≥3 eyes (|err| < 1e-9 unit, < 1e-4 in-browser) | Automated: unit + e2e `projection.spec.ts` (Chromium + WebKit) |
| AC-P4 | A displayed pixel lies on the eye→world-point ray (straight lines stay straight to the viewer) | Automated: unit collinearity |
| AC-P5 | Eye motion changes the image; same eye → same image; scene root never moves | Automated: e2e pixel signature |
| AC-P6 | Correct parallax direction (behind-screen points follow eye, pop-out points oppose) | Automated: unit |
| AC-P7 | On device: lab grid continues straight across the fold; in-plane crosses stay pinned while head moves | Device |

## Tracking

| ID | Criterion | Verification |
|---|---|---|
| AC-T1 | Pinhole distance recovery exact for synthetic landmarks; mirroring, rotation, yaw, multi-face selection correct | Automated: unit |
| AC-T2 | WASM + model load from same origin; inference loop runs; with no face status = "no face" (never fake data) | Automated: e2e synthetic camera (Chromium) |
| AC-T3 | Permission denied → explicit error + simulation fallback | Automated: e2e |
| AC-T4 | Camera stops mid-session → explicit error | Automated: e2e |
| AC-T5 | No third-party network requests while tracking | Automated: e2e + live verification |
| AC-T6 | Real face tracked at ≥ 20 Hz on iPhone Duo; parallax follows head | Device |

## Robustness / PWA / UI

| ID | Criterion | Verification |
|---|---|---|
| AC-R1 | WebGL context loss recovered | Automated |
| AC-R2 | Background → foreground resumes | Automated (emulated) + Device |
| AC-R3 | Resize/rotation recomputes layout | Automated |
| AC-R4 | Corrupt model import fails gracefully; previous model kept; valid VRM imports | Automated |
| AC-R5 | Calibration persists and resets | Automated |
| AC-O1 | OFFLINE READY shown only after all precache entries verified | Automated (Chromium) + live |
| AC-O2 | Offline cold restart loads app + character | Automated (Chromium) |
| AC-O3 | Old cache versions deleted on activation | Automated |
| AC-U1 | No horizontal/vertical overflow; dock and all sheets within viewport on Duo, iPhone, desktop | Automated (3 engines/viewports) |
| AC-U2 | Onboarding flow completes; UI hides/restores; all dock buttons functional | Automated |

## Performance (targets — measured, never pre-declared)

| ID | Target | Verification |
|---|---|---|
| AC-F1 | ≥ 30 FPS sustained (goal 60) in Dancer with LIVE CAMERA | Device (diagnostics export) |
| AC-F2 | Tracking ≥ 20 Hz | Device |
| AC-F3 | Software latency < 100 ms (frame callback → render; NOT camera-to-photon) | Device |
| AC-F4 | 15-min run, no crash, no context loss, stable FPS | Device |

## Deployment

| ID | Criterion | Verification |
|---|---|---|
| AC-D1 | CI green: typecheck, unit, build, e2e | GitHub Actions |
| AC-D2 | Public URL: loads, JS runs, VRM loads, WASM loads, manifest readable, SW registered, OFFLINE READY, scenes operable, no errors, no third-party requests | `scripts/verify-live.mjs` against live URL |

---

## Addendum 01 — WP-HINGE / WP-UDC / FUSION

Status vocabulary per spec §16. "PASS" is never given for research-only, code-only, mock-sensor, desktop-only, viewport-emulation or simulator results (D2). Rows are updated in `state/CURRENT.md`.

| Req | Test ID | Evidence | Actual result | Status | Remaining limitations |
|---|---|---|---|---|---|
| AC-H01 Web-usable angle APIs verified | R-HINGE-WEB | COMPATIBILITY_MATRIX.md (WebKit 27.1 notes) | No continuous web angle; posture/segments flag-gated | TESTED (research) | Re-check each Safari release |
| AC-H02 Unified HingeAngleProvider | U-HINGE-* , E2E-HINGE-1 | `src/hinge/*`, unit + e2e | P0–P4 behind one interface; core uses only snapshot + history | TESTED | — |
| AC-H03 Direct / estimated / manual distinguished | E2E-HINGE-1/2 | e2e asserts `source` + diagnostics labels "(sensor)/(estimated)/(manual)/(assumed)" | Correct labels; mock-P1 shows DIRECT only via bridge contract | TESTED (mock for P1) | P1 real reading device-pending |
| AC-H04 Angle change updates both projections | U-FUSION-05, E2E-HINGE-2 | unit + mock-P1 e2e (upper top height changes 90→180°) | Planes + matrices follow; continuity holds at 30–180° | TESTED | Perceptual check on device |
| AC-H05 Angle change updates camera transform | U-FUSION-02/02b, E2E-HINGE-2 | camera Y changes with θ; fused eye invariant (<1e-9 m) | PASS in math & browser | TESTED | Real UDC position unverified |
| AC-H06 IMU tabletop verified on device | DA-HINGE-IMU | wizard + validation error | Model + refusal logic unit-tested with synthetic gravity only | **UNVERIFIED** | Which half hosts the IMU unknown |
| AC-H07 Safe degradation when auto fails | E2E-HINGE-2 | stale → toast "Hinge source P1-native failed" → P3/P4, blend | PASS with mock bridge | TESTED (mock) | Device pending |
| AC-H08 Native wrapper feasibility concluded | R-HINGE-NATIVE | `native/ios-wrapper/README.md`, plugin source review | Feasible: UIHingeInteraction (iOS 27.1) via capacitor-foldable 9.1.1 | CODED (config only) · BLOCKED (no Xcode on build machine) | Needs Xcode 27.1 + Apple ID + device |
| AC-H09 Native angle evidence | DA-HINGE-NATIVE | — | — | DEVICE_VALIDATION_PENDING | — |
| AC-C01 Safari gets inner UDC image | DA-UDC-1 | — | — | DEVICE_VALIDATION_PENDING | — |
| AC-C02 Camera selection/switch behaviour | E2E-UDC-1, DA-UDC-2 | synthetic: device list, assign role, profile switch | PASS synthetic; real labels unknown | TESTED (synthetic) | Device pending |
| AC-C03 Tracking per resolution measured | E2E-UDC-1, DA-UDC-3 | `camera-profiles-synthetic.json` (actual 320/640/1280 widths logged) | Pipeline logs actual settings; no-face synthetic | TESTED (synthetic) | Real detection rates device-pending |
| AC-C04 Center Stage / auto-framing impact tested | U-UDC-FRAMING, DA-UDC-4 | unit: shift/zoom detection on synthetic frames; e2e: INCONCLUSIVE without a face | Detector works on synthetic data | CODED+TESTED (algorithm) | Real-device verdict pending |
| AC-C05 Independent camera calibration | U-CAL-MIGRATE, U-FUSION-07, E2E-UDC-1 | per-role profiles, migration test | PASS | TESTED | — |
| AC-C06 Normal + low-light tracking | DA-UDC-5 | A/B stats in UI + diagnostics export | — | DEVICE_VALIDATION_PENDING | — |
| AC-C07 Face light operable + effect evidence | U-FACELIGHT, E2E-UDC-1, DA-UDC-6 | controller unit tests; overlay opacity 0.5 at MEDIUM | Operable; effect unknown | TESTED (operation) · DEVICE_VALIDATION_PENDING (effect) | — |
| AC-C08 No stale calibration after camera switch | U-FUSION-07, E2E-UDC-1 | identity change resets filter/framing; role-specific profile | PASS | TESTED | — |
| AC-C09 Long-run & lifecycle | E2E robustness (ended, denied, background), DA-UDC-7 (30 min) | — | Lifecycle TESTED (emulated); 30-min device run pending | TESTED (partial) · DEVICE_VALIDATION_PENDING | — |
| AC-C10 Face images stay local | E2E-UDC-1 + E2E synthetic camera (`external == []`), live script | no third-party requests | PASS | TESTED · LIVE_VERIFIED | — |
| AC-F01 Hinge change ≠ head movement | U-FUSION-02/02b | camera-observed shift > 5 cm, fused error < 1e-9 m | PASS (math) | TESTED | Needs real hinge sensor + face |
| AC-F02 Head + hinge simultaneous | U-FUSION-03 | exact path recovery | PASS (math) | TESTED | Device pending |
| AC-F03 Same snapshot for both planes | code review + E2E-HINGE-2 | `FrameSnapshot` used for both planes & viz | PASS | TESTED | — |
| AC-F04 Stable illusion on real iPhone Duo | DA-FINAL | — | — | DEVICE_VALIDATION_PENDING | — |

### Fusion scenario coverage
| Scenario | Automated | Device |
|---|---|---|
| FUSION-01 fixed hinge, head moves | U-FUSION-01 ✅ | pending |
| FUSION-02 head fixed, hinge moves | U-FUSION-02/02b ✅ | pending |
| FUSION-03 both | U-FUSION-03 ✅ | pending |
| FUSION-04 whole phone moves, θ fixed | By design: world anchored to lower display, θ from its own provider; P2 at-rest guard (U-IMU) | pending |
| FUSION-05 tracking lost, hinge moves | U-FUSION-05 ✅ | pending |
| FUSION-06 auto angle fails, camera OK | E2E-HINGE-2 (mock) ✅ | pending |
| FUSION-07 inner → outer camera | U-FUSION-07 + E2E-UDC-1 ✅ | pending |

---

## Directive 02 — Owner result and recovery gates
**AC-F04 = FAIL (Owner observation, real iPhone Duo, 2026-12-10).** Automated results below never overturn it.

| Gate | Criterion | Test ID | Status |
|---|---|---|---|
| R0 | Root causes classified PROVEN / SUPPORTED / HYPOTHESIS | doc review | TESTED |
| R1 | Duo model sourced; off-centre lens; 180° rotation; bend | `camera-mount.test.ts` (39) | TESTED |
| R2 | 2310 projection + 462 seam reference cases, 11 angles; all prior maths tests kept | `reference-and-setup.test.ts` | TESTED |
| R3 | Virtual Observer: correct ≥ 0.95 IoU; every fault < 0.90 (case counts and values: generated docs/evidence/observer/SUMMARY.md) | `virtual-observer.spec.ts` | TESTED (synthetic) |
| R4 | Recognition, derived recommendation, axis auto-cal, readiness hysteresis/stability | unit + e2e | TESTED · device part PENDING |
| R5 | Consumer flow without technical sliders | `ui-layout.spec.ts` | TESTED |
| R6 | CI + Pages + live verification (no hard-coded PASS) | `verify-live.mjs` | see state/CURRENT.md |
| R7 | Owner perceptual acceptance (10 questions) | PERCEPTUAL_ACCEPTANCE.md | **DEVICE_VALIDATION_PENDING** |

## Directive 03 — acceptance (Owner FAIL #2 stands)
| AC | Evidence | Status |
|---|---|---|
| AC-D3-01 Reviewer counterexample reproduces the OLD defect (permanent) | `axis-regression.test.ts` | TESTED |
| AC-D3-02 4800-case matrix: every valid calibration correct, 0 wrong | `axis-calibrator.test.ts` | TESTED (synthetic) |
| AC-D3-03 Robustness cases (duplicates, stationary, yaw-only, wrong input, wrong validation, overshoot, partial, loss, tiny) | same | TESTED (synthetic) |
| AC-D3-04 End-to-end sign chain, 96 physical configurations, mutation-checked | `sign-chain.test.ts` | TESTED (synthetic) |
| AC-D3-05 Direction self-check UI; "reversed" reruns; persisted; old version invalidated on reload | `ui-layout.spec.ts` (Directive 03 test), `readiness-integrity.test.ts` | TESTED (browser, simulated face) |
| AC-D3-06 Backdrops A–D + heroes switch without moving object/eye/calibration; static hero does not move | `reference-stage.spec.ts` | TESTED (browser) |
| AC-D3-07 READY integrity F-01 … F-05 | `readiness-integrity.test.ts` | TESTED |
| AC-D3-08 Live verification via consumer flow, no injected calibration (F-06) | `scripts/verify-live.mjs` | TESTED locally · LIVE_VERIFIED after deploy (see CURRENT.md) |
| AC-D3-09 Observer detects reversed / missing / offset tracking on the same path | `virtual-observer.spec.ts`, `docs/evidence/observer-d03/` | TESTED (synthetic) |
| AC-D3-10 Owner: natural left/right movement feels like walking around a fixed character; direction correct; depth from the dot stage | PERCEPTUAL_ACCEPTANCE.md | **DEVICE_VALIDATION_PENDING** (previous: FAIL ×2) |

## Directive 04 — acceptance (Owner: GATE-R7 FAIL_OWNER_OBSERVATION, SPATIAL_ILLUSION FAIL, PRODUCT REJECTED)
| AC | Criterion | Evidence | Status |
|---|---|---|---|
| AC-D4-01 | No silent right-side assumption; side chosen before calibration; unknown side = centred + flagged | `screen-centred-chain.test.ts`, `screen-centred-setup.spec.ts` | TESTED (unit + e2e, synthetic input) |
| AC-D4-02 | Viewer at the true screen centre → calibrated eye X within 5 mm (left and right cameras, half up/down), without moving toward the camera | `screen-centred-chain.test.ts` | TESTED (independent synthetic model: left/right lens, camera half up AND down, rotations 0/90/270, hinge 100/115/135) |
| AC-D4-03 | Direction origin = centre baseline; R2 case (−55 → ±65 mm) passes; indicator and logic share the origin | `direction-check.test.ts`, e2e | TESTED |
| AC-D4-04 | Stale samples after mapping changes are never used (epoch) | `centre-baseline.test.ts` | TESTED |
| AC-D4-05 | Scale from the actual CSS span; 669/786/787/788 and proportional sizes → 110.93 ± 0.5 mm; split view → ADJUST; equivalent displays → identical physical geometry and projection | `physical-viewport.test.ts`, `viewport-scale.spec.ts` | TESTED (one more defect found + fixed: per-frame layout ignored the resolved scale, R5) |
| AC-D4-06 | No viewport warning for a fullscreen PWA of any proportional size | same | TESTED (emulated viewports; the Owner's 787 width is INFERRED) |
| AC-D4-07 | HUD controls keep DOM identity; ≥ 44×44 CSS px; real pointer/touch tap across several updates works in Chromium and WebKit; skip never marks calibration successful | `setup-hud.spec.ts` | TESTED (Chromium + WebKit, emulated touch) |
| AC-D4-08 | Setup can be left from every step (camera denied, no face, readiness never passes) | `setup-hud.spec.ts` | TESTED (footer pinned inside the viewport; HUD; failed-calibration state) |
| AC-D4-09 | Thin ring stage default, feet on the glass, blob shadows visible on low quality, depth references, A/B switches hold geometry constant | `reference-stage.spec.ts`, `depth-scene.spec.ts` | TESTED except "blobs visible on LOW quality": blobs are meshes, independent of the shadow map, but no low-quality pixel test yet → PARTIAL |
| AC-D4-10 | 立體感測試: world-space sphere path, real occlusion, shared geometry, pause keeps tracking | `depth-scene.spec.ts`, Observer | TESTED (pixel occlusion, pause); Observer comparison for rod/cube/sphere NOT done → PARTIAL |
| AC-D4-11 | Validation detects wrong side, missing offset, double offset, wrong scale, stale origin, reversed tracking, wrong hinge, stale fold, static eye | `screen-centred-chain.test.ts`, `virtual-observer.spec.ts` | TESTED (chain test + Observer wrong-side/double-offset) |
| AC-D4-12 | Diagnostic report exportable from the stuck setup stage; no images, no landmarks, no upload | e2e | TESTED |
| AC-D4-13 | Installed-PWA upgrade: new SHA served after the SW update; old caches removed; compatible preferences kept; old axis calibration invalidated | `pwa-upgrade.spec.ts`, verify-live | TESTED locally (real SW, de08704 → this build); not run in CI (shallow checkout) → verify-live checks the deployed SHA |
| AC-D4-14 | Owner: sits naturally at the centre, completes setup without compensating, perceives an object standing in the space | Owner device test | **DEVICE_VALIDATION_PENDING** |

## Directive 04.2 — acceptance (Owner on `9dfdf41`: static depth FAIL 0/100, post-calibration UX FAIL; never overridden)
Spec: `DIRECTIVE_04_2_SPEC.md`. Engineering, visual evidence, deployment and Owner perception are separate columns: none implies another.

| AC | Criterion (short) | Engineering evidence | Engineering | Visual evidence (`docs/evidence/d042/`) | Owner |
|---|---|---|---|---|---|
| AC-D42-01 | Controls visible after calibration, no auto-hide | `show-controls.spec.ts` | TESTED (Chromium + WebKit, touch) | `user-flow.mp4` | PENDING |
| AC-D42-02 | All consumer controls without developer mode; ≥ 44×44 px; sim pad never covers them | `show-controls.spec.ts` | TESTED | `user-flow.mp4` | PENDING |
| AC-D42-03 | Exit: tracks stopped, loop + tracking stopped, calibration kept; re-entry one loop, ≤ 1 stream | `show-controls.spec.ts` | TESTED: loop/tracking/calibration on both engines; track stop + one stream on re-entry with a real fake-device stream (Chromium only; WebKit has no fake camera) | — | PENDING |
| AC-D42-04 | Motions change real bones + pixels; no transition jump > 0.35 rad | `d042-motion.test.ts`, `character-motion.spec.ts` | TESTED | `user-flow.mp4` | PENDING |
| AC-D42-05 | Feet −1…+4 mm, planted slide < 0.03 U, hands ≥ 0.08 U from chest axis, shadows follow feet | `character-motion.spec.ts` | Feet / slide / shadow TESTED (`motion-contact.json`: lowest foot 0…+1.29 mm relative to the rest-pose foot height, planted slide ≤ 0.79 mm). **Hand clause RESTATED by the implementer (25 mm → 0.08 U, wrist bone, measured min 0.081 U): pending ratification by the directive author / Owner; not claimed as passed** | — | PENDING |
| AC-D42-06 | Pause freezes pose, projection keeps following the eye | `character-motion.spec.ts` | TESTED | — | PENDING |
| AC-D42-07 | Ref A flat (< 3), B/C shaded (> 40) + highlight, C contact shadow, independent switches | `depth-refs.spec.ts` | TESTED (A 0 · B 150.6 · C 149.4; floor 20.2 → 14.2 with shadow) | `refs-A/B/C.png`, `refs-pixel-stats.json` | PENDING (Owner said A looks flat) |
| AC-D42-08 | ≥ 3 dot layers with distinct parallax; occlusion; surface dots ≤ 0.5 mm off the glass after a hinge change | `perceptual-tests.spec.ts` | TESTED (5 layers −4.69/−1/0/+1.27/+4.04 mm per 40 mm head move; 0–1 of ~150 occluded dots show through; one defect found + fixed: rebuild hysteresis 0.5° → 0.1°) | `perceptual-stats.json` | PENDING |
| AC-D42-09 | Performance 20–30 s, replayable, real root motion; sphere behind body / in front of arm / behind forearm | `d042-performance.test.ts`, `perceptual-tests.spec.ts` | TESTED (26 s; pixel cover 1.00 / 0.00 (arm in the disc behind it) / 0.85–1.00; replay identical from two different previous motions (bone check); defects found + fixed: keyframes re-placed from the measured Reach pose, cross-fade into replay removed) | `performance-F.mp4` | PENDING |
| AC-D42-10 | Presets A–F differ only in the declared variable | `perceptual-tests.spec.ts` | TESTED | `test-A..D.mp4` (same scripted eye) | PENDING |
| AC-D42-11 | No regression; perf recorded | full suites; `perf-presets.json` | regression suites pass; software-GL fps recorded (A 23.9 · C 23.4 · E 20.5 · F 20.4, NOT device numbers). **Tracking rate and latency NOT measured** (no live camera in CI) → PARTIAL | — | PENDING |
| AC-D42-12 | Owner binocular acceptance A–F | Owner device test (`DEVICE_ACCEPTANCE_GUIDE_D042.md`) | — | — | **DEVICE_VALIDATION_PENDING** |

All recordings use a scripted, labelled SIMULATED eye. They show that the rendering behaves as designed; they cannot show whether a person perceives depth.
