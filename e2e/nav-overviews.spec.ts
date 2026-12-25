import { readFileSync } from 'node:fs';
import { Locator, Page, expect, test } from '@playwright/test';
import { loginAsAdmin, waitForAppReady } from './fixtures/admin-login';

/**
 * The overview pages of the side navigation. An overview is a list of its
 * pages. Home has its own tests in setup-track.spec.ts. Nothing is saved.
 */
const APP = '/dreamfactory/dist/#';

/** Page title, and pages its list must lead to. */
const OVERVIEWS: { path: string; title: string; pages: [string, string][] }[] =
  [
    {
      path: '/api-connections',
      title: 'APIs',
      pages: [
        ['All APIs', '/api-connections/api-types'],
        ['API docs', '/api-connections/api-docs'],
        ['Data explorer', '/api-connections/data-explorer'],
        ['Schema', '/admin-settings/schema'],
        ['Files', '/admin-settings/files'],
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
      title: 'Protection',
      pages: [
        ['Data masking', '/api-security/data-masking'],
        ['Compliance', '/api-security/compliance'],
        ['Rate limits', '/api-security/rate-limiting'],
        ['Schema contracts', '/admin-settings/schema-contracts'],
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
      title: 'Access',
      pages: [
        ['Keys', '/api-connections/api-keys'],
        ['Roles', '/api-connections/role-based-access'],
        ['Users', '/admin-settings/users'],
        ['Admins', '/admin-settings/admins'],
        ['Single sign-on', '/api-security/authentication'],
        ['CORS', '/system-settings/config/cors'],
      ],
    },
    {
      path: '/ai',
      title: 'AI',
      pages: [
        ['Connections', '/ai/connections'],
        ['MCP servers', '/ai/mcp'],
        ['Conversations', '/ai/chat'],
        ['AI usage', '/ai/usage'],
      ],
    },
  ];

const heading = (page: Page, title: string) =>
  page.getByRole('heading', { level: 1, name: title, exact: true });

/** A page's row in an overview, by the name the row has. */
const sectionRow = (page: Page, name: string) =>
  page.locator('mat-sidenav-content').getByRole('link', { name, exact: true });

const hashOf = (route: string) => new RegExp(`#${route}$`);

test.describe('the overview pages', () => {
  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
    await waitForAppReady(page);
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

  test('every page is in the sidebar once, in the section it belongs to', async ({
    page,
  }) => {
    await page.goto(`${APP}/admin-settings`);
    const nav = page.locator('mat-sidenav');
    const access = page.getByTestId('nav-api-connections-api-keys');
    await expect(access).toBeVisible();
    await expect(access).toHaveAttribute(
      'href',
      /#\/api-connections\/api-keys$/
    );
    await expect(
      page.getByTestId('nav-system-settings-config-cors')
    ).toBeVisible();

    const hrefs = await nav
      .locator('a[data-testid^="nav-"]')
      .evaluateAll(links => links.map(a => a.getAttribute('href')));
    expect(hrefs.length).toBeGreaterThan(20);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(hrefs.filter(h => h?.endsWith('/admin-settings/logs'))).toHaveLength(
      1
    );
  });

  test('search finds a page by another name and opens it with Enter', async ({
    page,
  }) => {
    await page.goto(`${APP}/home`);
    await expect(page.getByTestId('nav-group-ai')).toBeVisible();
    for (const [text, label, route] of [
      ['keys', 'Keys', '/api-connections/api-keys'],
      ['throttle', 'Rate limits', '/api-security/rate-limiting'],
      ['swagger', 'API docs', '/api-connections/api-docs'],
    ]) {
      await page.keyboard.press('Control+k');
      await page.locator('.palette-search__input').fill(text);
      await expect(
        page.locator('.palette-option.active .palette-option__label')
      ).toHaveText(label);
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(hashOf(route));
      await expect(page.locator('df-command-palette')).toHaveCount(0);
    }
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
