import { test, expect } from './support/fixtures';
import { type AppDriver, PIN, WRONG_PIN, hubLink, langToggle, openLocked, openUnlocked } from './support/apps';

/**
 * The shared flow every app must pass. The stack starts with empty volumes, so the first test sees the
 * PIN creation screen. Tests are serial: each one builds on the state left by the previous one.
 */
export function appFlow(app: AppDriver) {
  test.describe(`${app.name} (${app.path})`, () => {
    test.describe.configure({ mode: 'serial' });

    test('first visit shows PIN creation', async ({ page }) => {
      await page.goto(app.path);
      await expect(app.createScreen(page)).toBeVisible();
      await expect(app.shell(page)).toBeHidden();
    });

    test('creating the PIN opens the app shell', async ({ page }) => {
      await page.goto(app.path);
      await expect(app.createScreen(page)).toBeVisible();
      await app.createPin(page, PIN);
      await expect(app.shell(page)).toBeVisible();
      await expect(hubLink(page)).toBeVisible();
    });

    test(`adds a ${app.primaryName} entry that persists after reload`, async ({ page }) => {
      await openUnlocked(page, app);
      await app.addPrimary(page);
      await page.reload();
      await expect(app.lockScreen(page)).toBeHidden();
      await app.expectPrimary(page);
    });

    test('lock, then unlock with the PIN', async ({ page }) => {
      await openUnlocked(page, app);
      await app.lock(page);
      await expect(app.lockScreen(page)).toBeVisible();
      // Still locked after a reload: the session is really gone, not just hidden.
      await page.reload();
      await expect(app.lockScreen(page)).toBeVisible();
      await app.enterPin(page, PIN);
      await expect(app.shell(page)).toBeVisible();
    });

    test('lock screen has the Dashboard link and the language toggle', async ({ page }) => {
      await openLocked(page, app);
      await expect(hubLink(page)).toBeVisible();
      await expect(hubLink(page)).toHaveAttribute('href', '/');
      await expect(langToggle(page)).toBeVisible();
      await expect(langToggle(page)).toHaveAccessibleName('Language');
      await expect(langToggle(page)).toHaveText('EN');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    });

    test('wrong PIN shows an error and the right PIN still works', async ({ page, net }) => {
      net.allow(app.login.url, app.login.wrongStatus);
      await openLocked(page, app);
      const [res] = await Promise.all([
        page.waitForResponse((r) => app.login.url.test(r.url())),
        app.enterPin(page, WRONG_PIN),
      ]);
      expect(res.status()).toBe(app.login.wrongStatus);
      await expect(app.wrongPinError(page)).toBeVisible();
      await expect(app.shell(page)).toBeHidden();
      await app.enterPin(page, PIN);
      await expect(app.shell(page)).toBeVisible();
    });

    test('sidebar has the language toggle and a Dashboard link back to the hub', async ({ page, baseURL }) => {
      await openUnlocked(page, app);
      await expect(langToggle(page)).toBeVisible();
      await expect(langToggle(page)).toHaveText('EN');
      const link = hubLink(page);
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', '/');
      await link.click();
      await expect(page).toHaveURL(`${baseURL}/`);
      await expect(page.getByRole('link', { name: /NyuciYuk/ }).first()).toBeVisible();
    });
  });
}
