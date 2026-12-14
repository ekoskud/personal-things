import { test, expect } from './support/fixtures';

const CARDS = [
  { name: 'Balance Sheet', href: '/balance/' },
  { name: 'Kartu Kredit Tracker', href: '/kartu/' },
  { name: 'Garasi', href: '/garasi/' },
];
const APP_PREFIXES = ['/balance', '/kartu', '/garasi'];

test.describe('hub', () => {
  test('loads with title, brand and greeting', async ({ page }) => {
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle('NyuciYuk Suite');
    await expect(page.getByRole('link', { name: /NyuciYuk/ }).first()).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Good (morning|afternoon|evening)\.$/);
    // English is the default; navigator.language is not used.
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('has one card per app, linking to its prefix, with a live status', async ({ page }) => {
    await page.goto('/');
    for (const card of CARDS) {
      const link = page.getByRole('link', { name: new RegExp(card.name) });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', card.href);
      // The status dot comes from /<app>/api/health through Caddy.
      await expect(link.getByText('Online')).toBeVisible();
    }
  });

  test('theme toggle cycles system -> light -> dark and persists in suite-theme', async ({ page }) => {
    await page.goto('/');
    const html = page.locator('html');
    const toggle = page.getByRole('button', { name: /^Theme/ });
    await expect(html).not.toHaveAttribute('data-theme', /.+/);

    await toggle.click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    await toggle.click();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => localStorage.getItem('suite-theme'))).toBe('dark');

    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(toggle).toHaveAttribute('data-pref', 'dark');

    await toggle.click();
    await expect(html).not.toHaveAttribute('data-theme', /.+/);
    expect(await page.evaluate(() => localStorage.getItem('suite-theme'))).toBe('system');
    // The pre-suite key is never written.
    expect(await page.evaluate(() => localStorage.getItem('hub-theme'))).toBeNull();
  });

  test('theme migrates once from the old hub-theme key', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => { localStorage.removeItem('suite-theme'); localStorage.setItem('hub-theme', 'dark'); });
    await page.reload();
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: /^Theme: Dark/ })).toHaveAttribute('data-pref', 'dark');
    expect(await page.evaluate(() => localStorage.getItem('suite-theme'))).toBe('dark');

    // Once suite-theme is set, the old key is ignored.
    await page.evaluate(() => { localStorage.setItem('suite-theme', 'light'); localStorage.setItem('hub-theme', 'dark'); });
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'light');
  });

  test('an open hub follows a theme change made in another tab', async ({ page, context }) => {
    await page.goto('/');
    const html = page.locator('html');
    const toggle = page.getByRole('button', { name: /^Theme/ });
    await expect(toggle).toHaveAttribute('data-pref', 'system');

    const other = await context.newPage();
    await other.goto('/');
    await other.evaluate(() => localStorage.setItem('suite-theme', 'dark'));
    await expect(html).toHaveAttribute('data-theme', 'dark');
    // The toggle's state and label follow, so the next click continues from the new value.
    await expect(toggle).toHaveAttribute('data-pref', 'dark');
    await expect(toggle).toHaveAccessibleName('Theme: Dark. Switch to system');
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#0A0B0A');

    await other.evaluate(() => localStorage.setItem('suite-theme', 'light'));
    await expect(html).toHaveAttribute('data-theme', 'light');
    await expect(toggle).toHaveAttribute('data-pref', 'light');
    await other.close();

    await toggle.click();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => localStorage.getItem('suite-theme'))).toBe('dark');
  });

  test('language toggle switches to Indonesian, persists and is shared with the apps', async ({ page, context }) => {
    await page.goto('/');
    const html = page.locator('html');
    const greeting = page.getByRole('heading', { level: 1 });
    const toggle = page.locator('#lang-btn');
    await expect(toggle).toHaveAccessibleName('Language');
    await expect(toggle).toHaveText('EN');
    await expect(page.getByText('01 · Net worth')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('suite-lang'))).toBeNull();

    // A second tab of the same origin follows the change through the storage event.
    const other = await context.newPage();
    await other.goto('/');
    await expect(other.locator('html')).toHaveAttribute('lang', 'en');

    await toggle.click();
    await expect(html).toHaveAttribute('lang', 'id');
    await expect(toggle).toHaveText('ID');
    await expect(toggle).toHaveAccessibleName('Bahasa');
    await expect(greeting).toHaveText(/^Selamat (pagi|siang|sore|malam)\.$/);
    await expect(page.getByText('Keuangan, kartu kredit, dan kendaraan Anda')).toBeVisible();
    await expect(page.getByText('01 · Kekayaan bersih')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Tema: Sistem/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'NyuciYuk Suite — beranda' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('suite-lang'))).toBe('id');
    await expect(other.locator('html')).toHaveAttribute('lang', 'id');
    await expect(other.getByRole('heading', { level: 1 })).toHaveText(/^Selamat /);
    await other.close();

    await page.reload();
    await expect(html).toHaveAttribute('lang', 'id');
    await expect(html).not.toHaveClass(/i18n-pending/);
    await expect(greeting).toHaveText(/^Selamat (pagi|siang|sore|malam)\.$/);
    await expect(toggle).toHaveText('ID');
    await expect(page.getByText('03 · Kendaraan')).toBeVisible();

    // Same origin: an app page sees the choice (the apps' own translations are tested separately).
    await page.goto('/balance/');
    expect(await page.evaluate(() => localStorage.getItem('suite-lang'))).toBe('id');

    await page.goto('/');
    await toggle.click();
    await expect(html).toHaveAttribute('lang', 'en');
    await expect(greeting).toHaveText(/^Good (morning|afternoon|evening)\.$/);
    expect(await page.evaluate(() => localStorage.getItem('suite-lang'))).toBe('en');
  });

  test('manifest is valid and its icons load', async ({ request }) => {
    const res = await request.get('/manifest.webmanifest');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('application/manifest+json');
    const manifest = JSON.parse(await res.text());
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.name).toBeTruthy();
    expect(manifest.icons.length).toBeGreaterThan(0);
    for (const icon of manifest.icons) {
      const r = await request.get(icon.src);
      expect(r.status(), icon.src).toBe(200);
      expect(r.headers()['content-type'], icon.src).toContain(icon.type);
    }
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
    for (const shortcut of manifest.shortcuts ?? []) {
      expect(['/balance/', '/kartu/', '/garasi/']).toContain(shortcut.url);
    }
  });

  test('service worker controls the hub after reload', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    const res = await page.reload();
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    // Hub navigations go through the worker (network first).
    expect(res?.fromServiceWorker()).toBe(true);
  });

  test('service worker leaves app paths alone and caches only hub files', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.reload();
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    // An app API call from a controlled page reaches the network, not the worker.
    const [apiRes] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === '/balance/api/health' && r.request().resourceType() === 'fetch'),
      page.evaluate(() => fetch('/balance/api/health', { cache: 'no-store' }).then((r) => r.status)),
    ]);
    expect(apiRes.status()).toBe(200);
    expect(apiRes.fromServiceWorker()).toBe(false);

    const cached = await page.evaluate(async () => {
      const out: Record<string, string[]> = {};
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        out[name] = (await cache.keys()).map((r) => new URL(r.url).pathname);
      }
      return out;
    });
    const names = Object.keys(cached);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name).toMatch(/^hub-/);
    const paths = Object.values(cached).flat();
    expect(paths).toContain('/');
    for (const p of paths) {
      expect(p, `cached ${p}`).not.toMatch(/\/api\//);
      for (const prefix of APP_PREFIXES) expect(p.startsWith(prefix), `cached ${p}`).toBe(false);
    }

    // Navigating into an app from the controlled hub is not answered by the worker either.
    for (const prefix of APP_PREFIXES) {
      const nav = await page.goto(`${prefix}/`);
      expect(nav?.status(), prefix).toBe(200);
      expect(nav?.fromServiceWorker(), prefix).toBe(false);
      await page.goto('/');
    }
    const after = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) {
        for (const r of await (await caches.open(name)).keys()) urls.push(new URL(r.url).pathname);
      }
      return urls;
    });
    for (const p of after) for (const prefix of APP_PREFIXES) expect(p.startsWith(prefix), `cached ${p}`).toBe(false);
  });
});
