# MASTER PLAN

Statuses: PLANNED · IN_PROGRESS · CODED · TESTED · DEPLOYED · LIVE_VERIFIED · DEVICE_VALIDATION_PENDING · ACCEPTED · BLOCKED.
CODED ≠ TESTED ≠ DEPLOYED ≠ LIVE_VERIFIED ≠ DEVICE ACCEPTED. Evidence for every row lives in `STATE.md`.

| Phase | Work item | Status |
|---|---|---|
| 0 | Research device + WebKit API status | TESTED (sources in RISKS.md) |
| 0 | SPEC / ARCHITECTURE / DECISIONS / RISKS / ACCEPTANCE / TEST_PLAN / STATE | CODED |
| 1 | Camera Engine (permission, ended, background resume) | LIVE_VERIFIED → DEVICE_VALIDATION_PENDING |
| 1 | Face tracking (MediaPipe WASM, same-origin) | LIVE_VERIFIED (synthetic camera) → DEVICE_VALIDATION_PENDING |
| 1 | Eye position estimation + smoothing + loss + multi-face + low light | TESTED (unit) → DEVICE_VALIDATION_PENDING |
| 1 | Simulation & Static modes, explicit labels | LIVE_VERIFIED |
| 1 | Tracking calibration (distance, IPD, FOV, mirror, rotation, offset) | TESTED → DEVICE_VALIDATION_PENDING |
| 2 | Kooima projection engine | TESTED (unit + in-browser) |
| 2 | Dual-plane renderer (single canvas, scissor) | LIVE_VERIFIED |
| 2 | Manual hinge calibration + presets 90–180° | TESTED → DEVICE_VALIDATION_PENDING |
| 2 | Geometry Lab | LIVE_VERIFIED → DEVICE_VALIDATION_PENDING (visual illusion) |
| 2 | Cross-fold continuity | TESTED (math, 5 angles, 2 engines) → DEVICE_VALIDATION_PENDING (perceptual) |
| 3 | Character loader (VRM/GLB) + normalisation | LIVE_VERIFIED |
| 3 | Procedural dances + idle + greeting, expressions | LIVE_VERIFIED |
| 3 | Stage: shadows, ring, beams, particles, reflection | LIVE_VERIFIED (visual) |
| 3 | Companion: look-at, head follow, tap reactions | TESTED |
| 4 | UI dock/sheets/onboarding/calibration/diagnostics/immersive | LIVE_VERIFIED |
| 4 | PWA manifest + SW + offline verification + update | LIVE_VERIFIED (Chromium) → DEVICE_VALIDATION_PENDING (iOS eviction, standalone camera) |
| 4 | Adaptive performance ladder | CODED → DEVICE_VALIDATION_PENDING (thresholds need device data) |
| 4 | Error recovery (context loss, import failure, camera loss) | TESTED |
| 5 | Unit + E2E suites, evidence screenshots | TESTED |
| 5 | CI (GitHub Actions) + Pages deploy | DEPLOYED |
| 5 | Live URL verification | LIVE_VERIFIED (see STATE.md) |
| 6 | iPhone Duo physical acceptance | DEVICE_VALIDATION_PENDING (guide: DEVICE_ACCEPTANCE.md) |

## Next improvements (post-v1)
1. Move inference to a Worker (OffscreenCanvas / ImageBitmap transfer) once verified on iOS.
2. Kalman predictor to extrapolate eye position to display time (latency compensation).
3. Optional auto-calibration of fold line from posture `change` + segments.
4. KTX2/Meshopt-compressed character to cut the 10.9 MB VRM.
5. World-distance fog / depth-of-field shader that is continuous across planes (D-011).
6. Licensed music track with beat-synced motion.
