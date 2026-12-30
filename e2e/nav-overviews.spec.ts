import { readFileSync } from 'node:fs';
import { Locator, Page, expect, test } from '@playwright/test';
import { loginAsAdmin, waitForAppReady } from './fixtures/admin-login';

import { NavPage } from './fixtures/nav';
import { mockNotEmpty } from './fixtures/rules-mock';

/**
 * Everything: each page once, by what it is for and by its usual name. The
 * addresses of the overview pages of earlier versions lead there, to their
 * group. Nothing is saved.
 */
const APP = '/dreamfactory/dist/#';

/** Old address, the group it stands for, and pages of that group. */
const OVERVIEWS: { path: string; group: string; pages: string[] }[] = [
  {
    path: '/api-connections',
    group: 'data',
    pages: [
      '/api-connections/api-types',
      '/api-connections/api-docs',
      '/api-connections/data-explorer',
      '/api-security/data-masking',
      '/admin-settings/schema',
      '/admin-settings/files',
    ],
  },
  {
    path: '/api-security',
    group: 'limits',
    pages: ['/api-security/rate-limiting', '/system-settings/config/cors'],
  },
  {
    path: '/system-settings',
    group: 'server',
    pages: [
      '/system-settings/config/system-info',
      '/system-settings/config/cache',
    ],
  },
  {
    path: '/admin-settings',
    group: 'callers',
    pages: [
      '/api-connections/api-keys',
      '/api-connections/role-based-access',
      '/admin-settings/users',
      '/admin-settings/admins',
      '/api-security/authentication',
    ],
  },
  { path: '/ai', group: 'callers', pages: ['/ai/mcp'] },
];

const heading = (page: Page, title: string) =>
  page.getByRole('heading', { level: 1, name: title, exact: true });

/** A page's row in a list, by the name the row has. */
const sectionRow = (page: Page, name: string) =>
  page.getByTestId('shell-content').getByRole('link', { name, exact: true });

const hashOf = (route: string) => new RegExp(`#${route}$`);

test.describe('Everything', () => {
  test.beforeEach(async ({ page }) => {
    await mockNotEmpty(page);
    await loginAsAdmin(page);
    await waitForAppReady(page);
  });

  test('an old overview address opens Everything at its group', async ({
    page,
  }) => {
    const nav = new NavPage(page);
    for (const { path, group, pages } of OVERVIEWS) {
      await page.goto(`${APP}${path}`);
      await expect(heading(page, 'Everything')).toBeVisible();
      await expect(page).toHaveURL(hashOf(path));
      const section = page.locator(`section[aria-labelledby="group-${group}"]`);
      await expect(section.locator('h2')).toBeFocused();
      for (const one of pages) {
        await expect(
          section.locator(nav.link(one)),
          `${path}: ${one}`
        ).toBeVisible();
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

    await page.goto(`${APP}/everything`);
    await clickRowEnd(new NavPage(page).link('/api-connections/api-types'));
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

  test('every page is there once', async ({ page }) => {
    await page.goto(`${APP}/everything`);
    await expect(heading(page, 'Everything')).toBeVisible();
    const hrefs = await page
      .locator('main a[data-testid^="nav-"]')
      .evaluateAll(links => links.map(a => a.getAttribute('href')));
    expect(hrefs.length).toBeGreaterThan(20);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  test('search finds a page by another name and opens it with Enter', async ({
    page,
  }) => {
    await page.goto(`${APP}/home`);
    for (const [text, label, route] of [
      ['keys', 'Keys', '/api-connections/api-keys'],
      ['throttle', 'Rate limits', '/api-security/rate-limiting'],
      ['swagger', 'API docs', '/api-connections/api-docs'],
    ]) {
      await page.keyboard.press('Control+k');
      await page.getByTestId('line').fill(text);
      await expect(
        page.locator('.palette-option.active .palette-option__label')
      ).toHaveText(label);
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(hashOf(route));
      await expect(page.locator('.palette-option')).toHaveCount(0);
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
