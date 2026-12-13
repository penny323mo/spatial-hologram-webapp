# DIRECTIVE 08 — Visual Calibration Usability & Robustness (SDD)

Base: `main` = `42a7cd2` (D07, deployed). Written before any production change; ACs registered here. Earlier rules that
stay in force: D06-C §C6 (targets drawn from the display geometry only), §C11 (R19 held-out centre, STEP 4 never
writes the IPD, R20 / R21 draft + rollback), §C12 (R25 consistency + sample gate, R26 binding, R27 one profile),
D07 §12.4 / §13.2 (R40A / R44 rate policy — not tuned here). PR stays Draft; no merge / deploy without the Owner.
Evidence: `docs/evidence/d08/`.

## 0. Scope
Owner report: on the device, centre, left and right were each visually confirmed straight, yet the quick calibration
never completes. Reviewer reproduction (production `42a7cd2`, Chromium touch, fake camera, simulated viewer): R50 – R55
below. This directive fixes calibration completion and usability only: no new scenes, characters or quality features.

## 1. Findings and root causes (code read on `42a7cd2`)

| ID | Finding | Root cause |
|---|---|---|
| R50 | holding the centre through all three targets shows the green 「✓ 追蹤穩定」 three times; rejected only at the end | the live hint is `SightSampler.take()` = stability of the head, nothing about the target; no check that the viewer moved toward the side target; the solve runs only after the right target |
| R51 | 「已經係直線」 enabled while `take()` is not ok — tap right after moving: `moving`, nothing recorded, the page stays | `vc-aligned.disabled = !tracking` (setup-ui), the tap calls `take()` itself; looking down at the button moves the head, so a stable window becomes `moving` exactly when the user taps |
| R52 | 「追蹤中斷咗，請望住手機再試一次。」 and 「✓ 追蹤穩定。」 on screen together | a refused tap writes `v.note` (replaces the card text, never cleared until the next record / target); the live hint is a separate element |
| R53 | correct visual confirmations rejected (A ok; B ±74 → L/R 12.1 > 10.54 mm; C centre +7 → 6.9 mm; D true HFOV 68° vs app 62°, exact → span 159.99 vs 176.34) and a no-movement control | see §1.1 |
| R54 | the user learns of a failure only after the right target | single solve at the end; titles say （4/4） for every target; no per-target feedback; no early guidance |
| R55 | 重試 clears all three alignments; first-use users stuck at STEP 4 | `vcalRetry` → `vcalSight('centre')` drops everything; the only exits are retry, advanced, keep / estimate (estimate = not calibrated, simulation-only show) |

### 1.1 R53 mechanism (re-computed before this spec with the production estimator + `solveVisual`, scratch probe)
Probe: the viewer-sim camera model (independent true camera: inset 6 mm, 18 mm from the fold, hinge 120°, left side),
landmarks projected with the TRUE HFOV, the production `estimateEye` with the APP's HFOV, `cameraToWorld`, the
production planes and `solveVisual`. Reviewer numbers reproduced: A unchanged; B rejected `span` |bL − bR| 12.0 / tol
10.53 mm; C rejected `centre` 7.0 mm; D rejected `span` 16.29 mm, span tracked 160.0 vs expected 176.29; control
rejected `span` 160.0. In D the tracked eye is exact laterally (x −80 / 0 / +80) but at y 280, z 472 (true 250, 420).
- The estimator's lateral x = (u − c)·IPD / ipdPx does not depend on the focal length; the depth z = IPD·f / ipdPx does.
  A wrong HFOV scales the eye along the camera's optical axis only (factor d = tan(HFOV_true/2) / tan(HFOV_app/2) =
  1.1226 for 68° / 62°). The camera sits on the tilted upper panel (`out` = (0, 0.5, 0.866) at 120°), so a depth error
  becomes a HEIGHT error.
- The side targets' straight positions depend on the eye height: x = a + k·y with k = ±0.272 (opposite signs; the
  centre target has k = 0). A height error therefore moves the expected left and right positions in opposite directions:
  the L/R differential b_L − b_R measures the depth model as much as the person's aim. `T_LR` (§C12) budgets aim (2σ√2)
  and a uniform IPD scale about the camera (`IPD_REL_TOL`), not an optical-axis scale (HFOV / depth scale).
- The common mode (b_L + b_R)/2 and the centre target (k = 0) are insensitive to the height error.
- Consequence: with the three-target design a symmetric aim error and a camera depth-model error are CONFOUNDED in
  the L/R differential; neither the held-out centre nor anything else in STEP 4 can separate them. If the device's real
  front-camera HFOV is far from the app's 62°, a person who aligns perfectly fails every time — a likely cause of the
  Owner's report (未確認 until the Owner exports the new summary, §2.7).
- `AIM_SIGMA_M` 2 mm: an assumption since D06-C (§C11.2 「device value 未確認」); no human measurement exists. The sight
  bends 0.134 mm per mm of eye offset (§C10): 2 mm → 0.27 mm at the star (≈ 1.6 px on the upper display, ≈ 2 arcmin at
  0.5 m) — at the limit of what a person can see; stopping 5 – 6 mm short (case B) is plausible for casual users. Kept
  unchanged for the fine tier (no loosening); the new summary records per-target residuals to build device evidence.

## 2. Design (rules fixed here)

### 2.1 R50 / R52 — one STEP 4 status, separate states
Each target card shows exactly ONE status line (+ an icon and, while steadying, a progress ring), derived each frame
from: tracking (fresh sample), the sampler verdict, the kept sample (§2.2), the movement check (§2.3) and transient
results. States and texts (Traditional Chinese, Cantonese):
- `lost` 搵唔到你個樣：請望住手機。 · `rate` (existing 追蹤太慢 note)
- `move` ⬅ / ➡ 請慢慢向左 / 右移（大約 N 厘米），直至條光線變直。（暫時未偵測到向左 / 右移動） — side targets only.
  Amendment (before any fix): no `move` state for the centre target — a wrong camera side or mount offset shifts the
  tracked centre by up to ~100 mm, so a block there would trap exactly the users the `offset` / `centre` rules send to
  the advanced calibration
- `wrong-way` 方向相反：請向左 / 右移（你嘅左 / 右手邊）。 (warning; confirming stays possible — the solve still flags a
  mirrored camera, §C12)
- `tracking` 正在追蹤 · 停定… p % (the hold is not complete yet) · `moving` 正在移動 · 停定先。
- `stable` 追蹤穩定 · 如果見到一條直線，撳「已經係直線」。 — never 「已對準」: stability is not alignment (D07 R40B kept)
- `held` 已捕捉頭先穩定嘅位置 · 而家撳「已經係直線」有效。 (§2.2)
- `recorded` ✓ 中間 / 左邊 / 右邊已記錄（n/3） — 1.5 s, then the next target's status
- cross-validation done: the result screen 「✓ 三個位置交叉驗證完成」 (fine) / the basic or failure screen (§2.5).
A refused tap (a race) shows its reason once, as the status line, and is cleared when the state changes (≤ 2.5 s); the
card text never keeps a tap error after recovery. Persistent stage notes (binding resets) stay as explanations.

### 2.2 R51 — the button follows the real sampling eligibility
- 「已經係直線」 is enabled exactly when the status is `stable` or `held`.
- Kept sample: each frame with `take().ok` for the shown target stores {take, time}; a tap uses the current take if
  ok, else the kept one when ALL hold: same target, same STEP 4 binding object (epoch, geometry), same stream, age ≤
  `KEEP_MS` = 1500 ms (time to look down and tap — assumption, device value 未確認; the age used is recorded). Cleared on
  a target change, a binding reset, a retry. A face loss alone does not clear it (looking down may lose the face).
- Never reused: a kept sample of another target, of an earlier binding / stream / session, or older than `KEEP_MS`.
- Progress: `SightSampler.progress(now, plane)` (display only; `take()` unchanged) = the stable part of the current
  hold as a fraction of the hold rules (frames, span, time).

### 2.3 R54 — early guidance with evidence
- Movement ratio against a recorded target j: m_j = D_j / E_j, D_j = tracked x now − j's tracked x, E_j = this target's
  expected straight x at the current tracked height − j's (display geometry only; mount offsets cancel). A target is
  confirmable only when |m_j| ≥ 0.25 for EVERY other recorded target (amendment: not only the centre — so a person
  still standing at the previous target, e.g. entering the right target at the left position, or entering a partial
  retry at the opposite side, can never record that position again); otherwise `move` with the direction and rough
  distance. The line cannot look straight 60 mm away from its viewpoint; camera-model errors scale spans by tens of %,
  not 75 %. `wrong-way` = a side target whose ratio to the centre is ≤ −0.25 AND the eye moved that way after this
  target appeared (a mirrored camera, or the other side); confirmable only with a live stable hold (the solve then
  reports mirrored → advanced, §C12 unchanged), never from a kept sample, and it offers 進階校準 at once. The tap uses
  the same check on the sample it records; only fully eligible holds are kept (§2.2).
- After a side is recorded, its displacement from the centre is shown on the next card (「左邊距離中間 7.9 厘米」); a ratio
  outside 0.6 – 1.5 is shown as a warning with 「‹ 返回」 to re-confirm that side — the user is not told they moved
  wrongly (the camera model can also cause it, §1.1).
- Titles: 多視點確認 · 中間（1/3） / 左邊（2/3） / 右邊（3/3）, three target dots (recorded ✓).
- No trap (amendment): `move` / `wrong-way` for longer than `STUCK_MS` = 8 s adds 「如果你已經移咗，可能係鏡頭設定問
  題」 with 進階校準 and 匯出摘要 — the tracker can be wrong (rotation, gain), so the message never claims the person
  did not move (R54: 不可無證據假定使用者移動不足).

### 2.4 R53 — solver: fine tier unchanged, a bounded camera-depth-model explanation for the basic tier
`solveVisual(fitObs, check, cam, current, camBasis?)` — with the camera basis (production passes `layout.camera`):
- Depth-model hypothesis d (the app's optical-axis depth = d × true): for a tracked eye with camera coordinates
  (X, Y, Z), the eye under d is cam + right·X + up·Y + out·Z / d. Each side residual is linear in u = 1/d:
  r_i(u) = b_i + B_i·(u − 1), B_i = Z_i·(out.x − k_i·out.y). The differential vanishes at û = 1 − (b_L − b_R)/(B_L − B_R);
  d̂ = 1 / û; implied HFOV = 2·atan(d̂·tan(HFOV_app / 2)) (reported, never written).
- Order of checks: implausible → mirrored (unchanged) → **fine**: |b_L − b_R| ≤ T_LR (unchanged) then the existing offset,
  significance and held-out centre rules → applied / unchanged. Else **basic** when û > 0 and d̂ ∈ `DEPTH_MODEL_RANGE`
  = [0.80, 1.40] (front-camera HFOV ≈ 51° – 80° around the app's 62°; assumption, device value 未確認): b* = r_L(û) (=
  r_R(û)), the same `B_MAX`, significance and held-out centre rules on b* → outcome `basic` (code `model`), update only
  when b* is significant and validated. Else → `span` (unchanged). Without the basis: exactly the `42a7cd2` behaviour.
- Safety kept: the written lateral value is always validated by the held-out centre (k = 0, independent of the depth
  model); STEP 4 never writes the IPD, HFOV or depth scale (§C11.4); mirrored and gross span errors stay rejected; R19 /
  R25 / R26 / R27 cases keep their outcomes (unit re-runs + the R25 wrong patterns WITH the basis must stay rejected).
- Not done: HFOV is not changed to 68° (or any value); no threshold of the fine tier is changed; no target position is
  derived from tracking (targets and their straight positions come from the display geometry only).

### 2.5 R54 / R55 — result screens, partial retry, tiers
- Fine (applied / unchanged) → 校準完成, confidence HIGH / MEDIUM as before (§C11), status 「✓ 三個位置交叉驗證完成」.
- Basic → a result screen: 「三個位置都記錄咗：中間已驗證；左右距離同鏡頭模型預期差 x %（可能係鏡頭視角同預設唔同，或者
  左右停嘅位置有偏差）。」 actions: first use → 使用基本校準 (primary), 重新確認左右; with a valid stored calibration →
  保留原有設定 (primary), 改用基本校準, 重新確認左右. 使用基本校準 writes like a fine result plus `calibrationLevel: 'basic'`
  (camera profile), confidence 基本 (never HIGH / 精確 / 已驗收); Home 「● 已校準（基本）· 頭部追蹤可用」. Only after the
  person's three confirmations — the app never completes a target by itself.
- Failure screen (reason + numbers + next step): `centre` → 中間差 x mm（容許 5 mm） → 重新確認中間 (keeps left / right);
  `span` → 左右相距 x 厘米，預期大約 y 厘米 → 重新確認左右 (keeps the centre); `offset` → 鏡頭位置偏差 x mm → 進階校準;
  plus 由頭再做, 進階校準, keep / estimate as before (R20 / R21 unchanged).
- Partial retry: allowed only while the STEP 4 binding (camera, stream, epoch, geometry) still holds; re-measures the
  listed targets only, then solves again; any binding change resets every target (§C12 R26, unchanged). The same
  failure again after a partial retry makes 由頭再做 the primary action (the centre code cannot tell a wrong centre from
  left and right wrong in the same direction).
- Advanced calibration success clears `calibrationLevel` (no stale 基本).

### 2.6 UX
One action per card; status icon, direction arrow and progress ring; the card / bars never over the sight pattern
(projected extents vs UI rects = ∅, AC-VC-10 method); buttons ≥ 44 × 44 (the STEP 4 exit row was 36 px), never across
the crease, above the bottom safe area; the advanced calibration stays the fallback; no manual file download or edit
is required to calibrate.

### 2.7 Diagnostics — 匯出校準摘要
On the failure and basic screens (and the STEP 4 exit row) a user can export a JSON summary: build SHA, time, current
target, per target {recorded, attempts, refusals by reason, hold frames / spread / span, kept-sample age, movement
ratio}, solve outcome / code / reason and the history of this run, tracking Hz, expected vs measured L/R span,
differential and tolerance, centre residual (current / chosen / tolerance), the depth-model estimate d̂ and implied HFOV,
camera / hinge / IPD / depth-scale / correction / side / inset / fold / viewport parameters, resets (camera, stream,
tracking, geometry). R36 minimisation: no image, no landmark, no raw or absolute eye position, no deviceId.

## 3. Acceptance (registered before any fix)

| ID | Rule |
|---|---|
| AC-R50 | real UI, simulated viewer holding the centre: at the left target the status is `move` (never `stable`), 「已經係直線」 is disabled, nothing is recorded; the journey shows distinct statuses for tracking, moving, stable, recorded and the cross-validation result |
| AC-R51 | the button is enabled iff the status is `stable` / `held`; the reviewer's case (tap right after reaching the right target) never gives "enabled but refused" — the tap is not possible until eligible and then records; a look-down movement within 1.5 s after a stable hold records with the kept sample; unit: a kept sample of another target, of an earlier binding or stream, or older than `KEEP_MS` is never used |
| AC-R52 | never two contradictory messages: one status line; a refused-tap reason is gone once the state changes (unit + UI) |
| AC-R53 | (a) the reviewer matrix reproduced Before (A ok; B 12.0 / 10.53; C 7.0; D 160.0 vs 176.3; control 160) with true and app camera parameters independent; (b) After: A fine; B basic (not HIGH) and 重新確認左右 with exact sides → fine; C `centre` → 重新確認中間 with an exact centre → fine; D basic with d̂ ≈ 1.12 / implied HFOV ≈ 68° reported, nothing written to HFOV / depth / IPD; control blocked at the left target (unit: forced records → rejected); (c) R19, R25 (incl. the wrong patterns WITH the basis), R26, R27 unit cases unchanged; (d) a sensitivity table over HFOV, IPD, camera inset, eye height and aim errors is produced (data) |
| AC-R54 | titles 1/3, 2/3, 3/3; per-target recorded feedback; `move` / `wrong-way` guidance before any tap; every failure screen states the reason with its numbers and the next step |
| AC-R55 | partial retry keeps the other targets under the same binding and re-solves; a binding change during it resets all; a valid stored calibration is kept by default; basic only after three confirmations, labelled 基本 on the done screen and Home, never HIGH; advanced success clears it |
| AC-DIAG | the exported summary has the §2.7 fields and none of: deviceId, landmarks, images, absolute / raw eye positions (key and value scan) |
| AC-UX | AC-VC-10 overlap check passes on every STEP 4 card at 669 × 951; STEP 4 buttons ≥ 44 × 44, below the crease zone, above the safe area; the R23 success path still ≤ 12 calibration taps |

## 4. Tests (G1)
- New unit `tests/unit/d08-vcal.test.ts`: R53 matrix + sensitivity (production estimator via the viewer-sim camera with
  a TRUE HFOV option, production `solveVisual` with / without the basis), status / keep / movement rules (pure
  functions), partial-retry rules, summary privacy. New e2e `tests/e2e/d08-vcal.spec.ts` (local GPU, 1 worker): success
  journey, R50 control, R51 immediate tap + look-down, R52, R53 B / C / D through the UI with recovery, screenshots and
  a failure-recovery video. Before on `42a7cd2`, After on the fix.
- Re-run (directly affected): unit `vcal-review`, `vcal-r25-r27`, `star-ring-solver`, `d07-review2` (sampler); e2e
  `d06c-calibration.spec.ts` STEP 4 journeys (R23 taps, R20, R25f, R26, AC-VC-8) — R25f's no-movement pattern is now
  stopped at the left target by §2.3 (an existing test updated to the new rule, disclosed).
- Not run: Full Regression, Virtual Observer, unrelated suites.

## 5. Statuses (reported separately)
CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED · DEVICE_VALIDATION_PENDING · VISUAL_ACCEPTANCE_PENDING. A simulated
viewer completing the calibration is never reported as a person completing it.

## 6. Verification results (`docs/evidence/d08/REPORT.md`)
| AC | Result (simulated viewer, Chromium, local GPU — not a person) |
|---|---|
| AC-R50 | Before: green 追蹤穩定 + enabled at the left / right targets while never moving, rejected at the end. After: `move`, disabled, nothing recorded; 8 s → 進階校準 + 匯出摘要; statuses 正在追蹤 / 正在移動 / 追蹤穩定，可以進行視覺確認 / 位置已成功記錄 (n/3) / 「多視點確認：三個位置交叉驗證完成」 on 校準完成 — PASS |
| AC-R51 | Before: enabled at arrival, the tap recorded nothing; look-down refused. After: disabled at arrival, enabled when a sample would be recorded; look-down 450 ms → `held`, recorded (kept 301 ms); unit: other target / binding / stream / > 1.5 s never used — PASS |
| AC-R52 | Before: both messages on screen. After: 0 contradictory frames in 9 journeys — PASS |
| AC-R53 | (a) reproduced (unit 12.0 / 10.53, 7.0, 160.0 vs 176.3, 160; UI 12.1 / 10.54, 6.9, 16.4); (b) A fine, B basic → sides again → fine, C centre → centre again → fine, D basic d̂ 1.123 / 68.0° (nothing written but the offset), control blocked; (c) R19 / R25 / R25d (162 + wrong patterns) / R26 / R27 kept; (d) sensitivity table recorded — PASS |
| AC-R54 | titles 1/3 – 3/3 + dots, recorded feedback, `move` / `wrong-way` guidance, reasons with numbers + next step — PASS |
| AC-R55 | partial retries keep the others; geometry change → full reset; valid setting kept by default; basic labelled 基本 on 校準完成 and Home, never HIGH — PASS |
| AC-DIAG | allow-list summary; deviceId / landmarks / images / eye arrays never pass (unit + downloaded file) — PASS |
| AC-UX | pattern covered 0 / 0 / 0, buttons ≥ 44 px, not across the crease, 8 calibration taps (≤ 12) — PASS |

Implementation notes (no rule changed): 搵唔到你個樣 only when the tracker has no face (a late frame stays 正在追蹤);
the progress ring is display only (`take()` decides); existing tests changed: D06-C R25f, D07 R29c (REPORT §6).
Statuses: CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED · DEVICE_VALIDATION_PENDING · VISUAL_ACCEPTANCE_PENDING.

## 7. Independent Review Round 1 (PR #30 HEAD `96506dd`) — REQUEST CHANGES: R56 – R60, gaps A / B, R53 supplement
Registered before any fix. Before = `96506dd` (the reviewed HEAD), same inputs as the reviewer (left camera, 120°,
HFOV 62°, IPD 63, eye y 250 z 420, targets 0 / −80 / +80, tracking 30 Hz, production `OneEuro3` 1.2 / 0.04, look-down
250 ms with the eye 25 mm lower and 15 mm closer). Unchanged by this round (non-regression): the fine thresholds
(`AIM_SIGMA_M`, `IPD_REL_TOL`, `VALIDATE_TOL_M` 5 mm, the 2 mm regression guard, `B_MAX_M`), `DEPTH_MODEL_RANGE`
0.80 – 1.40, the app's IPD and HFOV, `KEEP_MS` 1.5 s, the R19 / R25 / R26 / R27 protections, the R50 – R55 behaviours
(one status, partial retry, basic offered and labelled), no automatic confirmation — the person confirms the line.

### 7.1 Findings and root causes (code read on `96506dd`)
| ID | Finding | Root cause |
|---|---|---|
| R56 HIGH | correct right alignment, then looking down: a tap at 450 ms records the aligned eye (y ≈ 248 mm); at 700 / 900 / 1200 ms the looked-down eye (y ≈ 225 mm) is recorded → rejected centre | `updateVcalStatus` overwrites `kept` with every ok take; once the looked-down head is still again its take is ok, and `vcalAligned` prefers the newest stable take |
| R57 HIGH | right looked-down sample: centre raw residual ≈ 0, candidate residual 3.398 mm → rejected `centre`; the screen says 「差 3.4 毫米（容許 5 毫米）…只需要重新確認中間」; re-measuring the centre correctly fails again (3.398) | the failing rule is the regression guard `abs(rn) <= abs(rc) + AIM_SIGMA_M`, not the 5 mm limit; the text quotes the limit; `redoOf` names the centre because both sides "agree" with it within the loose pair tolerances (8.1 mm) |
| R58 HIGH | 使用基本校準 after a stream restart or a tracking-epoch change still commits (`setupComplete` true) while 重新確認 resets | `vcalUseBasic` checks only the camera identity and the geometry; `vcalRedo` uses `vcalDrift(true)` — two different binding rules |
| R59 MEDIUM | camera frames frozen after a stable hold, renders every 50 ms: confirmable until 1800 ms after the last new frame (reported age 1500 at 1800) | while the same frame is still fresh (FRESH_MS 300) every render re-takes it and sets `kept.at = now` |
| R60 MEDIUM | after the R57 retry fails again the text says 「建議由頭再做…」 AND 「只需要重新確認中間」 while no partial-retry button exists | the text is built from the solve, the buttons from `vcalRedoSides` — two decisions |
| A | 「✓ 追蹤穩定」 / 「✓ 已捕捉…」 are green like a success | one green `ok` class for confirmable and recorded |
| B | the summary is offered only on the result screen and after 8 s of `move` / `wrong-way`; not for lost / rate / moving / stale / gap / short, after a reset or a cancel; nothing in 設定 | export bound to two states; the run summary is not stored |
| R53+ | (reviewer) largest symmetric short move still offered basic: 90° none, 105° 9 mm, 120° 18 mm, 135° 26 mm | the depth-model sensitivity grows with the panel tilt (`out.y`); "162 controls passed" was read as "every wrong alignment rejected" |

### 7.2 Rules
- **R56 holds.** Consecutive eligible stable takes whose window mean stays within 2 mm (alignment residual) and 5 mm
  (height) of the hold's first mean form one HOLD; another eligible take starts a new hold, the previous one is kept as
  `prev`. A hold reached from `prev` (prev's last new frame ≤ 2 s before) by a move that is DOWNWARD (Δy ≤ −5 mm),
  vertical-dominant (|Δy| ≥ 2·|Δx|) and material for this target (|Δresidual| > `HOLD_SPREAD_M` = 2σ = 4 mm) is
  SUSPECT — the signature of looking down at the screen's lower edge: not confirmable; status `realign`
  「頭部位置喺確認前向下移咗（可能係低頭搵掣）。請望返畫面重新對準，見到直線就輕觸畫面確認。」 Neither the suspect hold nor
  the earlier one is recorded (no earlier sample is assumed right, the first hold is never frozen). A later hold reached
  by any other move is eligible again. Kept sample (no live eligible hold): the current hold if not suspect, age ≤
  `KEEP_MS` since its last NEW frame (R59), and only while the eye has not moved away from it SIDEWAYS by more than 4 mm
  of residual (a sideways move = re-adjusting → `moving`); a downward move keeps it (the 450 ms case stays recorded).
- **R56 stage tap.** During a STEP 4 target the whole stage area (outside the card, the bars and the exits) is a
  confirmation surface: the sample is decided at `pointerdown` by the rule above and recorded at `pointerup` only for
  one pointer, ≤ 12 px movement, ≤ 700 ms (a scroll / drag / second finger / cancel records nothing; nothing behind the
  controls). 「已經係直線」 stays as the fallback and also decides at its `pointerdown`. Texts tell the person to tap the
  picture ("唔使低頭搵掣"). Confirmation is always the person's tap — never automatic.
- **R57 centre check.** `validation` records the absolute limit (|rn| ≤ 5 mm) and the regression guard (|rn| − |rc| ≤
  2 mm) separately with their numbers; both stay. Diagnosis: for each target X, q_X = the disagreement of the OTHER
  two; X is the unique culprit only when its other two agree within their pair tolerance and q_X is smaller than every
  other q by more than 2σ√2 (5.66 mm); otherwise it is not identifiable → 重新確認左右 (centre kept) as the main action,
  plus 揀位置重做 (centre / left / right). A regression-guard failure with an accurate centre (|rc| ≤ 2 mm) never says
  the centre is wrong. Every failure screen keeps a working path (partial retry, 揀位置重做, 由頭再做, 進階校準,
  保留原有設定 / 用估算值繼續).
- **R58 one binding rule** for every path that writes or applies a result (finish, commit, 使用基本校準, 重新確認):
  same camera (role, deviceId), stream generation, tracking epoch, geometry (≤ 1 mm), camera active in LIVE CAMERA.
  Any mismatch → the run's alignments are reset with the reason (R26), nothing is written, the valid stored profile
  stays (memory, localStorage, after reload).
- **R59** the kept age is measured from the last eligible NEW sample's arrival; repeated renders of a frame never extend
  it; each record stores capture → arrival and arrival → confirmation (ms). `KEEP_MS` is not increased.
- **R60 one review plan** {title, text, main action, actions} decided once from the final result; the screen renders
  exactly those actions and the text names only them (first failure, partial retry, repeated failure → 由頭再做 main,
  keep, advanced, estimate). During the 1.5 s 「✓ …位置已成功記錄」 message the next target is not confirmable.
- **A** stable / held / confirmable wrong-way: neutral colour, ◉; green ✓ only for 「位置已成功記錄」 and the cross-check.
- **B** 匯出摘要 is always in the STEP 4 exits and on the result screen; every end of a run (result, reset, cancel,
  estimate, leaving STEP 4) stores the allow-listed summary (`spatial-hologram.visual-calibration-summary`, R36: no
  image / landmark / eye position / deviceId); 設定 → 匯出校準摘要 returns the current or last run's summary (清除資料
  removes it with every `spatial-hologram.*` key).
- **R53 supplement** (data only, no threshold change): the basic range per hinge 90 – 140° for symmetric short /
  over moves in 1 mm steps; the eye-position and direction error a basic result leaves in the show; the implied HFOV
  is a CONDITIONAL equivalent field of view (only if the camera model is the cause) — never a measured HFOV; "162
  controls passed" means only those six patterns × 27 geometries.

### 7.3 Acceptance (round 2)
| ID | Rule |
|---|---|
| AC-R56a | reviewer timeline (right, 25 mm): 250 / 450 ms → the aligned sample (y within 3 mm of 250); 700 / 900 / 1200 / 1500 / 1600 / 2000 ms → nothing recorded, status `realign`; never the looked-down eye |
| AC-R56b | drops 10 / 20 / 25 / 30 / 35 mm × left only / right only / both: a recorded side is never off its straight line by more than 4 mm of residual because of the look-down; suspect cases ask to realign |
| AC-R56c | intentional sideways re-adjustment (aligned 4 mm off, then corrected and held): the corrected hold is recorded; re-adjusting while the tap lands → not recorded (`moving`) |
| AC-R56c amendment (found while implementing, before any After evidence) | the rule works on the TRACKED (filtered) eye: a tap while it is more than 2σ (4 mm of residual) sideways from the last still head and not still records nothing; while the tracked eye is still within 2σ (the OneEuro3 lag at the start of a move, or a slow drift the UNCHANGED stability rule ≤ 4 mm / 300 ms treats as still) the last still head / the current window is recorded — equivalent within the aim tolerance. Tightening the stability rule is out of scope (a gate threshold). Tested: 8 mm / 300 ms correction, tap at 330 ms → nothing; 8 mm / 600 ms drift, tap at 450 ms → within 4 mm of the last still head |
| AC-R56d | stage tap: decided at pointerdown, recorded at pointerup; drag > 12 px, > 700 ms, two pointers, taps on the controls → nothing; the button still works |
| AC-R57 | deterministic cases: centre wrong → centre; left wrong → left; right wrong → right; left / right the same direction → not identifiable (sides + choose); opposite → fine or basic; look-down bias → that side; absolute and regression results recorded separately; the reviewer case never claims the centre wrong and recovers |
| AC-R58 | basic offer + stream change / epoch change / camera change / geometry change / camera stopped → 使用基本校準 resets and writes nothing (memory, localStorage, reload); normal basic → written |
| AC-R59 | frozen frames: confirmable at 1499 / 1500 ms after the last new frame, not at 1501 / 1750 / 1800; reported age = real age |
| AC-R60 | for every review plan: each action named in the text is on screen, each on-screen action is in the plan; first / partial / repeated failure, keep, advanced, estimate; the next target is not confirmable during the recorded message |
| AC-A | stable / held never green ✓; recorded / cross-check green ✓ |
| AC-B | the summary can be exported in STEP 4 in every non-confirmable state, after a reset, on the result screen, and from 設定 after 取消 (also after a reload); R36 scan passes |
| AC-R53s | the hinge 90 – 140° basic-range table and the geometry impact are produced; wording "conditional equivalent HFOV" |

### 7.4 Tests (G1)
Deterministic unit first: `tests/unit/d08-review1.test.ts` — the PRODUCTION `SetupController` driven in node through a
minimal app (CalibrationStore, the app layout, tracked eyes from the viewer-sim camera + the production estimator +
`OneEuro3`, a manual clock; labelled seams), plus the pure rules; the same file runs on `96506dd` (Before) and on the
fix. e2e: only the D08 cases these rules touch (stage tap, look-down via the UI, the review plan, 使用基本校準 after a
stream restart, 設定 → 匯出校準摘要, colours) and the R50 – R55 controls in `d08-vcal.spec.ts`. No Full Regression,
no Virtual Observer, no unrelated D06 / D07 journeys.

### 7.5 Verification results (round 1; `docs/evidence/d08/REPORT.md` §9)
| AC | Before `96506dd` | After (simulated viewer — not a person) |
|---|---|---|
| AC-R56a | 250 / 450 ms → y 247.5 ok; 700 – 2000 ms → y 225, residual 6.8 mm, rejected centre | 250 / 450 ms → the aligned sample (kept, age 50 / 250 ms); 700 – 2000 ms → `realign`, nothing recorded; re-aligned → y 250, fine — PASS |
| AC-R56b | worst residual 2.7 / 5.4 / 6.8 / 8.2 / 9.5 mm for 10 / 20 / 25 / 30 / 35 mm drops, 6 of 30 rejected | worst 2.7 mm (10 mm drop, not material), all 30 fine — PASS |
| AC-R56c (amended) | a fast correction tapped mid-move → the old position (−6.3 / −7.3 mm) | corrected hold recorded (−0.1 mm); fast move tapped at 330 ms → nothing (`moving`); slow drift → within 2σ of the last still head — PASS |
| AC-R56d | — | stage tap decided at pointerdown (a look-down before the finger lifts changes nothing); drag / > 700 ms → nothing; e2e drag → nothing, tap → recorded — PASS |
| AC-R57 | the look-down case: regression guard failed, the centre named; the centre retry fails again | absolute / regression recorded apart; centre / left / right / look-down cases named; same direction → 重新確認左右 + 揀位置重做; the reviewer case names the right, never the centre; recovery to 校準完成 — PASS |
| AC-R58 | stream / epoch / stopped camera → written (also after reload) | every change → reset, nothing written (memory, localStorage, reload); normal basic → written — PASS |
| AC-R59 | confirmable 250 ms past KEEP_MS, reported age 1490 at 1750 ms | 1499 / 1500 confirmable (age 1499 / 1500), 1501 / 1750 / 1800 not — PASS |
| AC-R60 | 「同一個問題再出現咗…只需要重新確認中間」 with no partial-retry button | every plan: text actions ⊆ shown actions; repeat → 由頭再做 (offset → 進階校準); nothing confirmable during 「✓ …已成功記錄」 — PASS |
| AC-A | 「✓ 追蹤穩定」 green | 「◉ 追蹤穩定」 cyan; ✓ only for 位置已成功記錄 / cross-check — PASS |
| AC-B | no summary in a lost state, none after 取消 | 匯出摘要 in every STEP 4 state; stored at every end of a run; 設定 → 匯出校準摘要 after 取消 + reload; R36 scan — PASS |
| AC-R53s | basic range 90° none · 105° 9 · 120° 18 · 135° 26 · 140° 27 mm (fine ≤ 5 mm everywhere); HFOV-68 basic leaves 60 mm eye error (dy 30, dz 52), direction ≤ 1.1°, distance +12.4 % | the same data (no threshold changed); wording: conditional equivalent field of view — PASS (data) |
Existing tests changed: `d08-vcal.spec.ts` (contradiction detector also matches ◉ / 追蹤穩定; the R53-C / D texts now carry the real guard and the conditional-HFOV wording). Statuses: CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED · DEVICE_VALIDATION_PENDING · VISUAL_ACCEPTANCE_PENDING.

## 8. Independent Review Round 2 (PR #30 HEAD `d433c19`) — REQUEST CHANGES: R61 slow look-down reference drift
Registered before any fix and before the Before evidence. Scope: R61 and the limited STEP 4 UX correction only. Kept
unchanged (non-regression): every R50 – R60 / A / B rule, `KEEP_MS` 1.5 s, `HOLD_SPREAD_M` 4 mm, the sampler's
requirements (400 ms / 4 frames / 300 ms / 4 mm), the fine / basic solver and its tolerances, `DEPTH_MODEL_RANGE`,
`AIM_SIGMA_M`, the app's HFOV and IPD; no permanent freeze of the first position; the R53 identifiability limits stay
published.

### 8.1 Finding and root cause (verified on `d433c19` before writing this section)
A scratch probe of the production `SightHolds` (vcalRig defaults, right target, look-down 25 mm lower / 15 mm closer;
`holds.cur` / `holds.ref` logged every 50 ms) shows:
- 250 ms look-down: the takes are `moving` during the drop (the residual changes > 4 mm within 300 ms), no hold forms
  on the way; the first hold afterwards (y 228) is compared with `ref` (y 250) → suspect → `realign` (R56 works).
- 750 / 1200 ms look-down (33 / 21 mm/s): the residual changes only 1.5 – 2.7 mm per 300 ms, so the UNCHANGED
  stability rule keeps every take ok (status `stable` all the way). Each time the window mean leaves the current hold's
  tolerance (5 mm height) a new hold starts; it is compared with `ref` = the PREVIOUS hold (Δy ≈ −5.7 mm, Δresidual ≈
  1.5 mm < 4 mm) → not suspect → promoted to `ref`: 250 → 244.2 → 238.5 → 232.7 → 227.4 mm. The tap records the
  looked-down eye: 750 ms y 225.1 mm, alignment error 6.8 mm → rejected centre; 1200 ms y 229.8 mm, 5.5 mm →
  unchanged (HIGH).
Root cause: `SightHolds.update()` measures a new hold against the previous hold and promotes every non-suspect hold to
the reference, so a slow, continuous downward move is accepted in sub-threshold steps; the cumulative change from the
position the person had established is never measured.

### 8.2 Design (rules)
- A TRUSTED ANCHOR per target, separate from candidate holds: the target's first eligible hold, or a later hold reached
  from the anchor by a move that is NOT downward-vertical (sideways, upward, or back to the anchor's region).
- A candidate hold is measured against the anchor with the CUMULATIVE displacement: downward (Δy ≤ −5 mm),
  vertical-dominant (|Δy| ≥ 2·|Δx|) and material for this target (|Δresidual| > 2σ = 4 mm) → SUSPECT → `realign`,
  nothing recorded (neither it nor an earlier sample is assumed right).
- A downward-vertical move NEVER moves the anchor, material or not; the hold stays confirmable when its cumulative
  residual change is within 2σ (e.g. a 10 mm drop at a side target = 2.7 mm), so the recorded alignment error stays
  ≤ 4 mm.
- Told apart by the anchor rule: a deliberate sideways re-alignment (sideways → new anchor); tracking noise (inside one
  hold); a slow look-down (cumulative downward, material → realign); looking back (back within 2σ of the anchor's
  residual → eligible); a naturally lower viewing height (the first hold IS the anchor); moving along the aiming plane
  (the residual does not change → eligible). Not separable by the tracker: a deliberate DOWNWARD move at the same
  sideways position — asked to re-align; re-aligning at the lower height along the sight plane brings the residual
  back within 2σ and is eligible again (no permanent block).
- Not done: no longer 1.5 s, no larger 4 mm, no lower sampling requirement, no solver change, no permanent first-hold
  lock (the anchor follows sideways / upward / returning moves).

### 8.3 Measurement
Alignment error of a recorded sample = |record.filtered[0] − record.truthX| × 1000 (the target's sight plane at the
recorded tracked height) — the raw alignment, NOT a solver residual. Reference = the anchor's height / residual; the
actually recorded position; the confirmation's eligibility (status, confirm) and the result.

### 8.4 UX (limited)
The stage tap is THE STEP 4 action: card text 「望住條光線，直到佢變成一直線。」 and, when confirmable, 「保持望住條線，輕觸
畫面確認。」; 「已經係直線」 stays as a plain fallback button (not the primary style); a recorded target shows a short
green confirmation (the card frame + 「✓ …位置已成功記錄（n/3）」) before the next target. Kept: 1/3 – 3/3, neutral
tracking colours, green only for a record / the cross-check, crease / character / pattern protection, drag / long press
/ two fingers are not a confirmation, 返回 / 取消 / 重試 / 匯出摘要.

### 8.5 Acceptance (AC-R61)
| ID | Rule |
|---|---|
| A | the reviewer's inputs — vcalRig defaults; centre, left aligned (alignAndTap); right: moveTo + 1500 ms, lookDown(25, 15, d) for d = 250 / 500 / 750 / 900 / 1200, status after 1200 ms, then (A) pointerdown('stage') + 85 ms + pointerup, (B) pointerdown('button') + 85 ms + vcalAligned() — reproduced Before and corrected After |
| B | after an anchor exists, a look-down never records a sample with an alignment error > 4 mm: either a sample ≤ 4 mm or nothing (`realign`) |
| C | both sides looking down (centre normal; each side moveTo + 1500 ms, lookDown(25, 15, d), tap 1200 ms after the start, release after 85 ms): no basic result and no HIGH result caused by look-down samples > 4 mm |
| D | deterministic matrix: drops 10 / 20 / 25 / 35 mm × durations 250 / 500 / 750 / 900 / 1200 / 1500 / 2000 ms × left / right / both × a tap during and after the drop → rule B for every run |
| E | no over-blocking: a naturally lower eye height, a sideways re-alignment, 4 – 8 mm off then corrected and held, a look-down then back, moving along the aiming plane, the R56 fast look-down and the R59 boundary — all still complete; a false-refusal rate over noisy normal sessions is reported |

### 8.6 Tests (G1)
Unit: new `tests/unit/d08-review2.test.ts` (same file Before on `d433c19` / After), plus the directly affected
`d08-review1`, `d08-vcal`, `d07-review2`. e2e: new `tests/e2e/d08-review2.spec.ts` — slow look-down → realign → look
back → stage tap success (video), a normal stage-tap journey, the new STEP 4 prompts (screenshot); controls: the
`d08-review1.spec.ts` R56 stage tap, R57 and R58 cases. No Full Regression, no Virtual Observer, no D06 / D07 journeys.

### 8.7 Verification results (round 2; `docs/evidence/d08/REPORT.md` §10)
| AC | Before `d433c19` | After (simulated viewer — not a person) |
|---|---|---|
| A | stage = button: 250 / 500 ms realign; 750 ms y 225.26 / 6.73 mm rejected; 900 ms 226.43 / 6.41 rejected; 1200 ms 231.21 / 5.11 unchanged (HIGH); reference 227.4 / 227.4 / 234 mm | all five durations, both paths: `realign`, nothing recorded, the reference stays 250 mm — PASS |
| B | 47 of 168 matrix runs record > 4 mm | no recorded sample > 4 mm (worst 3.39 mm) — PASS |
| C | 750 / 900 ms basic (L/R −13.4 / −12.8 mm); 1200 ms unchanged with 5.01 mm | both first taps refused, re-aligned, 0 mm, unchanged — PASS |
| D | 168 runs: 47 > 4 mm, 14 basic, 21 rejected | 168 runs: 0 > 4 mm, all fine; taps after a ≥ 20 mm drop refused (84 / 84), during the drop the anchor sample is used — PASS |
| E | — | lower eye height, sideways 4 / 6 / 8 mm, look-down then back, along the aiming plane: all complete with 0 refusals; 16 noisy sessions (0.25 px, sway ±3 mm): 0 false refusals, 16 / 16 complete; R56 / R59 controls pass — PASS |
| UX | prompts: 「…就輕觸畫面確認」, the button primary | 「望住條光線，直到佢變成一直線。」 / 「◉ 追蹤穩定：保持望住條線，輕觸畫面確認。」, the button a plain fallback, a green card frame with 「✓ …位置已成功記錄」 — PASS |
No existing acceptance rule or existing test assertion was changed in this round (the new e2e's Before interaction was
corrected before any After run: d433c19 already has the stage tap). No contradiction found in §8. Statuses:
CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED · CODE_REVIEW_PENDING · DEVICE_VALIDATION_PENDING · VISUAL_ACCEPTANCE_PENDING.

## 9. Independent Review Round 3 (PR #30 HEAD `d2441d9`) — REQUEST CHANGES (limited): R62
Registered before any fix and before the Before evidence. Scope: R62 only. Kept unchanged (non-regression): the R61
anchor rule and every R50 – R61 / A / B rule, R58 binding, R59 sample lifetime (`KEEP_MS` 1.5 s), the 4 mm materiality,
the sampler's requirements and the tracking-rate rule, the fine / basic solver and its tolerances, the app's HFOV and IPD.

### 9.1 Finding and root cause (verified on `d2441d9` with a probe of the production `SightHolds` / status)
Right target, first stop 6 mm short (x 74, y 250), then the person lowers to y 225 and moves onto the sight plane at that
height (x 73.2): the first eligible hold (window mean x 73.75, residual −6.25 mm) became the TRUSTED ANCHOR. The final
position is truly aligned (filtered eye = true eye [73.2, 225, 420], residual ≈ 0) but, measured against the misaligned
anchor, the move is downward (Δy −25), vertical (Δx −0.55) and material (Δresidual +6.25 mm > 4) → suspect → `realign`
for good, because a downward-vertical move never moves the anchor (R61). After 9.6 s: `realign`, confirm false,
progress 1, stuck false — `realign` is not part of the 8 s stuck timer, and the only retry in a target restarts all three
targets (`vcalRetry` → `vcalSight('centre')`: right 2 records → 0, left 1 → 0). `d433c19` (before R61) completed the
same input. Root cause: the anchor assumes the first still head was aligned; there is no user path to re-anchor.

### 9.2 Rules
- **R62a / R62b — an explicit, local recovery.** In `realign` the screen says 「⚠ 觀看高度改變咗（可能係低頭搵掣）。請望返
  畫面再對準；如果你已經調整好坐姿，可以撳「重新對準呢個位置」。」 and shows 【重新對準呢個位置】 at once (the main action
  of that state). `realign` also counts for the 8 s stuck timer (then 進階校準 / 匯出摘要 as for `move`).
- **R62c — retry the current target** (【重新對準呢個位置】 and the new STEP 4 exit 「重試呢個位置」 are the same action):
  the ONE binding rule first (camera, stream, epoch, geometry, live camera — invalid → the existing reset); then only
  the current target: its anchor, candidate holds, kept sample, locked tap, entry position and the sampler's hold window
  start again (only frames AFTER the retry count); the other targets' records, observations and binding are untouched;
  nothing is recorded by the retry — the person holds still again (400 ms / 4 frames / 300 ms / 4 mm, rate, movement
  rules) and confirms actively (the picture tap or the button). 「由頭再做」 (all three) stays a separate exit (the old
  sight-stage 「重試」 renamed). Cancel / failure / reload never overwrite a valid stored calibration (the draft rule).
- Not done: no automatic acceptance after a time, no acceptance because the tracked residual looks small (no circular
  validation), no use of the simulated true eye or `straight()` in production, no change of the R61 anchor rule.

### 9.3 Acceptance (AC-R62)
| ID | Rule |
|---|---|
| 01 | Before (`d2441d9`): the six cases (left / right × 4 / 6 / 8 mm first stop, then y 225 on the sight plane, 9.6 s) stay `realign` (confirm false, progress 1, stuck false) with the filtered eye on the plane; reviewer controls (directly to the low aligned position; pure sideways 74 → 80; back to 80 / 250 after the refusal) complete |
| 02 | After: the six cases complete through 【重新對準呢個位置】 + one confirmation (1 extra tap), recorded alignment error ≤ 4 mm, without returning to the original height and without redoing the centre or the other side |
| 03 | retrying the right keeps 2 records, the left keeps 1 — record content and binding byte-identical |
| 04 | taps right after the retry record nothing; the recorded sample's whole window was captured after the retry |
| 05 | a camera / stream / epoch / geometry change during the retry resets by the existing rule (no mixing) |
| 06 | R61: the reviewer's 5 durations × stage / button still refused |
| 07 | direct alignment, sideways correction, lower natural eye height, look-down then back, along the aiming plane still complete |
| 08 | real UI: centre → left → right first stop 6 mm off → lower and truly aligned → realign → 【重新對準呢個位置】 → 2 / 3 kept → fresh sample → picture tap → 校準完成 (screenshots + video; the button ≥ 44 px, not over the pattern, not across the crease) |

### 9.4 Tests (G1)
New `tests/unit/d08-review3.test.ts` (same file Before on `d2441d9` / After); controls `d08-review2` (R61) and
`d08-review1` (R58 / R59 / binding) unit; e2e new `tests/e2e/d08-review3.spec.ts` (the AC 08 journey) and the R61
slow-look-down recovery `d08-review2.spec.ts`; typecheck / build. No Full Regression, Virtual Observer, D06, D07.

### 9.5 Verification results (round 3; `docs/evidence/d08/REPORT.md` §11)
| AC | Before `d2441d9` | After (simulated viewer — not a person) |
|---|---|---|
| 01 | six cases: anchor = the first stop (residual 4.3 / 6.3 / 8.3 mm), after 9.6 s `realign`, confirm false, progress 1, stuck false, filtered eye on the plane (0 mm), no record; controls complete. `d433c19`: 4 / 6 mm complete, 8 mm refused there too | the protection is unchanged (`realign` at 9.6 s) — reproduced, PASS |
| 02 | — | 【重新對準呢個位置】 (1 extra tap) + the picture tap: all six complete at y 225 (error 0 mm), no return to 250 mm, centre / other side not redone — PASS |
| 03 | the only retry clears everything (left 1 → 0, right 2 → 0) | retry keeps left 1 / right 2, content and binding byte-identical — PASS |
| 04 | — | 3 immediate picture + button taps record nothing — PASS; the window claim "starts 52 / 68 ms after the retry" was WRONG (round 4, R64: the computation added the pointerdown → pointerup 85 ms): the window really started 33 / 17 ms BEFORE the retry, so the "captured after the retry" half of AC-R62-04 was NOT met on `8377a00` — met after R63 (§10.6) |
| 05 | — | stream / epoch / geometry during the retry → reset to the centre; camera → STEP 2; an invalid binding at the retry itself → reset — PASS |
| 06 | — | R61 5 durations × stage / button still refused (`d08-review2` 29 / 29) — PASS |
| 07 | — | direct, sideways, lower eye, look-down then back, along the plane complete (`d08-review2` E) — PASS |
| 08 | e2e: `realign` for 9.6 s, no recovery on screen | e2e: realign → 【重新對準呢個位置】 (48 px high, not over the picture, not across the crease) → centre / left records unchanged → fresh sample → picture tap → 校準完成 (right y 225.1, 0.03 mm) — PASS |
No existing test or acceptance assertion was changed. Statuses: CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED ·
CODE_REVIEW_PENDING · DEVICE_VALIDATION_PENDING · VISUAL_ACCEPTANCE_PENDING.

## 10. Independent Review Round 4 (PR #30 HEAD `8377a00`) — ACCEPT WITH CONDITIONS: R63, R64
Registered before any fix and before the Before evidence. Scope: R63 and R64 only. Kept unchanged (non-regression):
every R50 – R62 / A / B rule and its acceptance; HFOV, IPD, the solver, the camera model, the look-down rule and every
calibration tolerance; `FRESH_MS` 300, the hold rules (400 ms window, 300 ms span, 4 frames, 4 mm), the R59 lifetime
(`KEEP_MS` 1.5 s), the R40A / R44 rate policy and its history (kept across a target change or a retry; reset only on a
new stream / time base as before); no new persistent storage of eye positions or camera identity.

### 10.1 Time definitions (all on the `performance.now()` time origin of the page)
- **capture time** `t` — the sample's frame time: rVFC `captureTime` when the browser gives one (`source`
  'captureTime' — the moment the camera captured the frame); else `presentationTime` ('presentationTime' — when the
  frame was presented, AFTER its capture by an unknown pipeline delay); else the rVFC / timer callback time ('callback'
  — later still). Only 'captureTime' is a capture time in the strict sense.
- **arrival time** `seenAt` — the render tick at which the sampler first received the sample (after the face model).
- **retryAt** — `performance.now()` when the target (re)started: the target appeared, 【重新對準呢個位置】 /
  「重試呢個位置」.
- **pointerdown** — the confirmation's decision time (`tapLock.at`; the button's click without a pointerdown decides at
  the click); **pointerup** — when the stage tap is accepted (≤ 700 ms, ≤ 12 px later). `sampleAgeMs` = pointerdown −
  the newest sample's arrival.

### 10.2 R63 MEDIUM — the hold window after a (re)start (verified on `8377a00`)
`SightSampler.restart(now)` set only the ARRIVAL boundary (`since`); `take()` / `progress()` keep samples with
`seenAt ≥ since`. A frame captured before the retry but arriving after it (the camera / face-model latency) entered the
window: reviewer, confirm 410 ms after the retry — window start −17 / −83 / −150 / −250 ms for 20 / 80 / 150 / 250 ms
latency. Rule: `restart(now)` also sets a FRAME-TIME boundary; a sample counts for the hold only when `seenAt ≥ since`
AND `t ≥ retryAt`, in `take()` and `progress()` alike. For 'captureTime' this is exact (no frame captured before the
retry). For 'presentationTime' / 'callback' the same comparison is the strongest the page can make (same clock, but
not a capture time): the window holds no frame PRESENTED / processed before the retry; frames captured up to one
pipeline delay earlier remain possible — the summary reports the time source. Not changed: `lost()` (the re-acquisition
rule), the rate history, every hold threshold; no fixed waiting time is added — the window simply waits for enough new
frames.

### 10.3 R64 LOW — the R62 evidence computation
`tests/unit/d08-review3.test.ts` computed the window start as `tapAt + 85 − sampleAgeMs − captureToArrivalMs − spanMs`,
but `sampleAgeMs` is measured from pointerdown (`tapAt`), not pointerup: the +85 ms was wrong. The reported "+52 / +68 ms
after the retry" were really about −33 / −17 ms — AC-R62-04 (the whole window captured after the retry) was NOT met by
`8377a00`. Fix: the computation without +85, an explicit assertion, and the unrounded window times (the in-memory
record keeps the window's first / last capture time and the confirmation time; nothing new is stored persistently).

### 10.4 Acceptance
| ID | Rule |
|---|---|
| AC-R63-01 | latency 20 / 80 / 150 / 250 ms × a confirmation 410 / 500 / 600 ms after the retry (the reviewer's R62 input): when a record is made, every frame of its window was captured at or after retryAt (unrounded); when there are not enough new frames the target keeps waiting and completes once they exist |
| AC-R63-02 | a different position before / after the retry: no pre-retry frame in the new window; the filter's normal lag is reported apart from the sampler's frame choice |
| AC-R63-03 | old frames still in flight at the retry, a short tracking stop after it, the same frame re-delivered: none of them completes a confirmation |
| AC-R63-04 | the six R62 cases still complete; the extra waiting time against `8377a00` is reported |
| AC-R64 | the corrected computation (no +85 ms) with an explicit assertion; REPORT / CURRENT / PR text about "+52 – 68 ms" corrected |

### 10.5 Tests (G1)
New `tests/unit/d08-review4.test.ts` (Before on `8377a00`, After); `d08-review3` (R62, with the R64 correction); the
sampler-related `d08-vcal`, `vcal-r25-r27` (R25e), `d07-review2` (R40A / R44 / R40B), `d08-review1` (R59); e2e: the R62
recovery journey (`d08-review3.spec.ts`) and the normal quick-calibration control (`d08-vcal.spec.ts` A); typecheck /
build. No Full Regression, Virtual Observer, D06 / D07.

### 10.6 Verification results (round 4; `docs/evidence/d08/REPORT.md` §12)
| AC | Before `8377a00` | After (deterministic harness — frames with capture times) |
|---|---|---|
| AC-R63-01 | window start vs the retry at a 410 / 500 / 600 ms confirmation — 20 ms: −17 / +50 / +150; 80 ms: −83 / +17 / +117; 150 ms: −150 / −50 / +50; 250 ms: −250 / −150 / −50 ms (rounded record fields, the reviewer's method) | every window starts at or after the retry (unrounded first capture − retryAt: +16.7 … +150 ms); not enough new frames at the planned time → it waited 33 (80 ms @410), 100 (150 ms @410), 200 / 100 (250 ms @410 / @500) ms and completed — PASS |
| AC-R63-02 | 3 mm before / exact after the retry, 250 ms latency: window −50 ms, recorded 1.47 mm off the new position | window +16.7 ms (no pre-retry frame); recorded 1.19 mm off = the OneEuro3 lag (1.89 mm at the first post-retry frame), not old frames — PASS |
| AC-R63-03 | tracking stop / frozen frames: no confirmation (already protected) | unchanged: no confirmation; then completed with windows +350 / +917 ms — PASS |
| AC-R63-04 | six R62 cases complete; retry → confirmable 400 ms (20 ms latency) | six complete; 400 ms (no extra wait at 20 ms; at higher latency the wait grows by up to the latency − ~50 ms, see 01) — PASS |
| AC-R64 | the corrected computation fails all six R62 cases (−33 / −17 ms) | passes all six (unrounded start 0 / +16.7 ms); the "+52 – 68 ms" statements corrected in §9.5 and REPORT §11.2 — PASS |
Existing test changed: `tests/unit/d08-review3.test.ts` (R64 — the window-start computation and its assertion). Kept:
`lost()`, the rate history, every hold threshold, R59. Time sources: exact for 'captureTime'; for 'presentationTime' /
'callback' the boundary compares the same-clock presentation / callback time (the calibration summary now reports the
source as `timeSource`). Statuses: CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED · CODE_REVIEW_PENDING ·
DEVICE_VALIDATION_PENDING · VISUAL_ACCEPTANCE_PENDING.
