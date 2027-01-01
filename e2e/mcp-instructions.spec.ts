import { APIRequestContext, Page, expect, test } from '@playwright/test';
import { loginAsAdmin, waitForAppReady } from './fixtures/admin-login';
import { DfApi } from './fixtures/df-api';
import { instructionsFor } from './fixtures/mcp-client';
import {
  McpFixtures,
  createMcpFixtures,
  destroyMcpFixtures,
} from './fixtures/mcp-fixtures';

/**
 * The Instructions tab of an MCP server: what stands there after a save is, to
 * the letter, what a client gets that connects. Runs on servers of its own.
 */
const PREFIX = 'e2e_fxtold_';
const OWN = 'Amounts are in euros.\n\n  "Paid" means <settled> & booked.';

let apiCtx: APIRequestContext;
let api: DfApi;
let fx: McpFixtures;

test.beforeAll(async ({ playwright }, testInfo) => {
  const { baseURL } = testInfo.project.use;
  apiCtx = await playwright.request.newContext({ baseURL });
  api = await DfApi.login(apiCtx);
  fx = await createMcpFixtures(api, PREFIX);
});

test.afterAll(async () => {
  if (api) await destroyMcpFixtures(api, PREFIX);
  await apiCtx?.dispose();
});

async function openTab(page: Page, id: number): Promise<void> {
  await page.goto(`/dreamfactory/dist/#/ai/mcp/${id}`);
  await page.getByTestId('mcp-tab-instructions').click({ timeout: 15_000 });
  await expect(page.getByTestId('mcp-told-guide')).toBeVisible();
}

async function save(page: Page, id: number): Promise<void> {
  const put = page.waitForResponse(
    r =>
      r.url().includes(`/api/v2/system/service/${id}`) &&
      r.request().method() === 'PUT'
  );
  await page.getByTestId('mcp-save').click();
  expect((await put).ok()).toBe(true);
  await expect(page.getByTestId('mcp-dirty-bar')).toHaveCount(0);
}

/** The parts on the page in their order, as far as they are sent. */
async function onScreen(page: Page): Promise<string> {
  const text = async (id: string) =>
    (await page.getByTestId(id).allTextContents()).join('');
  const notice = page.getByTestId('mcp-told-notice');
  const sent = await page.getByTestId('mcp-told-edit').isVisible();
  const guide = page.getByTestId('mcp-told-guide').locator('pre');
  return [
    await text('mcp-told-facts'),
    (await notice.getByRole('checkbox').isChecked())
      ? (await notice.innerText()).trim()
      : '',
    await page.getByTestId('mcp-told-own').inputValue(),
    sent ? (await guide.allTextContents()).join('') : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(90_000);
  await loginAsAdmin(page);
  await waitForAppReady(page);
});

for (const kind of ['mcp', 'system_mcp'] as const) {
  test(`${kind}: a client is told what the page shows`, async ({ page }) => {
    const [id, name] = kind === 'mcp' ? [fx.mcpId, fx.mcp] : [fx.sysId, fx.sys];
    await openTab(page, id);
    const notice = page.getByTestId('mcp-told-notice').getByRole('checkbox');

    await page.getByTestId('mcp-told-own').fill(OWN);
    await notice.check();
    await save(page, id);
    await page.reload();
    await openTab(page, id);
    await expect(page.getByTestId('mcp-told-own')).toHaveValue(OWN);
    await expect(notice).toBeChecked();
    const told = await instructionsFor(apiCtx, name);
    expect(told).toContain(OWN);
    expect(told).toBe(await onScreen(page));

    // The same with a copy in place of DreamFactory's text.
    await page.getByTestId('mcp-told-edit').click();
    await expect(page.getByTestId('mcp-told-left-out')).toBeVisible();
    await save(page, id);
    const copied = await instructionsFor(apiCtx, name);
    expect(copied).toBe(told);
    expect(copied).toBe(await onScreen(page));
  });
}
