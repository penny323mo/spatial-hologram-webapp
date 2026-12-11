# Perceptual depth design (Directive 04 WP-06 … WP-08)

Owner: “the character still appears like a flat image despite the restored dot matrix.”

Not done:
- no more dots, brightness, particles or bloom;
- no exaggerated tracking gain before the projection is validated;
- the physical limits of one display are NOT declared the root cause while geometry, tracking or latency defects remain (WP-01 … WP-05 first).

## Reference footage — re-evaluation (approximate visual observations)
The earlier measurement covers seconds 15, 16 and 17. Over those frames:
- **head** horizontal position: 51.4 % → 42.1 % → 33.5 %;
- **stage ring** horizontal position: 44.6 % → 43.3 % → 43.7 %.

The ring stays put in the frame while the head swings, partly from the dance animation. The figure is anchored by the ring on the lower plane, and the motion happens above it.

Our reading of the frames (2026-12-11 analysis):
- thin concentric luminous rings, with no solid base;
- the feet touch the floor;
- the lower display is dark grey with dots fixed to the surface;
- a toon-shaded character with clear shading and a restrained glow.

## Changes
### A. Physical anchoring
- **Stage style `rings` (new default):** three thin concentric emissive rings (0.6–1.0 mm wide, 0.2 mm above the glass) plus a soft glow, with no pedestal. Pedestal height is 0, so the feet stand ON the lower display.
- **`pedestal`:** the previous solid base, kept for A/B comparison.

### B. Contact shadows
- **Blob shadows** (`ContactShadows`): one soft dark ellipse per foot and a broader ambient ellipse under the body.
  - Foot positions come from the VRM humanoid bones each frame, projected straight down onto the floor (y = 0).
  - Radius and opacity follow the foot height: a lifted foot gets a smaller, fainter blob.
  - Geometry objects get one footprint blob; the sphere gets a blob whose size and opacity follow its height.
  - They are mesh-based, so they are visible on every quality profile (shadow maps can be off).
- **Caster/receiver:** only the floor receives. Clipped at the fold (`floorClip`), so nothing appears "behind the glass".
- The shadow-map catcher stays as an extra cue when shadows are enabled.

### C. Depth and occlusion
**Depth references** (`depthRefs`, on by default; off with the black control):
- **Foreground:** a small luminous marker post near the viewer edge of the lower display, front-left.
- **Middle ground:** the character.
- **Background:** two slim posts behind the fold (behind the upper display), off-axis.

All are real meshes with depth-buffer occlusion. The posts reveal and hide each other as the head moves; that is real parallax, not a sprite.

The character keeps its 3/4 turn (front/back depth). Transparent items (rings, glow, dots, blobs) do not write depth and are drawn after opaque objects.

### D. Dot matrix
All four backdrops are kept unchanged:
- surface-fixed: 原片風格, with the dark-grey lower floor;
- world: 空間點陣;
- hybrid: 混合點陣;
- 純黑.

The pitch is physical (4.5 mm) and independent of CSS resolution, now that the scale comes from the resolver. Pixel evidence: `reference-stage.spec.ts` counts lit pixels per backdrop.

### E. Lighting
Less washed-out:
- key 2.4 → 1.5, fill 0.9 → 0.35, hemisphere 0.35 → 0.18;
- MToon's shade colour is preserved by lower ambient;
- restrained rim (cyan, low);
- geometry uses `MeshStandardMaterial` with roughness 0.32, giving view-dependent highlights;
- glow rings are confirmed rendered by pixel test, not just present in the scene graph.

### F. Viewing geometry
Character height (0.8 × upper display height), stage depth (28 % of the lower display) and hinge angle are evaluated together by the viewing-volume engine. It now uses the real upright video aspect, not a fixed 4:3, and is optimised for a viewer seated naturally at the centre. Tracking sensitivity is NOT exaggerated.

## WP-07 — 「立體感測試」 scene
A ProofScene instance with id `depth`, title 立體感測試, static character hero.

Tests:
- **`sphere` (default)** — a luminous sphere on a closed Catmull-Rom path in WORLD coordinates, relative to the stage, U = character height:
  1. behind the character (z −0.45U, y 0.55U)
  2. past its side (x +0.42U)
  3. in front of the torso (z +0.3U, y 0.5U)
  4. towards the viewer (z +0.75U, y 0.7U)
  5. down to the lower display (y 0.06U); its contact blob grows and darkens with proximity
  6. up across the fold (z → fold, y 1.05U)
  7. behind the character again

  The same world object is drawn into both displays by the shared off-axis cameras (no per-panel motion), with depth-buffer occlusion against the character. 「暫停」 freezes the animation while head tracking stays live. There is never an automatic camera rotation.
- **`rod`** — a vertical rod near the fold whose image crosses the crease.
- **`cube`** — six differently coloured faces.
- **`three`** — three spheres at different physical depths (front, middle, behind the fold).
- **Surface markers** (all tests) — small crosses fixed ON the lower and upper display surfaces, for comparison with floating objects.

## WP-08 — A/B switches (scenes sheet), everything else held constant
| Group | Options |
|---|---|
| Backdrop | 原片風格 · 混合點陣 · 空間點陣 · 純黑 |
| Stage | 光環舞台 (thin luminous) · 實心底座 (pedestal) |
| Shadows | 開 · 關 |
| Depth references | 開 · 關 |
| Hero | 靜止角色 · 跳舞角色 · 幾何驗證物件 |
| Scene | 參考舞台 · 立體感測試 (sphere / rod / cube / three) |
| Viewpoint (diagnostic) | 雙眼中心 (normal) · 左眼 · 右眼 |

Switching changes visibility or materials only. The eye, hinge, object position, scale and calibration are unchanged; this is asserted in e2e.

Monocular diagnostic text: 「單眼模式只供比較：用單一視點渲染時，用一隻眼睇或者拍片會覺得立體感更強，因為冇兩隻眼之間嘅衝突。正常使用請保持『雙眼中心』。」 The left/right eye modes offset the tracked eye by ∓IPD/2 along world X. This is an approximation that assumes the face is parallel to the display; it is labelled as a diagnostic.
