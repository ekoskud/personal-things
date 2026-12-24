import { readFileSync } from 'node:fs';
import path from 'node:path';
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

const config = defineConfig({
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
    ['json', { outputFile: './output/results.json' }],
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

// One shard of a split run (see run-split.sh): only the tests shards.json lists for it, each entry being the start
// of "<project> <file> <title>". They need the PINs and data `apps` creates but nothing from each other, so
// `apps` runs first in every shard that needs it, always whole (grep does not apply to dependencies).
const shard = process.env.E2E_SHARD;
if (shard) {
  const tests: string[] = JSON.parse(readFileSync(path.join(__dirname, 'shards.json'), 'utf8'))[shard].tests;
  const grepFor = (project: string) => tests
    .filter((t) => t.split(' ')[0] === project)
    .map((t) => new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`));
  const all = config.projects!;
  const own = all.filter((p) => grepFor(p.name!).length > 0);
  const apps = own.some((p) => p.dependencies) ? all.filter((p) => p.name === 'apps') : [];
  config.projects = [
    ...apps,
    ...own.map((p) => ({ ...p, grep: grepFor(p.name!), dependencies: p.dependencies && ['apps'] })),
  ];
}

export default config;
