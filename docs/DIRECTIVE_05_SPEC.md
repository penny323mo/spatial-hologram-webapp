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

## T1 — Thermal & Performance (revised 2026-12-12 per Owner SDD review; implementation APPROVED; 湖畔花火 / heavy scenes deferred)
Owner device report: the phone gets seriously hot. Baseline (measured, `tests/e2e/perf-probe.spec.ts`, show stage 108.7k triangles · 74 draw calls): meadow decor ≈ ½ and character ≈ ½ of the frame on software GL; render loop uncapped (every rAF); every frame rendered even when paused and still; tracking 30 Hz (20 Hz at level 0) and, when the page is hidden, face detection keeps running on a timer; `ProofScene.setQuality()` empty → quality levels change only pixel ratio + shadow-map on/off; shadow map 2048 fixed. T1a (no rebuild / recompile per quality step) IMPLEMENTED.
Rules: projection geometry, tracking accuracy, calibration and every existing geometry / visual threshold are kept. CPU / GPU benchmark gains are never reported as "the phone runs cooler": device heat stays DEVICE_VALIDATION_PENDING until the Owner measures it. Device temperature is not readable by a web app and is never invented. Each phase: G1 targeted tests only; no automatic Full Regression.

Four independent rates (never conflated): **camera sampling** (new face detections / s) · **projection update** (frames whose eye or geometry actually changed) · **render FPS** (frames drawn) · **character animation** (advances only while playing). Re-using the same eye is not a new tracking sample.

Lifecycle states:
| State | Render | Camera / face detection | Kept |
|---|---|---|---|
| A Active show | at the target FPS | sampling at its rate | — |
| B Paused show | only when the eye / geometry / UI / an easing changes; still viewer → no redraw; a head movement redraws on the next frame | sampling continues (parallax stays) | animation frozen |
| C Panel / sheet open over the stage | reduced rate (≤ 20 fps) when a full sheet covers the stage; strips keep the target FPS | unchanged — never stopped / restarted by a panel | calibration, character, tracking continuity |
| D Home / exit / page hidden | stopped (one loop, re-used) | home / exit: camera off (as today). Hidden: detection stops at once, camera track released after 3 s hidden; back to visible → ONE stream restarted, no re-calibration | calibration |

| ID | Phase | Requirement | Acceptance (automated unless marked Owner) |
|---|---|---|---|
| T1-1 | A | Frame cap: target 30 fps (「省電」, default) or 60 fps (setting); never above display refresh. A capped / skipped / idle frame is not rendered and not counted as load | probe at 60 Hz rAF: 30 mode ≤ 31 renders/s, 60 mode ≤ 61; sampling, projection updates and renders reported separately |
| T1-1b | A | Adaptive quality judged against the target frame budget: only intervals between two WANTED renders count; waiting for the cap, paused-idle time and hidden time never count. Downgrade when the render interval stays > 1.25 × budget for 2 s; upgrade only after 8 s within budget AND spare frame time (the frame's own work < 60 % of the budget); a platform that delivers fewer frames than the target (e.g. iOS Low Power Mode 30 Hz) raises the budget to the display period instead of counting as overload; a level that failed is not retried for 60 s and an upgrade waits ≥ 3 s after any change (no oscillation); sustained overload steps down every 2 s (a slow device sheds load fast). Manual 高 / 中 / 低 unchanged | unit: steady 30 fps cap at 60 Hz → no downgrade; real overload (render > budget) → downgrades; same for 60 fps; failing level not re-entered for 60 s |
| T1-6 | A | Paused / idle rendering per state B; parallax never frozen | e2e: paused + still eye → 0 renders over 2 s; eye moved → rendered within 1 frame; projection follows the new eye |
| T1-7 | A | Background / panel lifecycle per states C and D | e2e: hidden → no renders, no detections; visible → one loop (`loopStarts` +0), one camera stream, no calibration asked; rapid hide/show ×5 → one stream |
| T1-9 | A | Diagnostics: target / actual FPS, frame time median / p95, render count, idle duration, tracking Hz, quality-level history, camera / tracking state — in the diagnostic report | present in `diagnosticsSnapshot()` and the exported report |
| T1-3 | B | Effective adaptive quality: each ladder level also sets show-stage load via `ProofScene.setQuality()` | probe at levels 7 / 4 / 1: frame cost strictly decreasing; level 1 ≤ 50 % of level 7 |
| T1-4 | B | Grass / geometry LOD: back-meadow and off-screen detail first (2800 / 1400 / 700 blades); flowers / lantern / branch keep silhouettes | meadow fold test unchanged; diagnostic screenshots per tier; Owner look |
| T1-5 | B | Shadow tiers 2048 → 1024 → 512 → blob; character foot contact shadow always present | contact-shadow measured on the REAL character-on-meadow stage (not only the reference posts) per tier; occlusion tests unchanged |
| T1-2 | C | Tracking rate: 30 Hz moving, 15 Hz still > 2 s, 5 Hz searching; back to 30 Hz within 1 detection | unit + e2e transitions; latency not worse at 30 Hz |
| T1-8 | D | Device heat and sustained stability, 20 min show | **Owner**: touch temperature vs. before, battery % / 20 min, no stutter, no reload / crash; app frame-time log (median / p95) from the diagnostic report |

### T1 Phase A — independent review corrections (2026-12-12, ACCEPT WITH CONDITIONS; before Phase B)
| ID | Sev | Requirement | Acceptance |
|---|---|---|---|
| T1-A-R01 | HIGH | Show-long statistics collected continuously in the existing `Telemetry`, bounded memory (fixed histograms, no per-frame log), separated by lifecycle state: **active show · paused · settings covered · home · background** (+ setup steps kept apart). Per state: measured duration, renders, render FPS, frame interval median / p95, projection updates, camera samples → tracking Hz, time per quality level. Exported with the report; opening settings / exporting is state "covered" and never enters active-show figures. The 10 s 「空間診斷」 recorder stays a separate short record | unit (simulated clock): 20 min active show then settings + export → active show FPS / median / p95 / tracking Hz / duration correct and distinct for 30 and 60 fps; memory bounded |
| T1-A-R02 | HIGH | Camera lifecycle: the release deadline invalidates a pending start (also before any stream exists); after every async boundary of `start()` (getUserMedia, play, device refresh) generation + intent are re-checked; a stale stream is stopped at once; the intent to resume on visible is kept; no duplicate start / tracking loop; `state` agrees with the live tracks | unit with deferred promises: (A) getUserMedia pending → release → resolves → state not active, 0 live tracks; (B) release while the device refresh is pending → never `active` with 0 tracks; then visible → one stream |
| T1-A-R03 | MED | Frame cap keeps the time remainder (due-time scheduler, no catch-up beyond one frame, no busy wait): correct on non-integer and changing refresh rates | unit: 60 / 75 / 80 / 90 / 100 / 120 Hz and a dynamic switch, 10 s average ≤ min(target, refresh) + 1 and ≥ min(target, refresh) − 2 |
| T1-A-R04 | MED | Diagnostic windows evaluated at query time: render FPS, projection-update Hz and tracking Hz fall to 0 when nothing new happened; instant values reported apart from history; querying never triggers a render | e2e: paused + still 3 s → renderFps 0, projectionUpdateHz 0, no extra render from the query |
| T1-A-R05 | MED | Home: cold start and 退出展示 use the same policy — first frame drawn, then the loop stops; no camera / face detection; leaving home resumes the ONE loop | e2e: cold start on home → loop stopped after the first frame; 0 renders over 2 s; start show → running, one loop |
| T1-A-OBS | — | Real camera jitter: idle savings measured with small tracking noise (diagnostic, not asserted); the 0.05 mm projection-update threshold is NOT raised without Owner decision | recorded probe: renders/s paused at noise 0 / 0.02 / 0.1 / 0.5 mm |

### T1 Phase A — review follow-up (2026-12-12, baseline `c4833c0`, ACCEPT WITH CONDITIONS)
| ID | Sev | Requirement | Acceptance |
|---|---|---|---|
| T1-A-R06 | HIGH | Camera start exceptional paths: before entering `active`, generation, intent, stream ownership, `track.readyState` and permission state are re-checked; a permission revoke invalidates a start in progress; a track `ended` during start is handled (never `active` with 0 live tracks); a failed start (e.g. `video.play()` rejects) stops the stream IT acquired and detaches the video; events / failures of an old start never touch a newer valid stream; R02 behaviour kept | deterministic unit tests (deferred promises, fake tracks), failing on `c4833c0` first: (A) ended while the device refresh is pending → not active, 0 tracks; (B) permission denied while pending → `revoked`, never `active`; (C) `play()` rejects → error state, 0 live tracks, `srcObject` null; (D) an old start failing after a newer start succeeded leaves the new stream live and `active` |
| T1-A-R07 | MED | Session statistics also kept per target FPS for active / paused (whole-session history kept, bounded memory, nothing cleared on a switch); the report labels each group with its target FPS | unit: one session 30 → 60 → 30 fps (+ settings + background between) → the 30 group = both 30 fps stretches (fps 30, median 33.3 ms), the 60 group = the 60 stretch (fps 60, median 16.7 ms), tracking Hz per group correct; covered / background never inside |
| T1-A-R08 | MED | Paused rendering — causes kept apart: **continuous** (playing, an easing still converging incl. 一直望住我 body turn and direction buttons, geometry view) → every capped frame; **UI dirty / geometry change** → 2 s settle window (unchanged); **eye update only** → that frame is drawn (parallax on the next render frame) and does NOT open a 2 s window. 0.05 mm threshold unchanged (Owner). Diagnostics: per source (live camera / simulation) and per state (active / paused), a fixed-histogram of frame-to-frame filtered eye displacement (p50 / p95 mm); paused idle ratio, render FPS and projection-update Hz reported together. No images / landmarks stored | deterministic clock (unit, pure render gate): still 120 s → 0 renders; 1 eye change of 0.1 mm per second for 120 s → ≈ 1 render / s (≤ 2), not 30; continuous 30 Hz movement → a render on every frame whose eye changed; 一直望住我 easing → renders until converged; UI dirty → 2 s; every eye change rendered on the frame it is seen. e2e: paused 1 Hz micro-motion → renders / s ≤ 3 on webkit |

### T1 Phase B — quality ladder (2026-12-12; implementation per T1-3 / T1-4 / T1-5)
Before: `ProofScene.setQuality()` was empty — on the show stage a level changed only the pixel ratio and shadow map on/off; the meadow's 2800 blades and the 2048 shadow map were fixed. 
The mandated degradation order is kept (non-essential detail → shadow quality → reflections → resolution → tracking rate); Phase B fills the steps with real show-stage load. Each step changes exactly the knobs listed (unit-tested).
| Level | Step (from the level above) | Grass blades (far / off-screen thinned first) | Particles | Shadow | Reflection | Pixel ratio cap | Tracking |
|---|---|---|---|---|---|---|---|
| 7 (高) | — | 2800 | 600 | map 2048 | on | 2.0 | 30 Hz |
| 6 | detail | 1400 | 160 | map 2048 | on | 2.0 | 30 Hz |
| 5 | detail | 700 | 0 | map 2048 | on | 2.0 | 30 Hz |
| 4 (中) | shadow quality | 700 | 0 | map 1024 | on | 2.0 | 30 Hz |
| 3 | shadow quality | 700 | 0 | map 512 | on | 2.0 | 30 Hz |
| 2 | shadow → blob, reflections off | 700 | 0 | blob | off | 2.0 | 30 Hz |
| 1 (低) | resolution | 700 | 0 | blob | off | 1.0 | 30 Hz |
- Measured component costs at level 7 (chromium software GL, 124 ms / frame): grass ≈ 39 ms (2800 → 1400 → 700 blades: 127 → 108 → 99 ms), character ≈ 43, meadow ground ≈ 15, shadow-map pass ≈ 16, pixel ratio 2 → 1 ≈ 30; shadow-map SIZE ≈ 0 on software GL (its saving is GPU fill / bandwidth on the device).
- Grass LOD = `InstancedMesh.count` over instances ordered near-front → far meadow → off-screen: no rebuild, no shader recompile per step (T1a). Flowers, stones, lanterns and branch are never removed (silhouettes kept).
- Mesh foot contact shadows (per VRM foot) stay on at EVERY level; the shadow-map tiers only change the key light's map size (no recompile); blob = the key light stops casting (R12: turning only the shadow pass off kept the last map sampled) — one material recompile per map ↔ blob switch.
- Acceptance: (a) triangles strictly decreasing over 7 → 4 → 1 (deterministic, both engines); (b) frame cost on the software-GL runner (chromium, the CPU-bound proxy; levels measured interleaved over 3 rounds, median, so a parallel test loads them alike) strictly decreasing 7 → 4 → 1 and level 1 ≤ 50 % of level 7 — the 50 % mark is met on chromium software GL only; Linux webkit (CI) 117 / 224 ms = 52.2 % and Apple-GPU webkit are recorded, NOT claimed as meeting it; (c) on the REAL character-on-meadow show stage the ground around each foot is darker with the character's contact shadow than without it, at every tier (2048 / 1024 / 512 / blob), same rule as the reference-post test (≥ 4 luminance); (d) per-tier screenshots attached for the Owner's look; existing occlusion / meadow-fold / geometry tests unchanged.

### T1 R09 – R12 — dynamic viewpoint, calibration sensitivity, filter / scheduler, shadow tier (2026-12-12, review baseline `79d9df5`; priority over Phase C)
Owner device feedback: still at the centre the character stands upright (keep it); moving left / right, and above all reversing, it sometimes stands tilted. No full re-calibration, no model-proportion change, no 2D counter-rotation / stretching / counter-tilt. Both displays keep ONE eye and the real 3D projection.
Measurement model (unit, deterministic, synthetic — never a device claim): ground-truth eye → independent camera model (left lens = primary, right = symmetry) → the existing estimator → camera-to-world → eye filter → render eye (60 Hz render, 30 fps camera) → both planes (real Kooima, hinge 110°, 79 mm displays, 111 mm wide, stage depth 0.28) → seen from the TRUE eye. Reference = a fixed vertical line 63.2 mm high at the stage anchor, so the character's own pose (一直望住我 on / off) never enters the numbers. Metrics: lateral eye error (mm) and lag (ms), tilt of the whole line / shin (lowest 16 %) / upper body (55–100 %), direction change across the fold, overshoot past the true path, settling time to < 0.1°, still jitter (σ, step p95, tilt p95) with iris-landmark noise 0.3 – 2 px.
**R09 root cause (confirmed in the model):** filter lag. The One Euro speed was in m/s, so β = 0.04 opened the cutoff by ≤ 0.01 Hz: the filter was a fixed 1.2 Hz low-pass (≈ 133 ms). 100 mm in 0.5 s → 25.1 mm behind, 2.3° whole-line / 6.6° shin tilt, sign flipping with the direction of motion, ≈ 0.4 s to settle. Static geometry is exact (0° at the centre and at ±50 / ±100 mm). Device-side confirmation (tilt disappears ≤ 0.1 s after stopping → lag; persists while still at the side → calibration, R10) is OPEN.
**R11 decision (measured, `tests/unit/viewpoint-dynamics.test.ts`):** baseline / speed-adaptive low-pass / bounded short prediction / prediction with reversal cancel compared. Prediction (≤ 20 – 50 ms, ≤ 5 – 15 mm, cancelled on stop / reversal) gained ≈ 20 % more but overshot 0.9 – 5 mm and raised off-axis still jitter → NOT adopted. Adopted: speed-adaptive low-pass — speed in mm/s (β = Hz per mm/s; stored `smoothBeta` 0.04 kept, no migration), x / y share one speed, z (noisiest) never opened, and a deadband that follows the measured tracking noise (second difference of the raw positions → zero for constant-speed motion; deadband = max(30 mm/s, 4 × the noise-driven speed)). Smoothing is never removed: still head = minCutoff 1.2 Hz as before.
Acceptance (model; left lens primary; old = the pre-R11 filter reproduced):
| Case | Acceptance |
|---|---|
| Still at centre / ±50 / ±100 mm, both lenses | render eye = true eye (< 0.1 mm), tilt < 0.01° (centre result kept) |
| Moves 50 / 100 / 200 mm/s | lateral error, whole / shin / upper tilt, fold kink ≤ 0.6 × old; tilt ≤ 0.5 / 0.75 / 1.15°, shin ≤ 1.4 / 2.1 / 3.3°; overshoot ≤ 0.5 mm; settle ≤ 100 ms |
| L→R→L, sudden reversal at 150 mm/s (with / without 33 ms processing delay), stop at the centre | tilt ≤ 0.6 – 0.7 × old; overshoot ≤ 0.5 mm; settle ≤ 100 ms |
| Head turn only (±30°, eye fixed) | filter adds ≤ 15 % to the estimator's own error (that error = R10) |
| Eye height 200 → 300 mm, distance 350 → 500 mm | tilt ≤ old |
| Right lens | same figures as left ± 5 % |
| Still jitter, noise 0.3 / 0.6 / 1 / 1.5 / 2 px, centre / ±100 / near / far / right lens | σ and step p95 ≤ 1.02 × old, tilt p95 ≤ old + 0.002° |
| Heavy noise (1 / 2 px) | a 100 mm/s move still lags ≤ 0.7 × old |
**R11 scheduler:** the old `now − last ≥ 1000 / targetHz − 2` gate systematically skipped frames (30 fps / 20 Hz → 15 Hz; 24 fps / 20 Hz → 12 Hz; 30 fps ± 2 ms / 30 Hz → 15 Hz). New `TrackGate`: due-time schedule on capture times keeping the remainder (the render FrameCap rule, tolerance ½ camera period), no frame processed twice, no catch-up burst after a stall. Acceptance (60 s simulated clocks): rate = min(camera fps, target) ± 0.1 Hz for 30/20, 24/20, 30±2/30, 30/30, 24/30, 30±2/15; 30 → 20 → 30 Hz switch holds within the next second.
**Phase C gate (recorded, model):** a lower tracking rate visibly hurts parallax — 100 mm/s move tilt 0.59° @30 Hz → 0.93° @20 Hz → 0.92° @15 Hz; sudden reversal 1.04° → 1.49° → 1.61°, settle 17 → 83 ms. Phase C may lower the rate only while the head is still and must restore 30 Hz on motion; any adaptive rate is verified with reversal and restart-of-motion cases first. (The ladder's level 0 = 20 Hz was unchanged then; removed in Phase C.)
**R10 sensitivity (`tests/unit/calibration-sensitivity.test.ts`, centre baseline applied, still at ±100 mm):** every source below is invisible at the centre (< 0.01°) — the centre baseline corrects only the lateral offset and the direction check only the sign. Ranked: hinge angle 5° → 1.5° whole / 1.6° shin; HFOV 6° (≈ 10 % depth) → 1.3° / 3.6°; lateral scale 10 % → 0.9° / 2.6°; head yaw toward the stage from +100 mm → ≈ 11 mm lateral / 34 mm depth error, 0.3° / 0.8° (worse on the side away from the lens; the estimator's `cos(yaw)` correction ignores the camera bearing — the bearing-aware form needs the face-transform yaw sign convention, which is 未確認 on the device, so NOT changed); IPD 4 mm, lens from-fold 5 mm → ≤ 0.04°; lens inset, screen size ±3 % → ≤ 0.05°. Calibration-induced tilt has a FIXED sign per side (not per motion direction) — distinguishable from R09 lag on the device. No new user calibration step until a device measurement shows which source dominates.
**R12 shadow tier:** `ProofScene.applyShadowTier()` kept a 512 map at the blob tier, and only the renderer's shadow pass was turned off — materials still sampled the last map (512 and blob identical, CI artifact). Now blob = the key light stops casting (lights hash → one recompile per switch) and the map is released. Acceptance (`t1-quality` T1-R12, both engines, lower display read back pixel by pixel): 512 casts visible shadows (> 0.5 % of pixels); blob: no shadowed light bound to any material, shadow pass off, image = the "nothing receives shadows" reference (≤ 0.05 % pixels differ); 512 → blob → 512 = the first 512; after the light moves, 512 = a freshly allocated map and blob = the reference (no residue). Foot contact blobs stay per T1-5.

### T1 Phase C — motion-aware tracking rate + review follow-up R13 – R15 (2026-12-12, baseline `c6fb5e2`, ACCEPT WITH CONDITIONS)
Accepted: R09, R12, R11 fixed-rate part. R10 stays DEVICE_VALIDATION_PENDING. Written BEFORE the code; the acceptance below is not tuned to results. Model tests are synthetic (DEVICE_VALIDATION_PENDING for heat, battery, real tracking accuracy, binocular look).
**R13 — noise estimator (`OneEuro3`).** Defect: three identical first positions → noise variance 0 → `min(e, 9·var)` clips every later measurement to 0 → deadband stuck at its minimum; `reset()` kept the state. Fix: a physical noise floor (σ 0.05 mm) under the clip ceiling so a zero / tiny variance grows back (≤ 26 % per frame); a single large measurement adds ≤ 9 × the current variance × the EMA weight and decays with the 1 s time constant; `reset()` clears variance, deadband and history. Acceptance (640×480, 30 fps, σ 1 px, eye x = +100 mm, 20 fixed seeds, still-jitter rule of R11 = σ and step p95 ≤ 1.02 × old filter, tilt p95 ≤ old + 0.002°): normal start 20 / 20; start with three identical samples 20 / 20 (was 0 / 20); after `reset()` 20 / 20; noise 0.3 → 2 px and 2 → 0.3 px: deadband within ± 30 % of its steady value at the new noise ≤ 2 s after the switch, and the jitter rule holds from then on; one 50 mm outlier: deadband back within 10 % of its prior value ≤ 3 s later; R09 / R11 thresholds unchanged.
**R14 — rate transitions (`TrackGate`).** Defect: the due time of the old (lower) rate survived an upshift: 15 → 30 Hz next processed frame at 66.7 ms, 5 → 30 Hz at 200 ms. Fix: on an upshift the deadline becomes min(old due, last processed + new budget); the remainder rule, the duplicate guard and the no-burst rule stay. Acceptance (30 fps camera): after an upshift the NEXT available camera frame is processed (15 → 30 and 5 → 30: ≤ 33.4 ms after the last processed frame / the request); downshift waits for the new budget; no two processed frames closer than ½ camera period; no frame twice.
**Phase C rules — ORIGINAL PROPOSAL (superseded by the effective policy in the follow-up section below) (`TrackRatePolicy`, show stage + live camera only; setup / calibration always 30 Hz):** moving → 30 Hz (capped by the camera); still (raw eye inside a noise-aware radius: max(3 mm, 4 σ) lateral, 3 × that in depth) for > 2 s → 15 Hz; no face → 30 Hz for 1 s (blink / brief occlusion), then 5 Hz; motion or a face found → 30 Hz on the SAME processed frame, and R14 processes the next camera frame. The quality ladder no longer carries a tracking rate (level 0 = 20 Hz removed: it contradicted "moving = 30 Hz"; the ladder is levels 1 – 7, 低 = level 1 unchanged); quality steps and the settings page never restart the camera. While the rate is below 30 Hz the filter's minimum cutoff is scaled by (1/30 s) / Δt (≥ ⅓) so the per-update smoothing — and the still jitter — equals the 30 Hz one.
Acceptance (model: 640×480 and 1280×960, render 30 and 60 Hz, noise 0.3 – 2 px, 20 seeds where noise matters):
| Case | Acceptance |
|---|---|
| Still head (noise 0.3 – 2 px) | ≥ 95 % of the time after the first 2.5 s at 15 Hz; still jitter (σ, step p95 per update, tilt p95) ≤ 1.02 × the always-30 Hz value, + 0.002° |
| Still → move (50 / 100 / 200 mm/s, after 3 s still) | wait until motion is detected and the extra wait until the next processed frame reported separately; extra wait ≤ 1 camera period; max tilt / shin ≤ 1.15 × always-30 Hz + 0.05° |
| Moving, L→R→L, sudden reversal (with noise) | identical to always-30 Hz (the policy never leaves 30 Hz while moving): tilt within 1 % |
| Face lost → found | 30 Hz for the first 1 s; 5 Hz after; found → next processed frame ≤ 1 camera period after the detection |
| Camera restart | none from a quality step or the settings page (e2e, fake camera) |
**R15 — duplicate frames without `requestVideoFrameCallback`.** Defect: the timer fallback stamped frames with `performance.now()`, so an unchanged video frame was processed again (15 fps camera + 30 Hz timer, 4 s: 60 distinct frames → 120 inferences; camera frozen after 2 s: 61 → 120). Fix: a frame identity from the video element — `getVideoPlaybackQuality().totalVideoFrames`, else `currentTime` — and `TrackGate` drops a repeated identity; an identity that goes BACKWARDS is a new timeline (camera restart / resume) and is accepted; with rVFC the capture time / presented-frame count stays the identity. Acceptance (model, 4 s): 60 → 60 inferences; frozen camera 31 → 31 [corrected from 61]; restart (counter back to 0) accepted at once; limitation recorded: if a browser advances neither counter per frame (`identity = none`), wall-clock is used and the diagnostics say so (未確認 on iOS Safari without rVFC).
**R09 render check from the live filter:** the rendered old-vs-new test takes the new lag from the CURRENT `OneEuro3` (model run inside the test), not a written number.
**Phase C results — SUPERSEDED IMPLEMENTATION NOTES (2026-12-12, model + targeted e2e; DEVICE_VALIDATION_PENDING; corrections in the follow-up section below).**
- R13 implemented as: per-axis noise σ = MEDIAN |second difference| over the last 1.5 s (a median ignores a single outlier and a few identical frames; old noise leaves the window within 0.75 s) with the 0.05 mm floor; the speed that opens the cutoff is judged by its Mahalanobis significance against the full x / y noise covariance (far off-axis the x noise is several × y and correlated with it — the first, EMA / isotropic version reached only 15 / 20 on the identical start because of this). `reset()` clears everything. Results: normal start 20 / 20, identical start 20 / 20 (was 0 / 20), after reset 20 / 20, outlier back within 10 % ≤ 3 s, R09 / R11 suites unchanged and passing (incl. σ 2 px lag ≤ 0.7 × old).
- **WITHDRAWN (Owner: not approved) — acceptance change, flagged for the Owner:** the noise-switch criterion "deadband within ± 30 % of its steady value" is evaluated as the 20-seed MEDIAN at 6 s against the 20-seed median steady value, not per seed — a per-seed ± 30 % band is below the statistical spread of any σ estimate from ≈ 45 correlated samples (the steady value alone spreads 37 – 90 mm/s across seeds at 0.3 px). The ± 30 % figure and the 20 / 20 jitter rule are unchanged.
- R14: 15 → 30 and 5 → 30 Hz: next frame 33.3 ms after the last processed one (was 66.7 / 200 ms); no burst. R15: 60 → 60 and (frozen at 2 s) 31 → 31 inferences [corrected]; restart accepted at once; runtime `stats.frameIdSource` reports `rvfc` / `frames` / `mediaTime` / `none`.
- Rate policy as built: still radius max(3 mm, 2.5 σ) laterally (4 σ in the rule above reset the still timer on noise peaks — 64 – 73 % of the time at 15 Hz); ONE sample outside → 30 Hz at once ("suspect"), a second consecutive one confirms the move and restarts the 2 s still timer, a sample back inside keeps the still state. No face: 30 Hz for 1 s, then 5 Hz; face found → 30 Hz, the NEXT processed frame 33 ms after the detection (extra wait; detection itself waits for the 5 Hz sample) (e2e fake camera: 30 → 5 Hz searching, setup = fixed 30 Hz). Level 0 removed; quality low / medium / high / auto and the settings page: 1 camera open, same track id (e2e).
- **15 Hz still rule: FAIL on the acceptance above → NOT enabled** (`TrackRatePolicy.stillHz` defaults to 30; 15 is a tested option awaiting an Owner decision). Measured (640×480, render 30 Hz, σ 1 px): still → move: detect wait 200 – 333 ms at 50 mm/s, 133 – 200 ms at 100, 67 – 133 ms at 200; extra wait 33 ms (pass); max tilt 0.87 – 1.94 × always-30 Hz, 10 / 15 runs above 1.15 × + 0.05° (the motion's first 67 – 333 ms are sampled at 15 Hz). With the cutoff scaled by (1/30 s)/Δt still jitter = 0.98 × always-30 but the restart is worse (median 1.49 ×); without it still σ = 1.31 × (fail). Time at 15 Hz while still: 178 / 180 runs ≥ 95 %. The cutoff scaling is therefore not in the code.

### T1 Phase C review follow-up — R13 clarification, R16, R17 (2026-12-12, baseline `6a90190`, evidence `4f0f432`, ACCEPT WITH CONDITIONS)
Written BEFORE the code. This section is the CURRENT EFFECTIVE policy; the Phase C section above keeps the ORIGINAL PROPOSAL (rules + acceptance as first written) and the SUPERSEDED implementation notes, marked as such below.
**Effective tracking-rate policy (Owner decision):** face present → 30 Hz target (capped by the frames the camera delivers); show stage, no face → 30 Hz for the first 1 s, then 5 Hz; setup / calibration → 30 Hz. **15 Hz still rule: DISABLED / ACCEPTANCE_FAILED / DEFERRED** (independent re-test: restart tilt 10 / 15 over the limit, max ratio 1.938, still jitter 1.3117 ×; 11 / 15 with noise aligned to physical camera frames). No further 15 Hz tuning until Phase D heat / battery data. The unit tests that document the 15 Hz failure are records of a failure, NOT an acceptance of the 15 Hz feature. R09 / R11 tilt and jitter thresholds unchanged.
**Re-detection timing (corrects Phase C wording):** after a face reappears during 5 Hz search, DETECTION waits for the next 5 Hz sample: 0 – 200 ms + up to one camera period; only AFTER the detection does 30 Hz resume, with an extra wait ≤ 1 camera period (≈ 33 ms). "Next frame 33 ms" in the Phase C results refers to the extra wait only. Acceptance (model, face back at 20 phases across one 200 ms search period): detect wait ≤ 200 ms + 33.4 ms; extra wait ≤ 33.4 ms; both reported (max / median).
**R13 clarification — per-seed recovery acceptance kept.** The 20-seed-median reading of the noise-switch criterion is WITHDRAWN (not approved; its steady reference also used seed + 1, i.e. different noise). Acceptance: PAIRED control per seed — same seed, resolution, timestamps and eye; control at the target noise throughout, experiment switches from the original noise at t = 4 s; at t = 6 s |deadband(exp) − deadband(ctrl)| ≤ 30 % of deadband(ctrl), EVERY run, 0.3 → 2 px and 2 → 0.3 px, seeds 101 + 7 i (i = 0 … 19) and 1301 + 13 i (i = 0 … 39); the 20 / 20 jitter rule from 6 s unchanged. This proves no residue of the old noise and the recovery; it does not prove the estimate is accurate in absolute terms — the independent-seed median, spread and max deviation are RECORDED as statistics (not an acceptance).
**R15 correction:** the frozen-camera model (15 fps, frozen at 2.0 s, timer from 50 ms) has frames 0 – 30 = 31 distinct frames → 31 inferences (the "61 → 61" in the Phase C results was the directive's 30 fps figure, not this test's output).
**R16 — timer-fallback frame identity (HIGH, conditional; REPRODUCED_IN_SIMULATION / DEVICE_UNCONFIRMED).** Defect: `videoFrameId()` takes ANY finite `totalVideoFrames`, including a counter stuck at 0 → after the first frame every tick is "the same frame" → tracking stops (15 fps, 30 Hz timer, 4 s, no rVFC: A counter advances 60; B no counter, currentTime advances 60; C counter stuck at 0, currentTime advances **1**; D both frozen 1). Fix: a stateful `FrameIdentity` (fallback path only; rVFC stays the first choice): the counter is trusted while it advances; when `currentTime` advances 3 times with no counter change the counter is declared STALLED and the identity switches to a CONTENT signature (a 16 × 12 grey thumbnail of the current video frame, compared exactly — identical pixels ⇒ the same picture, so skipping it cannot lose information); the counter is trusted again as soon as it advances (recovery). `currentTime` alone is NOT taken as proof of a new decoded frame; it is used only (a) as the evidence that triggers the stall check and (b) as the last resort when no content signature can be taken (reported as `mediaTime`, limitation); nothing at all → `none` (wall clock, limitation). Each tick takes ONE decision; the identity is a sequence number that advances only on evidence of a new frame, so the gate's duplicate guard (R15), rate schedule (R11), upshift (R14), single loop (R02) and lifecycle (R06) are unchanged; no catch-up, no extra stream, no background tracking.
Acceptance (model, 15 fps camera, 30 Hz timer ± 2 ms from 50 ms to 4.02 s = pictures 0 – 60, i.e. 61 distinct — the directive's "60" is 15 fps × 4 s): A every distinct picture exactly once (61); B (no counter; content available) 61; C counter stuck at 0 → ≥ 54 inferences (≥ 90 %), the stall detected ≤ 250 ms after the first frame, no frame twice; D both frozen → 1; frozen camera with currentTime still advancing → no inference on the frozen picture (content unchanged); counter recovery (stuck 1 s, then advancing) → back on `frames`, no frame twice, ≥ 54; counter reset to 0 (camera restart) → accepted at once; `loop()` restart resets the identity; transitions and stalls counted. Old code reproduced first (C → 1).
**R17 — Phase D diagnostics in the consumer report.** 「匯出空間診斷報告」 (no developer mode) carries in `performance.thermal.trackingRate`: `trackingTargetHz`, `effectiveTrackingHz`, `actualTrackingHz` (processed frames in the last second), `rateState`, `frameIdSource`, `frameIdTransitions`, `counterStalls`, `fallbackFrames` (frames accepted on a non-counter / non-rVFC identity), `lastProcessedFrameAgeMs`; the existing per-lifecycle / target-FPS history is kept. No images, video or landmarks. Acceptance: e2e (fake camera, developer mode off) — the downloaded JSON from the consumer button contains every field with a valid value and the history groups.

Protected in every phase: character face and silhouette · head-tracked parallax · character foot contact shadow · front/back occlusion · meadow continuity across the fold · crease projection geometry · eye contact · motion smoothness.
PWA update guidance: open the installed app, wait for the update notice / reload it offers (the service worker swaps the cached build); calibration lives in `localStorage` and is NOT guaranteed to survive deleting and re-adding the home-screen app.
