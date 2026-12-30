/**
 * Data Masking and Compliance screenshots (exploratory: the leading
 * underscore keeps it out of CI). Logs in against a live DreamFactory
 * (any license), mocks /system/data_masking and /system/security_baseline
 * per the df-masking contract with real classifier output, and saves PNGs.
 * The real-backend journey lives in _data-masking-live.spec.ts.
 *
 *   PLAYWRIGHT_BASE_URL=http://127.0.0.1:4300 \
 *   DF_ADMIN_EMAIL=admin@dmui.local DF_ADMIN_PASSWORD=... \
 *   DM_SCREENS_DIR=/path/to/screens/round1 \
 *     npx playwright test e2e/_data-masking-screens.spec.ts
 */
import { Page, expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loginAsAdmin } from './fixtures/admin-login';
import {
  DataMaskingMockOptions,
  installDataMaskingMock,
} from './fixtures/data-masking-mock';

const OUT =
  process.env['DM_SCREENS_DIR'] ?? 'test-results/data-masking-screens';
mkdirSync(OUT, { recursive: true });

const PAGE = '/dreamfactory/dist/#/api-security/data-masking';
type Theme = 'light' | 'dark' | 'phosphor';

test.describe.configure({ mode: 'default' });
test.setTimeout(40_000);

async function boot(
  page: Page,
  theme: Theme,
  opts: DataMaskingMockOptions = {}
) {
  await page.addInitScript(t => {
    localStorage.setItem('isDarkMode', JSON.stringify(t !== 'light'));
    localStorage.setItem('isPhosphor', JSON.stringify(t === 'phosphor'));
  }, theme);
  await installDataMaskingMock(page, opts);
  await loginAsAdmin(page);
}

async function shot(page: Page, name: string, full = false) {
  // Let motion and toasts settle; hide the caret so shots are stable.
  await page.waitForTimeout(450);
  await page.screenshot({
    path: join(OUT, `${name}.png`),
    fullPage: full,
    caret: 'hide',
  });
}

async function open(page: Page, tab = '') {
  await page.goto(`${PAGE}${tab ? `?tab=${tab}` : ''}`);
  // The mode control waits for the first scan; first run leads with its
  // call to action instead.
  // The first section of the page itself, or the way back from the others.
  await expect(
    page
      .locator('#dm-personal:visible, [data-testid="dm-back"]:visible')
      .first()
  ).toBeVisible({ timeout: 15_000 });
}

async function dismissToasts(page: Page) {
  await page
    .locator('mat-snack-bar-container')
    .evaluateAll(els =>
      els.forEach(e => ((e as HTMLElement).style.display = 'none'))
    );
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

/** One column of the list, with why it is on it. */
async function openColumn(page: Page, column: string) {
  await page.getByTestId('dm-search').fill(column);
  await page
    .getByTestId('dm-row')
    .filter({ hasText: column })
    .first()
    .getByTestId('dm-expand')
    .click();
}

test('scan progress and a wide table', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, 'light');
  await open(page);
  await scanNow(page);
  await expect(page.getByTestId('dm-scan')).toHaveText(/Scanning [1-9]/, {
    timeout: 20_000,
  });
  await page.screenshot({ path: join(OUT, 'scanning-light.png') });
  await expect(page.getByTestId('dm-scan')).toHaveText(/Scan now/, {
    timeout: 12_000,
  });
  await dismissToasts(page);
  await page.getByTestId('dm-filter-all').click();
  await page.getByTestId('dm-search').fill('american_football');
  await page.waitForTimeout(300);
  await expect(page.getByTestId('dm-row').first()).toBeVisible();
  await shot(page, 'columns-wide-table-light');
  await page.getByTestId('dm-search').fill('');
  await page.getByTestId('dm-filter-masked').click();
  await page.waitForTimeout(300);
  await shot(page, 'columns-masked-light');
});

test('phosphor masks and strips', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, 'phosphor');
  await open(page, 'masks');
  await expect(page.getByTestId('dm-masks')).toBeVisible();
  await shot(page, 'masks-phosphor');
  await page.getByTestId('dm-back').click();
  await page.getByTestId('dm-filter-all').click();
  await shot(page, 'columns-all-phosphor');
});

test('narrow 1024 dark access and masked', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await boot(page, 'dark');
  await open(page);
  await page.getByTestId('dm-filter-masked').click();
  await shot(page, 'columns-1024-masked-dark');
  await page.getByTestId('dm-tab-access').click();
  await expect(page.getByTestId('dm-access')).toBeVisible();
  await page.getByTestId('dm-admin-mode').getByText('Selected').click();
  await page.waitForTimeout(400);
  await dismissToasts(page);
  await shot(page, 'access-1024-dark');
});

test('phosphor columns', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, 'phosphor');
  await open(page);
  await page.getByTestId('dm-filter-masked').click();
  await openColumn(page, 'ni_number');
  await shot(page, 'columns-phosphor');
});

test('mobile columns', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, 'light');
  await open(page);
  await expect(page.getByTestId('dm-row').first()).toBeVisible();
  await shot(page, 'columns-mobile-light');
});

test('narrow 1024 columns', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await boot(page, 'light');
  await open(page);
  await expect(page.getByTestId('dm-row').first()).toBeVisible();
  await shot(page, 'columns-1024-light');
});

test('states: never scanned, all reviewed, no grant rights', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, 'light', { scenario: 'unscanned' });
  await open(page);
  await expect(page.getByTestId('dm-no-scan')).toBeVisible();
  await shot(page, 'columns-no-scan-light');
});

test('state: all reviewed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, 'light', { scenario: 'reviewed' });
  await open(page);
  // Nothing left to review: no To review chip (the header hides it too),
  // and the page opens on Masked.
  await expect(page.getByTestId('dm-filter-review')).toHaveCount(0);
  await expect(page.getByTestId('dm-count-review')).toHaveCount(0);
  await expect(page.getByTestId('dm-filter-masked')).toHaveClass(/is-on/);
  await shot(page, 'columns-all-reviewed-light');
});

test('state: no grant rights', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, 'light', { scenario: 'nogrant' });
  await open(page, 'access');
  await expect(page.getByTestId('dm-access-lock')).toBeVisible();
  await shot(page, 'access-locked-light');
});

test('paywall on open source', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, 'light', { license: 'OPEN SOURCE' });
  await page.goto(PAGE);
  await expect(page.locator('df-paywall')).toContainText('commercial', {
    timeout: 20_000,
  });
  await shot(page, 'paywall-opensource');
});

/*
 * Final product-owner set: numbered, clean full-viewport captures.
 *   DM_SCREENS_DIR=.../screens/final npx playwright test \
 *     -c e2e/_data-masking-screens.config.ts -g "final set"
 * Each test also writes <name>.console.json with console errors and any
 * raw transloco keys found in the visible text.
 */
const RAW_KEY =
  /\b(dataMasking|common|nav|apiSecurity|security)\.[a-zA-Z][\w.]+/g;

function watchConsole(page: Page) {
  const errors: string[] = [];
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 400));
  });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('response', r => {
    if (r.status() >= 400)
      errors.push(`http ${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return errors;
}

async function finalShot(page: Page, name: string, errors: string[]) {
  // Hide the third-party Intercom launcher; it is not part of the feature.
  await page.addStyleTag({
    content:
      '[id^="intercom"], .intercom-lightweight-app, iframe[name^="intercom"] { display: none !important; }',
  });
  await page.mouse.move(2, 890);
  await page.waitForTimeout(600);
  const text = await page.evaluate(() => document.body.innerText);
  const keys = Array.from(new Set(text.match(RAW_KEY) ?? []));
  writeFileSync(
    join(OUT, `${name}.console.json`),
    JSON.stringify({ errors: [...errors], rawKeys: keys }, null, 2)
  );
  await page.screenshot({ path: join(OUT, `${name}.png`), caret: 'hide' });
}

test('final set (light)', async ({ page }) => {
  const errors = watchConsole(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, 'light');

  await open(page);
  await expect(page.getByTestId('dm-row').first()).toBeVisible();
  await expect(page.getByTestId('dm-filter-later')).toBeVisible();
  await finalShot(page, '02-columns-review-light', errors);

  await page.getByTestId('dm-filter-masked').click();
  await openColumn(page, 'ni_number');
  await finalShot(page, '03-columns-ledger-expanded-light', errors);

  await page.getByTestId('dm-tab-access').click();
  await expect(page.getByTestId('dm-access')).toBeVisible();
  await page.waitForTimeout(500);
  await dismissToasts(page);
  await finalShot(page, '07-access-light', errors);

  await page.getByTestId('dm-back').click();
  await page.getByTestId('dm-tab-masks').click();
  await expect(page.getByTestId('dm-masks')).toBeVisible();
  await page.waitForTimeout(500);
  await finalShot(page, '08-masks-light', errors);

  await page.getByTestId('dm-back').click();
  await page.getByTestId('dm-tab-detection').click();
  await expect(page.getByTestId('dm-detection')).toBeVisible();
  await page.getByTestId('dm-add-rule').click();
  for (const term of ['lat', 'lng', 'latitude', 'longitude']) {
    await page.getByTestId('dm-rule-terms').fill(term);
    await page.getByTestId('dm-rule-terms').press('Enter');
  }
  await page.getByTestId('dm-rule-class').click();
  await page.getByRole('option', { name: 'Precise location' }).click();
  await expect(page.getByTestId('dm-rule-preview')).toContainText('Matches');
  await page.waitForTimeout(600);
  await finalShot(page, '09-detection-add-rule', errors);
  await page.keyboard.press('Escape');

  await page.getByTestId('dm-back').click();
  await page.getByTestId('dm-tab-activity').click();
  await expect(page.getByTestId('dm-activity')).toBeVisible();
  await page.waitForTimeout(800);
  await finalShot(page, '10-activity-light', errors);

  await page.getByTestId('dm-back').click();
  await page.getByTestId('dm-mode-on').click();
  await expect(page.getByTestId('dm-confirm-ok')).toBeVisible();
  await page.waitForTimeout(500);
  await finalShot(page, '06-mode-on-confirm', errors);
  await page.getByTestId('dm-confirm-cancel').click();
});

test('final set (dark)', async ({ page }) => {
  const errors = watchConsole(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page, 'dark');
  await open(page);
  await page.getByTestId('dm-filter-masked').click();
  await expect(page.getByTestId('dm-row').first()).toBeVisible();
  await page.waitForTimeout(400);
  await finalShot(page, '04-columns-masked-dark', errors);

  await page.getByTestId('dm-tab-access').click();
  await expect(page.getByTestId('dm-access')).toBeVisible();
  await page.waitForTimeout(500);
  await finalShot(page, '12-access-dark', errors);
});

test('final set (mobile)', async ({ page }) => {
  const errors = watchConsole(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, 'light');
  await open(page);
  await expect(page.getByTestId('dm-row').first()).toBeVisible();
  await page.waitForTimeout(400);
  await finalShot(page, '11-columns-mobile-390', errors);
});

/*
 * Build 2 set: first run (baselines row, first-scan progress, Preview after
 * the first scan), coverage in the Columns rail, and the Compliance page,
 * in light and dark at 1440 and 390, plus phosphor / 1024 / paywall checks.
 *   DM_SCREENS_DIR=.../screens/build2 npx playwright test \
 *     -c e2e/_data-masking-screens.config.ts -g "build2"
 */
const COMPLIANCE = '/dreamfactory/dist/#/api-security/compliance';

async function openCompliance(page: Page, baseline = '') {
  await page.goto(`${COMPLIANCE}${baseline ? `?baseline=${baseline}` : ''}`);
  await expect(page.getByTestId('cp-detail')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('cp-controls')).toBeVisible({
    timeout: 20_000,
  });
}

async function hideChrome(page: Page) {
  await page.addStyleTag({
    content:
      '[id^="intercom"], .intercom-lightweight-app, iframe[name^="intercom"] { display: none !important; }',
  });
}

async function shot2(page: Page, name: string, full = false) {
  await hideChrome(page);
  await page.mouse.move(2, 2);
  await page.waitForTimeout(500);
  await page.screenshot({
    path: join(OUT, `${name}.png`),
    fullPage: full,
    caret: 'hide',
  });
}

test.describe('build2', () => {
  for (const theme of ['light', 'dark'] as Theme[]) {
    for (const width of [1440, 390]) {
      const size = { width, height: width === 390 ? 844 : 900 };
      const tag = `${theme}-${width}`;

      test(`build2 first run ${tag}`, async ({ page }) => {
        await page.setViewportSize(size);
        await boot(page, theme, { scenario: 'unscanned' });
        await open(page);
        await expect(page.getByTestId('dm-no-scan')).toBeVisible();
        await shot2(page, `first-run-${tag}`);

        await scanNow(page, 'empty-state-action');
        await expect(page.getByTestId('dm-first-scan')).toContainText(
          /Scanning [1-9]/,
          { timeout: 20_000 }
        );
        await shot2(page, `first-scan-progress-${tag}`);

        // The server switched Off -> Preview; the page follows, no reload.
        await expect(page.getByTestId('dm-mode-preview')).toHaveClass(
          /mat-button-toggle-checked/,
          { timeout: 12_000 }
        );
        await expect(page.getByTestId('dm-row').first()).toBeVisible();
        await expect(
          page.getByText(/Scan finished\..*Preview is on\./)
        ).toBeVisible();
        await shot2(page, `first-scan-done-preview-${tag}`);
      });

      test(`build2 columns coverage ${tag}`, async ({ page }) => {
        await page.setViewportSize(size);
        await boot(page, theme, { pending: true });
        await open(page);
        await page.getByTestId('dm-filter-masked').click();
        await expect(page.getByTestId('dm-row').first()).toBeVisible();
        // Named in the list above the columns, at every width.
        await expect(page.getByTestId('dm-databases')).toContainText(
          'HR (SQL Server)'
        );
        await expect(page.getByTestId('dm-databases')).toContainText(
          'Event store'
        );
        await shot2(page, `columns-coverage-${tag}`);
      });

      test(`build2 compliance ${tag}`, async ({ page }) => {
        await page.setViewportSize(size);
        await boot(page, theme);
        await openCompliance(page, 'hipaa');
        await expect(page.locator('#cp-title')).toHaveText('HIPAA baseline');
        await shot2(page, `compliance-hipaa-${tag}`);
        if (width === 1440)
          await shot2(page, `compliance-hipaa-full-${tag}`, true);

        // Apply: the dialog lists exactly what will change.
        await page.getByTestId('cp-apply').click();
        await expect(page.getByTestId('cp-apply-changes')).toBeVisible();
        await shot2(page, `compliance-apply-dialog-${tag}`);
        await page.getByTestId('cp-apply-confirm').click();
        await expect(page.getByTestId('cp-tracking')).toBeVisible();
        await expect(
          page.getByText(/^HIPAA.* (applied|settings saved)/).first()
        ).toBeVisible();
        await shot2(page, `compliance-applied-${tag}`);
        await dismissToasts(page);

        // Manual checks expand in place.
        await page.getByTestId('cp-manual-toggle').click();
        await page
          .locator('#cp-manual-list li')
          .last()
          .scrollIntoViewIfNeeded();
        await shot2(page, `compliance-manual-${tag}`);

        // Another vertical.
        if (width === 1440) {
          await page.getByTestId('cp-rail-pci_dss').click();
        } else {
          await page.getByTestId('cp-select').click();
          await page.getByRole('option', { name: /PCI DSS/ }).click();
        }
        await expect(page.locator('#cp-title')).toHaveText('PCI DSS baseline');
        await page.waitForTimeout(300);
        await shot2(page, `compliance-pci-${tag}`);

        // Export: a real download of the evidence report.
        await page.getByTestId('cp-export').click();
        const dl = page.waitForEvent('download');
        await page.getByTestId('cp-export-csv').click();
        const file = await dl;
        expect(file.suggestedFilename()).toMatch(
          /^dreamfactory-pci_dss-baseline-\d{4}-\d{2}-\d{2}\.csv$/
        );
      });
    }
  }

  test('build2 first run with no SQL database', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await boot(page, 'light', { scenario: 'nodb' });
    await open(page);
    await expect(page.getByTestId('dm-no-databases')).toBeVisible();
    await shot2(page, 'first-run-no-databases-light-1440');
    await page.getByTestId('empty-state-action').click();
    await expect(page).toHaveURL(/api-types\/database\/create/);
  });

  test('build2 compliance phosphor and 1024', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await boot(page, 'phosphor');
    await openCompliance(page, 'pci_dss');
    await shot2(page, 'compliance-pci-phosphor-1440');
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForTimeout(400);
    await shot2(page, 'compliance-pci-phosphor-1024');
  });

  test('build2 compliance 1024 light', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await boot(page, 'light');
    await openCompliance(page, 'soc2');
    await shot2(page, 'compliance-soc2-light-1024');
  });

  test('build2 compliance paywall on open source', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await boot(page, 'light', { license: 'OPEN SOURCE' });
    await page.goto(COMPLIANCE);
    await expect(page.locator('df-paywall')).toContainText('commercial', {
      timeout: 12_000,
    });
    await shot2(page, 'compliance-paywall-opensource');
  });

  test('build2 data masking glyph bars', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await boot(page, 'light');
    await open(page);
    await page.getByTestId('dm-filter-masked').click();
    await openColumn(page, 'ni_number');
    // No raw glyphs on screen: every mask run is drawn as a bar.
    const text = await page.locator('df-dm-columns').innerText();
    expect(text).not.toContain('•');
    expect(await page.locator('.mv-bar').count()).toBeGreaterThan(0);
    await shot2(page, 'columns-masked-ledger-light-1440');
    await page.getByTestId('dm-tab-masks').click();
    await expect(page.getByTestId('dm-masks')).toBeVisible();
    await shot2(page, 'masks-light-1440');
    await page.getByTestId('dm-back').click();
    await page.getByTestId('dm-tab-activity').click();
    await expect(page.getByTestId('dm-activity')).toBeVisible();
    await page.waitForTimeout(500);
    await shot2(page, 'activity-light-1440');
  });
});
