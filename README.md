# Spatial Hologram — head-tracked dual-plane stage for foldable phones

**Live:** https://penny323mo.github.io/spatial-hologram-webapp/

A half-folded **iPhone Duo** becomes a tiny virtual stage: the front camera tracks your eyes, and both halves of the inner display are rendered as two physical windows into one 3-D world using **generalized off-axis perspective projection** (Kooima). A character appears to stand on the lower display and stays put as you move your head.

> Honest scope: this is a **single-viewer perspective illusion** (motion parallax + correct perspective), not a hologram. It is only correct for one viewer's eye position and cannot draw outside the physical displays.

Everything runs on-device: no server, no paid API, no external inference. Camera frames never leave memory. After first load it works **offline** (PWA).

## Quick start (on the phone)
The interface is in Traditional Chinese (Cantonese).
1. Open the live URL on the **inner display in portrait** (the fold runs left↔right), half-folded, one half flat on the table.
2. **開始設定**: device → placement → camera side → fold angle → crease line → quick visual calibration (four short steps; keep looking at the line and tap the picture when it is straight). No camera: **先試模擬模式**.
3. **開始體驗** → 揀場景 → 揀角色同動作 → 體驗設定 → **開始展示**.
4. In the show: 返回 · 暫停 · 切換 · 更多 · 隱藏; a tap on empty space hides / shows the controls. The screen is kept on where the browser allows it.
5. **設定**: quality, frame rate, 重新校準 / 進階校準, 匯出診斷報告, 匯出校準摘要, credits, developer mode (engineering scenes, sliders, diagnostics).
6. A new version installs in the background and is offered: 「有新版本可以用」 → 重新載入 (also in 設定).

The stored calibration belongs to the inner display in portrait. In landscape or on the outer display it is kept, but it only applies again when that view is back.

Full device test procedure: [`docs/DEVICE_ACCEPTANCE.md`](docs/DEVICE_ACCEPTANCE.md).

### Do I need Safari experimental flags?
No. Without flags, the fold position is estimated and fine-tuned with the draggable line, and the hinge angle is set manually (no web API exposes it in any mode). With **Device Posture API** + **Viewport Segments API** enabled (Safari 27.1 feature flags), the fold position is read from `window.viewport.segments`.

### Hinge angle & under-display camera (Addendum 01)
These controls are in developer mode (設定 → 開發者模式).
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
Code: MIT. Characters: **“Seed-san” © VirtualCast, Inc.** (VRM Public License 1.0), “Mint” (recoloured pixiv VRoid sample AvatarSample_B), “千駄ヶ谷 篠”, “Vivi”, “Vita”, “Darkness Shibu” (pixiv VRoid, CC0) — shown in the app under 設定 → 授權. Face model & runtime: Google MediaPipe (Apache-2.0). three.js, three-vrm (MIT). Details: [THIRD_PARTY.md](THIRD_PARTY.md), [docs/ASSETS.md](docs/ASSETS.md). Concept inspired by Jacky (@alstroemeria_ca), “Adjacent Possibilities” — no assets used.
