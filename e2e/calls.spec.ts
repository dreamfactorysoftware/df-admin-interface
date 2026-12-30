import {
  expect,
  request,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  loginAsAdmin,
  waitForAppReady,
} from './fixtures/admin-login';

/**
 * Calls and Changes, each with a sentence of its own, and a call that is really
 * made. Makes one role and one key, and removes just these.
 */
const APP = '/dreamfactory/dist/#';
const NAME = `e2e_calls_${Date.now().toString(36)}`;

test.describe.configure({ mode: 'serial' });

let http: APIRequestContext;
let headers: Record<string, string>;
let role = 0;
let key = 0;
/** An API with tables on this server, and two of them. */
let api: { id: number; name: string } | null = null;
let tables: string[] = [];

async function send(method: string, path: string, data?: object) {
  const res = await http.fetch(`/api/v2/${path}`, { method, headers, data });
  expect(res.ok(), `${method} ${path}: HTTP ${res.status()}`).toBe(true);
  return res.json();
}

test.beforeAll(async ({ baseURL }) => {
  http = await request.newContext({ baseURL });
  const session = await http.post('/api/v2/system/admin/session', {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  expect(session.ok()).toBe(true);
  headers = {
    'X-DreamFactory-Session-Token': (await session.json()).session_token,
  };
  const { resource } = await send(
    'GET',
    'system/service?fields=id,name,type&filter=(type in ("sqlite","mysql","pgsql")) and (is_active=true)'
  );
  for (const one of resource) {
    const list = await http.get(`/api/v2/${one.name}/_table?as_list=true`, {
      headers,
    });
    const names: string[] = list.ok() ? (await list.json()).resource : [];
    if (names.length < 2) continue;
    api = one;
    tables = names;
    break;
  }
  if (!api) return;
  role = (
    await send('POST', 'system/role', {
      resource: [
        {
          name: NAME,
          is_active: true,
          role_service_access_by_role_id: [
            {
              service_id: api.id,
              component: `_table/${tables[0]}/*`,
              verb_mask: 1,
              requestor_mask: 1,
              filters: [],
              filter_op: 'AND',
            },
          ],
        },
      ],
    })
  ).resource[0].id;
  key = (
    await send('POST', 'system/app', {
      resource: [{ name: NAME, type: 0, is_active: true, role_id: role }],
    })
  ).resource[0].id;
});

test.afterAll(async () => {
  if (key) await send('DELETE', `system/app/${key}`);
  if (role) await send('DELETE', `system/role/${role}`);
  await http.dispose();
});

test.beforeEach(async ({ page }) => {
  await loginAsAdmin(page);
  await waitForAppReady(page);
});

const title = (page: Page) => page.getByTestId('activity-title');

test('Calls and Changes each say what they show', async ({ page }) => {
  await page.goto(`${APP}/activity`);
  await expect(title(page)).toContainText(/calls? by everybody|no calls by/);
  await expect(page).toHaveTitle(/^Calls/);
  await page.getByTestId('outcome-refused').click();
  await expect(page).toHaveURL(/outcome=refused/);
  await expect(title(page)).toContainText('refused call');

  await page.goto(`${APP}/activity?view=changes`);
  await expect(title(page)).toContainText(/changes? by/);
  await expect(page).toHaveTitle(/^Changes/);
});

test('every filter still works from the address', async ({ page }) => {
  await page.goto(`${APP}/activity?days=30&outcome=refused,failed&agents=1`);
  await expect(page.getByTestId('outcome-refused')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(page.getByTestId('outcome-failed')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(title(page)).toContainText('AI agents');
  await page.getByTestId('calls-clear').click();
  await expect(page).not.toHaveURL(/outcome|agents/);
  await expect(page).toHaveURL(/days=30/);
});

test('a word of the sentence opens what it stands for', async ({ page }) => {
  await page.goto(`${APP}/activity`);
  await title(page).getByRole('button', { name: 'everybody' }).click();
  await expect(page.getByRole('option', { name: 'Every key' })).toBeVisible();
});

test('a change that was just made is on top, and can be taken back', async ({
  page,
}) => {
  test.skip(!key, 'this server has no database API');
  await send('PATCH', `system/app/${key}`, { is_active: false });
  await page.goto(`${APP}/activity?view=changes&q=${NAME}`);
  const change = page.getByTestId('change').first();
  await expect(change).toContainText(`${NAME} is stopped`);
  await expect(change).toContainText(`${NAME} works again.`);
  await change.getByTestId('change-undo').click();
  await change.getByTestId('change-undo-why').fill('only a try');
  await change.getByTestId('change-undo').click();
  await expect(page.getByTestId('change-undone').first()).toBeVisible();
  expect((await send('GET', `system/app/${key}`)).is_active).toBe(true);
});

test('a call is really made, and one that has to be refused', async ({
  page,
}) => {
  test.skip(!key, 'this server has no database API');
  const others: string[] = [];
  page.on('request', sent => {
    const { pathname } = new URL(sent.url());
    if (pathname.includes(`/${api?.name}/`) && sent.method() !== 'GET') {
      others.push(sent.method());
    }
  });
  await page.goto(`${APP}/activity?try=key:${key}`);
  const heading = page.getByTestId('proof-title');
  await expect(heading).toContainText(tables[0]);
  await expect(page.getByTestId('proof-status')).toContainText('200');

  await page.getByTestId('proof-forbidden').click();
  await expect(heading).toContainText(`${NAME} gets nothing from`);
  await expect(page.getByTestId('proof-status')).toContainText(/40[13]/);
  await page.getByTestId('proof-back').click();
  await page.getByTestId('proof-as-none').click();
  await expect(heading).toContainText('Without a key, nothing');
  await page.getByTestId('proof-as-wrong').click();
  await expect(heading).toContainText('A wrong key gets nothing');
  // Nothing on this page writes.
  expect(others).toEqual([]);
});

test('a database that costs money is not read before somebody agrees', async ({
  page,
}) => {
  test.skip(!key, 'this server has no database API');
  await page.route(
    url => url.pathname.endsWith('/system/rule_sheet'),
    async route => {
      const response = await route.fetch();
      const json = await response.json();
      json.apis?.forEach((one: { charged: boolean }) => (one.charged = true));
      await route.fulfill({ response, json });
    }
  );
  await page.route(
    url => url.pathname.endsWith('/system/service'),
    async route => {
      const response = await route.fetch();
      const json = await response.json();
      json.resource?.forEach((one: { type: string }) => {
        if (one.type) one.type = 'snowflake';
      });
      await route.fulfill({ response, json });
    }
  );
  const rows: string[] = [];
  page.on('request', sent => {
    if (/_table\/[^?]+\?/.test(sent.url())) rows.push(sent.url());
  });
  await page.goto(
    `${APP}/activity?try=key:${key}&api=${api?.name}&table=${tables[0]}`
  );
  // What was read at the sign-in does not know of these prices.
  await page.reload();
  await expect(page.getByTestId('proof-costs')).toContainText(
    'That can cost money.'
  );
  await page.getByTestId('proof-try').click({ force: true });
  await page.waitForTimeout(500);
  expect(rows).toEqual([]);
  await page.getByLabel('I know this can incur costs').check();
  await page.getByTestId('proof-try').click();
  await expect(page.getByTestId('proof-status')).toContainText('200');
  expect(rows).toHaveLength(1);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});
