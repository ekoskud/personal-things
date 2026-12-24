import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { kartu, openUnlocked } from './support/apps';

/* Kartu: selected transactions are added up, charges minus payments. Leaves Kartu as it found it. */
const row = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });

async function add(page: Page, desc: string, amount: string, type: string) {
  await page.getByRole('button', { name: 'Add transaction' }).first().click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Amount').fill(amount);
  await sheet.getByLabel('Description').fill(desc);
  await sheet.getByLabel('Type', { exact: true }).selectOption(type);
  await sheet.getByRole('button', { name: 'Add transaction' }).click();
  await expect(sheet).toBeHidden();
}

test('selected transactions show their total', async ({ page }) => {
  await openUnlocked(page, kartu);
  await page.goto('/kartu/#transactions');
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible();
  await add(page, 'E2E sum purchase', '300000', 'Purchase');
  await add(page, 'E2E sum payment', '100000', 'Payment');

  const bar = page.locator('#txsel');
  await row(page, 'E2E sum purchase').getByRole('checkbox').check();
  await expect(bar.locator('[data-sel-total]')).toHaveText('Rp 300.000');
  await expect(bar.locator('[data-sel-parts]')).toHaveCount(0);
  await row(page, 'E2E sum payment').getByRole('checkbox').check();
  await expect(bar).toContainText('2 selected');
  await expect(bar.locator('[data-sel-total]')).toHaveText('Rp 200.000');
  await expect(bar.locator('[data-sel-parts]')).toHaveText('Charges Rp 300.000 · Payments/refunds Rp 100.000');
  await row(page, 'E2E sum purchase').getByRole('checkbox').uncheck();
  await expect(bar.locator('[data-sel-total]')).toHaveText('−Rp 100.000');
  await bar.getByRole('button', { name: 'Clear' }).click();
  await expect(bar.locator('[data-sel-total]')).toHaveCount(0);

  for (const name of ['E2E sum purchase', 'E2E sum payment']) {
    await row(page, name).getByRole('button', { name: 'Delete' }).click();
    await row(page, name).locator('.btn.danger').click();
    await expect(row(page, name)).toHaveCount(0);
  }
});
