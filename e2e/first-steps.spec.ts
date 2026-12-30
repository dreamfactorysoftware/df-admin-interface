import { Page, expect, test } from '@playwright/test';
import { loginAsAdmin, waitForAppReady } from './fixtures/admin-login';

/**
 * The first page of a server without an API: what one gets, made-up data, and
 * a connection to paste. Lists of APIs and keys are answered empty here, so it
 * runs on any instance; the one connection it tries goes to a name that cannot
 * exist, and must leave no API behind.
 */
const APP = '/dreamfactory/dist/#';
const PASTED =
  'postgres://e2e_reader:not-a-password@db.example.invalid:5432/e2e_first';

async function openEmpty(page: Page): Promise<{ filled: boolean }> {
  const server = { filled: false };
  await page.route(/\/api\/v2\/system\/(service|app)\?/, route =>
    route.request().method() === 'GET' && !server.filled
      ? route.fulfill({ json: { resource: [] } })
      : route.continue()
  );
  await page.goto(`${APP}/home/draft`);
  await page.reload();
  await expect(page.getByTestId('use-sample-data')).toBeVisible({
    timeout: 20_000,
  });
  return server;
}

test.beforeEach(async ({ page }) => {
  await loginAsAdmin(page);
  await waitForAppReady(page);
});

test('shows on a made-up customer what each of them gets', async ({ page }) => {
  await openEmpty(page);
  await expect(page.locator('h1')).toContainText('only what you allow');
  const example = page.locator('table.example');
  await expect(example).toContainText('An AI agent gets');
  await expect(example).toContainText('Without a key');
});

test('a password that is pasted is never shown', async ({ page }) => {
  await openEmpty(page);
  await page.locator('textarea').fill(PASTED);
  await expect(page.getByText('db.example.invalid')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('not-a-password');
});

test('a connection that fails says why, stays, and leaves nothing', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const server = await openEmpty(page);
  const made: string[] = [];
  const gone: string[] = [];
  page.on('request', request => {
    if (!/\/system\/service/.test(request.url())) return;
    if (request.method() === 'POST') {
      made.push(request.url());
      // From here on the server is not empty any more.
      server.filled = true;
    }
    if (request.method() === 'DELETE') gone.push(request.url());
  });
  await page.locator('textarea').fill(PASTED);
  await page.getByRole('button', { name: /^\s*connect\s*$/i }).click();
  await expect(page.locator('df-first-page .wrong')).toBeVisible({
    timeout: 40_000,
  });
  await expect(page.locator('table.example')).toBeVisible();
  expect(made.length).toBe(1);
  expect(gone.length).toBe(1);
});

test('another database is connected on the same page, without the example', async ({
  page,
}) => {
  await page.goto(`${APP}/home/draft?kind=api`);
  await expect(page.getByTestId('first-page')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('textarea')).toBeVisible();
});

/** The first page with an Oracle that this server cannot connect to yet, and
 *  with every answer that a test of a connection gets. */
async function openWith(
  page: Page,
  driver: { loaded: boolean },
  says = ''
): Promise<{ deleted: number }> {
  const seen = { deleted: 0 };
  await page.route(/\/system\/service_type\?/, route =>
    route.fulfill({
      json: {
        resource: [
          {
            name: 'oracle',
            label: 'Oracle',
            group: 'Database',
            driver: { loaded: driver.loaded, needs: 'oci8' },
          },
          { name: 'pgsql', label: 'PostgreSQL', group: 'Database' },
        ],
      },
    })
  );
  await page.route(/\/system\/service_type\/oracle/, route =>
    route.fulfill({
      json: {
        name: 'oracle',
        driver: driver.loaded
          ? { loaded: true, needs: 'oci8' }
          : {
              loaded: false,
              needs: 'oci8',
              fix: {
                kind: 'commands',
                installation: 'docker',
                until_rebuild: true,
                commands: [
                  { do: 'install_driver', command: 'install the driver' },
                ],
              },
            },
      },
    })
  );
  await page.route(/\/e2e_first\/_table/, route =>
    route.fulfill({ status: 500, json: { error: { message: says } } })
  );
  await page.route(/\/system\/service(\?|\/\d+)/, route => {
    const method = route.request().method();
    if (method === 'DELETE') seen.deleted++;
    return route.fulfill({
      json: method === 'POST' ? { resource: [{ id: 1 }] } : { resource: [] },
    });
  });
  await page.goto(`${APP}/home/draft?kind=api`);
  await page.reload();
  await expect(page.locator('textarea')).toBeVisible({ timeout: 20_000 });
  return seen;
}

test('a missing driver shows how to install it, and goes on once it is there', async ({
  page,
}) => {
  const driver = { loaded: false };
  await openWith(page, driver);
  await page
    .locator('textarea')
    .fill('oracle://reader:not-a-password@db.example.invalid:1521/orcl');
  const missing = page.locator('df-driver-missing');
  await expect(missing).toContainText('oci8');
  await expect(missing).toContainText('install the driver');
  await expect(page.getByTestId('first-connect')).toBeHidden();
  await page.getByTestId('driver-again').click();
  await expect(page.getByTestId('driver-said')).not.toBeEmpty();
  driver.loaded = true;
  await page.getByTestId('driver-again').click();
  await expect(missing).toBeHidden();
  await expect(page.getByTestId('first-connect')).toBeVisible();
});

for (const [says, reads] of [
  ['port 5432 failed: Connection refused', 'on this port'],
  ['password authentication failed for user "x"', 'user name and password'],
  ['root certificate file "x" does not exist', 'certificate'],
]) {
  test(`its own sentence for: ${says}`, async ({ page }) => {
    const seen = await openWith(page, { loaded: true }, says);
    await page.locator('textarea').fill(PASTED);
    await page.getByTestId('first-connect').click();
    await expect(page.locator('df-first-page .wrong')).toContainText(reads);
    expect(seen.deleted).toBe(1);
  });
}
