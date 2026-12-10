# DECISIONS (ADR log)

| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-001 | **Kooima generalized perspective projection**, implemented framework-free (`kooima.ts`) and bound to three.js by writing matrices directly | Mathematically exact for arbitrary screen rectangles; testable without WebGL; three's PerspectiveCamera cannot express a rotated off-axis frustum | Accepted |
| D-002 | **Hinge angle = interior angle θ** (180° flat, 90° L-shape); world origin at hinge centre | Removes inner/outer-angle ambiguity; hinge line is the shared edge → continuity is a direct property of the geometry | Accepted |
| D-003 | **Manual hinge calibration** (slider + 90/105/120/135/180 presets); no automatic angle | Research: Safari 27.1 Device Posture API exposes only `folded`/`continuous`; no API exposes the angle. DeviceOrientation gives one body orientation, not the hinge angle | Accepted |
| D-004 | Fold position precedence: **user calibration → Viewport Segments API → heuristic estimate** | Segments API is flag-gated (off by default) in Safari 27.1; must work without flags; user override must win | Accepted |
| D-005 | **MediaPipe Face Landmarker (`@mediapipe/tasks-vision` 1.3.0) WASM, CPU delegate by default**, GPU optional with auto-fallback | 478 landmarks incl. iris; Apache-2.0; WASM SIMD works in Safari; reported GPU-delegate correctness issues on iOS WebKit; CPU measured 7 ms/frame on desktop | Accepted (device perf pending) |
| D-006 | Tracking loop decoupled via `requestVideoFrameCallback`/timer, **inference on main thread** | Worker + OffscreenCanvas path for tasks-vision on iOS is UNVERIFIED; main-thread at ≤30 Hz with ~7–15 ms inference leaves frame budget; revisit if device shows jank | Accepted, revisit |
| D-007 | Depth from **IPD pinhole model** + user distance calibration (depthScale) + yaw correction | Monocular depth is an estimate; spec forbids treating it as exact; calibration turns it into a fitted value | Accepted |
| D-008 | **Seed-san (VirtualCast, VRM Public License 1.0)** as default character; no Hatsune Miku assets | No legally redistributable Miku model; Seed-san meta: redistribution + modification + commercial allowed, credit required (credited in UI/README/ATTRIBUTION) | Accepted |
| D-009 | **Procedural skeletal motions authored in code** (no mocap files) | No licensed dance clip available; original, tiny, works offline; imported GLB clips also supported | Accepted |
| D-010 | Single WebGL canvas + scissor, one scene graph | Halves context/memory cost vs two canvases; required by spec option | Accepted |
| D-011 | **No THREE.Fog / no view-space-z effects** | Visual test showed a brightness seam at the fold: fog depth is measured along each camera's own normal, which differs per plane. Any depth cue must use world distance to the eye | Accepted (found by testing) |
| D-012 | Custom service worker + build-time manifest injection instead of Workbox | Full control over verification ("OFFLINE READY" only when every entry is present); zero runtime deps | Accepted |
| D-013 | SW cache matching uses **`ignoreVary: true`** | Found by offline test: server sent `Vary: Origin`; module scripts are CORS requests with Origin → strict match missed every asset offline. Assets are same-origin & content-versioned, so ignoring Vary is safe | Accepted (found by testing) |
| D-014 | Tracking status events are emitted **only on change** | Found by test: re-emitting "searching" every inference frame rebuilt the open UI sheet ~30×/s, making buttons unclickable | Accepted (found by testing) |
| D-015 | Pixel ratio capped at 2.0 (Duo native ≈3) at top quality | Fill-rate: ~44 % fewer pixels; sharpness loss small at 430 ppi | Accepted, device tune pending |
| D-016 | Vite 8 + TypeScript 5.9, three 0.187, three-vrm 3.6.1, Vitest 5, Playwright 1.65 — all exact-pinned | Current stable at 2026-12; spec requires pinning | Accepted |
| D-017 | Non-foldables use **single-plane window mode** (one vertical screen, stage behind/below) | Same math with one plane; satisfies compatibility requirement without faking a fold | Accepted |
| D-018 | No independent reviewer agent was used | Per spec §16, not claiming independent review. Math verified by unit tests + in-browser matrix tests + visual evidence only | Recorded |
