# Upgrade U2 — 光之舞台, and a finger anywhere below the crease (2026-12-24)

The Owner sent a public video (TechDroider, "iPhone Duo blows my mind"): a web page on a folded iPhone Duo with a figure in a
bright violet room, turned with a finger on the lower display. Offered on 2026-12-24 and answered with 「Go」: a new stage, dragging
anywhere on the lower half, our own characters. The figure in the video is copyrighted and is not used; no picture of the video is
stored here.

While the Owner's iPhone test is open, nothing in calibration, projection, tracking, filter or the calibration pictures changes.

## 1. What the video shows, and what it does not
| Observation | Label |
|---|---|
| Bright violet wall and floor, light along the crease, regular light dots, one white ring, round soft shadow | OBSERVED |
| The figure turns while a finger moves on the lower display | OBSERVED |
| Its page asks for "Fold 90° · Look down at 33°" and offers "Track eyes" | OBSERVED |
| Whether its eye tracking runs, or is accurate | UNVERIFIED |
| Filmed with one lens: says nothing about the depth two eyes see | INFERRED (physics) |

## 2. Changes
| ID | Change |
|---|---|
| U2-1 | New scene **光之舞台** (`src/world/light-stage.ts`), first card in the builder. The wall lies on the upper glass and the floor on the lower glass, so the room is right from every angle, for both eyes and with any calibration; only the character needs the viewer's position. One draw call, no texture, no download except the 76 KB card picture. It follows a live hinge in place |
| U2-2 | The character stands in one ring (always wholly on the lower glass) and a round soft shadow; the long cast shadow of the dot stage is not used here. Same light on the character as on every stage (D-079) |
| U2-3 | A one-finger drag that starts **below the crease** turns the character, on every stage (one upright screen: the lower half). Before, the finger had to start on the character. Only in the show and its builder; above the crease and during the calibration nothing changed. A short touch still shows / hides the controls |
| U2-4 | On one upright screen the same room stands behind the window, the floor runs on to the viewer |

The default stage stays 點陣舞台. A stored 光之舞台 falls back to 點陣舞台 in an older version.

## 3. Verification (local, Mac; nothing here was tested on a real iPhone)
| Check | Result |
|---|---|
| `tests/unit/u02-light-stage.test.ts` (failed before: no such modules) · whole unit suite | 8 / 8 · 765 / 765 |
| `tests/e2e/u2-light-stage.spec.ts`, Chromium and WebKit | 12 / 12 |
| Dot stage and the calibration pictures (lines, ground, sight) against the live version `e63060e`, both engines | every pixel identical. The character's foot shadow is left out for the dot stage: a picture taken before its first update differs, on either version |
| Texts on the bright stage, contrast measured on pixels (scene step, show) | readable (WCAG AA) |
| boot, u1, u2, d05, depth-refs, butterfly-garden, ui-layout, show-controls, d06-layout, both engines, GPU | 97 passed, 15 skipped |
| consumer-screens, d07-consumer, review-2026-12-22, Chromium, one worker, GPU | 56 passed, **2 failed** while other programs kept the Mac at a load of about 30: `W08 / W09 set-up on the inner display` (180 s limit) and `R28 … PWA reload` (6 camera frames in its window) |
| Those two again, final build, quiet machine, twice each | 4 / 4; `main` in the same minutes 4 / 4 with the same times (45 s, 49 s) |

`docs/evidence/u2/light-stage-simulated-views.jpg`: SIMULATED — screenshots laid on a folded model and seen from the eye position
the app was given. Not a photograph.

## 4. Not done, on purpose
- "No calibration, just hold it at the printed angle": the most interesting idea of the video, but it changes the set-up; after the
  Owner's quick-calibration test.

Statuses: CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED · CODE_REVIEW_PENDING · DEVICE_VALIDATION_PENDING · VISUAL_ACCEPTANCE_PENDING.
