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
