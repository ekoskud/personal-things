import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { kartu, openUnlocked } from './support/apps';

/*
 * Kartu: months of an installment that are not billed yet count against the credit limit. Runs after the app specs
 * (one BCA card with a limit of 50,000,000 and no balance) and leaves Kartu as it found it.
 */
const card = (page: Page) => page.getByRole('article').filter({ hasText: 'BCA Visa Everyday' });
/** Calendar date in Jakarta, where the app decides when a month is billed. */
const jakartaDate = (offsetDays = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(Date.now() + offsetDays * 86_400_000);

async function open(page: Page, tab: string, heading: string) {
  await page.goto(`/kartu/#${tab}`);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}
async function deletePlan(page: Page, name: string) {
  const plan = page.locator('[data-inst]').filter({ hasText: name });
  await plan.getByRole('button', { name: 'Delete' }).click();
  await plan.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(plan).toHaveCount(0);
}
async function deleteTransaction(page: Page, name: string) {
  await open(page, 'transactions', 'Transactions');
  const row = page.getByRole('row').filter({ hasText: name });
  await row.getByRole('button', { name: 'Delete' }).click();
  await row.locator('.btn.danger').click();
  await expect(row).toHaveCount(0);
}

test('installments hold the credit limit until they are billed', async ({ page }) => {
  await openUnlocked(page, kartu);
  await open(page, 'cards', 'Cards');
  await expect(card(page)).toContainText('50.000.000');

  await test.step('a month recorded by hand becomes a plan without a duplicate', async () => {
    await open(page, 'transactions', 'Transactions');
    await page.getByRole('button', { name: 'Add transaction' }).first().click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Date', { exact: true }).fill(jakartaDate(-10));
    await sheet.getByLabel('Amount').fill('625000');
    await sheet.getByLabel('Description').fill('E2E Power Cash 1/12');
    await sheet.getByRole('button', { name: 'Add transaction' }).click();
    await expect(sheet).toBeHidden();

    await open(page, 'installments', 'Installments');
    const found = page.locator('#ins-found');
    await expect(found).toContainText('E2E Power Cash 1/12');
    await found.getByRole('button', { name: 'Track' }).click();
    await expect(page.locator('#i-preview')).toContainText('6.875.000');
    await page.locator('#instform').getByRole('button', { name: 'Track' }).click();
    await expect(page.locator('#ins-active')).toContainText('1/12');
    await expect(page.locator('#ins-stats')).toContainText('6.875.000');
  });

  await test.step('the unbilled months lower what is available', async () => {
    await open(page, 'cards', 'Cards');
    await expect(card(page).locator('.cc-held')).toContainText('6.875.000');
    await expect(card(page)).toContainText('42.500.000'); // 50,000,000 - 625,000 balance - 6,875,000 held
  });

  await test.step('a card payment marks the billed month as paid', async () => {
    await open(page, 'installments', 'Installments');
    const plan = page.locator('[data-inst]').filter({ hasText: 'E2E Power Cash' });
    await expect(plan.getByText('1 unpaid', { exact: true })).toBeVisible();
    await open(page, 'transactions', 'Transactions');
    await page.getByRole('button', { name: 'Add transaction' }).first().click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Amount').fill('625000');
    await sheet.getByLabel('Description').fill('E2E card payment');
    await sheet.getByLabel('Type', { exact: true }).selectOption('Payment');
    await sheet.getByRole('button', { name: 'Add transaction' }).click();
    await expect(sheet).toBeHidden();

    await open(page, 'installments', 'Installments');
    await expect(plan.getByText('All billed months paid', { exact: true })).toBeVisible();
    await plan.getByRole('button', { name: 'Months' }).click();
    const months = page.locator('#ins-months li');
    await expect(months).toHaveCount(12);
    await expect(months.nth(0).locator('.pill')).toHaveText('Paid');
    await expect(months.nth(1).locator('.pill')).toHaveText('Not billed yet');
    await page.keyboard.press('Escape');
    await deleteTransaction(page, 'E2E card payment');
  });

  await test.step('a month that is due is posted once', async () => {
    await open(page, 'installments', 'Installments');
    await page.getByRole('button', { name: 'Add installment' }).first().click();
    await page.locator('#i-name').fill('E2E Fridge');
    await page.locator('#i-amt').fill('500000');
    await page.locator('#i-tenor').fill('3');
    await page.locator('#i-next').fill(jakartaDate());
    await page.locator('#instform').getByRole('button', { name: 'Add installment' }).click();
    await expect(page.locator('#ins-active')).toContainText('1/3');
    await open(page, 'transactions', 'Transactions');
    await page.reload();
    await expect(page.getByRole('row').filter({ hasText: 'E2E Fridge 1/3' })).toHaveCount(1);
    await expect(page.getByRole('row').filter({ hasText: 'E2E Fridge 2/3' })).toHaveCount(0);
    await open(page, 'cards', 'Cards');
    await expect(card(page)).toContainText('41.000.000'); // the whole 1,500,000 is taken, billed or not
  });

  await test.step('deleting a plan releases the limit and keeps its purchases', async () => {
    await open(page, 'installments', 'Installments');
    await deletePlan(page, 'E2E Power Cash');
    await deletePlan(page, 'E2E Fridge');
    await open(page, 'cards', 'Cards');
    await expect(card(page)).toContainText('48.875.000');
  });

  for (const name of ['E2E Power Cash', 'E2E Fridge']) await deleteTransaction(page, name);
  await open(page, 'cards', 'Cards');
  await expect(card(page)).toContainText('50.000.000');
});
