import { APIRequestContext, expect, test } from '@playwright/test';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  loginAsAdmin,
  waitForAppReady,
} from './fixtures/admin-login';

/**
 * A role from the form to the server and out again: it may read one of two
 * tables of a small database API, a key of it gets that table and no other,
 * and deleting it takes it from the list.
 */
const PREFIX = 'e2e_role_';
const API = `${PREFIX}desk`;
const ROLE = `${PREFIX}reader`;
const TABLES = ['orders', 'payments'];
const LIST = '/dreamfactory/dist/#/api-connections/role-based-access';

let http: APIRequestContext;
let headers: Record<string, string> = {};

async function send(method: string, path: string, data?: unknown) {
  const answer = await http.fetch(`/api/v2/${path}`, { method, headers, data });
  expect(answer.ok(), `${method} ${path}: ${answer.status()}`).toBe(true);
  return answer.json();
}

const named = async (path: string, name: string) =>
  (await send('GET', `system/${path}?filter=name=${name}`)).resource[0];

async function clean() {
  for (const path of ['app', 'role', 'service']) {
    const { resource } = await send('GET', `system/${path}?fields=id,name`);
    for (const { id, name } of resource) {
      if (!name.startsWith(PREFIX)) continue;
      for (const table of name === API ? TABLES : [])
        await http.delete(`/api/v2/${API}/_schema/${table}`, { headers });
      await send('DELETE', `system/${path}/${id}`);
    }
  }
}

test.beforeAll(async ({ playwright }, testInfo) => {
  const { baseURL } = testInfo.project.use;
  http = await playwright.request.newContext({ baseURL });
  const { session_token } = await send('POST', 'system/admin/session', {
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
  });
  headers = { 'X-DreamFactory-Session-Token': session_token };
  await clean();
  await send('POST', 'system/service', {
    resource: [
      {
        name: API,
        label: API,
        type: 'sqlite',
        is_active: true,
        config: { database: `${API}.sqlite` },
      },
    ],
  });
  await send('POST', `${API}/_schema`, {
    resource: TABLES.map(name => ({
      name,
      field: [
        { name: 'id', type: 'id' },
        { name: 'state', type: 'string', allow_null: true },
      ],
    })),
  });
});

test.afterAll(async () => {
  await clean();
  await http.dispose();
});

test('a role reads the one table it was given', async ({ page }) => {
  test.setTimeout(90_000);
  await loginAsAdmin(page);
  await waitForAppReady(page);

  await page.goto(`${LIST}/create`);
  await page.locator('[formControlName="name"]').fill(ROLE);
  await page.getByTestId('role-reach-add').locator('mat-select').click();
  await page.getByRole('option', { name: API }).click();
  const api = page.getByTestId('role-reach-api');
  await api
    .getByRole('checkbox', { name: /orders.*read|read.*orders/i })
    .check();
  await page.locator('button.save-btn').click();
  await expect.poll(async () => !!(await named('role', ROLE))).toBe(true);

  const { id } = await named('role', ROLE);
  await page.goto(`${LIST}/${id}`);
  await expect(page.getByTestId('role-reach-words')).toContainText(/orders/i);

  const { resource } = await send('POST', 'system/app?fields=id,api_key', {
    resource: [{ name: `${PREFIX}key`, type: 0, is_active: true, role_id: id }],
  });
  const get = async (table: string) =>
    (
      await http.get(`/api/v2/${API}/_table/${table}`, {
        headers: { 'X-DreamFactory-API-Key': resource[0].api_key },
      })
    ).status();
  expect(await get('orders')).toBe(200);
  expect([401, 403]).toContain(await get('payments'));
  await send('DELETE', `system/app/${resource[0].id}`);

  await page.goto(LIST);
  await page.getByRole('searchbox', { name: 'Search' }).fill(ROLE);
  const row = page.locator('tr.mat-mdc-row', { hasText: ROLE });
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: new RegExp(ROLE) }).click();
  await page.getByRole('menuitem', { name: /^delete/i }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^delete/i })
    .click();
  await expect.poll(async () => !!(await named('role', ROLE))).toBe(false);
  await expect(row).toHaveCount(0);
});
