import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { APPS, balance, kartu, openUnlocked } from './support/apps';

/*
 * "Hide amounts" lives in localStorage["suite-hide"] ("1" / "0") and is shared by every app on the origin, like
 * "suite-theme". Runs after the app specs: Balance holds an account of 2,500,000 and Kartu a limit of 50,000,000.
 * One test on purpose: each sign-in counts against Balance's limit per address.
 */
const eye = (page: Page) => page.getByRole('button', { name: 'Hide amounts', exact: true });
const AMOUNTS = /2[.,]500[.,]000|50[.,]000[.,]000/;
/** Visible text plus attributes, so titles and aria-labels count too. */
const markup = (page: Page) => page.locator('body').evaluate((el) => el.outerHTML);

test('hiding amounts in one app hides them in every app, live and after a reload', async ({ page, context }) => {
  const tabs = [page, await context.newPage(), await context.newPage()];
  for (const [i, app] of APPS.entries()) {
    await openUnlocked(tabs[i], app);
    await expect(eye(tabs[i]), app.name).toBeVisible();
    await expect(eye(tabs[i]), app.name).toHaveAttribute('aria-pressed', 'false');
  }
  const withAmounts = [balance, kartu].map((app) => tabs[APPS.indexOf(app)]);
  for (const p of withAmounts) await expect.poll(() => markup(p)).toMatch(AMOUNTS);

  // The eye button in the first app; the other tabs follow without a reload.
  await eye(tabs[0]).click();
  expect(await page.evaluate(() => localStorage.getItem('suite-hide'))).toBe('1');
  for (const [i, app] of APPS.entries()) await expect(eye(tabs[i]), app.name).toHaveAttribute('aria-pressed', 'true');
  for (const p of withAmounts) {
    await expect.poll(() => markup(p)).not.toMatch(AMOUNTS);
    await expect(p.getByText('••••••').first()).toBeVisible();
  }

  // Still hidden after a reload, and the Settings switch shows it.
  for (const [i, app] of APPS.entries()) {
    await tabs[i].reload();
    await expect(app.shell(tabs[i])).toBeVisible();
    await expect(eye(tabs[i]), app.name).toHaveAttribute('aria-pressed', 'true');
    expect(await markup(tabs[i]), app.name).not.toMatch(AMOUNTS);
    await app.openSettings(tabs[i]);
    const row = tabs[i].getByRole('region', { name: 'Appearance', exact: true }).getByRole('switch', { name: 'Hide amounts' });
    await expect(row, app.name).toHaveAttribute('aria-checked', 'true');
  }

  // Switched back from Settings in the last app.
  const last = tabs[tabs.length - 1];
  await last.getByRole('region', { name: 'Appearance', exact: true }).getByRole('switch', { name: 'Hide amounts' }).click();
  for (const [i, app] of APPS.entries()) await expect(eye(tabs[i]), app.name).toHaveAttribute('aria-pressed', 'false');

  // Balance's old per-app setting is carried over once.
  await tabs[0].evaluate(() => { localStorage.removeItem('suite-hide'); localStorage.setItem('bs.hide', '1'); });
  await tabs[0].reload();
  await expect(eye(tabs[0])).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('suite-hide'))).toBe('1');
});
