import { readFileSync } from 'node:fs';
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
 * Home and the overview pages of the side navigation. Home leads with the next
 * open step, then shows a patch panel: one row per API, one port per thing
 * that protects or serves it. An overview is a list of its pages.
 *
 * One API of our own (prefix e2e_nav_) makes sure the panel has a row on any
 * instance; it is deleted in afterAll. Nothing is saved through the UI.
 */
const APP = '/dreamfactory/dist/#';
const PREFIX = 'e2e_nav_';
const API = `${PREFIX}db`;
const API_LABEL = 'E2E nav database';
const PORTS = ['call', 'role', 'key', 'limit', 'mask', 'mcp'];

/** Page title, and pages its list must lead to. */
const OVERVIEWS: { path: string; title: string; pages: [string, string][] }[] =
  [
    {
      path: '/api-connections',
      title: 'APIs',
      pages: [
        ['All APIs', '/api-connections/api-types'],
        ['Roles', '/api-connections/role-based-access'],
        ['API keys', '/api-connections/api-keys'],
        ['API docs', '/api-connections/api-docs'],
      ],
    },
    {
      path: '/api-connections/api-types',
      title: 'All APIs',
      pages: [
        ['Database', '/api-connections/api-types/database'],
        ['Network', '/api-connections/api-types/network'],
        ['File', '/api-connections/api-types/file'],
        ['Scripting', '/api-connections/api-types/scripting'],
      ],
    },
    {
      path: '/api-security',
      title: 'Security',
      pages: [
        ['Single sign-on', '/api-security/authentication'],
        ['Rate limiting', '/api-security/rate-limiting'],
        ['Roles', '/api-connections/role-based-access'],
        ['API keys', '/api-connections/api-keys'],
      ],
    },
    {
      path: '/system-settings',
      title: 'System',
      pages: [
        ['System info', '/system-settings/config/system-info'],
        ['Cache', '/system-settings/config/cache'],
        ['Scheduler', '/system-settings/scheduler'],
        ['Logs', '/admin-settings/logs'],
      ],
    },
    {
      path: '/admin-settings',
      title: 'Admin',
      pages: [
        ['Admins', '/admin-settings/admins'],
        ['Users', '/admin-settings/users'],
        ['Schema', '/admin-settings/schema'],
        ['Files', '/admin-settings/files'],
      ],
    },
    {
      path: '/ai',
      title: 'AI',
      pages: [
        ['Connections', '/ai/connections'],
        ['MCP servers', '/ai/mcp'],
        ['Conversations', '/ai/chat'],
        ['Usage', '/ai/usage'],
      ],
    },
  ];

const heading = (page: Page, title: string) =>
  page.getByRole('heading', { level: 1, name: title, exact: true });

/** A page's row in an overview, by the name the row has. */
const sectionRow = (page: Page, name: string) =>
  page.locator('mat-sidenav-content').getByRole('link', { name, exact: true });

const hashOf = (route: string) => new RegExp(`#${route}$`);

test.describe('Home and the overview pages', () => {
  let ctx: APIRequestContext;
  let api: DfApi;
  let apiId = 0;

  test.beforeAll(async ({ playwright, baseURL }) => {
    ctx = await playwright.request.newContext({ baseURL });
    api = await DfApi.login(ctx);
    await api.deleteByNamePrefix(PREFIX);
    [apiId] = await api.createServices([
      {
        name: API,
        label: API_LABEL,
        type: 'sqlite',
        is_active: true,
        config: { database: `${API}.sqlite` },
      },
    ]);
  });

  test.afterAll(async () => {
    await api?.deleteByNamePrefix(PREFIX);
    await ctx?.dispose();
  });

  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
    await waitForAppReady(page);
  });

  async function openHome(page: Page): Promise<Locator> {
    await page.goto(`${APP}/home`);
    const panel = page.getByTestId('patch-panel');
    await expect(
      panel.getByRole('link', { name: API_LABEL }).first()
    ).toBeVisible({
      timeout: 15_000,
    });
    return panel;
  }

  test('Home leads with the next step, and its button opens that step', async ({
    page,
  }) => {
    await openHome(page);
    // A new database has no rate limit or role yet, so a step is open.
    const headline = page.getByTestId('home-headline');
    await expect(headline).toHaveText(/\S/);
    const next = page.getByTestId('home-next');
    const target = await next.getAttribute('href');
    expect(target).toMatch(/^#\/[a-z-]+/);

    // "Later" goes on to another step without leaving Home.
    const first = (await headline.innerText()).trim();
    await page.getByRole('button', { name: 'Later', exact: true }).click();
    await expect(headline).not.toHaveText(first);
    await expect(page).toHaveURL(hashOf('/home'));

    await page.reload();
    await expect(headline).toHaveText(first);
    await next.click();
    await expect
      .poll(() => new URL(page.url()).hash, { timeout: 15_000 })
      .toBe(target);
  });

  test('the patch panel links every API and names the state of each port', async ({
    page,
  }) => {
    const panel = await openHome(page);
    await expect(
      panel.getByRole('link', { name: API_LABEL, exact: true })
    ).toHaveAttribute('href', `#/api-connections/api-types/database/${apiId}`);

    for (const port of PORTS) {
      const cell = panel.getByTestId(`port-${port}-${API}`);
      await expect(cell, port).toHaveAttribute(
        'aria-label',
        new RegExp(`^${API_LABEL}, .+: .+`)
      );
      // In place is a link, to do a button with choices, the rest is neither.
      const state = await cell.getAttribute('data-state');
      const tag = await cell.evaluate(el => el.tagName);
      expect([state, tag], port).toEqual(
        state === 'ok'
          ? ['ok', 'A']
          : state === 'open'
            ? ['open', 'BUTTON']
            : ['idle', expect.stringMatching(/SPAN|BUTTON/)]
      );
      if (state === 'ok') {
        await expect(cell, port).toHaveAttribute('href', /^#\/[a-z-]+/);
      }
    }
    // Nobody has called an API that was made a moment ago.
    await expect(panel.getByTestId(`port-call-${API}`)).not.toHaveAttribute(
      'data-state',
      'ok'
    );
  });

  test('an open port offers its action, for that API', async ({ page }) => {
    const panel = await openHome(page);
    const open = PORTS.map(p => panel.getByTestId(`port-${p}-${API}`));
    let port: Locator | undefined;
    for (const cell of open) {
      if ((await cell.getAttribute('data-state')) === 'open') {
        port = cell;
        break;
      }
    }
    expect(port, 'a new API has at least one open port').toBeDefined();

    await port!.click();
    const menu = page.getByRole('menu');
    await expect(
      menu.getByRole('menuitem', { name: 'Not needed', exact: true })
    ).toBeVisible();
    const action = menu.getByRole('menuitem').first();
    const target = await action.getAttribute('href');
    expect(target).toMatch(/^#\/[a-z-]+/);
    await action.click();
    await expect
      .poll(() => new URL(page.url()).hash, { timeout: 15_000 })
      .toBe(target);
  });

  test('the instance ports are on Home', async ({ page }) => {
    await openHome(page);
    for (const port of ['ai', 'admin', 'sso', 'script', 'task']) {
      await expect(page.getByTestId(`port-${port}`), port).toHaveAttribute(
        'data-state',
        /^(ok|open|idle|locked)$/
      );
    }
  });

  test('the setup meter opens the list of steps from any page', async ({
    page,
  }) => {
    await page.goto(`${APP}/system-settings`);
    const meter = page.getByTestId('setup-meter');
    await expect(meter).toHaveText(/\d+\/\d+/, { timeout: 15_000 });
    const [done, total] = (await meter.innerText())
      .match(/(\d+)\/(\d+)/)!
      .slice(1)
      .map(Number);
    await expect(meter).toHaveAccessibleName(`${done} of ${total} set up`);

    await meter.click();
    const sheet = page.getByRole('dialog');
    await expect(
      sheet.getByRole('heading', { name: `${done} of ${total} set up` })
    ).toBeVisible();
    // The lights in the list add up to the number on the meter.
    const steps = sheet.getByTestId('setup-list').locator('> li');
    await expect(
      sheet.getByTestId('setup-list').locator('> li[data-state="ok"]')
    ).toHaveCount(done);
    expect(await steps.count()).toBeGreaterThanOrEqual(total);

    await sheet.getByTestId('setup-role').getByRole('link').click();
    await expect(sheet).toHaveCount(0);
    await expect(page).toHaveURL(/#\/api-connections\/role-based-access/);
  });

  test('parent nav entries route to overview pages without redirecting to first child', async ({
    page,
  }) => {
    for (const { path, title, pages } of OVERVIEWS) {
      await page.goto(`${APP}${path}`);
      await expect(heading(page, title)).toBeVisible();
      await expect(page).toHaveURL(hashOf(path));
      for (const [name, route] of pages) {
        await expect(
          sectionRow(page, name),
          `${path}: ${name}`
        ).toHaveAttribute('href', `#${route}`);
      }
    }
  });

  test('a row navigates on the first click, not only on its text', async ({
    page,
  }) => {
    // The empty right end of the row, far from the name.
    const clickRowEnd = async (row: Locator) => {
      await expect(row).toBeVisible();
      const box = (await row.boundingBox())!;
      await row.click({ position: { x: box.width - 12, y: box.height / 2 } });
    };

    await page.goto(`${APP}/api-connections`);
    await clickRowEnd(sectionRow(page, 'All APIs'));
    await expect(page).toHaveURL(hashOf('/api-connections/api-types'));

    await clickRowEnd(sectionRow(page, 'Database'));
    await expect(page).toHaveURL(hashOf('/api-connections/api-types/database'));
  });

  test('the file row opens the file service category on the first click', async ({
    page,
  }) => {
    await page.goto(`${APP}/api-connections/api-types`);
    await sectionRow(page, 'File').click();
    await expect(page).toHaveURL(hashOf('/api-connections/api-types/file'));
  });

  test('overview rows are links and support new-tab navigation', async ({
    page,
    context,
  }) => {
    await page.goto(`${APP}/api-connections/api-types`);

    const row = sectionRow(page, 'Database');
    await expect(row).toHaveAttribute(
      'href',
      /#\/api-connections\/api-types\/database$/
    );

    const popupPromise = context.waitForEvent('page');
    await row.click({ button: 'middle' });
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    await expect(popup).toHaveURL(/#\/api-connections\/api-types\/database$/);
    await popup.close();
  });

  test('security and system aliases link to the existing implementation pages', async ({
    page,
  }) => {
    await page.goto(`${APP}/api-security`);
    await page.getByTestId('nav-group-api-security').click();

    await expect(
      page.getByTestId('nav-api-security-role-based-access')
    ).toHaveAttribute('href', /#\/api-connections\/role-based-access$/);
    await expect(page.getByTestId('nav-api-security-api-keys')).toHaveAttribute(
      'href',
      /#\/api-connections\/api-keys$/
    );

    await page.goto(`${APP}/system-settings`);
    await page.getByTestId('nav-group-system-settings').click();

    await expect(
      page.getByTestId('nav-system-settings-file-logs')
    ).toHaveAttribute('href', /#\/admin-settings\/logs$/);
    await expect(
      page.getByTestId('nav-system-settings-config-config-package')
    ).toHaveAttribute('href', /#\/system-settings\/config\/config-package$/);
  });

  test('config package screen exports portable JSON', async ({ page }) => {
    await page.goto(`${APP}/system-settings/config/config-package`);
    await expect(heading(page, 'Config import / export')).toBeVisible();

    const download = page.waitForEvent('download');
    await page.getByTestId('config-export').click();
    const file = await (await download).path();
    expect(JSON.parse(readFileSync(file, 'utf8')).format).toBe(
      'dreamfactory.config/v1'
    );

    // The page shows the same content, without a download.
    await page.getByRole('button', { name: 'File content' }).click();
    await expect(page.locator('pre.df-code')).toContainText(
      /"format": "dreamfactory\.config\/v1"/
    );
  });
});
