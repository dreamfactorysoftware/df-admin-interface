import {
  APIRequestContext,
  Locator,
  Page,
  expect,
  test,
} from '@playwright/test';
import { loginAsAdmin, waitForAppReady } from './fixtures/admin-login';
import { DfApi } from './fixtures/df-api';

/**
 * The setup track: Home leads with the next open step, "Later" passes over it
 * for now, "Not needed" takes it off the track for every admin, and the whole
 * track can be hidden in this browser.
 *
 * One API of our own (prefix e2e_setup_) keeps steps open on any instance. The
 * "not needed" choices are one shared record: every test starts without
 * choices, and the record is put back in afterAll.
 */
const APP = '/dreamfactory/dist/#';
const PREFIX = 'e2e_setup_';
const API = `${PREFIX}http`;
const API_LABEL = 'E2E setup service';
const CHOICES = 'ui_setup';

const headline = (page: Page) => page.getByTestId('home-headline');
const meter = (page: Page) => page.getByTestId('setup-meter');
const openSteps = (page: Page) =>
  page.getByTestId('setup-list').locator('> li[data-state="open"]');

test.describe('Setup track', () => {
  let ctx: APIRequestContext;
  let api: DfApi;
  let before: unknown;
  let known = false;

  test.beforeAll(async ({ playwright, baseURL }) => {
    ctx = await playwright.request.newContext({ baseURL });
    api = await DfApi.login(ctx);
    before = await api.getCustom(CHOICES);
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
    if (known) await api.setCustom(CHOICES, before);
    await api?.deleteByNamePrefix(PREFIX);
    await ctx?.dispose();
  });

  test.beforeEach(async ({ page }) => {
    await api.setCustom(CHOICES, undefined);
    await loginAsAdmin(page);
    await waitForAppReady(page);
    await openHome(page);
  });

  async function openHome(page: Page): Promise<void> {
    await page.goto(`${APP}/home`);
    await expect(
      page
        .getByTestId('patch-panel')
        .getByRole('link', { name: API_LABEL, exact: true })
    ).toBeVisible({ timeout: 15_000 });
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

  async function closeSheet(page: Page): Promise<void> {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }

  async function counts(page: Page): Promise<{ done: number; total: number }> {
    await expect(meter(page)).toHaveText(/\d+\/\d+/);
    const [done, total] = (await meter(page).innerText())
      .match(/(\d+)\/(\d+)/)!
      .slice(1)
      .map(Number);
    return { done, total };
  }

  /** Click, and wait until the choice is stored for everyone. */
  async function choose(page: Page, button: Locator): Promise<void> {
    const stored = page.waitForResponse(
      r =>
        new URL(r.url()).pathname === '/api/v2/system/custom' &&
        r.request().method() !== 'GET'
    );
    await button.click();
    expect((await stored).ok(), 'the choice must be stored').toBe(true);
  }

  test('Home leads with the first open step of the list', async ({ page }) => {
    const next = page.getByTestId('home-next');
    await expect(headline(page)).toHaveText(/\S/);
    const target = await next.getAttribute('href');

    await openSheet(page);
    await expect(openSteps(page).first().getByRole('link')).toHaveAttribute(
      'href',
      target!
    );
    await openSteps(page).first().getByRole('link').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).hash).toBe(target);
  });

  test('Later passes over a step without deciding about it', async ({
    page,
  }) => {
    await openSheet(page);
    const second = await openSteps(page)
      .nth(1)
      .getByRole('link')
      .getAttribute('href');
    await closeSheet(page);
    const first = await headline(page).innerText();
    const count = await counts(page);

    await page.getByRole('button', { name: 'Later', exact: true }).click();
    await expect(headline(page)).not.toHaveText(first);
    await expect(page.getByTestId('home-next')).toHaveAttribute(
      'href',
      second!
    );
    expect(await counts(page), 'the step still counts').toEqual(count);
    expect(await api.getCustom(CHOICES), 'nothing is stored').toBeUndefined();

    await reload(page);
    await expect(headline(page)).toHaveText(first);
  });

  test('a step marked not needed leaves the track, and comes back when it is needed after all', async ({
    page,
    browser,
  }) => {
    const first = await headline(page).innerText();
    const count = await counts(page);

    await openSheet(page);
    const id = (await openSteps(page).first().getAttribute('data-testid'))!;
    const step = page.getByTestId(id);
    const second = await openSteps(page)
      .nth(1)
      .getByRole('link')
      .getAttribute('href');
    await step.hover();
    await choose(page, step.getByRole('button', { name: /^Not needed/ }));
    await expect(step).toHaveAttribute('data-state', 'idle');
    await expect(step.getByRole('link')).toContainText('Marked not needed');
    await closeSheet(page);

    const without = { done: count.done, total: count.total - 1 };
    await expect(headline(page)).not.toHaveText(first);
    await expect(page.getByTestId('home-next')).toHaveAttribute(
      'href',
      second!
    );
    expect(await counts(page)).toEqual(without);

    // Another browser has nothing stored locally, so this is the shared record.
    const other = await browser.newContext();
    try {
      const page2 = await other.newPage();
      await loginAsAdmin(page2);
      await waitForAppReady(page2);
      await openHome(page2);
      await expect(meter(page2)).toHaveText(
        new RegExp(`${without.done}/${without.total}`)
      );
      await expect(headline(page2)).not.toHaveText(first);
    } finally {
      await other.close();
    }

    await reload(page);
    await openSheet(page);
    await expect(step).toHaveAttribute('data-state', 'idle');
    await step.hover();
    await choose(page, step.getByRole('button', { name: /^Needed after all/ }));
    await expect(step).toHaveAttribute('data-state', 'open');
    await closeSheet(page);
    await expect(headline(page)).toHaveText(first);
    expect(await counts(page)).toEqual(count);
  });

  test('a port of one API can be not needed on its own', async ({ page }) => {
    const port = page
      .getByTestId('patch-panel')
      .locator(`[data-testid$="-${API}"][data-state="open"]`)
      .first();
    const id = (await port.getAttribute('data-testid'))!;
    const cell = page.getByTestId(id);
    const item = (name: string) =>
      page.getByRole('menu').getByRole('menuitem', { name, exact: true });

    await cell.click();
    await choose(page, item('Not needed'));
    await expect(cell).toHaveAttribute('data-state', 'idle');
    await expect(cell).toHaveAccessibleName(/marked not needed$/);
    const kind = id.split('-')[1];
    expect(await api.getCustom(CHOICES), 'only this port').toEqual({
      dismissed: [`${kind}:${API}`],
    });

    await reload(page);
    await expect(cell).toHaveAttribute('data-state', 'idle');
    await cell.click();
    await choose(page, item('Needed after all'));
    await expect(cell).toHaveAttribute('data-state', 'open');
  });

  test('the track can be hidden and shown again', async ({ page }) => {
    const first = await headline(page).innerText();
    const count = await counts(page);
    const dots = page.locator('mat-sidenav').getByRole('img', {
      name: 'To do',
    });
    await expect(dots.first()).toBeVisible();

    const sheet = await openSheet(page);
    await sheet.getByRole('button', { name: 'Hide setup' }).click();
    await expect(sheet).toHaveCount(0);

    const expectHidden = async () => {
      await expect(headline(page)).toHaveText('APIs');
      await expect(meter(page)).toHaveCount(0);
      await expect(page.getByTestId('home-next')).toHaveCount(0);
      await expect(dots).toHaveCount(0);
    };
    await expectHidden();
    await reload(page);
    await expectHidden();

    await page.locator('button.profile-icon').click();
    await page.getByRole('menuitem', { name: 'Show setup' }).click();
    await expect(headline(page)).toHaveText(first);
    expect(await counts(page)).toEqual(count);
    await expect(dots.first()).toBeVisible();
  });
});
