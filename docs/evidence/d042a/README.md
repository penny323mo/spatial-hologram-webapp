# Directive 04.2A — WP-01 Butterfly Garden evidence (2026-12-11)

All recordings: headless Chromium, software GL, 626×860 @1x, **SIMULATED EYE** (scripted viewpoint, not
camera tracking). Not device performance. Status: CODED + TESTED; DEVICE_VALIDATION_PENDING.

| File | What it shows |
|---|---|
| `garden-fixed.mp4` | 24 s, fixed eye: 3 butterflies (monarch / morpho / swallowtail) cruising, gliding, landing |
| `garden-moving.mp4` | 24 s, eye sweeps ±80 mm (8 s period): relative parallax of posts / flowers / butterflies |
| `garden-tap.mp4` + `garden-tap.json` | three taps found by ray-casting the display like a finger; each consumed → butterfly flees |

## Measured (tests/e2e/butterfly-garden.spec.ts, duo-chromium; same assertions pass on duo-webkit)
- 90 s simulated flight, 3 insects: z range per insect from −1.35…−1.08 U (deep behind the fold, foldZ = −0.37 U)
  to +0.59…+0.80 U (over the lower display). Landings: 5–6 distinct perches each (flowers, post caps).
- Closest approach to the character axis while flying below head height: 0.219 / 0.274 / 0.226 U (body capsule 0.2 U).
- Ground shadow offset from the insect (horizontal): 0 (always directly below, on the terrace under it).
- Occlusion, same butterfly on the same line of sight: in front of the chest 9.0 % monarch-orange pixels;
  behind the chest 0 % (shared depth buffer).
- Tap → flee: height +0.19 U within 0.8 s; next landing on a different perch (`ref-rightBack`).
- Relayout ×4 with the garden on: geometry count growth ≤ 2 (scenery released).
- Switching the garden off releases everything it created: GPU geometry / texture counts return exactly
  to the pre-garden values (off → on → off, asserted equal).
- Render cost (software GL, relative only): draw calls 52 → 92, triangles 85 k → 101 k with the garden on.
  fps under SwiftShader is not meaningful for the phone; device fps / memory / latency are NOT measured yet.

## Unit (tests/unit/d042a-flight.test.ts, 8 tests)
Smooth (step ≤ max speed·dt, Δv ≤ max accel·dt), travels in depth, not periodic (no self-overlap for lags
2–12 s) and not synchronised (two insects mean distance > 0.2 U, different wingbeat), avoids obstacles,
stays in the volume, lands on a moving perch and follows it, flees and picks a new perch, deterministic.

## Known gaps (not hidden)
- Butterfly model is self-authored procedural geometry + painted textures (no licensed asset); no
  skeletal mesh, wings are rigid cambered plates (no flex).
- The fingertip perch is only offered when a hand is held out (> 0.26 U from the body axis); the static
  pose never offers it, so finger landings have not been observed in the static scene yet.
- No phone measurements (fps, memory, latency) yet.
