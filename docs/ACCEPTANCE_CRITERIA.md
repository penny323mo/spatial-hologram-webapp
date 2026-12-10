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
