# Directive 04.2: Owner Device Feedback, Interactive Experience and Perceptual Depth Enhancement

Owner-tested baseline: `9dfdf41`. Engineering starts from HEAD `d4ee45a`. That HEAD contains the Directive 04.1 acceptance fixes F1–F5, which are LIVE_VERIFIED 29/29 (run 48726507569). Every 04.1 requirement, test and acceptance criterion is kept.

## 1. Owner device validation: recorded results (never overridden)

| Item | Owner result |
|---|---|
| NORMAL CALIBRATION FLOW | **OWNER PASS** |
| PERSPECTIVE STABILITY | **OWNER PASS** |
| STATIC SCENE PERCEPTUAL DEPTH | **OWNER FAIL**. Off-screen depth with both eyes on the static character: **0/100**. It reads as an image on a flat screen |
| POST-CALIBRATION UX | **OWNER FAIL**. No visible next step; no way to start a performance, switch character, motion or dance, or exit |
| DEPTH REFERENCE POSTS | **OWNER FAIL** (observation). The three posts and their caps look like flat graphics |
| DYNAMIC SCENE PERCEPTUAL DEPTH | **NOT TESTED** |

The static scene is no longer described as "awaiting first Owner test". The new build still needs a new Owner acceptance (GATE-R7).

## 2. Depth taxonomy (what this product can and cannot do)

| | Cue | Status |
|---|---|---|
| A | Geometrically correct off-axis projection on both panels | Engineering TESTED; Owner PASS (perspective) |
| B | Motion parallax from head tracking | Engineering TESTED; Owner PASS (stability) |
| C | Perceived volumetric depth: shading, specular highlights, occlusion, contact shadows, relative parallax between layers, animated depth-revealing motion | **Not achieved** (Owner 0/100). This directive's target |
| D | Binocular stereoscopic separation (a different image per eye) | **Impossible on this hardware**. A normal display sends the same image to both eyes. With both eyes open, the screen's flatness (vergence/accommodation on the glass plus zero disparity) actively contradicts A–C. **No claim of optical glasses-free 3D is made.** |

## 3. Root-cause analysis of the 0/100 static result

1. **The static character has no time-varying depth cue.** With the head still, a static single-view render is a flat picture. Binocular viewing of the flat glass (D = 0 disparity) then wins. Motion parallax (B) only helps while the head moves.
2. **There are few monocular volume cues.** The reference posts are 1.4 mm wide rods with 3.6 mm `MeshBasicMaterial` caps, so they have no shading, no highlight and no shadow. Unlit, they read as 2-D dots (`proof-scene.ts buildRefs`). The right-back cap lies about 3.7 mm from the upper plane, so it shows almost no relative parallax (model: +0.60 mm for an 80 mm head move).
3. **Little relative motion between layers.** There are few depth layers, and the character / dots / refs are not arranged to give clearly different parallax rates.
4. **The UX hides everything after calibration.** `main.ts` calls `onShow → ui.setHidden(true)`, which leaves a static image with no visible action. The dynamic content (dances, reactions) was reachable only through developer UI, so the Owner never saw the dynamic scene (DYNAMIC = NOT TESTED).

## 4. Requirements and traceability matrix

| Req | Description | Implementation | Verification |
|---|---|---|---|
| WP-01.1 | After calibration, show the idle character plus clear controls: 開始表演, 角色, 動作, 舞蹈, 場景, 暫停/繼續, 重新播放, 重新校準, 隱藏介面, 退出展示 | `ui/show-controls.ts`; `main.ts onShow` opens it (no auto-hide) | e2e `show-controls.spec.ts` |
| WP-01.2 | Immersive mode: hidden UI; a single tap on blank space restores it; a visible restore button ≥ 44×44 CSS px | `app-ui.ts` gestures + `.restore` CSS | e2e (bounding box, tap) |
| WP-01.3 | Exit: back to home; MediaStream tracks stopped; tracking and render loop stopped; calibration kept; re-entry creates no duplicate camera or rAF loop | `App.suspend/resume`, `TrackingManager.setMode('STATIC VIEW')` | e2e: track readyState `ended`, rAF counter, getUserMedia counter |
| WP-02.1 | Procedural motions in consumer UI: 待機呼吸, 揮手, 打招呼, 左右轉身, 踏前退後, 伸手, 舞蹈 ×3, 完整轉身舞蹈 | `procedural-motion.ts` (new motions); show-controls | unit (pose differs, finite) + e2e (real bones and pixels change) |
| WP-02.2 | Smooth transitions between motions | `Character` cross-fade (0.45 s) | unit (no bone jump > threshold per frame) |
| WP-02.3 | Tapping the character makes it react | `ProofScene.onTap` (ray vs character bounds) | e2e |
| WP-02.4 | Character choice: built-in, import VRM/GLB, back to built-in | show-controls 角色 panel | e2e |
| WP-02.5 | Foot contact (no penetration, no floating), sliding measured, arm clearance, shadows follow the animation | `Character` ground lock; blob shadows from foot bones | e2e on the real VRM (bones per motion over time) |
| WP-02.6 | Pausing the animation keeps head tracking | `App.togglePlay` | e2e (projection keeps changing) |
| WP-03 | Reference posts A (baseline) / B (lighting only) / C (volumetric: Ø2.8 mm rod, Ø6 mm sphere, rounded top, base, contact and cast shadow); material, size, base and shadow switchable independently; positions re-evaluated | `scenes/depth-refs.ts` + `ProofScene.setRefOptions` | unit (geometry parallax table); e2e pixel shading / highlight stats, shadow darkness, occlusion |
| WP-04 | Spatial dots: layered depths, sparse foreground, distance-dependent size / brightness / density, true occlusion by the character, surface dots follow live hinge changes | `ProofScene.buildDots`, `updateGeometry` | unit (relative-parallax layers); e2e (hinge change keeps the dots on the glass; occlusion) |
| WP-05 | Signature 3D Performance (≈ 26 s, replayable): idle → wave → turn → reach → sphere behind/side/in front of the arm → step, turn, dance → sphere to the stage → return | `scenes/performance.ts` timeline driving the character root (real translation and rotation) and the sphere | unit (timeline continuity, root never scaled, sphere passes behind and in front); e2e + video |
| WP-06 | Controlled tests A–D (static/dance × no dots/dots), E (dance + hybrid + volumetric refs), F (performance). Everything else fixed: same character, start pose, stage, lighting, reflection, shadows, refs, eye, scale, hinge | `PERCEPTUAL_TESTS` presets in `proof-scene.ts` | e2e: a state snapshot proves the invariants; videos with the same scripted eye trajectory |

## 5. Acceptance criteria (AC-D42-xx)

The engineering, visual-evidence, deployment and Owner-perception statuses are recorded separately in `ACCEPTANCE_CRITERIA.md`.

- **AC-D42-01** After calibration (or 繼續展示) the show controls are visible; no state leaves only a static picture without a visible control.
- **AC-D42-02** Every consumer control works without developer mode, and every touch target is ≥ 44×44 CSS px.
- **AC-D42-03** Exit stops every MediaStream track, stops tracking and the render loop, keeps the calibration; re-entry has exactly one rAF loop and at most one live stream.
- **AC-D42-04** Every new motion changes the real VRM bones and the rendered pixels. Transitions have no single-frame bone jump > 0.35 rad.
- **AC-D42-05** Feet: lowest foot bone within −1 … +4 mm of the stage over each motion. Planted motions slide < 6 mm. The hands stay outside the torso core (≥ 25 mm from the spine axis).
  - *Proposed restatement — PENDING ratification by the directive author / Owner (raised 2026-12-11 during implementation; the original clause above stays authoritative and is not claimed as passed):* the first draft said "≥ 25 mm from the spine axis" without a scale. On the stage the whole character is U ≈ 59 mm tall, so 25 mm (0.42 U) would forbid a relaxed arm hanging at the side (≈ 0.1 U). Proposal: state it in character units, **hands ≥ 0.08 U from the chest axis** (horizontal), i.e. ≈ 13 cm on a 1.6 m human, ≈ 4.7 mm on the stage. Independent review noted that 0.08 U sits just below the measured minimum (0.081 U), that the wrist bone is measured rather than the hand mesh, and that a human half-chest is ≈ 15–17 cm. An independently derived torso-capsule distance would be the stronger criterion. The foot criteria are on-stage millimetres as written, and the sliding check is applied stricter than written (planted < 0.03 U ≈ 1.8 mm instead of 6 mm).
- **AC-D42-06** Pause: the character's pose is frozen while the projection still follows the eye.
- **AC-D42-07** Ref styles: A sphere luminance spread < 3 (flat); B/C spread > 40 with a highlight; C contact shadow darker than with shadows off; A/B/C differ only in the switched property.
- **AC-D42-08** Dots: at least three depth layers with distinct relative parallax; surface dots stay on the glass after a hinge change (≤ 0.5 mm).
- **AC-D42-09** Performance is 20–30 s and replays identically from t = 0. The character root really translates and rotates (scale constant). The sphere is occluded behind the character and drawn in front of the arm at the scripted phases.
- **AC-D42-10** Presets A–F: invariant snapshot identical except the declared variable.
- **AC-D42-11** No regression: all earlier tests pass; FPS, tracking Hz and latency are recorded under the performance (CI numbers are software-GL and not device numbers).
- **AC-D42-12** Owner: binocular acceptance of the new build: volume, front/back, contact, off-screen depth, stability, naturalness for A–F. **DEVICE_VALIDATION_PENDING**, Owner only.

## 6. Test plan

- Unit: `tests/unit/d042-motion.test.ts`, `d042-refs-geometry.test.ts`, `d042-performance.test.ts`.
- e2e: `tests/e2e/show-controls.spec.ts`, `character-motion.spec.ts`, `depth-refs.spec.ts`, `perceptual-tests.spec.ts`.
- Evidence (opt-in, `EVIDENCE=1`): `tests/e2e/d042-evidence.spec.ts` records the comparison images and videos into `docs/evidence/d042/`. The A–D comparison videos use one scripted eye trajectory (simulated eye, labelled as simulation, never shown as real tracking).
- Engines and projects: duo-chromium, duo-webkit, iphone-webkit, desktop-chromium. Offline and PWA tests are kept.
- Independent review: a fresh-context reviewer before merge.

## 7. Known hardware limits and unverified items

- No binocular disparity (D) is possible on this display. Off-screen depth with both eyes open depends on cues A–C overriding the flat-screen cue. Whether that is enough is a perceptual question only the Owner can answer.
- No second licensed built-in character is bundled (only Seed-san, VRM Public License 1.0). Imported VRM/GLB files stay on the device.
- CI performance numbers come from software rendering, not the iPhone Duo.
