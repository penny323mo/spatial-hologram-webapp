# AUTOMATIC CALIBRATION — Spatial Setup Assistant

Consumer flow (Traditional Chinese, no sliders): **Home → 1 Device → 2 Placement → 3 Hinge → 4 Camera → 5 Viewing position → READY → Show**. Returning users: Start → camera → viewing position → READY (no repeated setup).

| Step | Automatic | User does (at most) | Code |
|---|---|---|---|
| 1 Device | `DeviceRecognitionEngine`: viewport (not `screen.*`), DPR, touch, segments, posture, UA → device + confidence + missing info | one tap if confidence < 0.85 ("iPhone Duo 半摺" / "普通手機") | `device-recognition.ts`, `setup-controller.confirmDevice` |
| 2 Placement | records `screen.orientation` as "camera-half up" reference | one tap "已經擺好" | `confirmPlacement` |
| 3 Hinge | **recommended angle derived** from the viewing volume over candidates 90/100/105/110/115/120/135 (largest robust volume × best score incl. stereo conflict) -> values generated in `docs/evidence/geometry/RECOMMENDATION.json` (written by the unit test; never hand-copied); live open/close guidance when a sensor (P1/P2) exists | otherwise picks the closest icon (90° / recommended / 135°) → source shown as **USER_CONFIRMED**, never as a sensor | `viewing-volume.recommendHingeAngle` |
| 4 Camera | permission → checklist (image, face, eyes, resolution/fps, light, Center Stage status); **rotation** from facial geometry; **mirroring** from one 5-s guided left/right head motion; **camera side** inferred from the face offset while centred | one tap to confirm the inferred side (or pick it if inference is inconclusive) | `axis-calibration.ts`, `camera-mount.inferSideFromFace` |
| 5 Viewing position | `ViewingPositionGuidanceEngine` + `SpatialReadinessEngine`: one instruction at a time (closer / back / left / right / higher / lower / open / close / hold), hysteresis (enter 0 / exit 3–4 cm), stability window 1.8 s, re-acquisition grace 0.8 s | follow the one instruction | `readiness.ts` |

## Reference points (never mixed)
Camera optical centre (lens pose) · hinge/virtual corner (world origin) · lower display centre · **virtual stage centre (all user-facing distances)** · projection reference = eye · viewer eye centre (tracked).

## Optimal Viewing Volume (derived, not hard-coded)
Grid of candidate eyes (25-80 cm from the stage, 15-75 deg elevation, +-12 cm lateral) scored by: proof object visible inside the displays, top on the upper display while feet on the lower (seam crossing), eye inside the camera FOV with margin, comfort band (full 25-55 cm) and **worst-point binocular conflict** (RC-09). "Good" = crosses the seam AND score >= 0.3 (absolute threshold, Reviewer C). Values depend on the viewport height (Safari toolbars): recommended angle per viewport height: values generated in `docs/evidence/geometry/RECOMMENDATION.json` (written by the unit test; never hand-copied); the distance range is computed live and shown in the UI, never hard-coded.

## Honesty rules implemented
- Monocular distance shown as "約 N 厘米（估算）" rounded to 5 cm; instructions say "少少" unless the camera profile has a distance calibration.
- READY shows "準備好（引導校準）" whenever any input is user-confirmed or estimated; "準備好" (sensor-backed) only if every check is PASS from measured data — not reachable on the web today.
- Unknown camera side is a FAIL check (blocks READY) until confirmed.
- Engineering sliders exist only in Developer Mode.
