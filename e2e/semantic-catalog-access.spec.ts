import { APIRequestContext, Page, expect, test } from '@playwright/test';
import { loginAsAdmin, waitForAppReady } from './fixtures/admin-login';
import { DfApi } from './fixtures/df-api';

/**
 * The semantic catalog when it cannot be read, on one database service
 * (E2E_SEMANTIC_SERVICE, default `db`) with the catalog calls mocked
 * (read-only):
 * - df-semantic not installed (404), or refused altogether (403): no nav entry
 *   and no link on the service page, and the address says why;
 * - this one catalog refused (403): a neutral state without any tools;
 * - no such database, no databases, only one database.
 */
const SERVICE = process.env['E2E_SEMANTIC_SERVICE'] || 'db';
const BASE = '/dreamfactory/dist/#';
const CATALOG = '/ai/semantic-catalog';

async function refuse(
  page: Page,
  status: number,
  message: string,
  path: RegExp
) {
  await page.route(
    url => path.test(url.pathname),
    route =>
      route.fulfill({
        status,
        json: { error: { code: status, message, status_code: status } },
      })
  );
}

/** Every catalog call: the list of databases and each catalog. */
const EVERYTHING = /\/api\/v2\/system\/semantic(\/.*)?$/;
const THIS_CATALOG = new RegExp(`/api/v2/system/semantic/${SERVICE}$`);

async function login(page: Page) {
  await loginAsAdmin(page);
  await waitForAppReady(page);
}

async function openService(page: Page, request: APIRequestContext) {
  const svc = await (await DfApi.login(request)).getServiceByName(SERVICE);
  await page.goto(`${BASE}/api-connections/api-types/database/${svc.id}`, {
    waitUntil: 'domcontentloaded',
  });
  // The Schema button sits beside the link to the catalog.
  await expect(
    page.locator('mat-sidenav-content button', { hasText: /^\s*Schema\s*$/ })
  ).toBeVisible({ timeout: 20_000 });
}

async function expectNoEntryPoints(page: Page, request: APIRequestContext) {
  const group = page.getByTestId('nav-group-ai');
  await group.click();
  await expect(page.getByTestId('nav-ai-mcp')).toBeVisible();
  await expect(page.getByTestId('nav-ai-semantic-catalog')).toHaveCount(0);
  await openService(page, request);
  await expect(page.getByTestId('semantic-jump')).toHaveCount(0);
}

test.describe('semantic catalog access', () => {
  test('404: not installed, so nothing leads to it', async ({
    page,
    request,
  }) => {
    await refuse(
      page,
      404,
      "Resource 'semantic' not found for service 'system'.",
      EVERYTHING
    );
    // Asked once per sign-in, so the mocks have to be there before it.
    await login(page);
    await expectNoEntryPoints(page, request);

    await page.goto(`${BASE}${CATALOG}`);
    await expect(page.getByTestId('semantic-index-missing')).toContainText(
      'not installed'
    );
    await page.goto(`${BASE}${CATALOG}/${SERVICE}`);
    await expect(page.getByTestId('semantic-missing')).toContainText(
      'not installed'
    );
  });

  test('403 on everything: nothing leads to it, and the address says so', async ({
    page,
    request,
  }) => {
    await refuse(page, 403, 'Forbidden', EVERYTHING);
    await login(page);
    await expectNoEntryPoints(page, request);
    await page.goto(`${BASE}${CATALOG}`);
    await expect(page.getByTestId('semantic-index-forbidden')).toBeVisible();
  });

  test('403 on one catalog: a neutral state without any tools', async ({
    page,
    request,
  }) => {
    await refuse(page, 403, 'Forbidden', THIS_CATALOG);
    await login(page);
    await openService(page, request);
    await page.getByTestId('semantic-jump').click();
    await expect(page.getByTestId('semantic-forbidden')).toBeVisible();
    for (const id of [
      'semantic-error',
      'semantic-drafts',
      'semantic-agents',
      'semantic-add',
      'semantic-page-menu',
    ]) {
      await expect(page.getByTestId(id)).toHaveCount(0);
    }
    await expect(page.locator('mat-snack-bar-container')).toHaveCount(0);
  });

  test('a failed load can be tried again', async ({ page }) => {
    await refuse(page, 500, 'The catalog is down.', THIS_CATALOG);
    await login(page);
    await page.goto(`${BASE}${CATALOG}/${SERVICE}`);
    const error = page.getByTestId('semantic-error');
    await expect(error).toContainText('The catalog is down.');
    await page.unrouteAll();
    await error.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByTestId('semantic-drafts')).toBeVisible();
  });

  test('a database that does not exist leads back to all of them', async ({
    page,
  }) => {
    await login(page);
    await page.goto(`${BASE}${CATALOG}/uitest_nowhere`);
    const state = page.getByTestId('semantic-not-found');
    await expect(state).toContainText('uitest_nowhere');
    await state.getByRole('button', { name: 'All databases' }).click();
    // With a single database it goes on to that one.
    await expect(page).toHaveURL(
      new RegExp(`#${CATALOG}(/(?!uitest_nowhere)[^/]+)?$`)
    );
  });

  test('no databases offers to create one; a single one opens directly', async ({
    page,
  }) => {
    let databases: string[] = [];
    await page.route(
      url => url.pathname.endsWith('/api/v2/system/semantic'),
      route =>
        route.fulfill({
          json: {
            resource: databases.map(service => ({
              service,
              label: service,
              type: 'sqlite',
              counts: {},
            })),
          },
        })
    );
    await login(page);
    await page.goto(`${BASE}${CATALOG}`);
    await expect(page.getByTestId('semantic-index-create')).toHaveAttribute(
      'href',
      /#\/api-connections\/api-types\/database\/create$/
    );

    databases = [SERVICE];
    await page.goto(`${BASE}/home`);
    await expect(page.getByTestId('semantic-index-create')).toHaveCount(0);
    await page.goto(`${BASE}${CATALOG}`);
    await expect(page).toHaveURL(new RegExp(`#${CATALOG}/${SERVICE}$`));
    await expect(page.getByTestId('semantic-drafts')).toBeVisible();
    // Back leaves the catalog instead of being sent forward again.
    await page.goBack();
    await expect(page).toHaveURL(/#\/home$/);
  });
});
