import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { kartu, openUnlocked } from './support/apps';

/*
 * Kartu: two cards that use one bank limit. Runs after the app specs (one BCA card with a limit of 50,000,000)
 * and leaves Kartu as it found it.
 */
const heading = (page: Page) => page.locator('.pagehead .sub');
const card = (page: Page, name: string) => page.getByRole('article').filter({ hasText: name });
const row = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });

async function openCards(page: Page) {
  await page.goto('/kartu/#cards');
  await expect(page.getByRole('heading', { level: 1, name: 'Cards' })).toBeVisible();
}

test('two cards share one credit limit', async ({ page }) => {
  await openUnlocked(page, kartu);
  await openCards(page);
  await expect(page.getByRole('button', { name: 'Share a limit' })).toBeHidden(); // needs two cards

  await page.getByRole('button', { name: 'Add card' }).first().click();
  const add = page.getByRole('dialog', { name: 'New card' });
  await add.getByLabel('Card name').fill('BCA Platinum');
  await add.getByLabel('Issuer').fill('BCA');
  await add.getByLabel('Credit limit').fill('20000000');
  await add.getByRole('button', { name: 'Add card' }).click();
  await expect(heading(page)).toContainText('70.000.000');

  await test.step('both cards are preselected and the limit counts once', async () => {
    await page.getByRole('button', { name: 'Share a limit' }).click();
    const sheet = page.getByRole('dialog', { name: 'Share a limit' });
    await expect(sheet.getByLabel('Name')).toHaveValue('BCA');
    await expect(sheet.getByRole('checkbox', { checked: true })).toHaveCount(2);
    await sheet.getByLabel('Total limit').fill('60000000');
    await sheet.getByRole('button', { name: 'Share a limit' }).click();
    await expect(sheet).toBeHidden();
    await expect(heading(page)).toContainText('60.000.000');
  });

  await test.step('spending on one card lowers what is available on both', async () => {
    await page.goto('/kartu/#transactions');
    await page.getByRole('button', { name: 'Add transaction' }).first().click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Amount').fill('1500000');
    await sheet.getByLabel('Description').fill('E2E shared limit');
    await sheet.getByLabel('Card', { exact: true }).selectOption({ label: 'BCA Platinum' });
    await sheet.getByRole('button', { name: 'Add transaction' }).click();
    await expect(sheet).toBeHidden();
    await openCards(page);
    await page.reload();
    for (const name of ['BCA Visa Everyday', 'BCA Platinum']) {
      await expect(card(page, name)).toContainText('58.500.000');
      await expect(card(page, name)).toContainText('Shared · BCA');
    }
  });

  await test.step('stop sharing gives each card its own limit back', async () => {
    await page.getByRole('button', { name: 'Stop sharing' }).click();
    await page.getByRole('button', { name: 'Yes, stop sharing' }).click();
    await expect(page.getByRole('heading', { name: 'Shared limits' })).toBeHidden();
    await expect(heading(page)).toContainText('70.000.000');
    await expect(card(page, 'BCA Platinum')).toContainText('18.500.000');
    await expect(card(page, 'BCA Visa Everyday')).toContainText('50.000.000');
  });

  await row(page, 'BCA Platinum').getByRole('button', { name: 'Delete' }).click();
  await row(page, 'BCA Platinum').locator('.btn.danger').click();
  await expect(card(page, 'BCA Platinum')).toHaveCount(0);
  await expect(heading(page)).toContainText('50.000.000');
});
