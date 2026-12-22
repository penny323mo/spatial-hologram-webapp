import { defineConfig, devices } from '@playwright/test';

const BASE = 'http://localhost:4173/spatial-hologram-webapp/';
export default defineConfig({
  testDir: 'tests/e2e',
  // CI macOS VMs have no GPU (software GL): functional flows are slower there. Budget only —
  // no performance assertion depends on it (rates are DEVICE acceptance criteria).
  timeout: process.env.CI ? 240_000 : 90_000,
  fullyParallel: true,
  // CI draws 3-D on the CPU (software GL uses every core): two at once starve each other — control on main 2026-12-22:
  // d05 / d07 failed 27 tests with two workers, 5 with one
  workers: process.env.CI ? 1 : 4,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }], ['json', { outputFile: 'test-results/results.json' }]],
  use: { baseURL: BASE, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: { command: 'npx vite preview --port 4173 --strictPort', url: BASE, reuseExistingServer: !process.env.CI, timeout: 60_000 },
  projects: [
    // Viewport emulation of the iPhone Duo inner display (626×860 CSS, portrait, fold horizontal).
    // NOTE: emulation ≠ real iPhone Safari. See TEST_PLAN.md.
    { name: 'duo-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 626, height: 860 }, deviceScaleFactor: 3, hasTouch: true } },
    { name: 'duo-webkit', use: { ...devices['Desktop Safari'], viewport: { width: 626, height: 860 }, deviceScaleFactor: 2, hasTouch: true } },
    { name: 'iphone-webkit', use: { ...devices['iPhone 15 Pro'] }, testMatch: /ui-layout|boot/ },
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } }, testMatch: /ui-layout|boot/ },
  ],
});
