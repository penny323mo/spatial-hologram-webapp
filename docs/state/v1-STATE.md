# STATE — evidence ledger

Last updated: 2026-12-10 · Owner: penny323mo · Independent reviewer: **none used** (D-018).

## Build identity
| Item | Value |
|---|---|
| Repository | https://github.com/penny323mo/spatial-hologram-webapp |
| Live URL | https://penny323mo.github.io/spatial-hologram-webapp/ |
| Initial commit | `1192320` |
| Evidence commit | (not filled — v1 ledger archived as-is; see CURRENT.md) |
| CI run | (not filled — v1 ledger archived as-is; see CURRENT.md) |

## Test evidence
| Suite | Result | Evidence |
|---|---|---|
| Typecheck (tsc strict) | PASS | `docs/evidence/local-build-and-unit.log` |
| Unit (Vitest) | **35 / 35 PASS** (projection 16, tracking 11, calibration/layout 8) | same log |
| Production build | PASS — 16 precached files | same log |
| E2E (Playwright: Duo-viewport Chromium, Duo-viewport WebKit, iPhone 15 Pro WebKit, desktop Chromium) | **45 PASS, 3 SKIPPED** (Chromium-only tooling on WebKit), 0 FAIL | `docs/evidence/local-e2e.log`, `docs/evidence/screenshots/` |
| CI (GitHub Actions, macOS) | (not filled — v1 ledger archived as-is; see CURRENT.md) | (not filled — v1 ledger archived as-is; see CURRENT.md) |
| Live URL verification | (not filled — v1 ledger archived as-is; see CURRENT.md) | `docs/evidence/live-verification.json`, `docs/evidence/screenshots/live-*.png` |

## Measured numbers (honest scope)
Desktop headless Chromium (Mac mini, software GL) with a synthetic camera: inference 7.3 ms/frame (CPU/WASM), tracking 19 Hz. **These are NOT iPhone numbers** and are not used for acceptance. All performance criteria AC-F1…F4 are **DEVICE_VALIDATION_PENDING**.

## Work item status
| Area | Status | Evidence |
|---|---|---|
| Kooima projection, dual-plane continuity (5 angles) | TESTED · LIVE_VERIFIED | unit + `projection.spec.ts` both engines; `lab-*deg-*.png` |
| Motion parallax / fixed world | TESTED | pixel-signature e2e |
| Tracking modes + labels | LIVE_VERIFIED | `live-camera-synthetic-diagnostics.png` |
| Face model + WASM same-origin load | LIVE_VERIFIED (synthetic camera, no face) | e2e + live script |
| Real-face tracking accuracy | **DEVICE_VALIDATION_PENDING** | — |
| Permission denied / camera stop / context loss / resize / persistence | TESTED | e2e |
| Offline + cache invalidation | TESTED (Chromium) · LIVE_VERIFIED | e2e, live script |
| iOS storage eviction, standalone-PWA camera | **DEVICE_VALIDATION_PENDING** | — |
| Characters, dances, companion, import | TESTED · LIVE_VERIFIED | `dancer-*.png`, `companion-*.png` |
| UI layout / onboarding / hide | TESTED (3 engines/viewports) | `sheet-*.png`, `onboarding-*.png` |
| Adaptive performance | CODED · **DEVICE_VALIDATION_PENDING** | — |
| Spatial illusion on iPhone Duo | **DEVICE_VALIDATION_PENDING** | `DEVICE_ACCEPTANCE.md` |

## Defects found by testing and fixed
1. Fog seam at the fold (view-space depth differs per camera) → fog removed (D-011).
2. SW placeholder replaced inside a comment → SW crash; now asserted at build.
3. Offline asset misses due to `Vary: Origin` → `ignoreVary` (D-013).
4. "searching" status re-emitted every frame rebuilt the UI 30×/s → emit on change (D-014).
5. Diagnostics value column pushed off-screen by footnote row → fixed layout.
6. `vite preview` served under wrong base → preview uses build base.
7. Upper-arm forward-swing sign error in procedural dance → corrected.

## Known limitations
- Hinge angle is manual on every browser (no API). Fold position needs the Safari 27.1 feature flag or a manual drag.
- Under-display camera position/FOV and DPR on iPhone Duo are unverified defaults → must be calibrated.
- Monocular depth is an estimate (IPD + FOV + user distance capture).
- Inference runs on the main thread (D-006).
- Single-viewer illusion; nothing renders outside the physical displays; no music.
- iPhone Safari has no element fullscreen → Add to Home Screen recommended.
