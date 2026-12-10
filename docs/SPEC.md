# SPEC — Spatial Hologram Web App

Version 1.0 · 2026-12-10 · Methodology: Spec-Driven Development

## 1. Mission

A GitHub-Pages-hosted web app that turns a **half-folded iPhone Duo** into a miniature virtual stage. The front camera tracks one viewer's eyes; both display halves are rendered as two **physical projection planes** in one shared world with **generalized off-axis perspective projection**, so a 3-D character appears to stand on the lower display.

This is a **single-viewer perspective illusion** (motion parallax + correct perspective), **not** a hologram: no stereo, no light field, content cannot leave the physical display edges.

## 2. Target platforms

| Tier | Platform | Mode |
|---|---|---|
| Primary | iPhone Duo inner display, portrait (fold runs left↔right), Safari 27.x / Home-Screen PWA | Dual plane |
| Compatible | Normal iPhone, iPad, desktop Chrome/Safari/Firefox | Single plane ("window") |
| Testable | Any device in Dual mode via manual calibration | Dual plane (simulated fold) |

Verified device facts (sources in `RISKS.md` §Research): iPhone Duo inner panel 1878×2670 px @ 430 ppi, book-style fold; WebKit-published inner viewport 669×902 CSS (portrait). **DPR = 3 is inferred, not published.** Device Posture API and Viewport Segments API ship in Safari 27.1 **behind feature flags (off by default)**. **No web API reports the hinge angle.**

## 3. Functional requirements

| ID | Requirement |
|---|---|
| F-01 | Front-camera capture (`getUserMedia`, `facingMode:user`), on-device only |
| F-02 | Face landmark tracking (MediaPipe Face Landmarker, WASM, same-origin assets) |
| F-03 | Eye-midpoint X/Y/Z estimate in metres; distance from IPD + FOV pinhole model |
| F-04 | Mirroring, frame rotation, camera offset/pitch/FOV calibration |
| F-05 | Temporal smoothing (One Euro filter), jitter suppression |
| F-06 | Face loss: hold 0.5 s, ease to default view over 1.2 s; explicit "face lost" status |
| F-07 | Low-light detection (frame luminance) and warning |
| F-08 | Multiple faces: follow the previously tracked viewer, else the closest |
| F-09 | Three tracking modes, always labelled: LIVE CAMERA / MANUAL SIMULATION / STATIC VIEW |
| F-10 | Generalized perspective projection (Kooima) per display plane, shared world + shared eye |
| F-11 | Dual plane geometry from hinge angle, fold position, physical scale, hinge gap |
| F-12 | Fold position from Viewport Segments API when available → calibrated → estimated |
| F-13 | Calibration UI: hinge angle (+ presets 90/105/120/135/180), fold line drag, mm/px (card ruler), world scale, hinge gap, camera X/Y/pitch/FOV/rotation/mirror, IPD, distance capture, smoothing; persisted; reset |
| F-14 | Scene 01 Geometry Lab: cubes, sphere, floor grid, axes, in-plane fiducials, objects crossing the fold, pit below the lower display, 1 cm ruler |
| F-15 | Scene 02 Holographic Dancer: licensed anime-style VRM, skeletal procedural dances + idle, contact shadow, glowing stage, particles, floor reflection, light beams |
| F-16 | Scene 03 Spatial Companion: idle, eye + head follow viewer, tap interaction (ray from eye through the physical display point) |
| F-17 | Local model import (VRM/GLB/glTF), failure keeps previous model |
| F-18 | UI: onboarding, camera explanation, calibration, scene switch, play/pause, motion select, quality, import, immersive mode, diagnostics; hideable |
| F-19 | Diagnostics overlay: FPS, frame time, tracking Hz, inference ms, software latency, confidence, eye position, hinge angle, segments, render res, mode, API availability |
| F-20 | PWA: manifest, service worker, versioned precache, OFFLINE READY only after verification, update prompt |
| F-21 | Diagnostics export (local JSON) for device acceptance |

## 4. Non-functional requirements

| ID | Requirement |
|---|---|
| N-01 | All computation on-device; no backend, no paid API, no external AI inference |
| N-02 | No camera image leaves memory; no recording; no biometric storage; no analytics |
| N-03 | All runtime assets same-origin (GitHub Pages); no CDN needed at runtime |
| N-04 | Pinned dependency versions (exact) |
| N-05 | Performance targets (to be MEASURED on device): 60 FPS (min 30), tracking ≥ 20 Hz, software latency < 100 ms, 15-min run without memory growth |
| N-06 | Adaptive degradation order: particles → shadows → reflections → resolution → (post FX: none) → tracking rate; projection geometry never degraded |
| N-07 | Works without experimental flags (manual calibration path) |
| N-08 | Modular: independent, testable engines (see ARCHITECTURE.md) |
| N-09 | Safe-area / Dynamic Island / toolbar aware layout; no horizontal overflow |

## 5. Coordinate system (normative)

World, metres, right-handed. **Origin = centre of the hinge line.** +X = viewer's right along the hinge. +Y = up, perpendicular to the lower (table) display. +Z = towards the viewer across the lower display.

- Lower display: plane y = 0, z ∈ [g, g + D_lower].
- Upper display: from the hinge along **u(φ) = (0, sin φ, −cos φ)**, φ = 180° − θ.
- **θ = interior hinge angle** between the two display surfaces: 180° = flat, 90° = upper display vertical. (The exterior angle 360° − θ is never used.)
- Camera space (tracking): +x display-right, +y display-up, +z out of the upper display; mapped to world by the camera's calibrated position on the upper display and the upper display basis (with optional pitch).

## 6. Projection model (normative)

For each display with corners pa (lower-left), pb (lower-right), pc (upper-left) as seen by the viewer and eye pe:

```
vr = |pb−pa|, vu = |pc−pa|, vn = |vr × vu|
va = pa−pe, vb = pb−pe, vc = pc−pe, d = −(va·vn)
l = (vr·va)·n/d, r = (vr·vb)·n/d, b = (vu·va)·n/d, t = (vu·vc)·n/d
P = frustum(l,r,b,t,n,f) · Mᵀ · T(−pe),  M = [vr vu vn]
```

Consequence (tested): any world point ON a display plane maps to its own physical pixel for every eye position; the hinge line maps to the shared edge of both viewports at the same x → geometric continuity across the fold.

## 7. Out of scope (v1)

True holography/stereo; multi-viewer correctness; hinge-angle sensing (no API exists); audio/music (no licensed track); WebGPU path.
