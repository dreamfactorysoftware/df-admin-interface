import {
  APIRequestContext,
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
import {
  API,
  KEYS,
  SERVER,
  Seeded,
  Send,
  clean,
  seed,
} from './fixtures/real-values-seed';

/**
 * The page of one agent: a sentence that says what it gets, one real answer
 * read with its key, its tools, and the text to connect a client with. Creates
 * its own records and removes them.
 */
const APP = '/dreamfactory/dist/#';
const [DESK] = KEYS;

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ actionTimeout: 15_000 });

let http: APIRequestContext;
let send: Send;
let made: Seeded;

test.beforeAll(async ({ baseURL }) => {
  test.setTimeout(120_000);
  http = await request.newContext({ baseURL });
  const login = await http.post('/api/v2/system/admin/session', {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  const session = (await login.json()).session_token;
  send = async (method, path, data) => {
    const answer = await http.fetch(`/api/v2/${path}`, {
      method,
      headers: { 'X-DreamFactory-Session-Token': session },
      data,
    });
    return { status: answer.status(), body: await answer.json() };
  };
  made = await seed(send);
});

test.afterAll(async () => {
  if (send) await clean(send);
  await http?.dispose();
});

/** Every request that reads the database of the test. */
function readsOf(page: Page): string[] {
  const reads: string[] = [];
  page.on('request', asked => {
    const { pathname } = new URL(asked.url());
    const body = asked.postData() ?? '';
    if (
      pathname.includes(`/api/v2/${API}/`) ||
      (/\/mcp\/|\/rpc$/.test(pathname) && body.includes('tools/call'))
    ) {
      reads.push(`${asked.method()} ${pathname}`);
    }
  });
  return reads;
}

async function open(page: Page): Promise<void> {
  await loginAsAdmin(page);
  await page.goto(`${APP}/ai/mcp/${made.server}`);
  await expect(page.getByTestId('mcp-who')).toContainText(DESK, {
    timeout: 25_000,
  });
}

test('says what it gets, and reads one answer with its key when asked', async ({
  page,
}) => {
  const reads = readsOf(page);
  await open(page);
  const title = page.getByTestId('mcp-headline');
  await expect(title).toContainText(`${SERVER} reads `);
  await expect(title).toContainText(`of ${API}`);
  await expect(page.locator('h1')).toHaveCount(1);
  // An administrator who signs in with it gets no more than this key.
  await expect(page.getByTestId('mcp-unless')).toHaveCount(0);

  const proof = page.getByTestId('mcp-proof');
  await expect(proof).toContainText('get_table_data(members, limit 1)');
  // Opening the page reads no rows.
  expect(reads.filter(one => one.includes('/mcp/'))).toEqual([]);
  await page.getByTestId('mcp-proof-read').click();
  await expect(page.getByTestId('mcp-proof-rows')).toContainText('"full_name"');
  await expect(title).toContainText(/tried \d\d:\d\d/);

  // Every tool of the list opens the form, as on the page of the tools.
  await page.getByTestId('mcp-tool-get_data_model').getByRole('button').click();
  await expect(page.getByTestId('mcp-try-tool')).toContainText(
    'get_data_model'
  );
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mcp-try')).toHaveCount(0);

  // Four places, the programs of one, a key or a sign-in, and how long the key
  // lasts.
  await expect(page.locator('[data-testid^="mcp-place-"]')).toHaveCount(4);
  await page.getByTestId('mcp-place-program').click();
  await page.getByTestId('mcp-client-chip-cursor').click();
  await expect(page.getByTestId('mcp-created-key-caption')).toContainText(
    'works until somebody stops it'
  );
  await page.getByTestId('mcp-use-sign-in').click();
  await expect(page.getByTestId('mcp-client-panel')).not.toContainText(
    'X-DreamFactory-API-Key'
  );
});

test('reads no rows from a database that costs money before somebody agrees', async ({
  page,
}) => {
  await page.route(
    url => url.pathname.endsWith('/api/v2/system/service'),
    async route => {
      if (route.request().method() !== 'GET') return route.fallback();
      const answer = await route.fetch();
      const body = await answer.json();
      for (const one of body.resource ?? []) {
        if (one.name === API) one.type = 'snowflake';
      }
      return route.fulfill({ response: answer, json: body });
    }
  );
  await page.route(
    url => url.pathname.endsWith('/api/v2/system/service_type'),
    async route => {
      const answer = await route.fetch();
      const body = await answer.json();
      const known = (body.resource ?? []).some(
        ({ name }: { name: string }) => name === 'snowflake'
      );
      if (!known) body.resource?.push({ name: 'snowflake', group: 'Database' });
      return route.fulfill({ response: answer, json: body });
    }
  );
  await page.route(
    url => url.pathname.endsWith('/api/v2/system/rule_sheet'),
    async route => {
      const answer = await route.fetch();
      const body = await answer.json();
      for (const one of body.apis ?? []) {
        if (one.service === API) one.charged = true;
      }
      return route.fulfill({ response: answer, json: body });
    }
  );
  const reads = readsOf(page);
  await open(page);
  const costs = page.getByTestId('mcp-proof-costs');
  await expect(costs).toContainText('can cost money');
  await page.getByTestId('mcp-place-program').click();
  await page.getByTestId('mcp-client-chip-cursor').click();
  await page.screenshot({
    path: test.info().outputPath('costs.png'),
    fullPage: true,
  });
  const read = page.getByTestId('mcp-proof-read');
  await expect(read).toHaveAttribute('aria-disabled', 'true');
  await read.click({ force: true });
  await page.waitForTimeout(1500);
  expect(reads).toEqual([]);

  await page.getByTestId('mcp-proof-know').getByRole('checkbox').check();
  await read.click();
  await expect(page.getByTestId('mcp-proof-rows')).toBeVisible();
  expect(reads.filter(one => one.includes('/mcp/'))).toHaveLength(1);
});

for (const width of [1440, 900, 390]) {
  test(`fits ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await page.getByTestId('mcp-proof-read').click();
    await expect(page.getByTestId('mcp-proof-rows')).toBeVisible();
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth
    );
    expect(over).toBeLessThanOrEqual(0);
  });
}

test('stops it and starts it again', async ({ page }) => {
  await open(page);
  const press = page.getByTestId('mcp-switch-server');
  const active = async () =>
    (await send('GET', `system/service/${made.server}`)).body.is_active;
  await press.click();
  await page.getByTestId('mcp-confirm-action').click();
  const title = page.getByTestId('mcp-headline');
  await expect(title).toContainText(`${SERVER} is stopped`);
  expect(await active()).toBe(false);
  await page.screenshot({
    path: test.info().outputPath('stopped.png'),
    fullPage: true,
  });
  await expect(press).toHaveText(`Start ${SERVER}`);
  await press.click();
  await page.getByTestId('mcp-confirm-action').click();
  await expect(title).toContainText('reads');
  expect(await active()).toBe(true);
});
