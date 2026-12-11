# Directive 05 — Visual Experience Upgrade (scope-corrected) — SDD

Supersedes the earlier, over-extended Directive 05 plan. Web App / PWA architecture unchanged; dual-plane
projection, head tracking and calibration unchanged. Success = ONE high-quality scene (湖畔花火).
Out of scope (backlog): App Store, native iOS, Metal / RealityKit / Unity / Godot, monetisation, asset
platform, mass scene production, forest / river / sea / clouds / waterfall scenes, butterfly-garden art pass,
puppy, cat, character–animal interaction. Existing features stay.

Owner device feedback (2026-12-11): calibration basically satisfactory; perspective / head tracking good;
one-eye viewing gives a depth illusion; ≈ 70 % of the expectation; gaps = character, scene, art, interaction.
GATE-R7 stays DEVICE_VALIDATION_PENDING; final art quality, depth and appeal are judged by the Owner on device.

## Order
1. Open fixes + deployment verification — **done**: `b642b2e` LIVE_VERIFIED (37/37).
2. Phase 05.1 basic experience.
3. Phase 05.2 flagship 湖畔花火.

## Phase 05.1 — basic experience

| ID | Requirement | Acceptance (automated unless marked Owner) |
|---|---|---|
| U1 | Flow: calibration done → home → 開始 → choose scene → choose character + motion → settings → 開始預覽 | e2e walks the flow by taps; a valid calibration is reused (no re-calibration asked) |
| U2 | Show controls in the lowest band of the lower display; panels never cover the character or its feet | e2e: projected character bbox (head → feet, every motion) ∩ every control / panel rect = ∅ on duo viewports |
| U3 | Hide UI, back, pause, replay | e2e per control |
| C1 | 2–3 refined Japanese VRM characters, licence verified, redistributable | `docs/ASSETS.md` ledger (source, author, licence from the file's own meta, faces, textures) |
| C2 | Faces the viewer by default; eye contact; blink; breathing; smile; head follows the viewer | e2e: rest yaw toward the viewer; lookAt target = eye; blink / breath vary over time; head yaw follows a moved eye |
| C3 | Motions and dances kept | existing motion e2e on every character |
| S1 | Show mode hides the three thin posts, coloured spheres and artificial dots by default; engineering (developer) mode keeps them | e2e both modes |
| S2 | Natural depth cues instead: flowers, grass, stones, a stone lantern, branches — real 3-D, at several depths | e2e: objects at ≥ 3 depths incl. behind the fold; none lying on the glass except grounded objects |

Character assets (verified 2026-12-11 by reading the license meta inside each file): Seed-san (VRM 1.0,
VRM Public License 1.0, redistribution allowed, credit required — existing D-008) and the VRoid Studio
CC0 sample models (VRM 0.x, `licenseName: CC0`): Sendagaya Shino, Sendagaya Shibu, Sakurada Fumiriya,
Victoria Rubin, Vita, Vivi. AvatarSample_A/B/C ("Other", conditions page not readable) are not used.
Engineering found while evaluating them (fixed): VRM 0.x normalized x / z axes are mirrored; spring-bone
forces and MToon world outlines are absolute metres and must scale with the miniature character.
Gap: no CC0 / redistributable **yukata** VRM was found. Proposal for 05.2: the Owner creates one in VRoid
Studio (free; the Owner owns the export) — otherwise the 05.2 character is a non-yukata CC0 model (listed
as a gap, not hidden).

## Built-in character library (Owner requirement: no manual asset handling)
Search, licence check, download, conversion, optimisation, integration and tests are done by the agent;
the Owner only opens the app and picks. Picker: 開始 → 場景 → **角色**（real-render thumbnails, name, kind,
one tap = load + use; download progress on first use) → 設定 → 開始預覽. Import stays as an extra option.

| ID | Requirement | Acceptance |
|---|---|---|
| L1 | ≥ 5 built-in characters incl. Seed-san, a fresh Japanese girl, a twin-tail idol, a fantasy character | 6 shipped (`docs/ASSETS.md`): Seed-san, Mint (teal twin-tail idol, recoloured sample), 千駄ヶ谷 篠, Vivi, Vita, 渋（暗夜） |
| L2 | Licence verified per file, redistributable; no purchase, no login, no bypass | ledger lists embedded meta + terms; Hatsune Miku models rejected (login / redistribution prohibited or not granted) |
| L3 | Default ships with the app; others on demand with progress; cached; offline afterwards; remembered; no needless re-download on app update | e2e: progress < 1 seen then ready; reload → last choice loads; SW: `spatial-characters-v1` outside the versioned precache |
| L4 | One model in memory; switching releases GPU resources | e2e: GPU geometry / texture counts return exactly after A → B → A |
| L5 | Model quality: orientation (VRM 0.x / 1.0), bones, height, textures ≤ 1024 px, hair physics, expressions / eyes, motion retarget, feet on ground | `tools/prep-characters.mjs`; axis + physics scaling in `Character`; renders per character in `docs/evidence/d05/` |
| L6 | Per-character renders, size, triangles, materials, textures, performance comparison | `docs/evidence/d05/characters.json`, `characters-perf.json`, `characters.mp4` |

## Character orientation & touch rotation
State kept separate: model correction (VRM 0.x turned at load) · user yaw (`ProofScene.userYaw`, persists
through relayout, motion change, pause, quality change) · animation yaw (performance) · head follow and eye
follow (`Character`, target = the calibrated eye's world position, never the physical camera) · viewer
position · projection. Presentation: holder yaw = user yaw + (performance yaw − rest yaw) — a performance
starts and ends at the user's angle. Engineering mode / controlled tests keep the fixed 3/4 reference angle.
Default: facing the calibrated centre viewing position (character on the centreline → yaw 0). Gestures on
the stage canvas: idle → pressed → dragging (> 12 px, started on the character) → released; tap, double tap,
second finger, pointercancel and lost capture are distinct; a drag never greets, never hides the UI, never
counts toward a double tap; UI controls never reach the canvas; one canvas spans both displays (drag crosses
the fold). 360 px of horizontal drag = one turn. 方向 strip: 面向我 / 正面 / 左側 / 右側 / 背面 (eased, shortest way).
Eye contact: eyes at once, head / neck with a 0.22 s lag; follow fades between 57° and 92° off-axis (turned
away → no over-the-shoulder twist, gaze forward).
Requirement ID for this section: **O1** (AC-01 … AC-10 below).

## Owner feedback 2026-12-11 / supplementary review — requirements
Status vocabulary (Owner rapid-iteration policy): SPECIFIED · IMPLEMENTED · TARGETED_TESTED · PREVIEW_DEPLOYED ·
FULL_REGRESSION_PASSED · LIVE_VERIFIED · OWNER_ACCEPTED. Risk level decides the verification depth (L1 look /
L2 interaction / L3 geometry).

| ID | Risk | Requirement | Acceptance | Modules · verification |
|---|---|---|---|---|
| W1 | L2 | 一直望住我 switch (show 方向 strip + 設定 step; remembered in `spatial-hologram.watch-viewer`). On: the body keeps turning to face the tracked eye (0.45 s easing) so eyes and head always look at the viewer; a drag or a fixed direction switches it off. Off: the user angle stays | switch on → viewer moves → character turns to the eye; drag → off; reload → remembered | `proof-scene.ts`, `show-controls.ts`, `setup-ui.ts` · e2e `d05-experience` |
| S3 | L1 | Upper and lower meadow read as ONE meadow: no colour step at the fold; natural shading, cast shadows and relief kept (not identical RGB) | e2e `meadow: same colour just above and just below the fold`: median step over ≥ 16 fold segments, each channel ≤ 14 / 255, R/G ≤ 0.08; no black blades; screenshot | `garden.ts`, `proof-scene.ts` (lights) · e2e + `tools/meadow-diagnostic.mjs` |
| S4 | L2 | Calibration steps (centre target) and the `?hero=geometry` validation stage show no decor | existing screen-centred-setup and virtual-observer e2e pass unchanged | `proof-scene.ts`, `app.ts` |
| V1 | L3 | Virtual Observer validates BOTH the clean geometry stage and the actual decorated consumer stage (character + meadow + lanterns + branch); decor = depth-writing black occluders in both passes; thresholds unchanged (IoU ≥ 0.95, outside ≤ 0.5 %, every injected fault IoU < 0.90) | `virtual-observer.spec.ts` (4 tests: reconstruction + faults × 2 stages) | `verify/virtual-observer.ts` |
| V2 | L2 | Butterfly occlusion: original absolute limits plus differential measurement; a NEGATIVE CONTROL (butterfly drawn through the character) must be detected | `butterfly-garden.spec.ts` occlusion | test only |
| T1a | L2 | No redundant rebuild / shader recompile: an adaptive-quality step changes only the drawing-buffer resolution and shadow switch (no scene relayout); `Garden.relayout` with an unchanged frame is a no-op; decor materials persist across rebuilds (a hinge-angle relayout rebuilds geometry only) | show stage, 15 s, quality stepping 6 → 0: meadow rebuilds 0 (was 5), shader recompiles 2 (was 9); mean ms/frame 117.4 → 104.5 (chromium SW GL, relative) | `app.ts`, `world/garden.ts` · **IMPLEMENTED · TARGETED_TESTED** (`f77387b`); device heat effect DEVICE_VALIDATION_PENDING |
| T1 | — | Remaining thermal / power items: mobile FPS cap · face-tracking rate · effective `ProofScene.setQuality()` · shadow resolution tiers · idle (paused) rendering · actual phone heat (device) | SPECIFIED — device measurement + per-item AC before implementation | OPEN (P0) |
| G1 | — | CI risk-based testing (revised): changed-file selection; Full Regression only as manual release acceptance | `docs/TEST_PLAN.md` § G1 (PR #11 `66318a3`, revised PR #12 `8d004b4`) | IMPLEMENTED |

S3 root causes (measured): (1) view-dependent shading — Standard (specular) materials gave the back meadow,
seen at a grazing angle against the back key light, a pale sheen the lower display never shows; (2) per-face
blade normals with double-sided rendering — back-lit sides read black from above; (3) the cyan character rim
light and the lantern point lights pooled on one terrace only; (4) a 0.42 U bare patch read as a flat floor.
Fix: Lambert (diffuse only) floor and grass, blades two-sided with the ground's normal, one floor palette, rim
light off on the meadow (character front lit by the frontal DIRECTIONAL fill instead), lantern glow by its
emissive window only, bare patch 0.2 U. Diagnostic before (b642b2e) fold ΔE 11.3 → after 0.4
(`docs/evidence/d05/meadow/`).

| AC | Test (`tests/e2e/d05-experience.spec.ts`) |
|---|---|
| AC-01 faces the viewer | default user / holder yaw 0 in the show |
| AC-02 360° one finger | 360 px drag → ≥ 2π − 0.25 |
| AC-03 kept on release | unchanged 600 ms later |
| AC-04 paused | drag while paused turns; show clock unchanged |
| AC-05 world untouched | stage / garden matrices, display planes, eye equal before / after; drag across the fold |
| AC-06 tracking / projection | same planes and eye; loop count unchanged |
| AC-07 rotation vs eye contact | follow weight > 0.9 front, < 0.05 back (eyes off), back to > 0.9 |
| AC-08 no mis-triggers | drag: no greeting, UI not hidden, gesture idle; tap still greets; empty-stage drag no turn; multi-touch / cancel no tap |
| AC-09 imported VRM | imported file turns; engineering mode keeps −0.35 rad and ignores drags |
| AC-10 no extra loop / inference | `loopStarts` unchanged; no new timers |

## Phase 05.2 — 湖畔花火 (plan; detailed design before implementation)
Japanese summer night: wooden lakeside viewing deck (foreground, lower display), railing and lanterns,
trees with falling petals (mid-ground), animated lake with fireworks reflections, far-shore buildings,
mountains and stars (background, behind the upper display). Two modes: scenery only; character watching
(looks up, turns back, smiles, waves). Every layer has real world coordinates → correct parallax and mutual
occlusion; moving the head reveals what the railing / trees hid. Rejected: Lego look, crude low poly, block
buildings, cheap particles, untextured primitives, flat images as environment.
Asset strategy: CC0 PBR textures / HDRI-free night lighting authored in code; procedural geometry only where it
can reach the quality bar (water, fireworks, petals, stars, terrain silhouettes); any modelled prop that cannot
be authored to that bar is listed as an asset gap with candidates and licences.

## Evidence per phase
Rendered screenshots; fixed-viewpoint and moving-viewpoint videos (SIMULATED EYE, labelled); test + regression
results; performance (software GL relative only, device numbers marked 未確認 until measured); deployment and
live verification record; open issues.

## T1 — Thermal & Performance (SPECIFIED, Owner 2026-12-12; next P0 — 湖畔花火 and new heavy scenes deferred)
Baseline (measured, `tests/e2e/perf-probe.spec.ts`, show stage 108.7k triangles · 74 draw calls): meadow decor ≈ ½ and character ≈ ½ of the frame on software GL; rAF uncapped (ProMotion 120 Hz possible); tracking 30 Hz (20 Hz at level 0); `ProofScene.setQuality()` empty → quality levels change only pixel ratio + shadow-map on/off; shadow map 2048 fixed; paused show still renders every frame. T1a (no rebuild / recompile per quality step) IMPLEMENTED.
Rule for every item: projection geometry, tracking accuracy and calibration are never degraded; Virtual Observer limits unchanged. Verification level L2 (targeted e2e + perf probe before / after); device items are Owner-measured.

| ID | Requirement | Acceptance (automated unless marked Owner) |
|---|---|---|
| T1-1 | Mobile FPS cap: render loop capped at 60 fps (30 fps in low-power / sustained-heat mode); never above display refresh | probe: ≤ 61 rendered frames / s at 120 Hz rAF; 30 fps mode ≤ 31; parallax update ≥ capped rate |
| T1-2 | Face-tracking rate: 30 Hz while the face moves, 15 Hz when the eye is still > 2 s, 5 Hz search when no face; back to 30 Hz within 1 detection | unit + e2e: rate transitions; eye-to-render latency not worse than today at 30 Hz |
| T1-3 | Effective adaptive quality: every ladder level also sets show-stage load (grass count, decor detail, shadow tier, character shadow) via `ProofScene.setQuality()` | probe at levels 7 / 4 / 1: frame cost strictly decreasing; level 1 ≤ 50 % of level 7 |
| T1-4 | Grass / geometry LOD: 2800 / 1400 / 700 blades by tier, back-meadow blades thinned first; flowers / lantern / branch keep silhouettes | meadow fold test unchanged (ΔE limits); meadow diagnostic screenshots per tier; Owner look |
| T1-5 | Shadow tiers: 2048 → 1024 → 512 → blob, character contact shadow always present | depth-refs contact-shadow test per tier; occlusion tests unchanged |
| T1-6 | Paused / idle rendering: paused or unchanged eye + no animation → render only on change (eye moved, hinge, UI); idle show (no face 30 s) → 15 fps | probe: 0 renders / s when paused and still; resumes ≤ 1 frame after an eye change |
| T1-7 | Background suspension: hidden page / home screen / sheet over the stage → rAF stopped, camera track stopped, tracking timer stopped; resume restores in < 1 s | e2e: no frames / no tracking ticks while hidden; camera released |
| T1-8 | Device heat and sustained stability: 20 min continuous show on the iPhone Duo | **Owner**: touch temperature vs. before, battery % per 20 min, no throttling stutter, no reload / crash; app-side frame-time log (median / p95) exported in the diagnostic report |

Delivery order: T1-1 · T1-6 · T1-7 (largest heat win, no visual change) → T1-3 · T1-4 · T1-5 (quality tiers) → T1-2 → T1-8 Owner run.
