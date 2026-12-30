import { test, expect, APIRequestContext, Page } from '@playwright/test';
import { loginAsAdmin, waitForAppReady } from './fixtures/admin-login';
import { DfApi } from './fixtures/df-api';
import { createMcpFixtures, destroyMcpFixtures } from './fixtures/mcp-fixtures';

/**
 * Regression guard for component styles that leak onto the rest of the app.
 *
 * Angular 16 keeps a component's <style> in <head> for the whole session once
 * the component has rendered (REMOVE_STYLES_ON_COMPONENT_DESTROY is false until
 * v17), so any ::ng-deep rule without a :host prefix is effectively global from
 * then on. The Data Explorer used to clip the shell's content this
 * way, which removed the page scrollbar everywhere until a hard refresh.
 */

// Databases of its own, one of them with a table.
const PREFIX = 'e2e_fxstyle_';
const DB = `${PREFIX}db`;
const SHELL_SCROLLER = 'main.shell-content';

async function shellOverflowY(page: Page) {
  return page
    .locator(SHELL_SCROLLER)
    .evaluate(el => getComputedStyle(el).overflowY);
}

async function openExplorerTable(page: Page) {
  await page.goto('/dreamfactory/dist/#/api-connections/data-explorer', {
    waitUntil: 'domcontentloaded',
  });
  // The page opens a database by itself; the list is one step back.
  await page.locator('.explorer-back').click({ timeout: 20_000 });
  const db = page.locator(`.db-item[title="${DB}"]`);
  await expect(db).toBeVisible({ timeout: 20_000 });
  await db.click();
  const table = page.locator('.table-item').first();
  await expect(table).toBeVisible({ timeout: 20_000 });
  await table.click();
  await expect(page.locator('select.filter-op').first()).toBeVisible({
    timeout: 20_000,
  });
}

test.describe('component style leaks', () => {
  let http: APIRequestContext;
  let api: DfApi;
  let dbId = 0;

  test.beforeAll(async ({ playwright }, testInfo) => {
    const { baseURL } = testInfo.project.use;
    http = await playwright.request.newContext({ baseURL });
    api = await DfApi.login(http);
    dbId = (await createMcpFixtures(api, PREFIX)).dbId;
    await api.post(`/api/v2/${DB}/_schema`, {
      resource: [{ name: 'orders', field: [{ name: 'id', type: 'id' }] }],
    });
  });

  test.afterAll(async () => {
    await api.deletePath(`/api/v2/${DB}/_schema/orders`);
    await destroyMcpFixtures(api, PREFIX);
    await http.dispose();
  });

  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
    await waitForAppReady(page);
  });

  test('shell keeps its scrollbar after visiting the Data Explorer', async ({
    page,
  }) => {
    await openExplorerTable(page);

    // The explorer scrolls its own table list...
    await expect(page.locator('.explorer-content')).toBeVisible();
    expect(
      await page
        .locator('.explorer-list')
        .evaluate(el => getComputedStyle(el).overflowY)
    ).toBe('auto');
    // ...but never the shell's scroller, even while it is on screen.
    expect(await shellOverflowY(page)).toBe('auto');

    // Leave for a long page: the shell must still scroll.
    await page.evaluate(id => {
      location.hash = `#/api-connections/api-types/database/${id}`;
    }, dbId);
    await page.waitForSelector('df-service-details', { timeout: 20_000 });
    expect(await shellOverflowY(page)).toBe('auto');

    // No stylesheet may carry an unscoped rule that clips the shell.
    const unscoped = await page.evaluate(
      () =>
        Array.from(document.head.querySelectorAll('style')).filter(s =>
          /(^|[},])\s*\.shell-content(?!\[_ng)[^{,]*\{[^}]*overflow:\s*hidden/.test(
            s.textContent || ''
          )
        ).length
    );
    expect(unscoped).toBe(0);
  });

  test('roles access select panels size to content without a global overlay rule', async ({
    page,
  }) => {
    await page.goto(
      '/dreamfactory/dist/#/api-connections/role-based-access/create',
      {
        waitUntil: 'domcontentloaded',
      }
    );
    await page
      .getByTestId('role-paths')
      .getByRole('button')
      .first()
      .click({ timeout: 20_000 });
    await page.waitForSelector('df-roles-access', { timeout: 20_000 });
    await page.getByTestId('role-access-add').click();
    const select = page.locator('df-roles-access mat-select').first();
    await expect(select).toBeVisible({ timeout: 10_000 });
    await select.click();
    const pane = page
      .locator('.cdk-overlay-pane:has(.mat-mdc-select-panel)')
      .first();
    await expect(pane).toBeVisible({ timeout: 5_000 });
    // panelWidth: null leaves the pane unsized so it fits its options.
    expect(await pane.evaluate(el => (el as HTMLElement).style.width)).toBe('');
    const leaked = await page.evaluate(
      () =>
        Array.from(document.head.querySelectorAll('style')).filter(s =>
          /\.cdk-overlay-pane\s*\{[^}]*max-content/.test(s.textContent || '')
        ).length
    );
    expect(leaked).toBe(0);
    await page.keyboard.press('Escape');
  });
});
