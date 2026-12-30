import { readFileSync } from 'fs';
import {
  APIRequestContext,
  Locator,
  Page,
  expect,
  request,
  test,
} from '@playwright/test';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  loginAsAdmin,
} from './fixtures/admin-login';

/**
 * What a control promises is what the server has afterwards: a save shows a
 * result, the page behind a dialog agrees, and a link with a number leads to
 * that many records.
 *
 * It creates one small database API with two keys and two rate limits, and
 * removes what carries its prefix.
 */
const PREFIX = 'press_';
const API = `${PREFIX}people`;
const TABLES = ['members', 'Goods In'];
const KEYS = [`${PREFIX}desk`, `${PREFIX}billing`];
const LIMITS = [`${PREFIX}all`, `${PREFIX}role`];
const APP = '/dreamfactory/dist/#';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ actionTimeout: 15_000 });

let http: APIRequestContext;
let session = '';
const ids: Record<string, number> = {};

async function send(method: string, path: string, data?: unknown) {
  const answer = await http.fetch(`/api/v2/${path}`, {
    method,
    data,
    headers: session ? { 'X-DreamFactory-Session-Token': session } : {},
  });
  expect(answer.ok(), `${method} ${path}: ${answer.status()}`).toBe(true);
  return answer.json();
}

async function make(path: string, record: { name: string }) {
  const { resource } = await send('POST', path, { resource: [record] });
  return (ids[record.name] = resource[0].id as number);
}

async function clean() {
  for (const path of ['limit', 'app', 'role', 'service']) {
    const { resource } = await send('GET', `system/${path}?fields=id,name`);
    for (const { id, name } of resource) {
      if (!name.startsWith(PREFIX)) continue;
      for (const table of name === API ? TABLES : [])
        await http.delete(`/api/v2/${API}/_schema/${table}`, {
          headers: { 'X-DreamFactory-Session-Token': session },
        });
      await send('DELETE', `system/${path}/${id}`);
    }
  }
}

const row = (page: Page, name: string): Locator =>
  page.locator('main tr', { hasText: name });

test.beforeAll(async ({ baseURL }) => {
  http = await request.newContext({ baseURL });
  session = (
    await send('POST', 'system/admin/session', {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
    })
  ).session_token;
  await clean();
  const service_id = await make('system/service', {
    name: API,
    label: API,
    type: 'sqlite',
    is_active: true,
    config: { database: `${API}.sqlite` },
  } as { name: string });
  await send('POST', `${API}/_schema`, {
    resource: TABLES.map(name => ({
      name,
      field: [
        { name: 'id', type: 'id' },
        { name: 'plan', type: 'string', allow_null: true },
      ],
    })),
  });
  const role_id = await make('system/role', {
    name: `${PREFIX}reader`,
    is_active: true,
    role_service_access_by_role_id: [
      {
        service_id,
        component: '*',
        verb_mask: 1,
        requestor_mask: 1,
        filters: [],
        filter_op: 'AND',
      },
    ],
  } as { name: string });
  for (const name of KEYS) {
    await make('system/app', {
      name,
      type: 0,
      is_active: true,
      role_id,
    } as { name: string });
  }
  const limit = { is_active: true, rate: 500, period: 'hour' };
  await make('system/limit', {
    ...limit,
    name: LIMITS[0],
    type: 'instance.service',
    service_id,
  } as { name: string });
  await make('system/limit', {
    ...limit,
    name: LIMITS[1],
    type: 'instance.role',
    role_id,
  } as { name: string });
});

test.afterAll(async () => {
  await clean();
  await http.dispose();
});

test.beforeEach(({ page }) => loginAsAdmin(page));

/** One of the actions of an opened sentence: in its line, or in its menu. */
async function cellAct(page: Page, id: string): Promise<void> {
  const more = page.getByTestId('cell-more');
  await expect(page.getByTestId(id).or(more).first()).toBeVisible();
  if (!(await page.getByTestId(id).isVisible())) await more.click();
  await page.getByTestId(id).click();
}

test('Rules name both keys of a role, and lead to their calls', async ({
  page,
}) => {
  await page.goto(`${APP}/home?api=${API}`);
  const table = page.locator('df-rule-table');
  for (const name of KEYS) await expect(table).toContainText(name);
  await table
    .locator('button[data-c]')
    .and(page.getByLabel(new RegExp(`${KEYS[1]}.*${TABLES[0]}`)))
    .first()
    .click();
  await cellAct(page, 'cell-calls');
  await expect(page).toHaveURL(/\/activity/);
});

test('a save shows a result, and the server has it', async ({ page }) => {
  const id = ids[LIMITS[0]];
  await page.goto(`${APP}/api-security/rate-limiting/${id}`);
  await page.getByLabel('Requests').first().fill('750');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.cdk-overlay-container')).toContainText(/saved/i);
  expect(Number((await send('GET', `system/limit/${id}`)).rate)).toBe(750);
});

test('the list behind a dialog agrees with the server', async ({ page }) => {
  const [desk, billing] = KEYS;
  // One that nobody calls with stops without a question.
  const { api_key } = await send('GET', `system/app/${ids[desk]}`);
  const answer = await http.get(`/api/v2/${API}/_table/${TABLES[0]}`, {
    headers: { 'X-DreamFactory-API-Key': api_key },
  });
  expect(answer.status()).toBe(200);
  await page.goto(`${APP}/api-connections/api-keys`);
  // A server with many keys shows them ten at a time.
  await page.getByRole('searchbox', { name: 'Search' }).fill(desk);
  const menu = page.getByRole('button', { name: `Actions for ${desk}` });
  await menu.click();
  await page.getByRole('menuitem', { name: /^stop/i }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /cancel/i }).click();
  await expect(dialog).toBeHidden();
  expect((await send('GET', `system/app/${ids[desk]}`)).is_active).toBe(true);

  await menu.click();
  await page.getByRole('menuitem', { name: /^stop/i }).click();
  await dialog.getByRole('button', { name: /^stop/i }).click();
  await expect(row(page, desk)).toContainText('Stopped');
  expect((await send('GET', `system/app/${ids[desk]}`)).is_active).toBe(false);

  await page.goto(`${APP}/home?api=${API}`);
  const table = page.locator('df-rule-table');
  await expect(table).toContainText(billing);
  await expect(table).toContainText(`${desk} is stopped`);
});

test('Escape closes the list of columns', async ({ page }) => {
  await page.goto(
    `${APP}/api-connections/data-explorer?service=${API}&table=members`
  );
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  const plan = page.getByRole('checkbox', { name: 'plan' });
  await plan.click();
  await expect(page.locator('.grid-footer')).toContainText('Hidden columns: 1');
  await page.keyboard.press('Escape');
  await expect(plan).toBeHidden();
});

test('nothing offers to delete the account in use', async ({ page }) => {
  await page.goto(`${APP}/admin-settings/admins`);
  await expect(row(page, ADMIN_EMAIL)).toBeVisible();
  await expect(
    page.getByRole('button', { name: `Delete ${ADMIN_EMAIL}` })
  ).toHaveCount(0);
});

test('the file of a key has its table with columns, and no other', async ({
  page,
}) => {
  const name = `${PREFIX}one`;
  const role_id = await make('system/role', {
    name,
    is_active: true,
    role_service_access_by_role_id: [
      {
        service_id: ids[API],
        component: '_table/Goods In/*',
        verb_mask: 1,
        requestor_mask: 1,
        filters: [],
        filter_op: 'AND',
      },
    ],
  } as { name: string });
  const id = await make('system/app', {
    name,
    type: 0,
    is_active: true,
    role_id,
  } as { name: string });
  const { api_key } = await send('GET', `system/app/${id}`);

  // Without the columns the file would not say what it lacks.
  const columns = /\/_schema\?ids=/;
  await page.route(columns, route => route.fulfill({ status: 500 }));
  await page.goto(`${APP}/api-connections/api-keys/${id}`);
  await page.getByTestId('copy-texts-send').click();
  await page.getByTestId('openapi-file').click();
  const failed = page.getByTestId('openapi-failed');
  await expect(failed).toBeVisible();
  await page.unroute(columns);

  const download = page.waitForEvent('download');
  await failed.getByRole('button', { name: 'Try again' }).click();
  const file = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  const text = JSON.stringify(file);
  expect(Object.keys(file.components.schemas.Goods_In.properties)).toEqual([
    'id',
    'plan',
  ]);
  expect(text).not.toContain('members');
  // A program that has the file and the key needs nothing else.
  const path = Object.keys(file.paths).find(p => /^\/_table\/[^{]+$/.test(p));
  const answer = await http.get(`${file.servers[0].url}${path}`, {
    headers: { 'X-DreamFactory-API-Key': api_key },
  });
  expect(answer.status()).toBe(200);
});

test('a report is printed only when all of it was read', async ({ page }) => {
  const people = /\/system\/user(\?|$)/;
  await page.route(people, route => route.fulfill({ status: 500 }));
  await page.goto(`${APP}/api-security/compliance?baseline=hipaa&report=1`);
  const print = page.getByTestId('cp-report-print');
  await expect(page.getByTestId('cp-report-missing')).toBeVisible({
    timeout: 60_000,
  });
  await expect(print).toBeDisabled();
  await page.unroute(people);
  await page.getByTestId('cp-report-again').click();
  await expect(print).toBeEnabled({ timeout: 60_000 });
  await expect(page.getByTestId('cp-report-missing')).toHaveCount(0);
});

test('one key gets a role of its own, the other keeps the shared one', async ({
  page,
}) => {
  const [desk, billing] = KEYS;
  const roleOf = async (name: string) =>
    (await send('GET', `system/app/${ids[name]}`)).role_id as number;
  const shared = await roleOf(billing);
  await page.goto(`${APP}/home?api=${API}`);
  await page
    .locator('df-rule-table')
    .locator('button[data-c]')
    .and(page.getByLabel(new RegExp(`${KEYS[1]}.*${TABLES[0]}`)))
    .first()
    .click();
  await cellAct(page, 'cell-own-role');
  await page.getByRole('button', { name: billing, exact: true }).click();
  const yes = page.getByTestId('cell-own-role-yes');
  // Nothing is made before the last press.
  expect(await roleOf(billing)).toBe(shared);
  await expect(yes).not.toHaveAttribute('aria-disabled', 'true');
  await yes.click();
  await expect.poll(() => roleOf(billing)).not.toBe(shared);
  expect(await roleOf(desk)).toBe(shared);
  const lines = async (id: number) =>
    (
      await send(
        'GET',
        `system/role/${id}?related=role_service_access_by_role_id`
      )
    ).role_service_access_by_role_id.map(
      ({ service_id, component, verb_mask }: Record<string, unknown>) => ({
        service_id,
        component,
        verb_mask,
      })
    );
  expect(await lines(await roleOf(billing))).toEqual(await lines(shared));
});
