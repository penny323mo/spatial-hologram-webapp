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

## G1 — CI governance: risk-based test selection (Owner P0, 2026-12-11)
| ID | Requirement | Acceptance |
|---|---|---|
| G1.1 | Ordinary PR: `npm ci` → typecheck → unit → production build → smoke e2e (duo-chromium: `boot.spec.ts` + D05 U1 consumer flow where present) | PR CI wall time ≤ 3 min (evidence: run time in the PR) |
| G1.2 | Full Playwright regression (all projects, thresholds unchanged) ONLY on Owner request: `workflow_dispatch` suite = `full`, or PR label `full-regression`. Core-path changes do NOT trigger it automatically | full job present and selectable; ordinary / core PRs show "Full e2e regression: NOT RUN" in the job summary |
| G1.3 | Targeted CI verification: `workflow_dispatch` suite = `targeted` with explicit Playwright arguments (failed / affected tests only) | only the named tests run |
| G1.4 | Docs-only changes (`docs/**`, `**/*.md`) trigger nothing: no build, deploy or verify-live (main has no required checks, so nothing blocks) | a docs-only push / PR starts no workflow run |
| G1.5 | Push to main: build → deploy → verify-live; PR checks are not repeated | main run has no unit / e2e step |
A full suite that did not run is reported NOT RUN, never PASS. Local verification follows the risk level of the change (L1 look / L2 interaction / L3 geometry).
