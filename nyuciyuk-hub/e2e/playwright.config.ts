import { defineConfig, devices } from '@playwright/test';

// The suite runs inside the compose network and talks to Caddy as http://hub:8080 (see compose.e2e.yml).
const BASE_URL = process.env.BASE_URL ?? 'http://hub:8080';

const desktop = {
  ...devices['Desktop Chrome'],
  viewport: { width: 1440, height: 900 },
};
// iPhone-sized viewport rendered by Chromium (no WebKit in this suite).
const mobile = {
  ...devices['Desktop Chrome'],
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent: devices['Pixel 7'].userAgent,
};

export default defineConfig({
  testDir: './tests',
  outputDir: './output/test-results',
  // App state (PINs, sessions, data) is shared through the stack, so everything runs in one worker, in order.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    ['html', { outputFolder: './output/report', open: 'never' }],
  ],
  use: {
    baseURL: BASE_URL,
    locale: 'en-US',
    timezoneId: 'Asia/Jakarta',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    // Full Chromium (new headless) rather than the headless shell: it honours the secure-origin flag below.
    channel: 'chromium',
    launchOptions: {
      // Service workers need a secure context; plain http://hub:8080 is not one by default.
      args: [`--unsafely-treat-insecure-origin-as-secure=${BASE_URL}`],
    },
  },
  projects: [
    { name: 'hub-desktop', testMatch: ['hub.spec.ts', 'redirects.spec.ts'], use: desktop },
    { name: 'hub-mobile', testMatch: ['hub.spec.ts'], use: mobile },
    // Each app spec starts from an empty database: the first visit creates the PIN.
    { name: 'apps', testMatch: ['balance.spec.ts', 'kartu.spec.ts', 'garasi.spec.ts'], use: desktop },
    { name: 'cross-app', testMatch: ['cross-app.spec.ts', 'suite-lang.spec.ts', 'suite-theme.spec.ts', 'suite-hide.spec.ts', 'shared-limit.spec.ts', 'installments.spec.ts', 'select-sum.spec.ts', 'settings.spec.ts', 'backup.spec.ts', 'update.spec.ts'], use: desktop, dependencies: ['apps'] },
    { name: 'visual-desktop', testMatch: ['visual.spec.ts'], use: desktop, dependencies: ['cross-app'] },
    { name: 'visual-mobile', testMatch: ['visual.spec.ts'], use: mobile, dependencies: ['visual-desktop'] },
  ],
});
