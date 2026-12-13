# Directive 07 — R28 – R37 remediation report

Spec: `docs/DIRECTIVE_07_SPEC.md` (authoritative). Baseline `af7bc2f` (= live `2072bd4` product code).
Branch `feat/d07-audit-remediation`. All results below are SIMULATED (fake camera + labelled landmarker stub, local
Mac mini; Chromium unless WebKit is named). Nothing here is a device result.

## 1. Before / After (same spec, same inputs; Before = the `af7bc2f` build served from a copy, After = this branch)

| # | Before (af7bc2f) | After |
|---|---|---|
| R28 | Home 未校準 and the show silently in MANUAL SIMULATION for: outer valid, other valid (bound / legacy), changed deviceId; after a PWA reload the same. A FRESH first-use calibration stores only `other` → every returning user saw 未校準 (also visible on the live `2072bd4` screenshot L17). Unassigned camera: Home 已校準, show entered LIVE on the uncalibrated `other` profile via 繼續展示. WebKit denied: 未校準 → simulation without saying why | outer / other / legacy / same camera with a new deviceId (same unique label) / after PWA reload: Home 已校準, camera check `ok`, show **LIVE CAMERA**, 17 – 34 new camera frames in 1.5 s, eye follows a 60 mm head move by 60 mm. Unassigned camera → `unverified/uncalibrated` panel; other deviceId → `unverified/other-device` panel; WebKit denied → `blocked/denied` panel; each with 重試 / 校準呢個鏡頭 / 用模擬模式繼續 → labelled simulation only on that choice. Home never opens the camera (camera idle, STATIC VIEW on Home in every case). Legacy `other` profile bound to the first verified camera |
| R29 | v2 `other` → quick visual recalibration succeeded → `calibrated` false in session and Home 未校準 (and after reload 未校準 again through R28); v2 outer + valid inner → Home 未校準, show simulated | recalibration → `calibrated` true, Home 已校準, after reload the same, upgrade set empty; v2 outer + valid inner → Home 已校準, LIVE show, notice keeps `['outer']`; cancel / rejected / estimate keep `['other']` |
| R30 (unit, production sampler) | reviewer burst 300/333/366/399 ms → ok (spread 0); 10 Hz same path → ok; still burst → ok; tracker freeze (260 ms gap) → ok; right-target vertical 60 mm → ok; moving along the plane → **refused** (x spread) | burst → `short` (span 99 ms < 300); 10 Hz path → `moving` (r spread 16.3 mm); freeze → `gap`; right vertical → `moving`; centre vertical (k = 0) → ok; along the plane → ok; depth 80 mm → ok; still 10 / 15 / 30 Hz → ok. R25 – R27 unit (D06-C §C12) all pass. Real UI: 0 refusals in the normal quick visual flow (R29a) |
| R31 | estimate, then advanced success: 「≈ 用估算值繼續（未校準）」 + 「校準可信程度：高（進階校準）」, Home 未校準 | 「✓ 校準完成」 + 「高（進階校準）」, Home 已校準; the estimate alone: ≈ / 估算 / 未校準 |
| R32 | Seed-san → Mint (held) → Seed-san: **Mint** on stage; Mint → leave the builder: **Mint** on stage | Seed-san both times; A→B→C ends on C (control, both builds); one model under the character root; no loading state left |
| R33 | offline, pick Mint: no message, no retry, card shows nothing (`Failed to fetch` only in state) | 「未能下載「Mint」：離線中，需要連線先可以下載。目前角色保留。」 + 再試一次; cards 已下載 / 需要連線; back online, 再試一次 loads Mint; the toast is Chinese too |
| R34 | show dots + Wave → preview meadow + Idle → 上一步 → 繼續上次展示 = **meadow + Idle** (stored prefs overwritten) | dots + Wave; stored prefs unchanged by the preview |
| R35 | Home export after a show: waited 10.5 s, `recording.length = 0`, no reason | immediate (23 ms), 45 samples of the last show, `recordingSource = last-show`; with no show yet: `[]` + `none` + the reason (also a toast); camera never active, loop never restarted |
| R36 | stored record v2 with `session.deviceId`, raw eye mid-point / ipd, filtered eye per alignment; a v2 record stays | v3 summary only (no deviceId / raw / filtered / ipd / stream) after success and after a rejection; a v2 record is migrated at start-up; 清除資料 removes it (both builds); camera pairing (`cameraAssignments`) intact |
| R37 | reviewer dry run selects no D06-C / consumer-flow spec | selects `d07-consumer` (Chromium, one worker) for setup / calibration / tracking / UI / app / diagnostics / character files; self-check 12 / 12; a run with 0 executed tests → `TARGETED_TESTS_INCOMPLETE` |

Evidence: `unit-before.json` / `unit-after.json`, `e2e-before/` / `e2e-after/` (one JSON per case + screenshots),
`e2e-before.log`, `e2e-before-run1-harness-issues.log`, `r37-selector-before.txt` / `r37-selector-after.txt`.
`e2e-before/r29c-r31.json` is from the second Before run (earlier harness; the R31 defect is also in the fresh
`e2e-before/r31.json`).

## 2. Test runs (this round)

| Run | Result | Time |
|---|---|---|
| typecheck (`tsc --noEmit`) + production build | pass | ≈ 1 s + < 1 s |
| unit — new `d07-remediation` (19) + `select-tests` (12), Before | 23 fail (all new rules; the 7 still / control R30 cases pass) | < 1 s |
| unit — `vitest related` to every changed source (27 files incl. `vcal-r25-r27`, `vcal-review`), After | **382 / 382** | 2 – 4 s |
| e2e `d07-consumer` After (Chromium, 1 worker) | **21 / 21** | 7.2 min |
| e2e `d07-consumer` Before (`af7bc2f`) | 16 fail / 3 pass (the 3 controls) + the later label case, R29c and R31 cases: fail | 7.0 min + 3 single runs |
| D06-C §C11 After 6 + old flow (GPU, local) | 7 / 7 | 105 s |
| D06-C §C12 R25f / R26 same / R26 switch / R27 (GPU) | 4 / 4 (R26 ×2 re-run after the in-memory change) | 16 / 17 / 22 / 34 s |
| D06 Journeys A – D (GPU; B now checks LIVE mode, 30 frames / 1.5 s, eye +60 mm) | 4 / 4 | 74 s |
| setup-hud (Chromium + WebKit) | 12 / 12 | 20 s |
| screen-centred-setup (Chromium + WebKit) | 6 pass / 6 skipped (WebKit-skipped by the spec itself) | 43 s |
| crease-calibration (Chromium + WebKit) | 14 / 14 | 54 s |
| d06-layout (Chromium) | 9 pass; AC-SC-11 timed out under 4-worker load → re-run alone **pass** (50 s); **Journey E · 800 "Home 設定 sheet on top" fails — also on `af7bc2f` (pre-existing, untouched)** | 11.9 min (load) |
| d05 U1 / U2 / library | 3 / 3 | 38 s |
| show-controls | 6 / 6 | 65 s |
| t1-phase-c R17 (export during the show) | 1 / 1 | 24 s |
| ui-layout (Chromium) | 7 / 7 | 14 s |
| pwa-upgrade | **NOT RUN** (spec skips without the UPGRADE_A / UPGRADE_B fixtures) | — |

Not run (G1): Full Regression, the whole Virtual Observer, D05 / D06 evidence suites, Linux CI, Linux SwiftShader work.
The runs before the label rule / toast text change (setup-hud, screen-centred, crease, d06-layout, d05, show-controls,
t1 R17, ui-layout) did not touch those code paths and were not repeated.

## 3. Status per finding

| | Status |
|---|---|
| Fixed (simulated evidence) | R28, R29, R30, R31, R32, R33, R34, R35, R36, R37 |
| Partly | R28 deviceId stability on iPhone Safari / the PWA: **未確認** (label rule is the mitigation); R33 再試一次 sits partly under the builder footer (scrolls into view, tappable) |
| Not reproduced | none |
| Not verified | every device item: real face tracking, real camera identities / labels on the iPhone Duo, real tracking rate vs the R30 10 Hz floor, the SW upgrade from the live build (pwa-upgrade NOT RUN) |

## 4. Existing PWA calibration and preferences
- Calibration storage format: compatible; new profile fields `boundDeviceId` / `boundLabel` default to null. A user
  whose valid profile is `other` (every first-use quick calibration so far) sees 已校準 again; the first show binds
  that profile to the verified camera. No recalibration is asked.
- Stored valid v3 profiles stay valid; the upgrade notice no longer blocks them.
- Preferences: same keys; builder choices are stored at 開始展示 (R34) instead of on every tap.
- Visual diagnostic record: rewritten to v3 at start-up (old raw fields dropped — diagnostics only).

## 5. Upgrade risks
- deviceId / label behaviour of the real device is 未確認 (spec §10). Worst case: the camera-check panel asks the user
  to recalibrate — never a silent wrong profile.
- R30: a device tracking below 10 Hz cannot confirm STEP 4 (the gate refuses `short` / `gap` with a message) —
  未確認 on the device.
- The upgrade from `2072bd4` through the service worker was not exercised (pwa-upgrade fixtures not built).

## 6. Independent review addendum — R38 – R42 + R33 UI (spec §11)
Review target PR #28 `587c368` (ACCEPT WITH CONDITIONS). Before = the unmodified source built at `fc19399` (spec-only
commit on top of `587c368`) served from a copy (port 4175); After = this branch. Evidence: `review/`.

### 6.1 Before / After
| # | Before (`587c368`) | After |
|---|---|---|
| R38 position | camera A ok → the track becomes B (other id + label) → `camCheck` stays `ok` A; READY then **entered the show with camera B** | `ok` → `checking` → `unverified/other-device` within one tick; panel; 繼續展示 hidden; `verifyCamBinding()` false; `profileHold` true; step stays position |
| R38 show | eye followed camera B by 60 mm, check `ok`, no notice | panel over the show (above the show bar), `profileHold` true, eye moved **0 mm** with B's frames, mode stays LIVE CAMERA (no silent simulation) |
| R38 same camera | restart: `ok` never re-checked; hidden (camera idle) → still `ok`; revoked → still `ok`, no notice | restart → `checking` → `ok` (serial 1 → 2), no panel, LIVE again (34 frames, +60 mm); hidden → `checking` + 「確認緊鏡頭…」; visible → `ok` (serial 3), no panel, LIVE; revoked → `blocked/denied` panel |
| R39 | bound A, live B same label → re-bound to B before any question; null→null / A→null applied | `confirm/probable` panel with 「係同一個鏡頭」, binding still A until the tap, then B; LIVE (27 frames, +60 mm). Unit: null→null `unknown`, A→null `probable`, null→B `legacy` (adopt), A→B duplicate / different label `different`, partial enumeration `unknown`, reopen B `exact`; `bindProfile` without an id stores nothing and returns false |
| R40 (unit, production sampler, render-tick timestamps) | render 30 Hz: 10 Hz 1900, 11 Hz 1336, 12 Hz 2400, 13 Hz 2401, 14 Hz 2337, 15 Hz 2999, 20 / 30 Hz 3000 of 3000; render 60 Hz 10 Hz 1000; jitter 10 Hz 1634; drops 15 Hz 2200 | 10 – 30 Hz at render 30 / 60 / 120 Hz: **3000/3000** each; jitter ±20 ms 10 / 15 Hz 3000/3000; 15 Hz every 7th frame dropped 3000/3000; 10 Hz one drop: refusals only within 400 ms after it (`rate`); **7 Hz: 166/3000 pass — registered AC (0/3000) NOT MET** (spec §11.8); every R25 / R30 refusal case unchanged; live hint 「✓ 已對準…」 / reason |
| R41 | show A→B → Home → reload → resume = **A** (stored Seed-san); A→B→C → resume A; B pending → 返回 → late B **landed on stage** | resume B; A→B→C → C; pending → 返回 → late B released, stage and storage A; controls (builder cancel → A, show B fails → A) pass on both |
| R42 (unit) | show 1 + show 2 → 20 samples, 10 from show 1 | 10 samples, all show 2; one show with a 4 s pause = 1 session; no show → `none` + note; report `recordingSession` |
| R33 UI (669 × 951, real SW, offline) | retry bottom 890.5 > body bottom 880 (10.5 px clipped); bottom − 2 px hits something else | body scrolled 10 px: retry 844.3 – 880.5 inside the body (≤ 0.5 px), message visible, centre / top + 2 / bottom − 2 hit the retry; builder top unchanged (699) |

### 6.2 Test runs (this addendum)
| Run | Result | Time |
|---|---|---|
| typecheck + production build | pass | ≈ 1 s each |
| unit `d07-review` Before | 24 fail / 1 pass (the no-show control) | < 1 s |
| unit related (26 files incl. `d07-review`, `d07-remediation`, `vcal-r25-r27`, `vcal-review`, tracking, setup) After | **333 / 334** — the 1 failure = AC-R40 7 Hz (not met, kept failing) | 0.6 s (1 s wall) |
| e2e `d07-review` Before (1 worker) | 8 fail / 2 pass (the 2 R41 controls) | 5.5 min |
| e2e `d07-review` After run 1 | 8 pass; R38 position / R39 hit the harness defect (spec §11.8) | 9.4 min |
| e2e `d07-review` After runs 2 – 3 (the two cases, fixed harness) | 2 / 2 | 50 s + 28 s |
| e2e `d07-review` After final (all 10, final harness) | 9 / 10 — R38 show's PRE-switch control (camera A) got 5 frames in 1.5 s under load; every R38 assertion passed → re-run alone **pass** | 4.2 min + 46 s |
| e2e `d07-consumer` After (intended: the 15 cases on changed paths; the `-g` pattern also matched the describe titles → **all 21 ran**) | 20 / 21 — R31 advanced READY: render fps < 24 (environment, §11.8) | 11.4 min |
| R31 alone: After / on `587c368` / debug After / debug `587c368` | fail / **pass** / fail (13 – 18 fps) / **fail** (17 – 20 fps) | 146 / 130 / ≈ 150 / ≈ 150 s |
| D06 Journeys A + B (GPU; B: Chromium's new deviceId → the one 「係同一個鏡頭」 tap, then LIVE checks) | 2 / 2 (`confirmTapped: true`) | 49 s |
| D06-C §C11 After + old flow + §C12 R25f / R26 ×2 / R27 (GPU; STEP 4 sampler changed) | 11 / 11 | 3.1 min |
| R38 show + same-camera after the panel-placement fix (rebuilt) | 2 / 2 | 61 s |
| unit related, final (26 files) | 333 / 334 (AC-R40 7 Hz) | 0.63 s |

Not run (G1): Full Regression, whole VO, D05 / D06 evidence suites, Linux CI / SwiftShader, the reviewer's PWA-upgrade
run (migration and service worker untouched). Old evidence that the runs rewrite (`d07/unit-after.json`,
`d06c/review-r25-r27.json`, `d06/`, `d06c/`) was restored from git / a copy; the new results are under `review/`
and `e2e-review-after/`.

### 6.3 Changes to existing tests (superseded rules, disclosed)
- `tests/unit/d07-remediation.test.ts` R28 cases: results carry the evidence class; the unique-label case is now
  `confirm/probable` (was automatic re-bind) — superseded by spec §11.2.
- `tests/e2e/d07-consumer.spec.ts` `changed-deviceId-same-label`: expects the panel, nothing re-bound before the tap,
  then LIVE and re-bound to B (was LIVE without a question).
- `tests/e2e/d06-journeys.spec.ts` Journey B: taps 「係同一個鏡頭」 when Chromium's fake camera comes back with a new
  deviceId (recorded in the log); its LIVE assertions are unchanged.

### 6.4 Status
| | |
|---|---|
| Fixed (simulated evidence) | R38, R39, R41, R42, R33 UI; R40 for 10 – 30 Hz (all registered coverage, jitter and drop cases) |
| Partly | R40: the registered 7 Hz AC is not met (166/3000 pass, all refusals `rate`) — the spec derivation ignored render quantisation; Reviewer decision |
| Not reproduced | none |
| Not verified | R31 regression case in this session (environment: render fps < 24 on both builds); every device item — real camera ids / labels on iPhone Safari & the PWA (how often 「係同一個鏡頭」 appears), lock / unlock (`interrupted` → re-check) on iOS, real tracking rate vs the STEP 4 rate rule |

### 6.5 Existing PWA calibration and preferences
- No storage format change. `bindProfile` keeps the same two fields; nothing new is stored (no fingerprint). A session
  confirmation without a deviceId lives in memory only.
- A legacy unbound `other` profile is still adopted by the first camera WITH a deviceId (no recalibration).
- A profile bound before this change whose camera now reports another deviceId with the same unique label: ONE tap
  (was: automatic) → re-bound.
- The remembered character now also changes when a character is switched in the show and has loaded.
- Diagnostic history: one show per export (no format change; the report adds `recordingSession`).

### 6.6 Upgrade risks
- If iPhone Safari / the PWA reports a new camera deviceId on every launch (未確認), the user taps 「係同一個鏡頭」 once
  per launch (Chromium's fake camera does). If two cameras share a label: recalibration panel.
- Re-verification is per stream: every camera restart / return from the background shows 「確認緊鏡頭…」 briefly; the
  eye is held (not tracked) until `ok` — a short hold, no recalibration.
- STEP 4 below ≈ 10 Hz now says 「追蹤太慢…」 instead of an occasional pass at 8 – 9 Hz (render-dependent; 9 Hz passes
  3000/3000 at render 30 Hz in the scan, 8 Hz 2600).

## 7. Independent review round 2 — §12 (baseline `1ee531b`, decision REQUEST CHANGES)
Spec: `docs/DIRECTIVE_07_SPEC.md` §12 (written before any fix, `c422c7a`); tests + Before evidence `f6c404c`; fix +
After evidence: the commit after it. Evidence: `docs/evidence/d07/review2/` (+ re-runs under new `D07_PHASE` names:
`review/e2e-review2-after-rerun*`, `e2e-review2-after`, `e2e-review2-r31-gpu`). All results are Chromium + fake camera +
a simulated viewer — not a device.

### 7.1 Before / After
| # | Before (`1ee531b`) | After |
|---|---|---|
| R38a | frame 1 after A→B shows camera B: eye **59.998 mm**, `lastShown` 59.998, frames 2 – 3 held there; idle (no frame): check stays `ok`, no panel | frames 1 – 3 stay at A's last eye (0.045 mm; `lastShown` −0.002 unchanged), `profileHold` true, `camCheck` unverified / other-device; idle: unverified + panel with **0 frames drawn** |
| R38b | crease-ok / crease-skip → position with `camCheck null`, 繼續展示 offered; camera A through the crease also lost its check | other-device panel, 繼續展示 hidden, eye held, stored binding A untouched; camera A → ok → 繼續展示 → LIVE (29 frames, +60 mm) |
| crease-only UX | Home 「○ 未校準 · 撳呢度開始校準…」, builder simulation-only, 開始展示 → simulation show | Home 「● 已校準 · 畫面高度改變咗，開始展示前會請你再對準摺痕」, builder offers head tracking, 開始展示 → crease → check ok → LIVE (25 frames, +60 mm); no recalibration |
| R39 | label changed under the open panel → tap → `ok`, bound `dev-b-sim` / "Other camera (test)" | label change → other-device, nothing written; duplicate label → other-device, nothing written; device change → asked again for the new device, nothing written; stream restart → asked again, nothing written; unchanged → one tap → `ok`, bound `dev-b-sim` / `fake_device_0` |
| R40A (unit, production push) | 7 Hz @30 **167**/3000, 8 Hz @30 2600, 9 Hz 3000 (render 30 / 60 / 120); reset / source change not detected; late / future samples used | 7 / 8 / 9 Hz **0/3000** at render 30 / 60 / 120 (refusals `rate`); 10 – 30 Hz × render 30 / 60 / 120 × 4 capture phases: 96 / 96 combinations 3000/3000; ±20 ms jitter (10 / 15 Hz, 3 seeds, render 30 / 60) 3000; 15 Hz every 7th dropped 3000; 10 Hz one drop 3000; tracker running 2 s before the target: same results; duplicate / out-of-order ignored, reset / source change restart the run, late / future not used |
| R40B | 「✓ 已對準，可以撳「已經係直線」。」 at x = +80 / 0 / −80 mm (residual 0 / −80 / −160 mm) | 「✓ 追蹤穩定。請確認光線經過摺痕時仍然係一條直線，然後撳「已經係直線」。」; the stability verdict is unchanged (ok at all three) |
| R41 | 更多 → 重新校準 with Mint held: Mint landed during vcal (stage + storage) | stage + storage stay Seed-san, step vcal; the five §11.4 cases still pass |
| R42 | builder path: first sample 9.03 s (dots) < meadow start 24.06 s, one session | 37 samples, first 27.94 s ≥ meadow start 26.12 s, session 2; Home → builder → cancel: history unchanged |
| R31 | deterministic (PERFORMANCE SEAM): **pass** — the result logic was right | deterministic: pass; the original d07-consumer R31 with `D07_GPU=1`: **pass** (19 s) |

### 7.2 Root cause → fix (files)
- R38a — the eye was taken (`sample()`) before the check was re-validated (`setup.tick` after render): the gate is now
  applied inside `TrackingManager.sample()` before a tracked eye is used (`profileGate`, `liveBinding()`, `onGateBreak`;
  `profileHold` is a read-only view) — `src/tracking/tracking-manager.ts`; camera / tracking events re-validate at once,
  also while idle (`onCameraEvent`, `syncGate`) — `src/setup/setup-controller.ts`.
- R38b — `go('crease')` cleared the check and null counted as verified: show-entry flow + pending LIVE entry, fail-closed
  (`inShowFlow`, `liveEntry`, `endLiveEntry`, `camEntryOk`, `verifyCamBinding`, tick) — `setup-controller.ts`; 繼續展示 /
  用模擬模式繼續 — `src/ui/setup-ui.ts`; crease-only state (`creaseOnly`) — `setup-ui.ts`, Home / builder / settings —
  `src/ui/consumer-ui.ts`.
- R39 — the panel kept role + deviceId only: every verdict carries its binding + enumeration key; the tap re-reads and
  re-classifies (`confirmCamCheck`, `revalidateCamCheck`) — `setup-controller.ts`; `enumerationKey` —
  `src/calibration/availability.ts`.
- R40A — render time as the sample time; 4 frames / 400 ms ≠ 10 Hz: capture time + arrival time, time-base rules, rate
  history and `provablySlow()` (`RATE_MIN_HZ` 9.5, `RATE_JITTER_MS` 20, `RATE_WINDOW_MS` 1000), `sightSampleOf` —
  `src/setup/visual-calibration.ts`; `rawWorld.source` — `tracking-manager.ts`; push from STEP 2, `resetRate` on a
  camera / stream change — `setup-controller.ts`.
- R40B — `HOLD_HINT.ok` text — `visual-calibration.ts`.
- R41 — only 返回 cancelled: leaving the show flow by any path cancels the request (`go`) — `setup-controller.ts`.
- R42 — the session ended only at Home: `showSession` / `beginShowSession` — `setup-controller.ts`, called by
  `startShow` — `consumer-ui.ts`; the recorder starts a session per started show — `src/diagnostics/spatial-report.ts`.

### 7.3 Test runs (this round)
| Run | Result | Time |
|---|---|---|
| typecheck + production build (Before / After) | pass | ≈ 1 s each |
| unit `d07-review2` Before (`1ee531b`) | 9 fail / 6 pass (the 10 – 30 Hz scans, duplicate / out-of-order, R42 preview-keeps passed there too) | 0.55 s |
| unit related After (9 files: d07-review2, d07-review, d07-remediation, vcal-r25-r27, vcal-review, camera-lifecycle, perceptual-sensitivity, select-tests, star-ring-solver) | **123 / 123** | 1.6 s wall |
| e2e `d07-review2` Before run 1 (9 tests) | 9 fail: 7 reproduce the findings; R39 / R31 stopped on harness defects; R38a reproduced (frame 1 = 51.8 mm) but its idle part was invalid (loop not held) | 11.6 min |
| e2e `d07-review2` Before run 2 (harness fixed; R38a, crease-only, R39, R31) | 3 fail = reproductions; R31 deterministic pass | 3.3 min |
| e2e `d07-review2` After (9 tests) | **9 / 9** | 4.4 min |
| `d07-review` re-run: R38 ×3, R39, R41 ×5 (exact `file:line`) | 8 / 9 — R38 same camera: environment (below) | 6.2 min |
| `d07-review` R38 same camera alone | pass (33 frames after resume) | 38 s |
| `d07-consumer` R28 cold-start table (8 cases, `:203`) | **8 / 8** | 3.2 min |
| GPU Journeys A + B | 2 / 2 | 49 s |
| GPU d06c §C11 (6) + old flow + §C12 (4) | 11 / 11 | 3.2 min |
| `d07-consumer` R31 original, alone, `D07_GPU=1` | **pass** (first call named the old line `:453` → "No tests found", 0.5 s; `:454` → pass) | 19 s |

Failure classification: R38 same camera re-run 1 — every R38 assertion passed (restart checking → ok without a panel,
LIVE 26 frames, hidden → checking, resume ok serial 3, revoked → blocked); its LIVE precondition after resume counted
9 frames in 1.5 s (< 10) at host load 11 – 15 → environment; alone: 33 frames, pass (round 1: 34). Not run (G1): Full
Regression, whole VO, whole d07-consumer, the PWA upgrade run (no service worker / storage change), R33 UI (accepted,
untouched), Linux CI. No older evidence file was overwritten (unit outputs copied to `review2/`, the tracked
`d06c/review-r25-r27.json` restored from git after each unit run).

### 7.4 Changes to existing tests / harness (disclosed)
- `tests/unit/d07-review.test.ts` R40 scan: pushes through the production push `sightSampleOf` (capture time + render
  time); `1ee531b` pushed the render time. No AC value changed; its 7 Hz case (failing in round 1) now passes.
- `tests/e2e/d07-consumer.spec.ts`: opt-in `D07_GPU=1` launch flags (GPU); no assertion changed.
- New labelled seams in `d07-review2.spec.ts`: RENDER-LOOP SEAM (R38a), PERFORMANCE SEAM (R31 deterministic), the
  camera seam with the enumeration list and extra devices (R39).

### 7.5 Status
| | |
|---|---|
| PASS (simulated evidence) | R38a, R38b (+ crease-only UX), R39, R40A (incl. the registered 7 Hz AC, now 0/3000), R40B, R41, R42, R31 (deterministic, and the original case with GPU) |
| FAILED | none at the end of the round |
| NOT VERIFIED (device) | iPhone camera deviceId / label stability (how often 「係同一個鏡頭」 appears); iOS rVFC capture time vs presentationTime / callback fallback and the real STEP 4 rate vs the 9.5 Hz rule; capture jitter beyond ±20 ms; lock / unlock and background re-check on iOS; how often the viewport height changes (Safari toolbar / PWA) and brings the crease step; the panel over the show on a real screen |

### 7.6 Corrections to §6
- §6.6 and the round-1 delivery summary said STEP 4 below ≈ 10 Hz "now says 追蹤太慢 instead of an occasional pass at
  8 – 9 Hz". **Wrong for `1ee531b`**: 8 Hz passed 2600 – 3000/3000 and 9 Hz 3000/3000 (render-time samples). Retracted.
  With §12.4 sustained 8 – 9 Hz are refused (`rate`), measured on capture time.
- §6.4 "Partly: 7 Hz AC not met" → met in this round (0/3000).

### 7.7 Existing PWA calibration and preferences / upgrade risks
- No storage format change; nothing new stored (the confirmation without a deviceId stays in memory).
- A valid profile whose crease line belongs to another viewport height: Home 已校準 + the short crease step at
  開始展示 (before: 未校準, simulation-only builder, the status tap started a recalibration).
- A probable camera: one tap when nothing changed; if the label, the camera list or the stream changes while the panel
  is open, the question is asked again (or the other-camera panel is shown).
- STEP 4: a sustained tracking rate below 9.5 Hz (capture time) is refused with 「追蹤太慢…」 — a slow device that
  passed at 8 – 9 Hz with `1ee531b` cannot finish the quick calibration (advanced READY already required 10 Hz).
- A camera change holds the eye from the first frame and shows the panel also on a paused show.
- A character still downloading when 重新校準 / 進階校準 / 返回內容設定 is tapped is dropped (pick it again).
- Diagnostic export from Home: the last formally started show only.

## 8. Independent review round 3 — §13 (baseline `32083c9`, decision REQUEST CHANGES)
Spec: `docs/DIRECTIVE_07_SPEC.md` §13 (written before any fix, `cde3cfc`); tests + Before evidence `88e8f55`; fix +
After evidence: the commit after it. Evidence: `docs/evidence/d07/review3/` (+ re-runs under `D07_PHASE=review3-after`:
`review/e2e-review3-after/`, `review2/e2e-review3-after/`). R38a, R38b, R40B, R41, R42, R31 and the original R39 /
R40A cases were accepted and not reopened. All results: Chromium + fake camera (e2e) or stubbed browser APIs (unit) and a
simulated viewer — not a device.

### 8.1 Before / After — R43 (unit = production CameraEngine + TrackingManager + SetupController; e2e = production build)
Start of every case: stored camera A, live camera B with A's label, the list shows only B → `confirm` / `probable`.
| Case | Before (`32083c9`) | After |
|---|---|---|
| A — devicechange, request pending, tap, then B + C (same label) | the button stays shown; a real touch → `ok`, A → B in memory and storage, eye released; B + C arrives → still `ok`, B stored | the list is `pending` at the event, check `checking`, button hidden, eye held; the in-flight tap (button handler) writes nothing; B + C → `unverified` / other-device (`different`), A stored |
| B — duplicate list completed first (reviewer's control) | `different`, no button (already right) | same |
| C — two devicechanges, newer (B + C) completes first, older (B only) late | the late older result replaces the list → `probable`, the button comes back → a real touch stores B | the late older result is discarded (the list stays B + C from the newest request); `different`, no button, A stored |
| D — tap during the request, list completes with B only | the tap stores B at once (on the old list) | nothing written or queued; the list settles → asked again, A stored; ONE real touch → `ok`, B stored |
| E — the request fails | list `[]` → `unknown` → the button is offered → a real touch stores B on no evidence | `unverified` reason `devices`, panel 「未能讀取鏡頭清單…（原本嘅校準冇改動）…」 with 重試, no button, A stored; 重試 → enumerated again → `probable`, A stored until confirmed |
| F — same camera bound by deviceId | restart / devicechange ask nothing (already right) | same: restart `checking → ok` without a panel; devicechange while verified stays `ok`, eye not held; enumerateDevices: 1 per start / devicechange, 0 over 100 verifications and over 3 s of frames |
Request order evidence: every unit and e2e row records the request number (`devicesGen`, 1 = the camera start's
enumeration), the list state, the listed devices, the check, the binding in memory and in storage, the eye hold and
the enumerate calls; the e2e adds the page-side order of dispatch / hold / resolve / fail (`enumLog`) and whether the
button was shown. Files: `review3/unit-{before,after}.json` (`R43.A – F`), `review3/e2e-{before,after}/r43-*.json`.

### 8.2 Before / After — R44 (unit, production `SightSampler` + `sightSampleOf` + the §12 `scan()`; take() every ms 1000 – 3999 = 3000 points)
Reviewer matrix + finer rows, 2 s pre-history, render 30 Hz, [fixed, ±20 ms seed 7, ±20 ms seed 99]:
| Hz | Before (`RATE_WINDOW_MS` 1000) | After (2000) |
|---|---|---|
| 7 / 8 / 8.5 | 0 / 0 / 0 | 0 / 0 / 0 |
| 8.8 | 0 / 0 / 133 | 0 / 0 / 0 |
| 9 | 0 / 1233 / 866 | 0 / 0 / 0 |
| 9.1 | 0 / 1768 / 1968 | 0 / 0 / 0 |
| 9.2 | 3000 / 2566 / 2399 | 0 / 534 / 266 |
| 9.25 | 3000 / 2501 / 2466 | 0 / 833 / 666 |
| 9.3 | 3000 / 2600 / 2733 | 0 / 1700 / 1466 |
| 9.4 | 3000 / 3000 / 2900 | 3000 / 2301 / 2632 |
| 9.5 / 9.6 / 9.8 / 10 / 15 | 3000 / 3000 / 3000 | 3000 / 3000 / 3000 |
The reviewer's table is reproduced cell for cell except 9.2 Hz seed 7 (re-run: 2566; reviewer: 2269).
| AC / data | Before | After |
|---|---|---|
| AC: 9 Hz ±20 ms, seeds 1 – 50, render 30 / 60 / 120 (accepted of 150,000 each) | 51,615 / 51,755 / 51,950 | **0 / 0 / 0** |
| AC: fixed 9.25 Hz, render 30 / 60 / 120 | 3000 / 3000 / 3000 | **0 / 0 / 0** |
| AC: 10 Hz ±20 ms, seeds 1 – 50 × render 30 / 60 / 120 × pre-history 0 / 2 s (300 runs) | 3000 in every run | 3000 in every run |
| §12.4 ACs (7 / 8 / 9 Hz fixed, 10 – 30 Hz × phases, jitter, drops, time cases — `d07-review2` unit, unmodified) | met | met (7 / 8 / 9 Hz `rate` 3000 refusals; the rest 3000/3000) |
| data: no pre-history (first 2 s of a run) — 9 / 9.25 / 9.4 / 10 Hz | 0·1233·1066 / 3000·2100·2434 / 3000·2934·2800 / 3000 | 0·34·133 / 634·1066·1601 / 3000·2567·2833 / 3000 |
| data: recovery, ms from the switch to the first accepted take — 8→10 / 8→12 / 8→15 / 9→10 / 7→30 Hz | 634 / 267 / 234 / 234 / 134 | 1334 / 700 / 434 / 634 / 234 |
| data: 10 Hz with jitter beyond ±20 ms, seeds 1 – 20 (of 60,000) — ±30 / ±40 / ±50 ms | 60,000 / 59,966 / 55,267 | 60,000 / 60,000 / 57,433 |

### 8.3 R44 — what the numbers mean (no claim beyond them)
- Minimum supported tracking rate: **10 Hz** (READY `minTrackingHz`) — every case at ≥ 10 Hz accepts 3000/3000 (phases,
  render rates, ±20 ms seeds 1 – 50, drops); the quick calibration on GPU (R23) is identical to round 2 (8 taps, 11 s).
- Decision parameter: **`RATE_MIN_HZ` 9.5 Hz** with the registered ±20 ms allowance — the rule refuses only rates it can
  prove are below 9.5 Hz. It is not the acceptance boundary.
- Measured acceptance after the fix (render 30, ≥ 2 s of continuous tracking): fixed ≤ 9.3 Hz refused at every point,
  9.4 Hz accepted; with ±20 ms jitter ≤ 9.1 Hz refused at every point, 9.2 – 9.4 Hz partly accepted (266 – 2632 of
  3000), ≥ 9.5 Hz accepted. In the first 2 s of a run (after a tracking gap or a camera / stream change) the shorter run
  decides and more is accepted (9.25 Hz 634 – 1601).
- **Not claimed:** that every sustained rate below 9.5 Hz is refused.
- Known limitation and recommendation: the grey zone just below 9.5 Hz is inherent to a worst-case ±20 ms allowance on a
  bounded window; closing it needs a tighter jitter bound measured on the device or a longer run (more waiting).
  Recommendation: keep 2000 ms; measure the iPhone's capture-time jitter and STEP 4 rate (device item) before changing
  `RATE_JITTER_MS` or the window again. Cost of the change: after a slow patch the fast rate must be seen for longer
  (+0.1 – 0.7 s, above); calibrations at ≥ 10 Hz wait no longer.

### 8.4 Root cause → fix (files)
- R43 — `refreshDevices()` had no request order and nothing marked the list stale: `devicesGen` / `devicesState`;
  each request takes its number synchronously, only the newest publishes (`fresh` / `failed`); devicechange issues the
  request inside the event and notifies at once and on settle — `src/camera/camera-engine.ts`. The verdict key is the
  list state + request + list (`enumEvidence`, used by `evidenceNow`, `revalidateCamCheck`, `confirmCamCheck`); label
  verdicts only on a fresh list (pending → `checking`; failed → `unverified` / `devices`); the tap refuses a non-fresh
  list — `src/setup/setup-controller.ts`. The `devices` panel text — `src/ui/setup-ui.ts`.
- R44 — the 40 ms allowance over a 1000 ms window: `RATE_WINDOW_MS` 1000 → 2000; comments state that `RATE_MIN_HZ` is
  a decision parameter — `src/setup/visual-calibration.ts`.

### 8.5 Test runs (this round)
| Run | Result | Time |
|---|---|---|
| typecheck (tests on the Before source; after the fix) | pass | — |
| build Before (`32083c9` source, precache `792e0acc5b4f`) / After (precache `aba655e2153f`) | pass | 3.1 s / 1.6 s wall |
| unit `d07-review3` Before | 6 fail = reproductions (R43 A, C, D, E; R44 9 Hz ±20 ms, fixed 9.25 Hz) / 4 pass (R43 B, F; R44 data; R44 10 Hz) | 1.36 s (2.0 s wall) |
| unit `d07-review3` After | **10 / 10** | 1.32 s (1.6 s wall) |
| unit related After: camera-lifecycle, d07-review2, d07-review, vcal-r25-r27, vcal-review, d07-remediation | **85 / 85** | 0.41 s (0.64 s wall) |
| e2e `d07-review3` Before (4 tests) | 4 fail = reproductions — A 47.0 s, B/C 55.5 s, E 30.3 s, D/F 32.3 s | 2 min 55 s |
| e2e `d07-review3` After (4 tests) | **4 / 4** — A 20.6 s, B/C 24.9 s, E 30.9 s, D/F 35.6 s | 1 min 53 s |
| e2e original R38 same camera (`d07-review.spec.ts:221`), R39 (`:271`), R39 (`d07-review2.spec.ts:380`) | **3 / 3** — 36.7 s / 23.6 s / 27.7 s (LIVE 33 / 34 frames, bound B after one tap, the four stale cases unchanged) | 1 min 29 s |
| GPU d06c §C11 R23 quick calibration (`d06c-calibration.spec.ts:197`) — dependency of R44 | **1 / 1** — 8 calibration taps, 14 taps, 11 s, unchanged / high (= round 2) | 12.6 s |
Totals: unit 105 test executions (20 + 85), e2e 12 test executions (4 + 4 + 3 + 1); wall time ≈ 6.6 min (e2e 390 s,
unit + builds ≈ 9 s). No After
failure, no re-run. Not run (G1): Full Regression, Virtual Observer, whole d07-consumer, all D06 / D06-C (except the one
dependency case), the round-2 R38a / R38b / R41 / R42 / R31 e2e, R33 UI, the PWA upgrade run, Linux CI.

### 8.6 Changes to existing tests / harness (disclosed)
- No existing test file changed. New: `tests/unit/d07-review3.test.ts` (node stubs, the face-tracking loop as a no-op
  seam, `app.ts` stub, the §12 `scan()` copied verbatim), `tests/e2e/d07-review3.spec.ts` (ENUMERATION SEAM — the
  browser's `enumerateDevices` wrapped to hold / resolve / fail; a real `devicechange` event; the production button).
- Evidence handling: the related unit run rewrote the tracked `docs/evidence/d06c/review-r25-r27.json` → copied to
  `review3/unit-after-vcal-r25-r27.json`, the original restored from git (`review-r19-r22.json` output was identical);
  the `D07_PHASE=review3-after` outputs were moved into `review3/`. GPU screenshots / video (7.6 MB) stay untracked
  locally; JSON + logs are committed. No earlier evidence was overwritten.
- Before the spec (scratch, not evidence; §13.4): a node-harness probe, the R44 matrix + alternatives on a parameterised
  copy of the sampler, one run of the existing sampler units with `RATE_WINDOW_MS` temporarily 2000 (source reverted).

### 8.7 Status
| | |
|---|---|
| PASS (simulated evidence) | R43 A – F (unit + e2e; the final confirmation by a real touch on the production button); original R39 ×2 and R38 same camera; R44 ACs (9 Hz ±20 ms 0 of 150,000 at render 30 / 60 / 120; fixed 9.25 Hz 0/3000; 10 Hz 300 runs 3000/3000); every §12.4 AC unchanged |
| FAILED | none |
| KNOWN LIMITATION | R44 grey zone just below 9.5 Hz (§8.3); wider in the first 2 s of a run; acceptance after a slow patch takes +0.1 – 0.7 s |
| NOT VERIFIED (device) | iOS Safari devicechange / enumerateDevices behaviour (timing, ids, labels, failures; an enumeration that never settles keeps 「確認緊鏡頭…」 — no timeout was added; 重新校準 and Home stay available); iPhone camera id / label stability; the real capture-time jitter and STEP 4 rate vs the 9.5 Hz rule and the 2 s window; real slow-patch recovery |

### 8.8 Corrections to §7
- §7.5 – §7.7, the round-2 delivery summary and `CURRENT.md` said sustained 8 – 9 Hz are refused. True for FIXED 8 / 9 Hz
  on `32083c9`; not for 9 Hz with ±20 ms jitter (51,615 of 150,000 points accepted) nor fixed 9.2 – 9.4 Hz (3000/3000).
  Withdrawn as a general statement; the measured range after this round is §8.3.

### 8.9 Existing PWA / upgrade risks
- No storage format change; nothing new stored.
- A camera-list change while the 「係同一個鏡頭」 panel is open (devicechange also fires for audio devices): the panel
  gives way to 「確認緊鏡頭…」 while the list is read and comes back if still needed; a tap in that moment does not count.
- A failed camera list shows the 未能讀取鏡頭清單 panel with 重試 (before: the confirmation was offered on an empty list).
- Cameras bound by deviceId (the normal case) are unaffected.
- STEP 4: fixed 9.2 – 9.3 Hz and jittered 8.8 – 9.1 Hz, which passed fully or partly before, are now refused with
  「追蹤太慢…」; jittered 9.2 – 9.4 Hz are refused more often. After a slow patch the quick calibration accepts up to
  ≈ 0.7 s later. Calibrations at ≥ 10 Hz are unchanged.

## 9. Round-3 conditions — §14 (HEAD `45b9e80`, ACCEPT WITH CONDITIONS)
Spec: `docs/DIRECTIVE_07_SPEC.md` §14 (written before any fix, `e56ef43`); tests + Before `868c846`; R47 harness fix +
Before run 2 `686070c`; fix + After: the commit after it. Evidence: `docs/evidence/d07/review4/` (+ re-runs under
`D07_PHASE=review4-after`: `review3/e2e-review4-after/`, `review/e2e-review4-after/`, `review2/e2e-review4-after/`).
Accepted by the reviewer and closed: R43 A – F; R44 with `RATE_WINDOW_MS` 2000 (no further R44 tuning before device
data). Reviewer correction recorded as stated by the reviewer: 9.2 Hz, render 30, 2 s pre-history, seed 7 = 2566/3000
Before and 534/3000 After; the 2269 of the review table was "no pre-history, seed 99". All results: Chromium + fake
camera (e2e) or stubbed browser APIs (unit) — not a device; simulated results never establish the glasses-free 3D effect.

### 9.1 Before / After — R45 (unit: production CameraEngine + TrackingManager + SetupController, fake timers)
| Case | Before (`45b9e80`) | After |
|---|---|---|
| A — restart of B (exact), its request held; devicechange, the newer request succeeds | still `requesting` / `checking` / eye held with the newer list fresh, the same 10 s later | `active` at once (new stream), `ok` / exact, eye free; 10 s later unchanged |
| B — the start's request never answers, no devicechange | `requesting` at 3000 ms and at 10 s (no bound) | 2999 ms `requesting` → 3000 ms `active`, list `failed`, `ok` / exact |
| C — the same with a label identity (stored A, live B) | `requesting` / `checking` at 3000 ms (no panel ever) | 3000 ms `active`, 未能讀取鏡頭清單 (`devices`); the tap writes nothing; storage A; still LIVE; 重試 → `confirm` / probable, storage A |
| D — the newer request fails, the old one pending | `requesting` | `active`; label → `devices`; exact → `ok` |
| E — newer (B + C) settles, the old one (B) late | `requesting` until the old one answered | `active` at the newer list; the late old answer discarded (list B + C) |
| F — Home while the start waits / G — camera stopped while it waits | no verdict, nothing written / never `active` (already right) | the same |
| H — timeout, then a late answer of the still-newest request | `requesting` at 3000 ms | `devices` at 3000 ms → the late answer is published → `confirm` / probable by itself |

### 9.2 Before / After — R46 (unit, same harness)
| Case | Before | After |
|---|---|---|
| A — no deviceId, unique label, tap (session only); a second camera with the same label appears on the same stream | current flow stays `ok` / probable; re-entry `unverified` / different (inconsistent) | current flow `unverified` / different (eye held while the list is read); re-entry the same; storage A |
| B — same stream, the list changes but the label stays unique | `ok` | `checking` while the list is read, then `ok` without asking |
| C — stream replacement (the same camera restarted) | `ok` — the old session confirmation re-applied | `confirm` / probable asked again; one tap → `ok`; storage A |
| D — re-entry on the same stream / E — exact + duplicate label / F — assigned + devicechange | `ok` (already right) | the same |

### 9.3 Before / After — R47 (e2e, production build, 669 × 951, viewing-position step)
Fold y 475.5, hinge exclusion zone to 507.5; the character's soles (Protected Area: posed skeleton, current eye + the
5 viewpoints) at y 678 → the HUD must start at ≥ 686.
| State | Before: HUD top, content | After: HUD top, content |
|---|---|---|
| normal (camera A by deviceId) | 725 — guidance + 4 actions | 725 — unchanged |
| other-device (鏡頭不同) | **549** — panel + guidance + 3 normal actions | 804 — panel only, 3 buttons at y 876 – 928 |
| confirm (重新確認) | **508** — panel (4 buttons in 2 rows) + guidance | 781 — panel only, 4 buttons at y 875 – 928 |
| devices (讀取失敗) | **519** — panel + guidance | 782 — panel only, 3 buttons |
| denied (權限拒絕) | **549** — panel + guidance | 804 — panel only, 3 buttons |
After, every state: buttons ≥ 106 × 52 and their hit-test returns the button; all below 507.5 (the fold is never
crossed); translucent (`--panel-bg` gradient alpha 0.46 / 0.38, unchanged); the centre target (bottom y 273) free; the
character model box (166, 191, 664, 654) identical in every state and to Before (nothing moved or scaled); a real touch
on 重試 in the read-failure state re-read the list (→ `confirm` / probable). Screenshots:
`review4/e2e-before/r47-*.png` (+ `e2e-before-run2/`) and `review4/e2e-after/r47-*.png` (normal, other-device,
confirm, devices, denied).

### 9.4 Root cause → fix (files)
- R45 — `start()` awaited ITS OWN list request: `refreshDevices()` now returns when the list is settled — its request,
  a newer one, or `DEVICES_TIMEOUT_MS` (3000 ms; the newest request then counts as failed and its late answer is still
  published); waiting callers are released by the newest settle (`listSettled`) — `src/camera/camera-engine.ts`.
- R46 — every `ok` ignored the list and the session shortcut ignored the stream: a session-only `ok` is marked
  (`session`), re-verified on list changes, and `sessionConfirmed` carries the stream serial and the confirmed class —
  `src/setup/setup-controller.ts`.
- R47 — the panel was added on top of the guidance: in the viewing-position step a camera stop sets `cam-only` (as over
  the show) — `src/ui/setup-ui.ts`; compact panel (16 px reason, one row of actions, no separator) — `src/ui/setup.css`.

### 9.5 Test runs (this round)
| Run | Result | Time |
|---|---|---|
| typecheck (tests on the Before source; after the fix) | pass | — |
| build Before / Before run 2 / After (precache `938367ef6cac` / `c2416b8b2c49` / `7a63dd09118a`) | pass | 1.5 s / 1.2 s / 1.3 s |
| unit `d07-review4` Before | 9 fail = reproductions (R45 A, B, C, D ×2, E, H; R46 A, C) / 6 pass (R45 F, G; R46 B, D, E, F) | 0.12 s (0.37 s wall) |
| unit `d07-review4` After | **15 / 15** | 0.13 s (0.42 s wall) |
| unit re-run: `camera-lifecycle` (R02 / R06, 8) + `d07-review3` (R43 A – F + R44, 10) | **18 / 18** | 1.3 s (1.5 s wall) |
| e2e R47 Before run 1 / Before run 2 (harness fixed) | fail — the same 8 soft failures both times (HUD above the soles + guidance shown, four camera states) | 31 s / 28 s |
| e2e R47 After run 1 (old harness) / After (harness fixed) | pass / **1 / 1** | 26 s / 28 s |
| e2e re-run: R43 ×4 (`d07-review3.spec.ts`), R38 same camera (`d07-review.spec.ts:221`), R39 (`:271`), R39 (`d07-review2.spec.ts:380`) | **7 / 7** — 20.6 / 19.5 / 19.9 / 32.5 / 36.9 / 22.1 / 25.4 s (LIVE 34 / 34 frames, bound B after one tap, the four stale cases unchanged) | 3.0 min |
Totals: unit 48 test executions, e2e 11 (4 R47 + 7 re-runs), wall ≈ 5 min. No After failure, no re-run for a failure.
Not run (G1): Full Regression, Virtual Observer, d07-consumer / D06 / D06-C journeys, the R44 sampler units (no
sampler change), nothing for documentation-only commits.

### 9.6 Disclosures
- R47 harness defect: run 1 read the HUD translucency from `background-color`, which is transparent (the panel is a
  `--panel-bg` gradient) — that check passed for the wrong reason. Fixed (every colour stop is read), Before re-run on
  the same `45b9e80` source (run 2) and After re-run; run 1 outputs kept (`e2e-before/`, `e2e-after-run1/`).
- "Projected rect" (AC-R47) is measured on the model's bind-pose box (the idle animation moves the posed skeleton by
  ~3 px); the soles AC uses the posed skeleton. Stated in §14.5.
- R43 re-run: in R43-A / R43-D the harness holds the request ~4.5 s, so the new 3 s bound shows 未能讀取鏡頭清單 first; the
  late answer of the same (newest) request is then published and re-classified. R43 ACs unchanged and met.
- R47: no expandable area — every choice fits in one row on the lower screen, so the §2.1 explicit choices
  (重試 / 校準呢個鏡頭 / 用模擬模式繼續) stay visible and the existing d07-consumer flows that tap them keep working (not re-run).

### 9.7 Status (recorded separately)
| | |
|---|---|
| PASS (simulated evidence) | R45 A – H, R46 A – F, R47 (five states); re-runs R43 ×4, R38 same camera, R39 ×2, camera-lifecycle, d07-review3 unit |
| FAILED | none |
| CODE_REVIEW_ACCEPTED | R28 – R44 (independent review rounds 1 – 3); R45 – R47: waiting for the reviewer |
| DEPLOYED / LIVE_VERIFIED | NO / NO (PR #28 Draft; nothing merged or deployed) |
| DEVICE_VALIDATION | PENDING — iOS Safari devicechange / enumerateDevices timing (is 3 s enough; does it hang?), ids and labels; cameras without a deviceId (session-only path); the panel on the real iPhone Duo (fold, safe areas, font); plus the earlier items (STEP 4 rate / jitter / wait, background resume, lock / unlock) |
| VISUAL_ACCEPTANCE | PENDING — no simulated result establishes the glasses-free 3D effect |

### 9.8 Existing PWA / upgrade risks
- No storage format change; nothing new stored.
- A camera start whose list does not answer: the camera starts after ≤ 3 s (before: never); a label-based camera shows
  未能讀取鏡頭清單 + 重試 until the list answers (a late answer re-classifies by itself). deviceId-bound cameras: no change.
- Cameras without a deviceId (session-only): asked again after every stream replacement (restart, background resume
  with release) and on a same-label duplicate.
- Viewing-position step with a camera problem: only the camera panel (the normal guidance and 重新校準 / 查看問題 /
  匯出診斷報告 return when the check is ok).

### 9.9 Prototype deployment — recommendation
Recommended after the reviewer accepts R45 – R47 and the Owner approves: the code-level findings are closed with
simulated evidence and every remaining item can only be closed on the device. Order: merge → deploy → verify-live →
the PWA upgrade from `2072bd4` (old calibration kept and LIVE CAMERA active) → background resume / camera recovery →
STEP 4 real rate and waiting time → the device / visual items of `CURRENT.md`. Until then PR #28 stays Draft.

## 10. Independent review round 4 — §15 R48 / R49 (HEAD `add26a3`; R45 – R47 ACCEPTED)
Spec §15 (before any fix, `45d9867`); test + Before `0606f09`; fix + After: the commit after it. Evidence:
`docs/evidence/d07/review5/` (+ R47 re-run `review4/e2e-review5-after/`). Chromium, fake camera, DPR 1 — not a device.

### 10.1 Before / After (HUD top / character pixels under the HUD; soles = test CPA bottom, the HUD must start ≥ soles + 8)
| Viewport | soles | normal | 查看問題 open | closed | confirmation | list failure |
|---|---|---|---|---|---|---|
| 669 × 951 | 678 | 725 / 0 → 779 / 0 | **597 / 2283** → 699 / 0 | 725 / 0 → 779 / 0 | 781 / 0 → 781 / 0 | 782 / 0 → 782 / 0 |
| 626 × 860 | 614 | 634 / 0 → 688 / 0 | **506 / 2791** → 634 / 0 | 634 / 0 → 688 / 0 | 690 / 0 → 690 / 0 | 691 / 0 → 691 / 0 |
| 669 × 800 | 571 | **574** / 0 → 628 / 0 | **446 / 3379** → 591 / 0 | **574** / 0 → 628 / 0 | 630 / 0 → 630 / 0 | 631 / 0 → 631 / 0 |
| 669 × 800 + safe 34 | 571 | **540 / 345** → 594 / 0 | **432 / 4091** → 591 / 0 | **540 / 345** → 594 / 0 | 596 / 0 → 596 / 0 | 597 / 0 → 597 / 0 |
Bold = failing Before. The character is really drawn in every state (6 600 – 9 760 pixels). After: the problem list
replaces the guidance and scrolls inside the dock, the toggle reads 收起問題, the four actions sit in one row (≥ 106 × 52,
hit-tests on the buttons, all below the hinge zone), translucent, the centre target (bottom 240 – 273) free. Before /
After (corrected after the round-4 acceptance): the character model box is identical in 20 / 20 states (nothing moved
or scaled) and the CPA bottom (soles) in 20 / 20; the whole CPA rectangle only in 5 / 20 — its left / right / top follow
the idle animation of the hands and head (up to 17 px horizontally, 2 px vertically). The app's own dock top in the position step was the
hinge-zone bottom Before and is the protected area + 8 After (e.g. 699 at 669 × 951). Screenshots:
`review5/e2e-{before,after}/<viewport>-{normal,problems,closed,confirm,devices}.jpg`.

### 10.2 Root cause → fix (files)
- The Character Protected Area and the dock were applied in builder / show only: `charOnStage()` and the reset in
  `render()` include the viewing-position step — `src/ui/consumer-ui.ts`.
- The position HUD was bounded by the hinge zone and the safe area only: it now lives in the dock (`bottom:
  var(--dock-inset)`, `max-height: var(--dock-h)`), flex column, one action row, only the problem list shrinks and
  scrolls — `src/ui/consumer.css`.
- 查看問題 stacked the list on the guidance: `problems-open` hides the guidance while the list is open, the toggle reads
  收起問題 — `src/ui/setup-ui.ts`, `src/ui/setup.css`.
Not touched: tracking, camera engine, filter, sampler, quality ladder, character models, projection, thresholds.

### 10.3 Test runs (this round)
| Run | Result | Time |
|---|---|---|
| typecheck; build Before / After (precache `d4d9b849ae7d` / `2b5dbf675b67`) | pass | 1.5 s / 1.3 s |
| e2e `d07-review5` Before (4 viewports × 5 states) | 4 fail = reproductions (18 soft failures: HUD over the soles, pixels under the HUD, the list not replacing the guidance) | 2 min 0 s (30.2 / 27.7 / 27.2 / 28.3 s) |
| e2e `d07-review5` After | **4 / 4** | 1 min 44 s (25.7 / 25.6 / 25.5 / 26.8 s) |
| unit `fold-layout` (dock rules) | **12 / 12** | 0.3 s |
| e2e `d07-review4` R47 re-run | **1 / 1** | 26 s |
Not run (G1): R28 – R46 suites, Full Regression, Virtual Observer, tracking rate, the D06 / D07 journeys.

### 10.4 PWA upgrade baseline (kept before any deploy)
Live = `2072bd4` (GitHub Pages deployment 2026-12-12 16:33 UTC, read-only API). Kept locally: git worktree
`.baselines/live-2072bd4` (ignored via `.git/info/exclude`) with its production build (build-info sha `2072bd4…`,
precache version `47e71d141d83`, 34 files, 81 MB); committed manifest with every file's sha256:
`docs/evidence/d07/upgrade-baseline/live-2072bd4.json`; user-state fixture `tests/e2e/fixtures/d07-storage.json`
(captured on `af7bc2f`, `src/` identical to `2072bd4`). Byte-identity with the deployed files: 未確認 (not downloaded).
The existing `pwa-upgrade.spec.ts` asserts the Directive 04 upgrade (old calibration invalidated); the D07 upgrade from
`2072bd4` must keep the calibration and enable LIVE CAMERA (R28) — that check belongs to the approved deploy step.

### 10.5 Status
| | |
|---|---|
| PASS (simulated) | R48 / R49 on 4 viewports × 5 states; re-runs fold-layout, R47 |
| FAILED | none |
| CODE_REVIEW_ACCEPTED | R28 – R47; R48 / R49 waiting for the reviewer |
| DEPLOYED / LIVE_VERIFIED | NO / NO — PR #28 Draft; merge → deploy → verify-live only after the Owner's explicit approval |
| DEVICE_VALIDATION | PENDING — the HUD on the real iPhone Duo (real safe areas, Safari toolbar heights, font rendering); plus the open items of §9.7 |
| VISUAL_ACCEPTANCE | PENDING — simulated results do not establish the glasses-free 3D effect |

## 11. Prototype deployment (Owner-approved, 2026-12-13)
- Merge: PR #28 → `main`, merge commit `42a7cd2e675702489f120390101195c8181545e0` (tree = the reviewed product code
  `b64d706` + the documentation-only correction `2cf3ce6`; product diff since `b64d706`: none).
- Workflow: CI & Deploy run 49099926990 — check (production build) ✓, deploy ✓, verify-live ✓, 2 min 33 s;
  FULL_REGRESSION_NOT_RUN (G1 push scope). Record: `docs/evidence/live/live-verification-42a7cd2.txt`.
- Live: https://penny323mo.github.io/spatial-hologram-webapp/ — `build-info.json` sha `42a7cd2…`, version / service-worker
  cache `b135b2ac937d` (`spatial-hologram-b135b2ac937d`), built 2026-12-13 10:45:32 UTC.
- Live verification: `verify-live` 38 / 38 on the public URL (CI, Chromium, fake camera; the same script on the local
  build of the same tree before the merge: 38 / 38). Independent check 30 / 30 (`independent-live-check.json`; corrected
  after the independent review): 3 metadata checks (build-info sha, service-worker version, the precache entry list) +
  the 27 precache entries served — **23 byte-identical** to the local build of the same git tree and **4 identical only
  after normalising** the embedded build sha / build time and the chunk names (`./`, `index.html`, the main chunk, the
  virtual-observer chunk). Among the 23: the default character `characters/seed-san.vrm` (10 917 800 B),
  `models/face_landmarker.task` (3 758 596 B), `mediapipe/vision_wasm_internal.wasm` (14 936 533 B) and `.js` (336 957 B).
  (The earlier wording "every precache entry identical, 25 byte-identical" overstated it.) The first independent run
  compared the hashed names literally (2 FAIL); the check was corrected to normalise the build constants — a script
  expectation, not a product defect.
- PWA upgrade on the LIVE origin (Chromium headless, persistent profile, fake camera): before the merge the installed
  live `2072bd4` (service worker `5327fb4aaf82`) held a returning user's state (`tests/e2e/fixtures/d07-storage.json`,
  the pre-D07 diagnostic record, scene meadow) and showed 「○ 未校準」 (R28). After the deploy, 12 / 12: the first load was
  served by the installed old release; the service-worker update was found and applied → `42a7cd2` / `b135b2ac937d`, one
  cache; calibration and the calibrated camera profile kept (not invalidated); the preference kept; the diagnostic record
  migrated (v3, no deviceId); Home 「● 已校準 · 頭部追蹤可用」; 開始展示 → LIVE CAMERA with the camera verified on the stored
  profile (legacy adoption, bound) and 40 frames in 4 s; an offline cold reload started the new version. Limits:
  the update was triggered and applied BY THE SCRIPT — `registration.update()`, then `app.offline.applyUpdate()` called
  directly: the 「有新版本可以用。」 notice and a person's 「重新載入」 tap (and the close-and-reopen path of §11.1) are NOT
  verified; Chromium, not iOS Safari or an installed home-screen app; a fake camera (no face); the stored state is a
  pre-existing calibration fixture captured on `af7bc2f` (`src/` identical to `2072bd4`), not a real phone's storage. Evidence + scripts:
  `docs/evidence/live/d07-deploy-42a7cd2/`. The reviewer's earlier run: local origin `2072bd4` → `b64d706`, passed.
- Baseline kept: `.baselines/live-2072bd4` (§15.3); the live `2072bd4` service-worker version was `5327fb4aaf82` (the
  local rebuild has `47e71d141d83` — the version differs per build).

### 11.1 Updating the phone
Online, open the installed app (or the URL in Safari) → wait a few seconds for 「有新版本可以用。」 → tap 「重新載入」. If the
notice does not appear: close the app completely (app switcher, swipe it away) and open it again; once more if needed.
New version: a calibrated user's Home shows 「● 已校準」 (the old version showed 「○ 未校準」); in the viewing-position step the
four buttons sit in one row.
Not verified by any test: this notice / tap path and the close-and-reopen path (the upgrade check called `update()` and
`applyUpdate()` directly — §11).

### 11.2 First device check (≤ 5 minutes, iPhone, inner screen)
1. Update as above; Home shows 「● 已校準」 (if you calibrated before) — else note what it shows.
2. 開始體驗 → 下一步 → 下一步 → 開始展示: the live camera is used (no simulation); if a camera panel appears, note its text,
   tap the obvious button once.
3. Viewing position: the panel never covers the feet; 查看問題 → the list replaces the guidance → 收起問題.
4. In the show: move the head left / right / up / down — the scene follows smoothly, the feet stay planted, the dots
   continue across the crease.
5. Leave the app for 10 s (home gesture), return: tracking resumes without asking to recalibrate.
Anything wrong: a screenshot + 匯出診斷報告 (viewing-position step).

### 11.3 Status (recorded separately; Independent Review — deployment acceptance, 2026-12-13)
| | |
|---|---|
| CODE_REVIEW_ACCEPTED | R28 – R49 |
| PROTOTYPE_DEPLOYMENT_APPROVED | YES (Owner); D07 prototype deployment ACCEPTED by the Independent Reviewer |
| DEPLOYED | PASS — `42a7cd2`, 2026-12-13 10:45 UTC |
| LIVE_VERIFIED | PASS — verify-live 38 / 38 + independent 30 / 30 (3 metadata + 23 byte-identical + 4 identical after normalising) |
| PWA_UPGRADE_VERIFIED | PASS (Chromium fixture only) — `2072bd4` → `42a7cd2` 12 / 12 on the live origin; update / apply called by the script; the update notice and a person's tap NOT verified; NOT iOS |
| DEVICE_VALIDATION | OWNER_REPORTED_FAILURE — on the device the Owner confirmed the centre, left and right lines straight by eye, yet the quick calibration repeatedly failed to complete (→ Directive 08) |
| QUICK_CALIBRATION | FAILED_ON_OWNER_DEVICE |
| VISUAL_ACCEPTANCE | PENDING — simulated results do not establish the glasses-free 3D effect |
| GATE-R7 | DEVICE_VALIDATION_PENDING |
| Coverage (what the checks did NOT do) | verify-live reaches the quick calibration STEP 1 only; the PWA upgrade check started from a pre-existing calibration fixture; neither verified a person completing STEP 4 for the first time |
