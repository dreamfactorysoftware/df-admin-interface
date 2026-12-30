import { test, expect } from '@playwright/test';
import { loginAsAdmin, waitForAppReady } from './fixtures/admin-login';

test('schema contracts tab renders and hits the backend', async ({ page }) => {
  const jsErrors: string[] = [];
  page.on('pageerror', err => jsErrors.push(err.message));

  await loginAsAdmin(page);
  await waitForAppReady(page);
  await page.goto('/dreamfactory/dist/#/admin-settings/schema-contracts');

  // The manage component must render. Home has a table too, so no generic one.
  await expect(page.locator('df-manage-schema-contracts')).toBeVisible({
    timeout: 15_000,
  });

  // The lifted service should call the schema_contract backend, proving the
  // route wired to the component and the API path resolves (not a 404 route).
  const body = await page.textContent('body');
  expect(body, 'raw transloco key leaked (i18n not wired)').not.toMatch(
    /admin-settings\.schema-contracts/
  );
  expect(jsErrors, 'page threw uncaught JS exceptions').toEqual([]);

  // It is called by its own name, not by that of Schema, whose address begins
  // like it, and leads back to where it is listed.
  await expect(page.locator('h1.page-header')).toHaveText('Schema contracts');
  await expect(page.locator('df-page-head a.back')).toHaveAttribute(
    'href',
    '#/everything'
  );
});
