# Upgrade U1 — lighter characters, their own colours (2026-12-23)

Direction chosen by Claude after the Owner's 「繼續自行決定升級方向」 (2026-12-23). Rule for the choice: while the Owner tests
`da7b0cb` on the real iPhone, nothing in calibration, projection, tracking, filter or the calibration pictures changes, so
that the result stays attributable to one version. U1 therefore only touches how characters are downloaded and lit.

## 1. Findings
| # | Finding | Evidence |
|---|---|---|
| U1-1 | A first visit downloads ≈ 16 MB (as sent by GitHub Pages); half of it is the default character, whose textures are plain PNG. Every other character is 6 – 7.5 MB | `curl` with gzip, live site, 2026-12-23 |
| U1-2 | The download percentage passes 100 % (Mint: **157 %**, both browser engines, live): the server's length counts compressed bytes, the app counted unpacked ones | live site; test with a compressing server: 198 % with the old rule |
| U1-3 | On the dot stage (the default) every character is bleached to white and blue: a cyan point light, meant to outline the engineering objects, lights the show character. The meadow had it switched off for the same reason | the same pose differs from the meadow by 61 (Chromium) / 84 (WebKit) of 255; up to 64 % of the character plain white |

## 2. Changes
| ID | Change |
|---|---|
| U1-1 | `tools/compress-character-textures.mjs`: PNG → WebP (`EXT_texture_webp`). Opaque colour textures at quality 0.95 or higher, at least 40 dB; normal maps, masks and everything with transparency only when all decoded pixels are identical. Geometry, skins, expressions, springs and the VRM data are byte-identical (the tool stops otherwise) |
| U1-2 | `downloadProgress()`: the known file size comes before the server's length, at most 99 % until the character is there; the text names the real download size |
| U1-3 | In the show the cyan light is off and the frontal fill is on, on every stage. Engineering mode, the controlled tests A – F and the geometry objects keep their light |

## 3. Sizes
| Character | File, MB | Download, MB | Saved | Textures: high quality / identical pixels / PNG kept |
|---|---|---|---|---|
| seed-san | 10.9 → 7.4 | 8.1 → 4.6 | 43 % | 7 / 5 / 3 |
| mint | 10.0 → 7.5 | 6.3 → 3.7 | 41 % | 5 / 16 / 9 |
| sendagaya-shino | 9.4 → 6.6 | 6.1 → 3.3 | 46 % | 11 / 10 / 9 |
| vivi | 10.1 → 6.6 | 6.9 → 3.4 | 51 % | 10 / 9 / 9 |
| vita | 9.0 → 6.3 | 5.8 → 3.1 | 47 % | 10 / 8 / 10 |
| darkness-shibu | 10.8 → 8.2 | 7.5 → 4.8 | 36 % | 7 / 10 / 10 |

Per texture: `docs/evidence/u1/characters.json`.

## 4. Verification (local, Mac; nothing here was tested on a real iPhone)
| Check | Before | After |
|---|---|---|
| `tests/unit/u01-lighter-characters.test.ts` | 20 of 20 fail | 20 / 20 |
| `tests/e2e/u1-lighter.spec.ts` (Chromium, WebKit) | all fail | 6 / 6 |
| Whole unit suite | 737 / 737 | 757 / 757 |
| Same pose, old file against new file, 6 characters × 2 engines, 3 × pixel density | — | mean difference 0.04 – 0.91 of 255; same number of GPU textures |
| New files in the app that is live now (a phone that has not updated yet) | — | all six load, both engines |
| Related browser specs with the GPU, 90 – 180 s limits unchanged (d05, show-controls, butterfly-garden, character-motion, scenes, u1) | — | 34 / 34 in 3.1 min |
| review-2026-12-22, d07-consumer, consumer-screens, boot (software GL, one worker) | — | 59 / 59 |

Without the GPU, on a Mac whose cores were all taken by other programs, 12 Chromium tests ran out of time with two workers; one at
a time 10 passed. The last two (`AC-01`, show controls) pass with the GPU in the same time as on `main` (3.4 s, 1 s), `main` also
ran out of time in one of them without it, and a frame takes the same time on both versions.

A phone that already stored a character keeps its old copy; it stays valid.

## 5. Not changed, on purpose
- First-time set-up still shows 花園舞台 behind its steps. Applying the default stage there would add the dots to the
  background of the calibration steps; decided after the Owner's device test.
- GPU memory: textures are unpacked on the phone, so U1 saves download and storage, not GPU memory.

Statuses: CODE_IMPLEMENTED · LOCAL_TARGETED_VERIFIED · CODE_REVIEW_PENDING · DEVICE_VALIDATION_PENDING · VISUAL_ACCEPTANCE_PENDING.
