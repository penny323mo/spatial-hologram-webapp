# DECISIONS (ADR log)

| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-001 | **Kooima generalized perspective projection**, implemented framework-free (`kooima.ts`) and bound to three.js by writing matrices directly | Mathematically exact for arbitrary screen rectangles; testable without WebGL; three's PerspectiveCamera cannot express a rotated off-axis frustum | Accepted |
| D-002 | **Hinge angle = interior angle θ** (180° flat, 90° L-shape); world origin at hinge centre | Removes inner/outer-angle ambiguity; hinge line is the shared edge → continuity is a direct property of the geometry | Accepted |
| D-003 | **Manual hinge calibration** (slider + 90/105/120/135/180 presets); no automatic angle | Research: Safari 27.1 Device Posture API exposes only `folded`/`continuous`; no API exposes the angle. DeviceOrientation gives one body orientation, not the hinge angle | Accepted |
| D-004 | Fold position precedence: **user calibration → Viewport Segments API → heuristic estimate** | Segments API is flag-gated (off by default) in Safari 27.1; must work without flags; user override must win | Accepted |
| D-005 | **MediaPipe Face Landmarker (`@mediapipe/tasks-vision` 1.3.0) WASM, CPU delegate by default**, GPU optional with auto-fallback | 478 landmarks incl. iris; Apache-2.0; WASM SIMD works in Safari; reported GPU-delegate correctness issues on iOS WebKit; CPU measured 7 ms/frame on desktop | Accepted (device perf pending) |
| D-006 | Tracking loop decoupled via `requestVideoFrameCallback`/timer, **inference on main thread** | Worker + OffscreenCanvas path for tasks-vision on iOS is UNVERIFIED; main-thread at ≤30 Hz with ~7–15 ms inference leaves frame budget; revisit if device shows jank | Accepted, revisit |
| D-007 | Depth from **IPD pinhole model** + user distance calibration (depthScale) + yaw correction | Monocular depth is an estimate; spec forbids treating it as exact; calibration turns it into a fitted value | Accepted |
| D-008 | **Seed-san (VirtualCast, VRM Public License 1.0)** as default character; no Hatsune Miku assets | No legally redistributable Miku model; Seed-san meta: redistribution + modification + commercial allowed, credit required (credited in UI/README/ATTRIBUTION) | Accepted |
| D-009 | **Procedural skeletal motions authored in code** (no mocap files) | No licensed dance clip available; original, tiny, works offline; imported GLB clips also supported | Accepted |
| D-010 | Single WebGL canvas + scissor, one scene graph | Halves context/memory cost vs two canvases; required by spec option | Accepted |
| D-011 | **No THREE.Fog / no view-space-z effects** | Visual test showed a brightness seam at the fold: fog depth is measured along each camera's own normal, which differs per plane. Any depth cue must use world distance to the eye | Accepted (found by testing) |
| D-012 | Custom service worker + build-time manifest injection instead of Workbox | Full control over verification ("OFFLINE READY" only when every entry is present); zero runtime deps | Accepted |
| D-013 | SW cache matching uses **`ignoreVary: true`** | Found by offline test: server sent `Vary: Origin`; module scripts are CORS requests with Origin → strict match missed every asset offline. Assets are same-origin & content-versioned, so ignoring Vary is safe | Accepted (found by testing) |
| D-014 | Tracking status events are emitted **only on change** | Found by test: re-emitting "searching" every inference frame rebuilt the open UI sheet ~30×/s, making buttons unclickable | Accepted (found by testing) |
| D-015 | Pixel ratio capped at 2.0 (Duo native ≈3) at top quality | Fill-rate: ~44 % fewer pixels; sharpness loss small at 430 ppi | Accepted, device tune pending |
| D-016 | Vite 8 + TypeScript 5.9, three 0.187, three-vrm 3.6.1, Vitest 5, Playwright 1.65 — all exact-pinned | Current stable at 2026-12; spec requires pinning | Accepted |
| D-017 | Non-foldables use **single-plane window mode** (one vertical screen, stage behind/below) | Same math with one plane; satisfies compatibility requirement without faking a fold | Accepted |
| D-018 | No independent reviewer agent was used | Per spec §16, not claiming independent review. Math verified by unit tests + in-browser matrix tests + visual evidence only | Recorded |

## Addendum 01 decisions

| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-019 | **Convention 0° closed / 90° perpendicular / 180° flat** everywhere; adapters for radians / exterior angle; clamp range widened from 60–180 to 0–180 | Spec A4; matches UIKit/capacitor-foldable semantics (verified from plugin source) | Accepted (supersedes the 60° lower clamp of D-002) |
| D-020 | **HingeAngleProvider P0–P4 + HingeManager**; auto order P1 → P0 → P2 → P3 → P4 | Core never depends on a platform API; highest-reliability source wins; manual counts only once the user sets it | Accepted |
| D-021 | **P0 returns UNAVAILABLE** | No Web API exposes a continuous hinge angle (Device Posture = folded/continuous only). Slot kept for a future verified API | Accepted (D-003 refined) |
| D-022 | **P1 via `@erkamyaman/capacitor-foldable` 9.1.1** in an optional wrapper; not a custom Swift plugin | MIT, maintained (pushed 2026-12-07), source shows `UIHingeInteraction` → radians → degrees, same convention; avoids duplicating native code. Pinned exact | Accepted · wrapper BLOCKED (no Xcode) |
| D-023 | **P2 tabletop IMU = affine fit of gravity pitch about the device X axis**, two-point fit + third-point validation (model unusable if error > 3°), refusal at calibration if pitch span < 25 % of fold span, runtime at-rest + lateral-level guard | Only identifiable when the lower half is flat & still and the IMU rides the upper half. The calibration-time refusal detects a lower-half IMU; it CANNOT detect a whole-device tilt at runtime (e.g. phone on a lap) — that limitation remains (R-15). The hinge = device-X-axis assumption is UNVERIFIED for iPhone Duo | Accepted · UNVERIFIED on device |
| D-024 | **Fusion at capture time**: eye_world from θ interpolated at the frame timestamp (AngleHistory, no extrapolation) | Unit test FUSION-02b shows a measurable error (> 1 cm) if the render-time angle is used for an older frame | Accepted |
| D-025 | **One FrameSnapshot per rAF** shared by both planes and the geometry view; hinge-only changes use `updateGeometry()` (no scene rebuild) | Prevents upper/lower using different θ/eye; avoids rebuilding the lab at sensor rate | Accepted |
| D-026 | Stale 600 ms, fail 2.5 s, 0.9 s smoothstep blend, visible toast | No jumps; never silent source switching (A9) | Accepted |
| D-027 | **Per-camera profiles** keyed by user-assigned role (inner/outer/other); unassigned camera on Duo → `other` profile + confidence × 0.7 | Spec B2/B3: never assume `facingMode:user` = inner; never reuse another camera's calibration | Accepted |
| D-028 | **Resolution profiles A–D as requests**, default B; actual values from `getSettings()` logged | Spec B4; higher resolution is not assumed better | Accepted |
| D-029 | **Framing integrity via background-motion analysis** (SAD search over translation+scale, face/body masked) | Center Stage is listed for the inner UDC; no web API found to query/disable it → measure its effect instead | Accepted · algorithm tested on synthetic frames only |
| D-030 | Brightness normalisation **off by default**, A/B stats per mode; no AI upscaling | Spec B6: keep only if it improves detection on device | Accepted |
| D-031 | Face light renders edge glow on the LOWER display only; AUTO with hysteresis; max 0.55; plus optional camera keep-out patch | Spec B7; cannot control system brightness; keep stage dark | Accepted · effect device-pending |
| D-032 | **Tracking loop generation token** | Found by test data: restarting the camera left a second rVFC chain running (capture FPS 40 vs. actual 20) | Accepted (found by testing) |
| D-033 | **Adaptive perf counts long frames as slow** (only the first frame after a visibility resume is skipped) | Found by CI failure: frames > 250 ms were ignored, so a very slow device never degraded and the UI starved | Accepted (found by testing) |
| D-034 | Quality ladder: **one knob per step** (8 levels) | Unit test exposed a step removing particles + shadow map at once | Accepted (found by testing) |
| D-035 | Independent audits run as separate reviewer subagents (same model family, fresh context, no shared memory) | Spec D2 requests AUDIT-HINGE/UDC/FUSION; recorded honestly as AI review, not human review | Recorded |

## Audit-driven decisions (AUDIT-HINGE / AUDIT-UDC / AUDIT-FUSION, 2026-12-10)

| ID | Decision | Source finding | Status |
|---|---|---|---|
| D-036 | HingeManager generation token, start grace, stop-before-switch, provider-id sample filter, cooldown 10 s + recovery, smoothing per new sample, hold 500 ms then blend, blending flag | AUDIT-HINGE H1–H4, M1, L1, L2 | Fixed + unit tests `hinge-manager.test.ts` |
| D-037 | P1 heartbeat poll 500 ms; STALE 1.5 s, FAIL 3 s | AUDIT-HINGE H2 / AUDIT-FUSION HIGH-2 | Fixed + e2e (still hinge stays P1) |
| D-038 | `history` = rendered angle per frame (planes and fusion share one signal; no sparse step interpolation) | AUDIT-FUSION MEDIUM-1, LOW-1 | Fixed + unit test |
| D-039 | Fusion timestamp = rVFC `captureTime` → `presentationTime` → callback time (source shown in diagnostics); MediaPipe gets its own monotonic timestamp | AUDIT-FUSION HIGH-1 | Fixed; device clock behaviour UNVERIFIED |
| D-040 | `lostSince` set on ANY exit from tracking; re-acquisition blends 300 ms from the displayed eye | AUDIT-FUSION MEDIUM-2 | Fixed + unit tests `eye-hold` |
| D-041 | Fusion tests rewritten with hand-derived ground truth (θ = 90/120/180°, gap + pitch, lower-plane camera) in addition to inverse-consistency tests | AUDIT-FUSION #6 | Fixed |
| D-042 | IMU: average gravity vector (not angles); fresh-pitch (≤ 300 ms) + level check for wizard captures; passive listener kept; re-select after permission | AUDIT-HINGE M2, M3, L6 | Fixed |
| D-043 | `registerPlugin('Foldable')` fallback; access path still UNVERIFIED until the wrapper is built | AUDIT-HINGE M7 | Partially addressed |
| D-044 | CameraEngine start generation token: a getUserMedia resolving after stop()/another start() is stopped immediately | AUDIT-UDC HIGH-1 (privacy) | Fixed |
| D-045 | Framing test: ~60 estimates spread over the whole duration; travel in normalised width ≥ 10 %; background texture minimum → INCONCLUSIVE; wider body mask; duration-correct progress; reset on camera change | AUDIT-UDC HIGH-2, MED-1, LOWs | Fixed + unit tests |
| D-046 | Face light AUTO driven by detection rate + low light (not combined confidence) | AUDIT-UDC MED-2 | Fixed + unit test |
| D-047 | Camera identity: unassigned explicitly-picked devices never inherit the main profile; v3 migration writes only `inner`; one device per role; preview follows stream; A/B counts the mode actually applied and resets on camera change; export omits deviceIds | AUDIT-UDC MED-3/4/5, LOWs | Fixed |
| D-048 | Lower-plane camera default measured from the fold | AUDIT-HINGE L4 / AUDIT-FUSION LOW-2 | Fixed + unit test |
| D-049 | CI test job on `ubuntu-latest` instead of macOS | CI run 48523218232 was cancelled because no hosted macOS arm64 runner was acquired (capacity). Linux runners run Playwright Chromium + WebKit equally; neither has a GPU. Device testing remains the only performance reference | Accepted |

## Directive 02 decisions
| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-050 | Device recognition from layout viewport + DPR + segments/posture with confidence; never `screen.*` alone; confirmed Duo forces dual | RC-01 (stale `screen.width` 466 → single plane) | Accepted |
| D-051 | mmPerCssPx 0.1658 (DERIVED from 669 CSS width); v4→v5 migration replaces only the old default | RC-05 (7 % error) | Accepted |
| D-052 | Off-centre lens mount model + orientation-based camera-half up/down + one-tap side | RC-02; Owner observation | Accepted |
| D-053 | Axis auto-calibration: rotation from facial geometry, mirroring from one guided motion | a still image cannot reveal mirroring | Accepted |
| D-054 | Bend arc rendered as plane continuation (not black) | Virtual Observer showed a black stripe through the object | Accepted |
| D-055 | Stage at 15 % of lower-display depth; viewing-volume score includes binocular conflict; comfort 30–55 cm | RC-09 (mean-conflict figures of that time) | **Superseded by D-061** (stage 28 %, worst-point conflict; values in docs/evidence/geometry/RECOMMENDATION.json) |
| D-056 | SCENE 00 is the default and the acceptance scene; Geometry Lab is developer-only | RC-06/07 | Accepted |
| D-057 | Recommended hinge angle is computed (current value: values generated in `docs/evidence/geometry/RECOMMENDATION.json` (written by the unit test; never hand-copied)), not hard-coded | Directive §7 step 2 | Accepted |
| D-058 | Consumer UI 繁中; sliders/diagnostics/lab in Developer Mode only | Directive §13 | Accepted |
| D-059 | Virtual Observer code-split and loaded only on demand | keeps the consumer bundle unchanged | Accepted |
| D-060 | Profile switch applies that profile's physical defaults | found by e2e (Duo selected with desktop lens values) | Accepted (found by testing) |
| D-061 | Review round 1 fixes: stage 28 % depth, object 0.8 × upper display, pedestal, key light from behind, floor clipped to the lower display, self-shadow/specular/rim; worst-point conflict scoring; absolute "good" threshold; fold estimate from the known panel (not `screen.height`); landscape/split-view/visibility/ASSUMED-angle readiness checks; axis decided in the newly voted rotation; v4 x=0 migrates to the model; per-panel axis validity; contradiction check; consumer-only scenes/toasts; per-plane clipping fault; pipeline & estimated-fold faults; sensitivity sweep; generated evidence summary; EXPECT_SHA mandatory + CI live job | Reviewers A–E (2026-12-10) | Accepted |

## Directive 03 decisions
| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-062 | Replace the time-phase axis calibration with a motion/stability state machine + independent validation; `AXIS_CAL_VERSION` 2 | confirmed counterexample (reaction delay ⇒ confident wrong mirror) | Accepted |
| D-063 | Stillness measured in camera TIME (≥ 350 ms), validation measured from its own start | found by the 4800-case matrix (152 slow 60 Hz cases unfinished) | Accepted (found by testing) |
| D-064 | Direction self-check is user-confirmed; "reversed" reruns calibration (no sign flip) | Directive 03 §4 | Accepted |
| D-065 | Old axis calibrations invalidated on load; all other settings kept | Directive 03 §4 | Accepted |
| D-066 | Reference Stage replaces the pure-black proof as the default; black kept as a control | Owner: no dots ⇒ no depth; reference video frames (surface dots) | Accepted |
| D-067 | Default backdrop 混合點陣 (hybrid), default hero 靜止角色 | combines a fixed floor reference with world-space depth; the Owner can switch in one tap | Accepted (Owner may change) |
| D-068 | READY requires latency, lighting, camera identity, 3-D position score and axis checks; simulation never READY | audit F-01 … F-05 | Accepted |
| D-069 | Live verification uses the consumer flow; engineering e2e tests use `?hero=geometry&backdrop=black` (Directive 02 control) unless testing the stage | F-06; deterministic pixel tests | Accepted |
| D-070 | Perceptual straight-line alignment for the lens-to-fold distance (0–45 mm) | F-07; reference video suggests ≈ 37 mm (INFERRED) | Accepted |

## Review 2026-12-22 (`docs/REVIEW_2026_12_22.md`)

| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-071 | The service worker serves the **app shell cache-first** (was: network-first) | A page from the network on the old worker's cache mixed two versions (old WASM / model under new code) and could not start on a stalled connection. The cost — a new version needs one tap — is what the update notice already asked for | Accepted |
| D-072 | Precached files carry a **content hash**: unchanged files are taken over, downloads are checked | An update downloaded 31.9 MB for a one-line change; a stale CDN answer could be cached for good | Accepted |
| D-073 | Another viewport **suspends** the screen-centre correction, only a changed physical scale erases it (refines D04 F3) | Unfolding, rotating or opening the app on the outer display is normal use of this phone | Accepted |
| D-074 | No Content-Security-Policy; imported models may only load their own data | A wrong rule could stop WASM or the camera on a device that cannot be tested here; the import is the one path to another host | Accepted |
| D-075 | An ordinary phone / tablet / computer calibrates with the **camera steps** (axis, centre, direction); the quick visual steps are dual-screen only | They judge straight lines and a flat ground across a fold | Accepted |
| D-076 | Single-screen stage at **33 %** of the height (was 16 %), garden ground up to the lower window edge | The controls live under the character's feet; 16 % left them 130 px | Accepted (Owner may change) |
| D-077 | Calibration steps never show a garden, whatever scene is chosen | It covered the lines the person has to judge | Accepted |

## Upgrade U1 (`docs/UPGRADE_U1_SPEC.md`)

| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-078 | Character textures ship as **WebP**; what is not a plain colour picture only with identical pixels | 35 – 51 % less to download; three.js reads it without a new decoder, also in the version before | Accepted (look: Owner may change) |
| D-079 | The show lights a character the **same on every stage**; the cyan rim is for engineering objects only | It bleached the character on the default stage | Accepted (look: Owner may change) |

## Upgrade U2 (`docs/UPGRADE_U2_SPEC.md`)

| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-080 | 光之舞台: wall and floor lie **on the glass**, not in the space behind it | Right from every angle, for both eyes and with any calibration; the character stands out in front of it | Accepted (look: Owner may change) |
| D-081 | A drag that starts anywhere **below the crease** turns the character (was: only on the character) | A finger on the character hides it; the lower glass is the natural place | Accepted (Owner 「Go」, 2026-12-24) |

## Review 2027-01-01 (`docs/REVIEW_2027_01_01.md`)

| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-082 | A folded stage on a phone turned on its side shows **請將手機轉返直向** instead of a picture; side-by-side segments are never wall and floor | The real crease then runs top to bottom: every picture drawn there is wrong. The calibration is kept and the show goes on by itself in portrait | Accepted (Owner 「修」, 2027-01-01) |
| D-083 | When one tab takes an update, hidden tabs reload and a visible tab is **asked** | The old files are gone for every tab; a page being looked at is not interrupted | Accepted (Owner 「修」, 2027-01-01) |
