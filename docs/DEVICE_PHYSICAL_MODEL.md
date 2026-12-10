# DEVICE PHYSICAL MODEL — iPhone Duo inner display (v2.0.0)

Source of truth in code: `src/device/duo-model.ts` (`DUO_MODEL`). Provenance: **OFFICIAL · MEASURED · DERIVED · ESTIMATED · UNKNOWN**. Nothing below is verified on the Owner's device (`verificationStatus: NOT_DEVICE_VERIFIED`).

| Field | Value | Status | ± | Source |
|---|---|---|---|---|
| nativePixelWidth × Height | 1878 × 2670 | DERIVED | 0 | Apple spec via MacRumors (Apple page not read first-hand) |
| pixelsPerInch | 430 | DERIVED | 0 | same |
| physicalDisplayWidth × Height | 110.93 × 157.72 mm | DERIVED | 0.5 | px / ppi |
| logicalScreenWidth × Height | 669 × 951 CSS | MEASURED (third-party simulator probe) | 0 | dev.to probe (Xcode 27.1 sim), WebKit Safari 27.1 notes |
| devicePixelRatio | 3 (rendered 2007 × 2853, downsampled) | MEASURED (sim) | 0 | same |
| **mmPerCssPx** | **0.16581** | DERIVED | 0.0005 | 110.93/669 ≡ 157.72/951 (0.03 %) |
| hingeAxis | horizontal in portrait tabletop | DERIVED | — | book fold rotated to portrait |
| upper / lower display height | 78.86 mm each | ESTIMATED | 1 | fold at panel centre |
| bendRadiusMm | 2 | ESTIMATED | 1.5 | typical waterdrop hinge; Apple: "minimal crease" |
| hingeGapMm | 0 | DERIVED | — | continuous panel; bend modelled separately |
| cameraPlane | camera half (upright half in tabletop) | MEASURED (guide + Owner) | — | DuoPrompt; Owner 2026-12-10 |
| cameraSide | unknown → user confirms once / inferred | UNKNOWN | — | Owner: "at the side" |
| cameraEdgeInsetMm | 6 | ESTIMATED | 4 | Apple Support alt text |
| cameraFromFoldMm | 18 | ESTIMATED | 25 | Gotechtor (Weibo leak) "near the center" |
| cameraHorizontalFov | 62° | ESTIMATED | 12 | not published |
| principalPoint | (0.5, 0.5) | ESTIMATED | 0.03 | assumed |
| activeCropRegion | unknown — Center Stage listed | UNKNOWN | — | Apple spec; Framing Integrity Test measures it |

## Geometry used by the renderer
World origin = virtual corner of the fold; +X viewer right, +Y up from the table half, +Z toward the viewer. Bend: arc half-length a = r·φ/2, corner offset c = r·tan(φ/2) (φ = 180° − θ). Arc pixels are rendered as plane continuation; each plane starts (c − a) from the corner (pixel displacement up to ~0.6 mm at 90 deg, ~0.4 mm at 110 deg; Reviewer A).

## Camera mount (Directive 02 §6)
`camera-half UP` → lens on the upper plane at x = ±(W/2 − inset), surface distance `fromFold` from the crease; optical axis = upper normal. `camera-half DOWN` (180° in-plane rotation, detected via `screen.orientation` vs the orientation recorded at setup) → lens on the lower plane, **opposite side**, axis +Y. Pose: `P_eye_world = R_camera_world · P_eye_camera + T_camera_world` with R/T from the hinge angle snapshot at frame capture time.

## How estimates get corrected
- Side: automatic inference (face offset sign while the viewer sits centred) + one-tap confirmation.
- Mirror/rotation: automatic (facial geometry + guided left/right motion).
- Scale: card ruler (developer), or segments API when the Safari flag is on.
- Inset / from-fold / FOV: developer settings + device diagnostics report → model update.
