import {
  APIRequestContext,
  Locator,
  Page,
  expect,
  test,
} from '@playwright/test';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  loginAsAdmin,
  waitForAppReady,
} from './fixtures/admin-login';
import { DfApi } from './fixtures/df-api';

/**
 * The semantic catalog (df-semantic) at /ai/semantic-catalog and
 * /ai/semantic-catalog/:service.
 *
 * Drives the real UI against one SQL database service (E2E_SEMANTIC_SERVICE,
 * default `db`): create, approve, run, switch, check, import, export, delete.
 *
 * Non-destructive: entries are named `uitest ...`, the tables are
 * uitest_orders and uitest_scratch, and the MCP server is uitest_semantic_mcp.
 * They are removed before and after. A uitest_orders table that was already
 * there is used as it is and kept. "Approve all" only ever sees what this
 * suite made (see onlyOurs).
 *
 * Screenshots (light and dark) are written only when SEM_SCREENS_DIR is set.
 */

const SERVICE = process.env['E2E_SEMANTIC_SERVICE'] || 'db';
const SCREENS = process.env['SEM_SCREENS_DIR'];
const BASE = '/dreamfactory/dist/#';
const CATALOG = '/ai/semantic-catalog';

const PREFIX = 'uitest ';
const TERM = `${PREFIX}open order`;
const METRIC = `${PREFIX}revenue`;
const QUERY = `${PREFIX}orders for a customer`;
const QUESTION = 'What are the orders for customer X?';
const BAD = `${PREFIX}bad metric`;
const NOTE = `${PREFIX}zero totals`;
const NOTE_TEXT = 'Orders with total_amount = 0 are test rows; exclude them.';
const IMPORTED = `${PREFIX}imported term`;
const REFUSED = `${PREFIX}refused metric`;
const UNTOUCHED = `${PREFIX}untouched filter`;
const SEEDED = `${PREFIX}order status`;

const ORDERS = 'uitest_orders';
const SCRATCH = 'uitest_scratch';
const MCP = 'uitest_semantic_mcp';
const MCP_LABEL = 'uitest semantic agent';

interface Order {
  status: string;
  total_amount: number;
  order_date: string;
  customer_id: number;
}
const ROWS: Order[] = [
  {
    status: 'pending',
    total_amount: 12.5,
    order_date: '2026-01-03',
    customer_id: 1,
  },
  {
    status: 'processing',
    total_amount: 30,
    order_date: '2026-01-05',
    customer_id: 2,
  },
  {
    status: 'shipped',
    total_amount: 1000.25,
    order_date: '2026-01-09',
    customer_id: 1,
  },
  {
    status: 'cancelled',
    total_amount: 7,
    order_date: '2026-01-11',
    customer_id: 3,
  },
];

const FIELDS = [
  { name: 'id', type: 'id' },
  {
    name: 'status',
    type: 'string',
    label: SEEDED,
    description: 'Order status: pending, processing, shipped or cancelled.',
  },
  { name: 'total_amount', type: 'decimal', precision: 10, scale: 2 },
  { name: 'order_date', type: 'date' },
  { name: 'customer_id', type: 'integer' },
];

interface Entry {
  id: number;
  kind: string;
  name: string;
  status: string;
  source: string;
  description: string | null;
  definition: any;
}

// ----- the API, for setup, cleanup and checking what was stored -----

/** Session token of the running suite; every test file run logs in once. */
let token = '';
/** What uitest_orders holds: the numbers Run has to show. */
let orders: Order[] = [];
let keepOrders = false;

async function login(request: APIRequestContext) {
  const resp = await request.post('/api/v2/system/admin/session', {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  expect(resp.ok(), `admin API login HTTP ${resp.status()}`).toBe(true);
  token = (await resp.json()).session_token;
}

async function call(
  request: APIRequestContext,
  method: string,
  path: string,
  data?: unknown
) {
  const resp = await request.fetch(`/api/v2/${path}`, {
    method,
    headers: { 'X-DreamFactory-Session-Token': token },
    ...(data === undefined ? {} : { data }),
  });
  expect(
    resp.ok(),
    `${method} ${path} -> HTTP ${resp.status()}: ${await resp.text()}`
  ).toBe(true);
  return resp.json();
}

async function listEntries(request: APIRequestContext): Promise<Entry[]> {
  return (
    (await call(request, 'GET', `system/semantic/${SERVICE}`)).resource ?? []
  );
}

async function stored(request: APIRequestContext, name: string) {
  const found = (await listEntries(request)).find(e => e.name === name);
  expect(found, `${name} is stored`).toBeTruthy();
  return found!;
}

async function createEntry(
  request: APIRequestContext,
  entry: Pick<Entry, 'kind' | 'name' | 'definition'>
): Promise<Entry> {
  return (await call(request, 'POST', `system/semantic/${SERVICE}`, entry))
    .resource[0];
}

async function tableNames(request: APIRequestContext): Promise<string[]> {
  const list = await call(request, 'GET', `${SERVICE}/_schema?fields=name`);
  return (list.resource ?? []).map((t: { name: string }) => t.name);
}

async function createTable(request: APIRequestContext, name: string) {
  await call(request, 'POST', `${SERVICE}/_schema`, {
    resource: [{ name, field: FIELDS }],
  });
}

async function dropTable(request: APIRequestContext, name: string) {
  if ((await tableNames(request)).includes(name)) {
    await call(request, 'DELETE', `${SERVICE}/_schema/${name}`);
  }
}

async function cleanup(request: APIRequestContext) {
  for (const e of await listEntries(request)) {
    if (e.name.startsWith(PREFIX)) {
      await call(request, 'DELETE', `system/semantic/${SERVICE}/${e.id}`);
    }
  }
  await (await DfApi.login(request)).deleteByNamePrefix(MCP);
  await dropTable(request, SCRATCH);
}

// ----- the UI -----

async function shot(page: Page, name: string, target?: Locator) {
  if (!SCREENS) return;
  const path = `${SCREENS}/${name}.png`;
  if (target) await target.screenshot({ path });
  else await page.screenshot({ path });
}

const dialogOf = (page: Page) => page.locator('mat-dialog-container');
const drafts = (page: Page) => page.getByTestId('semantic-drafts');
const agents = (page: Page) => page.getByTestId('semantic-agents');

/** An entry's row, on whichever side it is. */
function row(scope: Page | Locator, name: string) {
  return scope.locator(`[data-testid="semantic-row"][data-name="${name}"]`);
}

async function toast(page: Page, text: string | RegExp) {
  await expect(
    page.locator('mat-snack-bar-container').filter({ hasText: text })
  ).toBeVisible();
}

const exactly = (text: string) =>
  new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);

/** A column's option may also say what the column holds. */
const option = (page: Page, name: string) =>
  page
    .locator('.cdk-overlay-pane mat-option')
    .filter({ has: page.locator('span', { hasText: exactly(name) }) });

/** Type into a table or column picker and choose the exact name. */
async function pick(page: Page, input: Locator, name: string) {
  await input.click();
  await input.fill(name);
  await option(page, name).first().click();
  await expect(input).toHaveValue(name);
  await expect(page.locator('.mat-mdc-autocomplete-panel')).toHaveCount(0);
}

/** Choose option(s) in a mat-select. */
async function choose(page: Page, select: Locator, ...names: string[]) {
  const panel = page.locator('.mat-mdc-select-panel');
  await select.click();
  await expect(panel).toBeVisible();
  for (const name of names) await option(page, name).click();
  // A multi-select stays open; close only its panel, never the dialog.
  if (
    await select.evaluate(el =>
      el.classList.contains('mat-mdc-select-multiple')
    )
  )
    await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
}

async function openCatalog(page: Page) {
  await page.goto(`${BASE}${CATALOG}/${SERVICE}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(drafts(page)).toBeVisible({ timeout: 20_000 });
  return page.getByTestId('semantic-catalog');
}

/** Add something, from the Add menu. */
async function add(page: Page, way: string) {
  const menu = drafts(page).getByTestId('semantic-add');
  const item = page.getByTestId(`semantic-add-${way}`);
  await menu.click();
  await item.click();
  await expect(dialogOf(page)).toBeVisible();
}

async function pageMenu(page: Page, item: string) {
  await page.getByTestId('semantic-page-menu').click();
  await page.getByTestId(item).click();
}

async function entryMenu(page: Page, name: string, item: string) {
  await row(page, name).getByTestId('semantic-more').click();
  await page.getByTestId(item).click();
}

async function approve(page: Page, name: string) {
  await row(drafts(page), name).getByTestId('semantic-approve').click();
  // Asked once, where a server does not send this catalog yet.
  const also = page.getByTestId('semantic-confirm-also');
  await also
    .or(row(agents(page), name))
    .first()
    .waitFor();
  if (await also.isVisible()) {
    await also.getByRole('checkbox').uncheck();
    await page.getByTestId('semantic-confirm').click();
  }
  await expect(row(agents(page), name)).toBeVisible();
  await expect(row(drafts(page), name)).toHaveCount(0);
}

/** The block agents receive, as the page shows it. */
async function openJson(page: Page): Promise<any> {
  await page.getByTestId('semantic-json-open').click();
  const dialog = dialogOf(page);
  const request = dialog.getByTestId('semantic-json-request');
  await expect(request).toBeVisible();
  // It begins with what a key gets; an administrator is sent everything.
  const receiver = dialog.getByTestId('semantic-json-receiver');
  if (await receiver.isVisible()) {
    await receiver.click();
    await page.getByRole('option', { name: 'An administrator' }).click();
    await expect(request).toBeVisible();
  }
  const block = dialog.getByTestId('semantic-json-block');
  await expect(block).toBeVisible();
  return JSON.parse((await block.textContent())!).semantics;
}

async function closeDialog(page: Page) {
  await page.keyboard.press('Escape');
  await expect(dialogOf(page)).toHaveCount(0);
}

const numberOf = (text: string | null) =>
  Number((text ?? '').replace(/[^\d.-]/g, ''));

/**
 * Show the page only entries made since `known` was taken, so that approving
 * all of them cannot approve a draft somebody else left on this service.
 */
async function onlyOurs(page: Page, known: Set<number>) {
  await page.route(
    url => url.pathname.endsWith(`/api/v2/system/semantic/${SERVICE}`),
    async route => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({
        response,
        json: {
          ...body,
          resource: body.resource.filter((e: Entry) => !known.has(e.id)),
        },
      });
    }
  );
}

/**
 * Make the column picker offer a column the database does not have, as a
 * stale schema cache would, so the server's 400 can be exercised from the UI.
 */
async function injectUnknownColumn(page: Page) {
  await page.route(`**/api/v2/${SERVICE}/_schema/${ORDERS}`, async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.field = [...(body.field ?? []), { name: 'amount' }];
    await route.fulfill({ response, json: body });
  });
}

test.describe.serial('semantic catalog', () => {
  // Each test signs in and goes through several dialogs.
  test.describe.configure({ timeout: 90_000 });

  let jsErrors: string[] = [];
  /** Entries this suite did not make. */
  let known = new Set<number>();

  test.beforeAll(async ({ request }) => {
    await login(request);
    await cleanup(request);
    known = new Set((await listEntries(request)).map(e => e.id));

    keepOrders = (await tableNames(request)).includes(ORDERS);
    if (!keepOrders) {
      await createTable(request, ORDERS);
      await call(request, 'POST', `${SERVICE}/_table/${ORDERS}`, {
        resource: ROWS,
      });
    }
    orders = (await call(request, 'GET', `${SERVICE}/_table/${ORDERS}`))
      .resource;
    expect(orders.length, `${ORDERS} has rows`).toBeGreaterThan(0);

    // A server of our own: no live one has its switch turned.
    await (
      await DfApi.login(request)
    ).createServices([
      {
        name: MCP,
        label: MCP_LABEL,
        type: 'mcp',
        is_active: true,
        config: { exposed_services: [SERVICE], semantic_catalog: false },
      },
    ]);
  });

  test.afterAll(async ({ request }) => {
    await login(request);
    // The terms "Use column comments" made from tables that are not ours.
    for (const id of seededIds) {
      if ((await listEntries(request)).some(e => e.id === id)) {
        await call(request, 'DELETE', `system/semantic/${SERVICE}/${id}`);
      }
    }
    await cleanup(request);
    if (!keepOrders) await dropTable(request, ORDERS);
  });

  const seededIds = new Set<number>();

  test.beforeEach(async ({ page }) => {
    jsErrors = [];
    page.on('pageerror', e => jsErrors.push(e.message));
    await loginAsAdmin(page);
    await waitForAppReady(page);
  });

  test.afterEach(() => {
    expect(jsErrors, 'uncaught JS exceptions').toEqual([]);
  });

  test('the AI nav leads to the databases, and a database to its catalog', async ({
    page,
    request,
  }) => {
    const overview: Array<{ service: string; label: string }> = (
      await call(request, 'GET', 'system/semantic?all=true')
    ).resource;
    const label = overview.find(r => r.service === SERVICE)!.label || SERVICE;

    await page.getByTestId('menu-everything').click();
    const link = page.getByTestId('nav-ai-semantic-catalog');
    await expect(link).toHaveText(/Semantic catalog/);
    await link.click();

    // A server with one database opens it directly.
    if (overview.length > 1) {
      await expect(page).toHaveURL(new RegExp(`#${CATALOG}$`));
      await expect(page.getByTestId('semantic-index-row')).toHaveCount(
        overview.length
      );
      await shot(page, 'light-index');
      await page
        .locator(
          `[data-testid="semantic-index-row"][data-service="${SERVICE}"]`
        )
        .getByRole('link')
        .click();
    }
    await expect(page).toHaveURL(new RegExp(`#${CATALOG}/${SERVICE}$`));
    await expect(drafts(page)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(label);
  });

  test('the database service page links to its catalog', async ({
    page,
    request,
  }) => {
    const services = await call(
      request,
      'GET',
      `system/service?filter=${encodeURIComponent(`name=${SERVICE}`)}&fields=id`
    );
    await page.goto(
      `${BASE}/api-connections/api-types/database/${services.resource[0].id}`
    );
    const link = page.getByTestId('semantic-jump');
    await expect(link).toHaveAttribute(
      'href',
      new RegExp(`#${CATALOG}/${SERVICE}$`)
    );
    // The catalog itself is no longer on this page.
    await expect(page.getByTestId('semantic-catalog')).toHaveCount(0);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`#${CATALOG}/${SERVICE}$`));
    await expect(drafts(page)).toBeVisible();
  });

  test('create a term, a metric and a query; approving moves them across', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await openCatalog(page);
    const dialog = dialogOf(page);

    // ---- term ----
    await add(page, 'term');
    await expect(dialog.getByTestId('semantic-editor-title')).toHaveText(
      /Create term/
    );
    await dialog.getByTestId('semantic-editor-name').fill(TERM);
    await dialog
      .getByTestId('semantic-editor-meaning')
      .fill('An order that has not shipped yet: pending or processing.');
    const synonyms = dialog.getByTestId('semantic-editor-synonyms');
    for (const s of ['open', 'in-flight order']) {
      await synonyms.fill(s);
      await synonyms.press('Enter');
    }
    await pick(page, dialog.getByTestId('semantic-editor-map-table'), ORDERS);
    await pick(page, dialog.getByTestId('semantic-editor-map-field'), 'status');
    await dialog
      .getByTestId('semantic-editor-map-mode')
      .getByText('Some rows')
      .click();
    const where = dialog.getByTestId('semantic-condition');
    await pick(page, where.getByTestId('semantic-condition-column'), 'status');
    await choose(
      page,
      where.getByTestId('semantic-condition-operator'),
      'is one of'
    );
    const values = where.getByTestId('semantic-condition-values');
    for (const s of ['pending', 'processing']) {
      await values.fill(s);
      await values.press('Enter');
    }
    await shot(page, 'light-editor-term', dialog);
    await dialog.getByTestId('semantic-editor-save-draft').click();
    await expect(dialog).toHaveCount(0);
    await expect(row(drafts(page), TERM)).toHaveAttribute(
      'data-status',
      'draft'
    );
    expect((await stored(request, TERM)).definition).toMatchObject({
      synonyms: ['open', 'in-flight order'],
      maps_to: {
        table: ORDERS,
        field: 'status',
        filter: expect.stringMatching(
          /^\(?status in \('pending', ?'processing'\)\)?$/i
        ),
      },
    });

    // ---- metric ----
    await add(page, 'metric');
    await dialog.getByTestId('semantic-editor-name').fill(METRIC);
    await pick(page, dialog.getByTestId('semantic-editor-table'), ORDERS);
    await choose(
      page,
      dialog.getByTestId('semantic-editor-agg-function'),
      'Sum'
    );
    await pick(
      page,
      dialog.getByTestId('semantic-editor-agg-field'),
      'total_amount'
    );
    await choose(
      page,
      dialog.getByTestId('semantic-editor-group-by'),
      'status'
    );
    await dialog.getByTestId('semantic-editor-options').click();
    await dialog.getByTestId('semantic-editor-agg-alias').fill('revenue');
    await dialog.getByTestId('semantic-editor-unit').fill('USD');
    await shot(page, 'light-editor-metric', dialog);
    await dialog.getByTestId('semantic-editor-save-draft').click();
    await expect(dialog).toHaveCount(0);
    await expect(row(drafts(page), METRIC)).toContainText(ORDERS);
    expect((await stored(request, METRIC)).definition).toMatchObject({
      table: ORDERS,
      aggregates: [
        { function: 'SUM', field: 'total_amount', alias: 'revenue' },
      ],
      group_by: ['status'],
      unit: 'USD',
    });

    // ---- query, with a value the agent fills in ----
    await add(page, 'query');
    await dialog.getByTestId('semantic-editor-question').fill(QUESTION);
    await dialog.getByTestId('semantic-editor-options').click();
    // The question names it until somebody types a name.
    await expect(dialog.getByTestId('semantic-editor-name')).toHaveValue(
      QUESTION
    );
    await dialog.getByTestId('semantic-editor-name').fill(QUERY);
    await pick(page, dialog.getByTestId('semantic-editor-table'), ORDERS);
    await choose(
      page,
      dialog.getByTestId('semantic-editor-fields'),
      'id',
      'order_date',
      'status',
      'total_amount'
    );
    await dialog.getByTestId('semantic-conditions-add').click();
    await pick(
      page,
      where.getByTestId('semantic-condition-column'),
      'customer_id'
    );
    await where.getByRole('checkbox', { name: 'Agent fills in' }).check();
    await expect(where.getByTestId('semantic-condition-param')).toHaveValue(
      'customer_id'
    );
    // The type follows the column; nobody has to pick it.
    await expect(
      where.getByTestId('semantic-condition-param-type')
    ).toContainText('Whole number');
    await where
      .getByTestId('semantic-condition-param-description')
      .fill('Customer number');
    await pick(
      page,
      dialog.getByTestId('semantic-editor-sort-column'),
      'order_date'
    );
    await dialog
      .getByTestId('semantic-editor-sort-direction')
      .getByText('Descending')
      .click();
    await dialog.getByTestId('semantic-editor-limit').fill('20');
    await shot(page, 'light-editor-query', dialog);
    await dialog.getByTestId('semantic-editor-save-draft').click();
    await expect(dialog).toHaveCount(0);
    // A query is recognised by its question.
    await expect(
      row(drafts(page), QUERY).getByTestId('semantic-edit')
    ).toHaveText(QUESTION);
    expect((await stored(request, QUERY)).definition).toMatchObject({
      question: QUESTION,
      table: ORDERS,
      fields: ['id', 'order_date', 'status', 'total_amount'],
      filter: expect.stringMatching(/^\(?customer_id = \{customer_id\}\)?$/),
      order: expect.stringMatching(/^order_date desc$/i),
      limit: 20,
      params: [
        {
          name: 'customer_id',
          type: 'integer',
          description: 'Customer number',
        },
      ],
    });

    // ---- approving moves each one to the agents' side ----
    for (const name of [TERM, METRIC, QUERY]) {
      await expect(row(agents(page), name)).toHaveCount(0);
      await approve(page, name);
      await toast(page, `${name} approved`);
    }
    await shot(page, 'light-page');

    // ---- and back ----
    await entryMenu(page, METRIC, 'semantic-unapprove');
    await expect(row(drafts(page), METRIC)).toBeVisible();
    await expect(row(agents(page), METRIC)).toHaveCount(0);
    expect((await stored(request, METRIC)).status).toBe('draft');
    await approve(page, METRIC);
    expect((await stored(request, METRIC)).status).toBe('approved');

    // ---- everything still matches the schema ----
    await pageMenu(page, 'semantic-check');
    await toast(page, 'Everything still matches the database');
  });

  test('Run shows the real numbers, and asks for what an agent would fill in', async ({
    page,
  }) => {
    await openCatalog(page);
    const dialog = dialogOf(page);
    const sum = orders.reduce((s, o) => s + Number(o.total_amount), 0);

    // A term counts its rows.
    const term = row(page, TERM);
    await term.getByTestId('semantic-run').click();
    await expect(term.getByTestId('semantic-run-value')).toHaveText(/\d/);
    expect(
      numberOf(await term.getByTestId('semantic-run-value').textContent())
    ).toBe(
      orders.filter(o => ['pending', 'processing'].includes(o.status)).length
    );

    // A metric split by a column is a table with one row per value.
    const metric = row(page, METRIC);
    await metric.getByTestId('semantic-run').click();
    const table = metric.getByTestId('semantic-run-table');
    await expect(table.locator('thead')).toContainText('revenue (USD)');
    const byStatus = new Map<string, number>();
    for (const o of orders) {
      byStatus.set(
        o.status,
        (byStatus.get(o.status) ?? 0) + Number(o.total_amount)
      );
    }
    await expect(table.locator('tbody tr')).toHaveCount(
      Math.min(5, byStatus.size)
    );
    for (const tr of await table.locator('tbody tr').all()) {
      const [status, amount] = await tr.locator('td').allTextContents();
      expect(numberOf(amount), status.trim()).toBeCloseTo(
        byStatus.get(status.trim())!,
        2
      );
    }

    // A query asks for the value first, then shows the rows.
    const query = row(page, QUERY);
    const customer = orders[0].customer_id;
    await query.getByTestId('semantic-run').click();
    const param = query.getByTestId('semantic-run-param');
    await expect(param).toBeFocused();
    await param.fill(String(customer));
    await param.press('Enter');
    const result = query.getByTestId('semantic-run-table').locator('tbody tr');
    await expect(result).toHaveCount(
      Math.min(5, orders.filter(o => o.customer_id === customer).length)
    );
    await shot(page, 'light-ran');

    // The editor runs what is on screen: without the split, one number.
    await metric.getByTestId('semantic-edit').click();
    await choose(
      page,
      dialog.getByTestId('semantic-editor-group-by'),
      'status'
    );
    await dialog.getByTestId('semantic-run').click();
    const value = dialog.getByTestId('semantic-run-value');
    await expect(value).toHaveText(/\d/);
    expect(numberOf(await value.textContent())).toBeCloseTo(sum, 2);
    await expect(dialog.getByTestId('semantic-run-single')).toContainText(
      'USD'
    );

    // Leaving it asks before the change is thrown away.
    await page.keyboard.press('Escape');
    await page.getByTestId('semantic-confirm').click();
    await expect(dialog).toHaveCount(0);
    await expect(row(agents(page), METRIC)).toBeVisible();
  });

  test('What agents receive', async ({ page }) => {
    await page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write']);
    await openCatalog(page);
    const dialog = dialogOf(page);
    const json = await openJson(page);
    await shot(page, 'light-json', dialog);

    expect(json.glossary).toContainEqual(
      expect.objectContaining({
        term: TERM,
        synonyms: ['open', 'in-flight order'],
        table: ORDERS,
      })
    );
    const named = (list: any[], name: string) =>
      list.find(e => e.name === name);
    expect(named(json.metrics, METRIC)).toMatchObject({
      unit: 'USD',
      run_with: {
        tool: 'aggregate_data',
        arguments: { table_name: ORDERS, group_by: expect.anything() },
      },
    });
    expect(named(json.verified_queries, QUERY)).toMatchObject({
      question: QUESTION,
      params: [{ name: 'customer_id', type: 'integer' }],
      run_with: {
        tool: 'get_table_data',
        arguments: {
          table_name: ORDERS,
          filter: expect.stringContaining('{customer_id}'),
        },
      },
    });

    await expect(dialog.getByTestId('semantic-json-request')).toContainText(
      `/api/v2/${SERVICE}/_spec?model=semantics`
    );
    const copy = dialog.getByTestId('semantic-json-copy');
    await copy.click();
    await expect(copy).toContainText('Copied');
    await closeDialog(page);
  });

  test('a note becomes a warning ahead of the glossary, or a plain note', async ({
    page,
  }) => {
    await openCatalog(page);
    const dialog = dialogOf(page);

    await add(page, 'note');
    await expect(dialog.getByTestId('semantic-editor-title')).toHaveText(
      /Create note/
    );
    await dialog.getByTestId('semantic-editor-text').fill(NOTE_TEXT);
    await dialog.getByTestId('semantic-editor-options').click();
    await dialog.getByTestId('semantic-editor-name').fill(NOTE);
    await pick(
      page,
      dialog.getByTestId('semantic-editor-target-table'),
      ORDERS
    );
    await pick(
      page,
      dialog.getByTestId('semantic-editor-target-field'),
      'total_amount'
    );
    await shot(page, 'light-editor-note', dialog);
    await dialog.getByTestId('semantic-editor-save-draft').click();
    await expect(dialog).toHaveCount(0);
    await expect(row(drafts(page), NOTE)).toContainText(NOTE_TEXT);
    await expect(row(drafts(page), NOTE)).toContainText(
      `${ORDERS}.total_amount`
    );
    await approve(page, NOTE);

    let json = await openJson(page);
    const said = `${NOTE} (${ORDERS}.total_amount): ${NOTE_TEXT}`;
    expect(json.warnings).toContain(said);
    const keys = Object.keys(json);
    expect(keys.indexOf('warnings')).toBeLessThan(keys.indexOf('glossary'));
    await closeDialog(page);

    // Saving an approved entry sends it back to the drafts.
    await row(page, NOTE).getByTestId('semantic-edit').click();
    await dialog
      .getByTestId('semantic-editor-severity')
      .getByText('Info')
      .click();
    await dialog.getByTestId('semantic-editor-save-draft').click();
    await expect(dialog).toHaveCount(0);
    await expect(row(drafts(page), NOTE)).toBeVisible();
    await approve(page, NOTE);

    json = await openJson(page);
    expect(json.notes).toContain(said);
    expect(json.warnings ?? []).not.toContain(said);
    await closeDialog(page);
  });

  test('a filter nobody edited is stored byte for byte', async ({
    page,
    request,
  }) => {
    // Spacing, redundant brackets and case the rows would write differently,
    // and nesting they cannot express at all.
    const filters = [
      `( status='pending' )  OR ((status  =  'shipped'))`,
      `((status = 'pending') or (status = 'shipped')) and (total_amount>0)`,
    ];
    for (const filter of filters) {
      const { id } = await createEntry(request, {
        kind: 'metric',
        name: UNTOUCHED,
        definition: {
          table: ORDERS,
          aggregates: [{ function: 'COUNT', field: '*' }],
          filter,
        },
      });
      expect((await stored(request, UNTOUCHED)).definition.filter).toBe(filter);

      await openCatalog(page);
      // openCatalog on the page already open does not load it again.
      await page.reload({ waitUntil: 'domcontentloaded' });
      const dialog = dialogOf(page);

      // Another part of the definition changes, so all of it is sent.
      await row(page, UNTOUCHED).getByTestId('semantic-edit').click();
      await dialog.getByTestId('semantic-editor-options').click();
      await dialog.getByTestId('semantic-editor-unit').fill('orders');
      await dialog.getByTestId('semantic-editor-save-draft').click();
      await expect(dialog).toHaveCount(0);
      let now = await stored(request, UNTOUCHED);
      expect(now.definition.unit).toBe('orders');
      expect(now.definition.filter).toBe(filter);

      // Only the description changes: the definition is not sent at all.
      await row(page, UNTOUCHED).getByTestId('semantic-edit').click();
      await dialog
        .getByTestId('semantic-editor-description')
        .fill('Orders that count.');
      const patch = page.waitForRequest(r => r.method() === 'PATCH');
      await dialog.getByTestId('semantic-editor-save-draft').click();
      expect((await patch).postDataJSON()).toEqual({
        description: 'Orders that count.',
      });
      await expect(dialog).toHaveCount(0);
      now = await stored(request, UNTOUCHED);
      expect(now.description).toBe('Orders that count.');
      expect(now.definition.filter).toBe(filter);

      await call(request, 'DELETE', `system/semantic/${SERVICE}/${id}`);
    }
  });

  test('use column comments, approve all; draft with AI (mocked); import; export', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await onlyOurs(page, known);
    await openCatalog(page);
    const dialog = dialogOf(page);
    const before = new Set((await listEntries(request)).map(e => e.id));

    // ---- the comments of the columns become drafts ----
    const menu = drafts(page).getByTestId('semantic-add');
    const comments = page.getByTestId('semantic-add-comments');
    await expect(menu).toBeVisible();
    // An empty catalog has a button for them, others have them in the menu.
    if (!(await comments.isVisible())) await menu.click();
    const answered = page.waitForResponse(
      r => r.url().includes('/_seed') && !r.url().includes('dry_run')
    );
    await comments.click();
    await answered;
    for (const e of await listEntries(request)) {
      if (!before.has(e.id)) seededIds.add(e.id);
    }
    await toast(page, `${seededIds.size} added to drafts`);
    await expect(row(drafts(page), SEEDED)).toBeVisible();
    expect(await stored(request, SEEDED)).toMatchObject({
      source: 'seeded',
      status: 'draft',
      definition: { maps_to: { table: ORDERS, field: 'status' } },
    });

    // ---- approve everything that waits, at once ----
    await createEntry(request, {
      kind: 'term',
      name: UNTOUCHED,
      definition: { meaning: 'A second draft', maps_to: { table: ORDERS } },
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(row(drafts(page), UNTOUCHED)).toBeVisible();
    const waiting = seededIds.size + 1;
    await drafts(page).getByTestId('semantic-approve-all').click();
    await expect(dialog).toContainText(`Approve ${waiting} drafts?`);
    await shot(page, 'light-approve-all');
    await page.getByTestId('semantic-confirm').click();
    await toast(page, `${waiting} approved`);
    await expect(drafts(page).getByTestId('semantic-row')).toHaveCount(0);
    await expect(drafts(page)).toContainText('Nothing to confirm');
    await expect(row(agents(page), SEEDED)).toBeVisible();

    // ---- draft with AI: the backend has its own tests; here the dialog ----
    await page.route(
      url =>
        url.pathname.endsWith('/api/v2/system/service') &&
        url.search.includes('ai_connection'),
      route =>
        route.fulfill({
          json: { resource: [{ id: 1, name: 'mock_ai', label: 'Mock AI' }] },
        })
    );
    let sent: any = null;
    await page.route(
      url => url.pathname.endsWith(`/system/semantic/${SERVICE}/_draft`),
      route => {
        sent = route.request().postDataJSON();
        return route.fulfill({
          json: {
            ai_service: 'mock_ai',
            model: 'mock-1',
            input_tokens: 1200,
            output_tokens: 300,
            proposed: 2,
            created: 0,
            rejected: [
              {
                index: 1,
                kind: 'metric',
                name: 'bogus',
                reason: `column ${ORDERS}.amount does not exist`,
              },
            ],
            entries: [],
          },
        });
      }
    );
    await add(page, 'ai');
    await expect(dialog.getByTestId('semantic-draft-title')).toHaveText(
      /Draft with AI/
    );
    await expect(dialog.getByTestId('semantic-draft-ai-service')).toContainText(
      'Mock AI'
    );
    // Rows leave the database only when somebody says so.
    await expect(
      dialog.getByTestId('semantic-draft-include-samples').getByRole('checkbox')
    ).not.toBeChecked();
    await shot(page, 'light-draft', dialog);
    await dialog.getByTestId('semantic-draft-run').click();
    await expect(dialog.getByTestId('semantic-draft-rejected')).toContainText(
      `${ORDERS}.amount does not exist`
    );
    expect(sent.ai_service).toBe('mock_ai');
    expect(sent.include_samples ?? false).toBe(false);
    await closeDialog(page);
    await toast(page, '0 added to drafts, 1 rejected');

    // ---- import a document, approving what it marks approved ----
    await add(page, 'import');
    await dialog.getByTestId('semantic-import-json').fill(
      JSON.stringify({
        entries: [
          {
            kind: 'term',
            name: IMPORTED,
            description: 'from the import dialog',
            status: 'approved',
            definition: {
              meaning: 'A term that arrived by import',
              maps_to: { table: ORDERS },
            },
          },
        ],
      })
    );
    const approveToo = dialog
      .getByTestId('semantic-import-approve')
      .getByRole('checkbox');
    await approveToo.check();
    await dialog.getByTestId('semantic-import-run').click();
    await toast(page, '1 added, 1 approved');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(row(agents(page), IMPORTED)).toBeVisible();
    expect(await stored(request, IMPORTED)).toMatchObject({
      source: 'imported',
      status: 'approved',
    });

    // ---- what is not a catalog is refused before anything is sent ----
    await add(page, 'import');
    await dialog.getByTestId('semantic-import-json').fill('{"not": "one"}');
    await dialog.getByTestId('semantic-import-run').click();
    await expect(dialog.getByTestId('semantic-import-error')).toContainText(
      'not a catalog export'
    );
    await closeDialog(page);

    // ---- export downloads the document ----
    const download = page.waitForEvent('download');
    await pageMenu(page, 'semantic-export');
    expect((await download).suggestedFilename()).toBe(
      `semantic-${SERVICE}.json`
    );
  });

  test('one search filters both sides', async ({ page, request }) => {
    await createEntry(request, {
      kind: 'note',
      name: BAD,
      definition: {
        text: 'Nothing about revenue here.',
        severity: 'info',
        applies_to: [{ table: ORDERS }],
      },
    });
    await openCatalog(page);
    const search = page.getByTestId('semantic-search');
    await search.fill('REVENUE');
    await expect(row(drafts(page), BAD)).toBeVisible();
    await expect(row(agents(page), METRIC)).toBeVisible();
    await expect(row(page, TERM)).toHaveCount(0);
    // Synonyms are searched too.
    await search.fill('in-flight');
    await expect(row(agents(page), TERM)).toBeVisible();
    await expect(drafts(page).getByTestId('semantic-no-match')).toContainText(
      'in-flight'
    );
    await search.fill('');
    await expect(row(page, METRIC)).toBeVisible();
    await call(
      request,
      'DELETE',
      `system/semantic/${SERVICE}/${(await stored(request, BAD)).id}`
    );
  });

  test('a server 400 (unknown column) is shown in the editor', async ({
    page,
  }) => {
    await injectUnknownColumn(page);
    await openCatalog(page);
    const dialog = dialogOf(page);
    await add(page, 'metric');
    await dialog.getByTestId('semantic-editor-name').fill(BAD);

    // Checked here first: what is missing is said next to its field.
    await dialog.getByTestId('semantic-editor-save').click();
    await expect(dialog).toContainText('Choose a table');
    await expect(dialog.getByTestId('semantic-editor-table')).toBeFocused();

    const columns = page.waitForResponse(r =>
      r.url().includes(`/api/v2/${SERVICE}/_schema/${ORDERS}`)
    );
    await pick(page, dialog.getByTestId('semantic-editor-table'), ORDERS);
    await columns;
    const fn = dialog.getByTestId('semantic-editor-agg-function');
    const field = dialog.getByTestId('semantic-editor-agg-field');
    await choose(page, fn, 'Sum');
    await pick(page, field, 'amount');
    await dialog.getByTestId('semantic-editor-save').click();
    await expect(dialog.getByTestId('semantic-editor-error')).toContainText(
      `${ORDERS}.amount does not exist`
    );
    await shot(page, 'light-validation-error', dialog);

    // "rows" goes with Count only, so another function needs a column again.
    await choose(page, fn, 'Count');
    await pick(page, field, 'rows');
    await choose(page, fn, 'Average');
    await expect(field).toHaveValue('');
    await dialog.getByTestId('semantic-editor-save').click();
    await expect(dialog).toContainText('Choose a column');
    await expect(field).toBeFocused();

    // The list stays closed, so it does not cover what is wrong.
    await expect(page.locator('.mat-mdc-autocomplete-panel')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByTestId('semantic-confirm').click();
    await expect(dialog).toHaveCount(0);
    await expect(row(page, BAD)).toHaveCount(0);
  });

  test('Save and approve: a refused approval keeps the draft and the editor', async ({
    page,
    request,
  }) => {
    await dropTable(request, SCRATCH);
    await createTable(request, SCRATCH);
    await openCatalog(page);
    const dialog = dialogOf(page);

    // The table goes away between the save and the approval.
    await page.route('**/api/v2/system/semantic/*/*/approve*', async route => {
      await dropTable(request, SCRATCH);
      await route.continue();
    });
    await add(page, 'metric');
    await dialog.getByTestId('semantic-editor-name').fill(REFUSED);
    await pick(page, dialog.getByTestId('semantic-editor-table'), SCRATCH);
    await dialog.getByTestId('semantic-editor-save').click();
    const error = dialog.getByTestId('semantic-editor-error');
    await expect(error).toContainText('Saved as a draft.');
    await expect(error).toContainText(SCRATCH);
    await shot(page, 'light-refused', dialog);
    expect((await stored(request, REFUSED)).status).toBe('draft');

    // Cancel closes it; the stored draft is on the page.
    await dialog.getByTestId('semantic-editor-cancel').click();
    await expect(dialog).toHaveCount(0);
    await expect(row(drafts(page), REFUSED)).toBeVisible();
    await expect(row(agents(page), REFUSED)).toHaveCount(0);

    // From the list the refusal is shown on its row.
    await row(page, REFUSED).getByTestId('semantic-approve').click();
    await expect(
      row(drafts(page), REFUSED).getByTestId('semantic-problem')
    ).toContainText(SCRATCH);
    await page.unroute('**/api/v2/system/semantic/*/*/approve*');

    // With the table back, Save and approve stores one entry and approves it.
    await createTable(request, SCRATCH);
    await row(page, REFUSED).getByTestId('semantic-edit').click();
    await dialog.getByTestId('semantic-editor-save').click();
    await expect(dialog).toHaveCount(0);
    await expect(row(agents(page), REFUSED)).toBeVisible();
    expect(
      (await listEntries(request)).filter(e => e.name === REFUSED)
    ).toHaveLength(1);
  });

  test('a schema change takes an approved entry back, with the reason', async ({
    page,
    request,
  }) => {
    await openCatalog(page);
    await expect(row(agents(page), REFUSED)).toBeVisible();
    await dropTable(request, SCRATCH);
    await pageMenu(page, 'semantic-check');
    await toast(page, '1 out of date');
    const gone = row(drafts(page), REFUSED);
    await expect(gone).toHaveAttribute('data-status', 'stale');
    await expect(gone.getByTestId('semantic-problem')).toContainText(SCRATCH);
    await expect(
      drafts(page).getByTestId('semantic-group-stale')
    ).toContainText(REFUSED);
    await expect(row(agents(page), REFUSED)).toHaveCount(0);
    await shot(page, 'light-stale');
  });

  test('the MCP switch sends the catalog, and stops', async ({
    page,
    request,
  }) => {
    const api = await DfApi.login(request);
    const { id, config } = await api.getServiceByName(MCP);
    // Approving something before this may have turned it on.
    await api.putService(id, {
      config: { ...config, semantic_catalog: false },
    });
    await openCatalog(page);
    const toggle = agents(page).getByRole('switch', {
      name: `Send to ${MCP_LABEL}`,
    });
    await expect(toggle).not.toBeChecked();

    await toggle.click();
    await toast(page, 'Switched on');
    await expect(toggle).toBeChecked();
    await expect(agents(page).getByRole('heading', { level: 2 })).toHaveText(
      /For agents\s*\d+/
    );
    const on = (await api.getService(id)).config;
    expect(on.semantic_catalog).toBe(true);
    // Nothing else about the server changes.
    const rest = ({ updated_at, semantic_catalog, ...c }: any) => c;
    expect(rest(on)).toEqual(rest(config));

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await toast(page, `${MCP_LABEL} no longer gets this catalog`);
    expect((await api.getService(id)).config.semantic_catalog).toBe(false);
  });

  test('dark theme renders the page, the editors and the JSON', async ({
    page,
  }) => {
    test.skip(!SCREENS, 'screenshots only');
    await page.evaluate(() => localStorage.setItem('isDarkMode', 'true'));
    await page.reload();
    await injectUnknownColumn(page);
    await openCatalog(page);
    const dialog = dialogOf(page);
    await shot(page, 'dark-page');
    for (const [name, kind] of [
      [TERM, 'term'],
      [METRIC, 'metric'],
      [QUERY, 'query'],
    ]) {
      await row(page, name).getByTestId('semantic-edit').click();
      await expect(dialog.getByTestId('semantic-editor-name')).toHaveValue(
        name
      );
      await shot(page, `dark-editor-${kind}`, dialog);
      await closeDialog(page);
    }
    await openJson(page);
    await shot(page, 'dark-json', dialog);
    await closeDialog(page);

    await add(page, 'metric');
    await dialog.getByTestId('semantic-editor-name').fill(BAD);
    await pick(page, dialog.getByTestId('semantic-editor-table'), ORDERS);
    await choose(
      page,
      dialog.getByTestId('semantic-editor-agg-function'),
      'Sum'
    );
    await pick(page, dialog.getByTestId('semantic-editor-agg-field'), 'amount');
    await dialog.getByTestId('semantic-editor-save').click();
    await expect(dialog.getByTestId('semantic-editor-error')).toBeVisible();
    await shot(page, 'dark-validation-error', dialog);
  });

  test('delete asks, then removes the entries', async ({ page, request }) => {
    await openCatalog(page);
    const names = [TERM, METRIC, QUERY, NOTE, IMPORTED, REFUSED];

    await entryMenu(page, TERM, 'semantic-delete');
    await expect(dialogOf(page)).toContainText(`Delete “${TERM}”?`);
    await page.getByTestId('semantic-confirm-cancel').click();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(row(page, TERM)).toBeVisible();

    for (const name of names) {
      await entryMenu(page, name, 'semantic-delete');
      await page.getByTestId('semantic-confirm').click();
      await expect(dialogOf(page)).toHaveCount(0);
      await expect(row(page, name)).toHaveCount(0);
    }
    const left = (await listEntries(request)).map(e => e.name);
    for (const name of names) expect(left).not.toContain(name);
    await shot(page, 'light-deleted');
  });
});
