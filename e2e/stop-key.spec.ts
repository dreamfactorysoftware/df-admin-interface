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
import { mockRules } from './fixtures/rules-mock';

/**
 * A key was seen where it should not be: stop it on a phone, see that it is
 * refused, take it back or make a new one. Makes one role and one key, and
 * removes just these.
 */
const APP = '/dreamfactory/dist/#';
const NAME = `e2e_stop_${Date.now().toString(36)}`;

test.use({ viewport: { width: 390, height: 844 } });
test.describe.configure({ mode: 'serial' });

let http: APIRequestContext;
let headers: Record<string, string>;
let role = 0;
let key = { id: 0, value: '' };

async function send(method: string, path: string, data?: object) {
  const res = await http.fetch(`/api/v2/${path}`, { method, headers, data });
  expect(res.ok(), `${method} ${path}: HTTP ${res.status()}`).toBe(true);
  return res.json();
}
/** What the server says to a call with a key. */
const statusOf = async (value: string, path = 'api_docs') =>
  (
    await http.get(`/api/v2/${path}`, {
      headers: { 'X-DreamFactory-API-Key': value },
    })
  ).status();

test.beforeAll(async ({ baseURL }) => {
  http = await request.newContext({ baseURL });
  const session = await http.post('/api/v2/system/admin/session', {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  expect(session.ok()).toBe(true);
  headers = {
    'X-DreamFactory-Session-Token': (await session.json()).session_token,
  };
  role = (
    await send('POST', 'system/role', {
      resource: [{ name: NAME, is_active: true }],
    })
  ).resource[0].id;
  const [app] = (
    await send('POST', 'system/app?fields=*', {
      resource: [{ name: NAME, type: 0, is_active: true, role_id: role }],
    })
  ).resource;
  key = { id: app.id, value: app.api_key };
});

test.afterAll(async () => {
  if (key.id) await send('DELETE', `system/app/${key.id}`);
  if (role) await send('DELETE', `system/role/${role}`);
  await http.dispose();
});

test.beforeEach(async ({ page }) => {
  await loginAsAdmin(page);
  await waitForAppReady(page);
});

const heading = (page: Page) => page.locator('h1').first();

test('a pasted key leads to its page and stays out of the address', async ({
  page,
}) => {
  await page.goto(`${APP}/home/stop`);
  await page
    .getByTestId('stop-find')
    .locator('input, textarea')
    .or(page.locator('input[data-testid="stop-find"]'))
    .first()
    .fill(`this one is public: ${key.value}`);
  await expect(heading(page)).toContainText(NAME);
  await expect(page).toHaveURL(new RegExp(`/home/stop/${key.id}$`));
  expect(await page.content()).not.toContain(key.value);
});

test('it is stopped with one press, tried, and taken back', async ({
  page,
}) => {
  await page.goto(`${APP}/home/stop/${key.id}`);
  // What it means is read before the button is pressed.
  await expect(page.getByTestId('stop-consequence')).toContainText(
    'nobody should notice'
  );
  const button = page.getByTestId('stop-confirm');
  await expect(button).toBeInViewport();
  expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await button.click();
  await expect(page.getByTestId('stop-tried')).toContainText('403');
  expect(await statusOf(key.value)).toBe(403);

  await page.getByTestId('stop-undo').click();
  await page.getByTestId('stop-undo-yes').click();
  await expect(page.getByTestId('stop-key')).toContainText('200');
  expect(await statusOf(key.value)).toBe(200);
});

test('a stop that did not work is not called a stop', async ({ page }) => {
  const app = new RegExp(`/system/app/${key.id}(\\?|$)`);
  await page.goto(`${APP}/home/stop/${key.id}`);
  await page.getByTestId('stop-confirm').waitFor();
  await page.route(app, route =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 500, json: {} })
      : route.fallback()
  );
  await page.getByTestId('stop-confirm').click();
  await expect(page.getByTestId('stop-error')).toBeVisible();
  await expect(page.getByTestId('stop-stopped')).toHaveCount(0);
  expect(await statusOf(key.value)).toBe(200);
});

test('a new key takes its place, and the old one is over', async ({ page }) => {
  await page.goto(`${APP}/home/stop/${key.id}`);
  await page.getByTestId('stop-confirm').click();
  await page.getByTestId('stop-replace').click();
  await page.getByTestId('replace-key-confirm').click();
  await expect(page.getByTestId('stop-waiting')).toBeVisible();
  const { api_key } = await send('GET', `system/app/${key.id}`);
  expect(api_key).not.toBe(key.value);
  expect(await statusOf(api_key)).toBe(200);
  // Where a key is needed, the old one is as good as none.
  expect(await statusOf(key.value, 'user')).toBe(400);
  key.value = api_key;
  // Still there after a reload.
  await page.reload();
  await expect(page.getByTestId('stop-waiting')).toBeVisible();
  expect(page.url()).not.toContain(api_key);
});

for (const name of ['small', 'large', 'limited', 'plain'] as const) {
  test(`the pages stand on a server that is ${name}`, async ({ page }) => {
    const broken: string[] = [];
    page.on('pageerror', error => broken.push(error.message));
    await mockRules(page, name);
    await page.goto(`${APP}/home/stop`);
    await page.reload();
    await expect(heading(page)).toContainText('What must stop?');
    await expect(page.locator('[data-testid="stop-list"]')).toBeVisible();
    await page.screenshot({ path: `../shots/u3/stop/mock-${name}-list.png` });
    await page.goto(`${APP}/activity`);
    await expect(page.getByTestId('activity-title')).toBeVisible();
    await page.screenshot({ path: `../shots/u3/stop/mock-${name}-calls.png` });
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(wide).toBeLessThanOrEqual(0);
    expect(broken).toEqual([]);
  });
}
