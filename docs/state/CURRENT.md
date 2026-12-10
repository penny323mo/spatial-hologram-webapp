# CURRENT STATE — evidence ledger

Last updated: 2026-12-10 · Owner: penny323mo · v1 ledger archived in `v1-STATE.md`.
CODED ≠ TESTED ≠ DEPLOYED ≠ LIVE_VERIFIED ≠ DEVICE_ACCEPTED. **No item in this repo is DEVICE-verified** (no iPhone Duo was available to the build agent).

## Build identity
| Item | Value |
|---|---|
| Repository | https://github.com/penny323mo/spatial-hologram-webapp |
| Live URL | https://penny323mo.github.io/spatial-hologram-webapp/ |
| v1 commit | `1192320` (CI run 48513686050 — **FAILED** in e2e, see §CI history) |
| Addendum 01 commit | __A01_SHA__ |
| CI run | __A01_CI__ |
| Live verification | __A01_LIVE__ |

## Test evidence (local, Mac mini, 2026-12-10)
| Suite | Result | Evidence |
|---|---|---|
| Typecheck (strict) | PASS | `docs/evidence/local-build-and-unit.log` |
| Unit (Vitest) | **82 / 82 PASS** (kooima 16, tracking 12, calibration/layout 9, hinge-fusion 25, hinge-manager 7, udc 9, perf 4) | same |
| E2E (Playwright; Duo-viewport Chromium & WebKit, iPhone 15 Pro WebKit, desktop Chromium) | **52 PASS · 4 SKIPPED** (Chromium-only tooling on WebKit) · 0 FAIL | `docs/evidence/local-e2e.log`, `docs/evidence/screenshots/` |
| Synthetic camera profiles A–D | actual widths 320/640/1280/640 @ 20 fps (fake device) — **not iPhone data** | `docs/evidence/camera-profiles-synthetic.json` |

## CI history
1. Run 48513686050 (v1): **FAILED** — 4 Chromium e2e tests timed out on the macOS CI VM. Root cause found: `AdaptivePerformance` ignored frames > 250 ms, so a software-GL VM never degraded quality and the main thread starved (button never "stable", toast late, 4 Hz tracking). Fixed (D-033) + regression unit test; plus quality lock in the parallax determinism test. Deploy step was skipped → **v1 was never deployed**.
2. Addendum 01 run: __A01_CI__

## Independent audits (AI reviewer subagents, fresh context, read-only — D-035)
| Audit | Verdict received | Findings | Resolution |
|---|---|---|---|
| AUDIT-HINGE | REQUEST CHANGES (sensor validity: FAIL) | 4 HIGH (start race, event-only P1 judged dead, zombie provider polluting history, P1↔P2 flapping), 7 MEDIUM, 6 LOW | All HIGH + M1–M4, M6 fixed; M5 wording corrected; M7 partially (registerPlugin fallback, still UNVERIFIED); D-036…D-043, D-048 |
| AUDIT-UDC | Lifecycle FAIL, Dynamic crop FAIL | 2 HIGH (camera re-opens after stop — privacy; framing test only sampled first 2 s → false PASS), 5 MEDIUM, 8 LOW | All HIGH/MEDIUM fixed; LOW: progress, framing reset, revoke-while-interrupted, selection label, role uniqueness, export deviceIds fixed; remaining LOW: constructor listeners never removed (singleton), canvas-filter cost unmeasured, lifecycle e2e gaps (mute/NotReadable/revoke not automated) |
| AUDIT-FUSION | CONCERNS; test-proof FAIL | 2 HIGH (processing time used as capture time; hinge static → fallback), 2 MEDIUM (two θ signals; stale lostSince), 3 LOW, tautological tests | All fixed (D-037…D-041); ground-truth tests added |
Re-audit after fixes: **not performed** (recorded honestly; fixes verified by the new unit/e2e tests listed above).

## Work package status
| Item | Status | Evidence |
|---|---|---|
| Kooima projection, 5-angle continuity | TESTED · (v1 deploy failed → see Live) | unit + e2e both engines |
| WP-HINGE P0 web | TESTED (UNAVAILABLE by research) | COMPATIBILITY_MATRIX |
| WP-HINGE P1 native bridge provider | TESTED with MOCK bridge only · DEVICE_VALIDATION_PENDING | e2e E2E-HINGE-2 |
| WP-HINGE P1 Capacitor wrapper | CODED (config) · **BLOCKED** — no Xcode on build machine; needs Owner + Apple ID + device | `native/ios-wrapper/README.md` |
| WP-HINGE P2 tabletop IMU | CODED · TESTED (synthetic gravity) · **UNVERIFIED** | unit |
| WP-HINGE P3 manual / P4 fixed, UI, persistence | TESTED | e2e E2E-HINGE-1 |
| HingeManager selection / fallback / recovery | TESTED (fake providers, fake timers) | `hinge-manager.test.ts` |
| SpatialPoseFusion + capture-time θ | TESTED (math, ground truth) · DEVICE_VALIDATION_PENDING | unit |
| WP-UDC camera selection / roles / profiles A–D | TESTED (synthetic) · DEVICE_VALIDATION_PENDING | e2e E2E-UDC-1 |
| WP-UDC framing integrity (Center Stage) | TESTED (algorithm, synthetic) · DEVICE_VALIDATION_PENDING | unit |
| Low-light / face light / keep-out | TESTED (operation) · effect DEVICE_VALIDATION_PENDING | unit + e2e |
| Diagnostics HINGE/CAMERA/FUSION + geometry view | TESTED | e2e E2E-DIAG |
| B10 device test matrix | **NOT_TESTED** (all cells) | TEST_PLAN |
| Performance targets (FPS, Hz, latency, jitter, angle error) | **NOT MEASURED on device** | — |

## Defects found by testing / audits and fixed (cumulative)
v1: fog seam at fold · SW placeholder in comment · `Vary: Origin` offline misses · per-frame status re-emit · diagnostics column overflow · preview base path · arm rotation sign.
Addendum: slow-device perf starvation (CI) · ladder step changing 2 knobs · duplicate tracking loop after camera restart (capture FPS 40 vs 20) · framing regex matched `frameRate` · + all audit findings above.

## Known limitations
- Safari/PWA cannot read the real hinge angle; auto-tracking the fold on the web is only possible via the UNVERIFIED tabletop IMU estimate.
- Native hinge path requires building the wrapper (Xcode 27.1) and device testing.
- Under-display camera availability in Safari, its FOV, Center Stage behaviour, labels: all UNVERIFIED.
- Monocular depth is an estimate; jitter shown in mm is an ESTIMATE (std of position incl. real micro-motion), not physical accuracy.
- Motion-to-photon latency not measurable in software; only software latency is reported.
