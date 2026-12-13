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
