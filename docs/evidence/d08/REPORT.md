# Directive 08 — Visual Calibration Usability & Robustness — REPORT

Branch `feat/d08-vcal-usability` (base `main` = `42a7cd2`, deployed D07). Spec: `docs/DIRECTIVE_08_SPEC.md` (written and
committed before any fix: `66a4bf2`, amendments `54ecf36`). Before evidence `a20ce64` (unmodified `42a7cd2`: separate
worktree, build served on :4175), fix `36d9ef5`. Draft PR for the Independent Reviewer — **no merge, no deploy** without
the Owner.

## 1. Statuses (reported separately)
| Status | Result |
|---|---|
| CODE_IMPLEMENTED | YES — R50 – R55, the summary export, the UX items (`36d9ef5`) |
| LOCAL_TARGETED_VERIFIED | YES — unit 17 files 292 / 292 (new `d08-vcal` 14 / 14); e2e `d08-vcal` 9 / 9; affected D06-C journeys 11 / 11; D07 R29a / R29c 2 / 2. Chromium (touch, fake camera), **simulated viewer**, local GPU, 1 worker |
| DEVICE_VALIDATION_PENDING | the real front camera (its field of view → the `d̂` the summary reports), the 1.5 s kept sample and looking down on the device, real people's aim error (`AIM_SIGMA_M` 2 mm), the summary download in iOS Safari / the installed PWA |
| VISUAL_ACCEPTANCE_PENDING | a person sees the line straight at each target and completes STEP 4; the app never completes a target by itself. A simulated viewer completing the calibration is **not** a person completing it |
| Not run (G1) | Full Regression, Virtual Observer, unrelated suites, Linux CI |

## 2. Findings and root causes (Before = `42a7cd2`, same spec file)
| ID | Before (reproduced) | Root cause | After |
|---|---|---|---|
| R50 | the person never leaves the centre: left / right show green 「✓ 追蹤穩定」, button enabled, recorded; rejected only after the right target (「左右觀看位置未能確認」) | the hint = head stability only; no movement check | at the left target: `move` 「⬅ 請慢慢向左移大約 8 厘米…（暫時未偵測到足夠嘅向左移動）」, button disabled, a tap records nothing; after 8 s 進階校準 + 匯出摘要; once the person moves: 正在移動 → 追蹤穩定，可以進行視覺確認 → 位置已成功記錄 |
| R51 | tap at the moment of arrival: enabled, `moving`, nothing recorded; looking down during the tap: refused | `disabled = !tracking`; the tap re-reads the gate | at arrival the button is disabled (the recorded message / `moving`) and enabled ≈ 0.3 s later when a sample would be recorded; looking down 450 ms after a stable hold: `held`, recorded with the kept sample (age 301 ms) |
| R52 | 「追蹤中斷咗，請望住手機再試一次。」 + 「✓ 追蹤穩定。…」 together | a refused tap wrote `v.note`, which outlived the recovery | one status line; a refusal is a moment's status cleared once confirmable; 0 contradictory frames in every After journey (page-side log at 50 ms) |
| R53 | B / C / D rejected (12.1 / 10.54; 6.9; 16.4) | §3 — the HFOV scales depth only → height error → opposite left / right expectations | fine tier unchanged; B / D `basic` (labelled), C names the centre; all recover (§4) |
| R54 | titles 「中 / 左 / 右（4/4）」, no per-target feedback, one generic failure line | single solve at the end | 中間（1/3）· 左邊（2/3）· 右邊（3/3） + dots; 「✓ 中間位置已成功記錄（1/3）」; the left's distance on the right card; failure reasons with numbers + the next step |
| R55 | 重試 clears all three | `vcalRetry` → centre | the retry the evidence names (centre / one side / left + right); binding change → full reset; a valid setting stays the default |
| UX | exits 36 px | — | every STEP 4 button ≥ 44 × 44; pattern never covered (0 / 0 / 0); no button across the crease |

## 3. R53 — mechanism and data (unit: production estimator, INDEPENDENT true / app camera)
- `estimateEye`: lateral x = (u − c)·IPD / ipdPx — no focal length; depth z = IPD·f / ipdPx. A wrong HFOV scales the eye
  along the camera axis only. The camera is on the upper panel (`out` = (0, 0.5, 0.866) at 120°) → a HEIGHT error; the
  side targets x = a + k·y (k = ±0.272) move in opposite directions → a left / right differential. `T_LR` (§C12) budgets
  aim + a uniform IPD scale, not an optical-axis scale. A symmetric aim error and an HFOV error are confounded in this
  differential; the centre (k = 0) is insensitive to both.

| Case (669×951, left camera, 120°, eye y 250 z 420) | Before (fine) | After (camera basis) |
|---|---|---|
| A exact | unchanged | unchanged (fine, HIGH) |
| B ±74 (6 mm short both sides) | rejected span 12.0 / 10.53 | basic, d̂ 1.099 (≈ 66.9°); 重新確認左右 exact → fine |
| C centre +7 | rejected centre 7.0 | rejected centre, redo [centre]; 重新確認中間 exact → fine |
| D true HFOV 68°, exact | rejected span; span 160.0 vs 176.3; tracked y 280 / z 472 | basic, d̂ 1.1226 = tan 34° / tan 31°, implied HFOV 68.0°; nothing written to HFOV / depth / IPD |
| control (never moved) | rejected span 160 | rejected span (unit, forced records); in the UI blocked at the left target |
| left 30 mm off / right 30 mm off | rejected span | rejected, redo [left] / [right] |

Through the UI (e2e, the same chain + filter): Before B 12.1 / 10.54, C 6.9, D 16.4 — the reviewer's numbers; After B
basic d̂ 1.100, C centre 6.8, D basic d̂ 1.123 / 68.0°.

Sensitivity (`unit-after.json` → `sensitivity`): a perfect person passes the fine tier only for a true HFOV of about
59 – 65° (62 ± 3); 68 / 71 / 74 / 78° → basic, 82° → rejected (d̂ 1.45 > 1.40); 52 / 56° → basic. True IPD 55 – 71,
lens inset ±4 mm, lens-to-crease ±6 mm, eye height 200 / 300, distance 350 / 550 → fine. Aim: 2 – 4 mm short /
overshoot → fine, 6 – 12 mm → basic; the same direction on all three → fine (applied); centre only +6 / +8 → centre.

- `AIM_SIGMA_M` 2 mm: no human measurement exists (an assumption since D06-C). 2 mm bends the far line ≈ 0.27 mm at the
  star (≈ 1.6 px on the upper display, ≈ 2 arcmin at 0.5 m) — at the limit of perception; 6 mm short (case B) is a
  plausible casual stop. Kept unchanged for the fine tier; the summary now carries the per-target residuals so device
  data can answer it (未確認).
- Not done: HFOV not changed (62°); no fine threshold changed; no target derived from tracking (targets and straight
  positions come from the display geometry only).
- Protections with the camera basis: AC-R25a / b patterns rejected; AC-R25d matrix (sides × hinge 100 / 120 / 140 ×
  y 200 – 300 × z 350 – 550): 162 correct cases fine, the six wrong patterns never accepted and never basic; R19 / R25 /
  R26 / R27 unit files unchanged and passing; the D06-C R26 / R27 journeys pass.

## 4. The basic tier (spec §2.4 / §2.5)
- Only when the fine rule fails and a depth scale d̂ ∈ [0.80, 1.40] (HFOV ≈ 51° – 80° around 62°; assumption) makes left
  and right agree; the offset it implies must pass B_MAX, significance and the held-out centre (k = 0, independent of
  the depth model). Only the lateral offset can be written; IPD / HFOV / depth never.
- Offered, not applied: first use → 使用基本校準 (primary) / 重新確認左右 / 由頭再做; a valid stored setting → 保留原有設定
  (primary) / 改用基本校準 / 重新確認左右 (e2e: kept, Home 「● 已校準 · 頭部追蹤可用」, offset unchanged).
- Accepted: profile `calibrationLevel: 'basic'`; done 「校準完成（基本）」, 「校準可信程度：基本」, 「多視點確認：基本（中間已驗證；
  左右只喺鏡頭模型假設下一致）」; Home 「● 已校準（基本）· 頭部追蹤可用」. Never HIGH. A fine run or the advanced axis step clears it.

## 5. Diagnostics — 匯出校準摘要 (result screen; STEP 4 after 8 s stuck)
Allow-list JSON (`calibrationSummary`): build, time, stage, camera role, per target attempts / refusal counts / hold /
kept-sample age / movement ratio, every solve of the run, the current solve (residuals, tolerances, d̂, implied HFOV,
retry targets), tracking rates, parameters, resets. Unit: a payload stuffed with deviceId, landmarks, an image, eye
arrays → none of it passes. e2e: the downloaded file (`e2e-after/r53-D-summary.json`) contains no deviceId value, no
landmark / image / eye / tracked key.

## 6. Existing tests changed (disclosed)
- `d06c-calibration.spec.ts` R25f (1): the person stopping 5 mm from the centre was recorded and rejected on the review
  screen; now STEP 4 stops at the left target (button disabled, status `move`, only the centre recorded, the stored
  record untouched) → assertions changed accordingly; (2) rapid taps go to the button's place without waiting for it
  (it is disabled) — same assertions (nothing recorded).
- `d07-consumer.spec.ts` R29c: its rejection came from the same "barely moving" pattern (±70 mm); now from a person who
  stops 30 mm short on the left (still `rejected`, the record checks unchanged).

## 7. Known limitations (未確認 on the device)
- Looking down AND holding still ≥ ~0.4 s before the tap: the looked-down position becomes the latest stable sample
  (the 1.5 s keep covers taps during the head movement). On the device: 未確認.
- `KEEP_MS` 1.5 s, `MOVE_MIN` 0.25, `STUCK_MS` 8 s, `DEPTH_MODEL_RANGE` 0.80 – 1.40 are design assumptions.
- The basic tier cannot tell a symmetric aim error (6 – 12 mm) from a camera-model error — that is why it is labelled
  basic; the offset it writes is still validated by the centre.
- The retry target is the evidence's best guess: a depth-model error combined with an aim error can name the wrong one
  (e.g. HFOV 68° + centre +7 mm names the right); the same failure again makes 由頭再做 the main action.
- R52 Before reproduction uses a DOM click at the moment the button is re-enabled (the reviewer's race).
- The summary download on iOS Safari / the installed PWA: 未確認.

## 8. Evidence
`unit-before.json` / `unit-after.json` (+ logs) · `e2e-before/` · `e2e-after/` (screenshots, `results.json`,
`r53-D-summary.json`, **failure → recovery video `r53-C-failure-recovery.webm`**) · `regression/` (re-run outputs of the
D06-C / D07 unit evidence files, kept here so the tracked originals are untouched) · `regression-e2e/` (D06-C / D07
journey logs + JSON; their screenshots / video not committed) · `build-before.log` / `build-after.log`.

## 9. Independent Review Round 1 (PR #30 HEAD `96506dd`, REQUEST CHANGES) — R56 – R60, A, B, R53 supplement
SDD first: `DIRECTIVE_08_SPEC.md` §7 (`263cf96`) → Before reproduction on `96506dd` (`c5b94e2`; unit through the
PRODUCTION SetupController + SightSampler + OneEuro3 1.2 / 0.04 + solve in node — `tests/unit/helpers/vcal-harness.ts`,
labelled seams; e2e on the `96506dd` build) → fix → After. Evidence: `docs/evidence/d08/review1/`. Simulated viewer only:
DEVICE_VALIDATION_PENDING, VISUAL_ACCEPTANCE_PENDING. Not merged, not deployed.

### 9.1 Results
| Item | Before `96506dd` | After |
|---|---|---|
| R56 timeline (right, 25 mm, 15 mm closer) | 250 / 450 ms: y 247.5 (kept) ✓; 700 / 900 / 1200 / 1500 / 1600 / 2000 ms: the looked-down eye y 225, residual 6.8 mm → **rejected centre** | 250 / 450 ms: kept sample, y 247.5, age 50 / 250 ms ✓; 700 – 2000 ms: status 「⚠ 頭部位置喺確認前向下移咗…」, nothing recorded; looking back and tapping the picture → y 250, residual 0, fine |
| R56 drops × sides (30 runs) | worst residual 2.7 / 5.4 / 6.8 / 8.2 / 9.5 mm (10 – 35 mm); 6 rejected | worst 2.7 mm (the 10 mm drop: 2.7 mm < 2σ, recorded as is); 30 / 30 fine |
| R56 sideways re-adjust | corrected hold ✓; a tap during a fast correction records the old position | corrected hold ✓ (−0.1 mm); fast correction tapped at 330 ms → nothing (`moving`); slow drift (stability rule treats it as still) → within 2σ |
| R56 stage tap | — | the picture confirms; the sample is locked at pointerdown (a look-down before lifting changes nothing); drag / long press → nothing (unit + e2e) |
| R57 reviewer case | 「差 3.4 毫米（容許 5 毫米）…只需要重新確認中間」, the centre retry fails again | 「左右計出嚟嘅修正會令中間由 0.0 毫米變成 3.4 毫米（最多只可以差多 2 毫米）；中間本身同現有設定一致。右邊同其餘兩個位置唔一致…只需要「重新確認右邊」」 → recovered (e2e: right 7 mm short → 重新確認右邊 → 校準完成) |
| R57 cases | — | centre +7 → centre; left / right 8 mm → that side; look-down left / right → that side; same direction ±5 → not identifiable → 重新確認左右 + 揀位置重做; opposite 3 → fine, 6 → basic |
| R58 使用基本校準 | stream / epoch / stopped camera → **written** (Home 已校準（基本） after reload) | stream / epoch / camera / geometry / stopped → reset to the centre target, nothing written (memory, localStorage, reload: 未校準); normal → written |
| R59 frozen frames | still confirmable at 1750 ms, reported age 1490 | confirmable at 1499 / 1500 ms (age 1499 / 1500), not at 1501 / 1750 / 1800 |
| R60 repeat | text names 只需要重新確認中間, no such button | one plan: text actions ⊆ buttons; repeat → 由頭再做 main; nothing confirmable during 「✓ …位置已成功記錄」 |
| A | 「✓ 追蹤穩定」 green `rgb(141,255,106)` | 「◉ 追蹤穩定」 cyan `rgb(53,224,255)`; ✓ only for a recorded target / the cross-check |
| B | lost state: no summary; after 取消: nothing in 設定 | 匯出摘要 in every STEP 4 state; summary stored at every end of a run (`spatial-hologram.visual-calibration-summary`, allow-list); 設定 → 匯出校準摘要 after 取消 + reload; no deviceId / landmark / eye position |

Sample age per confirmation (every record now keeps `source`, `sampleAgeMs`, `captureToArrivalMs`; `keptAgeMs` for the
kept source): R56 250 / 450 ms → kept 50 / 250 ms; live confirmations 8 – 26 ms capture → arrival, 17 ms arrival →
confirmation (unit) — `unit-after.json` R56_timeline / `e2e-after/results.json`.

### 9.2 R53 supplement (data; no threshold, HFOV, IPD or `DEPTH_MODEL_RANGE` change)
Largest symmetric short move still offered basic (1 mm steps, eye 250 / 420): 90° none · 95° none · 100° 6 · 105° 9 ·
110° 12 · 115° 15 · 120° 18 · 125° 21 · 130° 24 · 135° 26 · 140° 27 mm (overshoot: 105° 8 … 140° 24 mm); the fine tier
accepts ≤ 5 mm at every hinge. So "162 controls passed" (§3) covers those six wrong patterns × 27 geometries only — at
120° a person 18 mm short on both sides is still offered basic. What a basic result leaves in the show: with a true
HFOV of 68° the tracked eye is 60 mm off (30 mm high, 52 mm far; direction from the stage ≤ 1.1°, distance +12.4 %)
because nothing but the lateral offset is written; a symmetric aim error with a correct camera model leaves 0 mm. The
implied HFOV is a CONDITIONAL equivalent field of view (only if the camera model is the cause), never a measured HFOV;
the screen now says so.

### 9.3 Changed existing tests (round 1)
`tests/e2e/d08-vcal.spec.ts`: the R52 contradiction detector also matches ◉ / 追蹤穩定 (A: the stable status lost its
✓); R53-C now reads the real guard 「中間仍然差 X 毫米（上限 5 毫米）」; R53-D reads the conditional-HFOV wording. New:
`tests/unit/d08-review1.test.ts` (17), `tests/e2e/d08-review1.spec.ts` (5), `tests/unit/helpers/vcal-harness.ts`.
Runs: unit 6 files 83 / 83 (d08-vcal, d08-review1, vcal-review, vcal-r25-r27, d07-review2, d07-remediation); e2e
d08-review1 5 / 5, D08 controls (`d08-vcal.spec.ts`) 9 / 9, D06-C controls R20 / R21 / AC-VC-8 3 / 3. Before:
unit 15 passed / 2 skipped (After-only), e2e 4 passed / 1 skipped (stage tap). No Full Regression, no Virtual Observer.

### 9.4 Limits (未確認)
- The look-down rule uses the tracked head: a downward (≥ 5 mm), mainly vertical, material (> 4 mm of residual) move to
  a new still head after an eligible one is treated as looking down. A person who deliberately lowers the head to align
  is asked to re-align; a look-down of ≤ 14 mm on a side target (≤ 4 mm residual) is recorded as is (within 2σ).
- A tap during a slow drift the unchanged stability rule calls still records the current window (within 2σ).
- The stage tap needs a real finger test on the device (accidental touches, the fold, Safari gestures): 未確認.

## 10. Independent Review Round 2 (PR #30 HEAD `d433c19`, REQUEST CHANGES) — R61 slow look-down reference drift
SDD §8 first (`610c24e`, root cause verified with a probe of the production `SightHolds` before writing it) → Before on
`d433c19` (`e1dfaeb`) → fix → After. Evidence: `docs/evidence/d08/review2/`. Simulated viewer only.

### 10.1 Root cause (verified)
A slow look-down (21 – 33 mm/s) changes the alignment residual by only 1.5 – 2.7 mm per 300 ms, so the UNCHANGED
stability rule keeps the takes still; each time the window mean leaves the hold's 5 mm height tolerance a new hold
starts and was compared with the PREVIOUS hold (Δresidual ≈ 1.5 mm) and promoted to the reference: 250 → 244.2 →
238.5 → 232.7 → 227.4 mm (`root-cause-probe-d433c19.json`). Fix (`SightHolds`): a trusted anchor separate from the
candidate holds; holds AND the sample a confirmation would record are measured against the anchor with the cumulative
displacement; a downward-vertical move never moves the anchor.

### 10.2 The reviewer's inputs (vcalRig defaults; right; 25 mm lower, 15 mm closer; tap 1200 ms after the start)
Stage path (pointerdown → 85 ms → pointerup) and button path (pointerdown → 85 ms → click) give identical results.
| Duration | Before: reference · status at the tap · recorded y · alignment error · result | After: reference · status · recorded · result |
|---|---|---|
| 250 ms | 250 · realign · — · — · not recorded | 250 · realign · — · not recorded |
| 500 ms | 250 · realign · — · — · not recorded | 250 · realign · — · not recorded |
| 750 ms | 227.4 · stable ✓ · 225.26 · **6.73 mm** · rejected centre | 250 · realign · — · not recorded |
| 900 ms | 227.4 · stable ✓ · 226.43 · **6.41 mm** · rejected centre | 250 · realign · — · not recorded |
| 1200 ms | 234.0 · stable ✓ · 231.21 · **5.11 mm** · unchanged (HIGH) | 250 · realign · — · not recorded |
Alignment error = |record.filtered.x − record.truthX| × 1000 (the raw alignment, §8.3). Both sides (centre normal):
Before 750 / 900 ms basic (L/R −13.4 / −12.8 mm), 1200 ms unchanged with the right 5.01 mm off; After both first taps
refused → re-aligned → 0 mm → unchanged. The trajectories (reference, current hold, status every 100 ms) are in
`unit-before.json` / `unit-after.json` → `A`.

### 10.3 Matrix and false refusals
168 runs (drops 10 / 20 / 25 / 35 mm × 250 – 2000 ms × left / right / both × a tap during / after the drop): Before 47
record > 4 mm (14 basic, 21 rejected); After 0 (worst 3.39 mm), all fine. After: a tap after a ≥ 20 mm drop is refused
(84 / 84) and the person re-aligns; a tap during the drop uses the anchor's sample; a 10 mm drop (2.7 mm at a side
target, < 2σ) is recorded as is. No over-blocking: lower eye height 220 mm, sideways re-alignment from 4 / 6 / 8 mm,
look-down then back, along the aiming plane — all complete with 0 refusals; 16 noisy sessions (0.25 px landmark noise,
natural sway ±3 mm vertical / ±1.5 mm lateral): 0 false refusals (0 / 48 confirmations), 16 / 16 complete. Not
separable by the tracker (asked to re-align): a deliberate downward move at the same sideways position after an
anchor; re-aligning along the sight plane at the lower height is eligible again.

### 10.4 UI (e2e, Chromium, fake camera, simulated viewer)
Slow 900 ms look-down: Before — still confirmable at 1200 ms, the picture tap records the right 6.74 mm off; After —
「⚠ 頭部位置喺確認前向下移咗…請望返畫面重新對準」, nothing recorded → back → 「◉ 追蹤穩定：保持望住條線，輕觸畫面確認。」 →
the picture tap → 校準完成, all records ≤ 4 mm (`e2e-after/r61-slow-look-down-recovery.webm`). New prompts:
「望住條光線，直到佢變成一直線。」 + the status line; 「已經係直線」 is a plain fallback; a recorded target shows a green card
frame with 「✓ …位置已成功記錄（n/3）」 (`e2e-after/r61-prompts-*.png`).

### 10.5 Runs, changes, limits
Unit: Before 29 / 29 (`d08-review2`, 29.8 s); After 75 / 75 (`d08-review2` 29, `d08-review1` 17, `d08-vcal` 14,
`d07-review2` 15; 32.1 s). e2e: Before 2 / 2 (18.6 s, :4177 build of `d433c19`); After 2 / 2 (21.3 s); controls
`d08-review1.spec.ts` 5 / 5 (43.0 s: R56 look-down + stage tap, R57, R58, A + B). No existing acceptance rule or test
assertion was changed; the harness gained optional landmark noise and sway (defaults unchanged). No Full Regression,
no Virtual Observer, no D06 / D07 journeys. Limits (未確認 on the device): the anchor rule uses the tracked head — a
person who deliberately lowers the head without moving sideways is asked to re-align; a look-down ≤ 14 mm at a side
target (≤ 4 mm) is recorded as is; the stage tap needs a real finger test (accidental touches, the fold, Safari).

## 11. Independent Review Round 3 (PR #30 HEAD `d2441d9`, REQUEST CHANGES — limited) — R62
SDD §9 first (`2b71127`; root cause verified with a probe of the production `SightHolds`) → Before on `d2441d9`
(`4783d89`) → fix → After. Evidence `docs/evidence/d08/review3/`. Simulated viewer only.

### 11.1 Root cause (verified)
The first still head becomes the trusted anchor (R61) even when it is not aligned yet. Right, first stop 6 mm short
(anchor x 73.75, residual −6.25 mm), then the person lowers to y 225 ON the sight plane (x 73.2, residual 0): relative
to the anchor the move is downward, vertical and material (6.25 mm) → suspect → `realign` for good (a downward move never
moves the anchor); `realign` was outside the 8 s stuck timer and the only retry restarted all three targets.

### 11.2 The six cases (left / right × 4 / 6 / 8 mm first stop → y 225 on the plane, 9.6 s)
| Case | Before `d2441d9` (anchor residual → state at 9.6 s) | After (recovery) | `d433c19` (comparison) |
|---|---|---|---|
| left 4 / 6 / 8 | 4.4 / 6.4 / 8.4 mm → realign, filtered on the plane (0 mm), 1 record kept, no way on | 【重新對準呢個位置】 → fresh sample → picture tap → done; recorded at y 225, 0 mm | 4 / 6 complete, 8 refused |
| right 4 / 6 / 8 | 4.3 / 6.3 / 8.3 mm → same, 2 records | same, done | 4 / 6 complete, 8 refused |
Extra taps for the recovery: 1 (then the normal confirmation). **Corrected in round 4 (R64):** the earlier statement
"the recorded window starts 52 – 68 ms after the retry (only fresh frames)" was wrong — the computation added the 85 ms
between pointerdown and pointerup; the window really started 33 / 17 ms BEFORE the retry (frames captured before it,
arriving after it), so AC-R62-04 was not met on `8377a00`; fixed by R63 (§12). The reviewer's controls (directly to the low aligned position; sideways 74 → 80; back to 80 / 250)
complete Before and After.

### 11.3 Retry of the current target (R62c)
`vcalRetryTarget()` (【重新對準呢個位置】 in `realign`, 「重試呢個位置」 in every STEP 4 target): the one binding rule first;
then only the current target's anchor, holds, kept sample, locked tap, entry and hold window start again; the other
targets stay. Kept: left 1 / right 2 records, content and binding byte-identical; 3 immediate picture + button taps
record nothing; a stream / epoch / geometry change during the retry resets to the centre, a camera change to STEP 2, an
invalid binding at the retry itself resets. 「由頭再做」 (the old sight 「重試」, all three targets) stays a separate exit.
`realign` now also counts for the 8 s stuck timer (then 進階校準 / 匯出摘要).

### 11.4 Runs, changes, limits
Unit: Before 8 passed / 1 skipped (After-only) (`d08-review3`, 3.3 s); After 55 / 55 (`d08-review3` 9, `d08-review2`
29 — R61 5 × 2 still refused, normal cases complete, `d08-review1` 17 — R58 / R59 / binding; 31.4 s); typecheck + build
ok. e2e: Before 2 / 2 (23.9 s, :4178 build of `d2441d9`); After 2 / 2 (18.6 s: the AC-08 journey with video, the exits
check: six exits 50 – 98 × 44 px, picture not covered, no crease crossing); R61 slow look-down control 2 / 2 (21.3 s).
No existing test or acceptance assertion was changed (the harness status type gained `progress` / `stuck`). Limits
(未確認 on the device): the recovery trusts the person's statement 「已經調整好坐姿」 — a person who looks down at the
button, presses 【重新對準呢個位置】 and then taps the picture while still looking down would record that position (two
deliberate actions after a clear message); the six-button exit row fits the iPhone Duo inner width (626 / 669 px), not
narrow phones; the real stage-tap ergonomics.

## 12. Independent Review Round 4 (PR #30 HEAD `8377a00`, ACCEPT WITH CONDITIONS) — R63, R64
SDD §10 first (`794f1e4`) → Before on `8377a00` (`506a27e`) → fix → After. Evidence `docs/evidence/d08/review4/`.
Deterministic harness (production SetupController / SightSampler / SightHolds / OneEuro3; frames carry their capture
time, source 'captureTime', and arrive `latencyMs` later) — simulated, not a device.

### 12.1 R63 — verified and fixed
`SightSampler.restart(now)` set only the arrival boundary, so frames captured before a retry but arriving after it
entered the hold window. Fix: `restart(now)` also sets a frame-time boundary; `take()` and `progress()` use the same
rule — a sample counts only when it arrived after the (re)start AND its frame time is at or after it. The rate history,
`lost()`, `FRESH_MS`, 400 ms / 300 ms / 4 frames / 4 mm and R59 are unchanged; no fixed wait was added.
| Latency | confirm at +410 / +500 / +600 ms — Before: window start (ms vs retryAt) | After: window start (unrounded) · extra wait |
|---|---|---|
| 20 ms | −17 / +50 / +150 | +16.7 / +50 / +150 · 0 / 0 / 0 |
| 80 ms | −83 / +17 / +117 | +16.7 / +16.7 / +116.7 · 33 / 0 / 0 ms |
| 150 ms | −150 / −50 / +50 | +16.7 / +16.7 / +50 · 100 / 0 / 0 ms |
| 250 ms | −250 / −150 / −50 | +16.7 / +16.7 / +16.7 · 200 / 100 / 0 ms |
Raw times per run (retryAt, pointerdown, pointerup, the window's first / newest capture, the newest arrival, frames) are in
`unit-after.json` → `R63_01` (example, 250 ms @ +410: retryAt 24416.667, first capture 24433.333, newest arrival
25026.667, pointerdown 25026.667, pointerup 25111.667, 11 frames). A position 3 mm off before / exact after the retry
(250 ms): Before window −50 ms, recorded 1.47 mm off; After window +16.7 ms, 1.19 mm = the OneEuro3 lag (1.89 mm at the
first post-retry frame) — no pre-retry frame. A tracking stop or frozen frames after the retry never complete a
confirmation (Before and After). The six R62 cases still complete; at 20 ms latency the retry → confirmable time stays
400 ms (no extra wait), at 80 – 250 ms latency the wait grows by up to the latency − ~50 ms.
Time sources: the boundary is exact for rVFC 'captureTime'; for 'presentationTime' / 'callback' (no capture time from
the browser) it compares the same-clock presentation / callback time — frames captured up to one pipeline delay before
the retry remain possible there; the calibration summary reports `timeSource`.

### 12.2 R64 — the R62 evidence computation
The R62 test added the 85 ms between pointerdown and pointerup (`sampleAgeMs` counts from pointerdown). Corrected and
asserted: on `8377a00` all six R62 cases fail (window −33 / −17 ms — "+52 – 68 ms" in §11.2 and SDD §9.5 is corrected
there); after R63 all six pass (unrounded start 0 / +16.7 ms).

### 12.3 Runs and changes
Unit Before: `d08-review4` 7 / 7 (7.6 s; the defect asserted), corrected `d08-review3` 6 failed / 3 passed (the R64
reproduction). Unit After: 101 / 101 in 30.4 s (`d08-review4` 7, `d08-review3` 9, `d08-review2` 29, `d08-review1` 17,
`d08-vcal` 14, `vcal-r25-r27` (R25e …), `d07-review2` (R40A / R44 / R40B)); typecheck + build ok. e2e: the R62 recovery
journey 1 / 1 (13.6 s) and the normal quick calibration (A) 1 / 1 (9.0 s). Existing test changed: `d08-review3.test.ts`
(R64, the computation and its assertion). No Full Regression, Virtual Observer, D06 / D07. Still to confirm on the
device: which time source iOS Safari gives (captureTime or the fallbacks) and the real camera latency.

## 13. Prototype deployment (Owner approval after Independent Review Round 5: ACCEPTED — approved HEAD `d62f115`)
Evidence: `docs/evidence/live/d08-deploy-db544eb/`, `docs/evidence/live/live-verification-db544eb.txt`. No engineering
change, no tuning, no Full Regression / Virtual Observer / D06 – D08 batch re-run (G1).

### 13.1 Before the merge
- PR #30 head = `d62f115312184067186ef443a64216551a3d6ae3` (the approved SHA). main `984d3d7` had no commit outside
  the branch, so the merge tree equals the approved tree (checked after the merge: `git diff d62f115 db544eb` empty).
- Product diff vs main: 8 files, all reviewed D08 work (setup-controller, visual-calibration, setup-ui, setup.css,
  consumer-ui, consumer.css (§2.6 44 px), dom.ts (summary download), calibration.ts (`calibrationLevel`, R58)). No
  unreviewed product change, no conflict. main has no branch protection and no rulesets (no required checks to bypass).
- Live baseline saved before the merge: `42a7cd2`, build-info / service worker `b135b2ac937d`, 27 precache entries;
  its service worker installed in a persistent profile with a returning user's state (Phase A 4 / 4).

### 13.2 Merge and deploy
The PR title still said "Draft for independent review" → corrected to "(R50 – R64)"; Draft → Ready;
`gh pr merge 30 --merge --match-head-commit d62f115…` → `db544ebf723306c861ce84e603d1ffc52c89bcda` (23:44:29 UTC).
CI & Deploy run 49180555351 (push to main; per the workflow: build with type-check, no test re-run): check ✓ 17 s,
deploy ✓ 24 s, verify-live ✓ 1 min 58 s — 23:44:33 → 23:47:21 UTC; waited with `gh run watch --exit-status`.

### 13.3 Live verification (https://penny323mo.github.io/spatial-hologram-webapp/)
| Check | Result |
|---|---|
| Versions | live SHA `db544eb` (page + build-info), build-info / service worker `6c61e1569d09`, built 23:44:48 UTC |
| Same product code as reviewed | independent 30 / 30 against a local build of the same tree: 23 precache files byte-identical, 4 identical after normalising build SHA / time / chunk names (`./`, `index.html`, main chunk, virtual-observer chunk) |
| verify-live (CI) | 38 / 38 |
| PWA upgrade, real origin, real UI (Phase B) | 16 / 16 — first open still `42a7cd2`; the navigation lets the browser find the new worker → toast 「有新版本可以用。」 → tap 「重新載入」 → `db544eb`; worker `6c61e1569d09`; exactly one cache; no stale asset; calibration (device, hinge, crease, side, setup) and camera profile kept (`calibrationLevel` null = full); preferences kept; stored record version 3, 3 records, no deviceId / raw eye data; Home 「● 已校準 · 頭部追蹤可用」; Home → 選場景 (1/3) → 選角色 (2/3) → 設定 (3/3) → 開始展示 → LIVE CAMERA verified with the stored profile, frames processed; offline reload boots `db544eb` |
| Show (Phase C, same profile) | 6 / 6 — Chromium's fake camera reports a new deviceId on every page load, so the second session asks once 「係同一個鏡頭」 (D07 R39 `probable`; D08 changed none of this code) → one tap → verified → 繼續展示 → the show (LIVE CAMERA, frames processed). The first two Phase C runs stopped there waiting for 繼續展示 (60 s); the screen + code showed the reason; the script then took the real UI step |
| D08 journeys on the live URL (6 / 6, 1.3 min) | SIMULATED viewer + Chromium fake camera, real taps (reviewed specs with `D08_BASE` = live): quick calibration → 校準完成; R62 right target: records centre / left (✓✓●, 2/3) kept through realign → 重新對準呢個位置 → done, right recorded at 225.1 mm, 0.03 mm, 1 extra tap; slow look-down refused at 1200 ms 「⚠ 觀看高度改變咗（可能係低頭搵掣）…」 (已經係直線 disabled) → back → done; prompt 「◉ 追蹤穩定：保持望住條線，輕觸畫面確認。」 at each target; neutral status (class `ready`, no ✓); 匯出摘要 while tracking is lost; 設定 → 匯出校準摘要 (summary without deviceId, with `timeSource`); 重試呢個位置 / 由頭再做 / 匯出摘要 / 用估算值繼續 / 取消 at each target |
| Errors | Phase A / B / C: 0 page errors, 0 failed requests, 0 HTTP errors. Journey traces: 0 page errors, 0 console errors; 2 requests were still in flight when a test closed its context (status −1, no failure text — a service-worker precache download of `icon-512.png`, a page request of `seed-san.jpg`, started 1.09 / 1.20 s before the end of their traces); both URLs return 200 elsewhere in the run and are byte-identical in the independent check — not load failures |

Screenshots: STEP 4 normal `e2e/review2/r61-prompts-prompt-right.png`, look-down refused
`e2e/review2/r61-slow-look-down-slow-look-down-1200ms.png`, local recovery `e2e/review3/r62-realign-here-realign.png` →
`…-realigned-confirmable.png`, done `e2e/review3/r62-realign-here-done.png` / `e2e/vcal/a-success-done.png`, upgrade
`B-update-toast.png`, `B-new-home.png`, builder `B-builder-*.png`, show `C-camera-confirm.png`, `C-show.png`.

### 13.4 Not verified (needs the Owner's device)
The real front-camera HFOV and latency, which frame-time source iOS gives (the summary reports `timeSource`), a person
completing STEP 4, whether iOS keeps the camera's deviceId between launches (if not, the app asks 「係同一個鏡頭」 once),
the summary download inside the iOS home-screen app. A simulated viewer's calibration is not a person's; nothing here
says the 3D effect meets its goal.

### 13.5 For the Owner
Update on the phone: online, open the app → within a few seconds 「有新版本可以用。」 appears (20 s) → tap 「重新載入」.
If it does not appear: close the app fully (swipe it away in the app switcher), open it again. The new version has
「匯出校準摘要」 under 設定 → 資料. The stored calibration stays; to try the new quick calibration: 設定 → 重新校準.
Export the summary: after a calibration run (finished, failed or cancelled) 設定 → 資料 → 「匯出校準摘要」, or 「匯出摘要」
in the STEP 4 button row → `spatial-calibration-summary-<time>.json` is saved on the phone only (nothing is uploaded);
before any run on this version: 「未有校準記錄可以匯出。」. Where iOS puts the file (檔案 → 下載項目) is 未確認 on the device.

### 13.6 Statuses
CODE_REVIEW_ACCEPTED (R50 – R64) · PROTOTYPE_DEPLOYMENT_APPROVED · DEPLOYED (`db544eb`) · LIVE_VERIFIED (Chromium,
simulated viewer) · DEVICE_VALIDATION_PENDING · VISUAL_ACCEPTANCE_PENDING · GATE-R7_PENDING.
