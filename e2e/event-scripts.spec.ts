import { APIRequestContext, expect, test } from '@playwright/test';
import { loginAsAdmin, waitForAppReady } from './fixtures/admin-login';
import { DfApi } from './fixtures/df-api';
import { NavPage } from './fixtures/nav';

/**
 * End-to-end test of the Event Scripts create flow, on a small database API
 * of its own. Covers the whole chain:
 *  - form opens without a stuck spinner
 *  - Service dropdown populates with raw service names (/system/event
 *    services_only fast path + case-interceptor exemption)
 *  - Endpoint dropdown populates (response lookup uses raw key)
 *  - Runs on dropdown populates
 *  - Save stores the script under the name of the event
 */
const PREFIX = 'e2e_script_';
const API = `${PREFIX}db`;
const SCRIPT = `/api/v2/system/event_script/${API}.get.pre_process`;

let http: APIRequestContext;
let api: DfApi;

test.beforeAll(async ({ playwright }, testInfo) => {
  const { baseURL } = testInfo.project.use;
  http = await playwright.request.newContext({ baseURL });
  api = await DfApi.login(http);
  await api.deleteByNamePrefix(PREFIX);
  await api.createServices([
    {
      name: API,
      label: API,
      type: 'sqlite',
      is_active: true,
      config: { database: `${API}.sqlite` },
    },
  ]);
});

test.afterAll(async () => {
  await api?.deletePath(SCRIPT);
  await api?.deleteByNamePrefix(PREFIX);
  await http?.dispose();
});

test.describe('Event Scripts — create flow', () => {
  test('create an event script end-to-end', async ({ page }) => {
    test.setTimeout(90_000);
    await loginAsAdmin(page);
    await waitForAppReady(page);

    await new NavPage(page).goto('/api-connections/event-scripts');
    await page.goto(
      '/dreamfactory/dist/#/api-connections/event-scripts/create'
    );

    // Spinner must clear. If the loading-spinner race is back, this
    // waits forever until the test timeout.
    await expect(
      page.locator('mat-progress-spinner, .loading-spinner')
    ).toHaveCount(0, { timeout: 20_000 });

    // API dropdown
    const serviceSelect = page.getByRole('combobox', { name: /^api/i });
    await serviceSelect.click();
    // The underscores also exercise the case-interceptor exemption.
    const dbOption = page.getByRole('option', { name: API, exact: true });
    await expect(dbOption).toBeVisible({ timeout: 10_000 });
    const events = page.waitForResponse(r =>
      /\/api\/v2\/system\/event\?.*service=e2e_script_db\b/.test(r.url())
    );
    await dbOption.click();
    await events;

    // Endpoint dropdown must populate. Empty = the pre-fix bug.
    const typeSelect = page.getByLabel(/^endpoint/i);
    await typeSelect.click();
    const firstType = page.getByRole('option').first();
    await expect(firstType).toBeVisible({ timeout: 10_000 });
    // Pick a type without {table_name} templating so selectedRoute()
    // alone produces a valid completeScriptName.
    const dbType = page.getByRole('option', { name: API, exact: true });
    await dbType.click();

    // Runs on
    const methodSelect = page.getByLabel(/^runs on/i);
    await methodSelect.click();
    const firstMethod = page
      .getByRole('option', { name: /^get\.pre_process$/ })
      .first();
    await expect(firstMethod).toBeVisible({ timeout: 10_000 });
    await firstMethod.click();

    // A new script is active from the start.
    const isActiveToggle = page.getByRole('checkbox', { name: /^active$/i });
    await expect(isActiveToggle).toBeChecked();

    // Save
    const saveBtn = page.getByRole('button', { name: /^create script$/i });
    const savePromise = page.waitForResponse(
      r =>
        r.url().includes('/api/v2/system/event_script') &&
        r.request().method() === 'POST'
    );
    await saveBtn.click();
    const resp = await savePromise;
    expect(
      [200, 201].includes(resp.status()),
      `expected save to succeed, got ${resp.status()}: ${await resp.text()}`
    ).toBe(true);
    expect(decodeURIComponent(new URL(resp.url()).pathname)).toBe(SCRIPT);
  });
});
