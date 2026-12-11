# Directive 04.2A — Living Miniature World (SDD)

Extends Directive 04.2. All earlier fixes, the projection architecture, the calibration and every acceptance criterion stay in force. Status columns are kept separate: physical projection correct ≠ engineering tests pass ≠ animation complete ≠ Owner perceives depth.

## 1. Owner observations added with this directive (2026-12-11)

| # | Observation (Owner, real device) | Status |
|---|---|---|
| O-1 | The image join at the fold crease looks clearly broken ("斷層"), which looks strange | CODED + TESTED (WP-00 crease-line step, commit ba790f9) — DEVICE_VALIDATION_PENDING |
| O-2 | Once the dots on the two screens join up, they read as ONE flat plane; no depth at all | CODED + TESTED (WP-00b, commit ba790f9) — DEVICE_VALIDATION_PENDING |

### O-1 root cause (code evidence)
1. **The fold position on the screen is never measured in the consumer flow.** Safari on the Duo exposes no viewport-segments API, so `layout.ts` uses `foldY = estimatedFoldY ?? H/2`. The consumer step 「摺位對齊」 stores `cameraFoldAligned` and its ▲▼ buttons nudge `cameraFromFoldMm` (the camera's distance from the fold) — it never measures where the crease is on the screen, and a crease-position error can be wrongly "absorbed" into the camera offset there. (Correction 2026-12-11: an earlier version of this paragraph said the step only stores a boolean.) The only way to set `foldYCss` is the developer calibration panel (drag the magenta line). If the real crease is not exactly at the CSS mid-height (status bar / home-indicator insets, PWA vs Safari viewport, panel not split 50/50), the pixels of one display are drawn with the other display's projection. That makes a step at the crease.
2. **The bend radius is an estimate** (`DUO_MODEL.bendRadiusMm = 2 ± 1.5`, ESTIMATED). The pixels on the arc are drawn as a continuation of each plane. A wrong radius shifts both planes by up to ~0.6 mm at the crease.
3. **Eye-position error shows up first at the crease.** Points on the glass are view-independent, but anything off the glass is reprojected separately onto two planes with different normals. An eye-distance error (monocular depth estimate) makes the two halves of the same object disagree. The kink is largest right at the crease.
4. **The physical crease itself** (reflection and viewing-angle colour shift of the flexible panel) is a hardware cue that no software can remove. It can only be reduced by not placing high-contrast regular patterns across the crease.

### O-1 design — WP-00 「摺位接縫校準」 (no engineering parameters asked of the user)
- **Step 1 — physical crease line:** a bright horizontal line that the user drags with a finger until it sits in the crease they can see and feel. Stored: `foldYCss` (consumer, persisted, versioned). The step is a physical alignment, not a number.
- **Step 2 — straightness choice:** a tall virtual rod and a vertical line pattern crossing the fold, rendered with three candidate bend radii (for example 1 / 2 / 3.5 mm), each shown in turn. The user taps 「最直」 on the one that looks straight, or 「分唔到」. Stored: `bendRadiusMm` only if a choice was made; otherwise the model value stays. **Status: DEFERRED (not in the consumer flow yet; flagged by the PR #7 review). The bend radius stays the ESTIMATED model value 2 ± 1.5 mm until this step ships.**
- **Validation:** unit tests prove that a wrong `foldYCss` / radius produces a measurable discontinuity in a Virtual Observer image at the crease, and that the calibrated values remove it. An Observer fault case "fold-y offset 3 mm" is added.
- **Diagnostics:** the report shows `foldSource` (estimated / user-aligned / segments).

### O-2 root cause (measured, `docs/evidence/d042/perceptual-stats.json`)
- The densest world layer, `world-floor`, is at y = 0. That is exactly ON the lower glass (measured relative parallax 0.00 mm). So the dominant dot layer *is* the physical screen.
- The regular grid continues seamlessly across the crease. A uniform grid that lines up with both screens is a strong flatness cue: the visual system reads the texture gradient as the surface of the device.
- The 'surface' backdrop is ON the glass by definition. It is a glass reference, not a depth cue.

### O-2 design — WP-00b depth-first environment
- No dense layer coplanar with either glass. The stage keeps a small platform at glass level for the feet. Around it the world floor sinks behind the lower glass (a "valley"), with a visible edge and contact shadows.
- The upper-screen background is pushed well behind the upper glass (≥ 25 mm), plus a mid layer and sparse foreground particles (fireflies / dust) in front of the glass.
- Jittered (blue-noise) placement instead of regular grids; no pattern aligned with the crease.
- Natural miniature environment (grass, stones, flowers) as the default for the Living World scenes. The dot backdrops stay selectable for the WP-08 comparisons.
- Acceptance: ≥ 4 layers, none within 3 mm of either glass except the stage platform; measured relative parallax spread ≥ 8 mm for a 40 mm head move.

## 2. Asset feasibility (WP-07) — first pass, links recorded, nothing downloaded yet

| Need | Candidate | Licence (to verify on the source page before use) | Content (as listed) | Gap |
|---|---|---|---|---|
| Butterfly | Self-authored: segmented body + 4 independent wing meshes (outline geometry, painted wing texture, vein normal detail), wing hinge bones | own work, MIT/CC0 in repo | flap, glide, hover, land via procedural controller | none for licence; quality judged by evidence video |
| Butterfly (alt.) | OpenGameArt "Butterfly (animated)" | CC0 (listed) | rigged, animated, diffuse texture, zip 376 KB, format unknown | format/quality unverified |
| Dog | Quaternius animated animal packs (OpenGameArt / itch.io) | CC0 (listed) | Idle / Walk / Run / Jump / Death (listed; one comment reports fewer) | no Sit, Lie, Sniff, Tail-wag clips → procedural layers on the rig; FBX → glTF conversion |
| Dog / Cat (alt.) | Kenney Cube Pets | CC0 | GLTF, idle/walk | cube style: below the quality bar for formal delivery |
| Quadruped reference | Khronos glTF Sample Assets "Fox" | mesh CC0 + rig/animation CC-BY 4.0 (attribution) | Survey / Walk / Run | fox, not dog/cat |
| Cat | Quaternius pack cat; drummyfish "Simple Cat" (CC0) | CC0 (listed) | basic clips | **no lick / paw-lick / face-wash / stretch / ear clips found under CC0/CC-BY** |

Conclusion: CC0 quadrupeds exist at stylised low-poly quality. **No CC0/CC-BY cat with grooming (lick, paw, face-wash) was found.** Feasible plan: rigged CC0 base mesh + procedural/authored clips (grooming, sit, lie, sniff, tail and ear layers) driven by our own animation code, with bone-collision checks (tongue/paw to face distance, no limb interpenetration). If the evaluated meshes fall below the quality bar, that is reported as a gap. Primitive-built animals are never delivered as final.

Every adopted asset gets a row in `docs/ASSETS.md`: source URL, author, licence text, skeleton (bone list), clip list, triangle count, texture sizes, file size, and changes made.

## 3. Technical design

- **One world:** all actors live in the proof scene's stage frame. They share one light rig, one shadow map, one depth buffer and the world scale (U = character height). There are no separate render passes per actor, so occlusion is always real depth.
- **Actor framework** `src/world/`: an `Actor` interface (`update(dt, world)`, `bounds`, `onTap`) and a `World` (actors, colliders, ground height field, tap raycast to world coordinates). Flight paths: smooth random curves (Catmull-Rom through goal points from a seeded noise field, curvature- and speed-limited, banking from lateral acceleration). Every butterfly gets its own seed and phase, so no synchronisation and no circles.
- **Locomotion (quadrupeds):** root motion derived from foot-plant phases (gait cycle per leg, diagonal pairs for trot). Feet are locked on the ground during stance (IK on the leg chain), with root acceleration and turn-rate limits. Tested: foot slide < 0.03 U during stance, foot height ≥ −1 mm, root speed consistent with stride length × cadence (no "sliding model").
- **Physics (WP-04):** a small deterministic rigid-body integrator for spheres (gravity, restitution, rolling friction, ground and capsule colliders, sleep). Fixed time step 1/120 s; deterministic for replay.
- **Performance budget (to be measured on the device):** ≤ 60k triangles per scene, ≤ 4 skinned meshes, shadow map ≤ 1024², adaptive quality hooks retained. Resources are released on scene exit (geometry/texture dispose verified by `renderer.info` counts).

## 4. Acceptance matrix (engineering / visual evidence / Owner kept separate)

| ID | Criterion | Engineering proof |
|---|---|---|
| AC-A-00 | Consumer fold-seam calibration; a wrong fold-y / radius detectably breaks the crease in the Observer, the calibrated one does not | unit + Observer fault case + e2e flow |
| AC-A-00b | No dense layer within 3 mm of either glass except the stage platform; ≥ 4 layers; parallax spread ≥ 8 mm | geometry test |
| AC-A-01 | Butterfly: independent wing animation; flap/glide/hover/turn/land; non-periodic smooth 3-D path back→front crossing both displays; avoids posts and character (min clearance); real occlusion; dynamic shadow; tap → flee → new landing site; N butterflies desynchronised | unit (path continuity, curvature, clearance, no periodicity), e2e pixels (occlusion, shadow), video fixed + moving viewpoint |
| AC-A-02 | Dog: listed clips; real root motion from gait; no foot sliding / ground penetration; tap ground → runs to that world point; tap dog → reaction; ball chase | unit + e2e bones/pixels + video |
| AC-A-03 | Cat: listed behaviours incl. grooming with head/neck/forelimb/spine coordination; no interpenetration (bone distance checks); tracks butterfly; swat | unit + e2e + video |
| AC-A-04 | Objects: gravity, collision, restitution, friction, rest; occlusion, lighting, contact + cast shadow | unit physics + e2e pixels |
| AC-A-05 | Living World demo 30–45 s, replayable, deterministic, 10 beats, no interpenetration between actors | unit timeline + clearance + video |
| AC-A-06 | Scene selection 01–09 with thumbnails, start / pause / replay / free interaction / exit | e2e |
| AC-A-07 | Asset ledger complete; no unlicensed asset | review of `ASSETS.md` |
| AC-A-08 | Comparison matrix A–F × 5 backgrounds × 8 ratings prepared for the Owner | guide + presets e2e |
| AC-A-09 | Device performance, memory, tracking latency, fps, resource release recorded | on-device diagnostics export; CI numbers labelled software GL |
| AC-A-10 | Owner perception | **DEVICE_VALIDATION_PENDING** — Owner only |

## 5. Delivery order
1. Finish and deploy Directive 04.2 (independent review in progress).
2. WP-00 fold-seam calibration + WP-00b depth-first environment. These address the two new Owner observations and affect every scene.
3. WP-01 Butterfly Garden to full quality (the priority scene that validates the dynamic-depth direction) + videos at a fixed and a moving viewpoint. Then an Owner checkpoint.
4. WP-04 objects/physics → WP-02 dog → WP-03 cat (asset evaluation first) → WP-05 demo → WP-06 scene menu → WP-08 matrix.

## 6. Known limits
- No binocular disparity on a single display (D). The goal is the strongest monocular + motion-parallax depth, not optical 3-D.
- The physical crease reflection cannot be removed in software.
- Grooming animations must be authored; no licensed ready-made clip was found.
