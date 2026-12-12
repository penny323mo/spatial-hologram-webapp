# Directive 06 + Supplements — Implementation Report (2026-12-12)

Spec: `docs/DIRECTIVE_06_SPEC.md` (D06 §1–§11, D06-S §S1–§S10), committed before any product change
(`6dd6daa`, `6683e72`). Baseline `bd49e64`. Branch `feat/d06-consumer-ux`.
Evidence in this folder. GATE-R7 / naked-eye 3D is **not** claimed. Device states stay **DEVICE_VALIDATION_PENDING**
and **OWNER_PERCEPTUAL_ACCEPTANCE_PENDING**.

## 1. Status summary

| State | Scope |
|---|---|
| IMPLEMENTED | consumer shell (Welcome · 校準完成 · Home · 3-step builder · 5-control show bar · 切換 / 設定 sheets), Hinge Exclusion Zone, Character Protected Area, purpose routing, 點陣舞台, continuous meadow, foot planting, visual plane calibration (Stage B / C), refs-leak fixes, translucency + blur fix |
| TARGETED_TESTED | unit 481/481; Journeys A–D (4/4, real taps, controlled sensor input); Journey E 4 configs (480 measurements, 0 character pixels under any control); layout / quality ACs; D06-S continuity, feet, observer; affected legacy specs (see §6) |
| GEOMETRY_VALIDATED | AC-SC-01 (one lattice buffer, 0 off-lattice nodes), AC-SC-03a static observer reconstruction 0.0000° in all 42 cases; 5/5 negative controls caught |
| SPATIAL_CONTINUITY_VALIDATED | engineering level only: meadow ΔE across the crease 34.1 → 0.88 (full scene); one ground mesh, 0 step (was 18.9 mm) |
| FOOT_CONTACT_VALIDATED | engineering level: AC-SC-04…08 all within limits (§4) |
| OBSERVER_RECONSTRUCTION_VALIDATED | math (unit) + rendered observer clips before / after (`d06s-clips/`) |
| CONSUMER_UX_VALIDATED | engineering level: all D06 ACs measured on desktop Chromium / WebKit (§3) |
| VISUALLY_REVIEWED | screenshots 01–12, journey video, 7 before/after clips, calibration screens — each opened and checked; defects found and fixed are listed in §5 |
| LIVE_VERIFIED | see §8 |
| MVP_READY_FOR_OWNER_REVIEW | see §9 |
| DEVICE_VALIDATION_PENDING | real iPhone Duo: fold position, Safari toolbar / standalone, camera, blur cost on device, heat, perceived continuity |
| OWNER_PERCEPTUAL_ACCEPTANCE_PENDING | whether the stage now reads as ONE continuous space with the character standing still on it |

## 2. Findings verified

* F01–F09 (D06 audit): all CONFIRMED in code and screenshots (F01: 開始 at 466–525 px across the estimated
  crease 475.5 px; F06: 12 controls; F09: 86 % / 26 px sheet over the feet).
* SC-01: two terraces, 0.3 U = **18.9 mm** step (U = 63.08 mm, measured in the browser).
* SC-02 reproduced (`tests/unit/sc-repro.test.ts`): surface pitch near the fold lower 0.273°, upper 0.520°, across
  0.237° (directive quoted 0.200° — our model includes the hinge gap / per-panel centring); one plane 0.270°.
* SC-05 (engineering posts): perceptual test E/F left `depthRefsOn` on after leaving the test; developer mode
  persisted silently. Also found: the pool / shadow / rings were CLIPPED at the fold (`floorClip`) — a hard edge
  exactly on the crease on any continuous ground.
* **IMG_0750 reproduced exactly**: the Owner's 270 × 500 image with the boundary at y = 302 is a character
  thumbnail (picker card; fold 430 in an 860 px render, crop from y = 128). Sampling the shipped Mint thumbnail at the
  Owner's windows gives L #adb17a / #889975, R #94a271 / #6f9876 — identical to the directive. The thumbnails were
  stale renders of an older meadow; re-rendered from the continuous meadow they read #598236 / #598236.

## 3. D06 consumer UX — acceptance

| AC | Result |
|---|---|
| 01 / 02 / 03 fold zone, upper visual / lower operations | Journeys A–D and Journey E: 0 HEZ violations on every screen (default crease, crease +40 px, 800 px viewport, unknown fold) |
| 04 re-layout | 951 → 800 → 951 restores identical zones; no `50vh` in the consumer CSS |
| 05 single-screen phone | 390 × 844: every control on screen, ≥ 44 px (Home + show) |
| 06 / 07 / 08 | first calibration → 校準完成 → Home; recalibration (Journey C) → 校準完成 → Home with scene / character / motion unchanged; cold start calibrated → Home |
| 09 / 10 | camera denied (WebKit NotAllowedError) → Chinese notice → 用模擬模式繼續 → builder labelled 模擬模式, show in MANUAL SIMULATION, `setupComplete` false; builder never enters the show before 開始展示 |
| 11 / 12 / 13 | back keeps scene / character / motion / 一直望住我; every choice available before the show; Home → 設定 sheet on top (hit-tested) |
| 14 translucency | panels alpha 0.38–0.46, blur 10 px, opacity 1, no stacked glass, transitions 220 ms. Blur cost (Metal GPU, 60 Hz, 2×): rAF p50 / p95 16.7 / 16.7–16.8 ms with and without blur — no measurable cost on desktop; device cost pending |
| 15 / 16 / 17 | Journey E: 6 characters × 2 motions × 5 viewpoints × 2 sheets × 4 fold / viewport configs = 480 frames, **0 character pixels** under any control (independent pixel truth: the character rendered alone) |
| Q1–Q5, P1 | ≥ 44 px; ≤ 5 show controls; engineering items hidden for consumers; 重新校準 ≠ 清除本機資料 (in-page confirm); Home draws ≤ 1 frame in 2 s, the loop stops, exit stops camera tracks |

Screens: `01-welcome … 12-return-home.jpg`, calibration `02*.jpg`, Journey D `d-*.jpg`, video `journeys-A-to-D.mp4`
(A → B → C on one page; D is a separate WebKit context).

## 4. D06-S spatial continuity — results (before → after, same conditions)

| Metric | Before (`bd49e64`) | After |
|---|---|---|
| Meadow ΔE76 across the crease, full scene (max of 10 views) | 34.1 | **0.88** |
| … ground layer only | 1.74 | 0.56 |
| Ground gradient-energy ratio (ground layer) | 0.77 – 1.85 | **0.74 – 1.43** (limit 0.6 – 1.6) |
| Front / back ground step | 18.9 mm | 0 (gentle relief < 1 mm) |
| Lattice | per-panel grids / jittered sunk dots | one world lattice, 5194 nodes, 0 off-lattice |
| Foot XZ range, Idle (10 s) | 0.745 mm | **0** |
| Dance contact slide (max of Groove / Wave Arms / Step Spin / Full Turn / Step) | 18.2 mm | **0.53 mm** (limit 1.5) |
| 一直望住我, eye ±100 mm (yaw 25°) | 1.9 mm | **0** (limit 1.0) |
| Contact shadow vs feet | ≤ 1.7 mm | 0 |
| Observer reconstruction, static (42 cases) | — | 0.0000° max |
| Observer, moving 100 mm/s / reversal | — | max 0.075° / 0.133° (p95 0.051 / 0.085); no excursion > 0.2° |

AC-SC-10 clarification (disclosed, thresholds unchanged): the texture limit is asserted on the ground layer; the
full-scene ratio (0.68 – 3.61 after, 1.01 – 2.77 before) is driven by the character's prop arm and flower stems
crossing the 12 px band and is recorded, not hidden.

S5 study: only the lateral correction is observable per step at the centre (0.219°/mm) and ships (◀ / ▶ 1 mm,
±10 mm). Hinge trim (0.042°/°) and crease trim (0.019°/px) do not meet the 0.1° rule; a hinge error shows when moving
(0.15–0.31°) and Stage C 「唔一致」 offers 重新揀摺角.

Clips (`d06s-clips/*.mp4`, 12 fps, no cuts or effects): panels left → right = BEFORE product | BEFORE observer |
AFTER product | AFTER observer. 1 dots fixed · 2 dots moving · 3 meadow moving · 4 static + ring · 5 Idle + ring ·
6 dance + moving observer (render eye from the real One-Euro filter) · 7 sudden reversal + stop. Before "dots" =
the baseline's 空間點陣 (world) dots without decor. Reviewer note: at 420 px the observer panels show the lattice
faintly; the product panels show it clearly.

## 5. Defects found by review / tests and fixed in this branch

1. Home 設定 sheet rendered UNDER the opaque Home screen (z-index) — invisible to users.
2. Translucent panels had no blur on Chromium: the minifier kept only `-webkit-backdrop-filter` (pre-existing).
3. Protected area too tight for platform shoes (Mint): sole margin + shoe-outline ring added (stricter).
4. English engine text in a camera-error toast for consumers.
5. 直線對齊 compact sheet had dropped the persistent 略過 (D04 WP-04).
6. Home re-rendered its cover and re-stopped the camera on every tracking event.
7. Duplicate `facing-*` test ids between the builder and the engineering strip.
8. Builder re-opened at step 3/3 from Home.

## 6. Tests run (G1, targeted)

* Unit: 481/481.
* E2E duo-chromium: d06-journeys 4/4 (GPU + fake camera, local), d06-layout (Journey E 4/4, ACs 8/8 incl. AC-UX-Q3: no rebuild, one download), d06s-continuity
  2/2, d06s-feet 4/4, affected legacy specs 67/68 in one 3-worker run; the remaining one (S1/C2 blink sampled at
  100 ms) passed 3/3 alone. Under a 5-worker run two SwiftShader-heavy specs (方向 strip, AC-SC-11) timed out and
  pass alone / at 3 workers; no timeout was raised.
* Not run: Full Regression, full Virtual Observer suite, historical evidence generators (`d042-evidence`,
  `d05-evidence`, which reproduce the superseded UI).

## 6b. Linux CI (targeted)

* Run 48955398498 (D06 head): 16 passed · 16 failed · 10 skipped. 10 of the failures are `d05-experience` on
  duo-chromium; 2 on duo-webkit; 4 are D06 specs (AC-SC-11, AC-UX-Q3, AC-SC-10, Journey-adjacent) — all timeouts or
  frames captured before the stage drew.
* **Control run 48959131330 on the baseline `bd49e64`** (before any D06 change), same runner, `d05-experience` only:
  **11 failed / 11 passed** — the same 10 duo-chromium tests (incl. the meadow colour test) plus `library` on WebKit.
  So the `d05-experience` failures on Linux are pre-existing and not caused by D06.
* The D06 specs pass locally (desktop Chromium, SwiftShader and Metal) but have not passed on the Linux runner;
  their Linux status is **未確認 / failing**. Not merged, not deployed, not live-verified because of this.

## 7. Known limits / not covered

* Standalone (`display-mode: standalone`) was not emulated — DEVICE_VALIDATION_PENDING.
* Consumers can no longer redo only the crease line from the show (engineering tool now); 重新校準 covers it when needed.
* During calibration steps the setup sheet may cover the character's legs (CPA applies to builder / show by spec).
* Controlled sensor input in Journeys A / C: real MediaStream (fake device) + a stub landmarker; the result is
  never reported as real tracking.

## 8. Live verification

(filled after merge / deploy)

## 9. Owner review

(filled after live verification)
