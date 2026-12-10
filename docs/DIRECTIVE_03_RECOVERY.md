# CORRECTIVE DIRECTIVE 03 — Reversed tracking, calibration reliability, spatial depth cues

Owner device test #2 (build `f09b3ea`, 2026-12-10): **GATE-R7 = FAIL (OWNER OBSERVATION) · PRODUCT_ACCEPTANCE = REJECTED.**
1. The automatic calibration appeared but was unreliable.
2. After the left/right calibration, viewing from the side felt like the parallax was REVERSED.
3. Removing the dot background removed almost all sense of space.
4. Still short of the reference video ("Pocket Hologram", Jacky).

All earlier evidence is kept. Nothing here overturns the Owner's FAIL; every result below is
CODED / TESTED (synthetic) only — **DEVICE_VALIDATION_PENDING** until the Owner re-tests.

Status words: CODED ≠ TESTED ≠ DEPLOYED ≠ LIVE_VERIFIED ≠ DEVICE_ACCEPTED.

---
## WP-AXIS-RECOVERY — confirmed defect and replacement

### Root cause (confirmed, reproduced)
The Directive 02 method compared the MEAN face position of two fixed 2.4 s phases. A normal human
reaction delay (1.6 s) plus a 0.8 s movement leaves most of the "left" phase at the start position
and most of the "right" phase at the LEFT position, so the phase means are ordered as if the
movement were reversed → wrong `mirrorX` with high confidence.
Permanent regression: `tests/unit/axis-regression.test.ts` (independent counterexample: expected
mirrorX = true, old method returns false, confidence > 0.7, reason "ok").
This is the most likely explanation for Owner observation 2 (a reversed mirror makes the world eye
move opposite to the head → the scene swings the wrong way). UNVERIFIED on the device.

### Replacement (`src/setup/axis-calibrator.ts`)
State machine CENTRE → LEFT → RETURN_1 → RIGHT → RETURN_2 → VALIDATE → DONE | FAILED.
- A phase completes only on detected MOVEMENT (≥ 0.06 frame widths from the baseline) followed by
  STILLNESS (spread ≤ 0.012 over ≥ 350 ms of CAMERA time). Timers only raise hints — never complete.
- One sample per camera frame (`frameTs` = capture timestamp); repeats from faster render ticks are
  dropped and counted (`duplicates`).
- No raw sign is assumed: LEFT and RIGHT endpoints are signed displacements; they must have
  opposite signs and comparable size (symmetry ≥ 0.3), else FAILED (incorrect direction input).
- Head turn without translation (inter-ocular distance shrinks, centre barely moves) → hint, no progress.
- VALIDATE is a NEW movement ("再向左移少少"), measured from where VALIDATE started, using samples
  that were not used to build the candidate mapping. It must move the candidate world eye X
  DOWN; otherwise FAILED and nothing is saved.
- Limit (review M-1): VALIDATE is independent in DATA, not in the user's understanding. A user who
  consistently confuses left and right in all three movements produces a self-consistent wrong
  mapping. The only guard for that case is the user-judged direction self-check below, which is
  why READY requires `directionConfirmed`.
- Rotation from facial geometry (eyes above mouth), ≥ 80 % agreement over the CENTRE phase.

Why the first version left 152 of 4800 matrix cases unfinished (fixed before release): stillness was
measured in FRAMES (8 frames = 133 ms at 60 Hz), so a slow 2 s movement looked "still" mid-motion,
and VALIDATE was measured from the original baseline instead of its own start.

### Regression matrix (`tests/unit/axis-calibrator.test.ts`)
Reaction delay {0, 250, 500, 750, 1000, 1250, 1500, 1600, 2000, 3000} ms × motion duration
{300, 500, 800, 1200, 2000} ms × camera rate {10, 15, 20, 25, 30, 60} Hz × rotation {0, 90, 180, 270}
× stream mirrored {T, F} × lens side {L, R} = **4800 cases, duplicate frames on: 4800 DONE, 0 wrong.**
Robustness: duplicate frames, stationary face (never completes, hint), yaw-only (never completes),
same direction twice (FAILED), wrong-way validation (FAILED, nothing saved), overshoot/partial
movement/face loss (correct), tiny movement (never completes).

## WP-DIRECTION-VALIDATION
### Sign convention (normative)
Viewer moves LEFT → world eye X decreases · RIGHT → X increases · UP → world eye Y increases.
(World: origin at the hinge corner, +X viewer's right, +Y up from the table, +Z toward the viewer.)

| Stage | Direction under test | Evidence |
|---|---|---|
| 1 user movement | physical motion along world X | simulated viewer (tests) |
| 2 raw camera image | selfie optics: viewer's right → image LEFT unless the stream is mirrored | `sign-chain.test.ts` image model (hand-written) |
| 3 camera space | rotation + mirror from the calibrator | same |
| 4 world space | off-centre lens mount, upper or lower panel | same; lens pose hand-derived |
| 5 screen projection | Kooima per plane | `reference-and-setup.test.ts` (2310 points) |
| 6 perceived object | Virtual Observer ground truth vs reconstruction | `virtual-observer.spec.ts` path test |

`tests/unit/sign-chain.test.ts`: 96 physical configurations (θ 105/120/135 × lens L/R × camera
half up/down × sensor rotation 0/90/180/270 × stream mirrored T/F). Calibration is driven by the
viewer's PHYSICAL motion; afterwards LEFT ⇒ X↓, RIGHT ⇒ X↑, UP ⇒ Y↑ and world-eye error ≤ 5 mm in
all 96. Mutation check: forcing the opposite mirror makes the test fail.
Note: an object in FRONT of a display (negative parallax) legitimately moves on the glass OPPOSITE
to the head; correctness is judged by physical rays and the Observer, never by "pixels follow the head".

### Direction self-check (consumer)
After calibration, a head-position indicator (the CALIBRATED world eye, not the object). The user
moves left/right; buttons 「方向正確」 (enabled only after the indicator was seen on both sides),
「方向相反」 and 「重新校準」. "Reversed" never flips a sign: it reruns the full calibration and
validation. Saved fields: `axisVersion` (= 2, `AXIS_CAL_VERSION`), `directionConfirmed`.
Any stored calibration with an older method version is invalidated on load; every other setting
(device, hinge, side, FOV, depth scale) is kept. READY requires `axis` = current version +
validated + direction confirmed.

## WP-REFERENCE-STAGE
Reference video frames were analysed on 2026-12-11 (see REFERENCE_VIDEO_ANALYSIS.md): white dots on
a black upper display and a dark-grey lower display, fixed to the physical surfaces (rows parallel
to the screen edges from every camera angle), pitch ≈ 4.8 mm; blue concentric rings around the feet.
SCENE 00 is now the **Reference Stage** (default): backdrops (WebGL points in world coordinates,
physically sized, depth-attenuated):

| Label | Mode | Content |
|---|---|---|
| 原片風格 | A surface | dots ON both physical surfaces; dark-grey lower floor (as in the reference) |
| 純黑 | D black | the Directive 02 control |
| 空間點陣 | B world | table-plane dots continuing BEHIND the upper display, back wall, sparse static dust |
| 混合點陣 (default) | C hybrid | fixed dots on the lower display + world dot wall at moderate depth behind the upper display, floor between, glow ring, reflection |

Hero: 「靜止角色」 (default; Seed-san VRM, VRM Public License 1.0; fixed pose `Static`; no dance,
no blink, no gaze or head follow, no auto-turn; a fixed 3/4 turn for unambiguous facing/occlusion),
「跳舞角色」, 「幾何驗證物件」 (P01–P04). Switching keeps object position, eye, calibration, hinge and
scale (asserted to 1 nm in `reference-stage.spec.ts`). The Geometry Lab stays developer-only.

## WP-READINESS-INTEGRITY (audit F-01 … F-07)
| ID | Finding | Fix | Test |
|---|---|---|---|
| F-01 | READY at 5 fps | `latency` REQUIRED: render ≥ 24 fps, tracking ≥ 10 Hz, MEASURED capture→render latency ≤ 150 ms (null = not measured = fail) | `readiness-integrity.test.ts` |
| F-02 | low light ADJUST could be READY | `lighting` REQUIRED | same |
| F-03 | camera identity UNAVAILABLE could be READY | `cameraIdentity` REQUIRED (PASS/UNVERIFIED only) | same |

Scope of F-03 (review M-5): in production UNAVAILABLE occurs only when no live camera exists, a
state F-04 already blocks. A live but UNIDENTIFIED camera stays UNVERIFIED and can still be READY,
because the axis calibration and direction check are per camera profile and validate whichever
camera is actually used. Identity is therefore a reporting item, not a geometric precondition.
This is a decision for the Owner to overrule (requiring a positively identified front camera would
block devices whose browsers do not expose camera labels).
| F-04 | skip / simulation showed "ready" | simulation never READY; the show-mode toast is a warning unless READY with a live camera | same + verify-live |
| F-05 | score 0.205 < GOOD_SCORE 0.30 READY | `position` REQUIRED: the combined 3-D score of the ACTUAL eye ≥ GOOD_SCORE (0.299 fails, 0.30 passes); instruction points toward the best eye | same |
| F-06 | live verification injected Duo/dual/side | verify-live taps through the consumer flow; asserts that a synthetic camera does NOT complete calibration | `scripts/verify-live.mjs` |
| F-07 | lens-to-fold 18 ± 25 mm | straight-line alignment step (▲/▼ within 0–45 mm, perceptual, optional) + provenance in the report (`USER_ALIGNED` vs `ESTIMATED`); reference video suggests ≈ 37 mm (INFERRED, inside the range) | e2e + report |

## Virtual Observer — same viewing path for every condition
Path Centre → Left (−10 cm) → Centre → Right (+10 cm) → Centre, 41 frames, θ = 115°, static
character. Faults: correct · deliberately reversed (mirror) · no tracking (fixed default eye) ·
camera offset 5 cm · backdrops black / reference / hybrid. Numbers: GENERATED
`docs/evidence/observer-d03/path-summary.json` (never hand-copied). Asserted: correct ≥ 0.95 on the
whole path for every backdrop; reversed / no-tracking / offset clearly lower at the path ends;
reversed tracking shifts the rendered object in OPPOSITE directions at L and R.
Videos: `compare-tracking.mp4` (2×2), `compare-backdrops.mp4`, one MP4 per condition.
The three backdrop rows are identical by construction (silhouettes are measured with backdrops
hidden); they show that switching backdrops does not move the object, nothing about depth (review M-6).
Colour panels are qualitative (the production image is tone-mapped, the ground-truth render target
is not); all metrics come from silhouettes.

## What is still NOT known
- Whether the Owner's reversed impression came from the mirror defect (likely), from the lens
  offset, or from binocular conflict. The diagnostics report now records the calibration method
  version, direction confirmation, reversals reported, calibrator confidence, travel and drift.
- Real camera mirroring / rotation on the iPhone Duo (the calibrator determines them; not assumed).
- The lens position (F-07) remains an estimate unless the alignment step is done.
- Two-eyed viewing cannot equal a one-camera recording (RC-09).

## Independent review #1 (fresh-context reviewer) — verdict ACCEPT WITH CONDITIONS
| Finding | Fix | Test |
|---|---|---|
| H-1 static hero left the SHARED character frozen in Dancer/Companion; also an inactive Reference Stage re-posed the character on every relayout | `ProofScene` only poses the character while active; `deactivate()` and the character scenes' `activate()` clear static mode | `reference-stage.spec.ts` "leaving the Reference Stage…" (failed before the fix) |
| H-2 manual mirror/rotation edit kept a confirmed axis calibration | `updateCamera`: any change of rotation / mirror / camera panel not written by the calibrator clears `axisCalibrated` + `directionConfirmed` | `readiness-integrity.test.ts` (fails with the fix removed) |
| M-1 VALIDATE cannot catch a consistently confused user | documented; direction self-check is the guard | — |
| M-2 off-centre start half-satisfied the direction check | movement measured from the eye position when the check starts | covered by the Directive 03 UI test |
| M-3 misleading hint in the return steps | return-specific hint with the restart option | — |
| M-4 camera switch mid-calibration mixed two cameras | run bound to the camera role at start (identity resolved first); a change aborts (nothing saved) | `ui-layout.spec.ts` "review M-4" (found a stale-default-role bug while being written) |
| M-5 F-03 scope | documented above (Owner may overrule) | — |
| M-6 backdrop rows identical by construction; `i % 1` tautology | documented; tautology removed | — |
| LOW latency is frame age at render time, LOW faceLost hint persistence | not changed (recorded) | — |

## Independent review #2 — verdict ACCEPT
H-1, H-2, M-2, M-3, M-4 verified fixed; no regressions found. LOW follow-up (`showingCharacter` true while
another scene owns the character) fixed in the same PR. GATE-R7 remains DEVICE_VALIDATION_PENDING.
