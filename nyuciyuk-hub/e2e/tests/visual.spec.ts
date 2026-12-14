import path from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { APPS, PIN, settingsHeading } from './support/apps';

/*
 * Design-review artifacts, not snapshot assertions: full-page screenshots of the hub and of each app's
 * lock screen, main screen and Settings page, light and dark, per viewport project. Also in Indonesian: the hub
 * (hub-id-*) and each app in light (<app>-lock-id-light, <app>-main-id-light, <app>-settings-id-light).
 * Saved to output/screenshots/.
 */
const SCHEMES = ['light', 'dark'] as const;
const LANGS = ['en', 'id'] as const;
const SHOTS = path.join(__dirname, '..', 'output', 'screenshots');

async function shot(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // Let toasts and entrance transitions settle.
  await page.waitForTimeout(400);
  const viewport = info.project.name.replace(/^visual-/, '');
  await page.screenshot({ path: path.join(SHOTS, `${name}-${viewport}.png`), fullPage: true });
}

async function resetSession(page: Page) {
  // Fresh "device" for the next colour scheme: no cookies, no stored theme, no garasi session token.
  // Done from the static hub page so no app is running (and polling its API) while its session disappears.
  await page.goto('/');
  await page.context().clearCookies();
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
}

test('hub', async ({ page }, info) => {
  for (const lang of LANGS) {
    await page.goto('/');
    await page.evaluate((l) => localStorage.setItem('suite-lang', l), lang);
    for (const scheme of SCHEMES) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.getByRole('link', { name: /Garasi/ }).getByText('Online')).toBeVisible();
      // English keeps the original file names; other languages get a suffix.
      await shot(page, info, lang === 'en' ? `hub-${scheme}` : `hub-${lang}-${scheme}`);
    }
  }
});

for (const app of APPS) {
  test(app.name, async ({ page }, info) => {
    for (const scheme of SCHEMES) {
      await page.emulateMedia({ colorScheme: scheme });
      await resetSession(page);
      await page.goto(app.path);
      await expect(app.lockScreen(page)).toBeVisible();
      await shot(page, info, `${app.key}-lock-${scheme}`);

      await app.enterPin(page, PIN);
      await expect(app.shell(page)).toBeVisible();
      await shot(page, info, `${app.key}-main-${scheme}`);

      await app.openSettings(page);
      await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
      await shot(page, info, `${app.key}-settings-${scheme}`);
    }

    await page.emulateMedia({ colorScheme: 'light' });
    await resetSession(page);
    await page.evaluate(() => localStorage.setItem('suite-lang', 'id'));
    await page.goto(app.path);
    await expect(page.locator('html')).toHaveAttribute('lang', 'id');
    await expect(page.getByRole('heading', { level: 1, name: app.headings.id.lock })).toBeVisible();
    await shot(page, info, `${app.key}-lock-id-light`);
    await app.enterPin(page, PIN);
    await expect(page.getByRole('heading', { level: 1, name: app.headings.id.shell })).toBeVisible();
    await shot(page, info, `${app.key}-main-id-light`);
    await app.openSettings(page);
    await expect(settingsHeading(page)).toHaveText('Pengaturan');
    await shot(page, info, `${app.key}-settings-id-light`);
  });
}
