# Screen-centred calibration (Directive 04 WP-01, WP-02)

Goal: the viewer always sits naturally at the horizontal centre of the physical display/stage and is never asked to sit in front of the off-centre camera. The system compensates for the lens offset.

## Quantities kept distinct
| Quantity | Where | Notes |
|---|---|---|
| Physical camera extrinsics | `layout.camera` (position, right, up, out) from `resolveMount` + `xCorrectionMm` | lens is ≈ 49 mm off-centre; panel from the orientation |
| Camera intrinsics | HFOV, principal point (0.5, 0.5), k1 | ESTIMATED |
| Raw image coordinates | `tracking.rawFace` | never forced to the image centre |
| Rotation / mirror mapping | `AxisCalibrator` result | motion-derived (Directive 03) |
| Viewer world coordinates | `tracking.rawWorld` (per frame, unfiltered), `app.eye` (filtered) | mapping epoch tagged |
| Physical screen centre | world X = 0 (centre of the panel width) | by construction |
| Stage anchor | `layout.stageAnchor` (X = 0) | |
| Calibration residual | `centreBaseline.residualMm` = baseline world X − 0 | reported; bounded correction |

## Consumer order (Directive §2)
1. **Device and tabletop orientation:** device step and placement step.
2. **Panel with the camera:** placement (camera half up; orientation recorded).
3. **Camera side as seen by the viewer:** new `side` step with a diagram and big ◀ 左邊 / 右邊 ▶ buttons, right after placement. Manual and immediate; no successful calibration is needed. It is verified automatically at step 12.
4. **Physical scale and crease:** resolver (VIEWPORT_PHYSICAL_SCALE.md). Shown only when not PASS.
5. **Hinge angle:** hinge step.
6. **Centre target:** a fixed mark on the stage centreline (rendered at world X = 0 on the lower display) plus the diagram.
7. **Sit naturally:** 「請坐喺螢幕正中央，望住中央標記。鏡頭位於{左/右}側，系統會自動補償，毋須移近鏡頭。」
8. **Stable face samples:** AxisCalibrator CENTRE.
9. **Rotation / mirror:** AxisCalibrator LEFT … VALIDATE.
10. **Guided movement:** same.
11. **Return to the physical screen centre:** new controller phase `RETURN_TO_CENTRE`.
12. **Re-acquire stable centre samples:** `CentreBaseline` with the NEW mapping and fresh frames only. It yields the residual and the side verification.
13. **Direction and position validation:** direction check with the centre-baseline origin, then the position stage.
14. **Presentation.**

## Unknown side (R1)
`resolveMount` no longer assumes RIGHT. An unknown side is placed at x = 0, the panel centre, with `sideConfirmed=false` and an uncertainty of ±(W/2 − inset) ≈ ±49 mm. This is symmetric, so the worst case halves and the bias is gone. The setup blocks calibration until a side is chosen, and readiness keeps `cameraPosition=FAIL` while the side is unknown.

## Centre baseline — `src/setup/centre-baseline.ts` (pure)
Input per CAMERA frame: `{frameTs, epoch, world, uprightCx}`.

**Fresh frames only.** A frame is used only if:
- its mapping epoch equals the epoch at the start (the epoch increments whenever rotation, mirror, side, xCorrection, scale or hinge changes, and the tracking filter is reset);
- its timestamp is new (duplicates are dropped);
- the first `settleMs` (250 ms) after the start are skipped.

**Stable window.** At least 6 frames spanning ≥ 500 ms of camera time, with world-X spread ≤ 10 mm and Z spread ≤ 25 mm. The result is the median.

**Consistency.** `|uprightCx − calibrator CENTRE cx| ≤ 0.035` — the same place the user sat at the start. Otherwise a hint: 「請返去最開始坐嘅中央位置」.

**Residual.** `residualX = medianX − 0` (the physical screen centre).

| Residual | Verdict | Action |
|---|---|---|
| `|r| ≤ 35 mm` | OK | `xCorrectionMm ← xCorrectionMm − r` (applied once — the residual is measured with the current correction, so it is never double-applied; the total is clamped to ±35 mm) |
| `r` in the band of the OTHER side's position (`|r| ≥ 0.6 · 2|lensX|` and its sign matches a wrong side) | SIDE_MISMATCH | asks 「鏡頭似乎喺另一邊（右側），要改？」. Changing the side keeps the axis mapping (mirror is motion-derived, independent of the lens x) and re-acquires the centre. |
| otherwise | REJECTED | 「位置估算唔穩定」 → retry, or 「略過補償」 (keeps the estimate, reported as UNCORRECTED) |

After the correction the baseline world X is about 0 by construction. The direction origin is the corrected baseline X.

## Direction check — `src/setup/direction-check.ts` (pure)
- `origin` is set explicitly from the centre baseline, never from the first sample.
- The indicator dot and the acceptance logic both use `x = eye − origin`, from the same per-frame world source.
- `explored` requires `min < −25 mm` and `max > +25 mm`.
- The indicator follows the user's physical movement. The rendered object's screen-space motion is NOT required to share its sign (objects in front of the glass legitimately move opposite); that is validated by the off-axis geometry tests and the Observer.

## Invalidation
`AXIS_CAL_VERSION` = 3. Directive 03 calibrations (version 2) are invalidated on load: `axisCalibrated` and `directionConfirmed` become false, `xCorrectionMm` returns to 0, and every other preference is kept.

## Regression tests
- **`tests/unit/centre-baseline.test.ts`:** stale epoch, duplicates, jitter, asymmetric start, delayed return, side mismatch, bounded correction, no double application.
- **`tests/unit/direction-check.test.ts`:** the R2 numbers (−55 → ±65 mm) under the old rule fail and under the new origin pass; wrong direction.
- **`tests/unit/screen-centred-chain.test.ts`:** independent image model.
  - left and right cameras, camera half up and down;
  - viewer at the true centre with natural asymmetric starts and delays;
  - centre error ≤ 5 mm after the baseline;
  - lateral accuracy and symmetry;
  - camera change and stale calibration rejected.
- **e2e `screen-centred-setup.spec.ts`:** the whole consumer order in the browser with injected landmarks.
  - side before calibration;
  - RETURN_TO_CENTRE;
  - the direction check passes for a ±65 mm movement after a −55 mm VALIDATE endpoint.
