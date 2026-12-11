# Directive 05 evidence (2026-12-11)

All recordings: headless Chromium, SwiftShader software GL, 626×860 @1x, **SIMULATED EYE** (scripted
viewpoint, not camera tracking), consumer show, rotations by real pointer drags through the normal canvas
handler. Not device performance (frame rate under software GL is slow; videos play at that rate).
Status: CODED + TESTED; DEVICE_VALIDATION_PENDING. Regenerate: `EVIDENCE=1 npx playwright test
tests/e2e/d05-evidence.spec.ts --project=duo-chromium --workers=1` (webm → mp4 with ffmpeg libx264 crf 30).

| File | Shows |
|---|---|
| `rotate-front-side-back-front.mp4` | one-finger drags: front → side → back → front (full 360°) |
| `rotate-then-dance.mp4` | angle kept, then 律動舞 plays at that angle |
| `pause-rotate.mp4` | show paused, free rotation both ways |
| `rotate-then-move-eye.mp4` | character turned, viewpoint sweeps ±90 mm: world / projection behave as before |
| `eye-contact.mp4` | eyes then head / neck follow the moving viewer; turned to the back → follow fades (no twist); 面向我 |
| `characters.mp4` | the six built-in characters loaded one after another, each turned by a drag |
| `characters.json` | per character: source hash, size in / out, triangles, materials, images, max texture in / out, licence |
| `characters-perf.json` | per character in the show: load time, draw calls, triangles, GPU geometries / textures, ms per frame (relative only) |

Picker thumbnails (`public/characters/thumbs/*.jpg`) are renders of the real models in the real show
(`THUMBS=1 npx playwright test tests/e2e/character-thumbs.spec.ts --project=duo-webkit`).

Notes from the measurements (software GL, relative): Mint has the most draw calls (229 vs 120–152 for the
other VRoid models; 105 runtime materials — its hair is split into many primitives); frame time is in the
same range for all six. Device frame rate, heat and memory: **未確認** (needs the phone).
