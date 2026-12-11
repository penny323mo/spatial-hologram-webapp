# CORRECTIVE DIRECTIVE 04 — Screen-centred calibration, physical viewport recovery, perceptual depth

Reference HEAD: `de087043dd588177396ce989813749109221d653` (LIVE_VERIFIED 28/28, run 48632455603).

## 0. Owner device acceptance (2026-12-11) — recorded, never overridden
| Item | Result |
|---|---|
| GATE-R7 | **FAIL_OWNER_OBSERVATION** |
| SPATIAL_ILLUSION_ACCEPTANCE | **FAIL** |
| PRODUCT_ACCEPTANCE | **REJECTED** |

Owner observations:
- Motion calibration is much improved.
- The viewer had to compensate for the camera position.
- Camera-side confirmation came too late; the inner camera is on the LEFT in the Owner's tabletop orientation.
- The installed Home Screen PWA is fullscreen, yet the app shows a viewport warning.
- The position-stage skip button is practically unusable.
- The dots are back, but there is still no perceived depth; the result is far below the reference.

Unit tests, screenshots, projection maths or deployment status never override these results. All earlier evidence is kept.

Status labels used below: CODED · TESTED · DEPLOYED · LIVE_VERIFIED · DEVICE_VALIDATION_PENDING · OWNER_ACCEPTED.

## 1. Reproductions on de08704 (before any change)
Generated file: `docs/evidence/d04/repro-de08704.txt`.

| ID | Hypothesis | Reproduction | Result |
|---|---|---|---|
| R1 | Unknown camera side is silently treated as RIGHT | `resolveMount({sideWhenUp:'unknown'})` | x = +49.47 mm vs true-left −49.47 mm → **98.93 mm** world error before the side is confirmed (side asked AFTER axis calibration) |
| R2 | Direction-check origin = first eye sample after VALIDATE (viewer still LEFT) | controller rule replayed: VALIDATE endpoint −55 mm, then ±65 mm | recorded **−10 / +120 mm**, `directionExplored=false`; with the physical-centre origin −65 / +65 mm, true |
| R3 | The fixed `innerWidth = 669 ± 8` rule decides geometry | fullscreen 787 × 1119 CSS (INFERRED from the Owner screenshot) | width modelled **130.50 mm** (true 110.93) = **17.6 %** scale error + viewport warning |
| R4 | HUD re-creates its buttons on each guidance update (~100 ms) | in-page DOM identity test | old 略過 survived **0/10** single updates |

## 2. Root causes
| WP | Root cause | Evidence |
|---|---|---|
| WP-01 | Camera side was asked last (after axis calibration and the direction check) and defaulted to RIGHT. A left-camera device was mis-placed by ≈ 99 mm, so the readiness position guidance pushed the viewer sideways (“compensating for the camera”). | R1 |
| WP-02 | `dirOrigin ??= app.eye[0]` takes the first tracked eye after DONE. That is the VALIDATE endpoint, which is displaced to the left. The indicator used a different origin (the stage anchor). | R2 |
| WP-03 | The physical scale was a constant (110.93 mm / 669). Any other logical width (display zoom, a different fullscreen size) changes the physical model, and the warning compared against 669 only. | R3 |
| WP-04 | `renderHud()` clears `innerHTML` on every guidance emit; the Directive 03 panel fix did not cover the HUD. | R4 |
| WP-05 | Camera inset 6 mm, distance from the fold 18 mm, HFOV 62° and principal point (0.5, 0.5) are estimates. The viewing-volume score assumed a 4:3 upright frame. | code review |
| WP-06 | Depth cues were weak: a solid pedestal lifted the feet off the display, shadows came from the shadow map only (absent on low quality), there were no foreground/background references, and the character was over-lit and washed out. Not yet perceptually verified. | Owner observation; frame analysis |

## 3. Decisions (see the detailed documents)
- **D-071:** a physical viewport resolver replaces the 669 rule — [VIEWPORT_PHYSICAL_SCALE.md](VIEWPORT_PHYSICAL_SCALE.md).
- **D-072:** the camera side is chosen before calibration; an unknown side is modelled as UNKNOWN (lens x = 0, ±49 mm uncertainty, flagged), never as right. Calibration cannot start until the side is chosen — [SCREEN_CENTRED_CALIBRATION.md](SCREEN_CENTRED_CALIBRATION.md).
- **D-073:** the screen-centre baseline is acquired after the mapping is established. It needs fresh frames and a stable window; its lateral residual corrects the lens x (bounded). A large residual triggers the side check instead.
- **D-074:** a single documented direction origin (the centre baseline) is shared by the indicator and the acceptance logic.
- **D-075:** a persistent HUD whose controls are created once; a persistent panel footer offers skip and export on every setup step.
- **D-076:** the stage defaults to the thin luminous rings (feet on the glass); the solid pedestal remains an A/B option. Blob contact shadows work on every quality profile. Depth references are added — [PERCEPTUAL_DEPTH_DESIGN.md](PERCEPTUAL_DEPTH_DESIGN.md).
- **D-077:** a new scene 「立體感測試」 adds a sphere on a real 3-D path plus static rod / cube / three-depth / surface markers.
- **D-078:** `AXIS_CAL_VERSION` 3. Directive 03 axis calibrations had no centre baseline and may have been made with the assumed-right side, so they are invalidated; every other preference is kept.

## 4. Risks
| ID | Risk | Mitigation |
|---|---|---|
| R-35 | The 787 CSS width is INFERRED from a screenshot, not measured on the device | the resolver derives from the actual CSS span; ruler fallback; report shows every input |
| R-36 | The centre-residual correction can hide a real geometry error | bounded to ±35 mm; larger residuals are rejected or trigger the side check; the residual is reported |
| R-37 | The Owner may not sit at the centre during baseline acquisition | consistency check against the calibrator's own CENTRE raw position; restart button |
| R-38 | Lens position along the fold (18 mm estimate vs ≈ 37–38 mm indicator sightings) | kept as an ESTIMATE; straight-line alignment step; both sightings recorded as clues only |
| R-39 | Perceptual changes are unverified until the Owner tests | A/B switches with everything else held constant; Owner guide |
| R-40 | Physical panel dimensions are DERIVED from published px/ppi | provenance shown; ruler overrides |

## 5. Verification methods
See TEST_PLAN.md § Directive 04 and ACCEPTANCE_CRITERIA.md § Directive 04. Every WP has a regression test that FAILS on de08704 (or reproduces the defect in its documentation) and passes after the fix.

## 6. Implementation (branch `recovery/directive-04`)
Status vocabulary: CODED → TESTED (local / synthetic) → DEPLOYED → LIVE_VERIFIED. Nothing here is DEVICE-verified.

| WP | Change | Status | Regression evidence |
|---|---|---|---|
| WP-01 | Order is now device → placement → **camera side** → scale (only when unresolved) → hinge → camera. The camera step runs: centre target and instruction → axis calibration → **RETURN_TO_CENTRE** → direction → fold. 「唔肯定」 detects the side from the centre baseline. Unknown side = lens at x 0 (never RIGHT). The centre baseline uses fresh samples from the current mapping epoch only; the correction is bounded at ±35 mm; a residual consistent with the other side triggers SIDE_MISMATCH. Diagram covers centreline, lens, centre target, hinge, stage centre and viewer. | TESTED | `centre-baseline.test.ts` (11), `screen-centred-chain.test.ts` (28, independent camera model), `screen-centred-setup.spec.ts` (3, real touch, simulated viewer via `injectDetection`) |
| WP-02 | `DirectionCheck` has one explicit origin (the corrected centre baseline) and is fed from the same per-frame `rawWorld` as the indicator. Mapping epoch + `tracking.invalidate()` on rotation / mirror / side / correction / scale / camera change. | TESTED | `direction-check.test.ts` (6, R2 numbers), `ui-layout.spec.ts` Directive 03 test (stale sample rejected, origin < 3 mm, epoch match) |
| WP-03 | `physical-viewport.ts` resolver (`FULL_PANEL_INFERRED`, `PANEL_WIDTH_INFERRED`, `FULL_PANEL_CONFIRMED`, `RULER`, `MANUAL`, `MODEL_NOMINAL`) replaces the 669 rule. A full-viewport ruler that always fits. 「我已經使用完整內屏」. Every layout path (resize, **per-frame**, fusion, recommendations, observer) uses the resolved scale. | TESTED | `physical-viewport.test.ts` (19), `viewport-scale.spec.ts` (3) |
| WP-04 | The HUD is built once: 繼續展示 / 重新校準 / 查看問題 / 匯出診斷報告, each ≥ 44 px, updated in place. The setup footer (略過 / 匯出) is pinned outside the scrolling body. A dismissed show hint is not repeated for 5 min. Skip never sets `setupComplete`. | TESTED (Chromium + WebKit) | `setup-hud.spec.ts` (5 × 2 engines: pointer hold across updates, touch, rapid taps, ~8 fps main thread, footer from a FAILED state) |
| WP-05 | The viewing volume / position score uses the real upright video aspect, not a fixed 4:3. The report holds raw vs filtered eye, video frame size, side + uncertainty and centre residual. Inset 6 / fromFold 18 / HFOV 62 / principal point (0.5, 0.5) remain **ESTIMATES**. | CODED + report test | `ui-layout.spec.ts` report test |
| WP-06 | Thin ring stage (feet on the glass) is the default, with the pedestal as the A/B alternative. Mesh contact shadows: per foot from VRM bones, footprint, sphere. Depth reference posts at front and behind the fold. Lighting: key 1.5 / fill 0.35 / hemisphere 0.18. | TESTED (pixels) — perceptual effect UNVERIFIED | `depth-scene.spec.ts` ring-pixel test |
| WP-07 | 「立體感測試」 (`depth`): a world-space sphere on a Catmull-Rom path (behind → side → front → towards the viewer → down to the display → across the fold → behind). Also rod / cube / three depths / surface markers, and a pause that keeps tracking live. | TESTED | `depth-scene.spec.ts`: hidden behind the character (pixel Δ < 25), visible in front (Δ > 60), blob darker and smaller when low, pause freezes only the sphere |
| WP-08 | A/B switches: backdrop, stage, shadows, depth references, test, and a monocular viewpoint with a Chinese explanation. | TESTED | `depth-scene.spec.ts`: eye / layout / anchor / calibration / scale byte-identical across 13 switches |
| WP-09 | Independent chain (left/right lens × rotation 0/90/270 × hinge 100/115/135: centre error < 5 mm, gain within 5 %, symmetry < 2 mm, depth < 6 mm). Faults detected: wrong side, missing offset, double offset, wrong CSS scale, stale origin, reversed, wrong hinge, stale fold (continuity), static eye. Observer faults `wrong-side` (IoU ≈ 0.23–0.26) and `double-offset` (≈ 0.45) added. | TESTED (synthetic) | `screen-centred-chain.test.ts`, `virtual-observer.spec.ts` |
| WP-10 | The report adds: SW state + precache version, scale with provenance, client/visual viewport, side / lens x / uncertainty, centre baseline, direction origin, raw vs filtered eye, mapping epoch + invalidations, synthetic flag, stage A/B state. Export is reachable from every setup step and the HUD. No images, no landmarks, no upload. | TESTED | `ui-layout.spec.ts` privacy test, `screen-centred-setup.spec.ts` |
| §12 | Upgrade: real SW update from the previous release `de08704` to this build. Preferences are kept; v2 axis calibration is explicitly invalidated, with a one-time notice and a route to the camera step. | TESTED (local fixtures) | `pwa-upgrade.spec.ts` (needs `UPGRADE_A/B`; CI's shallow checkout skips it) |

### Defect found during verification (not in the original repro list)
- **R5:** `App.frame()` rebuilt the per-frame layout from the raw stored calibration, not the resolved physical scale. The resolver was right, but the rendered geometry was still 17.6 % too large at 787 CSS. Unit tests could not see it; `viewport-scale.spec.ts` caught it (upper plane 17 mm off). Fixed, and the e2e test now asserts < 0.6 mm between 669 and 787.
- **R6:** in dual mode the setup sheet is limited to the lower display and scrolls, so the footer skip and the 開始 button could sit outside the visible area. Fixed with a pinned footer and primary actions placed above the diagram. Asserted: the footer lies inside the viewport.
- **R7 (introduced and fixed in this branch):** making the show-mode hint tappable, so it could be dismissed, placed it over the dock. It then intercepted taps on the dock buttons. `hinge-camera.spec.ts` caught it: it passed on `de08704` and failed deterministically here. The hint now sits above the dock; a new test asserts the hint is above the dock and stays dismissed.

## 7. Independent review (fresh-context reviewer, 2026-12-11)
Verdict: **ACCEPT WITH CONDITIONS**: 0 CRITICAL, 2 HIGH, 3 MEDIUM, 5 LOW. Each finding was checked against the code before being fixed.

| ID | Finding | Resolution |
|---|---|---|
| H1 | Changing the camera side (or the physical scale) after calibration kept the old lateral correction and direction confirmation. On the new side that is a double offset. | `SetupController.invalidateCentre()` resets the correction, centre and direction flags (rotation and mirror are kept). It runs on every effective side change and on every change of resolved scale after the centre was measured. Asserted in `screen-centred-setup.spec.ts`. |
| H2 | `centreCalibrated` was never read: skipped, rejected or contradicted compensation could still reach READY (also after a reload). | Readiness `cameraPosition` = ADJUST with the instruction 「中央補償未完成…」 whenever the axis and direction are done but the centre is not. The flag is persisted. Asserted in e2e. |
| M1 | An epoch change without a mapping change (camera restart) froze the direction check. | `tick()` rebinds the direction check with the same origin and seen range when the mapping key is unchanged; otherwise it restarts the centre. A stale-epoch centre phase restarts itself. |
| M2 | The centre target and surface markers did not follow live hinge-angle changes. | `ProofScene.updateGeometry` rebuilds the surface-fixed references (0.5° threshold). The visibility of the centre target is preserved. |
| M3 | Origin maths under a non-zero residual or a clamp was untested. | Pure `originAfterCorrection()` with unit tests for ±20 mm and for the clamp case (+25 mm remainder visible). |
| L1 | Tautological static-eye assertion. | Replaced: a frozen estimator output is injected into the chain and compared with the live pipeline. |
| L2 | The direction-indicator rAF loop kept running after a skip. | The loop stops when the step is no longer `camera`. |
| L3 | A clamped correction was still marked `centreCalibrated`. | A clamped result is no longer marked complete, so READY is blocked through H2. |
| L4 | The developer panel's card ruler uses the raw scale (not in this diff). | Open (developer-only); recorded. |
| L5 | Choosing the side inside the camera step routes back through the hinge step. | Open (UX detour, harmless). |

## 8. Independent acceptance of `9dfdf41` (2026-12-11): verdict RETURN FOR CORRECTION
Deployment passed. Function was returned for correction. GATE-R7 stays **DEVICE_VALIDATION_PENDING**. Each finding was reproduced against the code before it was fixed.

| ID | Root cause (confirmed in code) | Fix | Regression |
|---|---|---|---|
| F1 HIGH | `readiness.ts`: `cameraPosition` was missing from `required`; the extra check excluded only FAIL, so ADJUST (centre incomplete) reached READY, wrote `setupComplete` and was reused after a restart | `cameraPosition` is now required (PASS or UNVERIFIED only). `start()` routes a dual-mode profile with an incomplete centre to the camera step, never to the position step | `tests/unit/d04-acceptance.test.ts`: positive, negative (simulation) and loss-of-READY controls. e2e: the restart test in `screen-centred-setup.spec.ts` |
| F2 HIGH | (a) global 略過 only changed the step, and `tick()` kept feeding the centre/direction phases. (b) The scene was restored only by `confirmFold`. (c) After 方向正確 the direction check stayed alive, so a fold ▲ mapping change restarted the centre during the position step | `SetupController.cancelSession()` (stops the axis run, centre, direction and side sampling; restores the fold scene) runs on every skip. Session measurements are dropped whenever the step is not `camera`. `directionAnswer('correct')` ends the direction phase | 2 new e2e tests + the fold ▲ / 17 mm case in the LEFT flow |
| F3 HIGH | The scale check (`centreScale`) lived in memory only, so a restart under a new physical width kept the old correction | Persisted `CameraProfile.centreBasisWmm` (the physical model width when the centre was measured). Any difference > 0.5 mm invalidates the centre (rotation and mirror are kept). Same physical width under a different CSS width keeps it. A legacy profile without a basis is treated as stale | unit round-trip + e2e restart with 100.35 mm vs 110.93 mm |
| F4 | geometry UNVERIFIED (FULL_PANEL_CONFIRMED) blocked READY without an instruction, so the screen showed "…" | Explicit instruction (尺規 or 繼續展示 with the estimate). Any blocking check without text falls back to 「仲有項目未合格：撳「查看問題」睇詳情」. UNVERIFIED geometry still does NOT count as verified | unit |
| F5 | The toolbar 重新校準 only reopened the camera step and reused the old results | `SetupUI.recalibrate()` = the HUD path (`redoCamera`): the camera profiles are reset and 更改鏡頭位置 is shown | e2e |
| Sphere | Path control point at 0.06 H with radius 0.07 H, so the sphere bottom went ≈ 0.63 mm below the floor | Path moved to `scenes/depth-paths.ts` (low point at 0.09 H), plus a runtime floor guard | unit: 4 × 4001 samples of the whole closed curve, bottom ≥ 0 |

Consequence for existing installs: a centre correction saved by `7e65829`/`9dfdf41` has no width basis, so the centre (only) is measured once more.
