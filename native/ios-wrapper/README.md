# Optional native iOS wrapper (Capacitor) — WP-HINGE P1

**Status: CODED (configuration + bridge contract only) · NOT BUILT · DEVICE_VALIDATION_PENDING.**
The machine that produced this repo has no Xcode (`xcodebuild` unavailable), so nothing here has
been compiled, signed, installed or run. Do not treat the native hinge reading as working until
the device evidence below exists.

## Why it exists
Research (2026-12-10, see `docs/RISKS.md`): a **continuous hinge angle exists only natively** —
UIKit `UIHingeInteraction` → `UIHinge.angle` (CGFloat radians; iOS 27.1+), SwiftUI
`onHingeChange` → `DeviceHinge.angle`. Safari / Home-Screen PWA get only Device Posture
(`folded`/`continuous`, behind a feature flag). The Capacitor bridge cannot be used from
Safari or the GitHub Pages URL.

## Architecture
- Same TypeScript core, same Vite bundle (`BASE_PATH=/`), bundled locally into `www/` (no remote URL).
- Bridge plugin: [`@erkamyaman/capacitor-foldable`](https://github.com/erkamyaman/capacitor-foldable) 9.1.1 (MIT).
  Verified from its source: `UIKitFoldSource.swift` attaches a `UIHingeInteraction` and converts
  `UIHinge.angle` radians → degrees (0 closed, 180 flat = our convention); JS API
  `getHingeAngle()` + `addListener('hingeAngleChange')`.
- In the web core, `src/hinge/providers.ts → NativeHingeProvider` uses it only when
  `Capacitor.isNativePlatform()` and platform `ios` and the plugin returns a non-null angle.
- `limitsNavigationsToAppBoundDomains` + no `server.url`: the WebView loads only the bundled assets.

## Build (needs a Mac with Xcode 27.1+ and an Apple ID; Owner approval for signing)
```bash
cd native/ios-wrapper
npm ci
npm run build:web          # builds the shared web core into www/ (base "/")
npx cap add ios            # first time only
npx cap sync ios
```
Then in `ios/App/App/Info.plist` add:
```xml
<key>NSCameraUsageDescription</key><string>Head tracking runs on this device only; frames are never saved or uploaded.</string>
<key>NSMotionUsageDescription</key><string>Optional tabletop hinge-angle estimate.</string>
<key>WKAppBoundDomains</key><array><string>localhost</string></array>
```
`npx cap open ios` → select the iPhone Duo → Run (free personal-team signing works for local
installs; TestFlight/App Store need a paid account and explicit Owner authorisation).

## Device evidence required before marking P1 VERIFIED (AC-H09)
1. Diagnostics → HINGE shows `Native API AVAILABLE`, source `DIRECT_SENSOR_READING (P1-native)`.
2. Screen recording: fold 90° → 180°; the angle readout follows; update rate (Hz) noted.
3. Compare against a physical reference (protractor / digital angle gauge) at 90/105/120/135/150/180°; record error.
4. Export diagnostics JSON.
