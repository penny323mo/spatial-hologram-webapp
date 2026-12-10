# SPATIAL RECOVERY PLAN (Directive 02)

Branch `recovery/spatial-v2` from baseline tag `baseline-ce5764b` (commit ce5764bf). No history rewritten; v1 Owner FAIL retained.

| Gate | Scope | Status | Evidence |
|---|---|---|---|
| GATE-R0 Root cause | RC-01…RC-10 classified | TESTED | SPATIAL_ILLUSION_ROOT_CAUSE.md, `camera-mount.test.ts` (RC-01/02/05 reproductions) |
| GATE-R1 Device geometry | Duo model, bend, off-centre mount, 180° rotation | TESTED | DEVICE_PHYSICAL_MODEL.md, 39 ground-truth unit tests |
| GATE-R2 Projection maths | all previous tests + 2310 independent ray-cast cases + 462 seam cases (11 angles) + camera→world | TESTED | `reference-and-setup.test.ts`, `kooima.test.ts`, `hinge-fusion.test.ts` |
| GATE-R3 Physical reconstruction | Virtual Observer: 80 correct cases (IoU ≥ 0.95, min 0.975), 24 fault cases (all < 0.90), binocular report, sweep video | TESTED (synthetic) | `tests/e2e/virtual-observer.spec.ts`, `docs/evidence/observer/` |
| GATE-R4 Automatic calibration | recognition, placement, derived hinge recommendation, axis auto-cal, side inference, guidance, readiness | TESTED (unit + e2e flow); camera-driven steps need a real face → DEVICE_VALIDATION_PENDING | `reference-and-setup.test.ts`, `ui-layout.spec.ts` |
| GATE-R5 Consumer UX | home + assistant in 繁中, no sliders outside Developer Mode | TESTED (e2e asserts zero range inputs in consumer flow) | `ui-layout.spec.ts` |
| GATE-R6 Production deployment | CI + Pages + live verification (22 real assertions, build SHA) | see state/CURRENT.md | `scripts/verify-live.mjs` |
| GATE-R7 Owner perceptual acceptance | PERCEPTUAL_ACCEPTANCE.md | **DEVICE_VALIDATION_PENDING** | — |

Execution order followed: P0 root cause → device model → off-centre camera → reconstruction → proof scene; P1 recognition → guidance → readiness; P2 consumer UI. Character/dance restoration (P2) kept as-is (Dancer/Companion still available), not part of acceptance until GATE-R7 passes. Native wrapper (P4): research retained, external install/signing paused.

## Known physical limits (not engineering gaps)
1. Binocular conflict (RC-09) — reduced 4.3×, never zero with one image.
2. Content cannot exceed the two physical displays (object height ≈ 0.95 × upper display).
3. Safari cannot read the hinge angle or the exact device model; one-tap confirmations remain.
4. Under-display camera FOV / Center Stage behaviour in Safari: unknown until measured on device.
