# Directive 05.1 Implementation Report (2026-12-11)

Spec: `docs/DIRECTIVE_05_SPEC.md` (single authoritative source). Status vocabulary: SPECIFIED · IMPLEMENTED ·
TARGETED_TESTED · PREVIEW_DEPLOYED · FULL_REGRESSION_PASSED · LIVE_VERIFIED · OWNER_ACCEPTED.
GATE-R7 (Owner on-device acceptance) stays **DEVICE_VALIDATION_PENDING**. This report does not claim naked-eye 3D has been achieved.

## 1. Delivery identity
| Item | Value |
|---|---|
| Implementation commits | `22b5568` (D05.1) · `f77387b` (T1a perf + test timing) · `3dcf363` (L4 segmented-download fixture) · `4a5b3f5` perf probe — branch `feat/directive-05`, head see §9 |
| PR | #10 https://github.com/penny323mo/spatial-hologram-webapp/pull/10 |
| Merge / deploy / live verification | see §9 |

## 2. Requirements and status
| ID | Content | Status |
|---|---|---|
| U1–U3 | 開始 → 場景 → 角色 + 動作 → 設定 → 開始預覽; one-row show bar, never over the character; hide / back / pause / replay | IMPLEMENTED · TARGETED_TESTED |
| C2 / O1 | Faces the viewer, eye contact (eyes first, then head, natural range), blink, breathing, smile; touch rotation AC-01…AC-10 | IMPLEMENTED · TARGETED_TESTED (SIMULATED EYE) |
| L1–L6 | 6 built-in characters (Seed-san, Mint twin-tail, 千駄ヶ谷 篠, Vivi, Vita, 渋), licence ledger, download progress, cache, remembered choice, GPU release | IMPLEMENTED · TARGETED_TESTED |
| W1 | 一直望住我 switch (方向 strip + 設定 step; remembered) | IMPLEMENTED · TARGETED_TESTED |
| S1 / S2 | Show mode hides posts / spheres / dots; natural decor | IMPLEMENTED · TARGETED_TESTED |
| S3 | Upper and lower meadow are one consistent meadow | IMPLEMENTED · TARGETED_TESTED; look → Owner |
| S4 | No decor during calibration steps or on the geometry validation stage | IMPLEMENTED · TARGETED_TESTED |
| V1 | Virtual Observer validates both the clean stage and the decorated consumer stage | IMPLEMENTED · TARGETED_TESTED |
| V2 | Butterfly occlusion: differential measurement + negative control | IMPLEMENTED · TARGETED_TESTED |
| T1a | No meadow rebuild / shader recompile per adaptive-quality step; decor materials persist | **IMPLEMENTED · TARGETED_TESTED**; heat effect DEVICE_VALIDATION_PENDING |
| T1 | FPS cap · tracking rate · `setQuality()` · shadow tiers · paused rendering · actual phone heat | **SPECIFIED · OPEN** (see §7) |
| G1 | Risk-based CI: changed-file selection, fail-closed targeted mode, Full Regression only as manual release acceptance | **IMPLEMENTED** (PR #11, #12, #13 → main `ba6240b`) |
| Miku | Five BOOTH Miku models | Not used: login required and redistribution prohibited / not granted (`docs/ASSETS.md`) |

## 3. Acceptance results (targeted, local, Mac mini)
| Verification | Result |
|---|---|
| Unit tests | 281 / 281 |
| tsc | clean |
| Affected e2e (duo-webkit + duo-chromium) | d05-experience, butterfly-garden, character-motion, screen-centred-setup, show-controls: all pass (see §4 for the classification of `character-motion:122`) |
| Virtual Observer (10 tests) | 10 / 10 |
| Full regression | this PR's CI run (§9) |

## 4. Final classification of the original 10 E2E failures
| # | Test | Classification | Root cause | Resolution |
|---|---|---|---|---|
| 1, 8 | butterfly-garden occlusion (chromium, webkit) | Measurement interference | The newly added stone-lantern point light lit the character's brown belt warm orange; it fell inside the "monarch orange" colour range (0.009 > 0.005) | Lantern PointLight removed (it also caused the meadow colour step), so base = 0 again. The **original absolute limits are kept unchanged**, with a differential measurement and a negative control added |
| 2 | character-motion:122 tap reaction (chromium) | Flaky / not reproduced | Hit-test logic is identical to `main`. Under heavy parallel load: 6/6 + 18/18 passes, and 6/6 with a 3 s delay hypothesis test | No change to the test or its limits. Root cause **未確認**; kept on watch |
| 3, 9 | character-motion:145 import then 切回原裝角色 (chromium, webkit) | Obsolete test expectation | The D05 character library replaced the `character-back` button with the Seed-san chip | Test switched to tapping `character-builtin` (same assertions) |
| 4–7 | screen-centred-setup :97 / :163 / :184 / :199 | Product regression | Presentation decor (2800 grass blades, 2048 shadow map) also rendered during calibration steps, slowing frames and adding visual clutter | S4: no decor while the centre target is shown; all 4 pass |
| 10 | virtual-observer:28 outside 918 > 473 | Product regression | `?hero=geometry` (the engineering validation stage) still showed the meadow, so meadow pixels counted as "outside the displays" | S4: no decor on the geometry stage; V1 adds separate validation of the decorated stage |
| (new) | virtual-observer:153 viewing-path validator (0.888 > 0.6) | Measurement interference | `hero=static` + consumer calibration = decorated stage; the meadow was painted white in the silhouette, so IoU was dominated by the ground | V1: decor rendered as black occluders; passes (limits unchanged) |

Unresolved: none (#2 is flaky / not reproduced, root cause 未確認).

## 5. S3 meadow visual regression
Root causes (measured, not guessed): ① Standard (specular) materials made shading view-dependent; the upper display sees the back meadow at a grazing angle against the back light and gets a pale yellow sheen. ② Per-face normals + double-sided rendering made back-lit blades black from above. ③ The cyan character rim light and the lantern point lights pooled only on one terrace. ④ The 0.42 U bare patch around the character read as a flat floor.
Fix: Lambert diffuse floor + grass; blades two-sided with the up normal; one palette; on the meadow the rim light is off and the frontal directional fill (1.0) lights the character's front instead; lanterns glow by their emissive window only; bare patch 0.2 U.

Diagnostic tool `tools/meadow-diagnostic.mjs` (repeatable; any build URL; fixed viewpoint eye [0, 0.25, 0.42], same lighting, webkit 626×860 @2x):

| Metric | Before (b642b2e, the version the Owner tested) | After |
|---|---|---|
| Upper meadow mean RGB | (60.7, 111.6, 94.9), teal-tinted | (79.6, 112.6, 52.8) |
| Lower meadow mean RGB | (58.5, 117.3, 94.9) | (77.3, 116.1, 49.8) |
| Luminance mean / std, upper | 99.6 / 47.8 | 101.3 / 38.1 |
| Luminance mean / std, lower | 103.2 / 39.9 | 103.0 / 28.5 |
| Dark-pixel ratio (L < 35), upper | 7.4 % (black blades) | 12.3 % (black lantern + branch leaves + cast shadows; these objects do not exist in before; no black blades) |
| Dark-pixel ratio (L < 35), lower | 10.7 % (black blades) | 5.1 % (character / flower cast shadows) |
| Fold bands (34 px above / below), median | (48,101,92) vs (61,119,95) | (86,128,53) vs (87,128,53) |
| **Fold ΔE76** | **11.3** | **0.4** |

Gate e2e `meadow: same colour just above and just below the fold`: fold cut into 20 segments; median step (−1, 0–1, 0) / 255, R/G 0.003 (limit ≤ 14 per channel, R/G < 0.08). Shadows and depth kept (screenshots `meadow/`).
Screenshots: `meadow/meadow-before-b642b2e.png`, `meadow/meadow-after.png`, plus a chromium set; intermediate state `meadow/meadow-intermediate-rim-off.png`.

## 6. V2 butterfly occlusion / V1 Virtual Observer
- Occlusion (chromium / webkit): front 0.092 / 0.094 (> 0.05), behind 0 / 0 (< 0.005), base 0 / 0.
  **Negative control**: butterfly forced to ignore depth and draw through the character → leak 0.110 / 0.097. Detected (≥ 0.005 and > 0.05).
- Virtual Observer (limits unchanged):

| Stage | Reconstruction (88 cases) min IoU | Outside the displays (≤ 135°) | Fault injection (36 cases) max IoU |
|---|---|---|---|
| Clean geometry reference stage | 0.9745 (≥ 0.95) | 0 | 0.831 (< 0.90, all detected) |
| Actual decorated consumer stage (character + meadow + lanterns + branch) | 0.9602 (≥ 0.95) | 0 | 0.794 (< 0.90, all detected) |

Data: `observer/*.json`, example `observer/decor-ok-left5-110.png` (left = ground truth, middle = physical-screen reconstruction, right = overlap).

## 4b. CI run 48800566944 (full regression, PR #10) — 270 tests: 179 passed · 13 failed · 71 skipped · 7 did not run · 53.4 min → **FULL_REGRESSION_FAILED** (history kept)
Categories: A product defect · B rendering performance · C test design / timing · D CI environment limit · E unconfirmed.

Key evidence (perf probe `tests/e2e/perf-probe.spec.ts`, recorded not asserted, same show stage):

| Runner / engine | GL | Buffer | ms / frame (show · no decor · no character · no shadows) |
|---|---|---|---|
| CI chromium | SwiftShader (Subzero) software | 626×860 (quality already at level 1) | 499–744 · 268 · 225 · 473 |
| CI webkit | software (WebKit masks the string) | 1252×1720 | 175–308 · 139 · 74 · 136 |
| Mac mini chromium headless | SwiftShader (LLVM) software | 1252×1720 | 103–118 · 56 · 79 · 95 |
| Mac mini webkit | Apple GPU | 1252×1720 | 2–3 |

Easing in the app advances at most 0.1 s per frame, so at ≥ 0.5 s / frame each animation second costs ≥ 5 wall seconds.

| # | Test (project) | Cat. | Evidence / root cause | Resolution | Targeted result |
|---|---|---|---|---|---|
| 1 | butterfly A–F → 重新播放 (chromium) | D + B | Click / attribute time-outs only; CI chromium show stage 0.5–0.75 s / frame | none (thresholds and timeouts unchanged) | local chromium + webkit PASS · CI webkit PASS · **CI chromium FAIL (D)** |
| 2 | U1 (chromium) | D + B | as #1 | — | same as #1 |
| 3 | U2 (chromium) | D + B | as #1 | — | same as #1 |
| 4 | AC-01 (chromium) | D + B | `mouse.move` time-out | — | same as #1 |
| 5 | AC-05 (chromium) | D + B | `click` time-out; re-run: easing 0.99955 vs > 0.9999 when time ran out | — | same as #1 |
| 6 | AC-07 follow 0.403 vs < 0.05 (chromium) | C, then D | 5 wall seconds = < 1 s of animation on CI (dt cap 0.1 s / frame) | waits counted in animation time (`animWait`), same 5 s, same limits | local PASS · CI webkit PASS · CI chromium time-out (D) |
| 7 | AC-09 (chromium) | D + B | `mouse.move` time-out | — | same as #1 |
| 8 | library (chromium) | D + B | `evaluate` time-out; re-run time-out again | segmented-download fixture (see #12) | local PASS · CI webkit PASS · CI chromium time-out (D) |
| 9 | 一直望住我 0.0403 vs < 0.03 (chromium) | C, then D | target computed from the eye BEFORE the frame sampled the new one, plus wall-clock wait | target from the eye in use; animation-time wait; limit 0.03 unchanged | local PASS · CI webkit PASS · CI chromium time-out (D) |
| 10 | decorated Observer reconstruction 420 s (chromium) | D + B | 88 decorated renders at 0.5–0.75 s each plus mask passes; local 35.5 s | none (timeout NOT extended) | local PASS (min IoU 0.9602) · **CI chromium time-out again (7.2 min)** |
| 11 | AC-05 yawGoal π/2 vs null (webkit) | C | yaw easing needs ≥ 9 frames; CI frames > 0.55 s → not done in 5 wall s | animation-time wait, same 5 s | **CI webkit PASS** |
| 12 | library progress 1 vs > 1 (webkit) | C | a localhost transfer can arrive in one progress event | controlled segmented download (real bytes, 16 chunks × 60 ms, Content-Length) on both engines; ORIGINAL limits (> 1 event, min < 1) | **CI webkit PASS** (run 48823225721); local both PASS |
| 13 | depth-refs:119 contact shadow 27.78 vs < 16.23 (webkit) | E | on = 27.78 vs off = 20.23 once on CI webkit; local 14.17 / 20.23 at every quality level, 6 / 6 | none | **CI webkit PASS** (run 48818626832); root cause 未確認 |
| — | 7 did not run (serial after #10): decorated fault injection, sensitivity sweep, binocular, movement sequence, viewing path, dynamic VRM, crease sweep | D (blocked) | serial mode stops after #10 | — | local chromium 10 / 10 PASS (9.5 min); **CI: did not run again (blocked by #10)** |

A (product defect) found while investigating heat: every adaptive-quality step relaid out the whole scene → the meadow was disposed, rebuilt and 7 shaders recompiled (5 rebuilds and 9 new programs in 15 s). Fixed (T1a). It added stalls to every show-stage case but was not the main CI cause (chromium still times out after the fix).

Status: **TARGETED_TESTS_PASSED on webkit (CI) and on both engines locally; CI chromium show-stage cases NOT PASSED (D — software GL on the runner); FULL_REGRESSION_NOT_RUN** for the fixed version.

## 7. Thermal optimisation status (T1: all OPEN)
| Item | Current state | Status |
|---|---|---|
| Mobile FPS cap | None; rAF runs every vsync (ProMotion can reach 120 Hz) | OPEN |
| Face-tracking rate | 30 Hz (20 Hz at the lowest quality level), adaptive by performance; no heat- or idle-based reduction | OPEN |
| `ProofScene.setQuality()` | Empty function, has no effect (only global shadowMap on/off and pixelRatioCap apply) | OPEN |
| Reflection cost | In show mode (black backdrop / meadow) the reflection pass does not run, so it costs nothing; ProofScene does not follow the quality setting | Partial · OPEN |
| Shadow resolution | 2048 with the meadow, 1024 otherwise; not tiered by quality | OPEN |
| Idle / background | Home screen suspends the render loop; while paused it still renders every frame; on hidden the rAF is stopped by the browser | OPEN |

Performance comparison (chromium software GL, relative only; device fps / temperature / power 未確認):

| | Before b642b2e | After |
|---|---|---|
| ms / frame | 120.9 | 127.5 (+5 %) |
| draw calls | 83 | 70 |
| triangles | 99.8k | 107.3k (adds lanterns, branch, 2800 blades) |

T1a (implemented): 15 s of quality stepping 6 → 0 on the show stage — meadow rebuilds 5 → 0, new shader programs 9 → 2, mean ms/frame 117.4 → 104.5 (chromium SwiftShader, relative only).
Frame cost by component (perf probe, §4b): the meadow decor is about half of the show-stage frame and the character about half on software GL; the scene does not shed load at lower quality levels (`setQuality()` empty) — T1.
Remaining T1 items stay OPEN; the effect on the phone's heat is DEVICE_VALIDATION_PENDING.

## 8. Remaining issues
- T1 thermal (P0): FPS cap, tracking rate, `setQuality()`, shadow tiers, paused rendering, phone heat — OPEN.
- CI chromium show-stage cases cannot complete on the GitHub runner's software GL (§4b, D); decorated Observer + 7 serial cases verified locally only.
- depth-refs:119 one-off CI webkit reading: root cause 未確認.
- `character-motion:122` occasional failure: root cause 未確認.
- Evidence videos (`*.mp4`) were recorded before the S3 lighting fix; they show rotation / eye-contact behaviour, the meadow look is out of date.
- Meadow look, character lighting, eye contact, rotation feel: all pending Owner device validation.
- 05.2 湖畔花火 not started (no redistributable yukata VRM yet).

## 9. CI, deployment, live verification
| Run | Scope | Result |
|---|---|---|
| 48800566944 | full regression, `22b5568` | FULL_REGRESSION_FAILED (§4b) |
| 48818626832 | targeted: d05-experience · butterfly-garden · depth-refs:119 · virtual-observer, both engines, `f77387b` (20.7 min) | 27 passed · 10 failed (all chromium, D) · 7 did not run · webkit all PASS |
| 48823225721 | targeted: perf probe + library, both engines, `4a5b3f5` (4.1 min) | webkit library PASS (original limits); chromium library time-out (D); probe recorded |
| 48820565500 | main push `ba6240b` (PR #13, G1 fail-closed) | deploy success · verify-live **37 / 37** (live = `ba6240b`, product still pre-D05) |
| 48828329756 | PR #10 merged → main `6ef9dc0` (Owner one-time exception for prototype deployment, 2026-12-12) | build 19 s · deploy success · verify-live **37 / 37** · live `build-info.json` sha = `6ef9dc0` · SW cache `spatial-hologram-2011baecd61f` (one versioned cache, old cleaned) · 6 VRMs + thumbnails served · **DEPLOYED · LIVE_VERIFIED** (lightweight) |

Product code identity: `git diff f77387b 8804e3e -- src public index.html vite.config.ts package*.json tsconfig.json` is empty — the merged head differs from the verified build only in workflow, docs, tests and the G1 script.

Status: LOCAL_TARGETED_TESTS_PASSED · CI_WEBKIT_TARGETED_PASSED · CI_CHROMIUM_TARGETED_FAILED (D + B — software GL on the runner AND a heavy show stage; not closed as a pure environment issue) · FULL_REGRESSION_FAILED (`22b5568`, history) · FULL_REGRESSION_NOT_RUN (fixed version) · OWNER_APPROVED_PROTOTYPE_DEPLOYMENT (one-time, not a permanent relaxation) · DEVICE_VALIDATION_PENDING
GATE-R7: DEVICE_VALIDATION_PENDING.

## 10. Post-deployment fixes and T1 Phase A (2026-12-12)
| Item | Result |
|---|---|
| 方向 strip dead (Owner) | Root cause: developer mode keeps the fixed reference angle (AC-09) yet offered the buttons. Fix: locked strip says why, disables, one-tap unlock — PR #14 `0805cb3`, live 37/37 |
| Drag does not rotate (Owner) | Reproduced with real touch events: same developer-mode cause. Fix: notice with 「關閉開發者模式」 action — PR #15 `96c9373`, live 37/37 |
| T1 Phase A | PR #16 → `2ca455a`, live 37/37. T1-1 cap 30/60 · T1-1b budget-based quality · T1-6 paused-idle · T1-7 hidden lifecycle · T1-9 diagnostics |
| Phase A measured (webkit Apple GPU, same stage/view, 10 s each) | active: 60 → 30 renders/s, main-thread CPU 238 → 165 ms/s · paused + still: 60 → 0 renders/s, CPU 229 → 3 ms/s |
| Tests | unit 290 / 290 · t1-thermal 9 / 9 local, CI webkit all pass · affected specs local 133 + 2 (chromium load, pass alone) · CI webkit targeted 42 + AC-07 |
| AC-07 on CI webkit | borderline vs its 60 s timeout in every version (59.6 s before T1; 51.5 s pass and one time-out after) — D (runner speed; CI webkit frame 175–384 ms across runs) |
| Not covered automatically | the consumer 「有新版本 — 重新載入」 notice (the previous-release fixture predates it; its `applyUpdate()` path is tested) |
Status: TARGETED_TESTS_PASSED (webkit CI + local) · FULL_REGRESSION_NOT_RUN · DEPLOYED · LIVE_VERIFIED · device heat DEVICE_VALIDATION_PENDING. Phase B (quality tiers, grass LOD, shadow tiers), C (tracking rate), D (device run) OPEN.

## 11. T1 Phase A — independent review corrections (2026-12-12)
PR #17 → `c4833c0`, live 37/37. Spec § T1 "Phase A — independent review corrections".
| Item | Before (reproduced) | After (measured / tested) |
|---|---|---|
| R01 HIGH per-state statistics | only a 240-interval window; settings + export moved the median to 50 ms | `Telemetry.phases` (bounded histograms) per active / paused / covered / home / setup / background. Live webkit: active 13.2 s · 29.6 fps · median 33.1 · p95 36.1 ms; covered 3 s · 50.1 ms apart. Unit: 20 min at 30 and 60 fps then settings + export → active figures exact |
| R02 HIGH camera races | A: hidden page kept an active stream; B: `active` with 0 tracks | deterministic deferred-promise unit tests 4/4 (A, B, release during play, repeated visible → one start); stale streams stopped; model loads if a released first start never did |
| R03 MED frame cap | 80 Hz/60 → 80 · 100 Hz/30 → 33.4 · 90 Hz/60 → 81.5 · 80 Hz/30 → 26.7 · 100 Hz/60 → 50 fps | 30.0 / 60.0 on 60 / 75 / 80 / 90 / 100 / 120 Hz and dynamic switching (unit 14/14) |
| R04 MED stale diagnostics | paused-still 8 s: renderFps 31, perf.fps 31 | 0 / 0, evaluated at query time, query draws nothing |
| R05 MED cold-start home | 292 renders / 10 s, loop running | 0 renders, loop stopped after the first frame; start show → one loop |
| OBS camera jitter | — | paused (webkit): ≤ 0.05 mm noise → 0 renders/s; alternating 0.1 / 0.5 mm → 30 renders/s (no idle saving). Real filtered camera noise 未確認 → read `history.paused.projectionUpdateHz` from the Owner's device report. Threshold unchanged |
| Test precondition | depth-refs contact shadow relied on a loop frame after scene-API changes on a paused show (main 5/6, branch 2/6) | one scene frame before its direct render: 8/8 + 16/16; Virtual Observer harness sets `app.homeIdle = false` (3 home-dependent cases pass) |
Status: TARGETED_TESTS_PASSED (CI webkit 19/19; local unit 312/312, affected specs 176 + 2 load time-outs passing alone) · FULL_REGRESSION_NOT_RUN · DEPLOYED · LIVE_VERIFIED · device heat DEVICE_VALIDATION_PENDING.

## 12. T1 Phase A — review follow-up R06 … R08 (2026-12-12)
PR #18 → `3e30178` and PR #19 → `8bf2784`, both live 37/37.
| Item | Before | After |
|---|---|---|
| R06 HIGH camera start exceptional paths | 4 deterministic races fail on `c4833c0`: (A) ended during start → `active`, 0 tracks; (B) revoked during start → `active`; (C) `play()` rejects → stream live, srcObject attached; (D) an old track's `ended` set the NEW stream's state to `ended` | 8 / 8 pass (R02 cases kept) |
| R07 MED per-FPS statistics | 30 → 60 → 30 session = one mixed active figure (42 fps in the unit scenario) | `history.byTargetFps`: 30 group 30 fps · median 33.3 ms; 60 group 60 fps · median 16.7 ms; tracking Hz per group; covered / background outside; whole-session kept |
| R08 MED paused redraw | paused, 0.1 mm once a second: 30 renders / s (unit 120 s; Owner simulation 3600 / 120 s) | unit 1.0 / s, e2e webkit 1 / s, live webkit 1 / s — every change drawn on its frame; easing (一直望住我) drawn until converged; UI dirty keeps 2 s |
| R08 follow-up (found on live `3e30178`) | live 6.9 renders / s: 2 service-worker `offline` status events each opened 2 s | status-only events no longer mark the stage dirty → live 1 / s with the same events |
| Jitter diagnostic (paused, alternating noise at 30 Hz, webkit) | — | 0 / 0.02 / 0.05 mm → 0 renders / s; 0.1 mm → 26.3; 0.5 mm → 22.7 (each sample is a real ≥ 0.05 mm update, drawn). Threshold unchanged. `eyeMotion` p50 / p95 per source + idle ratio now in the report |
Tests: unit 323 / 323; directly related e2e 10 + 21 (+5 engine skips) + 8 + 6, all local; CI webkit targeted 2 + 1. Not run: 19-spec set, Virtual Observer, FULL_REGRESSION. Device heat DEVICE_VALIDATION_PENDING.

## 13. T1 Phase B — quality ladder, grass LOD, shadow tiers (2026-12-12)
PR #20 → `79d9df5`, live 37/37. Spec § T1 "Phase B — quality ladder".
| Level | Before (chromium software GL, ms / frame) | After | Triangles before → after |
|---|---|---|---|
| 7 高 | 123.9 | 129.8 (same config; noise) | 315k → 315k |
| 6 (auto start) | 122.7 | 109.1 | 315k → 298k |
| 4 中 | 116.4 (blob shadow) | 97.5 (1024 shadow map) | 223k → 290k |
| 1 低 | 86.1 | 56.5 | 223k → 197k |
L1 / L7: 69 % → 44 % (≤ 50 % acceptance met). CI Linux webkit (slow GL): 224 → 195 → 117 ms (levels 7 / 4 / 1). Local Apple-GPU webkit: 2–3 ms at every level (not rankable; recorded).
Component costs (level 7, chromium): grass ≈ 39 ms (2800 / 1400 / 700 → 127 / 108 / 99), character ≈ 43, ground ≈ 15, shadow pass ≈ 16, pixel ratio 2 → 1 ≈ 30, shadow-map size ≈ 0 on software GL (device GPU saving 未確認).
Foot contact shadow on the REAL character-on-meadow stage, every tier, ground ring around both feet (luminance on vs off): 2048 80–82 / 115–116 · 1024 81–83 / 116 · 512 81–84 / 116 · blob 81–84 / 101–105 (both engines + CI webkit). blob → map → blob toggling verified (no stale / lost shadow).
Test note: the frame-cost comparison is CPU-bound on software GL; with this file's contact test running beside it in another worker, level 4 measured slower than 7 twice (139.6 vs 129.5) — run alone 93 vs 122. The file runs serially; the ladder itself measured alone is monotonic.
Status: TARGETED_TESTS_PASSED (unit 323; t1-quality 4/4 local + 2/2 CI webkit; affected 16/16; VO decorated 2/2) · FULL_REGRESSION_NOT_RUN · DEPLOYED · LIVE_VERIFIED · device heat DEVICE_VALIDATION_PENDING. Owner look at the per-tier screenshots (test attachments) OPEN. Phase C (tracking rate) OPEN.

## 14. T1 R09 – R12 — dynamic viewpoint, calibration sensitivity, filter / scheduler, blob shadow (2026-12-12)
PR #21 → `c6fb5e2`, live 37/37; live probe: level 3 → 2 → 3 = cast / pass / bound maps true·true·1 → false·false·0 → true·true·1; filter deadband 30 mm/s, TrackGate present. Spec § T1 "R09 – R12".
Model (unit, synthetic — not a device measurement): true eye → independent camera → existing estimator → filter → render eye (camera 30 fps, render 60 Hz) → both planes → TRUE-eye observer; reference = fixed 63.2 mm vertical line (character pose excluded).
| Case (left lens) | Old: lag mm / tilt° / shin° / settle ms | New |
|---|---|---|
| Still centre, ±50, ±100 (both lenses) | 0 / 0 / 0 | 0 / 0 / 0 (centre kept) |
| 50 mm/s | 7.4 / 0.70 / 2.00 / 283 | ≈ 4 / 0.38 / 1.1 / ≤ 50 |
| 100 mm/s | 14.7 / 1.38 / 3.96 / 383 | ≈ 6.3–7.1 / 0.59–0.66 / 1.7–1.9 / ≤ 50 |
| 200 mm/s | 28.2 / 2.64 / 7.58 / 450 | ≈ 10–11 / 0.95–1.02 / 2.7–2.9 / 17 |
| Sudden reversal 150 mm/s (+33 ms processing) | 25.1 / 2.36 / 6.76 / 450 | ≈ 16 / 1.5 / 4.3–4.5 / ≤ 83 |
| Overshoot (every case) | 0 | 0 |
| Still jitter σ / step p95 / tilt p95 (0.3 – 2 px) | — | ≤ 1.02 × old / + ≤ 0.002° |
Rendered (Virtual Observer eyeErr = those lags, centre and ±100 mm, both directions, both engines + CI webkit): IoU still 0.991–0.993; moving old 0.59–0.79 → new 0.79–0.89; centroid error old 0.11–0.22° → new 0.05–0.09°.
Scheduler (60 s clocks): 30 fps / 20 Hz 15 → 20 Hz; 24 / 20 12 → 20; 30 ± 2 ms / 30 15 → 30; no frame twice; no burst. Phase C gate (model): 100 mm/s tilt 0.59° @30 Hz → 0.93° @20 → 0.92° @15; reversal 1.04 → 1.49 → 1.61°, settle 17 → 83 ms ⇒ lower rates only while still. Ladder level 0 (20 Hz) unchanged = risk.
Prediction (bounded, cancel on stop / reversal) measured: ≈ 20 % less lag, 0.9 – 5 mm overshoot, more off-axis jitter → not adopted.
R10 sensitivity (centre baseline applied, still at ±100 mm; all 0° at the centre): hinge 5° → 1.5° / 1.6° shin; HFOV 6° → 1.3° / 3.6°; lateral scale 10 % → 0.9° / 2.6°; head turned to the stage from +100 mm → 11 mm / 34 mm eye error, 0.3° / 0.8° (worse away from the lens); IPD 4 mm, from-fold 5 mm ≤ 0.04°; inset, screen ±3 % ≤ 0.05°. Calibration tilt keeps its sign per SIDE; lag tilt flips with the DIRECTION of motion.
R12: old build (pixel-exact lower display, 1,076,720 px): blob = 512 (136,661 px of cast shadow vs the no-shadow reference; 148,737 after the light moved). New: blob vs reference 0 px; 512 → blob → 512 = 0 px; after the light moves 0 px residue; contact blob alone at blob tier 94 vs 116. One material recompile per map ↔ blob switch (cost not measured). Phase B note corrected: L1 ≤ 50 % of L7 is chromium only; Linux webkit 117 / 224 = 52.2 % recorded, not met.
Status: TARGETED_TESTS_PASSED (unit 399; t1-quality 4/4; t1-viewpoint 2/2; affected 12 + 4 skipped; CI webkit 2/2) · FULL_REGRESSION_NOT_RUN · DEPLOYED · LIVE_VERIFIED. OPEN: device check of the tilt while moving / reversing (DEVICE_VALIDATION_PENDING); real tracking noise level; estimator yaw correction (bearing term) pending the face-transform yaw sign on the device; Phase C.

## 15. T1 Phase C + review follow-up R13 – R15 (2026-12-12, baseline `c6fb5e2`)
PR #22 → `6a90190`, live 37/37; live bundle contains `frameIdSource` / `searching`. Spec § T1 Phase C (acceptance written before code; results there).
| Item | Before | After |
|---|---|---|
| R13 normal start / identical first 3 samples / after reset (VGA, 30 fps, 1 px, x = +100, 20 seeds) | identical 0/20, reset 0/20 | 20/20 · 20/20 · 20/20 |
| R13 noise 0.3 ↔ 2 px switch: 20-seed median deadband at 6 s vs steady median | — | within ± 30 %; jitter rule 20/20 from 6 s |
| R13 one 50 mm outlier | — | deadband within 10 % ≤ 3 s |
| R14 15 → 30 / 5 → 30 Hz, next processed frame | 66.7 / 200 ms | 33.3 / 33.3 ms, no burst |
| R15 15 fps camera + 30 Hz timer, 4 s / frozen after 2 s | 120 / 120 inferences | 60 / 31 (= distinct frames) [corrected in §16: was written 61] |
| R09 render check lag (100 / 200 / reversal) | hand-copied 7.1 / 10.9 / 11.6 mm | from current filter 6.3 / 10.1 / 11.0 mm; IoU moving 0.80–0.90 (old 0.59–0.79) both engines |
| No face (show stage) | 30 Hz always | 30 Hz for 1 s, then 5 Hz; after the detection → next frame 33 ms (detection itself waits for the 5 Hz sample — see §16) |
| Ladder level 0 (tracking 20 Hz) | present | removed (levels 1–7, 低 = 1) |
| Camera opens on quality low / medium / high / auto + settings page | — | 1 open, same track id (e2e fake camera) |
15 Hz still rule (Owner rule) — measured, FAIL on the pre-set acceptance, NOT enabled (`stillHz` = 30): still → move detect wait 200–333 ms @50 mm/s, 133–200 @100, 67–133 @200; extra wait 33 ms (pass); tilt 0.87–1.94 × always-30 Hz, 10/15 runs > 1.15 × + 0.05°; still σ 1.31 × (cutoff unscaled) or restart median 1.49 × (cutoff scaled). Time at 15 Hz while still 178/180 ≥ 95 %. Owner decision needed.
Flagged acceptance interpretation: R13 noise-switch ± 30 % judged on the 20-seed median (per-seed spread of the steady value alone is 37–90 mm/s at 0.3 px); figure unchanged.
Status: TARGETED_TESTS_PASSED (unit 426; e2e duo-chromium 8/8: t1-phase-c, t1-viewpoint, robustness LIVE CAMERA, T1-7 ×2, 退出展示 ×2, hinge-camera profiles; CI webkit t1-viewpoint 1/1) · FULL_REGRESSION_NOT_RUN · DEPLOYED · LIVE_VERIFIED. DEVICE_VALIDATION_PENDING: heat, battery, real tracking accuracy / noise, binocular look, whether iOS Safari advances `totalVideoFrames` / `currentTime` per camera frame without rVFC (未確認). Next: Phase D (device acceptance).

## 16. Phase C review follow-up — 15 Hz decision, R13 clarification, R16, R17 (2026-12-12, baseline `6a90190`)
Spec § "T1 Phase C review follow-up" = the current effective policy (the Phase C section is marked ORIGINAL PROPOSAL / SUPERSEDED).
- 15 Hz still rule: **DISABLED / ACCEPTANCE_FAILED / DEFERRED** (Owner). Effective: face → 30 Hz target (camera-capped); show stage no face → 30 Hz 1 s, then 5 Hz; setup / calibration 30 Hz. The 15 Hz unit tests are failure records, not a feature acceptance.
- R13: the 20-seed-median reading is withdrawn. Paired control (same seed / resolution / timestamps / eye; switch at 4 s, compare at 6 s): 0.3 → 2 px 60 / 60, 2 → 0.3 px 60 / 60 (seeds 101 + 7 i ×20 and 1301 + 13 i ×40), max deviation 0.0 %; jitter rule 20 / 20 from 6 s. Statistics only (independent seeds, 20): 0.3 → 2 px steady 192 / 289 / 394, after switch 201 / 279 / 428 mm/s (min / median / max), median deviation 3.6 %, max per-run vs steady median 48 %; 2 → 0.3 px 30 / 44 / 60 vs 30 / 43 / 64, 1.5 %, 46.9 %. No code change.
- R15 correction: frozen-at-2 s model (15 fps, timer from 50 ms) = frames 0 – 30 → **31 → 31** (§15 said 61); test title fixed.
- Re-detection (model, face back at 20 phases of the 5 Hz period): detect wait max 193 / median 103 ms; extra wait to the next processed frame 33 / 33 ms. §15's "33 ms" was the extra wait only.
| R16 (model: 15 fps camera, 30 Hz timer, 50 ms – 4.02 s = 61 pictures) | Before | After |
|---|---|---|
| A counter advances | 61 | 61 (frames) |
| B no counter, currentTime advances | 61 (on currentTime) | 61 (content signature) |
| C counter stuck at 0, currentTime advances | **1** | 58, stall detected at 169 ms, no frame twice |
| D counter + currentTime + picture frozen | 1 | 1 |
| Frozen picture at 2 s, currentTime still advancing | 31 | 31 (no inference on the frozen picture) |
| Counter stuck 1 – 2 s then recovers | — | 58, back on frames, 1 stall, 2 transitions |
| No signature possible, counter stuck | — | 58 on mediaTime (limitation, reported) |
Real browser (Chromium fake camera, rVFC removed, counter switched stuck ↔ normal every 2 s × 3 in one page): stuck 9.3 / s vs normal 8.2 / s (headless software GL limits both); sources frames → content → frames … as expected, 3 stalls, 5 transitions, one camera stream. Probe: Chromium `currentTime` changes on every 10 ms poll (82 / s) while the counter and the 16 × 12 signature change with the decoded frames (20.5 / s) — `currentTime` is not frame evidence, as the review said. E2E threshold note: a first absolute floor (≥ 10 / s) measured the headless renderer (≈ 2 fps, timer starved for both identities alike), so the check is paired in time with the normal counter (≥ 0.8 ×) — stated here, not hidden.
- R17: consumer 「匯出空間診斷報告」 (developer mode off, downloaded file) → `performance.thermal.trackingRate` = {trackingTargetHz 30, effectiveTrackingHz 5, actualTrackingHz 5, rateState searching, frameIdSource rvfc, frameIdTransitions 0, counterStalls 0, fallbackFrames 0, lastProcessedFrameAgeMs 213 (example run)}; history groups active / paused / covered / home / setup / background / byTargetFps kept; no image data or landmark fields.
Tests (G1 targeted): unit 438 / 438 (incl. noise-estimator 9, track-gate 28, phase-c 9); e2e duo-chromium t1-phase-c 3 / 3 (camera restart, R16, R17), lifecycle 3 / 3 (robustness LIVE CAMERA, T1-7 camera, 退出展示 real camera). FULL_REGRESSION_NOT_RUN. Remaining risks: whether iOS Safari's counter / currentTime / canvas signature behave like Chromium without rVFC (未確認; iOS ≥ 15.4 has rVFC, so the fallback is the exception path); a 16 × 12 signature could miss a real change too small to alter any thumbnail pixel (then that frame is skipped, never processed twice); heat, battery, tracking accuracy, binocular look DEVICE_VALIDATION_PENDING; GATE-R7 DEVICE_VALIDATION_PENDING.
