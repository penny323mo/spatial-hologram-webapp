# Physical viewport scale (Directive 04 WP-03)

## Problem
`mmPerCssPx` was a constant: 110.93 mm / 669 CSS px. The geometry check compared `innerWidth` with 669 ± 8.

The Owner's fullscreen PWA appears to be about 787 CSS px wide. This is INFERRED from a 1081 × 1536 screenshot using the HUD width and the dot pitch; it is not measured.

At that width the model produced:
- a 130.50 mm wide screen, a **17.6 %** scale error, which propagates to the planes, camera pose, stage, dot pitch and viewing volume;
- a false "not the full inner display" warning, plus distance guidance of roughly 40–75 cm.

## Principles
- Do not replace 669 with 787.
- Do not trust `screen.width`, and do not equate screenshot pixels with CSS pixels.
- Do not assume a browser viewport covers the whole panel.
- When the full panel width is established, derive the scale from the ACTUAL CSS span: `mmPerCssPx = 110.93 mm / span`.

## Resolver — `src/device/physical-viewport.ts` (pure, unit-tested)

### Inputs: `ViewportSnapshot`
- `innerWidth` / `innerHeight`
- `documentElement.clientWidth` / `clientHeight` (the layout viewport)
- `visualViewport` width, height, scale and offsets
- display-mode standalone and `navigator.standalone`
- `devicePixelRatio`
- `screen.orientation`
- viewport segment count

### Calibration inputs
- `scaleMode` 'auto' | 'ruler' | 'manual'
- `rulerMmPerCssPx` and `rulerRefCssW` (the CSS width when the ruler was done)
- `fullPanelConfirmed` (the user tapped 「我已經使用完整內屏」)
- the profile value

### Logic (Duo inner, portrait)
The layout width is `clientWidth || innerWidth`, the height is the corresponding layout height, and `r = h / w`. The panel aspect is `R = 2670 / 1878 = 1.4217`.

| Condition | Meaning | Scale | Source | Status |
|---|---|---|---|---|
| ruler mode and `|w − rulerRefCssW| ≤ 2` | user measured it | ruler value | RULER | PASS |
| manual (developer) | developer slider | stored value | MANUAL | UNVERIFIED |
| `0.98R ≤ r ≤ 1.02R` | viewport = whole panel (fullscreen PWA) | 110.93 / w | FULL_PANEL_INFERRED | PASS |
| `r < 0.98R` | toolbars shorten only the height; the width still spans the panel | 110.93 / w | PANEL_WIDTH_INFERRED | PASS (width) · fold from bottom anchoring |
| `r > 1.02R` and confirmed | user says full inner display | 110.93 / w | FULL_PANEL_CONFIRMED | UNVERIFIED |
| `r > 1.02R` | narrower than the panel (split view / slide-over / partial) | nominal 110.93 / 669 | MODEL_NOMINAL | **ADJUST** |
| derived scale outside 0.10–0.25 mm/px | implausible | nominal | MODEL_NOMINAL | ADJUST |

Further rules:
- **Pinch zoom** (`visualViewport.scale` ∉ [0.98, 1.02]): the scale is still derived from the layout viewport, with a warning.
- **Landscape:** the same rules on the long side; dual mode then fails the orientation check anyway.
- **Other devices:** the profile value, or the ruler.

### Outputs
- `mmPerCssPx` with source and status
- the panel extents in CSS (`panelCssW`, `panelCssH`) — used for the fold estimate instead of the old constant 951
- the physical viewport size in mm
- warnings and the inputs used

### Dependent quantities
Each relayout re-derives everything from the effective scale:
- camera extrinsics
- plane dimensions and crease placement
- stage and object scale
- dot pitch (physical metres, independent of CSS)
- viewing volume and projection

The layout cache key includes the scale, and so does the viewing-volume cache key. The readiness engine is reset when the scale changes.

## User paths
1. When the scale status is ADJUST, the setup offers:
   - 「我已經使用完整內屏」 (sets `fullPanelConfirmed`)
   - 「用卡片量度」 — a ruler with a full-width overlay. The bar is an 85.6 mm bank card, or 50 mm when the card would not fit, and must fit inside the viewport. Fine adjustment with −/+.
2. The geometry check uses the resolver's status — never 669.

## Tests (`tests/unit/physical-viewport.test.ts`, e2e `viewport-scale.spec.ts`)
Each case is written as width × height in CSS px.
- 669 × 951, 786 × 1118, 787 × 1119, 788 × 1120 → about 110.93 mm wide
- other proportional fullscreen sizes, e.g. 700 × 995, 820 × 1166
- toolbars, e.g. 787 × 1000
- split view, e.g. 400 × 1119 → ADJUST
- rotation, e.g. 1119 × 787
- pinch zoom
- ruler, including a stale ruler
- **Equivalence:** the same physical display rendered at 669 and at 787 CSS yields the same planes, camera pose, stage anchor and projected positions in millimetres, within 0.01 mm.
