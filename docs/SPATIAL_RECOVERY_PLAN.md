# SPATIAL RECOVERY PLAN (Directive 02)

Branch `recovery/spatial-v2` from baseline tag `baseline-ce5764b` (commit ce5764bf). No history rewritten; v1 Owner FAIL retained.

| Gate | Scope | Status | Evidence |
|---|---|---|---|
| GATE-R0 Root cause | RC-01…RC-10 classified | TESTED | SPATIAL_ILLUSION_ROOT_CAUSE.md, `camera-mount.test.ts` (RC-01/02/05 reproductions) |
| GATE-R1 Device geometry | Duo model, bend, off-centre mount, 180° rotation | TESTED | DEVICE_PHYSICAL_MODEL.md, 39 ground-truth unit tests |
| GATE-R2 Projection maths | all previous tests + 2310 points (4320 plane comparisons) + 462 seam cases (11 angles) + bend-geometry seam + camera->world | TESTED | `reference-and-setup.test.ts`, `kooima.test.ts`, `hinge-fusion.test.ts` |
| GATE-R3 Renderer-model conformance ("physical reconstruction") | Virtual Observer: 88 correct cases incl. 8 lens-mount round-trips (not the full estimator pipeline) (IoU >= 0.95), 30 fault cases incl. pipeline / estimated-fold (all < 0.90), sensitivity sweep, binocular table, sweep video. All numbers in the GENERATED `docs/evidence/observer/SUMMARY.md` | TESTED (synthetic). Blind spot: cannot validate the physical model itself (Reviewer A H2) | `tests/e2e/virtual-observer.spec.ts` |
| GATE-R4 Automatic calibration | recognition, placement, derived hinge recommendation, axis auto-cal, side inference, guidance, readiness | TESTED (unit + e2e flow); camera-driven steps need a real face → DEVICE_VALIDATION_PENDING | `reference-and-setup.test.ts`, `ui-layout.spec.ts` |
| GATE-R5 Consumer UX | home + assistant in 繁中, no sliders outside Developer Mode | TESTED (e2e asserts zero range inputs in consumer flow) | `ui-layout.spec.ts` |
| GATE-R6 Production deployment | CI + Pages + live verification (every check a real assertion; EXPECT_SHA mandatory) | see state/CURRENT.md | `scripts/verify-live.mjs` |
| GATE-R7 Owner perceptual acceptance | PERCEPTUAL_ACCEPTANCE.md | **DEVICE_VALIDATION_PENDING** | — |

Execution order followed: P0 root cause → device model → off-centre camera → reconstruction → proof scene; P1 recognition → guidance → readiness; P2 consumer UI. Character/dance restoration (P2) kept as-is (Dancer/Companion still available), not part of acceptance until GATE-R7 passes. Native wrapper (P4): research retained, external install/signing paused.

## Known physical limits (not engineering gaps)
1. Binocular conflict (RC-09): reduced versus v1 but never zero with one image; values generated in `docs/evidence/geometry/RECOMMENDATION.json` (written by the unit test; never hand-copied).
2. Content cannot exceed the two physical displays (object 0.8 x upper display height; at 180 deg flat the head cannot be shown, recorded in the observer report).
3. Safari cannot read the hinge angle or the exact device model; one-tap confirmations remain.
4. Under-display camera FOV / Center Stage behaviour in Safari: unknown until measured on device.
