# TEST PLAN

## Layers

| Layer | Tool | Files | Runs in |
|---|---|---|---|
| Unit (math, estimator, filter, calibration, layout) | Vitest 5 (Node) | `tests/unit/*.test.ts` | local + CI |
| In-browser projection (real three.js cameras) | Playwright | `tests/e2e/projection.spec.ts` | Chromium + WebKit |
| Scenes, interaction, import | Playwright | `tests/e2e/scenes.spec.ts` | Chromium + WebKit |
| Robustness: permission, camera stop, context loss, background, resize, persistence, offline, cache invalidation | Playwright | `tests/e2e/robustness.spec.ts` | Chromium (+WebKit where deterministic) |
| UI layout / onboarding / overflow | Playwright | `tests/e2e/ui-layout.spec.ts` | Duo-viewport Chromium & WebKit, iPhone 15 Pro WebKit emulation, desktop Chromium |
| Live deployment | Playwright script | `scripts/verify-live.mjs` | against public URL |
| Physical device | Human procedure | `DEVICE_ACCEPTANCE.md` | iPhone Duo |

## Commands

```bash
npm ci
npm run typecheck
npm test                 # unit
npm run build
npx playwright install chromium webkit
npx playwright test      # e2e (starts `vite preview`)
LIVE_URL=https://penny323mo.github.io/spatial-hologram-webapp/ npm run verify:live
```

Evidence screenshots: `test-results/evidence/*.png`; HTML report: `playwright-report/`; JSON: `test-results/results.json`; live: `test-results/live/`.

## What automated tests do NOT prove

- **Desktop WebKit, emulated mobile viewports and synthetic cameras are not iPhone Safari.** Touch, Safari toolbars, under-display camera, real GPU, memory limits and thermal throttling are untested by CI.
- Headless browsers use software/ANGLE GL — FPS numbers from CI are meaningless for the device.
- The synthetic Chromium camera contains no face: live-face accuracy is verified only on device.
- Three Chromium-only tests are **skipped on WebKit** (fake camera flags, offline emulation with SW, deterministic permission denial) — that is a tooling limitation, recorded, not a pass.
- The "background" test emulates `visibilitychange`; real iOS suspension behaviour is device-pending.

---

## Addendum 01 tests

| ID | File | What |
|---|---|---|
| U-HINGE-* / U-IMU / U-FUSION-01…07 | `tests/unit/hinge-fusion.test.ts` | convention, NaN/Inf/range, 30–180° finite matrices, history interpolation, fusion scenarios, IMU fit/refuse/at-rest |
| U-UDC-FRAMING / U-FACELIGHT | `tests/unit/udc.test.ts` | background shift/zoom detection, verdicts, face-light hysteresis |
| U-PERF | `tests/unit/perf.test.ts` | slow-device degradation regression, one-knob-per-step ladder order |
| E2E-HINGE-1 | `tests/e2e/hinge-camera.spec.ts` | web path: P0/P1 UNAVAILABLE, FIXED → MANUAL labelled |
| E2E-HINGE-2 | same | **MOCK** native bridge: live θ drives planes + camera, invalid samples rejected, rapid changes finite, stale → visible fallback |
| E2E-UDC-1 | same (Chromium synthetic camera) | devices, actual settings for A–D, role assignment, framing test INCONCLUSIVE without face, face light, keep-out, no double loop |
| E2E-DIAG | same | HINGE / CAMERA / FUSION diagnostics + geometry visualization |

Note: the synthetic-camera assertion is "≥ 10 frames processed" (AC-T2 = the loop runs). Rate targets are device criteria; CI VMs use software GL (see CI failure analysis in `state/CURRENT.md`).

## Device test matrix (B10) — iPhone Duo — all **NOT_TESTED**

Record for each cell: actual camera, resolution, capture FPS, tracking FPS, render FPS, detection rate, losses, recovery time, position stability, software latency, hinge angle, angle source, lighting. Use Settings → Export diagnostics JSON.

| Dimension | Values | Status |
|---|---|---|
| Lighting | daylight · indoor · warm/yellow · low · near-dark · backlit · Face Light on/off | NOT_TESTED |
| Distance | 30 · 40 · 50 · 60 · 80 · 100 (exploratory) cm | NOT_TESTED |
| Hinge | 90 · 105 · 120 · 135 · 150 · 180° | NOT_TESTED |
| Face | frontal · left/right · up/down · near · far · head turn · glasses · brief exit · partial occlusion · multiple people | NOT_TESTED |
| Runtime | Safari · Home-Screen PWA · Capacitor WKWebView (if built) | NOT_TESTED |
| Resolution profile | A · B · C · D | NOT_TESTED |
| Duration | ≥ 30 min continuous | NOT_TESTED |

Device procedures DA-HINGE-IMU, DA-HINGE-NATIVE, DA-UDC-1…7, DA-FINAL: see `DEVICE_ACCEPTANCE.md` §8–§10.

### CI environment note (2026-12-10)
GitHub macOS runners have no GPU for headless Chromium (software GL). Functional e2e flows are therefore slower there; the per-test budget is 240 s on CI vs 90 s locally. This is a time budget only — no acceptance threshold (FPS, Hz, latency) is evaluated in CI. Root-cause analysis of the two CI failures: (1) v1 — adaptive quality ignored >250 ms frames (product bug, fixed D-033); (2) addendum — an action toast expired after 6 s before a slow page could use it (product bug, fixed: action toasts persist ≥ 20 s) and total runtime exceeded 90 s.

## Directive 02 tests
| Suite | What | Independence |
|---|---|---|
| `camera-mount.test.ts` | lens pose for 6 angles × 2 sides × 2 bend radii, 180° rotation, same-eye/different-lens, hinge-only and combined motion, centred-lens fault, RC-01/RC-05 reproductions, migration | expected values hand-derived in the test |
| `reference-and-setup.test.ts` | 2310 + 462 reference cases (Cramer ray–plane solve), axis auto-cal, viewing volume, readiness, binocular conflict | reference shares no code with kooima.ts |
| `virtual-observer.spec.ts` | correct reconstructions + fault injections (counts in generated SUMMARY.md), binocular IPD 55–70 mm, 24-frame sweep → `docs/evidence/observer/observer-sweep-110deg.mp4` | GT = THREE.PerspectiveCamera; reconstruction = production pixels on independently-computed physical quads |
| `ui-layout.spec.ts` | consumer first launch, report privacy | — |
| `verify-live.mjs` | real assertions only (EXPECT_SHA mandatory) on the public URL incl. build SHA, per-viewport pixels, parallax, offline | — |
Virtual Observer = synthetic monocular geometry. It is NOT Owner device acceptance.

## Directive 03 tests
| Test | What it proves | What it does NOT prove |
|---|---|---|
| `axis-regression.test.ts` | the old time-phase method fails the reviewer counterexample (guard) | — |
| `axis-calibrator.test.ts` | 4800 timing/rate/rotation/mirror/side cases calibrate correctly; robustness cases reject or hint | real MediaPipe noise, real human motion |
| `sign-chain.test.ts` | physical motion → image → calibration → estimator → mount → world has the right signs and ≤ 5 mm error in 96 configurations | real lens intrinsics / distortion |
| `readiness-integrity.test.ts` | F-01 … F-05 never READY; migration invalidates old axis calibrations | thresholds' perceptual adequacy |
| `ui-layout.spec.ts` (Directive 03) | calibration UI state machine in the browser, duplicate frames dropped, direction check, persistence | a real face |
| `reference-stage.spec.ts` | instant backdrop/hero switching keeps geometry; static hero is static; screenshots | perceived depth |
| `virtual-observer.spec.ts` (viewing path) | validator sees reversal / no tracking / offset; backdrops do not move the object; MP4 frames | binocular perception |
| `scripts/verify-live.mjs` | public build = expected commit; consumer flow by taps; synthetic camera cannot complete calibration; stage layers; offline | device behaviour |

## Directive 04 tests
| Test | Proves | Does not prove |
|---|---|---|
| `physical-viewport.test.ts` | resolver cases, equivalence of physical geometry and projection across CSS resolutions | the Owner's true CSS width (INFERRED 787) |
| `centre-baseline.test.ts`, `direction-check.test.ts` | fresh-sample baseline, bounded correction, side mismatch, shared origin, R2 regression | human behaviour |
| `screen-centred-chain.test.ts` | known viewer → independent image model → estimator → mount → baseline → world; left/right camera; fault injections detected | real lens intrinsics |
| `setup-hud.spec.ts` | DOM identity and real pointer/touch taps across HUD updates (Chromium + WebKit); exits from every stuck state | device touch latency |
| `screen-centred-setup.spec.ts` | whole consumer order in the browser with injected landmarks (synthetic input never reaches READY) | a real face |
| `viewport-scale.spec.ts` | 669 vs 787 fullscreen: no warning, identical physical layout | — |
| `depth-scene.spec.ts`, `reference-stage.spec.ts` | sphere path in world space, occlusion, pause, A/B switches keep geometry, rings/blobs visible in pixels | perceived depth |
| `virtual-observer.spec.ts` | wrong side and double offset detected (IoU ≈ 0.23–0.46 < 0.90) at 3 viewpoints. Rod / cube / sphere are covered by `depth-scene.spec.ts` pixel tests, NOT by Observer silhouettes (open item) | binocular perception |
| `pwa-upgrade.spec.ts` | real SW upgrade from the previous release `de08704` to this build on the same origin/path; prefs kept, v2 calibration invalidated with a notice. Needs `UPGRADE_A/B` fixtures (local; CI shallow checkout skips) | iOS Home Screen specifics |
| `screen-centred-chain.test.ts` (camera half down) | 180°-rotated phone: side mirrored, centred viewer < 5 mm | — |
| `scripts/verify-live.mjs` | live SHA, consumer flow, stage, offline | device behaviour |

## Directive 04.2 tests
| Test | Proves | Does not prove |
|---|---|---|
| `d042-motion.test.ts` | every motion finite and distinct; no single-frame bone jump > 0.35 rad inside motions and across cross-fades (continuous raw yaw + fade shift) | how the motion looks |
| `d042-refs-geometry.test.ts` | baseline layout reproduces the Owner calculation (−4.70 / +1.82 / +0.60 mm); spread layout ≥ 15 mm behind the glass | perceived depth |
| `d042-performance.test.ts` | 26 s, 9 beats, deterministic, continuous; root translation; sphere keyframes; never through the floor | pixels (see e2e) |
| `show-controls.spec.ts` | consumer show bar after setup, touch targets, panels survive updates, immersive restore, perform/pause/replay, exit + re-entry (tracks, loop count, calibration kept), sim pad never covers controls | iOS touch latency |
| `character-motion.spec.ts` | real VRM bones + pixels per motion; lowest foot relative to the rest-pose foot height (not an absolute mesh-to-stage distance), slide, wrist-to-chest distance, shadow sync; pause; tap reaction; import + switch back | animation quality judgement |
| `u1-lighter.spec.ts` | the same pose has the same character colours on the dot stage and the meadow; engineering light unchanged; the download percentage behind a compressing server | U1 |
| `depth-refs.spec.ts` | A/B/C cap luminance statistics, independent switches, contact shadow darkening, depth-tested posts | whether B/C read as 3-D to a person |
| `perceptual-tests.spec.ts` | A–F invariants, 5 dot layers with distinct relative parallax, dot occlusion by the character, surface dots on the glass after a hinge change, performance sphere front/behind in pixels | perception |
| `virtual-observer.spec.ts` (dynamic VRM; report copied to `docs/evidence/d042/observer-dynamic-vrm.json`) | 8 performance poses × 3 viewpoints reconstruct from the physical screens (IoU ≥ 0.95, min 0.963) | binocular perception |
| `d042-evidence.spec.ts` (`EVIDENCE=1`) | records the comparison images/videos and software-GL perf numbers | device performance |

## Directive 04.2A tests — crease alignment and live verification (after the d731b13 verify-live failure)

### Root cause of main run 48764525995 (verify-live FAIL)
Reproduced locally with the d731b13 script against the live site (RED, exit 1, 7/8 checks then abort).
Runtime state at the failure, read from the live page: `step: "crease"`, viewport 669×951, stored crease
`null`, layout split 475.5 (`estimated`). `afterHinge()` enters 對準摺痕 when no viewport segments and no
valid line exist; the script waited for `camera`, then `enable-camera` timed out and the uncaught error
ended the run before any result file was written (hence no live artifacts).

### `scripts/verify-live.mjs` — consumer flow it must cover (real taps only, nothing injected)
Device → placement → camera side → scale (if shown) → hinge → **crease (if required)** → camera → existing
downstream checks. Crease checks:
1. first launch: 對準摺痕 follows the hinge, overlay visible, split `estimated`, nothing stored;
2. the drawn line equals the projection split;
3. ▼ / ▲ move line and split by exactly 1 px;
4. 對準咗 stores the shown split with the viewport height, source `calibrated`, step → camera;
5. a real viewport-height change ignores the stored line and asks again; back at the measured height it is valid;
6. the confirmed line persists across the offline cold reload.
Failure handling: every failed flow check and any abort writes `test-results/live/fail-NN-*.png` + `.json`
(setup step, viewport, stored `foldYCss` / `foldBasisHCss`, effective layout `foldYCss`, fold source, console
and page errors, partial results); `live-verification.json` is written in every case (uploaded with `if: always()`).

### Regression coverage (e2e, `duo-chromium` + `duo-webkit`)
| Case | Test |
|---|---|
| first-launch crease calibration | `ui-layout.spec.ts` consumer first launch; verify-live 1–4 |
| returning user, valid line → not asked | `crease-calibration.spec.ts` 略過 … "a valid line is not asked again"; verify-live 6 |
| changed viewport height | `crease-calibration.spec.ts` "a different viewport height …" + 3 stale-line tests; verify-live 5 |
| direct confirmation without dragging | "stale line … 對準咗 directly stores the SHOWN split" |
| manual adjustment (drag, ±1) | "returning user … drag + ▲/▼"; "stale line … ▲"; "stale line … drag → confirm → reload" |
| skip and restore | "略過 restores the previous state" |
| re-entry after confirmation | "from the show: 場景 → 重新對準摺痕 → back to the show" |

## G1 — Risk-based testing (revised, Owner 2026-12-11; replaces the first G1 trigger rules)
SDD stays: every change states requirement, scope, AC, targeted verification, actual results, unverified items. Test scope follows the change, not the calendar. Selection: `scripts/select-tests.mjs` (dry run: `node scripts/select-tests.mjs --files <paths>` or `--base origin/main`).

| Level | When | Runs | Never |
|---|---|---|---|
| 0 docs | only `docs/**`, `*.md` | nothing (workflow not started) | build, tests, deploy |
| 1 daily | UI, character, scene, meadow, butterflies, PWA, perf, tooling | build (type-check) · unit tests related to the changed sources · smoke (boot + U1, duo-chromium) · affected specs / cases (duo-chromium) | full suite |
| 2 core | `src/core`, `src/render`, `src/hinge`, `src/fusion`, `src/tracking`, `src/camera`, `src/calibration`, `src/setup`, `src/device`, `src/verify` | Level 1 + affected core specs on duo-chromium **and** duo-webkit + the named Virtual Observer cases | full suite (core files do not trigger it) |
| 3 release | Owner asks for release acceptance | `workflow_dispatch` suite = `release-full` (+ `ref`): build, all unit, whole Playwright suite, both engines → FULL_REGRESSION_PASSED / FAILED | deploy (release job has no deploy) |
| targeted (manual) | `workflow_dispatch` suite = `targeted` + `tests` | `scripts/run-targeted.mjs`: fail-closed — refuses empty input, no spec / `--grep` filter, unknown options, 0 listed tests, or a selection as large as the whole suite (checked with `--list`); quoted `--grep` keeps spaces (no shell) | whole suite |
| main push | merge | build → deploy → live verification | any test re-run |

Selection table (first match per file; changed spec files always run themselves):

| Changed | Level | Specs / cases |
|---|---|---|
| `src/ui/show-controls*` | 1 | show-controls · d05 `U2`, `一直望住我` |
| `src/ui/setup-ui·calibration-panel·onboarding` | 1 | setup-hud · ui-layout |
| `src/ui/turn-zone.ts` | 1 | u2-light-stage · d05 `AC-0` |
| other `src/ui/**` | 1 | ui-layout · show-controls · u2-light-stage · d05 `U2` |
| `src/character/**`, `scenes/character-scenes`, `scenes/performance` | 1 | u1-lighter · character-motion · d05 `AC-`, `library`, `一直望住我`, `S1` |
| `public/characters/**.vrm` | 1 | u1-lighter · character-motion · review-2026-12-22 |
| `src/world/**` (light stage, meadow, butterflies) | 1 | u2-light-stage · butterfly-garden · d05 `meadow` |
| `src/scenes/proof-scene.ts` | 1 | u1-lighter · u2-light-stage · d05-experience · depth-refs · butterfly-garden |
| `src/scenes/depth-*` | 1 | depth-refs · depth-scene · perceptual-tests |
| other `src/scenes/**` | 1 | scenes · reference-stage |
| `src/pwa`, `public`, `index.html`, `vite.config.*` | 1 | **review-2026-12-22** (service worker: one version at a time, offline start, updates; pwa-upgrade needs a previous release's build → run by hand) |
| `src/diagnostics/**` | 1 | d042-evidence |
| `src/perf/**` | 1 | d05 `S1` |
| `src/app.ts`, `main.ts` | 1 ⚠ | d05 `S1`, `AC-01` — risk: wires every subsystem; add specs by hand (suite = `targeted`) when projection / tracking is reached |
| `package*.json`, vite / ts / playwright config | 1 ⚠ | all unit · smoke — risk: library upgrades are release-acceptance candidates (Owner decides) |
| `src/core`, `src/render` | 2 | projection · viewport-scale · reference-stage · Observer `reconstruction`, `fault injection`, `decorated consumer stage` |
| `src/hinge`, `src/fusion` | 2 | hinge-camera · projection · Observer `reconstruction`, `fault injection` |
| `src/tracking`, `src/camera` | 2 | hinge-camera · robustness · **d07-consumer**, **review-2026-12-22** (Chromium) · Observer `viewing path` (long: ≈ 10+ min on CI) |
| `src/calibration`, `src/setup` | 2 | screen-centred-setup · crease-calibration · setup-hud · **d07-consumer**, **review-2026-12-22** (Chromium) |
| `src/device/**` | 2 | viewport-scale · ui-layout · Observer `reconstruction` |
| `src/verify/**` | 2 | Observer `reconstruction`, `fault injection`, `decorated consumer stage` |
| unmapped file | 1 ⚠ | smoke — listed as a risk in the job summary |

Targets (efficiency goals, not time-outs): small 1–3 min · feature 3–5 min · core 5–10 min; beyond 10 min the job summary lists each run with its time and reason. All tests, thresholds and Observer cases are kept for Level 3.
Review 2026-12-22: **review-2026-12-22** (`tests/e2e/review-2026-12-22.spec.ts`) — the stored calibration in another viewport, the shared character's size, recovery of a left download, credits, wake lock, and the service worker against a local server (two versions of the built app); also selected by `src/ui/**`, `src/app.ts`, `src/character/**`.
**consumer-screens** (`tests/e2e/consumer-screens.spec.ts`) — an ordinary single-screen phone from the first step to the show, WCAG AA contrast measured on pixels, targets ≥ 44 px, hints never on a control, the calibration picture on the plain stage; selected by `src/ui`, `src/setup`, `src/calibration`, `src/core`, `src/render`, `src/world`, `proof-scene.ts`.
Evidence: tests write to `test-results/evidence`; `docs/evidence` is written only by a run that names its phase (e.g. `D08R4_PHASE=after`) or with `EVIDENCE=1`.
CI limits (control runs of 2026-12-22, `main` and the review branch fail alike): GitHub's runners draw 3-D on the CPU, so CI runs **one test at a time**. NOT RUN there, to be run locally: the head-movement axis journeys (`d07-consumer` R31, `d07-review2` R31, `consumer-screens` W02 / W20 — they need 4 camera samples in 350 ms, CI tracks at 7 – 9 Hz) and `d06-layout` Journey E (> 15 min each).
D07 R37: **d07-consumer** (`tests/e2e/d07-consumer.spec.ts`) is the deterministic consumer regression — cold start per stored camera profile, the show-entry camera check, actual tracking mode, live samples, eye movement, back to Home, R29 – R36; Chromium + fake camera + labelled landmarker stub, no GPU. It is also selected by `src/ui/**`, `src/app.ts`, `src/main.ts`, `src/diagnostics/**`, `src/character/**`. The D06-C GPU journeys (`d06c-calibration`, `d06-journeys`) stay local evidence runs and are never selected for daily CI (selector self-check `tests/unit/select-tests.test.ts`). A run that exits 0 but executed no test is **TARGETED_TESTS_INCOMPLETE**, never passed.

Report states: TARGETED_TESTS_PASSED · TARGETED_TESTS_INCOMPLETE · FULL_REGRESSION_NOT_RUN · FULL_REGRESSION_PASSED · FULL_REGRESSION_FAILED · DEPLOYED · LIVE_VERIFIED · DEVICE_VALIDATION_PENDING. A run that did not happen is NOT RUN, never PASS.
