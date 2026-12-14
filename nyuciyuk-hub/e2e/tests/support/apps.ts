import { expect, type Locator, type Page } from '@playwright/test';

/** Fixed PIN used for every app (each test run starts from empty databases). */
export const PIN = '135790';
/** A valid-looking PIN that is not the real one (not a sequence or a repeated digit). */
export const WRONG_PIN = '918273';

export type AppKey = 'balance' | 'kartu' | 'garasi';

/**
 * Everything the specs need to know about one app's UI. Locators prefer roles, labels and visible text
 * over CSS classes so they survive restyling.
 */
export interface AppDriver {
  key: AppKey;
  name: string;
  /** Path under the hub, with the trailing slash the apps require. */
  path: string;
  createScreen(page: Page): Locator;
  lockScreen(page: Page): Locator;
  shell(page: Page): Locator;
  createPin(page: Page, pin: string): Promise<void>;
  /** Enter a PIN on the lock screen (all three apps submit on the sixth digit). */
  enterPin(page: Page, pin: string): Promise<void>;
  lock(page: Page): Promise<void>;
  wrongPinError(page: Page): Locator;
  /** Login endpoint and the status a wrong PIN gets. */
  login: { url: RegExp; wrongStatus: number };
  addPrimary(page: Page): Promise<void>;
  /** The created entity, visible after reload. */
  expectPrimary(page: Page): Promise<void>;
  primaryName: string;
  /** Lock-screen and main-screen headings in each language (for the shared `suite-lang` tests). */
  headings: Record<'en' | 'id', { lock: string; shell: string }>;
  /** Go from the unlocked app shell to the Settings page (desktop sidebar or phone navigation). */
  openSettings(page: Page): Promise<void>;
  /** Settings section titles (EN), in the canonical suite order (see the Ledger Suite Settings spec). */
  settingsSections: string[];
}

/** Settings page heading in either language. */
export const settingsHeading = (page: Page) => page.getByRole('heading', { level: 1, name: /^(Settings|Pengaturan)$/ });

/** The vanilla apps route by hash; going through the URL avoids depending on how each viewport shows the nav. */
async function openHashSettings(page: Page) {
  await page.evaluate(() => { location.hash = 'settings'; });
  await expect(settingsHeading(page)).toBeVisible();
}

export const hubLink = (page: Page) => page.getByRole('link', { name: /dashboard/i }).first();

/** The suite's EN/ID switch (`.lang-btn`); its accessible name is "Language" / "Bahasa", its text the current code. */
export const langToggle = (page: Page) => page.getByRole('button', { name: /^(Language|Bahasa)$/ });

export const balance: AppDriver = {
  key: 'balance',
  name: 'Balance Sheet',
  path: '/balance/',
  createScreen: (page) => page.getByRole('heading', { level: 1, name: 'Create your PIN' }),
  lockScreen: (page) => page.getByRole('heading', { level: 1, name: 'Welcome back' }),
  shell: (page) => page.getByRole('heading', { level: 1, name: 'Overview' }),
  async createPin(page, pin) {
    await page.getByLabel('New PIN', { exact: true }).fill(pin);
    await page.getByLabel('Confirm PIN', { exact: true }).fill(pin);
    await page.getByRole('button', { name: 'Save PIN' }).click();
  },
  async enterPin(page, pin) {
    await page.getByLabel('PIN', { exact: true }).fill(pin);
  },
  async lock(page) {
    await page.getByRole('button', { name: 'Lock and sign out' }).click();
  },
  wrongPinError: (page) => page.getByText('Incorrect PIN.'),
  login: { url: /\/balance\/api\/auth\/login$/, wrongStatus: 401 },
  headings: {
    en: { lock: 'Welcome back', shell: 'Overview' },
    id: { lock: 'Selamat datang kembali', shell: 'Ringkasan' },
  },
  openSettings: openHashSettings,
  settingsSections: ['Appearance', 'Currency & exchange rates', 'Security', 'Data & backup', 'About'],
  primaryName: 'E2E Payroll',
  async addPrimary(page) {
    await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: /Bank balances|Banks/ }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Bank balances' })).toBeVisible();
    await page.getByRole('button', { name: /^Add (your first )?account/ }).first().click();
    const dialog = page.getByRole('dialog', { name: 'New bank balance' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Bank or wallet').fill('BCA');
    await dialog.getByLabel('Account name').fill('E2E Payroll');
    await dialog.getByLabel('Current balance').fill('2500000');
    await dialog.getByRole('button', { name: /^Add account/ }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: 'Account added' })).toBeVisible();
  },
  async expectPrimary(page) {
    await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: /Bank balances|Banks/ }).first().click();
    await expect(page.getByRole('button', { name: 'Edit E2E Payroll at BCA' })).toBeVisible();
  },
};

export const kartu: AppDriver = {
  key: 'kartu',
  name: 'Kartu Kredit Tracker',
  path: '/kartu/',
  createScreen: (page) => page.getByRole('heading', { level: 1, name: 'Create your PIN' }),
  lockScreen: (page) => page.getByRole('heading', { level: 1, name: 'Welcome back' }),
  shell: (page) => page.getByRole('heading', { level: 1, name: 'Overview' }),
  async createPin(page, pin) {
    await page.getByLabel('New PIN', { exact: true }).fill(pin);
    await page.getByLabel('Confirm PIN', { exact: true }).fill(pin);
    await page.getByRole('button', { name: 'Save PIN' }).click();
  },
  async enterPin(page, pin) {
    await page.getByLabel('PIN', { exact: true }).fill(pin);
  },
  async lock(page) {
    await page.getByRole('button', { name: 'Lock and sign out' }).click();
  },
  wrongPinError: (page) => page.getByRole('alert').filter({ hasText: 'Wrong PIN' }),
  login: { url: /\/kartu\/api\/auth\/login$/, wrongStatus: 401 },
  headings: {
    en: { lock: 'Welcome back', shell: 'Overview' },
    id: { lock: 'Selamat datang kembali', shell: 'Ringkasan' },
  },
  openSettings: openHashSettings,
  settingsSections: ['Appearance', 'Categories', 'Labels', 'Security', 'Data & backup', 'About', 'Danger zone'],
  primaryName: 'BCA Visa Everyday',
  async addPrimary(page) {
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: /^Cards/ }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Cards' })).toBeVisible();
    await page.getByRole('button', { name: 'Add card' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'New card' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Card name').fill('BCA Visa Everyday');
    await dialog.getByLabel('Issuer').fill('BCA');
    await dialog.getByLabel('Last 4 digits').fill('1234');
    await dialog.getByLabel('Credit limit').fill('50000000');
    await dialog.getByLabel('Statement closing day').fill('25');
    await dialog.getByLabel('Payment due day').fill('15');
    await dialog.getByRole('button', { name: 'Add card' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: 'Card added' })).toBeVisible();
  },
  async expectPrimary(page) {
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: /^Cards/ }).first().click();
    await expect(page.getByText('BCA Visa Everyday').first()).toBeVisible();
    await expect(page.getByLabel('Card ending in 1234')).toBeVisible();
  },
};

export const garasi: AppDriver = {
  key: 'garasi',
  name: 'Garasi',
  path: '/garasi/',
  createScreen: (page) => page.getByRole('heading', { level: 1, name: 'Create a PIN' }),
  lockScreen: (page) => page.getByRole('heading', { level: 1, name: 'Garasi is locked' }),
  shell: (page) => page.getByRole('heading', { level: 1, name: 'Overview' }),
  async createPin(page, pin) {
    await page.getByLabel('New PIN', { exact: true }).fill(pin);
    await page.getByLabel('Confirm PIN', { exact: true }).fill(pin);
    await page.getByRole('button', { name: 'Save PIN' }).click();
  },
  async enterPin(page, pin) {
    // Submits on the sixth digit. The field is disabled while a login request is in flight; fill() waits for it.
    await page.getByLabel('PIN', { exact: true }).fill(pin);
  },
  async lock(page) {
    await page.getByRole('button', { name: 'Lock Garasi' }).click();
  },
  wrongPinError: (page) => page.getByText(/^Wrong PIN\./),
  login: { url: /\/garasi\/api\/auth\/login$/, wrongStatus: 401 },
  headings: {
    en: { lock: 'Garasi is locked', shell: 'Overview' },
    id: { lock: 'Garasi terkunci', shell: 'Ringkasan' },
  },
  // No URL routing: the sidebar (desktop) or the bottom dock (phones) has a "Settings" button.
  async openSettings(page) {
    await page.getByRole('button', { name: /^(Settings|Pengaturan)$/ }).filter({ visible: true }).first().click();
    await expect(settingsHeading(page)).toBeVisible();
  },
  settingsSections: ['Appearance', 'Security', 'Data & backup', 'About'],
  primaryName: 'Honda Civic',
  async addPrimary(page) {
    await page.getByRole('button', { name: 'Add vehicle' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Name', { exact: true }).fill('Honda Civic');
    await dialog.getByLabel('Plate number').fill('D 1234 ABC');
    await dialog.getByLabel('Year').fill('2020');
    await dialog.getByRole('button', { name: 'Add vehicle' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: 'Vehicle added' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Honda Civic' })).toBeVisible();
  },
  async expectPrimary(page) {
    await expect(page.getByRole('button', { name: /Honda Civic/ }).first()).toBeVisible();
  },
};

export const APPS: AppDriver[] = [balance, kartu, garasi];

/** Open the app and get past its PIN screen, whatever state it is in. Ends on the app shell. */
export async function openUnlocked(page: Page, app: AppDriver, pin = PIN) {
  await page.goto(app.path);
  const create = app.createScreen(page);
  const locked = app.lockScreen(page);
  const shell = app.shell(page);
  await expect(create.or(locked).or(shell).first()).toBeVisible();
  if (await create.isVisible()) await app.createPin(page, pin);
  else if (await locked.isVisible()) await app.enterPin(page, pin);
  await expect(shell).toBeVisible();
}

/** Open the app and expect its lock screen (PIN already set, no session). */
export async function openLocked(page: Page, app: AppDriver) {
  await page.goto(app.path);
  await expect(app.lockScreen(page)).toBeVisible();
}
