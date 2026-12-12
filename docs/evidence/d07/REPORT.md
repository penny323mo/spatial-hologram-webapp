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
