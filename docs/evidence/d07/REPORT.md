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
