/**
 * Data Masking round-2 flows against the contract mock (exploratory: the
 * leading underscore keeps it out of CI). Each test drives one fix and saves
 * a screenshot of the screen it changed.
 *
 *   DM_SPEC=_data-masking-r2.spec.ts PLAYWRIGHT_BASE_URL=http://127.0.0.1:4321 \
 *   DF_ADMIN_EMAIL=... DF_ADMIN_PASSWORD=... DM_SCREENS_DIR=... \
 *     npx playwright test -c e2e/_data-masking-screens.config.ts
 */
import { Page, Request, expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { loginAsAdmin } from './fixtures/admin-login';
import {
  DataMaskingMockOptions,
  installDataMaskingMock,
} from './fixtures/data-masking-mock';

const OUT = process.env['DM_SCREENS_DIR'] ?? 'test-results/data-masking-r2';
mkdirSync(OUT, { recursive: true });
const PAGE = '/dreamfactory/dist/#/api-security/data-masking';
type Theme = 'light' | 'dark';

test.describe.configure({ mode: 'default' });
test.setTimeout(120_000);

async function boot(
  page: Page,
  opts: DataMaskingMockOptions = {},
  theme: Theme = 'light'
) {
  await page.addInitScript(t => {
    localStorage.setItem('isDarkMode', JSON.stringify(t === 'dark'));
    localStorage.setItem('isPhosphor', 'false');
  }, theme);
  const state = await installDataMaskingMock(page, opts);
  await loginAsAdmin(page);
  return state;
}

async function open(page: Page, tab = '') {
  await page.goto(`${PAGE}${tab ? `?tab=${tab}` : ''}`);
  // The first section of the page itself, or the way back from the others.
  await expect(
    page
      .locator('#dm-personal:visible, [data-testid="dm-back"]:visible')
      .first()
  ).toBeVisible({ timeout: 60_000 });
}

/** Where one of the databases charges for each use, the page asks first. */
async function scanNow(page: Page, testId = 'dm-scan') {
  const sent = page.waitForRequest(/\/data_masking\/scan/);
  await page.getByTestId(testId).click();
  const known = page.getByTestId('paid-known').locator('input');
  const asked = await Promise.race([
    known.waitFor().then(() => true),
    sent.then(() => false),
  ]);
  if (!asked) return;
  await known.check();
  await page.getByTestId('paid-yes').click();
  await sent;
}

async function shot(page: Page, name: string) {
  await page.addStyleTag({
    content:
      '[id^="intercom"], .intercom-lightweight-app, iframe[name^="intercom"] { display: none !important; }',
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, `${name}.png`), caret: 'hide' });
}

const isPatch = (path: RegExp) => (r: Request) =>
  r.method() === 'PATCH' && path.test(new URL(r.url()).pathname);

test('mode: leaving On asks first; Preview to Off does not', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, { mode: 'on' });
  await open(page);
  await page.getByTestId('dm-mode-preview').click();
  await expect(page.getByRole('dialog')).toContainText('Stop masking?');
  await shot(page, 'r2-mode-on-to-preview-confirm');
  const patch = page.waitForRequest(isPatch(/\/system\/data_masking$/));
  await page.getByTestId('dm-confirm-ok').click();
  expect((await patch).postDataJSON()).toEqual({ mode: 'preview' });
  await expect(page.getByText('Masking stopped. Preview is on.')).toBeVisible();
  // Preview to Off: nothing was masked, so no dialog.
  const off = page.waitForRequest(isPatch(/\/system\/data_masking$/));
  await page.getByTestId('dm-mode-off').click();
  expect((await off).postDataJSON()).toEqual({ mode: 'off' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('mode: the turn-on confirm says admins are masked and what is left', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Kevin has no grant here, so he is covered too.
  const state = await boot(page);
  state.access.admins.grants = [];
  await open(page);
  await expect(page.getByTestId('dm-filter-masked')).toContainText('182');
  await page.getByTestId('dm-mode-on').click();
  await expect(page.getByRole('dialog')).toContainText(
    'will be covered for apps, AI agents and admins, you included.'
  );
  await shot(page, 'r2-mode-on-confirm');
  await page.getByTestId('dm-confirm-cancel').click();
});

test('mode: an admin who cannot lower it sees Off and Preview locked', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, { scenario: 'nogrant', mode: 'on' });
  await open(page);
  await expect(page.getByTestId('dm-mode-lock')).toHaveText(
    /Only the super admin can lower the masking mode\./
  );
  await expect(
    page.getByTestId('dm-mode-off').locator('button')
  ).toBeDisabled();
  await expect(
    page.getByTestId('dm-mode-preview').locator('button')
  ).toBeDisabled();
  await shot(page, 'r2-mode-lowering-locked');
});

test('mode: nothing is shown as selected while the overview loads', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, { mode: 'on' });
  // Hold the overview so the loading state can be seen.
  let release: () => void = () => undefined;
  const held = new Promise<void>(r => (release = r));
  await page.route(/\/api\/v2\/system\/data_masking$/, async route => {
    await held;
    await route.fallback();
  });
  await page.goto(PAGE);
  await expect(page.locator('.dm-panel df-skeleton')).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByTestId('dm-mode')).toHaveCount(0);
  await shot(page, 'r2-mode-loading');
  release();
  await expect(page.getByTestId('dm-mode-on')).toHaveClass(
    /mat-button-toggle-checked/
  );
});

test('columns: every column is in one filter, All has the sum', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page);
  await open(page);
  await expect(page.getByTestId('dm-filter-masked')).toContainText('182');
  await expect(page.getByTestId('dm-filter-all')).toContainText('653');
  const numbers = await page
    .locator('[data-testid^="dm-filter-"] .filter-n')
    .allInnerTexts();
  const [all, ...parts] = numbers.map(Number).reverse();
  expect(parts.reduce((sum, n) => sum + n, 0)).toBe(all);
  await shot(page, 'r2-filters');
});

test('scan: a database that cannot be read is named, with a way to repeat', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, { unreachable: true });
  await open(page);
  await scanNow(page);
  await expect(
    page.getByText("Scan finished. Couldn't read Orders (MySQL).")
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('dm-failed-row')).toContainText(
    'Orders (MySQL)'
  );
  await shot(page, 'r2-scan-partial');
});

test('first run: a default install with only the empty built-in db', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, { scenario: 'emptydb' });
  await open(page);
  await expect(page.getByTestId('dm-no-databases')).toContainText(
    'No tables to scan'
  );
  await expect(page.getByTestId('dm-no-scan')).toHaveCount(0);
  await shot(page, 'r2-first-run-empty-db');
});

test('access: All admins and AI asks first; a stale page is refused', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await boot(page);
  await open(page, 'access');
  await expect(page.getByTestId('dm-access')).toBeVisible();
  await page.getByTestId('dm-admin-mode').getByText('All admins').click();
  await expect(page.getByRole('dialog')).toContainText(
    'All admins will see real values in 206 columns.'
  );
  await shot(page, 'r2-access-all-admins-confirm');
  await page.getByTestId('dm-confirm-cancel').click();
  await expect(
    page.getByTestId('dm-admin-mode').locator('.mat-button-toggle-checked')
  ).toHaveText('Selected');
  await page.getByTestId('dm-ai-mode').getByText('Same as admins').click();
  await expect(page.getByRole('dialog')).toContainText(
    'AI and MCP sessions will see real values'
  );
  await page.getByTestId('dm-confirm-cancel').click();

  // Someone else changes access (the CLI revokes every grant).
  state.access.admins.grants = [];
  state.accessVersion++;
  const patch = page.waitForRequest(isPatch(/\/data_masking\/access$/));
  await page.getByTestId('dm-role-3').locator('button').click();
  const body = (await patch).postDataJSON();
  // Only the changed role, with the version the page read.
  expect(body.roles).toEqual([
    { role_id: 3, enabled: true, scope: 'except_restricted' },
  ]);
  expect(body.version).toBe('v1');
  // The page re-reads by itself, and says so (not the server's "Reload").
  await expect(
    page.getByText('Access settings changed elsewhere. Showing the latest.')
  ).toBeVisible();
  // Re-read: the revoked grant is not brought back.
  await expect(
    page.getByTestId('dm-admin-1').locator('input')
  ).not.toBeChecked();
  await shot(page, 'r2-access-stale-refused');
});

test('access: durations past a tracked baseline are marked', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page);
  // HIPAA tracked: the mock's baseline list says so.
  await page.route('**/api/v2/system/security_baseline', route =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        resource: [{ id: 'hipaa', name: 'HIPAA', adopted: true }],
      }),
    })
  );
  await open(page, 'access');
  await page.locator('.admin.is-granted mat-select').first().click();
  await expect(page.getByTestId('dm-duration-exceeds').first()).toHaveText(
    'Exceeds HIPAA'
  );
  await shot(page, 'r2-access-duration-exceeds');
  await page.keyboard.press('Escape');
});

test('activity: chips ask the server; Load older pages back', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state = await boot(page);
  for (let i = 0; i < 260; i++) {
    state.ev(
      i * 1000,
      'mobile-app',
      'preview',
      'Would mask 3 columns',
      `sports.t${i}`
    );
  }
  await open(page, 'activity');
  await expect(page.getByTestId('dm-activity-older')).toBeVisible();
  const req = page.waitForRequest(
    r =>
      r.url().includes('/data_masking/activity') &&
      r.url().includes('kind=blocked')
  );
  await page.getByTestId('dm-activity-filter-blocked').click();
  await req;
  await expect(page.locator('.event')).toHaveCount(2);
  await shot(page, 'r2-activity-blocked');
  await page.getByTestId('dm-activity-filter-all').click();
  const older = page.waitForRequest(
    r =>
      r.url().includes('/data_masking/activity') && r.url().includes('before=')
  );
  await page.getByTestId('dm-activity-older').click();
  await older;
  await expect(page.getByTestId('dm-activity-older')).toHaveCount(0);
});

test('detection: delete asks and offers to unmask what only it masked', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page);
  await open(page, 'detection');
  await page.getByTestId('dm-add-rule').click();
  // The sentence builder: Column name is sku (the chip compiles ^sku$).
  // Focus starts in the term input; a suggestion picked with the mouse
  // adds that name, not the half-typed text.
  await expect(page.getByTestId('dm-rule-terms')).toBeFocused();
  await page.keyboard.type('sk');
  await page.getByRole('option', { name: 'sku', exact: true }).click();
  await expect(
    page.getByTestId('dm-rule-chip').locator('.chip-text')
  ).toHaveText(['sku']);
  await expect(page.getByTestId('dm-rule-terms')).toHaveValue('');
  await expect(page.getByTestId('dm-rule-terms')).toBeFocused();
  await page.getByTestId('dm-rule-class').click();
  await page.getByRole('option', { name: 'Username' }).click();
  await page.getByTestId('dm-rule-save').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByTestId('dm-rule-delete').last().click();
  await expect(page.getByRole('dialog')).toContainText('Delete rule?');
  // The confirm names the rule it deletes.
  await expect(page.getByRole('dialog')).toContainText('Column name is sku');
  await shot(page, 'r2-rule-delete-confirm');
  await page.getByTestId('dm-confirm-cancel').click();
  // A PCRE-only pattern is the server's to judge, not refused here.
  await page.getByTestId('dm-add-rule').click();
  await page.getByTestId('dm-rule-op').click();
  await page
    .getByRole('option', { name: 'matches regex', exact: true })
    .click();
  await page.getByTestId('dm-rule-pattern').fill('^(?>emp|staff)_ssn$');
  await page.getByTestId('dm-rule-class').click();
  await page.getByRole('option', { name: 'National ID' }).click();
  await expect(page.getByTestId('dm-rule-error')).toHaveCount(0);
  await expect(page.getByTestId('dm-rule-save')).toBeEnabled();
  await page.keyboard.press('Escape');
});

test('masks: an often-numeric class shows what a number comes back as', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page);
  await open(page, 'masks');
  const n = page.getByTestId('dm-numeric-example').first();
  await n.scrollIntoViewIfNeeded();
  await expect(n.locator('.mv-null')).toHaveText('null');
  await shot(page, 'r2-masks-numeric-example');
});
