import { test, expect } from './support/fixtures';
import { APPS, PIN, balance, garasi, hubLink, kartu, langToggle, openLocked } from './support/apps';

/*
 * The language choice lives in localStorage["suite-lang"] and is shared by the hub and every app on the
 * origin. Runs after the app specs, so every app has a PIN and a fresh context shows its lock screen.
 */
test.describe('shared language (suite-lang)', () => {
  test('switching to Indonesian in one app translates the other apps and the hub', async ({ page }) => {
    await openLocked(page, balance);
    await langToggle(page).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'id');
    await expect(page.getByRole('heading', { level: 1, name: balance.headings.id.lock })).toBeVisible();
    await expect(langToggle(page)).toHaveText('ID');
    await expect(langToggle(page)).toHaveAccessibleName('Bahasa');
    expect(await page.evaluate(() => localStorage.getItem('suite-lang'))).toBe('id');

    for (const app of [kartu, garasi]) {
      await page.goto(app.path);
      await expect(page.locator('html'), app.name).toHaveAttribute('lang', 'id');
      await expect(page.getByRole('heading', { level: 1, name: app.headings.id.lock })).toBeVisible();
      await expect(langToggle(page)).toHaveText('ID');
      await expect(page.getByRole('link', { name: 'Dasbor' }).first()).toHaveAttribute('href', '/');
    }

    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'id');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Selamat (pagi|siang|sore|malam)\.$/);

    // Back to English from another app.
    await page.goto(garasi.path);
    await langToggle(page).click();
    await expect(page.getByRole('heading', { level: 1, name: garasi.headings.en.lock })).toBeVisible();
    await page.goto(balance.path);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1, name: balance.headings.en.lock })).toBeVisible();
    await expect(hubLink(page)).toBeVisible();
  });

  test('an open app follows a change made in another app without reloading', async ({ page, context }) => {
    const pages = [page, await context.newPage(), await context.newPage()];
    for (const [i, app] of APPS.entries()) await openLocked(pages[i], app);

    // Switch in Kartu; Balance Sheet and Garasi (other tabs) follow through the storage event.
    await langToggle(pages[1]).click();
    for (const [i, app] of APPS.entries()) {
      await expect(pages[i].locator('html'), app.name).toHaveAttribute('lang', 'id');
      await expect(pages[i].getByRole('heading', { level: 1, name: app.headings.id.lock })).toBeVisible();
      await expect(langToggle(pages[i])).toHaveText('ID');
    }

    // The unlocked app shell is translated too.
    await garasi.enterPin(pages[2], PIN);
    await expect(pages[2].getByRole('heading', { level: 1, name: garasi.headings.id.shell })).toBeVisible();

    await langToggle(pages[0]).click();
    for (const [i, app] of APPS.entries()) {
      await expect(pages[i].locator('html'), app.name).toHaveAttribute('lang', 'en');
    }
    await expect(pages[2].getByRole('heading', { level: 1, name: garasi.headings.en.shell })).toBeVisible();
    for (const p of pages.slice(1)) await p.close();
  });
});
