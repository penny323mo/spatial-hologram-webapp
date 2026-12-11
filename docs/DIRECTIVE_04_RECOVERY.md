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
