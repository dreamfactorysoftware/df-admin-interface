import { test, expect, type Page } from '@playwright/test';
import { loginAsAdmin } from './fixtures/admin-login';
import { DfApi, E2E_SERVICE_PREFIX } from './fixtures/df-api';
import { mockRules } from './fixtures/rules-mock';

/**
 * One record as everybody gets it, and the sheet of it for somebody who has
 * never seen DreamFactory. A database that costs money for each use is asked
 * for rows only after a person has said that this is known.
 */

const API = `${E2E_SERVICE_PREFIX}show`;
const PAGE = `/dreamfactory/dist/#/home/show?api=${API}&table=people`;

let made = 0;

test.beforeAll(async ({ request }) => {
  const api = await DfApi.login(request);
  const left = await api.getServiceByName(API);
  if (left) await api.deleteService(left.id);
  [made] = await api.createServices([
    {
      name: API,
      label: 'E2E show',
      type: 'sqlite',
      is_active: true,
      config: { database: `${API}.sqlite` },
    },
  ]);
  const session = await request.post('/api/v2/system/admin/session', {
    data: {
      email: process.env['DF_ADMIN_EMAIL'] ?? 'admin@dreamfactory.com',
      password: process.env['DF_ADMIN_PASSWORD'] ?? 'passwordpassword',
    },
  });
  const headers = {
    'X-DreamFactory-Session-Token': (await session.json()).session_token,
  };
  const text = (name: string) => ({ name, type: 'string', allow_null: true });
  await request.delete(`/api/v2/${API}/_schema/people`, { headers });
  const table = await request.post(`/api/v2/${API}/_schema`, {
    headers,
    data: {
      resource: [
        {
          name: 'people',
          field: [
            {
              name: 'id',
              type: 'integer',
              is_primary_key: true,
              allow_null: false,
            },
            text('full_name'),
            text('plan'),
          ],
        },
      ],
    },
  });
  expect(table.ok(), await table.text()).toBe(true);
  const filled = await request.post(`/api/v2/${API}/_table/people`, {
    headers,
    data: { resource: [{ id: 1, full_name: 'Ada Example', plan: 'Gold' }] },
  });
  expect(filled.ok(), await filled.text()).toBe(true);
});

test.afterAll(async ({ request }) => {
  const api = await DfApi.login(request);
  await api
    .deletePath(`/api/v2/${API}/_schema/people`)
    .finally(() => api.deleteService(made));
});

/** Rows that were asked for. */
function reads(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', request => {
    const url = request.url();
    if (url.includes(`/api/v2/${API}/_table/`)) seen.push(url);
  });
  return seen;
}

test('asks as everybody, and one without a key gets nothing', async ({
  page,
}) => {
  await loginAsAdmin(page);
  const seen = reads(page);
  await page.goto(PAGE);
  const read = page.getByTestId('show-read');
  await expect(read).toBeVisible({ timeout: 20_000 });
  expect(seen, 'nothing is read before the press').toEqual([]);
  await read.click();
  const table = page.locator('df-show-page table').first();
  await expect(table).toContainText('Without a key');
  await expect(table).toContainText('nothing');
  // Nobody has looked for personal data here, so no value is shown by itself.
  await expect(page.locator('df-show-page')).not.toContainText('Ada Example');
  await page.getByTestId('show-values').click();
  await expect(table).toContainText('Ada Example');
});

test('the sheet prints alone, in light, on A4 and on Letter', async ({
  page,
}) => {
  await loginAsAdmin(page);
  await page.goto(`${PAGE}&view=paper`);
  await page.getByTestId('show-read').click({ timeout: 20_000 });
  await expect(page.getByTestId('show-sheet')).toBeVisible({
    timeout: 20_000,
  });
  await page.getByTestId('show-for').fill('Martin');
  await page.evaluate(() => {
    document.body.classList.add('dark-theme');
    window.dispatchEvent(new Event('beforeprint'));
  });
  await page.emulateMedia({ media: 'print' });
  const paper = page.locator('.df-paper-copy');
  await expect(paper).toContainText('For Martin');
  await expect(paper.locator('button')).toHaveCount(0);
  await expect(page.locator('df-root, app-root').first()).toBeHidden();
  expect(
    await page.evaluate(() => document.body.classList.contains('dark-theme'))
  ).toBe(false);
  for (const width of [794, 816]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(
      await paper.evaluate(one => one.scrollWidth - one.clientWidth)
    ).toBeLessThanOrEqual(0);
  }
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(paper).toHaveCount(0);
});

test('for somebody else the sheet leaves out new keys and open tasks', async ({
  page,
}) => {
  await loginAsAdmin(page);
  await page.goto(`${PAGE}&view=paper`);
  await page.getByTestId('show-read').click({ timeout: 20_000 });
  const sheet = page.getByTestId('show-sheet');
  await expect(sheet).toBeVisible({ timeout: 20_000 });
  // Nothing was refused to a caller on this sheet, so no row says so.
  await expect(page.getByTestId('show-tries')).toBeVisible();
  await expect(page.getByTestId('show-refused-before')).toHaveCount(0);
  await page.getByTestId('show-for').fill('Martin');
  await expect(sheet.getByTestId('show-open')).toHaveCount(0);
  await expect(sheet.getByTestId('show-new-key')).toHaveCount(0);
});

test('a database that costs per use is not read before a yes', async ({
  page,
}) => {
  // The same database, of which the server says that each use is billed.
  await page.route(
    url => url.pathname.endsWith('/api/v2/system/rule_sheet'),
    async route => {
      const response = await route.fetch();
      const sheet = await response.json();
      for (const api of sheet.apis) {
        if (api.name === API || api.service === API) api.charged = true;
      }
      await route.fulfill({ response, json: sheet });
    }
  );
  const seen = reads(page);
  await loginAsAdmin(page);
  await page.goto(PAGE);
  const agree = page.getByTestId('show-agree');
  await expect(agree).toBeVisible({ timeout: 20_000 });
  await expect(agree).toHaveAttribute('aria-disabled', 'true');
  await agree.click({ force: true });
  await page.waitForTimeout(1000);
  expect(seen, 'nothing is read without the tick').toEqual([]);
  await page.getByTestId('show-know').check();
  await agree.click();
  await expect.poll(() => seen.length).toBeGreaterThan(0);
  await expect(page.getByTestId('show-table')).toBeVisible({
    timeout: 20_000,
  });
});

/** Many APIs, no masking, a server without these lists, few rights. */
for (const name of ['large', 'roles', 'plain', 'limited'] as const) {
  test(`these pages have their words on a server like "${name}"`, async ({
    page,
  }) => {
    const broken: string[] = [];
    page.on('pageerror', error => broken.push(error.message));
    await mockRules(page, name);
    await loginAsAdmin(page);
    for (const [path, title] of [
      ['/home/show', 'show-title'],
      ['/api-security/deciders', 'deciders-title'],
      ['/api-security/compliance?baseline=hipaa&report=1', 'audit-headline'],
    ]) {
      await page.goto(`/dreamfactory/dist/#${path}`);
      await expect(page.getByTestId(title)).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('main, body').first()).not.toContainText(
        /\{\{|\b(compare|deciders|compliance|rules)\.[a-z]+\.[a-zA-Z.]+/
      );
    }
    expect(broken).toEqual([]);
  });
}
