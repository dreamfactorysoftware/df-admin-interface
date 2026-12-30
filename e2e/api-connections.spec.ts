import { APIRequestContext, expect, test } from '@playwright/test';
import { loginAsAdmin, waitForAppReady } from './fixtures/admin-login';
import { DfApi } from './fixtures/df-api';

/**
 * A database API from the form to the list and out again. Each step is
 * compared with what the server has. The database is a small SQLite file.
 */
const PREFIX = 'e2e_conn_';
const NAME = `${PREFIX}desk`;
const LIST = '/dreamfactory/dist/#/api-connections/api-types/database';

let http: APIRequestContext;
let api: DfApi;

test.beforeAll(async ({ playwright }, testInfo) => {
  const { baseURL } = testInfo.project.use;
  http = await playwright.request.newContext({ baseURL });
  api = await DfApi.login(http);
  await api.deleteByNamePrefix(PREFIX);
});

test.afterAll(async () => {
  await api?.deleteByNamePrefix(PREFIX);
  await http?.dispose();
});

test('a database API is created, renamed and deleted', async ({ page }) => {
  test.setTimeout(90_000);
  await loginAsAdmin(page);
  await waitForAppReady(page);

  await page.goto(`${LIST}/create?type=sqlite`);
  await page.getByTestId('service-name').fill(NAME);
  await page.locator('[data-field="database"] input').fill(`${NAME}.sqlite`);
  await page.getByTestId('service-save').click();
  await expect
    .poll(async () => (await api.getServiceByName(NAME))?.type, {
      timeout: 20_000,
    })
    .toBe('sqlite');
  const { id } = await api.getServiceByName(NAME);
  // The page goes on by itself once the server has it.
  await expect(page).not.toHaveURL(/\/create/, { timeout: 20_000 });

  // More than ten are on several pages: look for the one.
  const inList = async () => {
    await page.goto(LIST);
    await page.getByRole('searchbox', { name: 'Search' }).fill(NAME);
    return page.locator('tr.mat-mdc-row', { hasText: NAME });
  };
  await expect(await inList()).toHaveCount(1);
  await (await inList()).click();
  await expect(page).toHaveURL(new RegExp(`/database/${id}\\b`));

  await page.getByRole('link', { name: /^settings$/i }).click();
  const label = page.locator('[formControlName="label"]');
  await expect(label).toBeVisible();
  await label.fill('Desk of a test');
  await page.getByTestId('service-save').click();
  await expect
    .poll(async () => (await api.getService(id)).label)
    .toBe('Desk of a test');

  await page.getByTestId('service-delete').click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('button', { name: /^delete/i })
    .last()
    .click();
  await expect.poll(() => api.getServiceByName(NAME)).toBeNull();
  await expect(await inList()).toHaveCount(0);
});
