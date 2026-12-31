import {
  APIRequestContext,
  Page,
  Request,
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
import { mockRules } from './fixtures/rules-mock';

/**
 * From a sentence to a key that works: draft, live, link, undo.
 *
 * Runs on any instance with an API of its own (prefix e2e_draft_), a small
 * SQLite file. The keys and roles that it makes are taken back on the page
 * itself, and by their prefix in afterAll.
 */
const APP = '/dreamfactory/dist/#';
const PREFIX = 'e2e_draft_';
const API = `${PREFIX}shop`;
const TABLE = 'e2e_draft_people';
const OTHER = 'e2e_draft_prices';
/** A name is written with a capital, as the draft does it. */
const WHO = 'E2e_draft_';

let ctx: APIRequestContext;
let api: DfApi;
let headers: Record<string, string>;

const make = (page: Page) => page.getByTestId('draft-make');
const ready = (page: Page) =>
  expect(make(page)).not.toHaveAttribute('aria-disabled', 'true', {
    timeout: 20_000,
  });

async function say(page: Page, text: string): Promise<void> {
  await page.goto(`${APP}/home?find=`);
  await page.getByTestId('line').first().click();
  await page.keyboard.insertText(text);
  await page.getByText('Open the draft').click();
}

/** A server that was never scanned asks for a scan before it masks a column.
 *  One of the API made here is enough. Nothing to do without data masking. */
async function scanOnce(): Promise<void> {
  const masking = '/api/v2/system/data_masking';
  const read = async () => {
    const answer = await ctx.get(masking, { headers });
    return answer.ok() ? (await answer.json()).scan : null;
  };
  const scanned = (scan: Awaited<ReturnType<typeof read>>) =>
    scan?.status !== 'running' && !!scan?.finished_at && scan.columns > 0;
  const before = await read();
  if (!before || before.unknown || scanned(before)) return;
  const started = await ctx.post(`${masking}/scan`, {
    headers,
    data: { service: API },
  });
  expect(started.ok(), await started.text()).toBe(true);
  await expect
    .poll(async () => scanned(await read()), { timeout: 90_000 })
    .toBe(true);
}

test.beforeAll(async ({ playwright, baseURL }) => {
  test.setTimeout(150_000);
  ctx = await playwright.request.newContext({ baseURL });
  api = await DfApi.login(ctx);
  const session = await ctx.post('/api/v2/system/admin/session', {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  headers = {
    'X-DreamFactory-Session-Token': (await session.json()).session_token,
  };
  await api.deleteByNamePrefix(PREFIX);
  await api.createServices([
    {
      name: API,
      label: 'E2E draft shop',
      type: 'sqlite',
      is_active: true,
      config: { database: `${API}.sqlite` },
    },
  ]);
  const column = (name: string, type: string) => ({ name, type });
  await ctx.post(`/api/v2/${API}/_schema`, {
    headers,
    data: {
      resource: [
        {
          name: TABLE,
          field: [
            column('id', 'id'),
            column('full_name', 'string'),
            column('email', 'string'),
          ],
        },
        {
          name: OTHER,
          field: [column('id', 'id'), column('cents', 'integer')],
        },
      ],
    },
  });
  await ctx.post(`/api/v2/${API}/_table/${TABLE}`, {
    headers,
    data: {
      resource: [{ full_name: 'Maya Example', email: 'maya@example.com' }],
    },
  });
  await ctx.post(`/api/v2/${API}/_table/${OTHER}`, {
    headers,
    data: { resource: [{ cents: 3 }, { cents: 7 }, { cents: 7 }] },
  });
  await scanOnce();
});

test.afterAll(async () => {
  for (const table of [TABLE, OTHER]) {
    await ctx?.delete(`/api/v2/${API}/_schema/${table}`, { headers });
  }
  for (const what of ['app', 'role']) {
    const mine = [
      ...(await api.listByNamePrefix(what, PREFIX)),
      ...(await api.listByNamePrefix(what, WHO)),
    ];
    for (const { id } of mine) {
      await api.deletePath(`/api/v2/system/${what}/${id}`);
    }
  }
  await api?.deleteByNamePrefix(PREFIX);
  await ctx?.dispose();
});

test.beforeEach(async ({ page }) => {
  await loginAsAdmin(page);
  await waitForAppReady(page);
});

test('a sentence becomes a key that works, with a link, and is taken back', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const who = `${WHO}dash`;
  await say(page, `${who} reads ${TABLE}`);
  await expect(page.locator('h1')).toContainText(who);
  await expect(page.locator('h1')).toContainText(TABLE);
  await ready(page);
  await make(page).click();

  await expect(page.getByTestId('live-title')).toContainText(who, {
    timeout: 30_000,
  });
  await expect(page.getByTestId('live-result')).toContainText(
    '1 table answers.'
  );
  await expect(page.getByTestId('live-result')).toContainText(
    `Refused: ${OTHER}`
  );
  await expect(page.getByTestId('live-result')).toContainText(
    `A change to ${TABLE} was refused`
  );
  // What was made up as personal data does not stand on the page.
  await expect(page.getByTestId('live-message')).not.toContainText(
    'Maya Example'
  );

  await page.getByTestId('key-link-make').click();
  await expect(page.getByTestId('key-link-copy')).toBeVisible();

  // Opening the page later reads no row; that is a press.
  const reads: string[] = [];
  page.on('request', request => {
    if (request.url().includes(`/${API}/_table/`)) reads.push(request.url());
  });
  await page.reload();
  await expect(page.getByTestId('live-call')).toContainText(TABLE, {
    timeout: 30_000,
  });
  await expect(page.getByTestId('live-try')).toBeVisible();
  expect(reads).toEqual([]);

  await page.getByTestId('live-undo').click({ timeout: 30_000 });
  await page.getByTestId('live-undo-yes').click();
  await expect(page.getByTestId('live-undone')).toBeVisible();
  expect(await api.listByNamePrefix('app', who)).toEqual([]);
  expect(await api.listByNamePrefix('role', who)).toEqual([]);
});

/** What the key of a caller gets from a table. */
async function rowsFor(who: string, table: string): Promise<number> {
  const { resource } = await (
    await ctx.get(
      `/api/v2/system/app?fields=*&filter=${encodeURIComponent(`name="${who}"`)}`,
      { headers }
    )
  ).json();
  const answer = await ctx.get(`/api/v2/${API}/_table/${table}`, {
    headers: { 'X-DreamFactory-API-Key': resource[0].api_key },
  });
  expect(answer.status()).toBe(200);
  return (await answer.json()).resource.length;
}

test('a condition in a sentence decides which rows the key gets', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const who = `${WHO}rows`;
  await say(page, `${who} reads ${OTHER} where cents is 3, 60 a minute`);
  await expect(page.locator('h1')).toContainText('only some rows');
  await ready(page);
  await make(page).click();
  await expect(page.getByTestId('live-title')).toContainText(who, {
    timeout: 30_000,
  });
  expect(await rowsFor(who, OTHER)).toBe(1);
});

test('nothing goes live before it is said which rows are meant', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const who = `${WHO}open`;
  await say(page, `${who} reads only cheap ${OTHER}`);
  const asked = page.getByTestId('draft-rows-asked');
  await expect(asked).toContainText('cheap');
  // It can be pressed, and says what is missing.
  await make(page).click({ force: true });
  await expect(page.getByTestId('draft-lacks')).toContainText('which rows');
  expect(await api.listByNamePrefix('app', who)).toEqual([]);

  await page.getByTestId('draft-rows-column').fill('cents');
  await page.getByTestId('draft-rows-value').fill('7');
  await page.getByTestId('draft-rows-value').press('Tab');
  await expect(asked).toHaveCount(0);
  await ready(page);
  await make(page).click();
  await expect(page.getByTestId('live-title')).toContainText(who, {
    timeout: 30_000,
  });
  expect(await rowsFor(who, OTHER)).toBe(2);
});

test('checking a draft reads nothing again and changes nothing', async ({
  page,
}) => {
  const checks: Request[] = [];
  page.on('request', request => {
    if (request.url().includes('/rule_draft/check')) checks.push(request);
  });
  await say(page, `${WHO}look reads ${OTHER}`);
  await ready(page);
  // Once more when the columns of the table are known, then never.
  await page.waitForTimeout(3_000);
  const n = checks.length;
  expect(n).toBeLessThanOrEqual(2);
  await page.waitForTimeout(4_000);
  expect(checks.length).toBe(n);
  expect(await api.listByNamePrefix('app', `${WHO}look`)).toEqual([]);
});

test('a draft waits for whoever left it', async ({ page }) => {
  const who = `${WHO}leave`;
  await say(page, `${who} reads ${OTHER}`);
  await ready(page);
  await page.getByRole('link', { name: 'Calls', exact: true }).first().click();
  await expect(page).toHaveURL(/\/activity/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('h1')).toContainText(who);
  await expect(page.locator('h1')).toContainText(OTHER);
  await expect(page.getByTestId('draft-back')).toBeVisible();
});

test('rows of a database that costs per use are shown only once somebody knows it', async ({
  page,
}) => {
  const [role] = (
    await (
      await ctx.post('/api/v2/system/role?related=app_by_role_id', {
        headers,
        data: {
          resource: [
            {
              name: `${PREFIX}paid`,
              is_active: true,
              role_service_access_by_role_id: [
                {
                  service_id: (await api.getServiceByName(API)).id,
                  component: '_table/*',
                  verb_mask: 1,
                  requestor_mask: 3,
                },
              ],
              app_by_role_id: [
                { name: `${PREFIX}paid`, type: 0, is_active: true },
              ],
            },
          ],
        },
      })
    ).json()
  ).resource;
  // The same API, on a server that says it is charged per use.
  let shows = false;
  const sent: unknown[] = [];
  const reads: string[] = [];
  await page.route(/\/api\/v2\/system\/environment/, async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.platform.rules = { ...body.platform.rules, charged_rows: true };
    await route.fulfill({ response, json: body });
  });
  await page.route(/\/api\/v2\/system\/rule_sheet/, async route => {
    const response = await route.fetch();
    const body = await response.json();
    for (const one of body.apis ?? []) {
      if (one.service === API) one.charged = true;
    }
    await route.fulfill({ response, json: body });
  });
  await page.route(/\/api\/v2\/system\/charged_rows\//, route => {
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON();
      sent.push(body);
      shows = body.show_rows;
    }
    return route.fulfill({
      json: { label: 'E2E draft shop', charged: true, show_rows: shows },
    });
  });
  page.on('request', request => {
    if (request.url().includes(`/${API}/_table/`)) reads.push(request.url());
  });

  await page.goto(`${APP}/home/live/${role.app_by_role_id[0].id}`);
  await page.reload();
  // What rows can cost stands where somebody asks to show them.
  await expect(page.getByTestId('charged-switch')).toHaveCount(0);
  await page.getByTestId('key-link-rows').check({ timeout: 30_000 });
  const known = page.getByTestId('charged-known');
  const press = page.getByTestId('charged-switch');
  await expect(press).toHaveAttribute('aria-disabled', 'true', {
    timeout: 30_000,
  });
  await known.locator('input').check();
  await press.click();
  await expect(known).toBeHidden();
  await press.click();
  await expect(known).toBeVisible();
  expect(sent).toEqual([
    { show_rows: true, acknowledged_cost: true },
    { show_rows: false },
  ]);
  // Nothing is tried where that costs money.
  await expect(page.getByTestId('live-costs')).toBeVisible();
  expect(reads).toEqual([]);
});

for (const name of ['plain', 'limited', 'large', 'roles'] as const) {
  test(`the form opens on a server like "${name}"`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await mockRules(page, name);
    await page.goto(`${APP}/home/draft`);
    await page.reload();
    await expect(page.getByTestId('draft-make')).toBeVisible({
      timeout: 20_000,
    });
    expect(errors).toEqual([]);
  });
}
