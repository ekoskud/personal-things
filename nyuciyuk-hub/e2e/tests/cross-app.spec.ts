import { test, expect } from './support/fixtures';
import { balance, garasi, kartu, openLocked, openUnlocked } from './support/apps';

test.describe('sessions are independent per app', () => {
  test('signing in to Balance Sheet does not unlock the other apps', async ({ page }) => {
    await openUnlocked(page, balance);
    await openLocked(page, kartu);
    await openLocked(page, garasi);
  });

  test('locking one app leaves the other signed in', async ({ page }) => {
    await openUnlocked(page, balance);
    await openUnlocked(page, kartu);

    await page.goto(balance.path);
    await expect(balance.shell(page)).toBeVisible();
    await balance.lock(page);
    await expect(balance.lockScreen(page)).toBeVisible();

    await page.goto(kartu.path);
    await expect(kartu.shell(page)).toBeVisible();
    await page.goto(balance.path);
    await expect(balance.lockScreen(page)).toBeVisible();
  });
});
