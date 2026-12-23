# ARCHITECTURE

## Module map (spec §5 → code)

| Engine | Path | Responsibility | Tests |
|---|---|---|---|
| A Camera Engine | `src/camera/camera-engine.ts` | getUserMedia lifecycle, permission/ended/background resume | e2e robustness |
| B Face Tracking Engine | `src/tracking/face-tracker.ts` | MediaPipe Face Landmarker (WASM, lazy, same-origin), CPU/GPU delegate with fallback | e2e synthetic camera |
| C Head Position Estimator | `src/tracking/head-estimator.ts`, `one-euro.ts` | landmarks → eye XYZ (pinhole/IPD), mirror/rotation, yaw correction, multi-face selection, depth fit, One Euro filter | unit `tracking.test.ts` |
| — Tracking Manager | `src/tracking/tracking-manager.ts` | 3 modes, decoupled tracking loop (rVFC/timer), loss handling, low light, stats | e2e |
| D Spatial Calibration Engine | `src/calibration/calibration.ts` | parameters, device profiles, validation/clamping, persistence | unit `calibration-layout.test.ts` |
| E Device Geometry Engine | `src/core/geometry/device-geometry.ts`, `layout.ts`, `src/device/capabilities.ts` | fold geometry, CSS segments → physical planes, camera pose, API detection | unit + e2e |
| F Off-Axis Projection Engine | `src/core/math/kooima.ts`, `src/render/off-axis-camera.ts` | Kooima generalized perspective; three.js camera binding | unit `kooima.test.ts` + e2e projection |
| G Dual-Plane Renderer | `src/render/dual-plane-renderer.ts` | one canvas, one scene, per-plane scissor/viewport/camera, context loss | e2e |
| H Character Animation Engine | `src/character/*` | VRM/GLB load + normalise, procedural skeletal motions, clips, expressions, look-at, head follow, reactions | e2e scenes |
| I Lighting & Effects Engine | `src/scenes/stage.ts` | shader floor, planar reflection, blob/shadow-map shadows, beams, particles | visual evidence |
| J Adaptive Performance Engine | `src/perf/adaptive-performance.ts` | frame timing, quality ladder in mandated order | — (device pending) |
| K User Interface | `src/ui/*` | dock, sheets, onboarding, calibration panel, sim pad, fold line | e2e ui-layout |
| L PWA & Offline Engine | `public/sw.js`, `src/pwa/offline.ts`, `vite.config.ts` plugin | precache list + content hashes injected at build; cache-first app shell (page and files are always one version); an update re-uses unchanged files, checks every download and is offered to the user | e2e `review-2026-12-22` |
| M Diagnostics & Telemetry | `src/diagnostics/telemetry.ts`, `src/ui/diagnostics-overlay.ts` | local-only metrics, overlay, JSON export | e2e |
| Scenes | `src/scenes/*` | Lab / Dancer / Companion behind one `SpatialScene` interface | e2e |
| Orchestrator | `src/app.ts` | wiring only; no math, no DOM layout | — |

## Data flow per frame

```
camera frame ─(rVFC, ≤ targetHz)→ FaceTracker.detect → estimateEye (camera space)
   → cameraToWorld(layout) → OneEuro → TrackingManager.filtered
render rAF ─→ TrackingManager.sample(now) → eye (world)
   → scene.update(dt, eye)  (character world pose fixed; only look-at uses eye)
   → for plane in layout.planes:  Kooima(plane, eye) → scissor viewport → [reflection prepass] → render
```

Tracking runs on its own callback and never inside `requestAnimationFrame`; the renderer only reads the latest filtered sample. Inference is still on the main thread (see DECISIONS D-006).

## Rendering design

- Single `WebGLRenderer` + `autoClear=false`; per plane: `setViewport`/`setScissor` from the CSS segment rect; `OffAxisCamera` with `matrixAutoUpdate=false`, matrices written directly from the Kooima result.
- Shadow map rendered once per frame (`shadowMap.autoUpdate=false`, `needsUpdate` for the first plane only).
- **No view-space-depth effects** (THREE.Fog): view-space z differs between the two cameras and creates a seam at the fold (found by visual test, D-011). Lighting/specular use the world eye position → continuous.
- Floor reflection = mirrored scene matrix pass rendered before the main pass, lower plane only; the translucent stage disc blends over it; the opaque outer floor hides mirrored geometry outside the stage.

## Build & deploy

Vite 8 → `dist/` with base `/spatial-hologram-webapp/`; a build plugin injects the exact file list + SHA-256 content version into `sw.js` and fails the build if injection fails. GitHub Actions: typecheck → unit → build → Playwright (Chromium + WebKit) → upload evidence → deploy Pages.

## Addendum 01 modules

| Module | Path | Responsibility | Tests |
|---|---|---|---|
| Hinge types & math | `src/hinge/types.ts`, `angle-math.ts` | AngleSample model, sanitising/adapters, AngleHistory (timestamp interpolation), IMU model fit/validate/apply, at-rest guard | unit `hinge-fusion.test.ts` |
| Hinge providers | `src/hinge/providers.ts` | P0 web (UNAVAILABLE by research), P1 native Capacitor bridge, P2 tabletop IMU, P3 manual, P4 fixed | e2e `hinge-camera.spec.ts` (P1 via mock bridge) |
| HingeManager | `src/hinge/hinge-manager.ts` | runtime selection, smoothing, stale/fail detection, visible fallback + blend, stats | e2e |
| SpatialPoseFusion | `src/fusion/spatial-pose-fusion.ts` | camera→world at capture-time θ, LayoutCache, FrameSnapshot | unit FUSION-01…07 |
| CameraEngine v2 | `src/camera/camera-engine.ts` | devices, profiles A–D, actual settings/capabilities, mute/ended/revoked/devicechange | e2e synthetic camera |
| Framing integrity | `src/camera/framing-integrity.ts` | background-motion estimator + verdict | unit `udc.test.ts` |
| Face light | `src/ui/face-light.ts` | AUTO controller (hysteresis) + overlay + keep-out | unit + e2e |
| Geometry viz | `src/render/geometry-viz.ts` | developer third-person view of planes/hinge/camera/eye/frusta | e2e |
| Native wrapper | `native/ios-wrapper/` | optional Capacitor iOS shell sharing the same bundle | not built (no Xcode) |

### Per-frame pipeline (Addendum)
```
HingeManager.current(now) ─► θ snapshot ─► LayoutCache(θ, cameraRole) ─► planes + camera pose
   └► AngleHistory (raw, timestamped)
camera frame t_c ─► landmarks ─► eye_camera ─► fuseEye(θ = history.at(t_c)) ─► OneEuro ─► eye_world
render: FrameSnapshot{θ, eye, layout} ─► upper & lower Kooima matrices (same snapshot) ─► draw
```
`App.frame()` creates exactly one `FrameSnapshot` per rAF; both planes and the geometry view read it. If only θ changed, scenes get `updateGeometry()` (fiducials only) — no full rebuild.

### Shared core, two deployments
```
Shared TypeScript core (projection, geometry, tracking, scenes, UI, calibration, diagnostics)
  ├─ GitHub Pages / Safari / PWA  (base /spatial-hologram-webapp/, SW offline)
  └─ Capacitor iOS wrapper        (base /, bundled www/, no SW, + Foldable native plugin → P1)
```

## Directive 02 modules
| Module | Path |
|---|---|
| Device physical model | `src/device/duo-model.ts` |
| DeviceRecognitionEngine | `src/device/device-recognition.ts` |
| Off-centre camera mount | `src/core/geometry/camera-mount.ts` (+ bend in `layout.ts`) |
| Axis auto-calibration | `src/setup/axis-calibration.ts` |
| Viewing volume / hinge recommendation | `src/setup/viewing-volume.ts` |
| Binocular conflict | `src/setup/binocular.ts` |
| Readiness + guidance | `src/setup/readiness.ts` |
| Setup controller (logic) | `src/setup/setup-controller.ts` |
| Consumer UI (繁中) | `src/ui/setup-ui.ts`, `src/ui/setup.css` |
| SCENE 00 | `src/scenes/proof-scene.ts` |
| Virtual Observer (lazy, dev/test) | `src/verify/virtual-observer.ts` |
| Spatial diagnostics report | `src/diagnostics/spatial-report.ts` |
Flow: `App.frame()` → `setup.tick()` (readiness 10 Hz) → `SetupUI.render()`; Developer Mode = `cal.developerMode` (`body.dev`, `?dev=1`).
