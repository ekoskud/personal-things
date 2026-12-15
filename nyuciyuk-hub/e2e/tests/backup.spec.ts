import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { APPS, type AppKey, openUnlocked } from './support/apps';

/*
 * The shared backup format: every app downloads and restores one JSON file from Settings > Data & backup.
 * Runs after the app specs, so every app holds its primary entry; each test ends with the original data.
 */
interface Backup {
  app: string;
  version: number;
  exported: string;
  data: Record<string, unknown>;
}

const FORMAT: Record<AppKey, { id: string; records: string[] }> = {
  balance: { id: 'balance-sheet', records: ['accounts', 'assets', 'liabilities'] },
  kartu: { id: 'kartukredit-tracker', records: ['cards', 'transactions', 'statements'] },
  garasi: { id: 'garage-management', records: ['vehicles', 'expenses'] },
};

const dataSection = (page: Page) => page.getByRole('region', { name: 'Data & backup', exact: true });

async function download(page: Page) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#backup-download').click(),
  ]);
  const text = await readFile(await file.path(), 'utf8');
  return { name: file.suggestedFilename(), text, backup: JSON.parse(text) as Backup };
}

const choose = (page: Page, name: string, content: string) =>
  page.locator('#restore-file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(content) });

async function restore(page: Page, name: string, backup: Backup) {
  await choose(page, name, JSON.stringify(backup));
  const confirm = page.locator('#import-confirm');
  await expect(confirm).toHaveText('Replace everything');
  await expect(dataSection(page)).toContainText(name);
  await confirm.click();
  await expect(page.getByText('Backup restored', { exact: true }).first()).toBeVisible();
  await expect(confirm).toBeHidden();
}

/** Number of records per list. */
const recordCounts = (b: Backup, keys: string[]) => keys.map((k) => (b.data[k] as unknown[]).length);

for (const app of APPS) {
  const { id, records } = FORMAT[app.key];

  // One test (one sign-in) per app: Balance limits sign-ins per address, and the whole suite shares that budget.
  test(`${app.name} backs up to one JSON file and restores it`, async ({ page }) => {
    await openUnlocked(page, app);
    await app.openSettings(page);

    const original = await test.step('downloads one JSON file without credentials', async () => {
      await expect(dataSection(page).getByText('Full backup', { exact: true })).toBeVisible();
      await expect(page.locator('#backup-download')).toHaveText('Download backup');
      await expect(page.locator('#restore-btn')).toHaveText('Restore from backup');
      const { name, text, backup } = await download(page);
      expect(name).toMatch(new RegExp(`^${id}-backup-\\d{4}-\\d{2}-\\d{2}\\.json$`));
      expect(backup).toMatchObject({ app: id, version: 1 });
      expect(recordCounts(backup, records)[0]).toBeGreaterThan(0);
      expect(text).not.toMatch(/"(salt|pass_?hash|pin_?hash|token_?hash|sessions?|users?)"/i);
      return backup;
    });

    await test.step('rejects the backup of another app', async () => {
      const other = FORMAT[app.key === 'balance' ? 'kartu' : 'balance'].id;
      await choose(page, 'other.json', JSON.stringify({ app: other, version: 1, exported: new Date().toISOString(), data: {} }));
      await expect(page.getByText(/^That file is not a .+ backup\.$/).first()).toBeVisible();
      await expect(page.locator('#import-confirm')).toBeHidden();
    });

    await test.step('restoring replaces the data', async () => {
      const emptied = { ...original, data: { ...original.data, ...Object.fromEntries(records.map((k) => [k, []])) } };
      await restore(page, 'empty.json', emptied);
      expect(recordCounts((await download(page)).backup, records)).toEqual(records.map(() => 0));
    });

    await test.step('the original backup brings everything back', async () => {
      await restore(page, 'original.json', original);
      expect(recordCounts((await download(page)).backup, records)).toEqual(recordCounts(original, records));
      // Still signed in, and the entry is back after a reload.
      await page.goto(app.path);
      await expect(app.shell(page)).toBeVisible();
      await app.expectPrimary(page);
    });
  });
}
