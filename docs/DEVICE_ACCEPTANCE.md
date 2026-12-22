# iPhone Duo — Device Acceptance Guide

Goal: verify what automation cannot. Record results in `state/CURRENT.md` (status ACCEPTED or the failure) and attach the exported diagnostics JSON + screen recordings.

> Since Directive 06 the consumer interface has no Calibrate / Tracking / Dancer sheets. The steps below that name them use the
> **developer mode**: 設定 → 開發者模式 (or open the URL with `?dev=1`; leave it with the 關閉 badge). The consumer's own path is in
> the README (Quick start).

## 0. Setup
1. iOS with Safari 27.1+. Optional (to test the experimental path): Settings → Apps → Safari → Advanced → Feature Flags → enable **Device Posture API** and **Viewport Segments API**. Run the tests **both with flags OFF and ON**.
2. Open the live URL in Safari on the **inner display**, portrait (fold runs left↔right).
3. Tap **Settings → Developer diagnostics**. Note: Segments, Posture API, Render res, DPR.

## 1. Physical calibration (Geometry Lab)
1. Calibrate → **Physical scale**: hold a bank card (85.6 mm) to the screen; adjust *mm per CSS px* until the bar matches. Record the value (expected ≈ 0.177 if DPR = 3).
2. Half-fold to ~90° (use a protractor/phone level app on each half if available). Tap **90°**.
3. **Fold line**: if source = `estimated`, drag the magenta line exactly onto the physical crease. Record the CSS Y.
4. Close one eye, hold your head still ~30 cm away. PASS if the floor grid lines look straight across the crease and the cyan rod looks like one straight rod lying on the table.

## 2. Head tracking
1. Tracking → **LIVE CAMERA** → allow camera. Status must read `tracking`.
2. Calibrate → *I am this far (cm)*: measure eye-to-screen with a ruler (e.g. 30 cm), press **Capture**.
3. Move head left/right/up/down/closer. PASS if: in-plane crosses stay pinned to the glass; the sphere and cubes show parallax like real objects; the pit looks like a hole in the lower display.
4. If left/right is inverted → toggle **Mirror X**. If up/down is inverted or axes swapped → change **Frame rotation**. Record the final values.
5. Cover the camera → status `face lost`, view eases back to default. Uncover → resumes.
6. Dim the room → `low light` chip appears.
7. Second person in frame → app keeps following the first viewer.

## 3. Repeat at 105°, 120°, 135°, 180°
For each preset: fold physically to match, tap preset, repeat §1.4 and §2.3. Record PASS/FAIL per angle.

## 4. Character scenes
1. Scenes → Holographic Dancer. PASS if the character appears to stand on the lower display, does not slide when you move your head, and is not cut at the fold.
2. Motion → switch the 3 dances + Idle. Pause/Play.
3. Scenes → Spatial Companion: the character's head/eyes follow you; tap it → greeting.

## 5. Performance (15 minutes)
1. Settings → Quality **Auto**; Dancer; LIVE CAMERA; diagnostics visible.
2. Run 15 minutes. Note FPS, tracking Hz, inference ms, SW latency, Quality level every 5 min; device temperature.
3. Settings → **Export diagnostics JSON** (saves to Files). Attach to the report.
4. PASS targets: ≥30 FPS sustained, ≥20 Hz tracking, SW latency < 100 ms, no reload/crash, Ctx losses = 0.

## 6. PWA & offline
1. Share → **Add to Home Screen**. Launch from Home Screen; repeat camera permission.
2. Wait for **OFFLINE READY**. Enable Airplane Mode, force-quit, relaunch. PASS if app + Dancer load.
3. Background the app 1 min (home), return: rendering and tracking resume.

## 7. Report template
```
Device / iOS / Safari version:
Flags (posture/segments): off | on
DPR / mm-per-px / fold Y / fold source:
Camera: mirror / rotation / FOV / X / Y / pitch / depthScale:
Angles PASS: 90 □ 105 □ 120 □ 135 □ 180 □
Tracking PASS □  Character PASS □  Offline PASS □
15-min: FPS avg/p5 __ / __, tracking __ Hz, latency __ ms, crashes __
Notes / video links:
```

## 8. WP-HINGE (Addendum 01)
- **DA-HINGE-IMU**: Calibrate → Tabletop IMU → *Enable motion sensor* → lower half flat & still → (1) flat 180° capture → (2) fold to 90° (protractor) capture → (3) 135° verify. Record: wizard message (refusal = sensor not in upper half → mark P2 UNSUPPORTED on Duo), validation error (target ≤ 3°), event rate. Then hinge mode *Tabletop IMU*, fold through 90/105/120/135/150/180 and compare readout with the protractor. Repeat in Home-Screen PWA.
- **DA-HINGE-NATIVE** (only if the Capacitor wrapper is built): see `native/ios-wrapper/README.md` evidence list (target ≤ 2°, ≥ 20 Hz).
- **Hinge-only motion (FUSION-02)**: LIVE CAMERA, keep head still on a chin rest/against a wall, slowly fold 100°→140°. PASS if diagnostics *Eye (world)* changes < 1 cm while *Camera world pos* changes several cm. (Requires P1 or a validated P2; with Manual mode the angle does not follow the fold.)

## 9. WP-UDC
- **DA-UDC-1** Unfold, LIVE CAMERA (Auto). Diagnostics → Camera: label, actual resolution/FPS. Cover the under-display camera area with a finger → tracking must drop (proves the inner UDC is the active camera). Tracking → mark *This is inner*.
- **DA-UDC-2** Fold closed → outer display: does the stream switch / end? Record behaviour; reopen; verify role & profile.
- **DA-UDC-3** For profiles A, B, C, D: 2 min each at 40 cm, record detection %, tracking Hz, inference ms, jitter, render FPS.
- **DA-UDC-4** Framing Integrity Test with a textured background, phone on a stand: run test while moving head; also try with Center Stage toggled in Control Center (if offered). Record verdict.
- **DA-UDC-5** Lighting matrix (TEST_PLAN B10).
- **DA-UDC-6** Face Light OFF vs MEDIUM vs AUTO in low light: compare A/B detection % and jitter; also Camera-area patch none/black/dim.
- **DA-UDC-7** 30-minute run (Dancer, LIVE CAMERA, Auto quality); export diagnostics; note temperature, crashes, losses.

## 10. DA-FINAL — stable spatial illusion
Half-fold on a table, LIVE CAMERA with identified inner camera, calibrated hinge (P1 or validated P2 or manual), Dancer scene. Move head ±30° and 30–80 cm; change fold angle. PASS if the character stays standing on the lower display without sliding or seam artefacts. Record a video from behind the viewer's head.
