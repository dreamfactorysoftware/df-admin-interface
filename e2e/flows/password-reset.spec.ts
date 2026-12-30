import { APIRequestContext, Page, request } from '@playwright/test';
import { test, expect } from './support/test';
import { APP } from './support/env';
import { loginForm, submitLogin, waitForShell } from './support/login';
import { uniqueName } from './support/names';
import { routeOf } from './support/system';

/**
 * Forgot password -> email -> link -> new password -> logged in, for a user,
 * an admin, and an admin with a security question.
 *
 * Needs a mail catcher that the backend's password email service delivers
 * to, with the Mailpit HTTP API at MAILPIT_URL (for example
 * http://127.0.0.1:8025). The flows that read a mail are skipped without it.
 */
const MAILPIT = process.env['MAILPIT_URL'];
const needsMail = () =>
  test.skip(
    !MAILPIT,
    'MAILPIT_URL is not set: this flow reads the reset email'
  );
test.describe.configure({ timeout: 240_000 });

const USER_PASSWORD = /\/api\/v2\/user\/password/;
const NEUTRAL = /If an account uses that address/;

const newPassword = () => `e2e-${Math.random().toString(36).slice(2)}-pw-0123`;
const emailOf = (kind: string) => `${uniqueName(kind)}@example.com`;

async function mailpit(): Promise<APIRequestContext> {
  return request.newContext({ baseURL: MAILPIT });
}

/** The reset link from the newest email to `to`, as an in-app hash route. */
async function resetLinkFor(to: string): Promise<string> {
  const mp = await mailpit();
  let hash = '';
  try {
    await expect
      .poll(
        async () => {
          const res = await mp.get(
            `/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`
          );
          const list = await res.json();
          if (!list.messages?.length) return '';
          const msg = await (
            await mp.get(`/api/v1/message/${list.messages[0].ID}`)
          ).json();
          const m = /#\/auth\/[a-z-]+\?[^\s"<>]+/.exec(
            `${msg.Text} ${msg.HTML}`
          );
          hash = m ? m[0].replace(/&amp;/g, '&') : '';
          return hash;
        },
        { message: `a reset email to ${to}`, timeout: 60_000 }
      )
      .not.toBe('');
  } finally {
    await mp.dispose();
  }
  return hash;
}

async function requestReset(page: Page, email: string): Promise<void> {
  await page.goto(`${APP}#/auth/forgot-password`);
  const form = page.locator('form[name="forget-password-form"]');
  await form.locator('input[formcontrolname="email"]').fill(email);
  await form.locator('button[type="submit"]').click();
}

async function setNewPasswordFromLink(
  page: Page,
  link: string,
  password: string
): Promise<void> {
  await page.goto(`${APP}${link}`);
  const form = page.locator('form[name="reset-password-form"]');
  await form.locator('input[formcontrolname="newPassword"]').fill(password);
  await form.locator('input[formcontrolname="confirmPassword"]').fill(password);
  await form.locator('button[type="submit"]').click();
}

async function expectLoggedIn(page: Page): Promise<void> {
  await page.waitForURL(u => !u.hash.startsWith('#/auth'), {
    timeout: 60_000,
  });
  await waitForShell(page);
  // Leave the app before the fixture deletes this account: Home is still
  // loading, and its requests would otherwise come back 403 with a revoked
  // token once the account is gone.
  await page.goto('about:blank');
}

test('user: forgot password -> email link -> new password -> logged in', async ({
  page,
  api,
  watch,
}) => {
  needsMail();
  watch.allowHttp({
    status: 403,
    method: 'GET',
    url: /\/api\/v2\/system\//,
    reason:
      'a user with no role lands on Home, whose system lookups answer 403 (existing behaviour, not this flow)',
    optional: true,
  });
  const email = emailOf('user');
  await api.create('user', {
    email,
    name: 'e2e reset user',
    is_active: true,
    password: newPassword(),
  });

  await requestReset(page, email);
  await expect(
    page.locator('df-alert'),
    'a neutral message, never an empty security-question form'
  ).toContainText(NEUTRAL);
  await expect(
    page.locator('form[name="security-questions-form"]')
  ).toHaveCount(0);

  const password = newPassword();
  await setNewPasswordFromLink(page, await resetLinkFor(email), password);
  await expectLoggedIn(page);
});

test('admin: forgot password -> email link (no admin=1) -> new password -> logged in', async ({
  page,
  api,
  watch,
}) => {
  needsMail();
  watch.allowHttp({
    status: 401,
    method: 'POST',
    url: USER_PASSWORD,
    reason:
      'the code belongs to an admin; the UI retries system/admin/password',
  });
  const email = emailOf('admin');
  await api.create('admin', {
    email,
    username: email,
    name: 'e2e reset admin',
    is_active: true,
    password: newPassword(),
  });

  await requestReset(page, email);
  await expect(page.locator('df-alert')).toContainText(NEUTRAL);

  const link = await resetLinkFor(email);
  expect(link, 'the 7.8.0 reset link does not mark admins').not.toContain(
    'admin=1'
  );
  await setNewPasswordFromLink(page, link, newPassword());
  await expectLoggedIn(page);
});

test('admin with a security question: question shown -> answer -> logged in', async ({
  page,
  api,
}) => {
  const email = emailOf('admin');
  await api.create('admin', {
    email,
    username: email,
    name: 'e2e question admin',
    is_active: true,
    password: newPassword(),
    security_question: 'Name of the e2e fixture?',
    security_answer: 'gate',
  });

  await requestReset(page, email);
  const form = page.locator('form[name="security-questions-form"]');
  await expect(
    form.locator('input[formcontrolname="securityQuestion"]'),
    "the admin's question is shown"
  ).toHaveValue('Name of the e2e fixture?');

  const password = newPassword();
  await form.locator('input[formcontrolname="securityAnswer"]').fill('gate');
  await form.locator('input[formcontrolname="newPassword"]').fill(password);
  await form.locator('input[formcontrolname="confirmPassword"]').fill(password);
  await form.locator('button[type="submit"]').click();
  await expectLoggedIn(page);
});

test('a mistyped short password shows the login error, not a reset prompt', async ({
  page,
  api,
  watch,
}) => {
  watch.allowHttp({
    status: 401,
    method: 'POST',
    url: /\/api\/v2\/(user|system\/admin)\/session/,
    reason: 'deliberate wrong password',
  });
  watch.allowConsole(
    /Invalid credentials supplied/,
    'df-admin-interface#582: the app logs the refused login as an unhandled error',
    true
  );
  const email = emailOf('user');
  await api.create('user', {
    email,
    name: 'e2e typo user',
    is_active: true,
    password: newPassword(),
  });

  await page.goto(`${APP}#/auth/login`);
  const res = await submitLogin(page, { email, password: 'short-typo' });
  expect(res.status()).toBe(401);
  await expect(page.locator('df-alert')).toContainText(/Invalid credentials/);
  await expect(page.getByText('Choose a longer password')).toHaveCount(0);
  expect(routeOf(new URL(page.url()))).toBe('/auth/login');
  await expect(loginForm(page).email).toHaveValue(email);
});
