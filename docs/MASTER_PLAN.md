# MASTER PLAN

Statuses: PLANNED · IN_PROGRESS · CODED · TESTED · DEPLOYED · LIVE_VERIFIED · DEVICE_VALIDATION_PENDING · ACCEPTED · BLOCKED.
CODED ≠ TESTED ≠ DEPLOYED ≠ LIVE_VERIFIED ≠ DEVICE ACCEPTED. Evidence for every row lives in `state/CURRENT.md`.

| Phase | Work item | Status |
|---|---|---|
| 0 | Research device + WebKit API status | TESTED (sources in RISKS.md) |
| 0 | SPEC / ARCHITECTURE / DECISIONS / RISKS / ACCEPTANCE / TEST_PLAN / STATE | CODED |
| 1 | Camera Engine (permission, ended, background resume) | TESTED · DEPLOYED · LIVE_VERIFIED (smoke, 2026-12-10) → DEVICE_VALIDATION_PENDING |
| 1 | Face tracking (MediaPipe WASM, same-origin) | TESTED · DEPLOYED · LIVE_VERIFIED (smoke, 2026-12-10) (synthetic camera) → DEVICE_VALIDATION_PENDING |
| 1 | Eye position estimation + smoothing + loss + multi-face + low light | TESTED (unit) → DEVICE_VALIDATION_PENDING |
| 1 | Simulation & Static modes, explicit labels | TESTED · DEPLOYED · LIVE_VERIFIED (smoke, 2026-12-10) |
| 1 | Tracking calibration (distance, IPD, FOV, mirror, rotation, offset) | TESTED → DEVICE_VALIDATION_PENDING |
| 2 | Kooima projection engine | TESTED (unit + in-browser) |
| 2 | Dual-plane renderer (single canvas, scissor) | TESTED · DEPLOYED · LIVE_VERIFIED (smoke, 2026-12-10) |
| 2 | Manual hinge calibration + presets 90–180° | TESTED → DEVICE_VALIDATION_PENDING |
| 2 | Geometry Lab | TESTED · DEPLOYED · LIVE_VERIFIED (smoke, 2026-12-10) → DEVICE_VALIDATION_PENDING (visual illusion) |
| 2 | Cross-fold continuity | TESTED (math, 5 angles, 2 engines) → DEVICE_VALIDATION_PENDING (perceptual) |
| 3 | Character loader (VRM/GLB) + normalisation | TESTED · DEPLOYED · LIVE_VERIFIED (smoke, 2026-12-10) |
| 3 | Procedural dances + idle + greeting, expressions | TESTED · DEPLOYED · LIVE_VERIFIED (smoke, 2026-12-10) |
| 3 | Stage: shadows, ring, beams, particles, reflection | TESTED · DEPLOYED · LIVE_VERIFIED (smoke, 2026-12-10) (visual) |
| 3 | Companion: look-at, head follow, tap reactions | TESTED |
| 4 | UI dock/sheets/onboarding/calibration/diagnostics/immersive | TESTED · DEPLOYED · LIVE_VERIFIED (smoke, 2026-12-10) |
| 4 | PWA manifest + SW + offline verification + update | TESTED · DEPLOYED · LIVE_VERIFIED (smoke, 2026-12-10) (Chromium) → DEVICE_VALIDATION_PENDING (iOS eviction, standalone camera) |
| 4 | Adaptive performance ladder | CODED → DEVICE_VALIDATION_PENDING (thresholds need device data) |
| 4 | Error recovery (context loss, import failure, camera loss) | TESTED |
| 5 | Unit + E2E suites, evidence screenshots | TESTED |
| 5 | CI (GitHub Actions) + Pages deploy | DEPLOYED (run 48526008482) |
| 5 | Live URL verification | TESTED · DEPLOYED · LIVE_VERIFIED (smoke, 2026-12-10)  |
| 6 | iPhone Duo physical acceptance | DEVICE_VALIDATION_PENDING (guide: DEVICE_ACCEPTANCE.md) |

## Addendum 01 work packages (priority D1)

| Pri | Work package / item | Status |
|---|---|---|
| P0 | Core off-axis projection (v1 deployment; layout/mount changed in the recovery) | v1: TESTED, DEPLOYED, LIVE_VERIFIED (smoke). Recovery build: see state/CURRENT.md R6 |
| P1 | WP-UDC live tracking: camera enumeration, role identification, lifecycle (mute/ended/revoked/devicechange/posture) | TESTED (synthetic) → DEVICE_VALIDATION_PENDING |
| P1 | WP-UDC resolution profiles A–D + actual settings logging | TESTED (synthetic) → DEVICE_VALIDATION_PENDING |
| P2 | WP-UDC per-camera profiles, k1 distortion, migration v3→v4 | TESTED |
| P2 | WP-UDC Framing Integrity Test (Center Stage) | TESTED (algorithm) → DEVICE_VALIDATION_PENDING |
| P3 | WP-HINGE manual + fixed providers, presets, custom 0–180 | TESTED → DEVICE_VALIDATION_PENDING |
| P4 | WP-HINGE P0 web (UNAVAILABLE by research), P1 native bridge provider | TESTED (mock bridge) · P1 DEVICE_VALIDATION_PENDING |
| P4 | WP-HINGE P2 tabletop IMU + wizard | CODED · TESTED (synthetic) · **UNVERIFIED** |
| P5 | SpatialPoseFusion, AngleHistory, FrameSnapshot, FUSION-01…07 | TESTED (math/mock) → DEVICE_VALIDATION_PENDING |
| P6 | Low-light: luminance, normalisation A/B, face light, keep-out | TESTED (operation) → DEVICE_VALIDATION_PENDING (effect) |
| P7 | Optional Capacitor iOS wrapper | CODED (config) · **BLOCKED** (no Xcode on build machine; needs Owner + device) |
| P8 | Diagnostics HINGE/CAMERA/FUSION + geometry visualization | TESTED |
| — | AUDIT-HINGE / AUDIT-UDC / AUDIT-FUSION | see `state/CURRENT.md` |

## Corrective Directive 02 — spatial recovery (see SPATIAL_RECOVERY_PLAN.md)

| Pri | Item | Status |
|---|---|---|
| — | Owner acceptance of v1 | **FAIL (Owner, 2026-12-10)** — retained |
| P0 | Root cause investigation RC-01…RC-10 | TESTED |
| P0 | iPhone Duo physical model (sourced) | CODED · TESTED |
| P0 | Off-centre camera compensation | CODED · TESTED (ground truth) · DEVICE_VALIDATION_PENDING |
| P0 | Physical screen reconstruction (Virtual Observer + faults + binocular) | TESTED (synthetic) |
| P0 | SCENE 00 Spatial Illusion Proof | CODED · TESTED · DEVICE_VALIDATION_PENDING |
| P1 | Device recognition | TESTED |
| P1 | Viewing-position guidance + readiness | TESTED (unit) · DEVICE_VALIDATION_PENDING |
| P1 | Tracking: axis auto-calibration, side inference | TESTED (unit) · DEVICE_VALIDATION_PENDING |
| P2 | Consumer UI 繁中 + Developer Mode | TESTED (e2e) |
| P2 | Character/stage restoration | unchanged, not in acceptance until GATE-R7 |
| P4 | Native wrapper | paused (research kept) |
| — | GATE-R7 Owner perceptual acceptance | **DEVICE_VALIDATION_PENDING** |

## Next improvements (post-v1)
1. Move inference to a Worker (OffscreenCanvas / ImageBitmap transfer) once verified on iOS.
2. Kalman predictor to extrapolate eye position to display time (latency compensation).
3. Optional auto-calibration of fold line from posture `change` + segments.
4. KTX2/Meshopt-compressed character to cut the 10.9 MB VRM.
5. World-distance fog / depth-of-field shader that is continuous across planes (D-011).
6. Licensed music track with beat-synced motion.
