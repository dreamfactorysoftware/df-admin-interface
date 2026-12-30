import { Page, expect, test } from '@playwright/test';
import { loginAsAdmin, waitForAppReady } from './fixtures/admin-login';

/**
 * Semantic catalog at scale, on one database service (E2E_SEMANTIC_SERVICE,
 * default `db`) with mocked responses (read-only: nothing is written to the
 * service or the catalog).
 *
 * - 1,200 tables: the editor's table picker and the draft dialog's table
 *   list render a bounded set and narrow as you type. Before, each was a
 *   mat-select with one option per table.
 * - 500 catalog entries: each side starts short and the search covers all of
 *   them, instead of rendering every row.
 * - 40 databases: the index can be searched.
 */
const SERVICE = process.env['E2E_SEMANTIC_SERVICE'] || 'db';
const CATALOG = '/dreamfactory/dist/#/ai/semantic-catalog';
const TABLES = Array.from(
  { length: 1200 },
  (_, i) => `zz_t_${String(i + 1).padStart(4, '0')}`
);

/** The table-name list the pickers load: 1,200 names instead of the real ones. */
async function mockTables(page: Page) {
  await page.route(
    new RegExp(`/api/v2/${SERVICE}/_schema\\?(.*&)?fields=name`),
    route =>
      route.fulfill({ json: { resource: TABLES.map(name => ({ name })) } })
  );
}

/** Only the list read is mocked; nothing else is intercepted. */
async function mockEntries(page: Page, entries: unknown[]) {
  await page.route(
    url => url.pathname.endsWith(`/api/v2/system/semantic/${SERVICE}`),
    route =>
      route.request().method() === 'GET'
        ? route.fulfill({ json: { resource: entries } })
        : route.continue()
  );
}

async function openCatalog(page: Page) {
  await page.goto(`${CATALOG}/${SERVICE}`, { waitUntil: 'domcontentloaded' });
  const drafts = page.getByTestId('semantic-drafts');
  await expect(drafts).toBeVisible({ timeout: 20_000 });
  return drafts;
}

async function add(page: Page, way: string) {
  await page.getByTestId('semantic-drafts').getByTestId('semantic-add').click();
  await page.getByTestId(`semantic-add-${way}`).click();
}

test.describe('semantic catalog at scale', () => {
  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
    await waitForAppReady(page);
  });

  test('editor table picker stays bounded with 1,200 tables', async ({
    page,
  }) => {
    await mockTables(page);
    await mockEntries(page, []);
    await openCatalog(page);
    await add(page, 'metric');
    const dialog = page.locator('mat-dialog-container');
    const picker = dialog.getByTestId('semantic-editor-table');
    await picker.click();
    const options = page.locator('.cdk-overlay-pane mat-option');
    await expect(options.first()).toBeVisible();
    // A page of names plus the "N more match" line, never 1,200 nodes.
    expect(await options.count()).toBeLessThanOrEqual(51);
    const panel = await page.locator('.cdk-overlay-pane').last().boundingBox();
    expect(panel!.height).toBeLessThanOrEqual(300);

    // Typing narrows to the one table, past the first page.
    await picker.fill('zz_t_1187');
    await expect(options).toHaveCount(1);
    await options.first().click();
    await expect(picker).toHaveValue('zz_t_1187');
    await page.keyboard.press('Escape');
    await page.getByTestId('semantic-confirm').click();
    await expect(dialog).toHaveCount(0);
  });

  test('draft dialog table list is bounded, searchable and capped', async ({
    page,
  }) => {
    await mockTables(page);
    await mockEntries(page, []);
    await page.route(
      url =>
        url.pathname.endsWith('/api/v2/system/service') &&
        url.search.includes('ai_connection'),
      route =>
        route.fulfill({
          json: { resource: [{ id: 1, name: 'mock_ai', label: 'Mock AI' }] },
        })
    );
    // Nothing may reach the real _draft endpoint from this test.
    await page.route(`**/api/v2/system/semantic/${SERVICE}/_draft`, route =>
      route.abort()
    );
    await openCatalog(page);
    await add(page, 'ai');
    const dialog = page.locator('mat-dialog-container');

    const chips = dialog.getByTestId('semantic-draft-tables-item');
    await expect(chips.first()).toBeVisible({ timeout: 15_000 });
    expect(await chips.count()).toBeLessThanOrEqual(60);
    const list = await dialog
      .getByTestId('semantic-draft-tables-list')
      .boundingBox();
    expect(list!.height).toBeLessThanOrEqual(320);
    // 1,200 > 60: tables are required before the draft can run.
    await expect(dialog.getByTestId('semantic-draft-run')).toBeDisabled();

    await dialog
      .getByTestId('semantic-draft-tables-search')
      .locator('input')
      .fill('zz_t_118');
    await expect(chips).toHaveCount(10);
    await chips.nth(0).click();
    await chips.nth(1).click();
    await expect(
      dialog.getByTestId('semantic-draft-tables-picked')
    ).toContainText('2 of 60');
    await expect(dialog.getByTestId('semantic-draft-run')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('each side of 500 entries starts short; the search covers all', async ({
    page,
  }) => {
    const entries = Array.from({ length: 500 }, (_, i) => ({
      id: 900000 + i,
      service: SERVICE,
      kind: 'term',
      name: `zz term ${String(i + 1).padStart(3, '0')}`,
      description: null,
      definition: { meaning: `meaning ${i + 1}` },
      status: i % 5 ? 'approved' : 'draft',
      source: 'manual',
      stale_reason: null,
      approved_date: null,
      approved_by_id: null,
      created_date: '',
      last_modified_date: '',
    }));
    await mockEntries(page, entries);
    const drafts = await openCatalog(page);
    const agents = page.getByTestId('semantic-agents');
    const waiting = drafts.getByTestId('semantic-row');
    const approved = agents.getByTestId('semantic-row');
    await expect(waiting).toHaveCount(25);
    await expect(approved).toHaveCount(25);
    // The headings count all of them.
    await expect(drafts.getByRole('heading', { level: 2 })).toContainText(
      '100'
    );
    await expect(agents.getByRole('heading', { level: 2 })).toContainText(
      '400'
    );
    await expect(waiting.first()).toHaveAttribute('data-name', 'zz term 001');

    // Entry 496 is past the first 25 drafts, and the search finds it.
    const search = page.getByTestId('semantic-search');
    await search.fill('zz term 49');
    await expect(waiting).toHaveCount(2);
    await expect(approved).toHaveCount(8);
    await expect(agents.getByTestId('semantic-show-all')).toHaveCount(0);
    await search.fill('');
    await expect(waiting).toHaveCount(25);

    const all = drafts.getByTestId('semantic-show-all');
    await expect(all).toHaveText(/Show all 100/);
    await all.click();
    await expect(waiting).toHaveCount(100);
    await expect(all).toHaveCount(0);
    // Focus goes on to the first row it added (every 5th is a draft).
    await expect(waiting.nth(25).getByTestId('semantic-edit')).toBeFocused();
    await expect(approved).toHaveCount(25);
  });

  test('the index of 40 databases can be searched, drafts first', async ({
    page,
  }) => {
    await page.route(
      url => url.pathname.endsWith('/api/v2/system/semantic'),
      route =>
        route.fulfill({
          json: {
            resource: Array.from({ length: 40 }, (_, i) => ({
              service: `zz_db_${i + 1}`,
              label: `Database ${i + 1}`,
              type: 'mysql',
              counts: i === 36 ? { term: { draft: 2, stale: 1 } } : {},
            })),
          },
        })
    );
    await page.goto(CATALOG, { waitUntil: 'domcontentloaded' });
    const rows = page.getByTestId('semantic-index-row');
    await expect(rows).toHaveCount(40);
    await expect(rows.first()).toHaveAttribute('data-service', 'zz_db_37');
    await expect(rows.first()).toContainText('1 out of date');
    // By name, as a person counts: 1, 2, 3 and not 1, 10, 11.
    await expect(rows.nth(2)).toHaveAttribute('data-service', 'zz_db_2');

    const search = page.getByTestId('semantic-index-search');
    await search.fill('database 37');
    await expect(rows).toHaveCount(1);
    await search.fill('nowhere');
    await expect(rows).toHaveCount(0);
    await expect(page.getByTestId('semantic-index-none')).toContainText(
      'nowhere'
    );
  });
});
