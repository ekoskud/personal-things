import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { APPS, langToggle, openUnlocked, settingsHeading } from './support/apps';

/*
 * The unified Settings page every app shares (Ledger Suite Settings spec): the same section order, an
 * Appearance section with Theme and Language rows, and "Lock now" in Security. Runs after the app specs,
 * so every app has a PIN. Locators use roles and accessible names only: sections are <section> elements
 * labelled by their <h2>, so they are "region" landmarks named after the section title.
 */
const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

for (const app of APPS) {
  test.describe(`${app.name} Settings`, () => {
    test('sections come in the canonical order', async ({ page }) => {
      await openUnlocked(page, app);
      await app.openSettings(page);
      await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(app.settingsSections);
      for (const name of app.settingsSections) await expect(section(page, name)).toBeVisible();
    });

    test('Appearance switches the theme and the language', async ({ page }) => {
      await openUnlocked(page, app);
      await app.openSettings(page);
      const html = page.locator('html');
      const appearance = section(page, 'Appearance');
      const theme = appearance.getByRole('group', { name: 'Theme' });
      await expect(theme.getByRole('button')).toHaveText(['System', 'Light', 'Dark']);
      await expect(theme.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
      await expect(html).not.toHaveAttribute('data-theme', /.+/);

      await theme.getByRole('button', { name: 'Dark' }).click();
      await expect(html).toHaveAttribute('data-theme', 'dark');
      await expect(theme.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
      await expect(theme.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'false');
      expect(await page.evaluate(() => localStorage.getItem('suite-theme'))).toBe('dark');

      await page.reload();
      await expect(html).toHaveAttribute('data-theme', 'dark');
      // Garasi and the vanilla apps keep the page after a reload only where the route is in the URL.
      if (!(await settingsHeading(page).isVisible())) await app.openSettings(page);
      await expect(section(page, 'Appearance').getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }))
        .toHaveAttribute('aria-pressed', 'true');

      await section(page, 'Appearance').getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Light' }).click();
      await expect(html).toHaveAttribute('data-theme', 'light');
      await section(page, 'Appearance').getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'System' }).click();
      await expect(html).not.toHaveAttribute('data-theme', /.+/);
      expect(await page.evaluate(() => localStorage.getItem('suite-theme'))).toBe('system');

      // Language: endonyms, the same shared suite-lang as the sidebar toggle.
      const lang = section(page, 'Appearance').getByRole('group', { name: 'Language' });
      await expect(lang.getByRole('button')).toHaveText(['English', 'Bahasa Indonesia']);
      await expect(lang.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
      await lang.getByRole('button', { name: 'Bahasa Indonesia' }).click();
      await expect(html).toHaveAttribute('lang', 'id');
      await expect(page.getByRole('heading', { level: 1, name: 'Pengaturan' })).toBeVisible();
      const tampilan = section(page, 'Tampilan');
      await expect(tampilan).toBeVisible();
      await expect(langToggle(page)).toHaveText('ID');
      expect(await page.evaluate(() => localStorage.getItem('suite-lang'))).toBe('id');
      const bahasa = tampilan.getByRole('group', { name: 'Bahasa' });
      await expect(bahasa.getByRole('button', { name: 'Bahasa Indonesia' })).toHaveAttribute('aria-pressed', 'true');
      await expect(tampilan.getByRole('group', { name: 'Tema' }).getByRole('button')).toHaveText(['Sistem', 'Terang', 'Gelap']);

      await bahasa.getByRole('button', { name: 'English' }).click();
      await expect(html).toHaveAttribute('lang', 'en');
      await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
      await expect(section(page, 'Appearance')).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem('suite-lang'))).toBe('en');
    });

    test('"Lock now" in Security locks the app', async ({ page }) => {
      await openUnlocked(page, app);
      await app.openSettings(page);
      await section(page, 'Security').getByRole('button', { name: 'Lock now' }).click();
      await expect(app.lockScreen(page)).toBeVisible();
      // The session is really gone, not just hidden.
      await page.reload();
      await expect(app.lockScreen(page)).toBeVisible();
    });
  });
}
