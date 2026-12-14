import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { APPS, type AppDriver, balance, garasi, kartu, openUnlocked } from './support/apps';

/*
 * The theme choice lives in localStorage["suite-theme"] ("system" / "light" / "dark") and is shared by the hub
 * and every app on the origin, like "suite-lang". Runs after the app specs, so every app has a PIN.
 */
async function pickTheme(page: Page, app: AppDriver, name: 'System' | 'Light' | 'Dark') {
  await app.openSettings(page);
  await page.getByRole('region', { name: 'Appearance', exact: true }).getByRole('group', { name: 'Theme' })
    .getByRole('button', { name }).click();
}

async function expectTheme(page: Page, theme: 'system' | 'light' | 'dark', label: string) {
  const html = page.locator('html');
  if (theme === 'system') await expect(html, label).not.toHaveAttribute('data-theme', /.+/);
  else await expect(html, label).toHaveAttribute('data-theme', theme);
}

test.describe('shared theme (suite-theme)', () => {
  test('a theme picked in one app applies to the hub and the other apps', async ({ page }) => {
    await openUnlocked(page, kartu);
    await pickTheme(page, kartu, 'Dark');
    await expectTheme(page, 'dark', kartu.name);
    expect(await page.evaluate(() => localStorage.getItem('suite-theme'))).toBe('dark');

    for (const app of [balance, garasi]) {
      await page.goto(app.path);
      await expectTheme(page, 'dark', app.name);
    }
    await page.goto('/');
    await expectTheme(page, 'dark', 'hub');
    await expect(page.getByRole('button', { name: /^Theme/ })).toHaveAttribute('data-pref', 'dark');
  });

  test('open tabs of the hub and the other apps follow a change live', async ({ page, context }) => {
    // One tab per app plus the hub, all already open before the change.
    const tabs = [page, await context.newPage(), await context.newPage()];
    for (const [i, app] of APPS.entries()) await openUnlocked(tabs[i], app);
    const hub = await context.newPage();
    await hub.goto('/');
    const all: [Page, string][] = [...APPS.map((app, i): [Page, string] => [tabs[i], app.name]), [hub, 'hub']];
    for (const [p, label] of all) await expectTheme(p, 'system', label);

    const steps: [number, 'Dark' | 'Light' | 'System'][] = [[0, 'Dark'], [2, 'Light'], [1, 'System']];
    for (const [from, name] of steps) {
      await pickTheme(tabs[from], APPS[from], name);
      const theme = name.toLowerCase() as 'system' | 'light' | 'dark';
      for (const [p, label] of all) await expectTheme(p, theme, `${label} after ${name} in ${APPS[from].name}`);
      await expect(hub.getByRole('button', { name: /^Theme/ })).toHaveAttribute('data-pref', theme);
      // Every other app's Settings row shows the new choice too (no reload).
      for (const [i, app] of APPS.entries()) {
        if (i === from) continue;
        await app.openSettings(tabs[i]);
        await expect(
          tabs[i].getByRole('region', { name: 'Appearance', exact: true }).getByRole('group', { name: 'Theme' }).getByRole('button', { name }),
          app.name,
        ).toHaveAttribute('aria-pressed', 'true');
      }
    }

    // And the hub toggle drives the apps the same way.
    await hub.getByRole('button', { name: /^Theme/ }).click();
    for (const [p, label] of all) await expectTheme(p, 'light', `${label} after the hub toggle`);
    for (const p of [...tabs.slice(1), hub]) await p.close();
  });

  test('each app migrates its old per-app theme key once', async ({ page }) => {
    const legacy: [AppDriver, string][] = [[balance, 'bs.theme'], [kartu, 'kk-theme'], [garasi, 'garasi-theme']];
    for (const [app, key] of legacy) {
      await page.goto('/');
      await page.evaluate((k) => { localStorage.removeItem('suite-theme'); localStorage.setItem(k, 'dark'); }, key);
      await page.goto(app.path);
      await expectTheme(page, 'dark', `${app.name} (${key})`);
      expect(await page.evaluate(() => localStorage.getItem('suite-theme')), app.name).toBe('dark');
      // Once suite-theme exists, the old key no longer matters.
      await page.evaluate((k) => { localStorage.setItem('suite-theme', 'light'); localStorage.setItem(k, 'dark'); }, key);
      await page.reload();
      await expectTheme(page, 'light', `${app.name} ignores ${key}`);
      await page.evaluate((k) => { localStorage.removeItem(k); localStorage.removeItem('suite-theme'); }, key);
    }
  });
});
