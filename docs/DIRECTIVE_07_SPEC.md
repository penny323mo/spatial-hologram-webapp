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

---

## 11. Addendum — independent review of PR #28 (HEAD `587c368`): R38 – R42 + R33 UI

Reviewer decision: ACCEPT WITH CONDITIONS. Everything in §1 – §10 stays. This addendum is written BEFORE any R38 – R42
fix; the Before evidence runs on the unmodified `587c368` build. No threshold below is changed after a result.

### 11.1 R38 HIGH — a camera check is bound to ONE live camera
A `camCheck = ok` is a statement about one stream of one camera. It records the **binding**
`{ role, deviceId, label, serial }`:
- `serial` = `CameraEngine.streamSerial`, incremented every time a stream becomes active (first start, 重試, restart,
  the re-acquisition after the page was hidden). (`TrackingManager.streamGeneration` only counts `startCamera`, not the
  engine's own resume — it is not enough.)
- `label` = the live track's label (identity evidence, §11.2).

`bindingHolds(b, now)` (pure, `availability.ts`) = camera state `active` ∧ same `serial` ∧ same `role` ∧ same
`deviceId` ∧ same `label`. Evaluated from fields the app already holds — no `enumerateDevices`, no camera restart, no
per-frame allocation beyond the comparison.

Rules:
1. In the viewing-position step AND in the show (purpose show), every `setup.tick` first checks an `ok` binding; when it
   no longer holds the check returns to `checking` and is evaluated again (§2.1 rules + §11.2) as soon as the camera is
   `active`. A recovered stream of the SAME camera (exact match) is `ok` again at once — no recalibration, no panel.
2. READY auto-entry and the manual 繼續展示 both re-check the binding at that moment; a stale binding never enters the
   show (`verifyCamBinding()`; 繼續展示 is refused and the panel / 確認緊鏡頭… is shown).
3. While a show-entry check is not `ok` the tracked eye is NOT used: `TrackingManager.profileHold = true` → `sample()`
   returns the world-space hold (the existing tracking-loss hold, eased to the default eye) — never the eye computed
   with a profile that may belong to another camera, and never a switch to simulation.
4. In the show, a check that ends `unverified` / `blocked` shows the same panel (§2.1 rule 3) over the show; 重試 /
   校準呢個鏡頭 / 用模擬模式繼續 are the user's explicit choices. `checking` in the show (hidden → visible, restart) shows
   「確認緊鏡頭…」 in the show hint.
5. Hidden → camera released (T1-7) → state `idle` → `checking`; visible → the engine resumes → `active` → re-check
   (exact match → `ok`). Permission revoked → `blocked/denied`.
6. Identity unavailable (no deviceId on the live track) is never an exact match (§11.2).

AC-R38 (deterministic seam = the production `CameraEngine` fields + `setup.tick`, in the production build; the pure
rule in unit tests):
| case | expected |
|---|---|
| A→B during position | `ok` → `checking` → `unverified/other-device` (or `confirm`, §11.2); `hud-continue` hidden; READY / 繼續展示 never enter the show |
| A→B during show | the step stays `show`, `profileHold` true, panel shown; no LIVE eye from B's frames until a choice |
| same role, different deviceId | binding stale → re-checked under §11.2 (never `ok` without evidence) |
| inner→outer | re-checked: outer valid → `ok` with role `outer`; outer invalid → `unverified/uncalibrated` |
| stream restart, same camera | binding stale (serial) → `ok` again without panel or recalibration |
| hidden → visible | `checking` while released, `ok` after resume (same camera) |
| permission revoked | `blocked/denied` panel |
| identity unavailable | not `ok` without confirmation (§11.2) |

### 11.2 R39 HIGH — camera identity evidence classes
`profileApplies` (`other` role) returns a **match class**; only `assigned`, `exact` and `legacy` apply without asking:

| class | evidence | result |
|---|---|---|
| `assigned` | role `inner` / `outer` resolved from `cameraAssignments` by the exact deviceId (or the auto front camera on a non-foldable device, unchanged) | applies |
| `exact` | `boundDeviceId ≠ null` ∧ live deviceId ≠ null ∧ equal | applies |
| `legacy` | profile stored before D07 (`boundDeviceId = null ∧ boundLabel = null`) ∧ live deviceId ≠ null | applies; bound now (migration, §2.1 rule 6 kept) |
| `probable` | bound, live deviceId differs or is missing, live label = `boundLabel`, the label is unique among the enumerated cameras AND the enumeration contains the live camera | **ask** (one tap) |
| `unknown` | no usable evidence: live deviceId missing with no matching label, legacy profile with a missing live deviceId, or the enumeration does not contain the live camera (partial list) | **ask** (one tap) |
| `different` | bound, deviceId differs and the label differs, is missing on the profile, or is shared by two enumerated cameras | `other-device` (no confirm offered) |

- **ask** = `camCheck.state = 'confirm'`: the panel adds 「係同一個鏡頭」 to 重試 / 校準呢個鏡頭 / 用模擬模式繼續 with the
  text 「鏡頭識別資料同上次唔同（可能係瀏覽器更新咗鏡頭編號）。如果係你上次校準嗰個鏡頭，撳「係同一個鏡頭」；唔肯定就重新校準。」
  Confirm with a live deviceId → the profile is re-bound to it (user consent is the evidence); confirm without a deviceId
  → accepted for this page session only (memory, keyed by role + label + null id), the stored binding is unchanged.
- The label is supporting evidence only; it never applies a profile on its own. Chromium's fake camera (new deviceId on
  every context) therefore needs the one tap in the tests — production identity rules are not relaxed for it.
- `bindProfile()` returns whether it stored a binding; with no deviceId it stores nothing and says so (`false`).
- No new stored data: the binding is the existing `boundDeviceId` / `boundLabel` (§6); no hardware fingerprint.
- Saved pairing data reused: `cameraAssignments` (exact deviceId → role) and the bound profile (exact) need no question.

AC-R39 (unit, the production `profileApplies` / `bindProfile`): null→null = `unknown` (ask, nothing bound after
confirm); A→null = `probable` (ask, binding stays A); null→B = `legacy` (applies, bound B); A→B same unique label with
B enumerated = `probable` (ask; confirm → bound B); A→B duplicate label = `different`; A→B different label =
`different`; A→B same label but B not in the enumeration = `unknown`; legacy profile first upgrade = `legacy`; after
the confirm, reopening B = `exact`. e2e: the cold-start cases of §7 that use a stored binding from another context
now pass through ONE 「係同一個鏡頭」 tap, then LIVE (Journey B likewise).

### 11.3 R40 MEDIUM — STEP 4 hold: anchored on the newest sample, not on the tap time
Root cause: rule 2 (§3) counts the frames in `[now − 400, now]` and rule 3 needs their span ≥ 300 ms. For a steady rate
f the window holds `⌊0.4 f⌋` or `⌊0.4 f⌋ + 1` samples depending on where `now` falls between frames, so the span is
`(n − 1)/f` and drops below 300 ms for part of every frame interval when `⌊0.4 f⌋ / f < 0.3 + 1/f`… e.g. 11 Hz:
4 samples span 273 ms (fails) / 5 samples span 364 ms (passes) — the reviewer's 1428/3000. The verdict changes between
frames although no new information arrived.

New gate (same reason codes + `rate`), evaluated on the samples only (`now` is used for freshness and target time):
1. freshness — newest sample ≤ `FRESH_MS` 300 ms old [`stale`] (unchanged);
2. target time — target shown ≥ `HOLD_MS` 400 ms [`short`] (unchanged);
3. continuity — no gap > `HOLD_GAP_MS` 200 ms between consecutive samples in `[last.t − HOLD_MS, last.t]` [`gap`]
   (unchanged value; the window is anchored on the newest sample);
4. **rate** — `[last.t − HOLD_MS, last.t]` holds ≥ `HOLD_MIN_FRAMES` 4 samples [`rate`] (the old rule 2 frame count,
   anchored on the newest sample). For any steady f ≥ 10 Hz the anchored window holds ⌊0.4 f⌋ + 1 ≥ 5 samples; below
   7.5 Hz it never holds 4. The message names the real cause: 「追蹤太慢（每秒少於約 10 格），請改善光線或者關閉其他 app，再試。」
5. **observed duration** — the evaluation set E = the anchored window, extended back over the continuous run (no gap >
   200 ms, after the target appeared) until its span ≥ `HOLD_SPAN_MS` 300 ms; span(E) < 300 ms → [`short`];
6. stability — peak-to-peak plane residual over E ≤ `HOLD_SPREAD_M` 4 mm [`moving`] (unchanged value and quantity).
The accepted eye is the mean over E. The verdict only changes when a NEW sample arrives or freshness runs out — the
stable state is latched between frames. Real movement (a new sample off the plane), a gap, a freeze (stale) or tracking
loss (`lost()` clears the samples) cancel it at once. No threshold value changes (300 / 400 / 4 / 300 / 200 / 4 mm).

Live hint (no extra step): during STEP 4 the controller evaluates the gate each frame (`vcalHold`) and the card shows
「✓ 已對準，可以撳「已經係直線」」 when it passes, otherwise the reason (保持唔郁 / 追蹤中斷 / 追蹤太慢).

AC-R40 (unit, the production `SightSampler`, stationary eye x 80 / y 250 / z 420 mm, plane a = 0.012, k = 0.272, the
sample time quantised to the render tick (the production push), `take()` at every ms of t = 1000 – 3999 ms):
- render 30 Hz: tracking 10, 11, 12, 13, 14, 15, 20, 30 Hz → 3000/3000 each; also render 60 and 120 Hz at
  10 / 11 / 13 / 15 / 30 Hz → 3000/3000;
- 7 Hz → 0/3000 and every refusal says `rate`;
- jitter: 10 Hz and 15 Hz with ±20 ms seeded uniform capture jitter, render 30 Hz → 3000/3000;
- dropped frames: 15 Hz with every 7th frame dropped → 3000/3000; 10 Hz with one dropped frame → refused (`rate` / `gap`
  never `ok` with < 4 frames in 400 ms) for at most 400 ms after the drop, then `ok` again;
- every R25 / R30 refusal case (§3, AC-R30) unchanged: reviewer burst `short`, 10 Hz vertical move `moving`, freeze
  `gap` / `stale`, centre vertical / along-plane `ok`, 10 / 15 Hz still `ok`; §C12 sampler tests unchanged.
- Before (`587c368`) reproduces the reviewer's table (render 30 Hz: 7 / 8 / 9 / 11 / 12 / 14 Hz < 3000/3000).

### 11.4 R41 MEDIUM — a character switched in the show is committed when it is on stage
- Builder preview (`builder` step): not committed (R34 unchanged).
- Show (`show` step, 切換 sheet): `loadCharacter(…, remember = true)` → stored only on SUCCESS, and only while it is
  still the current request (`seq`); a failure keeps the last stored character; a later pick supersedes it (R32).
- Leaving the show (返回 → Home) cancels a download in flight (`cancelCharacterLoad`, as the builder exit does): a late
  result never lands on stage nor in storage.
- 開始展示 while the builder's pick is still downloading: the pending request is marked to be committed on success
  (`commitCharacterOnLoad()`); the character on stage is not stored over it.
AC-R41 (production UI, real taps): show A→B (loaded) → Home → reload → 繼續上次展示 = B; builder A→B → 上一步 to Home
→ resume = A; show A→B fails (offline / held 404) → resume = A; show A→B→C → resume = C; show A→B pending → 返回 →
late B is released, stored = A.

### 11.5 R42 MEDIUM — one show = one history session
- `SpatialRecorder.endShow()` is called when the setup step becomes `home` / `welcome` (main.ts, `setup.onChange`);
  the next show frame starts a new session: the history is cleared, `session` increments. Pause, 切換 / 更多 sheets,
  background (hidden → visible) keep step `show` → same session. Recalibration from the show ends at Home (D06) → new
  session.
- Bounded 30 s / 300 samples, the 100 ms cadence on drawn frames and the T1 idle rule are unchanged; no new loop.
- The report adds `recordingSession`.
AC-R42 (unit, the production recorder): show 1 = 10 samples → home → show 2 = 10 samples → `useHistory()` = 10
samples, all from show 2; pause / hidden inside one show → one session; no show → `source none` + note.

### 11.6 R33 UI — the retry is brought into view
On the transition to a download error the builder body scrolls the message + 再試一次 into its visible area
(`scrollIntoView({ block: 'nearest' })` on the error block, inside `.b-body` only — the builder never moves over the
character or the crease). Style unchanged (translucent).
AC-R33-UI (669 × 951 CSS px, real service worker, offline): the retry rect lies fully inside the `.b-body` visible rect;
`elementFromPoint` at its centre, top + 2 px and bottom − 2 px returns the retry button; the builder's top edge is not
above its own `--dock-top` (unchanged position).

### 11.7 Test scope (G1)
Unit first (R38 rule, R39, R40, R42). Targeted e2e only: new `d07-review.spec.ts` (R38 position / show / restart /
hidden, R39 confirm tap, R41 ×5, R33-UI); re-run only the existing cases whose path changes: d07-consumer R28 cold-start
cases that now need the confirm tap, Journey B, d06c §C12 sampler-related cases. No full d07-consumer, no Full
Regression, no VO, no SwiftShader study, no repeat of the reviewer's PWA-upgrade run (migration / SW untouched).

### 11.8 Verification results (written after the runs; no threshold or AC in §11.1 – §11.7 was changed)
Details and files: `docs/evidence/d07/REPORT.md` §6, `docs/evidence/d07/review/`.
- Every review finding reproduced on the unmodified `587c368` source (Before build = `fc19399`, docs-only difference):
  R38 (an ok check survived A→B in position — READY then entered the show with camera B — and in the show the eye
  followed B; hidden / revoked kept `ok`), R39 (null→null / A→null applied, A→B same label re-bound without asking),
  R40 (render-quantised scan: 10 Hz 1900/3000, 11 Hz 1336/3000 …), R41 (show switch not stored; late download landed
  after 返回), R42 (20 samples, 10 from the previous show), R33 UI (retry bottom 890.5 > body bottom 880).
- **AC-R40 7 Hz NOT MET**: 166/3000 confirmation points pass (all refusals say `rate`). §11.3's "below 7.5 Hz it never
  holds 4" ignored the render-tick quantisation of the sample time: a 7 Hz camera on a 30 Hz render grid gives
  133.3 / 166.7 ms intervals, and three 133.3 ms intervals put 4 samples into the inclusive 400 ms window. The derivation
  was wrong, not the rule; the test keeps the registered expectation (fails) — Reviewer decision. 10 – 30 Hz (render
  30 / 60 / 120 Hz, jitter ±20 ms, dropped frames) meet their AC (3000/3000).
- Test-harness defects found in the After runs (not product changes): `locator.textContent()` on an absent show hint
  waited until the test timeout (R39 hung; R38 position was delayed until READY had entered the show with camera A) →
  read without waiting; the camera seam pinned the track's deviceId but not the enumeration, so the live camera was
  "not enumerated" (`unknown` instead of `probable`) → the seam pins both (a real browser lists the live camera).
- `d07-consumer` R31 (advanced READY) fails in this session on the After build (×2) AND on the unmodified `587c368`
  build (×1, render 17 – 20 fps < the 24 fps latency floor; host load average 18 from an unrelated process); it passed
  once on `587c368` in the same session. Classified as environment (headless software-GL render rate at the threshold);
  NOT counted as passed.
- Found in the After screenshot: the R38 panel over the show overlapped the show bar and the position hint → the panel
  sits above the show bar and the hint is hidden while it is shown (CSS / one line in `SetupUI.render`).

## 12. Independent review round 2 (baseline `1ee531b`, decision REQUEST CHANGES) — addendum before any fix
Source: the reviewer's source audit and Chromium reproductions of `1ee531b`. §11 stays in force except where a rule
below replaces it (named). R33 UI is accepted and not touched. Evidence of §11 is kept; this round writes to
`docs/evidence/d07/review2/` (and new `D07_PHASE` names), never over an older file.

### 12.1 R38a HIGH — the camera binding is verified BEFORE a sample is used
Root cause: `App.frame` takes the eye (`tracking.sample()`, before `renderer.render()`), and only then emits `frame` →
`setup.tick()` re-validates the check. A camera that changed under an `ok` check is used for the first frame(s), and
`lastShown` becomes that camera's eye, so the following hold keeps it (reviewer: frame 38 = camera B, shownX 59.998 mm;
frame 39 still 59.998 mm). Nothing runs while the show is paused / idle (no drawn frame → no tick → no panel).

Rule (replaces the "tick sets profileHold" part of §11.1):
- The tracking manager holds the show-entry gate `profileGate`: `null` (no show-entry check: developer / calibration /
  simulation / static — unchanged), `'hold'` (check not ok) or the verified `CamBinding`. `sample()` compares the live
  binding (camera state, role, deviceId, label, stream serial — fields already held; no enumeration, no restart, no
  per-frame work beyond five comparisons) with the gate BEFORE a tracked eye is used. Mismatch → the eye is held at the
  last TRUSTED eye; the check is re-validated at once (synchronous notification to the setup controller).
- `lastShown` is written only from a trusted sample; `profileHeld` starts from it; `reacquire` blends from the held
  eye when the same camera is verified again (unchanged).
- Event path (no frame needed): camera state changes (`CameraEngine.onChange`) and identity re-reads
  (`TrackingManager.onChange`: recheckCamera / devicechange / posture) re-validate the check and refresh the panel at
  once, also while paused / idle (and request one frame).
- `profileHold` stays readable (true ⇔ the gate holds the eye).
AC-R38a (production UI, Chromium, deterministic camera seam; the render loop is held so the order is controlled):
A verified, show running. In ONE task: the seam switches the track to camera B (other id + label, recheckCamera), B's
sample is injected at +60 mm, then `app.frame` ×3 (each frame emits `frame` → `setup.tick`, as in the normal loop).
Recorded per frame: `snapshot.eye`, `lastShown`, `profileHeld`, `profileHold`, `camCheck`. Pass: on every frame
including the first, the shown eye x stays within 1 mm of camera A's last shown eye (never +60 mm), `lastShown`
unchanged, `profileHold` true, `camCheck` not `ok`. Idle: with the render loop stopped, A→B → within one task turn of
the camera event `camCheck` ≠ ok and the panel is in the DOM without any drawn frame. Kept: same-camera restart,
hidden → visible, revoked (§11.1 e2e re-run).

### 12.2 R38b HIGH — a consumer LIVE show entry is verified whatever steps come between (fail-closed)
Root cause: `SetupUI.start()` begins the check and may then `go('crease')`; `go()` cleared `camCheck` for every step
other than position / show, and `verifyCamBinding()` / the HUD treated `camCheck = null` as "no check" (pass).
Reviewer: bound A, live B, crease ok or skip → position with `camCheck null`, 繼續展示 shown → show LIVE with B.
Rule:
- The show-entry FLOW = `position`, `show`, and `crease` when it continues into position / show (`creaseNext`).
  Inside the flow the check is kept (an ok check stays bound to its stream and is re-validated, also during crease);
  leaving the flow (any other step) ends it (check cleared, gate null).
- `liveEntry` (the pending verification): set when the consumer asks for a LIVE show (`beginCamCheck`); kept through
  the flow; cleared on leaving it, and by the explicit choices 用模擬模式繼續 / static view.
- Fail-closed: in position / show with `liveEntry` and LIVE CAMERA, `camCheck = null` restarts the check (`checking`);
  `verifyCamBinding()` returns false for null while `liveEntry`; 繼續展示 is shown only for an ok check (or, with no
  consumer LIVE entry, as before — developer / test entry unchanged). READY auto-entry and 繼續展示 both verify.
- Crease-only UX (clarified): a stored valid profile whose crease line was aligned for another viewport height is
  NOT "uncalibrated". Before: Home 「○ 未校準」, the builder simulation-only, the status tap → full calibration. Now: Home
  「● 已校準 · 畫面高度改變咗，開始展示前會請你再對準摺痕」, the builder offers head tracking, 開始展示 → the short crease
  step → viewing position (check) → show. No recalibration. Settings sheet status says the same.
AC-R38b (production UI, real taps, 669×951, other profile bound to A): (a) live B, builder step 3, viewport → 669×931,
開始展示 → crease-ok → position: `camCheck` not null and not ok (`other-device`), panel shown, `hud-continue` hidden,
eye held; (b) the same with crease-skip; (c) live A through the same crease path → ok → 繼續展示 → show LIVE (eye moves);
(d) cold start at 669×931 with the 951 crease line, live A: Home not 「未校準」, builder not simulation-only,
開始展示 → crease → check ok → show LIVE. Nothing recalibrated in (a) – (d).

### 12.3 R39 HIGH — a confirmation is bound to the evidence it was asked on
Root cause: the `confirm` panel stored role + deviceId only; `confirmCamCheck()` compared state / role / deviceId and
wrote the binding with whatever label the camera reported at the tap (reviewer: label changed to "Other camera
(test)" while the panel was up → recheck → tap → `ok`, bound to the new label; reclassified it is `different`).
Rule: the panel keeps the full pending binding (`CamBinding`: role, deviceId, label, stream serial) + the class +
the enumeration evidence key (the listed deviceId|label pairs). At the tap the controller re-reads the live binding
and the enumeration and re-classifies (`profileApplies`). Anything changed — role, deviceId, label, serial, the class,
or the enumeration key — → nothing is written; the check restarts and the panel for the CURRENT evidence is shown (a
`different` camera gets the other-device panel). While the panel is up the same comparison runs on camera events and
per tick. Unchanged evidence → one tap, stored (deviceId) or session-only (no deviceId, memory; no fingerprint).
AC-R39 (production controller + real tap, Chromium seam): pending confirm → label change → tap: binding stays A,
panel other-device; → stream restart: not written, confirm asked again for the new stream, one more tap stores B;
→ duplicate label enumerated (no camera event) → tap: not written, other-device; → deviceId changes → tap: not
written, reclassified; unchanged → one tap → `ok`, bound B. No stale confirmation overwrites the stored profile.

### 12.4 R40A MEDIUM — STEP 4 sample time semantics and the tracking-rate policy
Reviewer decision kept: AC-R40 7 Hz = 0/3000 (§11.3); no expectation is relaxed. Root cause: `vcalTick` pushed
`t = render time`, so camera intervals were quantised to the render grid (7 Hz on 30 Hz render: three 133 ms steps
fit in 400 ms → 166/3000); and "4 frames in 400 ms" only guarantees ≥ 7.5 Hz, not 10 Hz (8 Hz 375 ms, 9 Hz 333 ms).
The §11.8 / REPORT statement that 8 – 9 Hz no longer pass was wrong (they passed 2600 – 3000/3000).

Time semantics (replaces §11.3's sample time):
- capture time `t` = `rawWorld.frameTs` = the tracking manager's `captureAt`: rVFC `captureTime`, else
  `presentationTime`, else the callback time (each accepted only if 0 < x ≤ now; all on the `performance.now()`
  clock) — used for the window, span, gaps and rate; `source` names which one;
- arrival `seenAt` = the render time the sample was first seen — used for freshness (R25 rule unchanged:
  now − seenAt(newest) ≤ 300 ms) and for "after the target appeared / after the last loss" (unchanged semantics);
- tap time = `performance.now()` at the tap (the gate is evaluated then; the live hint per frame);
- duplicates (same frame) and out-of-order / backwards samples are ignored; a backwards jump > 200 ms or a change of
  `source` is a time-base reset: earlier samples are dropped (the run restarts); a sample delivered > 300 ms after its
  capture, or with a capture time later than its arrival, is not used.
Rate policy (10 Hz = the minimum supported rate, as READY's `minTrackingHz`):
- the frame period P is measured on capture times over the newest continuous run (intervals ≤ 200 ms) inside the last
  1000 ms: P = span / Σ kᵢ, kᵢ = max(1, round(Δᵢ / median Δ)) (a dropped frame counts as the frames it replaced);
- `rate` refusal when the rate is PROVABLY below 9.5 Hz given the registered ±20 ms capture jitter:
  (span − 40 ms) / Σ kᵢ > 1000 / 9.5 ms. The 4-frame rule (§11.3 rule 4) stays.
- Consequences: sustained 7 / 8 / 9 Hz → refused `rate` (9 Hz once ≥ 7 intervals ≈ 0.8 s of the run are observed;
  until then the data rules alone apply); ≥ 10 Hz with ±20 ms jitter, single drops and 15 Hz with every 7th frame
  dropped → never `rate`; no new waiting at ≥ 10 Hz (nothing waits for a history). The rate history is kept across
  STEP 4 targets and tracking losses (intervals across a loss are gaps) and fed from STEP 2 on; a camera / stream
  change resets it.
- Unchanged: 300 ms span, 400 ms hold, 4 frames, 200 ms gap, 300 ms fresh, 4 mm residual spread, every R25 / R30 rule.
AC-R40A (unit, production `SightSampler` + the production push `sightSampleOf`, stationary eye, plane a 0.012 /
k 0.272, take() at every ms 1000 – 3999 = 3000 points): 7 Hz 0/3000 (render 30 / 60 / 120); 8 Hz and 9 Hz 0/3000
(refusals `rate`, `short` only before the rate is measurable); 10, 11, 12, 13, 14, 15, 20, 30 Hz 3000/3000 at render
30 / 60 / 120 and capture phases 0, ¼, ½, ¾ of the period; ±20 ms jitter 10 / 15 Hz 3000/3000; 15 Hz every 7th
dropped 3000/3000; 10 Hz one drop: refusals only within 400 ms after it. Time cases: duplicate ignored; out-of-order
ignored; reset (−1 s) restarts the run; source change restarts the run; late (> 300 ms) not used; future not used.
R25 / R30 unit cases unchanged. Before (`1ee531b` push = render time) reproduces 7 Hz 166/3000 and 8 / 9 Hz passing.

### 12.5 R40B MEDIUM — stability is not alignment
`HOLD_HINT.ok` claimed 「已對準」 from the residual spread alone (reviewer: x = +80 / 0 / −80 mm, residual 0 / −80 /
−160 mm, all "已對準"). The gate is unchanged; the text says what was measured: 「✓ 追蹤穩定。請確認光線經過摺痕時仍然係
一條直線，然後撳「已經係直線」。」 The tracked eye is not used to judge the alignment (no circular check); fixed side
viewpoints and the independent centre check unchanged. AC-R40B (unit): the three positions → the stability verdict
is `ok` for all three (unchanged) and the hint never says 已對準 / claims alignment.

### 12.6 R41 MEDIUM — a character request belongs to the show flow it was made in
Root cause: only 返回 (exit) cancelled a download in flight; 更多 → 重新校準 left the show without it (reviewer: Mint
landed on stage and in storage during vcal). Rule: a request made in the show (切換) or committed at 開始展示 belongs to
the show-entry flow (§12.2). Leaving the flow by ANY path (Home, 返回內容設定, 重新校準, 進階校準, …) cancels it in one
place (`SetupController.go`): the late response is released, never put on stage, never stored, never in a new
session. The in-show crease re-alignment stays inside the flow (not cancelled). Builder previews are untouched.
AC-R41 (production UI, held response): Seed-san show → 切換 Mint (held) → close → 更多 → 重新校準 → vcal → release:
stage and storage stay Seed-san. The five §11.4 cases are re-run unchanged.

### 12.7 R42 — a diagnostic session = one formally started show
Root cause: §11.5 ended a session only at Home / welcome; 更多 → 返回內容設定 → 開始展示 kept one session (reviewer: the
meadow show kept the dots show's samples, first sample 3.62 s throughout). Rule: every confirmed 開始展示 (incl.
繼續上次展示) increments `setup.showSession`; the recorder starts a new history session at the first show frame of a new
`showSession` (Home / welcome still end one too). Pause, sheets, crease re-alignment, orientation (facing) and the
background keep the session. A builder preview or a cancelled builder never clears the last show's history. No loop
added. AC-R42 (production UI): dots show → 更多 → 返回內容設定 → meadow → 開始展示 → Home → useHistory(): every sample is
from the meadow show (first sample time ≥ its start), session advanced; Home → builder → cancel → Home → the history
is unchanged.

### 12.8 R31 — verification split (no threshold changes)
1. Deterministic (new e2e, labelled PERFORMANCE SEAM): the R31 flow (用估算值繼續 → advanced recalibration) with only
   the READY latency inputs pinned (fps / tracking Hz / latency — environment-bound); every other READY check is
   real. AC: after the advanced success runResult = calibrated / advanced / high, done title 校準完成, mark ✓,
   confidence high, Home 已校準 — one consistent result.
2. The original d07-consumer R31 once, alone, 1 worker, with GPU flags (opt-in `D07_GPU=1`, harness only). If the
   environment does not reach 24 fps it stays NOT VERIFIED; no retries loop, no d07-consumer suite.

### 12.9 Test scope and decision rules (G1)
- New: `tests/unit/d07-review2.test.ts` (R40A, R40B, R42 recorder rule), `tests/e2e/d07-review2.spec.ts` (R38a, R38b,
  R39, R41, R42, R31 deterministic). Run first on `1ee531b` (Before), then on the fix (After).
- Re-run (directly affected, exact `file:line`): `d07-review` R38 ×3 + R39 + R41 ×5; unit files that use the sampler
  or availability (`d07-review`, `d07-remediation`, `vcal-r25-r27`, `vcal-review`); `d07-consumer` R28 cold-start
  table (the gate is on every LIVE entry); GPU Journey B and d06c §C11 / §C12 (STEP 4 sampler) — 1 worker.
- The §11 unit scan models the production push; it now uses `sightSampleOf` (1ee531b pushed the render time) —
  disclosed, no AC value changed.
- Not run: Full Regression, VO, whole d07-consumer, PWA upgrade (no SW / storage migration change), R33 UI.
- A failure is classified (product / harness / environment) before any re-run; an environment failure is reported as
  NOT VERIFIED, never as passed.

### 12.10 Verification results (written after the runs; no threshold or AC value of §12.1 – §12.9 was changed)
Details and files: `docs/evidence/d07/REPORT.md` §7, `docs/evidence/d07/review2/`.
- Every finding reproduced on the unmodified `1ee531b` source (Before): R38a frame 1 = 59.998 mm (camera B), `lastShown`
  59.998 mm, frames 2 – 3 held there; idle (no frame drawn): the check stayed `ok`, no panel. R38b crease-ok / skip →
  position with `camCheck null`, 繼續展示 offered; camera A through the crease lost its check as well; crease-only cold
  start: Home 「○ 未校準」, builder simulation-only, 開始展示 → simulation show. R39 label changed under the open panel →
  tap → `ok`, bound `dev-b-sim` / "Other camera (test)". R40A 7 Hz @30 167/3000, 8 Hz @30 2600, 9 Hz 3000 (render
  30 / 60 / 120). R40B hint 「✓ 已對準…」 at +80 / 0 / −80 mm. R41 Mint on stage and stored during vcal. R42 first sample
  9.03 s < meadow start 24.06 s, one session. R31 deterministic PASSES on `1ee531b` too (the result logic was right).
- AC-R38a procedure as run: show with A → render loop held (RENDER-LOOP SEAM: `app.resume` is a no-op while held — a UI
  render otherwise resumes the loop through `setLifecycle`) → the switch to B → 600 ms with no drawn frame (the idle AC;
  it also lets the tracking-loss re-acquisition blend of 300 ms end, so B's sample is at full strength as in the
  reviewer's frame 38) → ONE task: B's +60 mm sample + 3 frames.
- Test-harness defects of the first Before run (fixed, then Before re-run on the same build, run 2): `app.suspend()` did
  not hold the loop (above); R31 needs the viewer that follows the calibration steps (copied from d07-consumer — the
  axis test never completed with a still viewer); R39 / crease-only evidence is now written progressively.
- After: every AC of §12.1 – §12.8 met. Registered AC-R40 7 Hz = 0/3000 is MET (render 30 / 60 / 120).
- One environment failure in the re-runs: `d07-review` R38 same camera — every R38 assertion passed, the LIVE
  precondition after resume got 9 frames in 1.5 s (< 10) under load (host load 11 – 15); re-run alone: pass, 33 frames.
- Selection mistake (harness, disclosed): the first R31 GPU call named the old line (`:453`, "No tests found") after
  the one-line `D07_GPU` comment moved the test to `:454`; run again with `:454` → pass.

## 13. Independent review round 3 (baseline `32083c9`, decision REQUEST CHANGES) — addendum before any fix
Accepted by the reviewer and not reopened: R38a, R38b, R40B, R41, R42; R31 (the submitted GPU evidence); R39's original
cases and R40A's original fixed-rate cases. This round handles R43 and R44 only. No registered AC or threshold of §1 –
§12 is relaxed; earlier evidence is not overwritten (new evidence: `docs/evidence/d07/review3/`).

### 13.1 R43 HIGH — an asynchronous camera-list update can confirm a pairing on an out-of-date list
Root cause (code read on `32083c9`):
- `CameraEngine`'s devicechange listener runs `refreshDevices().then(notify)`. `refreshDevices()` awaits
  `enumerateDevices()` and then writes `devices` unconditionally: (a) while the request is pending `devices` is still
  the OLD list and nothing marks it stale; (b) every request writes its own result when it completes, so an OLDER
  request that completes LATE overwrites a newer list.
- `SetupController.confirmCamCheck()` / `revalidateCamCheck()` compare the verdict's enumeration key with
  `enumerationKey(camera.devices)` — during the pending request the old list still matches, so the tap is accepted and
  the binding moves A → B (R43-A); after a late old result the re-classification on the stale list says `probable`
  again, the confirm button returns and a tap stores B (R43-B). An `ok` verdict ignores the enumeration (by design, for
  the deviceId path), so a wrongly accepted confirmation stays `ok` after the duplicate list arrives.
- A failed enumeration sets `devices = []`: the bound label is then not listed → `unknown` → the confirm button is
  offered on no evidence at all.

Rules:
1. Request sequence: every `refreshDevices()` takes the next number (`devicesGen`) and sets `devicesState = 'pending'`
   synchronously, before it awaits. Only the request that is still the newest when it settles publishes — its list
   (`'fresh'`) or its failure (`'failed'`). An older request that completes later is discarded, never published.
2. devicechange: the new request is issued synchronously inside the event, so the listed devices are stale from that
   moment. The device listeners are told at once (stale) and again when the request settles (the tracking manager
   re-reads the track settings and re-emits; the setup controller re-validates — the R38a event path).
3. The enumeration evidence of a verdict = state + request number + the listed `deviceId | label` pairs (extends
   §12.3's key). A `confirm` / `unverified` verdict whose evidence is no longer the current one goes back to
   `checking` — on camera events, per tick and at the tap.
4. A verdict that consults the label evidence (every class except `assigned` / `exact` / `legacy` and `uncalibrated`:
   probable, unknown, different, and the session-confirmed shortcut) is made only on `'fresh'` evidence:
   `'pending'` → the check stays `checking` (「確認緊鏡頭…」, no confirm button, eye held); `'failed'` → `unverified`,
   reason `devices` (panel: the list could not be read, the stored calibration was not changed; 重試 restarts the camera
   and enumerates again; 校準呢個鏡頭; 用模擬模式繼續). The stored profile is never changed by a failure.
5. 「係同一個鏡頭」 re-reads the live binding AND the enumeration evidence. Not fresh, or not the evidence the panel was
   asked on → nothing is written and nothing is queued (the tap is consumed); the check restarts, the completed
   request re-classifies and asks again if the camera is still `probable`.
6. More than one listed camera with the bound label → `different` (the §11.2 rule, unchanged); with rule 4 a stale list
   can no longer bypass it: the binding stays A, no confirmation is offered.
7. Unchanged: `assigned` / `exact` / `legacy` (deviceId evidence) never wait for or depend on the enumeration, so the
   normal same-camera path asks nothing; an `ok` verdict is not reset by a devicechange.
8. `enumerateDevices()` is called only by a camera start and by devicechange — never per frame, per tick or per
   verification.

AC-R43 (production code; initial state for A – E: stored `other` profile bound to camera A, live camera B with A's
label, the enumeration lists only B → `confirm` / `probable`):
- A. devicechange with the request held → 「係同一個鏡頭」 → nothing written (memory and storage stay A), the check is
  not `ok`, the eye is held → the request completes with B + C (same label) → `unverified` / other-device
  (`different`), no confirm button, storage A; no write afterwards.
- B. the duplicate list completed first → no confirmation offered; the confirm handler writes nothing; storage A.
- C. two devicechanges, the requests complete in reverse order (newer B + C first, older B-only later) → the list stays
  the newer one, `different`, the confirm button does not reappear, storage A.
- D. a tap during a pending request is not queued: the request completes with B only → the confirmation is asked again,
  storage A; ONE real tap on the production button → `ok`, storage B.
- E. the request fails → `unverified` reason `devices`, no confirm button, storage A; 重試 → enumerated again →
  `confirm` / `probable`; storage A until the user confirms.
- F. the normal same camera (bound by deviceId): a stream restart → `ok` without a panel; a devicechange while verified
  → stays `ok`, the eye is not held; enumerateDevices calls = one per start + one per devicechange, none over repeated
  verifications.
Tests: deterministic unit on the production `CameraEngine` + `TrackingManager` + `SetupController` + `CalibrationStore`
(browser APIs stubbed, deferred `enumerateDevices`; the face-tracking loop is stubbed — not part of R43; `app.ts` is
replaced by a stub that exports `mappingKey`, unused by the check) with a timeline per step (request number, list
state, listed devices, camCheck, binding in memory and in storage, profileHold); e2e on the production build,
Chromium fake camera, ENUMERATION SEAM (labelled): `navigator.mediaDevices.enumerateDevices` wrapped to hold /
resolve / reject one call, a real `devicechange` event dispatched on `navigator.mediaDevices` (the production
listener), the confirmation through the production 「係同一個鏡頭」 button — a real touch when it is shown; when the
fixed UI hides it during a pending request, the button's own click handler is invoked (= a touch already in flight).

### 13.2 R44 MEDIUM — the low-rate decision has a grey zone below 9.5 Hz
Reviewer matrix (production `SightSampler` + `sightSampleOf` + the §12 `scan()`; render 30 Hz, 2 s pre-history,
take() every ms 1000 – 3999, ±20 ms jitter, seeds 7 / 99). Re-computed on `32083c9` while reading the code (scratch,
not committed): identical except 9.2 Hz seed 7 = 2566 (reviewer table: 2269); 9 Hz seeds 1 – 50 = 51,615 / 150,000
(identical). The formal Before run is the committed unit (§13.4).
Root cause: the rule refuses a rate only when it is proven slow beyond the worst-case jitter of the run's two end
points, (span − 40 ms) / Σk > 1000 / 9.5 = 105.26 ms. A 1000 ms window holds at most n = ⌊1000 / P⌋ intervals, so the
40 ms allowance costs ≈ 4.4 ms per interval (n ≈ 9) and only periods > ≈ 109.7 ms (≈ 9.1 Hz) can be proven slow:
fixed 9.25 Hz gives (973 − 40) / 9 = 103.7 ms → never refused; 9 Hz with ±20 ms can measure (1000 − 40 − 40) / 9 =
102.2 ms → accepted at about a third of the time points. §12.4's "sustained 7 / 8 / 9 Hz → refused" holds for fixed
rates only and is withdrawn for jittered input: NOT every sustained rate below 9.5 Hz is refused.
Three different numbers:
- minimum supported tracking rate = 10 Hz (READY's `minTrackingHz`): every AC at ≥ 10 Hz accepts 3000/3000 (no wait);
- decision parameter `RATE_MIN_HZ` = 9.5 Hz: the rule refuses only rates PROVEN below 9.5 Hz given ±20 ms; it is not
  the acceptance boundary;
- actual acceptance range: measured (matrix), reported for each build, never claimed from the parameter.
Candidate simple change (no new algorithm, no new waiting at ≥ 10 Hz): `RATE_WINDOW_MS` 1000 → 2000 ms, the same rule.
The allowance is spread over ≈ twice the intervals (n ≈ 18 – 19, ≈ 2.2 ms per interval): fixed periods > ≈ 107.5 ms
(≈ 9.3 Hz) are proven slow. The rate history is already kept from STEP 2 (§12.4), so the longer window uses history
that exists; at ≥ 10 Hz it makes no one wait. Within the registered ±20 ms a 10 Hz period keeps the same 5.3 ms margin
(1000 or 2000 ms); jitter BEYOND ±20 ms is divided over twice the intervals, so 10 Hz users lose less (scratch, 10 Hz,
seeds 1 – 20, accepted of 60,000: ±40 ms 59,966 → 60,000; ±50 ms 55,267 → 57,433). Alternatives evaluated (scratch,
not adopted): 1500 ms (fixed 9.25 Hz still 3000/3000);
`RATE_MIN_HZ` 9.8 with 1000 ms (refuses part of 9.5 – 9.6 Hz, and leaves a 10 Hz period only ≈ 2 ms of margin).
Known cost: after a slow patch (< 9.5 Hz) the tracker must be fast for longer before the history accepts it (scratch:
8 → 10 Hz first acceptance 634 → 1334 ms after the switch; 9 → 10 Hz 234 → 634 ms; 8 → 15 Hz 234 → 434 ms).
Decision rule: the change is kept only if (1) every registered sampler AC (§12.4 R40A, the §11.3 coverage, R25 / R30
cases, remediation) passes unmodified and (2) AC-R44 passes; otherwise no production change, and §13.2 is reported as
a known limitation with the data and a recommendation.
AC-R44 (unit, production sampler + production push, the §12 `scan()` unchanged):
- the reviewer matrix — rows 7, 8, 9, 9.2, 9.25, 9.4, 9.5, 10, 15 Hz × (fixed, seed 7, seed 99), 2 s pre-history,
  render 30 — recorded for Before and After (data);
- 9 Hz, ±20 ms, 2 s pre-history, seeds 1 – 50, render 30 / 60 / 120: 0 points accepted;
- fixed 9.25 Hz, 2 s pre-history, render 30 / 60 / 120: 0/3000;
- 10 Hz users: ±20 ms, seeds 1 – 50 × render 30 / 60 / 120 × pre-history 0 / 2 s (300 runs): 3000/3000 each;
- every §12.4 AC (7 / 8 / 9 Hz fixed 0/3000; 10 – 30 Hz × phases 3000/3000; jitter; drops; time cases) unchanged.
Data recorded, not ACs: finer rows (8.5 – 9.8 Hz); the matrix without pre-history (during the first 2 s of a run the
grey zone is that of the shorter run); recovery delays; jitter beyond the registered ±20 ms (±30 / ±40 / ±50) at 10 Hz.
Known limitation (reported whatever the outcome): rates just below 9.5 Hz can still be accepted (the measured range is
reported); in the first 2 s of a continuous run (after a tracking gap or a camera / stream change) the decision uses
the shorter run and the grey zone is wider; real-device jitter beyond ±20 ms is not verified.

### 13.3 Test scope and decision rules (G1)
- New: `tests/unit/d07-review3.test.ts` (R43 deterministic A – F + timelines; R44 matrix, ACs and data),
  `tests/e2e/d07-review3.spec.ts` (R43 through the production UI: A, B + C, E, D + F). Run first on `32083c9` (Before),
  then on the fix (After); e2e 1 worker, selected by exact title.
- Re-run (directly affected): unit `camera-lifecycle` (`refreshDevices` runs inside `start()`), the sampler unit files
  (`d07-review2`, `d07-review`, `vcal-r25-r27`, `vcal-review`, `d07-remediation`); e2e the original R39 confirmation
  (`d07-review` R39, `d07-review2` R39) and the original R38 same-camera restart (`d07-review` R38 same camera);
  typecheck; build.
- Dependency: R44 changes the STEP 4 path of every quick calibration → one e2e run of the d06c §C11 new quick-
  calibration flow (GPU, 1 worker) with the real tracking loop and the guided simulated viewer.
- Not run: Full Regression, Virtual Observer, whole d07-consumer, all D06 / D06-C, the round-2 R38a / R38b / R41 / R42 /
  R31 e2e (their verdicts are deviceId or label-mismatch verdicts on a list the camera start has just published), R33
  UI, any large CI (commits carry `[skip ci]`).
- A failure is classified (product / harness / environment) before any re-run; an environment failure is reported as
  NOT VERIFIED unless one targeted re-run passes (disclosed).

### 13.4 Verification results
Written after the runs (Before on `32083c9`, then After); no AC or threshold of §13.1 – §13.3 was changed. Details:
`docs/evidence/d07/REPORT.md` §8, `docs/evidence/d07/review3/`.
- Before (`32083c9`, same inputs): R43-A — the confirm button stayed shown during the pending request; a real touch →
  `ok`, A → B in memory and storage, eye released; the B + C list → still `ok`. R43-C — the older request (B only)
  completed late and replaced the newer B + C list → `probable`, the button came back → a real touch stored B. R43-D — a
  tap during the request stored B at once. R43-E — the failed request left `[]` → `unknown` → the button was offered →
  a real touch stored B. R43-B (duplicate first) and R43-F (deviceId path) were already right. R44: the reviewer matrix
  is reproduced except 9.2 Hz seed 7 = 2566 (reviewer: 2269); 9 Hz ±20 ms seeds 1 – 50: 51,615 / 51,755 / 51,950 of
  150,000 points accepted at render 30 / 60 / 120; fixed 9.25 Hz 3000/3000 at all three.
- After: every AC-R43 (A – F) met in the unit (production CameraEngine + TrackingManager + SetupController) and the
  e2e (production build); request numbers in the timelines are `devicesGen` (1 = the camera start's enumeration). The
  final confirmation of D is a real touch on the production button; during a pending request the fixed UI hides the
  button, so the in-flight tap of A / D went through the button's own handler (recorded per row). AC-R44 met
  (9 Hz ±20 ms 0 at all three render rates; fixed 9.25 Hz 0/3000; 10 Hz 300 runs 3000/3000); every §12.4 AC unchanged.
  The candidate `RATE_WINDOW_MS` 2000 is therefore kept (§13.2 decision rule). Measured acceptance with ≥ 2 s of run:
  fixed ≤ 9.3 Hz refused at every point, 9.4 Hz accepted; ±20 ms: ≤ 9.1 Hz refused at every point, 9.2 – 9.4 Hz partly
  accepted; ≥ 9.5 Hz accepted — the grey zone just below 9.5 Hz remains (known limitation, §13.2).
- Dependency check (R44): GPU d06c §C11 R23 quick calibration — 8 calibration taps, 11 s, unchanged / high, identical
  to round 2.
- Before this spec, while reading the code (scratch, not evidence): a feasibility probe of the node harness; the R44
  matrix and the alternatives on a parameterised copy of the sampler; the existing sampler units run once with
  `RATE_WINDOW_MS` temporarily 2000 (77 / 77) — the source was reverted, the overwritten tracked
  `docs/evidence/d06c/review-r25-r27.json` restored from git, the probe outputs deleted.

## 14. Independent review round 3 — conditions (HEAD `45b9e80`, ACCEPT WITH CONDITIONS) — addendum before any fix
Accepted and closed: R43 A – F; R44 with `RATE_WINDOW_MS` 2000 (`RATE_MIN_HZ` 9.5, ±20 ms and every AC kept; R44 is
not tuned again until device data exists). Reviewer correction recorded: 9.2 Hz, render 30, 2 s pre-history, seed 7 =
2566/3000 Before and 534/3000 After; the 2269 in the review table belonged to "no pre-history, seed 99". This round:
R45, R46, R47 only. No AC or threshold of §1 – §13 is relaxed; earlier evidence is kept (new: `docs/evidence/d07/review4/`).

### 14.1 R45 MEDIUM — the camera start waits for an out-of-date camera-list request
Root cause (code read on `45b9e80`): `CameraEngine.start()` awaits ITS OWN `refreshDevices()` request before the stream
becomes `active`. A devicechange during the start issues a newer request; when the newer one has published a fresh list
the start still waits for its own (older, never published) request — the camera stays `requesting`, the check stays
`checking` and the eye stays held (reviewer: restart of camera B, request #2 held, request #3 fresh, still requesting
until #2 settles). A request that never settles blocks the start forever (no bound).
Three separate things:
- stream readiness — getUserMedia resolved, the video playing, the track live, the start neither superseded nor
  stopped / released → `active` + a new stream serial (R02 / R06 / R38 unchanged);
- camera identity — the live track's settings (deviceId, label), read at the start and on camera events;
- enumeration readiness — the newest camera-list request (`devicesGen`) and its state (`fresh` / `pending` / `failed`).
Rules:
1. The start still waits for the camera list (so the first verification normally has it), but only until the list is
   SETTLED: its own request settles, or a NEWER request settles (an out-of-date request never extends the wait), or
   `DEVICES_TIMEOUT_MS` (3000 ms) passes.
2. A newest request that has not settled after `DEVICES_TIMEOUT_MS` counts as failed (`devicesState = 'failed'`): a
   label-based identity gets the §13.1 `devices` panel (重試 restarts the camera and asks again; 校準呢個鏡頭; 用模擬模式繼續);
   nothing is confirmed by the timeout, the stored profile is unchanged and the tracking mode is not changed (no
   automatic simulation). If that request still answers later and is still the newest, its list is published (fresh)
   and the check re-classifies by itself.
3. deviceId classes (assigned / exact / legacy) are verified on the identity alone as before; label classes stay
   fail-closed without a fresh list (§13.1 rules 4 – 5, unchanged).
4. Unchanged: an older request is never published (R43); a superseded / stopped / released start never becomes active
   (R02 / R06); the device listeners hear a devicechange at once (stale) and the newest request when it settles or times
   out; `enumerateDevices()` only per start / devicechange.
AC-R45 (deterministic unit: production `CameraEngine` + `TrackingManager` + `SetupController`; deferred
`enumerateDevices`, fake timers):
- A (reviewer's case): bound B (exact); a restart of B with its list request held; devicechange → the newer request
  succeeds → `active` at once, `ok` / exact, eye not held; the old request never settles → still `active` / `ok` 10 s on.
- B: the start's request never settles, no devicechange → after 3000 ms: `active`, list `failed`; exact → `ok`.
- C: label identity (stored A, live B, same label), the start's request never settles → after 3000 ms: `active`,
  `unverified` / `devices`; the confirm handler writes nothing; storage A; tracking mode still LIVE; 重試 → a new request
  → `confirm` / `probable`; storage A.
- D: the newer request FAILS while the old one is pending → `active`; label → `devices`; exact → `ok`.
- E: late: the newer request settles (B + C), the old one (B) later → the list stays B + C; `active`; verdict unchanged.
- F: leaving the flow (Home) while the start waits → check `null`, nothing written; the newer list then settles → no
  verdict, no write, gate open (no show-entry check).
- G: the camera is stopped while the start waits → never `active`, 0 live tracks, `idle` after the list settles.
- H: timeout, then a late answer of the still-newest request → fresh → the label check becomes `confirm` / `probable`
  without any user action.
Unchanged and re-run: camera-lifecycle (R02, R06) unit; R43 A – F (unit + e2e); R38 same camera; R39.

### 14.2 R46 LOW — a session-only confirmation (no deviceId)
Root cause (code read on `45b9e80`): an `ok` verdict is never re-validated against the camera list (§13.1 rule 7 was
written for every `ok`), and the session shortcut (`sessionConfirmed`) matches role / deviceId / label only. So (a) the
reviewer's case: a session-only `ok` / probable stays `ok` after a second camera with the same label appears on the same
stream, while re-entering the flow gives `unverified` / different; (b) after a stream replacement or a camera reopen the
old session confirmation alone re-applies the stored calibration (`ok` without asking).
Scope of §13.1 rules 4 and 7 (clarified):
- deviceId evidence — `assigned` (cameraAssignments), `exact` (the bound deviceId), `legacy` (adopted → a stored
  deviceId), and a confirmation that STORED a deviceId binding (exact from then on): rule 7 — never waits for or depends
  on the list; an `ok` is not reset by a devicechange; a new stream is re-verified on the deviceId.
- label evidence — `probable`, `unknown`, `different`, and a SESSION-ONLY confirmation (nothing stored: no deviceId, or a
  calibration draft open): rule 4 — made and kept only on a fresh list.
Rules:
1. A session-only confirmation is bound to the stream it was given on (role, deviceId, label, stream serial) and to the
   class it confirmed (`probable` / `unknown`). Nothing is stored (unchanged: memory only).
2. Same stream: on every list change the check is re-verified (pending → `checking`, eye held); it returns to `ok`
   without asking while the fresh list still gives the same class; re-entering the flow on the same stream → `ok`
   without asking.
3. Identity evidence no longer valid on the same stream (the fresh list gives another class, e.g. a second camera with
   the same label → `different`) → the confirmation lapses in the current flow as well: `unverified` (other-device);
   re-entry gives the same verdict.
4. Stream replacement / camera reopen (a new serial) → the old session confirmation is not applied: the confirmation is
   asked again (one tap).
AC-R46 (deterministic unit, same harness; live camera without a deviceId where stated):
- A (reviewer's case): no deviceId, unique label → tap → session `ok` / probable; devicechange (same stream) with a
  second camera of the same label → `unverified` / different in the current flow; re-entry → `unverified` / different;
  storage unchanged.
- B: same stream, a devicechange that keeps the label unique (another camera, another label) → `ok` again without asking.
- C: stream replacement (the same camera restarted) → `confirm` / probable asked again; one tap → `ok`; storage unchanged.
- D: re-entry on the same stream, evidence unchanged → `ok` without asking.
- E: exact (stored deviceId) + a second camera with the same label → stays `ok` (rule 7).
- F: assigned (inner by cameraAssignments) + devicechange → stays `ok`.

### 14.3 R47 MEDIUM / UX — the camera panel covers the character in the viewing-position step
Measured on `45b9e80` (Chromium 669 × 951, position step, scratch probe while reading the code): fold y 475.5, lower
operations region from 507.5; the character's soles (posed skeleton through the real projection, current eye) at
y 673, Character Protected Area (+ the 5 fixed viewpoints) bottom 678; normal HUD top 725 (feet free). Camera states:
other-device 549, confirm 508, devices 519, denied 549 — the panel is ADDED above the guidance (instruction, distance,
progress, four buttons) → calves and feet covered, two messages at once.
Rules:
1. In the viewing-position step a camera-check stop (`confirm`, `unverified`, `blocked`) REPLACES the guidance, as it
   already does over the show (R38): only the camera panel — the reason in Traditional Chinese and its actions; the
   instruction, distance, progress, pills, problem list and the normal actions (繼續展示 / 重新校準 / 查看問題 /
   匯出診斷報告) are hidden until the check is `ok` or `checking` again.
2. Compact panel: reason text 16 px; the actions in ONE row (係同一個鏡頭 when asked, 重試 as the primary action,
   校準呢個鏡頭, 用模擬模式繼續 — the §2.1 explicit choices stay visible, so no expandable area is needed); buttons ≥ 44 × 44;
   translucent background (alpha < 1, unchanged).
3. Placement unchanged (bottom of the lower screen); the character and the projection are never moved or scaled.
AC-R47 (e2e, production build, 669 × 951; states: normal, devices = read failure, other-device, denied, confirm =
re-confirmation):
- HUD top ≥ Character Protected Area bottom (posed skeleton incl. soles, current eye + the 5 CPA viewpoints) + 8 px
  (`DOCK_MARGIN`) in every state — the feet are not covered;
- the four camera states: only the panel is visible (no guidance message, distance, progress or normal action) — one
  message;
- every visible button inside the viewport and below the hinge exclusion zone (the fold is never crossed), ≥ 44 × 44,
  hit-test at its centre = the button; the primary action (重試; 係同一個鏡頭 in confirm) visible; a real touch on 重試 in the
  read-failure state starts the retry;
- translucent HUD background; the centre target (calibration reference) not covered (its projected box above the HUD);
- the character's projected rect is the same in every state and the same as Before (± 2 px) — nothing moved or scaled.
Evidence: screenshot per state (Before / After), boxes (HUD, panel, message, buttons), character rect, centre target,
fold zones.

### 14.4 Test scope (G1)
- New: `tests/unit/d07-review4.test.ts` (R45 A – H, R46 A – F), `tests/e2e/d07-review4.spec.ts` (R47, five states).
  Before on `45b9e80`, After on the fix; e2e 1 worker, selected by exact title.
- Re-run (directly affected): unit `camera-lifecycle` (R02 / R06 — the start's list wait) and `d07-review3` (R43 A – F;
  its R44 part runs in the same file); e2e `d07-review3` R43 ×4, `d07-review.spec.ts` R38 same camera (the start path)
  and R39, `d07-review2.spec.ts` R39 (the confirmation); typecheck; build.
- Not run: Full Regression, Virtual Observer, d07-consumer / D06 / D06-C journeys, the R44 sampler units (no sampler
  change), anything for a documentation-only commit. A failure is classified before any re-run; unrelated failures are
  recorded, not chased.

### 14.5 Verification results
Written after the runs (Before on `45b9e80`, then After); no AC or threshold of §14.1 – §14.4 was changed. Details:
`docs/evidence/d07/REPORT.md` §9, `docs/evidence/d07/review4/`.
- Before (same inputs): R45 — the restart stayed `requesting` / `checking` / eye held with the newer list fresh, still
  so 10 s later; without a devicechange it waited forever (no bound); a failed newer request did not release it either;
  F and G (leave, stop) were already right. R46 — after a same-label duplicate the session-only `ok` stayed while
  re-entry said `different`; after a stream replacement the old session confirmation re-applied (`ok` without asking);
  B, D, E, F already right. R47 — HUD top 549 / 508 / 519 / 549 (other-device / confirm / devices / denied) against
  the protected-area bottom 678 (+ 8), guidance and panel shown together; normal 725.
- After: AC-R45 A – H, AC-R46 A – F, AC-R47 met. R47 HUD top 804 / 781 / 782 / 804 (panel only, one row of buttons at
  y 875 – 928, ≥ 106 × 52, every hit-test on the button, all below the hinge exclusion zone at 507.5); normal 725
  unchanged; translucent (gradient alpha 0.46 / 0.38); the centre target (bottom 273) not covered; the character
  model box (166, 191, 664, 654) identical in every state, Before and After.
- "Projected rect" in AC-R47 is measured as the character model's bind-pose box through the real projection (the idle
  animation moves the posed skeleton by ~3 px; the box only moves if the model is moved or scaled); the soles AC uses
  the posed skeleton (Protected Area).
- Harness defect (disclosed): the first R47 runs read the translucency from `background-color`, which is transparent
  (the panel is a `--panel-bg` gradient) — the check passed for the wrong reason. Fixed to read every colour stop;
  Before re-run on the same `45b9e80` source (run 2: the same 8 failures, translucency 0.46) and After re-run; run 1
  outputs kept (`e2e-before/`, `e2e-after-run1/`).
- Re-runs: R43 e2e ×4, R38 same camera, R39 ×2 pass. In R43-A and R43-D the harness holds the request ~4.5 s (one
  snapshot ≈ 1 s), so the new 3 s bound marks it failed first (`devices` panel, nothing written) and its late answer is
  then published and re-classified (§14.1 rule 2) — the R43 ACs are unchanged and met.

## 15. Independent review round 4 (HEAD `add26a3`) — last shared UI correction R48 + R49 (before any fix)
Decision recorded: R45 / R46 / R47 CODE REVIEW ACCEPTED; R28 – R47 accepted within their review scope and not reopened;
prototype deployment recommended; DEVICE_VALIDATION and VISUAL_ACCEPTANCE pending. This is D07's last, bounded UI
correction: R48 and R49 are one layout fix. Tracking, the camera engine, the filter, the sampler, the quality ladder,
the character models and every accepted threshold are not touched. Evidence: `docs/evidence/d07/review5/`.

### 15.1 R48 / R49 MEDIUM / UX — the viewing-position HUD can cover the character
Reviewer measurements (reproduced on `45b9e80` and `add26a3` alike):
- R48, 669 × 951, DPR 1, calibrated, verified camera, Seed-san: normal HUD top 725, CPA bottom 678, character pixels
  under the HUD 0; 查看問題 open → HUD top 597, 2283 pixels; closed again → 725, 0.
- R49, 669 × 800: bottom safe-area inset 0 → CPA bottom 571, HUD top 574 (3 px, below `DOCK_MARGIN` 8), 0 pixels;
  inset 34 (CDP `Emulation.setSafeAreaInsetsOverride`) → HUD top 540, 345 pixels. The R47 camera panel under the same
  condition: HUD top 596, 0 pixels.
Root cause (code read on `add26a3`):
1. The Character Protected Area is sampled and applied to the dock only in builder / show (`ConsumerUI.charOnStage()`;
   `render()` resets it in every other step). The viewing-position HUD is bounded by the hinge zone and the safe area only
   (`.guide-hud { bottom: sab + 8px; max-height: lower-bottom − hez-bottom − 8px }`): its top is wherever its content ends.
2. 查看問題 ADDS the problem list (≤ 120 px) to the guidance (instruction, distance, progress, four actions in two rows).
3. A shorter viewport or a bottom safe area moves the same HUD up (R49).
Rules:
1. The viewing-position step uses the real Character Protected Area — the same `sampleCpa` (posed skeleton through the
   real projection, current eye + the CPA viewpoints) and the same `dockBox` as builder / show: the HUD lives in the dock,
   top ≥ max(hinge-zone bottom, CPA bottom + `DOCK_MARGIN`), bottom = viewport − safe-area bottom − `DOCK_MARGIN`
   (`--dock-inset`, `--dock-h`).
2. 查看問題 REPLACES the guidance: while the list is open the instruction, distance, progress, readiness, pills and the
   camera-position fix are hidden and the button reads 收起問題 (a clear way back); closing restores the guidance.
3. Space: the four actions sit in ONE row (the secondary 查看問題 / 匯出診斷報告 packed beside 繼續展示 / 重新校準, no second
   row); if the content still does not fit, only the content (the problem list) scrolls inside the HUD and the actions
   stay; the HUD as a whole scrolls only as the last resort.
4. Unchanged: translucent panel, Traditional Chinese, targets ≥ 44 × 44, the R47 camera-only panel, the show; the
   character, the projection and the scene are never moved or scaled to make room.
AC-R48 / R49 (e2e, production build, DPR 1; viewports 669 × 951, 626 × 860, 669 × 800, 669 × 800 + bottom safe-area
inset 34 px; states: normal position, 查看問題 open, 查看問題 closed, camera confirmation, camera list failure):
- HUD top ≥ CPA bottom + 8 px (the test's own CPA: the posed skeleton incl. soles through `projectToScreen`, current eye +
  the 5 CPA viewpoints);
- character pixels inside the HUD rect = 0 — independent pixel truth (the character rendered alone, the
  `d06-layout.spec.ts` `charPixelsUnder` method), with the character's own pixel count > 0 asserted (no empty pass);
- the centre target not covered (its projected box above the HUD);
- every visible button below the hinge exclusion zone, ≥ 44 × 44, hit-test at its centre = the button; 查看問題 /
  收起問題 operated by real touches; the primary action visible (繼續展示; 係同一個鏡頭 in the confirmation; 重試 in the failure);
- open list: the guidance hidden, the list visible, the toggle reads 收起問題; closed: the normal state again;
- the camera states: only the camera panel (R47, kept);
- the character model box identical in every state and to Before (± 2 px) — nothing moved or scaled.
Evidence: per viewport and state the HUD / dock / CPA boxes, pixel counts and a screenshot (normal, list open, safe area).

### 15.2 Test scope (G1)
- New: `tests/e2e/d07-review5.spec.ts` (4 viewports × 5 states). Before on `add26a3`, After on the fix; 1 worker.
- Re-run (directly affected): unit `fold-layout` (the dock rules used here); e2e `d07-review4.spec.ts` R47 (the camera
  panel shares the HUD); typecheck; build.
- Not run: R28 – R46 suites, Full Regression, Virtual Observer, tracking-rate measurements, the D06 / D07 journeys.

### 15.3 PWA upgrade baseline (kept before any deploy)
The live site is `2072bd4` (GitHub Pages deployment 2026-12-12 16:33 UTC). Before a new deploy replaces it, the baseline
for the upgrade test is kept locally: a git worktree of `2072bd4` with its production build (`UPGRADE_A` of
`tests/e2e/pwa-upgrade.spec.ts`), a committed manifest (build-info, sha256 of every file) and the user-state fixture
`tests/e2e/fixtures/d07-storage.json` (captured on `af7bc2f`, whose `src/` is identical to `2072bd4`). Nothing is
deployed or merged in this round.

### 15.4 Verification results
Written after the runs (Before on `add26a3`, then After); no AC or threshold was changed. Details: `REPORT.md` §10,
`docs/evidence/d07/review5/`.
- Before (the reviewer's numbers reproduced): 669 × 951 normal 725 / 0 px, 查看問題 597 / 2283 px; 626 × 860 查看問題 506 /
  2791 px; 669 × 800 normal 574 against soles 571 (3 px), 查看問題 446 / 3379 px; 669 × 800 + inset 34 normal 540 / 345 px,
  查看問題 432 / 4091 px, camera confirmation 596 / 0 px. The app's dock top in the position step = the hinge-zone bottom
  (no protected area) — root cause 1 confirmed.
- After: every AC met on the four viewports × five states — character pixels under the HUD 0 everywhere (the character
  drawn: 6 600 – 9 760 pixels), HUD top ≥ soles + 8 (normal 779 / 688 / 628 / 594; 查看問題 699 / 634 / 591 / 591 = the
  dock top, the list scrolls), one action row, 收起問題 restores the normal state, camera states unchanged (R47). Before /
  After (corrected after the round-4 acceptance): the character model box is identical in 20 / 20 states and the CPA
  bottom (soles) in 20 / 20, the whole CPA rectangle only in 5 / 20 — its left / right / top follow the idle animation
  of the hands and head (up to 17 px horizontally, 2 px vertically); the planted feet do not move.
- Re-runs: `fold-layout` unit 12 / 12; R47 e2e 1 / 1.
- PWA baseline (§15.3): worktree `.baselines/live-2072bd4` built (build-info sha `2072bd4…`, version `47e71d141d83`);
  manifest with sha256 of its 34 files: `docs/evidence/d07/upgrade-baseline/live-2072bd4.json`.
