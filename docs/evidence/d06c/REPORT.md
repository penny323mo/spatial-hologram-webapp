# D06-C — Interactive Visual Calibration: report (2026-12-12)

Spec: `docs/DIRECTIVE_06_SPEC.md` §C1–§C10 (written before the product change, `881989c`; results §C9–§C10).
Branch `feat/d06-visual-calibration`. G1 targeted tests only. Owner visual acceptance on the device: **pending** —
the numbers below are engineering evidence, not a substitute for it.

## 1. Research basis
* Ponto et al., *Perceptual Calibration for Immersive Display Environments* (TVCG 2013) — read. Used: one alignment
  cannot separate coupled parameters; a second (motion / viewpoint) judgement is needed; a fit quality gate.
* CHI 2017 *Interactive Visual Calibration of Volumetric Head-Tracked 3D Displays* — **full text not accessible**
  (ACM and thesis PDF both returned 403). Only the abstract was read; used only as the principle "features at
  different depths line up along one line of sight". No numbers from it are relied on.

## 2. Identifiability (`identifiability.json`, `tests/unit/calibration-identifiability.test.ts`)
11 reference errors × 6 patterns × 7 viewpoints, rule "visible ≥ 0.1°". Summary in spec §C9. Key results:
* single-view visible: hinge angle, screen scale, camera offset, HFOV, IPD / distance scale, lateral gain / offset;
* **multi-view only**: crease position (3 px), **mirror flip (0.064° at the centre, 41° at the sides)**;
* **confounded** (cannot be separated by eye): camera inset ⇄ lateral eye correction (identical); hinge angle ⇄
  camera distance from the fold; camera side swap ⇄ ≈ 99 mm of lateral offset.

## 3. New normal-mode flow (快速視覺校準)
STEP 1 自然觀看位置 → STEP 2 直線對齊 (3 rounds A/B/C, spacing 6 / 3 / 1.5 mm, then ◀ ▶ 復原 自動 確認) → STEP 3 虛擬地面
(平坦 / 摺位凸起 / 摺位凹陷 / 左右唔同 / 睇唔出; bulge / dip move the hinge ±3° per answer, bounded ±9°) → STEP 4 多視點確認
(left, right) → 校準完成 (confidence 高 / 中 / 估算) → Home. Advanced mode (進階校準, also in 設定) keeps the full axis
test, direction check, fold alignment and plane steps.

STEP 4 target (spec §C6, §C10): a gun-sight line across the crease (ring on the lower glass → star 100 mm behind),
**drawn for a fixed side viewpoint, not for the tracked eye**, so the target is independent of the tracker. It looks
straight only from that viewpoint's plane (verified distance-independent: x = −80.000 mm at z 0.36 / 0.42 / 0.50 m).
Two alignments solve the distance scale (IPD assumption) and the lateral camera offset together. Two earlier designs
were rejected by the tests: circular (drawn for the tracked eye) and too insensitive (ring on the crease).
Recorded per alignment: eye pixel midpoint + pixel IPD (no image, no landmark set), filtered eye, the geometric
target, the implied true x, the residual; plus scale / offset / RMS before and after.

## 4. Measured results
| Check | Result |
|---|---|
| Unit, plane solver, real estimator (IPD ±6 mm, camera +5 mm, both) | 3-D eye error 41–48 mm → **0.00 mm** at centre, ±100 mm, low |
| Unit, lateral gain / offset faults | display error 0.12–0.36° → 0.000° centre and ±100 mm; ±2 mm aim error → 0.03° |
| In app, real UI taps, viewer IPD 69 mm vs assumed 63 + camera 5 mm off | 3-D eye error **42.6 / 43.4 / 45.4 mm → 0.99 / 0.92 / 0.86 mm** (x −80 / 0 / +80 mm); IPD recovered 69.1 mm |
| AC-VC-6 centre-better-side-worse fix | rejected |
| AC-VC-7 worse result vs stored | kept the stored one |
| AC-VC-8 mirrored tracking | detected (reversed motion) → advanced steps, stored as `failed`, never complete |
| AC-VC-8 tracking lost at the tap / camera switch | nothing recorded / record becomes stale |
| AC-VC-10 calibration pictures vs UI | 0 overlaps in STEP 2, 3, 4 (pattern points on stage asserted non-empty); bar never across the crease |

## 5. Old vs new (same simulated viewer, real taps; `flow-metrics.json`)
| | Old (advanced) | New (normal) |
|---|---|---|
| Head movements required | **11** | **2** |
| Taps | 12 | 24 (12 of them are the A / B / C comparison taps of STEP 2) |
| Time | 16 s / 10 s with a simulated viewer — not a human figure; on a real user the old flow's 11 moves dominate | |
Taps went up because the visual comparison is tap-based; head movements, the part users found tiring, went down.

## 6. Still not confirmed automatically
IPD vs HFOV (both scale distance; the solve calibrates their product) · camera distance from the fold (confounded with
the hinge angle — profile value kept) · camera inset vs lateral correction (only their sum) · crease position below
3 px (multi-view only; the crease step stays) · vertical tracking gain (not measured by the left / right sight) ·
hinge angle from STEP 3 answers only (a human judgement, bounded).

## 7. Evidence
`new-1…5-*.jpg` (each step), `mirror-mirror-advanced.jpg`, `first-use-quick-calibration.mp4` (welcome → home, 12.8 s
with the simulated viewer; controlled sensor input: fake camera + landmark stub, labelled). Screenshots are the flat
screen, not the viewer's perspective: the STEP 4 line looks bent in them because it is drawn for the side viewpoint.

## 8. Review findings fixed before this report
* STEP 1 / 2 showed the meadow and character instead of the calibration picture (an early UI refresh switched it off);
  the old overlap check had passed vacuously — now asserts the pattern is on stage.
* STEP 3's contact shadow was invisible on black — lit floor patch added.
* No sub-progress inside step 3/3 — now (1/4 … 4/4).

---

## 9. Independent review R18 – R24 (spec §C11) — Before / After

Before = the reviewed head `5a0ff6b` (unmodified build, `D06_BEFORE=1`, `before-repro.json`; R19 / R22 through a
replica of its `vcalFinish`, `review-r19-r22.json`). After = the fixed build (`after-c11.json`, `review-r19-r22.json`).
All numbers are simulated-viewer measurements (local GPU, Chromium); device and Owner acceptance are still pending.

| ID | Before (5a0ff6b) | After |
|---|---|---|
| R18 | fresh user: candidates [−6,0,6] / [−3,0,3] / [−1.5,0,1.5] → `xCorrectionMm` [0,0,0] every round, camera x −49.467 mm every candidate, ◀ ▶ → 0 | `xCorrectionMm` = the candidate exactly, camera x −55.467 / −49.467 / −43.467 (round 1), drawn reference A↔C 12.7 / 6.3 / 3.2 px, ◀ ▶ = ±1 mm |
| R19 | aim 1 mm short both sides → IPD 67.13, 3-D error 32.47 / 32.08 / 32.54 mm, HIGH; 2 mm short → IPD 71.85, 69.44 / 68.67 / 69.72 mm, HIGH | 25 aim cases (±2 mm): all `unchanged`, error 0 at x −80 / 0 / +80; inset +5 mm: 5 → 0 – 2 mm (in-app ±1 mm aim: 5.0 → 0.11 mm); IPD 69: never worse (IPD stays an estimate); centre check 6 mm off → rejected, storage byte-identical |
| R20 | first use, unreliable fit (s 0.076) → `kept` but axis / direction / centre = true, `setupComplete` = true | review screen; flags false, `setupComplete` false; 用估算值繼續 → 「用估算值繼續（未校準）」, record `estimated`, Home 未校準 |
| R21 | valid 4 mm → 重新校準 → stored 0 immediately; reload → 0, flags false | draft: stored 4 mm during the run (live 10 mm while candidate C shows); reload → 4 mm + flags; 取消 → 4 mm; failed run + 保留原有設定 → 4 mm; success → −0.0003 mm stored and after reload |
| R22 | offset `−b` (exact alignments, app IPD 69 / inset −5): after reload 0.48 mm at every view | `−b/s`: 0.00 mm after reload |
| R23 | 24 taps (19 in the calibration) | 13 taps (8 in the calibration: 開啟鏡頭, 下一步, 直嘅, 平坦, 3 × 已經係直線, 返回主畫面); 2 head moves; 10 s simulated |
| R24 | exits per stage: none (natural: 開啟鏡頭 only) | every stage: 返回 + 取消; 重試 on STEP 2 (compare) – 4; 用估算值繼續 only without a valid setting |

Flow now: STEP 1 natural → STEP 2 automatic value, one question (「唔直，幫我揀」 opens the A / B / C rounds) →
STEP 3 ground → STEP 4 centre (held-out check) · left · right → 校準完成 or the review screen.

**Superseded claims of §1 – §8**: the "IPD recovered 69.1 mm / 0.86 – 0.99 mm" result needed a perfect viewer and is
withdrawn — STEP 4 cannot measure the IPD at a 2 mm human tolerance (§C11.4); the IPD / viewing distance remains an
estimate and is shown as such.

Evidence: `c11-new-1-natural.jpg` … `c11-new-5-done.jpg`, `c11-new-4-sight-centre|left|right.jpg`,
`c11-r20-r20-review.jpg`, `c11-r20-r20-estimate-done.jpg`, `c11-r21-r21-review-keep.jpg`, `c11-r21-r24-sight-exits.jpg`,
`c11-mirror-mirror-advanced.jpg`, recording `first-use-c11-quick-calibration.mp4` (13.5 s), `flow-metrics-c11.json`.

Targeted runs (G1, local): unit `vcal-review` 8/8 + `star-ring-solver`, `calibration-identifiability`,
`setup-flow`, `calibration-layout` (52/52 total); e2e `d06c-calibration` AFTER 6/6 + old flow 1/1, D06 Journeys A–D 4/4,
`screen-centred-setup` 6/6, `setup-hud` 6/6 (Chromium) + 6/6 (WebKit), `ui-layout` 7/7 (Chromium), WebKit S1 / C2 and
AC-07 2/2, AC-SC-12 + AC-UX-14 2/2. Linux CI: not run for this change (layered plan: unit / typecheck / build / smoke on
Linux, GPU journeys local).

## 10. Independent review R25 – R27 (spec §C12) — Before / After

Same spec, same inputs: Before = the `88fad57` build, After = the fixed build. Simulated viewer + labelled sensor seams
(local GPU, Chromium); NOT a device result. Evidence: `review-r25-r27-before.json` / `review-r25-r27.json` (unit),
`c12-before-*.json` / `c12-after-*.json` (real UI).

| | Before (`88fad57`) | After |
|---|---|---|
| R25 (unit, reviewer inputs) | [0,−1,1], [0,−5,5], [0,−40,40], [0,−150,150], [0,−5,7] → `unchanged` (HIGH); valid 4 mm + [2,−10,20] → `applied`, −1 mm after reload | all `rejected` (`span`: left/right disagree by 80 – 158 mm, tolerance 10.5 mm), profile byte-identical; 4 mm kept after reload; [0,−80,80] `unchanged` |
| R25 other geometries | — | 54 geometries (eye 200/250/300 mm × 350/420/550 mm × hinge 100/120/140° × camera L/R): 162 correct cases complete (≤ 5 mm), 324 wrong cases rejected |
| R25 in-app | wrong alignment (±5 mm instead of ±80) → 校準完成, HIGH; 3 rapid taps → all three recorded → mirrored → advanced | review screen 「左右觀看位置未能確認」, confidence 估算, calibration key byte-identical, same after reload (the diagnostic record IS written: `rejected`); rapid taps → still the centre target, 0 records |
| R26 same camera | hinge +8° / stream restart mid-STEP 4 → nothing reset, done with mixed samples | geometry → back to centre (0 records), stream → back to centre; tracking loss keeps centre + left (button disabled while lost); done with 3 records of ONE binding, resets `geometry, stream` |
| R26 camera switch | inner → outer → done, HIGH, fresh outer marked calibrated | → STEP 2 for the new camera, 0 records, inner restored, nothing stored; outer → inner → restarted, completed on inner only, outer unchanged after reload |
| R27 | advanced redo: every profile reset in the live draft; success → outer 9 mm valid → 0 mm invalid (also after reload) | reload / cancel / axis-test failure / success: outer 9 mm valid in every case (live + reload); inner recalibrated |

Corrections: §9 "storage byte-identical" = the calibration profile key only (spec §C12.4-4).

R23 re-count (UX-5): every tap is now counted (the angle card fallback used an uncounted `.click()`): calibration
8 taps (unchanged), whole first launch 14 taps (6 before the visual calibration; the earlier "13" missed that tap).

G1 runs this round (local, Chromium + Metal GPU unless noted): unit 7 files 70 / 70 (≈ 2 s, incl. 10 new R25 – R27
tests); C12 journeys after 4 / 4 (16 / 17 / 22 / 33 s), before on `88fad57` 4 / 4 reproduced (all fail the after
rules); d06c §C11 after 6 + old flow 1: 7 / 7 (103 s); Journeys A, C 2 / 2 (62 s); ui-layout N1 / M-4 / D03 3 / 3
(4 s); screen-centred F2/F5 1 / 1 (9 s, after the poll fix §C12.4-5); WebKit S1/C2 + AC-07 2 / 2 (17 s). No full
regression; Linux CI not run (layered plan).

## 11. Prototype deployment (Owner: CODE_REVIEW_ACCEPTED → PROTOTYPE_DEPLOYMENT_APPROVED)

Merge order (stacked): #24 `feat/d06-consumer-ux` (head `c1e98eb`) → main = `c85d7cc`; #25 retargeted to main, head
`dbaf1df` (the reviewed HEAD) → main = `d504a19`. Product code on main = `dbaf1df` exactly (only difference: #24's
docs commit). Deployed by the existing `CI & Deploy` push workflow (build → GitHub Pages → verify-live).

- `d504a19` run 48997644797: build + deploy OK; **verify-live 14/16 FAIL** — the script predates D06-C and still
  waited for the old `camera` step; the product was correctly on the new visual calibration (`vcal`). Not a product
  defect. Fix #26 (`4af21dc`, script only): same assertions on the new step + a check that the live page serves
  D06-C STEP 1; run locally against the live `d504a19` site: 38 / 38.
- **Final deployed SHA `2072bd4`** (merge of #26), run 48998184601: check ✓, deploy ✓, **verify-live 38 / 38 ✓**
  (HTTP 200, page SHA = build-info = expected, Welcome, crease, real-tap flow to the visual calibration, synthetic camera
  never completes / never ready / cannot advance, WebGL both viewports, Reference Stage character, parallax, F-04,
  show bar, settings sheet, crease resize, WASM face model, manifest, SW, OFFLINE READY, exactly one versioned cache
  `spatial-hologram-5327fb4aaf82`, offline cold reload, no page errors / failed / third-party requests).
- Live journey on the public URL (`live/live-journey.mjs`, local Chromium + Metal GPU, fresh profile, every step a
  touch tap; SIMULATED VIEWER = fake camera + landmarker stub, NOT real tracking): **34 / 34**, 47 s, 37 taps
  (6 setup + 6 visual calibration after 開啟鏡頭 + 11 Home → show → Home + dot / meadow passes). Welcome → device / camera
  position → crease → visual calibration STEP 1 – 4 (pattern never covered, no control on the crease) → 校準完成
  (+ one-eye hint) → Home → 開始體驗 → scene (garden, preview only) → Mint + Dance: Groove → confirm → show
  (translucent 5-control bar, feet not covered, no engineering posts / balls) → back → Home; dot stage (lattice,
  5263 dots) and meadow (2800 grass blades) present; cold reload with a valid calibration → Home directly.
  Evidence: `live/L01 … L17*.jpg`, `live/live-journey.json`, `live/live-verification-local-d504a19.json`.

Status: CODE_REVIEW_ACCEPTED · LOCAL_TARGETED_VERIFIED · PROTOTYPE_DEPLOYMENT_APPROVED · LIVE_VERIFIED (automated
live checks + simulated-viewer journey) · DEVICE_VALIDATION_PENDING · VISUAL_ACCEPTANCE_PENDING. Linux CI test jobs
(known failures, incl. the `d05-experience` baseline failure on `bd49e64`) are NOT counted as PASS; this deployment is
a prototype exception, not a waiver of CI acceptance.
