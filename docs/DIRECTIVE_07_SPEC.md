# DIRECTIVE 07 — Independent project audit remediation (R28 – R37)

Authoritative spec for this round. Baseline: `main` `af7bc2f` (D06 / D06-C deployed, live `2072bd4` = same product
code). Scope: reliability, calibration recovery and user-experience defects R28 – R37 only — no new scene, character,
game feature, fireworks or App Store work (Directive 07 §0).

Sources read before writing: `docs/DIRECTIVE_06_SPEC.md` (D06 / D06-S / D06-C §C1 – §C12, still authoritative for
everything not changed here), `docs/state/CURRENT.md` (evidence ledger), `docs/TEST_PLAN.md` § G1 (risk-based testing).
`AGENTS.md`: **not present in this repository** (searched the repo root and depth ≤ 4) — nothing to reconcile.
To avoid two specs saying different things, D06 sections that this round changes are listed in §9 and only this file
holds the new rule; `DIRECTIVE_06_SPEC.md` gets a one-line pointer.

Process (Directive 07 §1): every finding is verified on the unmodified build first (Before), acceptance rules and the
failure reproduction are written first (this file + the tests), production code changes after, the same inputs give
the After evidence. Thresholds are fixed here and are not relaxed after a result. A finding that cannot be reproduced
is listed with the reason and its evidence, not "fixed" blindly. Every D06 / D06-C acceptance stays in force.

## 1. Findings (verification status in §8)

| # | Sev | Area | Reviewer finding (short) |
|---|---|---|---|
| R28 | HIGH | calibration recovery | cold start uses the DEFAULT camera identity (`inner`) before any camera is live: a user whose only valid profile is `other` (or `outer`) sees 未校準, the builder disables head tracking and the show silently runs MANUAL SIMULATION; after `resolveIdentity()` the same state is calibrated |
| R29 | HIGH | calibration recovery | `axisInvalidatedByUpgrade` is computed once at load and never cleared: after a successful recalibration (writeVisual → axisVersion 3, draft committed) `setupUi.calibrated` stays false; one old profile blocks every valid one |
| R30 | MEDIUM | STEP 4 sampling | `SightSampler.take()` checks the target age (400 ms), ≥ 4 samples and the horizontal x spread only: 4 samples inside 99 ms with the eye height changing 60 mm are accepted (spread 0) |
| R31 | MEDIUM | result display | after 用估算值繼續, a later successful advanced calibration still shows 「用估算值繼續（未校準）」 next to 「校準可信程度：高（進階校準）」 (renderDone reads the stale `vcal.estimated`) |
| R32 | MEDIUM | character | Seed-san ready → pick Mint → pick Seed-san again before Mint finishes → Mint is loaded in the end |
| R33 | MEDIUM | character, offline | offline cold start, pick an un-downloaded character: `characterState=ready`, `characterError` set, retry hidden, no message |
| R34 | MEDIUM | builder | a scene previewed in the builder and abandoned (上一步 → Home) overwrites the last show: 繼續上次展示 plays the abandoned preview |
| R35 | MEDIUM | diagnostics | Home 匯出診斷報告 exports `recording.length = 0` (Home stops the frame loop; the recorder samples on frames) |
| R36 | MEDIUM | privacy | the visual-calibration diagnostic record stores `session.deviceId`, raw eye mid-points, IPD readings and per-sample records |
| R37 | MEDIUM | G1 | `select-tests.mjs` does not select the D06-C core flow for `visual-calibration.ts` / `consumer-ui.ts`; the D06-C journeys are behind `D06_JOURNEYS=1` (GPU) |

## 2. Phase A — calibration recovery

### 2.1 R28 — stored calibration availability ≠ active camera identity

Definitions (pure functions in `src/calibration/availability.ts`, used by the UI, the controller and the tests):

- `profileValid(cal, role, dual)` = `axisCalibrated ∧ axisVersion = AXIS_CAL_VERSION ∧ directionConfirmed ∧
  (centreCalibrated ∨ mount = custom ∨ ¬dual)` — the existing rule, one place.
- **Stored availability** `availableRoles(cal, dual)` = the roles whose profile is valid, when `deviceConfirmed ∧
  setupComplete` (and the crease is known, unchanged rule). Home status, the builder's 頭部追蹤 switch, the cold-start
  screen and Settings use THIS (no camera needed). `setupUi.calibrated` = `availableRoles ≠ ∅`.
- **Active verification** `profileApplies(cal, identity, dual)` — only for a LIVE camera whose identity was resolved
  from the actual stream: `profileValid(role)` and, for the unassigned role `other`, the profile's
  `boundDeviceId` equals the camera's deviceId (`null` = a profile stored before this version, see below).
  Two different devices that both resolve to `other` are **not** equivalent.

Rules:
1. Home never opens the camera (unchanged D06 rule); cold start shows 已校準 when `availableRoles ≠ ∅`.
2. 開始展示 with head tracking on → the camera is started, its identity resolved, then checked (`setup.camCheck`):
   `checking` → `ok` | `unverified` (`uncalibrated` / `other-device`) | `blocked` (`denied` / `error`).
   Only `ok` continues to the existing viewing-position check and the show. The show is never entered in a mode the
   user did not choose: no silent MANUAL SIMULATION.
3. `unverified` / `blocked` show one panel (lower display) with the reason and three actions: **重試** (restart the
   camera, check again), **校準呢個鏡頭** (the quick visual calibration for THIS camera), **用模擬模式繼續**
   (labelled simulation). Messages:
   - uncalibrated: 「呢個鏡頭未校準。可以重試、校準呢個鏡頭，或者用模擬模式繼續（冇真實頭部追蹤）。」
   - other-device: 「而家用緊嘅鏡頭同上次校準嗰個唔同。可以重試、校準呢個鏡頭，或者用模擬模式繼續（冇真實頭部追蹤）。」
   - denied: 「鏡頭權限被拒絕。可以喺瀏覽器設定重新允許鏡頭再重試，或者用模擬模式繼續（冇真實頭部追蹤）。」
   - error: 「未能開啟鏡頭。可以重試，或者用模擬模式繼續（冇真實頭部追蹤）。」
4. Another camera's profile is never applied to an unverified camera: while `camCheck ≠ ok` the show is not entered,
   READY is not accepted and 繼續展示 is not offered.
5. Binding: a successful calibration (quick visual or advanced) of the role `other` stores `boundDeviceId` = the
   calibrated camera's deviceId and `boundLabel` = its label in that profile (necessary camera-pairing data, §6). Roles
   `inner` / `outer` are bound by `cameraAssignments` (unchanged). A camera whose deviceId differs is the bound camera
   again only when its label equals `boundLabel` AND no other available camera (enumerateDevices) has that label; it is
   then re-bound to the new deviceId. Two cameras with the same label are never taken as one. *(Added during
   verification, §8.3: browsers can report a new deviceId for the same camera — Chromium's fake device does on every
   page load — and a deviceId-only binding would then ask for a recalibration on every launch.)*
6. Upgrade: a valid `other` profile stored before this version has `boundDeviceId = null`; the first camera verified
   with it adopts it (bound at that moment, so the existing user is not asked to recalibrate; directive: 不要要求
   Owner 重新進行整套校準). Any later, different device is `other-device`.

### 2.2 R29 — upgrade notice ≠ calibration validity

- `sanitize()` already invalidates every profile below `AXIS_CAL_VERSION` (unchanged). Validity is `profileValid` only;
  the global `axisInvalidatedByUpgrade` no longer takes part in it.
- The upgrade state is per profile: `upgradeInvalidated` = the roles that were stored valid with an older method at
  load. A role leaves the set when a calibration of that role is **committed valid** (visual success, advanced READY).
  Cancel, failure, rejection and 用估算值繼續 never remove it (they do not produce a valid profile).
  `axisInvalidatedByUpgrade` = `upgradeInvalidated ≠ ∅` (the one-time notice only).
- A reload reads the stored profiles again: a recalibrated profile is stored with version 3, so it is valid and not in
  the set — the same answer as in the session.

### 2.3 R31 — one result of the run

`setup.runResult = { kind: 'calibrated' | 'estimated', method: 'visual' | 'advanced', confidence, role }`, set exactly
where a run ends with a stored result (visual success; 用估算值繼續; advanced READY) and cleared when a new run starts.
The 校準完成 title, mark, confidence line and Home status all read it (and `availableRoles`); `vcal.estimated` is no
longer read by the UI. Estimated → title 「用估算值繼續（未校準）」, mark ≈, confidence 估算; calibrated → 校準完成, ✓,
the run's confidence (advanced: 高（進階校準）).

## 3. Phase B — R30 STEP 4 sampling

Per sample i of the hold window, the alignment residual on the target's sight plane `x = a + k·y`
(`sightPlane()`, the plane the solver uses; probe: for 100 / 120 / 140° hinges the plane does not depend on z,
∂x/∂z = 0; side targets k = ±0.272, centre k = 0):

`r_i = x_i − (a + k·y_i)`.

Gate (all must hold; reason codes in brackets):
1. freshness — newest sample ≤ `FRESH_MS` 300 ms old (unchanged) [`stale`];
2. target time — the target has been shown ≥ `HOLD_MS` 400 ms (unchanged) and the window
   `[now − HOLD_MS, now]` holds ≥ `HOLD_MIN_FRAMES` 4 new frames (unchanged) [`short`];
3. **observed duration** (new) — the window's samples span ≥ `HOLD_SPAN_MS` = 300 ms
   (= 3 frame intervals at 10 Hz, the lowest supported tracking rate: 4 frames at 10 Hz span 300 ms) [`short`];
4. **continuity** (new) — no gap between consecutive window samples > `HOLD_GAP_MS` = 200 ms (2 frame intervals at
   10 Hz: one missing frame at the lowest rate is tolerated, a tracker freeze is not) [`gap`];
5. **alignment stability** (changed) — peak-to-peak of `r_i` ≤ `HOLD_SPREAD_M` = 2 σ = 4 mm (σ = AIM_SIGMA 2 mm, the
   same bound as before, now on the quantity that decides the alignment) [`moving`]. Moving ALONG the plane
   (x following a + k·y), moving in depth, or moving vertically at the centre target (k = 0) does not change r and is
   accepted. Without a plane (no layout) the gate falls back to the x spread (previous rule).

The accepted eye is the window mean (unchanged). STEP 4 still never writes the IPD; no step or tap is added.
Reviewer case (right target, k = 0.272): samples 300 / 333 / 366 / 399 ms, take(401) → span 99 ms → `short`; the same
eye path at 10 Hz spacing → r spread = 0.272 × 60 mm = 16.3 mm → `moving`.

The refusal note for `gap` reuses the `stale` text (「追蹤中斷咗，請望住手機再試一次。」).

## 4. Phase C — consumer experience

### 4.1 R32 — last user selection wins
Every pick is a new request; a request completes only if it is still the last one (existing `loadSeq`). Picking the
character that is already on stage while another is downloading **cancels** that download (`App.cancelCharacterLoad`):
state back to ready, progress cleared, the late model is released (existing `stillWanted` → `deepDispose`). Leaving
the builder without starting the show cancels a pending download too (R34). One model on stage (character root holds
one model).

### 4.2 R33 — stage state ≠ download state
`App.characterDownload = { url, state: 'loading' | 'error', progress, error } | null` is the state of the requested
character; `characterState` stays the state of the character on stage. A failed download keeps the current character,
shows 「未能下載「<名>」：<原因>。目前角色保留。」 and a **再試一次** button (char-retry), and keeps the card unpressed.
Offline (navigator.onLine false or the fetch fails) the reason is 「離線中，需要連線先可以下載」. Cards show
「已下載」 (in the offline cache) or 「需要連線」 (not cached, offline) — read from the Cache Storage, never a network
request.

### 4.3 R34 — builder draft ≠ last confirmed show
- The builder edits a **draft** (scene, character, motion, facing, 眼神跟隨, 一直望住我, 頭部追蹤, 顯示操作列),
  previewed live. Only **開始展示** commits it as the last show (stored prefs: scene, motion, tracking, controls;
  character key; facing / eye / watch kept in memory as before).
- Leaving the builder without starting (上一步 on 1/3 → Home) restores the last show's scene / character / motion /
  facing / switches and cancels a pending character download.
- 繼續上次展示 always plays the last confirmed show. Changes made inside the show (switch sheet) are part of the show
  and are stored (unchanged).

### 4.4 R35 — diagnostics export from Home
- The recorder keeps a rolling history of the last 30 s of SHOW frames (10 Hz, ≤ 300 numeric samples; same fields as
  before; ticks only on frames that are already rendered — no extra loop; T1 idle / thermal rules unchanged).
- Export while the show runs: a new 10 s recording (unchanged).
- Export from Home (loop stopped): the report is written at once with the history of the most recent show
  (`recording` = those samples, `recordingSource = 'last-show'`, `recordingAgeS`). Without history:
  `recording = []`, `recordingSource = 'none'`, `recordingNote` = 「冇最近展示嘅數據：請喺展示入面撳「更多 → 匯出診斷報告」錄製 10 秒。」
  and the same text as a toast. The camera is never started for an export.

### 4.5 R36 — local data minimisation
The visual-calibration diagnostic record (`spatial-hologram.visual-calibration`) is version 3 and stores only:
result, confidence, step confidences, plane key, reset reasons, the solver's outcome / code / offset / SDs /
consistency residuals / held-out check residuals, and per alignment `{ side, role, residualMm, hold: { frames,
spreadMm, spanMs } }` and the time. It never stores deviceIds, raw eye mid-points, IPD readings, filtered eye
positions or the stream number. Older records (version ≤ 2) are rewritten to version 3 at start-up (migration); 清除資料
removes the record (unchanged: every `spatial-hologram.*` key). Detailed per-sample data exists only in memory during
the run. The camera pairing data stays in the calibration (`cameraAssignments`, `boundDeviceId`) — needed to pick the
right profile (§2.1). Inventory: §6.

## 5. R37 — G1 coverage

- New deterministic consumer regression `tests/e2e/d07-consumer.spec.ts` (duo-chromium; fake camera + a labelled
  landmarker stub; no GPU requirement, no `D06_JOURNEYS` gate): cold start with each stored-profile case, camera
  identity check, actual tracking mode, live samples and eye movement in the show, back to Home; R29, R31 – R36.
- `select-tests.mjs`: `src/setup/**`, `src/calibration/**`, `src/tracking/**`, `src/ui/consumer-ui.ts`,
  `src/ui/setup-ui.ts`, `src/app.ts`, `src/diagnostics/**`, `src/character/**` select the relevant d07 cases;
  `visual-calibration.ts` selects the D06-C unit tests too (already by `vitest related`).
- Selector self-check `tests/unit/select-tests.test.ts`: the reviewer's dry run must contain the d07 regression;
  every selected spec exists; a selection never equals the whole suite; GPU-gated specs (`d06c-calibration`,
  `d06-journeys`) are never selected for daily CI.
- Skipped is not passed: the selector's `--exec` run reports `TARGETED_TESTS_PASSED` only when every run exited 0 AND
  ran at least one test without skipping all of them (Playwright JSON stats: `expected > 0`); otherwise
  `TARGETED_TESTS_INCOMPLETE`.

## 6. Local data inventory (R36)

| Key | Content | Why | Exported in 診斷報告 |
|---|---|---|---|
| `spatial-hologram.calibration` | device / display / scale / crease / hinge; per-camera profiles (mapping, lateral correction, flags, `boundDeviceId` for `other`); `cameraAssignments` (deviceId → role) | needed to render and to pick the right camera profile | profile numbers only; deviceIds never (unchanged rule) |
| `spatial-hologram.visual-calibration` | §4.5 v3 summary | diagnostics of the last visual calibration | yes (it has no identifiers) |
| `spatial-hologram.experience` / character key / welcomed / fps | last confirmed show, preferences | resume | no |
| memory only | live eye, per-sample STEP 4 data, recorder history | the session | recorder history yes (numbers) |
Camera images and face landmarks are never stored or sent (unchanged).

## 7. Acceptance

| AC | Rule |
|---|---|
| AC-R28a | cold start, stored valid profile only for `inner` / `outer` / `other` (bound to the live camera): Home 已校準, builder 頭部追蹤 enabled, 開始展示 → `camCheck = ok` → show in **LIVE CAMERA**, ≥ 10 processed camera frames, tracking status `tracking`, and the eye follows the viewer (Δx ≥ 30 mm for a 60 mm head move) |
| AC-R28b | unassigned camera (assignments name another device, only that role valid): Home 已校準; show entry → `unverified/uncalibrated` panel with 重試 / 校準呢個鏡頭 / 用模擬模式繼續; step never `show` until a choice; mode never silently MANUAL SIMULATION |
| AC-R28c | `other` profile bound to device A, live device B: `unverified/other-device`; the profile is not applied (no show) |
| AC-R28d | camera denied (WebKit, real NotAllowedError): `blocked/denied` panel; 用模擬模式繼續 → show labelled simulation |
| AC-R28e | no valid profile: Home 未校準, builder tracking disabled with its note, show = labelled simulation (unchanged) |
| AC-R28f | after a LIVE show, a reload (PWA, SW active): Home 已校準, show → LIVE CAMERA again |
| AC-R28g | legacy unbound valid `other` profile: adopted by the first verified camera (`boundDeviceId` set, show LIVE) |
| AC-R28h | Home never starts the camera (camera state not active, mode STATIC VIEW on Home) |
| AC-R29a | stored v2 `inner` profile → recalibration via the quick visual steps succeeds → `setupUi.calibrated` true, Home 已校準, in session AND after reload |
| AC-R29b | stored v2 `outer` + valid v3 `inner` (live camera inner): calibrated true (one old profile blocks nothing) |
| AC-R29c | cancel / rejected result / 用估算值繼續 after the upgrade: `inner` stays invalid and in `upgradeInvalidated` |
| AC-R30 | unit: reviewer case rejected (`short`); 10 Hz same path → `moving` (r spread 16.3 mm); burst; tracker freeze (gap); vertical movement at the side target rejected / at the centre accepted; normal 15 Hz and 10 Hz still → ok; movement along the plane → ok; every R25-e sampler case and every §C12 AC unchanged |
| AC-R31 | estimate, then advanced recalibration success: title 校準完成, ✓, 校準可信程度：高（進階校準）, Home 已校準 — all consistent; estimate alone: ≈ / 未校準 / 估算 |
| AC-R32 | A→B→A, A→B→C, A→B then leave the builder (late B): the last choice (or the last show) is on stage; one model under the character root; no loading state left |
| AC-R33 | offline cold start (real SW), pick an uncached character: current character kept, message + 再試一次 visible; card 「需要連線」; back online, 再試一次 loads it |
| AC-R34 | show dots → Home → 開始體驗 → preview meadow → 上一步 → Home → 繼續上次展示 = dots (character / motion likewise) |
| AC-R35 | after a show, Home export: `recording.length > 0`, `recordingSource = last-show`, camera not started, loop not restarted; no show yet: `recording = []` + note |
| AC-R36 | after success and after a rejection the stored record has no deviceId / raw / ipd / filtered fields; a v2 record is migrated at start-up; 清除資料 removes it; camera pairing intact |
| AC-R37 | selector self-check passes; reviewer dry run selects `d07-consumer`; GPU-gated specs not selected |
| AC-KEEP | §C12 R25 – R27 unit (10 tests) and the affected D06-C journeys still pass |

## 8. Verification results
Written after the runs; no threshold in §3 – §7 was changed by a result. Details, durations and evidence files:
`docs/evidence/d07/REPORT.md`.

### 8.1 Every finding reproduced on the unmodified build (`af7bc2f`, Before)
R28 (outer / other / legacy other / changed deviceId → 未校準 + silent MANUAL SIMULATION; unassigned camera → LIVE
show on an uncalibrated profile via 繼續展示; also seen on the deployed `2072bd4`: a fresh first-use calibration stores
only `other`, so every returning user saw 未校準), R29, R30, R31, R32 (A→B→A and A→B→leave end on B), R33, R34, R35,
R36, R37. Controls passing on Before: inner valid, no valid profile, A→B→C.

### 8.2 Test-harness defects found and fixed while reproducing (not product changes)
- Service worker answered the held character download → `page.route` never saw it (R32 tests block the SW).
- ×3 device pixel ratio + software GL starved animation frames → Playwright's stability / scroll checks never ended
  (the d07 spec uses DPR 1 and the page's own `scrollIntoView`).
- No 繼續展示 for a verified camera in headless runs: the viewing-position READY needs the tracking-latency check,
  which software GL fails; the user's own 繼續展示 is used and recorded (`continued`).
- The runner applies the file's `use.permissions` to a manually launched WebKit context → the denied case passes
  `permissions: []` explicitly.
- Under parallel software-GL load the tracking rate drops below the 10 Hz the R30 gate supports and the advanced
  READY latency check fails → the consumer regression runs with one worker (`--workers=1`, also in the selector);
  STEP 4 taps that the gate refuses are re-tapped like a person (refusals recorded).

### 8.3 Found during verification
- deviceId rotation (Chromium fake device; real browsers can do it after site data / salt changes): rule 5 label
  re-identification added (above). Unit + e2e cases added; nothing relaxed.
- `d06c-calibration` §C12 R26 read the per-alignment session from the STORED record; R36 removes it from storage, which
  made the "ONE binding" assertion pass trivially (all null). The tests now read the run's records in memory; the
  assertions are unchanged.
- Pre-existing, not caused here: `d06-layout` "Journey E · 800 … Home 設定 sheet on top" fails on `af7bc2f` too
  (untouched, out of scope).

## 9. D06 sections superseded
- §C12 R25-D tap gate: rule 3 (observed duration), 4 (continuity) added, 5 changed to the plane residual (§3).
- §C12 / C11 stored visual record: no `session` / raw / filtered fields any more (§4.5); the run's binding is checked in
  memory.
- D06 setup flow "show entry": the camera identity check (§2.1) runs before the viewing-position check.
- D06-C §C11 R20 done screen: reads `runResult` (§2.3).

## 10. Upgrade risks
- **未確認 on the device**: whether iPhone Safari / the home-screen PWA keeps the camera deviceId stable across launches.
  If it rotates and two cameras share one label, the user gets the 「而家用緊嘅鏡頭同上次校準嗰個唔同」 panel and has to
  recalibrate (never a silent wrong profile).
- A legacy valid `other` profile is bound to the first camera verified with it (§2.1 rule 6). If that first camera is
  not the one the user calibrated, the user gets a wrong-but-labelled calibration until recalibrating — the same as
  the previous version's behaviour, now at most once.
- The diagnostic record is rewritten at start-up (v2 → v3); its old raw fields are removed (cannot be restored — they
  are diagnostics only, never used for rendering).
- Builder choices that were stored immediately before are now stored only at 開始展示 — a user who previewed and left
  without starting no longer changes the remembered show (the intended R34 behaviour).
