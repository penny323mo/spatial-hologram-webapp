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

---

## 8. Addendum 01 — WP-HINGE & WP-UDC (integrated 2026-12-10)

Priority (D1): P0 projection · P1 UDC live tracking · P2 camera calibration · P3 manual hinge · P4 automatic hinge · P5 camera+hinge fusion · P6 low light · P7 native wrapper · P8 visual/perf.
Original requirements and acceptance thresholds are unchanged.

### 8.1 Angle convention (normative, all modules)
**0° = fully closed · 90° = displays perpendicular · 180° = flat.** Platform values are converted by adapters (`fromRadians` for UIKit `UIHinge.angle`, `fromExterior` for exterior-angle platforms). Invalid input (NaN, ±Infinity, non-numbers, > 10° outside range) is rejected; mildly out-of-range values are clamped.

### 8.2 Functional requirements — WP-HINGE
| ID | Requirement |
|---|---|
| H-01 | Unified `HingeAngleProvider` interface; projection core never calls a platform API |
| H-02 | Providers: P0 Web native (only if a web API truly gives a continuous angle) · P1 Native iOS via Capacitor bridge · P2 Tabletop IMU estimate · P3 Manual · P4 Fixed |
| H-03 | Runtime selection of the most reliable AVAILABLE provider; modes Auto / Direct / Tabletop IMU / Manual / Fixed; user override persists |
| H-04 | Every sample: angleDegrees, source (DIRECT_SENSOR_READING / ESTIMATED_ANGLE / MANUALLY_CALIBRATED / FIXED_ANGLE / UNAVAILABLE), timestamp, confidence, isEstimated, isCalibrated, isStale, availabilityStatus |
| H-05 | Sensor smoothing (One Euro), stale detection (> 600 ms), failure (> 2.5 s) → hold last reliable angle, announce, blend (0.9 s) to fallback — never silent |
| H-06 | Hinge change updates: both planes, normals, hinge transform, camera position + extrinsics, eye transform, both view & projection matrices — from ONE per-frame snapshot |
| H-07 | Timestamped angle history; camera frames are fused with θ at capture time |
| H-08 | Tabletop IMU: calibration wizard (flat → 90° → verify 135°); refuses if gravity does not follow the upper display; at-rest guard; orientation-change invalidation |
| H-09 | Calibration UI: mode, live angle/source/confidence/calibration/rate/age, presets 90/105/120/135/180 + custom 0–180, recalibrate, reset |

### 8.3 Functional requirements — WP-UDC
| ID | Requirement |
|---|---|
| U-01 | Camera enumeration after permission; user identifies inner/outer/other by previewing (never assumes `facingMode:user` = inner) |
| U-02 | Camera selection AUTO / INNER / OUTER / OTHER / specific device; only existing devices shown |
| U-03 | Lifecycle: denied, revoked, interrupted (track mute), occupied (NotReadable), ended, background/foreground, devicechange, posture change → re-verify active camera and calibration validity |
| U-04 | Resolution profiles A 320×240@30 · B 640×480@30 (default) · C 1280×720@30 · D 640×480@60 — requests only; actual values from `getSettings()` displayed and logged |
| U-05 | Per-camera profile: plane association, offset, pitch, FOV, k1 distortion, rotation, mirror, depthScale, calibrated flag/date, version; a different camera never inherits another's calibration |
| U-06 | Framing Integrity Test (Center Stage / auto-framing / digital crop): background-motion analysis while the viewer moves; verdict PASS_FIXED_FOV / DYNAMIC_CROP_DETECTED / INCONCLUSIVE; detection lowers confidence |
| U-07 | Low light: luminance monitor; optional brightness normalisation with per-mode A/B detection statistics |
| U-08 | Face light OFF / LOW / MEDIUM / AUTO (threshold, hysteresis, dwell, min interval 3 s, smooth transition, max 0.55); camera keep-out patch none/black/dim |
| U-09 | Metrics: detection rate, loss count, recovery time, landmark jitter (estimated mm), capture FPS (rVFC), dropped frames, tracking Hz, inference ms |

### 8.4 Fusion (C1)
`SpatialPoseFusion`: eye_world = CameraToWorld(pose(θ(t_capture)))·eye_camera(t_capture). World is anchored to the lower display. Lost tracking holds the eye in world space. Scenarios FUSION-01…07 are specified in ACCEPTANCE_CRITERIA.md.

### 8.5 Targets (measured, never pre-declared)
Direct angle error ≤ 2°, IMU ≤ 3° (verified tabletop pose), angle update ≥ 20 Hz, angle→geometry software latency ≤ 50 ms; tracking 30–80 cm, ±30° horizontal, ≥ 25 Hz, availability ≥ 95 %, static jitter ≤ 5 mm (needs physical reference), tracking→render < 100 ms software, motion-to-photon < 60 ms (needs physical measurement).

---

## 9. Corrective Directive 02 (2026-12-10) — Owner acceptance FAIL → recovery
Owner verdict on v1: PRODUCT_ACCEPTANCE = REJECTED, AC-F04 = FAIL. Product goal re-established: *place a half-folded iPhone Duo on a table, open the app, allow the camera, follow simple prompts — and see a small 3-D object that appears to stand on the lower display.* iPhone Duo first; other devices are compatibility modes.

| ID | Requirement |
|---|---|
| R-01 | Multi-signal device recognition with confidence; one-tap confirmation; a confirmed Duo never falls back to single plane |
| R-02 | Versioned, sourced physical device model (DEVICE_PHYSICAL_MODEL.md) incl. bend radius |
| R-03 | Off-centre camera mount (half / side / inset / from-fold), 180° rotation, never x = 0 unconfirmed |
| R-04 | Spatial Setup Assistant (AUTOMATIC_CALIBRATION.md); sliders only in Developer Mode |
| R-05 | Derived recommended hinge angle and Optimal Viewing Volume (incl. binocular conflict) |
| R-06 | Readiness engine (PASS/ADJUST/UNVERIFIED/UNAVAILABLE/FAIL), one instruction, hysteresis, stability window, guided vs sensor READY |
| R-07 | SCENE 00 Spatial Illusion Proof (P01–P04) as default scene |
| R-08 | Independent reference ray-caster + Virtual Observer reconstruction + fault injection + binocular report |
| R-09 | One-tap spatial diagnostics report (numbers only) with 10 s local recording |
| R-10 | Live verification with real assertions only, build SHA |

## 10. Corrective Directive 03 (2026-12-11) — Owner device test #2 FAIL
Owner result on `f09b3ea`: GATE-R7 = FAIL (OWNER OBSERVATION); PRODUCT_ACCEPTANCE = REJECTED. Details and
design: [DIRECTIVE_03_RECOVERY.md](DIRECTIVE_03_RECOVERY.md).
| ID | Requirement |
|---|---|
| D3-01 | Axis calibration is a motion- and stability-driven state machine (centre, left, return, right, return, independent validation); timers never complete a phase; one sample per camera frame |
| D3-02 | Calibration is rejected (nothing saved) when data are insufficient, contradictory or the validation moves the wrong way; never a confident wrong direction |
| D3-03 | Sign convention: viewer LEFT ⇒ world eye X decreases, RIGHT ⇒ increases, UP ⇒ world Y increases, verified end-to-end against an independent physical image model |
| D3-04 | Direction self-check (方向正確 / 方向相反 / 重新校準); "reversed" reruns calibration, never flips a sign; axis calibration carries a method version; older versions are invalidated, other settings kept |
| D3-05 | Reference Stage is the default scene: backdrops 原片風格 (surface dots) / 純黑 / 空間點陣 (world) / 混合點陣 (hybrid) as WebGL world-space points; switching keeps object, eye, calibration, hinge and scale |
| D3-06 | Hero: static licensed character (no dance, blink, gaze/head follow, auto-turn), dancing character, geometry objects — one-tap switch |
| D3-07 | READY requires measured latency, lighting, camera identity, a combined 3-D position score ≥ GOOD_SCORE and a valid axis calibration; never in simulation; skip never shows "ready" |
| D3-08 | Live verification reaches the dual-plane state through the consumer flow only |
| D3-09 | Lens-to-fold uncertainty handled by a perceptual straight-line alignment step and reported provenance |
| D3-10 | Virtual Observer: same C→L→C→R→C path for correct / reversed / no tracking / camera offset / black / reference / hybrid, with ground truth, MP4 output, and asserted detection of a left/right reversal |
