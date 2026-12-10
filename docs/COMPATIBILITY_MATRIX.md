# COMPATIBILITY MATRIX

Statuses: **SUPPORTED** (documented + shipping) · **EXPERIMENTAL** (behind flag / preview) · **UNSUPPORTED** · **UNVERIFIED** (no reliable source or not device-tested).
Research date 2026-12-10. "Our status" is what this repo has proven; nothing below is DEVICE-verified yet.

## Hinge angle (A2 checklist)

| # | Question | Safari / GitHub Pages | Home-Screen PWA | Capacitor WKWebView + native plugin | Native UIKit / SwiftUI |
|---|---|---|---|---|---|
| 1 | Continuous physical angle? | **UNSUPPORTED** | **UNSUPPORTED** | via plugin → **UNVERIFIED** (not built) | **UNVERIFIED first-hand** (Apple reference not retrieved): third-party write-ups + compiled plugin source show iOS 27.1 `UIHingeInteraction`→`UIHinge.angle` (CGFloat rad); SwiftUI `onHingeChange`→`DeviceHinge.angle` |
| 2 | Only folded/continuous state? | Yes — Device Posture `folded`/`continuous` (**EXPERIMENTAL**, flag) | same (UNVERIFIED in standalone) | plugin also gives status | `.closed/.partiallyOpen/.fullyOpen` (+`.unknown` in UIKit) |
| 3 | Two-screen viewport geometry? | Viewport Segments (**EXPERIMENTAL**, flag) | UNVERIFIED | plugin reserved regions (incl. camera region) — UNVERIFIED | arrangement / reserved-region APIs |
| 4 | Special permission / flags? | Feature flags for posture/segments | same | none known for hinge | none known |
| 5 | Supported in Safari? | posture/segments only | — | — | — |
| 6 | Supported in PWA? | UNVERIFIED (same WebKit expected) | — | — | — |
| 7 | Supported in WKWebView? | — | — | only through a native bridge | — |
| 8 | Native-only? | — | — | — | the continuous angle: **yes** |
| 9 | Apple Developer account? | no | no | Xcode + Apple ID; personal team for local install; paid for TestFlight/App Store | same |
| 10 | Reliable change event? | posture `change` only | — | plugin `hingeAngleChange` fires on CHANGE only → app adds a 500 ms `getHingeAngle()` heartbeat; rate = system policy (third-party quote of Apple doc comment) | interaction update closure / `onHingeChange` |
| — | DeviceMotion / DeviceOrientation (for P2) | SUPPORTED (permission on user gesture); **which half of the body hosts the sensor on iPhone Duo: UNVERIFIED** | UNVERIFIED | SUPPORTED | Core Motion: no public hinge sensor (private `CMAngleManager` must not be used) |

Sources: WebKit Safari 27.1 notes (https://webkit.org/blog/18486/webkit-features-for-safari-27-1/); capacitor-foldable source (https://github.com/erkamyaman/capacitor-foldable — `ios/Sources/FoldablePlugin/UIKitFoldSource.swift`, `src/definitions.ts`, v9.1.1, MIT); third-party API write-ups (bleepingswift.com onHingeChange, heynavid.com/duo/developers, artemnovichkov/iPhone-Duo-by-Examples). Apple's own `UIHinge` reference page was **not** retrieved — names/signatures were confirmed from compiled plugin source, not Apple docs.

## Under-display camera (B2)

| Item | Status | Evidence |
|---|---|---|
| Inner UDC hardware | Apple spec: under-display FaceTime camera, ƒ/1.8, **Center Stage**, 1080p @ 30/60 fps; **resolution (MP) and FOV not published** | apple.com/iphone-duo/specs; macobserver.com coverage |
| Outer front camera | 12 MP Center Stage, ƒ/2.2, up to 4K | same |
| Safari can open the inner UDC | **UNVERIFIED** (getUserMedia SUPPORTED in Safari; which front camera `facingMode:user` maps to when unfolded is unknown) | device test DA-UDC-1 |
| `enumerateDevices` labels on Duo | UNVERIFIED | device test |
| `getSettings` / `getCapabilities` | SUPPORTED in Safari (values per device UNVERIFIED) | app logs actual values |
| `applyConstraints` | SUPPORTED (we restart the stream instead for robustness) | — |
| Center Stage applied to Safari streams | **UNVERIFIED** — no WebKit/Apple doc found; no web API to query/disable it found | Framing Integrity Test measures it on device |
| Center Stage user toggle | Exists in Control Center for native video apps (iPad docs); availability for Safari **UNVERIFIED** | device test |
| 60 fps input in Safari | UNVERIFIED (profile D requests it; actual logged) | device test |
| System brightness control from web | **UNSUPPORTED** | — |

## Feature matrix by runtime

| Feature | Safari | PWA | Capacitor wrapper |
|---|---|---|---|
| Dual-plane projection | ✅ (tested in WebKit emulation) | ✅ expected | ✅ same bundle |
| Live hinge angle | ❌ (manual / fixed / IMU estimate) | ❌ | ✅ P1 — **UNVERIFIED, not built** |
| Tabletop IMU estimate | ⚠️ UNVERIFIED (self-validating wizard) | ⚠️ | ⚠️ |
| UDC face tracking | ⚠️ DEVICE_VALIDATION_PENDING | ⚠️ | ⚠️ (+ potential native camera control, not implemented) |
| Offline | ✅ SW (Chromium-tested) | ✅ expected; iOS may evict | ✅ bundled |

## Directive 02 — device-recognition signals (Safari, iPhone Duo)
| Signal | Status | Note |
|---|---|---|
| `screen.width/height` | **UNRELIABLE** (third-party: stays at folded 466 after unfolding) | not used for recognition |
| `innerWidth/innerHeight`, `visualViewport` | SUPPORTED | inner portrait width 669; height shortened by toolbars (825–902) |
| `devicePixelRatio` | 3 (MEASURED, simulator) | |
| Exact device model | **UNSUPPORTED** on the web | one-tap confirmation |
| `screen.orientation.type` | SUPPORTED in Safari ≥ 16.4 (UNVERIFIED on Duo) | camera-half up/down |
