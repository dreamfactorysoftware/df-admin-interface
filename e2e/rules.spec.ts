import { expect, test, type Page } from '@playwright/test';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  loginAsAdmin,
  waitForAppReady,
} from './fixtures/admin-login';
import { mockRules } from './fixtures/rules-mock';
import type { RuleFixtureName } from '../src/app/shared/rules/rules.fixture';

const APP = '/dreamfactory/dist/#';
/** Somebody who gets real names there, and nobody has said why. */
const REASON = '/home/reason?caller=role:4&api=orders';
/** A folder: every page is photographed there in both themes and three
 *  widths. */
const PICTURES = process.env['RULES_PICTURES'];

const headline = (page: Page) =>
  page.locator('main h1, h1').filter({ visible: true }).first();

async function start(page: Page, name?: RuleFixtureName) {
  if (name) await mockRules(page, name);
  await loginAsAdmin(page);
  await waitForAppReady(page);
  await expect(headline(page)).toBeVisible({ timeout: 15_000 });
}

async function open(page: Page, address: string) {
  await page.goto(`${APP}${address}`);
  await expect(headline(page)).toBeVisible({ timeout: 15_000 });
}

async function photograph(page: Page, name: string) {
  if (!PICTURES) return;
  for (const theme of ['light', 'dark']) {
    await page.evaluate(dark => {
      document.body.classList.toggle('dark-theme', dark);
      document.documentElement.classList.toggle('dark-theme', dark);
    }, theme === 'dark');
    for (const width of [1440, 900, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
      await page.waitForTimeout(400);
      await page.screenshot({
        path: `${PICTURES}/${name}-${theme}-${width}.png`,
      });
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth
      );
      expect(wide, `${name} is wider than ${width}`).toBeLessThanOrEqual(0);
    }
  }
}

/** Everything the page sends that is not a question. */
function writesOf(page: Page): string[] {
  const writes: string[] = [];
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method()) &&
      pathname.includes('/api/')
    ) {
      writes.push(`${request.method()} ${pathname}`);
    }
  });
  return writes;
}

for (const name of ['small', 'large', 'roles', 'plain', 'limited'] as const) {
  test(`the rules of a server: ${name}`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await start(page, name);
    await expect(page.locator('df-rule-table')).toBeVisible();
    const text = await page.locator('df-rules-page').innerText();
    expect(text, 'a key instead of its text').not.toMatch(/rules\.\w+\.\w+/);
    if (name === 'plain') {
      expect(text).not.toMatch(/covered|undecided|\breal\b|personal/);
    }
    await photograph(page, `rules-${name}`);
    expect(errors).toEqual([]);
  });
}

test('a large table stands within a second of its facts', async ({ page }) => {
  await start(page, 'large');
  await expect(page.locator('df-rule-table')).toBeVisible();
  await open(page, '/activity');
  // Measured from nothing: the first table is gone.
  await expect(page.locator('df-rule-table')).toHaveCount(0);
  const took = await page.evaluate(async () => {
    const from = performance.now();
    location.hash = '#/home';
    while (
      !document.querySelector('df-rule-table tbody tr, df-rule-table li')
    ) {
      await new Promise(requestAnimationFrame);
    }
    return performance.now() - from;
  });
  test.info().annotations.push({ type: 'ms', description: `${took}` });
  console.log(`large table: ${Math.round(took)} ms`);
  expect(took).toBeLessThan(1000);
});

test('no letter does anything but look', async ({ page }) => {
  test.setTimeout(120_000);
  await start(page, 'small');
  for (const address of [
    '/home',
    '/home?only=broken',
    '/home?table=card_vault',
    REASON,
  ]) {
    await open(page, address);
    // What the page sends by itself when it opens is over by then.
    await page.waitForTimeout(3000);
    const writes = writesOf(page);
    for (const key of 'abcdefghijklmnopqrstuvwxyz0123456789') {
      await page.evaluate(() =>
        (document.activeElement as HTMLElement | null)?.blur()
      );
      await page.keyboard.press(key);
    }
    expect(writes, address).toEqual([]);
  }
});

test('a reason is never filled in for anybody', async ({ page }) => {
  await start(page, 'small');
  await open(page, REASON);
  const field = page.getByTestId('reason-text');
  await expect(field).toHaveValue('');
  await expect(page.getByTestId('reason-yes')).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  await photograph(page, 'reason');
});

test('the line opens the rules at a table', async ({ page }) => {
  await start(page, 'small');
  await page.locator('df-line input, [role="combobox"]').first().click();
  await page.keyboard.type('card_vault');
  await page
    .getByRole('option', { name: /Who reads card_vault/ })
    .click({ timeout: 10_000 });
  await expect(page).toHaveURL(/table=card_vault/);
});

test.describe('an API that costs money for each use', () => {
  const NAME = 'e2e_u1_warehouse';
  let id = 0;
  let headers: Record<string, string> = {};

  test.beforeAll(async ({ request }) => {
    const login = await request.post('/api/v2/system/admin/session', {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    headers = {
      'X-DreamFactory-Session-Token': (await login.json()).session_token,
    };
    const made = await request.post('/api/v2/system/service', {
      headers,
      data: {
        resource: [
          {
            name: NAME,
            label: 'E2E warehouse',
            type: 'snowflake',
            is_active: true,
            config: {},
          },
        ],
      },
    });
    id = made.ok() ? (await made.json()).resource[0].id : 0;
  });

  test.afterAll(async ({ request }) => {
    if (id) await request.delete(`/api/v2/system/service/${id}`, { headers });
    await request.delete('/api/v2/system/admin/session', { headers });
  });

  test('reads nothing by itself, and shows rows after a yes to the cost', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const state = () =>
      request.get(`/api/v2/system/charged_rows/${id}`, { headers });
    test.skip(!id || !(await state()).ok(), 'no such API or no such switch');
    const reads: string[] = [];
    page.on('request', one => {
      if (one.url().includes(`/api/v2/${NAME}/`)) reads.push(one.url());
    });
    await start(page);
    await expect(page.locator('df-rule-table')).toContainText('E2E warehouse');
    await open(page, `/api-connections/api-types/database/${id}`);
    const press = page.getByTestId('charged-switch');
    await expect(press).toHaveAttribute('aria-disabled', 'true');
    await page.waitForTimeout(2500);
    expect(reads).toEqual([]);
    await photograph(page, 'hub-charged');
    await page.setViewportSize({ width: 1280, height: 900 });

    await press.click({ force: true });
    expect((await (await state()).json()).show_rows).toBe(false);
    await page.getByTestId('charged-known').locator('input').check();
    await press.click();
    await expect(page.getByTestId('charged-rows')).toContainText(
      'That can cost money'
    );
    expect((await (await state()).json()).show_rows).toBe(true);
    await press.click();
    await expect(page.getByTestId('charged-known')).toBeVisible();
    expect((await (await state()).json()).show_rows).toBe(false);
  });
});
