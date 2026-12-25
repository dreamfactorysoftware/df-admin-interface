import {
  APIRequestContext,
  Locator,
  Page,
  expect,
  test,
} from '@playwright/test';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  loginAsAdmin,
  waitForAppReady,
} from './fixtures/admin-login';
import { DfApi } from './fixtures/df-api';

/**
 * Home after the first API: the table of APIs, the goals with their steps, and
 * the meter in the top bar. "Later" puts a step away for one person, a "not
 * needed" mark takes it off for every admin, and the goals can be hidden in
 * this browser.
 *
 * One API of our own (prefix e2e_setup_) keeps steps open on any instance.
 * Both stored choices are emptied before every test and put back in afterAll.
 */
const APP = '/dreamfactory/dist/#';
const PREFIX = 'e2e_setup_';
const API = `${PREFIX}http`;
const API_LABEL = 'E2E setup service';
const CHOICES = 'ui_setup';
const LATER = 'ui_setup_later';

const meter = (page: Page) => page.getByTestId('setup-meter');
const goals = (page: Page) => page.getByTestId('home-goals');
const openSteps = (page: Page) => goals(page).locator('li[data-state="open"]');

test.describe('Goals on Home', () => {
  let ctx: APIRequestContext;
  let api: DfApi;
  let headers: Record<string, string>;
  let before: unknown;
  let laterBefore: unknown;
  let known = false;

  /** What this person put away is stored with the person, not the instance. */
  async function getLater(): Promise<unknown> {
    const answer = await ctx.get('/api/v2/user/custom', { headers });
    expect(answer.ok()).toBe(true);
    const rows: { name: string; value: unknown }[] =
      (await answer.json()).resource ?? [];
    return rows.find(row => row.name === LATER)?.value;
  }

  async function setLater(value: unknown): Promise<void> {
    const answer = await ctx.post('/api/v2/user/custom', {
      headers,
      data: { resource: [{ name: LATER, value }] },
    });
    expect(answer.ok()).toBe(true);
  }
  const NOTHING = { version: 1, steps: [] };

  test.beforeAll(async ({ playwright, baseURL }) => {
    ctx = await playwright.request.newContext({ baseURL });
    api = await DfApi.login(ctx);
    const session = await ctx.post('/api/v2/system/admin/session', {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    headers = {
      'X-DreamFactory-Session-Token': (await session.json()).session_token,
    };
    before = await api.getCustom(CHOICES);
    laterBefore = await getLater();
    known = true;
    await api.deleteByNamePrefix(PREFIX);
    await api.createServices([
      {
        name: API,
        label: API_LABEL,
        type: 'rws',
        is_active: true,
        config: { base_url: 'https://example.com' },
      },
    ]);
  });

  test.afterAll(async () => {
    if (known) {
      await api.setCustom(CHOICES, before);
      await setLater(laterBefore ?? NOTHING);
    }
    await api?.deleteByNamePrefix(PREFIX);
    await ctx?.dispose();
  });

  test.beforeEach(async ({ page }) => {
    await api.setCustom(CHOICES, undefined);
    await setLater(NOTHING);
    await loginAsAdmin(page);
    await waitForAppReady(page);
    await openHome(page);
  });

  async function openHome(page: Page): Promise<void> {
    await page.goto(`${APP}/home`);
    await expect(page.getByTestId('home-apis')).toBeVisible({
      timeout: 15_000,
    });
  }

  async function reload(page: Page): Promise<void> {
    await page.reload();
    await openHome(page);
  }

  async function openSheet(page: Page): Promise<Locator> {
    await meter(page).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByTestId('setup-list')).toBeVisible();
    return sheet;
  }

  /** The id of a step, and the goal it belongs to. */
  async function stepOf(row: Locator): Promise<string> {
    return (await row.getAttribute('data-testid'))!;
  }

  test('every value of an API links to where it is changed', async ({
    page,
  }) => {
    const row = page.getByTestId(`home-api-${API}`);
    await expect(row.getByRole('link', { name: API_LABEL })).toHaveAttribute(
      'href',
      /\/api-connections\/api-types\/network\/\d+$/
    );
    await expect(row.getByTestId(`home-who-${API}`)).toHaveText('Nobody');
    await expect(row.getByTestId(`home-who-${API}`)).toHaveAttribute(
      'href',
      /access=1/
    );
    await row.getByTestId(`home-limit-${API}`).click();
    await expect(page).toHaveURL(/\/api-security\/rate-limiting\/create\?/);
  });

  test('one step stands out, on Home and in the sheet, and opens its place', async ({
    page,
  }) => {
    const next = goals(page).getByTestId('next-step');
    await expect(next).toHaveCount(1);
    const target = (await next.getAttribute('href'))!;

    const sheet = await openSheet(page);
    const same = sheet.getByTestId('next-step');
    await expect(same).toHaveCount(1);
    await expect(same).toHaveAttribute('href', target);
    await same.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // A page may tidy its address once it has read it.
    await expect
      .poll(() => new URL(page.url()).hash.split('?')[0])
      .toBe(target.replace(/^[^#]*/, '').split('?')[0]);
  });

  test('Later puts a step away for this person until it is brought back', async ({
    page,
    browser,
  }) => {
    const id = await stepOf(openSteps(page).last());
    const step = goals(page).getByTestId(id);
    const steps = await goals(page).locator('li[data-state]').count();

    await step.getByRole('button').click();
    const stored = page.waitForResponse(
      r =>
        new URL(r.url()).pathname === '/api/v2/user/custom' &&
        r.request().method() === 'POST' &&
        (r.request().postData() ?? '').includes(LATER)
    );
    await page.getByRole('menuitem', { name: 'In a week' }).click();
    expect((await stored).ok()).toBe(true);
    await expect(step).toHaveCount(0);
    await expect(page.getByTestId('home-away')).toHaveText(/1 step/);
    expect(await api.getCustom(CHOICES), 'nobody else').toBeUndefined();

    // Another browser has nothing stored locally.
    const other = await browser.newContext();
    try {
      const page2 = await other.newPage();
      await loginAsAdmin(page2);
      await waitForAppReady(page2);
      await openHome(page2);
      await expect(page2.getByTestId('home-away')).toBeVisible();
      await expect(goals(page2).getByTestId(id)).toHaveCount(0);
    } finally {
      await other.close();
    }

    await page.getByTestId('home-away').click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: /^Bring back/ }).click();
    await expect(sheet.getByTestId('setup-away')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(step).toBeVisible();
    expect(await goals(page).locator('li[data-state]').count()).toBe(steps);
  });

  test('a "not needed" mark of the team is kept, and can be taken back', async ({
    page,
  }) => {
    const step = goals(page).getByTestId('step-sso');
    test.skip(
      (await step.getAttribute('data-state').catch(() => null)) !== 'open',
      'single sign-on is in place here'
    );
    await api.setCustom(CHOICES, { dismissed: ['sso'] });
    await reload(page);
    await expect(page.getByTestId('home-away')).toBeVisible();
    await expect(step).toHaveCount(0);

    await page.getByTestId('home-away').click();
    const away = page.getByRole('dialog').getByTestId('setup-away');
    await expect(away).toContainText('Not needed');
    const stored = page.waitForResponse(
      r =>
        new URL(r.url()).pathname === '/api/v2/system/custom' &&
        r.request().method() !== 'GET'
    );
    await away.getByRole('button', { name: /^Bring back/ }).click();
    expect((await stored).ok()).toBe(true);
    await page.keyboard.press('Escape');
    await expect(step).toHaveAttribute('data-state', 'open');
  });

  test('the goals can be hidden and shown again', async ({ page }) => {
    const sheet = await openSheet(page);
    await sheet.getByRole('button', { name: 'Hide goals' }).click();
    await expect(sheet).toHaveCount(0);

    const expectHidden = async () => {
      await expect(page.getByTestId('home-apis')).toBeVisible();
      await expect(goals(page)).toHaveCount(0);
      await expect(meter(page)).toHaveCount(0);
    };
    await expectHidden();
    await reload(page);
    await expectHidden();

    await page.locator('button.profile-icon').click();
    await page.getByRole('menuitem', { name: 'Show goals' }).click();
    await expect(goals(page)).toBeVisible();
    await expect(meter(page)).toHaveText(/\d+\/\d+/);
  });
});
