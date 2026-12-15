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
  // Fresh "device": no cookies, no stored theme, no garasi session token.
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

// English in both colour schemes, Indonesian in light. English keeps the original file names.
const VARIANTS = [
  { lang: 'en', scheme: 'light', suffix: 'light' },
  { lang: 'en', scheme: 'dark', suffix: 'dark' },
  { lang: 'id', scheme: 'light', suffix: 'id-light' },
] as const;

for (const app of APPS) {
  test(app.name, async ({ page }, info) => {
    const open = async (v: (typeof VARIANTS)[number]) => {
      await page.emulateMedia({ colorScheme: v.scheme });
      await page.goto('/');
      await page.evaluate((l) => localStorage.setItem('suite-lang', l), v.lang);
      await page.goto(app.path);
      await expect(page.locator('html')).toHaveAttribute('lang', v.lang);
    };

    await resetSession(page);
    for (const v of VARIANTS) {
      await open(v);
      await expect(page.getByRole('heading', { level: 1, name: app.headings[v.lang].lock })).toBeVisible();
      await shot(page, info, `${app.key}-lock-${v.suffix}`);
    }

    // One sign-in for all variants: Balance allows 20 sign-ins per address in 15 minutes, shared by the whole run.
    await app.enterPin(page, PIN);
    for (const v of VARIANTS) {
      await expect(app.lockScreen(page)).toBeHidden();
      await expect(page.getByRole('heading', { level: 1, name: /^(Overview|Ringkasan)$/ })).toBeVisible();
      await open(v);
      await expect(page.getByRole('heading', { level: 1, name: app.headings[v.lang].shell })).toBeVisible();
      await shot(page, info, `${app.key}-main-${v.suffix}`);
      await app.openSettings(page);
      await expect(settingsHeading(page)).toHaveText(v.lang === 'id' ? 'Pengaturan' : 'Settings');
      await shot(page, info, `${app.key}-settings-${v.suffix}`);
      await page.goto(app.path);
    }
  });
}
