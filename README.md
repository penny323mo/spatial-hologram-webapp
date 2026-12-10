# Spatial Hologram — head-tracked dual-plane stage for foldable phones

**Live:** https://penny323mo.github.io/spatial-hologram-webapp/

A half-folded **iPhone Duo** becomes a tiny virtual stage: the front camera tracks your eyes, and both halves of the inner display are rendered as two physical windows into one 3-D world using **generalized off-axis perspective projection** (Kooima). A character appears to stand on the lower display and stays put as you move your head.

> Honest scope: this is a **single-viewer perspective illusion** (motion parallax + correct perspective), not a hologram. It is only correct for one viewer's eye position and cannot draw outside the physical displays.

Everything runs on-device: no server, no paid API, no external inference. Camera frames never leave memory. After first load it works **offline** (PWA).

## Quick start (on the phone)
1. Open the live URL on the **inner display, portrait** (fold runs left↔right).
2. Intro → **Enable camera** (or use Simulation/Static).
3. Fold to ~110°, lower half flat on the table. **Calibrate** → pick the hinge preset, drag the magenta fold line onto the crease, match the card ruler.
4. Scenes: **Geometry Lab** (verification), **Holographic Dancer**, **Spatial Companion**.
5. Double-tap empty space or press the eye-slash icon to hide all controls.

Full device test procedure: [`docs/DEVICE_ACCEPTANCE.md`](docs/DEVICE_ACCEPTANCE.md).

### Do I need Safari experimental flags?
No. Without flags, the fold position is estimated and fine-tuned with the draggable line, and the hinge angle is set manually (no web API exposes it in any mode). With **Device Posture API** + **Viewport Segments API** enabled (Safari 27.1 feature flags), the fold position is read from `window.viewport.segments`.

### Hinge angle & under-display camera (Addendum 01)
- **Hinge angle** (Calibrate → Hinge): *Auto* picks the most reliable source — native iOS sensor (only in the optional Capacitor wrapper, `native/ios-wrapper/`, not yet built) → tabletop IMU estimate (calibrate first; UNVERIFIED) → your manual angle → fixed 110°. The source is always shown (sensor / estimated / manual / assumed). **Safari cannot read the real hinge angle.**
- **Camera** (Tracking sheet): list cameras, preview, mark which one is the *inner under-display* camera (each camera keeps its own calibration), pick input profile A–D, run the *Framing integrity* test (detects Center Stage / auto-framing), Face light and low-light options.
- Settings → *Developer diagnostics* (HINGE / CAMERA / FUSION) and *Geometry visualization*.

## Develop
```bash
npm ci
npm run dev          # http://localhost:5173
npm test             # unit tests (projection math, tracking, calibration)
npm run build && npx playwright install chromium webkit && npx playwright test
LIVE_URL=https://penny323mo.github.io/spatial-hologram-webapp/ npm run verify:live
```

## Docs (Spec-Driven Development)
[SPEC](docs/SPEC.md) · [ARCHITECTURE](docs/ARCHITECTURE.md) · [MASTER_PLAN](docs/MASTER_PLAN.md) · [ACCEPTANCE_CRITERIA](docs/ACCEPTANCE_CRITERIA.md) · [TEST_PLAN](docs/TEST_PLAN.md) · [DECISIONS](docs/DECISIONS.md) · [RISKS](docs/RISKS.md) · [STATE](docs/state/CURRENT.md) · [COMPATIBILITY](docs/COMPATIBILITY_MATRIX.md) · [DEVICE_ACCEPTANCE](docs/DEVICE_ACCEPTANCE.md)

## How the projection works (short)
World origin = centre of the hinge. The lower display is the `y=0` plane; the upper display rises from the hinge at the calibrated interior angle θ. Each display is a rectangle (pa, pb, pc) in world space; for eye `pe` the frustum is
`l,r,b,t = (vr·va, vr·vb, vu·va, vu·vc)·n/d`, `P = frustum · [vr vu vn]ᵀ · T(−pe)`.
Because both frusta share the eye and the hinge edge, a point on the hinge projects to the same pixel column on both displays — the image is continuous across the fold for every eye position (unit + in-browser tests at 90/105/120/135/180°).

## Credits & licenses
Code: MIT. Character **“Seed-san” © VirtualCast, Inc.** — VRM Public License 1.0. Face model & runtime: Google MediaPipe (Apache-2.0). three.js, three-vrm (MIT). Details: [THIRD_PARTY.md](THIRD_PARTY.md). Concept inspired by Jacky (@alstroemeria_ca), “Adjacent Possibilities” — no assets used.
