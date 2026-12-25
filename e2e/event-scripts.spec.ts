import { test, expect } from '@playwright/test';
import { loginAsAdmin, waitForAppReady } from './fixtures/admin-login';
import { DfApi } from './fixtures/df-api';
import { NavPage } from './fixtures/nav';

/**
 * End-to-end test of the Event Scripts create flow.
 *
 * Covers the whole chain:
 *  - form opens without a stuck spinner (loading-spinner race fix)
 *  - Service dropdown populates with raw service names (/system/event
 *    services_only fast path + case-interceptor exemption)
 *  - Endpoint dropdown populates (response lookup uses raw key)
 *  - Runs on dropdown populates
 *  - Save produces a 201/200, not a 400 "No record(s) detected"
 */
test.describe('Event Scripts — create flow', () => {
  // TODO: written before the sidenav had test ids. Its steps and selectors
  // are current; enable it on a backend where it may write an event script.
  test.fixme('create an event script end-to-end', async ({ page }) => {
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

    // Service dropdown
    const serviceSelect = page.getByRole('combobox', { name: /^service/i });
    await serviceSelect.click();
    // `db` is always present in a dev-docker setup; any underscore service
    // also exercises the case-interceptor exemption.
    const dbOption = page.getByRole('option', { name: /^db$/ });
    await expect(dbOption).toBeVisible({ timeout: 10_000 });
    const events = page.waitForResponse(r =>
      /\/api\/v2\/system\/event\?.*service=db\b/.test(r.url())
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
    const dbType = page.getByRole('option', { name: /^db$/ });
    await dbType.click();

    // Runs on
    const methodSelect = page.getByLabel(/^runs on/i);
    await methodSelect.click();
    const firstMethod = page
      .getByRole('option', { name: /^get\.pre_process$/ })
      .first();
    await expect(firstMethod).toBeVisible({ timeout: 10_000 });
    await firstMethod.click();

    // Grab the method text we picked so we can clean up after save.
    // At this point completeScriptName === selectedRouteItem.

    // A new script is active from the start.
    const isActiveToggle = page.getByRole('switch', { name: /^active$/i });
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
    const api = await DfApi.login(page.request);
    await api.deletePath(new URL(resp.url()).pathname);
  });
});
