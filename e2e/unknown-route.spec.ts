import { test, expect } from '@playwright/test';

/**
 * df-admin-interface#608: a URL that matches no route used to throw NG04002
 * and render a blank page. The wildcard route sends it to home, and home
 * sends a user with no session to the login form.
 */

// A cold dev server can take a while to serve the first page.
test.describe.configure({ timeout: 90_000 });

test('an unknown URL with no session shows the login form', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.context().clearCookies();
  await page.goto('/dreamfactory/dist/#/no-such-page/at-all');

  await expect(
    page.locator('form[name="login-form"] input[formcontrolname="email"]')
  ).toBeVisible({ timeout: 60_000 });
  expect(new URL(page.url()).hash).toMatch(/^#\/auth\/login/);
  expect(errors.filter(e => e.includes('NG04002'))).toEqual([]);
});
