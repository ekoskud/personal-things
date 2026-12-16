import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { APPS, openLocked } from './support/apps';

/*
 * "A new version is available": every front end compares the build id in its <meta name="suite-build"> with the live
 * one and offers a reload. Runs after the app specs, so every app has a PIN; everything happens on the lock screens,
 * because each sign-in counts against Balance's limit per address.
 */
const FRONT_ENDS = [
  {
    name: 'hub',
    version: '/version.json',
    open: async (page: Page) => {
      await page.goto('/');
      await expect(page.getByRole('link', { name: /Garasi/ })).toBeVisible();
    },
  },
  ...APPS.map((app) => ({ name: app.name, version: `${app.path}api/version`, open: (page: Page) => openLocked(page, app) })),
];

const banner = (page: Page) => page.locator('#update-banner');
const pageBuild = (page: Page) => page.locator('meta[name="suite-build"]').getAttribute('content');
const comeBack = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });

/** Fire visibilitychange and wait for the page's version check to finish. */
async function check(page: Page, version: string) {
  const answer = page.waitForResponse((res) => new URL(res.url()).pathname === version);
  await comeBack(page);
  const res = await answer;
  await res.finished();
  return res;
}

for (const fe of FRONT_ENDS) {
  test.describe(`${fe.name}: update banner`, () => {
    test('the live build id is public, never cached and matches the page', async ({ page, request }) => {
      await fe.open(page);
      const res = await request.get(fe.version); // separate client: no cookies, no session
      expect(res.status()).toBe(200);
      expect(res.headers()['cache-control']).toBe('no-store');
      expect(res.headers()['content-type']).toContain('application/json');
      const { build } = await res.json();
      expect(build).toMatch(/^[0-9a-f]{10}$/);
      expect(await pageBuild(page)).toBe(build);
    });

    test('appears only for a newer build; Not now hides it and Update reloads', async ({ page, context }) => {
      await page.clock.install();
      await fe.open(page);
      const build = await pageBuild(page);

      // Same build: the check runs, nothing shows.
      expect(await (await check(page, fe.version)).json()).toEqual({ build });
      await page.clock.runFor(1000);
      await expect(banner(page)).toHaveCount(0);

      // A newer build. Routed on the context, so the mock also holds for requests that pass a service worker.
      const newer = build === '0123456789' ? '9876543210' : '0123456789';
      const isVersion = (url: URL) => url.pathname === fe.version;
      await context.route(isVersion, (route) => route.fulfill({ json: { build: newer } }));
      // At most one check per 30 seconds: coming back too soon postpones the check, it is not lost.
      const answer = page.waitForResponse((res) => new URL(res.url()).pathname === fe.version);
      await comeBack(page);
      await page.clock.fastForward('00:31');
      await answer;
      await expect(banner(page)).toBeVisible();
      await expect(banner(page)).toHaveAttribute('role', 'status');
      await expect(banner(page)).toContainText('A new version is available.');

      // Not now: gone, and it stays away until the page comes back at least 30 minutes later.
      await banner(page).getByRole('button', { name: 'Not now' }).click();
      await expect(banner(page)).toHaveCount(0);
      await page.clock.fastForward('10:00');
      await comeBack(page);
      await expect(banner(page)).toHaveCount(0);
      await page.clock.fastForward('21:00');
      await expect(banner(page)).toHaveCount(0);
      await comeBack(page);
      await expect(banner(page)).toBeVisible();

      // Update reloads the page; with the real answer back there is nothing left to offer.
      await context.unroute(isVersion);
      await Promise.all([page.waitForEvent('load'), banner(page).locator('[data-update="reload"]').click()]);
      await expect(page.locator('meta[name="suite-build"]')).toHaveAttribute('content', build!);
      expect(await (await check(page, fe.version)).json()).toEqual({ build });
      await page.clock.runFor(1000);
      await expect(banner(page)).toHaveCount(0);
    });

    test('a failed or malformed answer is not an update', async ({ page, context, net }) => {
      net.allow(new RegExp(`${fe.version.replace(/[.]/g, '\\.')}$`), 503);
      const bad = [
        { status: 503, json: { build: '0123456789' } },
        { status: 200, json: { build: 'nope' } },
        { status: 200, json: null },
        { status: 200, contentType: 'text/html', body: '<!doctype html>' },
      ];
      let answer = bad[0];
      await context.route((url) => url.pathname === fe.version, (route) => route.fulfill(answer));
      await page.clock.install();
      await fe.open(page);
      for (answer of bad) {
        await check(page, fe.version);
        await page.clock.fastForward('00:31');
        await expect(banner(page)).toHaveCount(0);
      }
    });
  });
}

test('the hub page checks for updates past its service worker', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.route((url) => url.pathname === '/version.json', (route) => route.fulfill({ json: { build: '0123456789' } }));
  const res = await check(page, '/version.json');
  expect(res.fromServiceWorker()).toBe(false);
  await expect(banner(page)).toBeVisible();
  const cached = await page.evaluate(() => caches.match('/version.json').then((r) => !!r));
  expect(cached).toBe(false);
});
