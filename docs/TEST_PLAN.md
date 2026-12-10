# TEST PLAN

## Layers

| Layer | Tool | Files | Runs in |
|---|---|---|---|
| Unit (math, estimator, filter, calibration, layout) | Vitest 5 (Node) | `tests/unit/*.test.ts` | local + CI |
| In-browser projection (real three.js cameras) | Playwright | `tests/e2e/projection.spec.ts` | Chromium + WebKit |
| Scenes, interaction, import | Playwright | `tests/e2e/scenes.spec.ts` | Chromium + WebKit |
| Robustness: permission, camera stop, context loss, background, resize, persistence, offline, cache invalidation | Playwright | `tests/e2e/robustness.spec.ts` | Chromium (+WebKit where deterministic) |
| UI layout / onboarding / overflow | Playwright | `tests/e2e/ui-layout.spec.ts` | Duo-viewport Chromium & WebKit, iPhone 15 Pro WebKit emulation, desktop Chromium |
| Live deployment | Playwright script | `scripts/verify-live.mjs` | against public URL |
| Physical device | Human procedure | `DEVICE_ACCEPTANCE.md` | iPhone Duo |

## Commands

```bash
npm ci
npm run typecheck
npm test                 # unit
npm run build
npx playwright install chromium webkit
npx playwright test      # e2e (starts `vite preview`)
LIVE_URL=https://penny323mo.github.io/spatial-hologram-webapp/ npm run verify:live
```

Evidence screenshots: `test-results/evidence/*.png`; HTML report: `playwright-report/`; JSON: `test-results/results.json`; live: `test-results/live/`.

## What automated tests do NOT prove

- **Desktop WebKit, emulated mobile viewports and synthetic cameras are not iPhone Safari.** Touch, Safari toolbars, under-display camera, real GPU, memory limits and thermal throttling are untested by CI.
- Headless browsers use software/ANGLE GL — FPS numbers from CI are meaningless for the device.
- The synthetic Chromium camera contains no face: live-face accuracy is verified only on device.
- Three Chromium-only tests are **skipped on WebKit** (fake camera flags, offline emulation with SW, deterministic permission denial) — that is a tooling limitation, recorded, not a pass.
- The "background" test emulates `visibilitychange`; real iOS suspension behaviour is device-pending.
