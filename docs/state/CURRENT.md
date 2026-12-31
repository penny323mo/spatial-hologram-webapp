# CURRENT STATE — evidence ledger

Last updated: 2026-12-14 (Directive 08 `db544eb` deployed as a prototype — DEPLOYED / LIVE_VERIFIED PASS (simulated viewer); DEVICE_VALIDATION / VISUAL_ACCEPTANCE / GATE-R7 pending — waiting for the Owner's device test). Owner: penny323mo.

## Directive 08 — visual calibration usability & robustness (PR #30 merged as `db544eb`, deployed 2026-12-13 23:45 UTC)
| Item | Status |
|---|---|
| Spec | `docs/DIRECTIVE_08_SPEC.md` (before the fix; Before evidence on the unmodified `42a7cd2`) |
| Root cause of "straight to the eye but never completes" | the HFOV scales the estimator's depth only → height error on the tilted panel → opposite left / right expectations; a true HFOV outside ≈ 59 – 65° fails the fine tier for a perfect person (device HFOV 未確認 — the new summary reports it) |
| R50 – R55 + summary export + UX | CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED (simulated viewer: unit 292 / 292 related, e2e d08 9 / 9, D06-C 11 / 11, D07 R29a / c) — `docs/evidence/d08/REPORT.md` |
| Basic tier | camera depth-model explanation d̂ 0.80 – 1.40 only; labelled 基本 (never HIGH); offered, valid setting kept by default |
| DEVICE_VALIDATION | DEVICE_VALIDATION_PENDING — real front-camera HFOV (summary `d̂`), 1.5 s kept sample / looking down, real aim error, summary download on iOS |
| VISUAL_ACCEPTANCE | VISUAL_ACCEPTANCE_PENDING — a person completes STEP 4; simulated completion is not a person's |
| Independent Review Round 1 (`96506dd`) | REQUEST CHANGES — R56 (look-down re-stabilisation recorded), R57 (centre reason / retry), R58 (使用基本校準 binding), R59 (kept age), R60 (text vs buttons), A, B: CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED (simulated) — `docs/evidence/d08/REPORT.md` §9; waiting for Round 2 |
| Independent Review Round 2 (`d433c19`) | REQUEST CHANGES — R61 slow look-down reference drift + STEP 4 picture tap as the main action: CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED (simulated) · CODE_REVIEW_PENDING — `docs/evidence/d08/REPORT.md` §10 |
| Independent Review Round 3 (`d2441d9`) | REQUEST CHANGES (limited) — R62 (a misaligned first still head blocked a genuine lower re-alignment; no local recovery): 【重新對準呢個位置】 + current-target retry — CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED (simulated) · CODE_REVIEW_PENDING — `docs/evidence/d08/REPORT.md` §11 |
| Independent Review Round 4 (`8377a00`) | ACCEPT WITH CONDITIONS — R63 (frames captured before a retry entered the new window) fixed with a frame-time boundary; R64 (the R62 window evidence added 85 ms: "+52 – 68 ms" was really −33 / −17 ms, corrected) — CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED (simulated) · CODE_REVIEW_PENDING — `docs/evidence/d08/REPORT.md` §12 |
| Independent Review Round 5 (`d62f115`) | ACCEPTED — R50 – R64 CODE_REVIEW_ACCEPTED (12-case capture-latency matrix, the six R62 recoveries, window start 0 / +16.67 ms, retry keeps records, normal confirmation 400 ms) |
| Owner | PROTOTYPE_DEPLOYMENT_APPROVED (approved HEAD `d62f115`); no further engineering, no D09 |
| DEPLOYED | PASS — PR #30 (head = approved `d62f115`) merged as `db544eb` (tree identical to `d62f115`); CI & Deploy run 49180555351: check ✓ 17 s · deploy ✓ 24 s · verify-live ✓ 1 min 58 s (2026-12-13 23:44:33 → 23:47:21 UTC) |
| LIVE_VERIFIED | PASS — live SHA `db544eb`, build-info / service worker `6c61e1569d09` (was `42a7cd2` / `b135b2ac937d`); verify-live 38 / 38; independent 30 / 30 (23 precache files byte-identical to the local build of the same tree, 4 identical after normalising build constants); PWA upgrade on the real origin through the 「有新版本可以用。」 toast 16 / 16 (calibration, camera profile, preferences, stored record, Home 已校準, LIVE CAMERA, one cache, offline); show entry 6 / 6; six D08 journeys on the live URL 6 / 6 with the SIMULATED viewer (quick calibration, R62 right-target recovery 2/3 kept → done, slow look-down refused, prompts, neutral status + 匯出校準摘要, 重試呢個位置 / 由頭再做), 0 page errors — `docs/evidence/live/live-verification-db544eb.txt`, `docs/evidence/live/d08-deploy-db544eb/`, REPORT §13 |
| GATE-R7 | GATE-R7_PENDING (DEVICE_VALIDATION_PENDING · VISUAL_ACCEPTANCE_PENDING) — simulated success is not a person's calibration; no claim about the 3D effect |

## Directive 07 — audit remediation R28 – R37 (branch `feat/d07-audit-remediation`, Draft PR, 2026-12-13)
| Item | Status |
|---|---|
| Spec | `docs/DIRECTIVE_07_SPEC.md` (written before the fix; Before evidence on `af7bc2f`) |
| R28 – R37 | CODED · TESTED (simulated: unit 382/382 related, d07-consumer 21/21, affected D06 / D06-C journeys) — `docs/evidence/d07/REPORT.md` |
| Found on the live `2072bd4` | every first-use quick calibration stored only the `other` profile → returning users saw 未校準 and a simulated show (R28) — not caught by the D06-C live journey (it checked Home, not its status) |
| Pre-existing, untouched | `d06-layout` Journey E · 800 "Home 設定 sheet on top" fails on `af7bc2f` too |
| Not run | pwa-upgrade (fixtures), Full Regression, Linux CI |
| Review addendum R38 – R42 + R33 UI (spec §11) | CODED · TESTED (simulated) — R38 / R39 / R41 / R42 / R33 UI fixed; R40 10 – 30 Hz 3000/3000, **registered 7 Hz AC not met** (166/3000); d07-consumer R31 not verified this session (render fps < 24 on both builds) — `REPORT.md` §6 |
| Review round 2 R38a – R42 + R31 (spec §12) | CODED · TESTED (simulated) — R38a / R38b (+ crease-only UX) / R39 / R40A (7 Hz AC met; FIXED 8 – 9 Hz refused — jittered 9 Hz and fixed 9.2 – 9.4 Hz were still accepted, corrected in `REPORT.md` §8.8) / R40B / R41 / R42 fixed; R31 deterministic pass + original R31 pass with GPU; device items NOT VERIFIED — `REPORT.md` §7 |
| Review round 3 R43 + R44 (spec §13) | CODED · TESTED (simulated) — R43 camera-list request order (stale at devicechange, newest request publishes, label verdicts / confirmation only on a fresh list, failure keeps the profile + 重試): A – F pass (unit + production-UI e2e); R44 `RATE_WINDOW_MS` 1000 → 2000: 9 Hz ±20 ms and fixed 9.25 Hz now refused, 10 Hz unchanged; **known limitation**: grey zone just below 9.5 Hz (not every rate < 9.5 Hz is refused); device items NOT VERIFIED — `REPORT.md` §8 |
| Round-3 conditions R45 – R47 (spec §14) | CODED · TESTED (simulated) — R45 the camera start never waits for an out-of-date list request (newest list or 3 s; a timeout = 未能讀取鏡頭清單 + 重試, never a confirmation); R46 a session-only confirmation holds for its stream and evidence class only; R47 the camera panel replaces the position guidance (HUD top 781 – 804 vs soles 678; was 508 – 549) — `REPORT.md` §9 |
| Round-4 UI correction R48 + R49 (spec §15) | CODED · TESTED (simulated) — the viewing-position HUD lives in the dock (real Character Protected Area + 8 px, hinge zone, safe area); 查看問題 replaces the guidance (收起問題); one action row; 0 character pixels under the HUD on 669×951 / 626×860 / 669×800 / 669×800 + safe 34 × 5 states (Before up to 4091) — `REPORT.md` §10 |
| PWA upgrade baseline | live `2072bd4` kept before any deploy: worktree `.baselines/live-2072bd4` (built) + manifest `docs/evidence/d07/upgrade-baseline/live-2072bd4.json`; fixture `tests/e2e/fixtures/d07-storage.json` |
| CODE_REVIEW_ACCEPTED | R28 – R49 (independent review rounds 1 – 4 and the final acceptance of `b64d706`; the only follow-up is a documentation correction of §15.4 / REPORT §10.1) |
| PROTOTYPE_DEPLOYMENT_APPROVED | YES — Owner, D07 final acceptance |
| Independent Review | D07 prototype deployment ACCEPTED (2026-12-13); two record corrections applied (below) |
| DEPLOYED | PASS — PR #28 merged as `42a7cd2`, CI & Deploy run 49099926990 (build ✓ deploy ✓ verify-live ✓), 2026-12-13 10:45 UTC |
| LIVE_VERIFIED | PASS — verify-live 38 / 38 on the public URL + independent 30 / 30 = 3 metadata checks + 23 precache files byte-identical to the local build of the same tree + 4 identical only after normalising build constants (`./`, `index.html`, the main chunk, the virtual-observer chunk); live version / SW cache `b135b2ac937d` — `docs/evidence/live/live-verification-42a7cd2.txt`, `docs/evidence/live/d07-deploy-42a7cd2/` |
| PWA_UPGRADE_VERIFIED | PASS (Chromium fixture only) — Chromium headless on the LIVE origin, persistent profile, fake camera, a pre-existing calibration fixture (NOT iOS Safari): `2072bd4` (SW `5327fb4aaf82`) → `42a7cd2` (`b135b2ac937d`) 12 / 12 — calibration + preference kept, record migrated, Home 已校準, LIVE CAMERA, offline reload. The update was triggered and applied by the script (`registration.update()`, `app.offline.applyUpdate()`): the update notice and a person's 重新載入 tap are NOT verified; reviewer: local origin `2072bd4` → `b64d706` passed |
| DEVICE_VALIDATION | OWNER_REPORTED_FAILURE — the Owner confirmed the centre, left and right lines straight by eye on the device, yet the quick calibration repeatedly failed to complete |
| QUICK_CALIBRATION | FAILED_ON_OWNER_DEVICE (`42a7cd2`) → Directive 08 |
| VISUAL_ACCEPTANCE | PENDING — dot field continuity across the crease; upper / lower grass consistency; character foot drift and side tilt; controls never covering the stage. Simulated results do not establish the glasses-free 3D effect |
| Coverage gap | verify-live reaches the quick calibration STEP 1 only; the PWA upgrade check started from a pre-existing calibration fixture; neither verified a person completing STEP 4 for the first time |
| Owner | PROTOTYPE_DEPLOYMENT_APPROVED · DEPLOYED `42a7cd2` · GATE-R7 = DEVICE_VALIDATION_PENDING · Directive 08 (quick calibration) in progress; D08 is not deployed without the Owner |

## Owner device feedback with Directive 05 (2026-12-11, build up to `b642b2e`)
Calibration flow basically satisfactory · perspective / head tracking good · one-eye viewing already gives a
depth illusion · overall ≈ 70 % of the expectation · main gaps: character, scene, art, interactivity.
Recorded as Owner observations; **not** a GATE-R7 decision (GATE-R7 = DEVICE_VALIDATION_PENDING).
Plan: `docs/DIRECTIVE_05_SPEC.md` (05.1 basic experience → 05.2 flagship 湖畔花火; everything else backlog).

### Phase 05.1 build (branch `feat/directive-05`)
| Item | Status |
|---|---|
| U1 flow (開始 → 場景 → 角色 + 動作 → 設定 → 開始預覽; valid calibration reused) | CODED · TESTED (`tests/e2e/d05-experience.spec.ts`) |
| U2 one-row show bar in the lowest band; option strip above it; never over the character (head → feet, 6 motions × 5 eyes) | CODED · TESTED |
| U3 hide / back (返回) / pause / replay | CODED · TESTED (existing show-controls e2e) |
| C1 / L1–L6 character library: Seed-san, Mint (teal twin-tail), 千駄ヶ谷 篠, Vivi, Vita, 渋（暗夜）; thumbnails, progress, cache, remembered, GPU release (`docs/ASSETS.md`) | CODED · TESTED |
| Hatsune Miku models (5 BOOTH items) | NOT USED — login required and redistribution prohibited / not granted (ledger) |
| Orientation & touch rotation AC-01 … AC-10 | CODED · TESTED; videos `docs/evidence/d05/` (SIMULATED EYE) |
| C2 faces the viewer, eye contact (eyes then head, natural range), blink, breathing, smile (show only) | CODED · TESTED |
| S1 show hides posts / spheres / dots; developer mode keeps them | CODED · TESTED |
| S2 natural depth cues: meadow, flowers, stones, 2 stone lanterns, foreground branch | CODED · TESTED (presence); art quality → Owner |
| 一直望住我 switch (character turns to keep facing the tracked eye) | CODED · TESTED (SIMULATED EYE) |
| Meadow: same colour upper / lower display (one floor colour, two-sided up-normal grass, no cyan rim flood) | CODED · TESTED (fold step gate) · fold ΔE 11.3 → 0.4 (`docs/evidence/d05/meadow/`); look → Owner (DEVICE_VALIDATION_PENDING) |
| Physics at miniature scale: spring stiffness / gravity / hit radius, collider radii, MToon outlines scaled | CODED · TESTED (renders) |
| Owner | DEVICE_VALIDATION_PENDING |

## ⚠️ Owner device validation of `9dfdf41` (Directive 04.2, 2026-12-11)
| Item | Owner result |
|---|---|
| NORMAL CALIBRATION FLOW | **OWNER PASS** |
| PERSPECTIVE STABILITY | **OWNER PASS** |
| STATIC SCENE PERCEPTUAL DEPTH | **OWNER FAIL** (off-screen depth, both eyes: 0/100; reads as a flat image) |
| POST-CALIBRATION UX | **OWNER FAIL** (no visible next step; no performance, character, motion, dance or exit control) |
| Depth reference posts | **OWNER FAIL** (observation: look like flat graphics) |
| DYNAMIC SCENE PERCEPTUAL DEPTH | **NOT TESTED** |

The Directive 04.1 acceptance fixes (F1–F5) are LIVE_VERIFIED at `d4ee45a` (run 48726507569, verify-live 29/29). Directive 04.2 work: `docs/DIRECTIVE_04_2_SPEC.md`. GATE-R7 waits for an Owner test of the new build.

### Directive 04.2 build (branch `feat/directive-04-2`)
| Track | Status |
|---|---|
| Engineering | CODED · TESTED locally (unit 269/269; e2e full suite, see `docs/evidence/d042/e2e-full.txt`). Independent review ACCEPT WITH CONDITIONS: 7 MEDIUM + 6 LOW, all addressed (`docs/evidence/d042/independent-review.md`) |
| Open engineering items | AC-D42-05 hand clause restated → **pending ratification**; AC-D42-11 tracking rate / latency **not measured** (needs device) |
| Visual evidence | `docs/evidence/d042/`: refs A/B/C images, A–D same-eye videos, performance F, user flow (all SIMULATED EYE, labelled) |
| Deployment | **LIVE_VERIFIED** — merged PR #6 (`f769215`), main run 48746225360: test/deploy/verify-live success, 30/30 checks (`docs/evidence/live/live-verification-f769215.txt`) |
| Owner | **DEVICE_VALIDATION_PENDING** (`docs/DEVICE_ACCEPTANCE_GUIDE_D042.md`) |

### Owner observations added 2026-12-11 with Directive 04.2A (open)
- O-1: the image join at the crease looks broken. Root cause: the consumer flow never measures the fold position (`foldY` = estimate; 「摺位對齊」 nudges the camera offset, never the crease position); the bend radius is estimated.
- O-2: the dots on both screens read as one flat plane. Root cause: the densest world layer lies ON the lower glass (0 mm parallax); a regular grid continues across the crease.
- Design and plan: `docs/DIRECTIVE_04_2A_SPEC.md`.
- WP-00 / WP-00b (crease-line step; depth-first dots): CODED + TESTED (branch `feat/directive-04-2a`, ba790f9). DEVICE_VALIDATION_PENDING.
- WP-01 Butterfly Garden: CODED + TESTED (e2e both engines; videos `docs/evidence/d042a/`). DEVICE_VALIDATION_PENDING; Owner checkpoint pending.
- Deployment of PR #7 (`d731b13`, main run 48764525995): test ✓, deploy ✓, **verify-live ✗** (1 check: the consumer-flow script did not know the new 對準摺痕 step). So `d731b13` is DEPLOYED, **not** LIVE_VERIFIED.
- **`b642b2e` LIVE_VERIFIED** (main run 48773873077: test / deploy / verify-live success, 37/37 incl. 8 crease checks; `docs/evidence/live/live-verification-b642b2e.txt`). Contains PR #8 (review fixes) and PR #9 (CI: full e2e once per change on the PR; main = typecheck + unit + build → deploy → verify-live).
- PR #7 independent review (2026-12-11), 4 findings reproduced and fixed on `fix/pr7-review`, each with a regression test that fails on `d731b13`:
  1. stale crease line drawn / nudged / kept after a viewport-height change → line, ▲▼ and 對準咗 all use the split the projection uses;
  2. motion switch one-frame jump (up to 2.29 rad, AC-D42-04 ≤ 0.35) → the cross-fade starts from the pose on screen; all ordered pairs worst 0.142 rad;
  3. entering the garden kept the A–F test and replay switched the garden off; button state stale → garden leaves the test, panel key includes it;
  4. a butterfly hidden behind the character took the tap → nearest visible target along the ray.
  Crease step 2 (bend-radius choice) is DEFERRED (SDD).

## ⚠️ Owner acceptance — Corrective Directive 04 (2026-12-11)
| Item | Result |
|---|---|
| Owner device test #3 (Directive 03 build, deployed `de08704`, LIVE_VERIFIED 28/28 run 48632455603) | **GATE-R7 = FAIL_OWNER_OBSERVATION** · **SPATIAL_ILLUSION_ACCEPTANCE = FAIL** · **PRODUCT_ACCEPTANCE = REJECTED** |
| Observations | motion calibration much improved; viewer had to compensate for the camera; side asked too late (camera on the LEFT); false viewport warning in the fullscreen PWA; skip button unusable; still no perceived depth |
| Reproduced defects | R1 98.93 mm side error · R2 direction origin −10/+120 mm · R3 17.6 % scale error · R4 skip button 0/10 survival (`docs/evidence/d04/repro-de08704.txt`) |
| Directive 04 work | PR #4 (`recovery/directive-04`), merged as `7e65829`. See DIRECTIVE_04_RECOVERY.md §6–§7 |
| Directive 04 build status | CODED · TESTED (unit 240/240; e2e local 101 passed / 25 skipped / 0 failed; CI run 48695904748 100 passed / 26 skipped) · independent review ACCEPT WITH CONDITIONS, 2 HIGH + 3 MEDIUM fixed · **DEPLOYED · LIVE_VERIFIED**: CI run 48698380997, test ✓ deploy ✓ verify-live ✓ **29/29**, live SHA = `7e65829cd857648d531465ffdc3f86d2d2c2f641`, SW cache `spatial-hologram-e375eab3398d` (`docs/evidence/live/live-verification-7e65829.txt`) |
| GATE-R7 for this build | **DEVICE_VALIDATION_PENDING**. Owner guide: `docs/DEVICE_ACCEPTANCE_GUIDE_D04.md`. Only the Owner can change it |

## Owner acceptance — Corrective Directive 03 (history)
| Item | Result |
|---|---|
| Owner device test #2 on `f09b3ea` (recovery build) | **GATE-R7 = FAIL (OWNER OBSERVATION)** · PRODUCT_ACCEPTANCE = **REJECTED** |
| Observations | calibration unreliable; parallax direction possibly reversed after left/right calibration; no depth without the dot background; short of the reference video |
| Confirmed defect | time-phase axis calibration → confident wrong mirror under human reaction delay (`axis-regression.test.ts`) |
| Directive 03 work | branch `recovery/directive-03` — see DIRECTIVE_03_RECOVERY.md; GATE-R7 for that build: **DEVICE_VALIDATION_PENDING** |

## Owner acceptance — Directive 02 (history)
| Item | Result |
|---|---|
| PRODUCT_ACCEPTANCE (v1, baseline-ce5764b) | **REJECTED** by Owner on a real iPhone Duo |
| SPATIAL_ILLUSION_ACCEPTANCE | **FAIL** |
| AC-F04 | **FAIL (Owner observation)** |
| DEVICE_VALIDATION | PARTIAL / INCOMPLETE |
| GATE-R7 for the recovery build | **DEVICE_VALIDATION_PENDING** — only the Owner can change this |

## Recovery build (branch `recovery/spatial-v2`)
| Gate | Status | Evidence |
|---|---|---|
| R0 root cause | TESTED | SPATIAL_ILLUSION_ROOT_CAUSE.md |
| R1 device geometry | TESTED | DEVICE_PHYSICAL_MODEL.md, `camera-mount.test.ts` |
| R2 projection maths | TESTED: 2310 points (4320 plane comparisons) + 462 seam cases + bend seam | `reference-and-setup.test.ts` |
| R3 renderer-model conformance | TESTED (synthetic): all figures in the GENERATED `docs/evidence/observer/SUMMARY.md` (88 correct, 30 faults, sensitivity, binocular) | `docs/evidence/observer/` |
| R4 automatic calibration | TESTED (unit/e2e); camera-driven steps need a real face | — |
| R5 consumer UX | TESTED | `ui-layout.spec.ts` |
| R6 deployment | **DEPLOYED · LIVE_VERIFIED** — PR #1 merged as `0904487`; CI run 48570164099: test ✓, deploy ✓, verify-live ✓ (23/23 real assertions, EXPECT_SHA = 0904487, public build-info sha matches) | `docs/evidence/live/live-verification-0904487.json` |
| R7 Owner | DEVICE_VALIDATION_PENDING | PERCEPTUAL_ACCEPTANCE.md |
| Independent review round 1 (A–E, fresh-context AI reviewers) | A: accept w/ conditions · B: accept w/ conditions · C: **REJECT** · D: accept w/ conditions · E: accept w/ conditions — 13 HIGH findings, all addressed (DECISIONS D-061); round 2: 4/4 round-1 HIGH fixed, new N1 HIGH + evidence REJECT raised and fixed (2b8918c); round 3: ACCEPT WITH CONDITIONS, no CRITICAL/HIGH; conditions addressed (generated geometry evidence, opposite-side confirmation, regression tests) | review reports summarised in this ledger |

---
# History (Addendum 01 ledger, unchanged below)

Last updated: 2026-12-10 · Owner: penny323mo · v1 ledger archived in `v1-STATE.md`.
CODED ≠ TESTED ≠ DEPLOYED ≠ LIVE_VERIFIED ≠ DEVICE_ACCEPTED. **No item in this repo is DEVICE-verified** (no iPhone Duo was available to the build agent).

## Build identity
| Item | Value |
|---|---|
| Repository | https://github.com/penny323mo/spatial-hologram-webapp |
| Live URL | https://penny323mo.github.io/spatial-hologram-webapp/ |
| v1 commit | `1192320` (CI run 48513686050 — **FAILED** in e2e, see §CI history) |
| Addendum 01 commits | `d3f4487` (features + audit fixes) · `d1253e1` (toast/CI-budget fixes) · `67595cb` (CI on ubuntu) |
| CI run | 48526008482 — **SUCCESS** (typecheck, 82 unit, build, e2e 52 passed / 4 skipped; deploy success) |
| Live verification | `scripts/verify-live.mjs` against the public URL — **11/11 PASS** (HTTP 200, JS boots, manifest, SW registered, OFFLINE READY, VRM loads, WASM face model loads, 3 scenes operable, no page errors, no failed requests, no third-party requests) · `docs/evidence/live/` |

## Test evidence (local, Mac mini, 2026-12-10)
| Suite | Result | Evidence |
|---|---|---|
| Typecheck (strict) | PASS | `docs/evidence/local-build-and-unit.log` |
| Unit (Vitest) | **82 / 82 PASS** (kooima 16, tracking 12, calibration/layout 9, hinge-fusion 25, hinge-manager 7, udc 9, perf 4) | same |
| E2E (Playwright; Duo-viewport Chromium & WebKit, iPhone 15 Pro WebKit, desktop Chromium) | **52 PASS · 4 SKIPPED** (Chromium-only tooling on WebKit) · 0 FAIL | `docs/evidence/local-e2e.log`, `docs/evidence/screenshots/` |
| Synthetic camera profiles A–D | actual widths 320/640/1280/640 @ 20 fps (fake device) — **not iPhone data** | `docs/evidence/camera-profiles-synthetic.json` |

## CI history
1. Run 48513686050 (v1): **FAILED** — 4 Chromium e2e tests timed out on the macOS CI VM. Root cause found: `AdaptivePerformance` ignored frames > 250 ms, so a software-GL VM never degraded quality and the main thread starved (button never "stable", toast late, 4 Hz tracking). Fixed (D-033) + regression unit test; plus quality lock in the parallax determinism test. Deploy step was skipped → **v1 was never deployed**.
2. Run 48519473498 (d3f4487): **FAILED** — Chromium functional flows exceeded 90 s on the GPU-less VM; an action toast (6 s) expired before use (product bug → fixed); a mock-P1 test used fixed sleeps (→ convergence polling).
3. Run 48523218232 (d1253e1): reported as **FAILURE** by GitHub after ~15 min; annotation "job was not acquired by Runner" (macOS arm64 capacity); no test step executed.
4. Run 48526008482 (67595cb, ubuntu): **SUCCESS** → deployed. First successful deployment (v1 was never deployed).
5. Live verification first attempt flagged in-memory `blob:` texture URLs as third-party (checker bug: prefix compare); fixed to compare parsed origins → 11/11 PASS.

## Independent audits (AI reviewer subagents, fresh context, read-only — D-035)
| Audit | Verdict received | Findings | Resolution |
|---|---|---|---|
| AUDIT-HINGE | REQUEST CHANGES (sensor validity: FAIL) | 4 HIGH (start race, event-only P1 judged dead, zombie provider polluting history, P1↔P2 flapping), 7 MEDIUM, 6 LOW | All HIGH + M1–M4, M6 fixed; M5 wording corrected; M7 partially (registerPlugin fallback, still UNVERIFIED); D-036…D-043, D-048 |
| AUDIT-UDC | Lifecycle FAIL, Dynamic crop FAIL | 2 HIGH (camera re-opens after stop — privacy; framing test only sampled first 2 s → false PASS), 5 MEDIUM, 8 LOW | All HIGH/MEDIUM fixed; LOW: progress, framing reset, revoke-while-interrupted, selection label, role uniqueness, export deviceIds fixed; remaining LOW: constructor listeners never removed (singleton), canvas-filter cost unmeasured, lifecycle e2e gaps (mute/NotReadable/revoke not automated) |
| AUDIT-FUSION | CONCERNS; test-proof FAIL | 2 HIGH (processing time used as capture time; hinge static → fallback), 2 MEDIUM (two θ signals; stale lostSince), 3 LOW, tautological tests | All fixed (D-037…D-041); ground-truth tests added |
Re-audit after fixes: **not performed** (recorded honestly; fixes verified by the new unit/e2e tests listed above).

## Work package status
| Item | Status | Evidence |
|---|---|---|
| Kooima projection, 5-angle continuity | TESTED · DEPLOYED · LIVE_VERIFIED (smoke) | unit + e2e both engines + live script |
| WP-HINGE P0 web | TESTED (UNAVAILABLE by research) | COMPATIBILITY_MATRIX |
| WP-HINGE P1 native bridge provider | TESTED with MOCK bridge only · DEVICE_VALIDATION_PENDING | e2e E2E-HINGE-2 |
| WP-HINGE P1 Capacitor wrapper | CODED (config) · **BLOCKED** — no Xcode on build machine; needs Owner + Apple ID + device | `native/ios-wrapper/README.md` |
| WP-HINGE P2 tabletop IMU | CODED · TESTED (synthetic gravity) · **UNVERIFIED** | unit |
| WP-HINGE P3 manual / P4 fixed, UI, persistence | TESTED | e2e E2E-HINGE-1 |
| HingeManager selection / fallback / recovery | TESTED (fake providers, fake timers) | `hinge-manager.test.ts` |
| SpatialPoseFusion + capture-time θ | TESTED (math, ground truth) · DEVICE_VALIDATION_PENDING | unit |
| WP-UDC camera selection / roles / profiles A–D | TESTED (synthetic) · DEVICE_VALIDATION_PENDING | e2e E2E-UDC-1 |
| WP-UDC framing integrity (Center Stage) | TESTED (algorithm, synthetic) · DEVICE_VALIDATION_PENDING | unit |
| Low-light / face light / keep-out | TESTED (operation) · effect DEVICE_VALIDATION_PENDING | unit + e2e |
| Diagnostics HINGE/CAMERA/FUSION + geometry view | TESTED | e2e E2E-DIAG |
| B10 device test matrix | **NOT_TESTED** (all cells) | TEST_PLAN |
| Performance targets (FPS, Hz, latency, jitter, angle error) | **NOT MEASURED on device** | — |

## Defects found by testing / audits and fixed (cumulative)
v1: fog seam at fold · SW placeholder in comment · `Vary: Origin` offline misses · per-frame status re-emit · diagnostics column overflow · preview base path · arm rotation sign.
Addendum: slow-device perf starvation (CI) · ladder step changing 2 knobs · duplicate tracking loop after camera restart (capture FPS 40 vs 20) · framing regex matched `frameRate` · + all audit findings above.

## Known limitations
- Safari/PWA cannot read the real hinge angle; auto-tracking the fold on the web is only possible via the UNVERIFIED tabletop IMU estimate.
- Native hinge path requires building the wrapper (Xcode 27.1) and device testing.
- Under-display camera availability in Safari, its FOV, Center Stage behaviour, labels: all UNVERIFIED.
- Monocular depth is an estimate; jitter shown in mm is an ESTIMATE (std of position incl. real micro-motion), not physical accuracy.
- Motion-to-photon latency not measurable in software; only software latency is reported.

## Project review 2026-12-22 — remediation (branch `fix/review-2026-12-22`)
| Item | Status |
|---|---|
| Spec and results | `docs/REVIEW_2026_12_22.md` — 30 first-pass (V) and 22 second-pass (W) defects |
| V01 – V30, W01 – W22 | CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED (simulated) · CODE_REVIEW_PENDING |
| Unchanged | HFOV, IPD, solver, eye filter, tracking rate, tolerances, STEP 4 decision rules, dual-screen readiness rules |
| Owner | not merged, not deployed · DEVICE_VALIDATION_PENDING · VISUAL_ACCEPTANCE_PENDING · FULL_REGRESSION_NOT_RUN |
