import { APIRequestContext, Page, expect, test } from '@playwright/test';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  loginAsAdmin,
  waitForAppReady,
} from './fixtures/admin-login';
import { DfApi } from './fixtures/df-api';

/**
 * A session that ends while a page is open: a dialog asks for the password on
 * top of the page, and what was started goes on after it. "Log in another way"
 * and the way back from the login page are in flows/auth.spec.ts.
 *
 * Roles made here carry the prefix e2e_session_ and are deleted afterwards.
 */
const APP = '/dreamfactory/dist/#';
const ROLES = '/api-connections/role-based-access';
const PREFIX = 'e2e_session_';

const dialog = (page: Page) => page.getByTestId('session-dialog');
const nameField = (page: Page) =>
  dialog(page).locator('input[formcontrolname="name"]');
const passwordField = (page: Page) =>
  dialog(page).locator('input[formcontrolname="password"]');
const logIn = (page: Page) =>
  dialog(page).getByRole('button', { name: /^log in$/i });

test.describe('Log-in dialog after an ended session', () => {
  let ctx: APIRequestContext;
  let api: DfApi;

  const deleteRoles = async () => {
    for (const role of await api.listByNamePrefix('role', PREFIX)) {
      await api.deletePath(`/api/v2/system/role/${role.id}`);
    }
  };

  test.beforeAll(async ({ playwright, baseURL }) => {
    ctx = await playwright.request.newContext({ baseURL });
    api = await DfApi.login(ctx);
    await deleteRoles();
  });

  test.afterAll(async () => {
    if (api) await deleteRoles();
    await ctx?.dispose();
  });

  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
    await waitForAppReady(page);
  });

  const sessionToken = async (page: Page) =>
    (await page.context().cookies()).find(c => c.name === 'session_token')
      ?.value ?? '';

  test('a save goes through after logging in, with the form as it was', async ({
    page,
  }) => {
    const name = `${PREFIX}${Date.now()}`;
    await page.goto(`${APP}${ROLES}/create`);
    const field = page.locator('df-role-details input[formcontrolname="name"]');
    await field.fill(name);
    await page
      .locator('textarea[formcontrolname="description"]')
      .fill('Typed before the session ended');

    // The page's own requests come first, so that the action below meets the end.
    await page.waitForLoadState('networkidle');
    const old = await sessionToken(page);
    await api.endSession(old);
    await page
      .getByRole('button', { name: 'Create role', exact: true })
      .click();
    await expect(dialog(page)).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole('heading', { name: 'Your session ended' })
    ).toBeVisible();
    // The same person goes on, so only the password is asked for.
    await expect(nameField(page)).toHaveValue(ADMIN_EMAIL);
    await expect(nameField(page)).not.toBeEditable();
    await expect(passwordField(page)).toBeFocused();
    expect(await api.listByNamePrefix('role', name)).toEqual([]);

    // A wrong password says so and keeps the dialog and the page behind it.
    await passwordField(page).fill('not-the-password-1');
    await logIn(page).click();
    await expect(dialog(page).locator('df-alert')).toHaveText(/\S/);
    await expect(field).toHaveValue(name);
    await expect(page).toHaveURL(new RegExp(`#${ROLES}/create`));

    const saved = page.waitForResponse(
      r =>
        r.url().includes('/api/v2/system/role') &&
        r.request().method() === 'POST' &&
        r.ok()
    );
    await passwordField(page).fill(ADMIN_PASSWORD);
    await logIn(page).click();
    await saved;
    await expect(dialog(page)).toHaveCount(0);

    const roles = await api.listByNamePrefix('role', name);
    expect(roles, 'saved once').toHaveLength(1);
    expect(roles[0].description).toBe('Typed before the session ended');
    const renewed = await sessionToken(page);
    expect(renewed).toBeTruthy();
    expect(renewed).not.toBe(old);
  });

  test('a page change waits for one log-in and then shows its data', async ({
    page,
  }) => {
    await page.goto(`${APP}${ROLES}`);
    await expect(page.locator('table[mat-table]')).toBeVisible();
    // Gone after a reload, so it shows that the page was never reloaded.
    await page.evaluate(() => {
      document.body.dataset['e2eSameTab'] = 'yes';
    });

    // The page's own requests come first, so that the action below meets the end.
    await page.waitForLoadState('networkidle');
    await api.endSession(await sessionToken(page));
    await page.getByTestId('menu-everything').click();
    // The page reads its numbers, and all of them wait for one log-in.
    await expect(dialog(page)).toHaveCount(1, { timeout: 15_000 });

    // Esc does not skip the log-in, and an empty password is not sent.
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeVisible();
    await logIn(page).click();
    await expect(dialog(page).locator('mat-error')).toHaveText(/\S/);

    await passwordField(page).fill(ADMIN_PASSWORD);
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveCount(0);
    const keys = page.getByTestId('nav-api-connections-api-keys');
    await expect(keys.locator('.fact')).toHaveText(/^\s*\d+\s*$/);
    await keys.click();
    await expect(page).toHaveURL(/#\/api-connections\/api-keys/);
    await expect(
      page.locator('df-manage-apps-table table tbody tr').first()
    ).toBeVisible();
    await expect(page.locator('body')).toHaveAttribute(
      'data-e2e-same-tab',
      'yes'
    );
  });
});
