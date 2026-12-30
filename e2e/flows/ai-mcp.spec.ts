import { test, expect } from './support/test';
import { loginAsRoot, waitForShell } from './support/login';
import { uniqueName } from './support/names';
import { SERVICE_ENDPOINT, SERVICE_LISTS } from './support/services';
import { expectNoWrite, openRoute, routeOf } from './support/system';
import { expectRealText, expectSnackbar } from './support/ui';

/**
 * MCP servers (`/ai/mcp`): create with validation and service search, the
 * Settings round trip, deactivate, typed delete. Names use the kind `mcpsrv`
 * because older specs delete every `e2e_mcp_*` service.
 */
test.describe.configure({ timeout: 900_000 });

const LIST = SERVICE_LISTS.mcp;

// The editor asks for the live tool list; no MCP daemon runs on the gate stack.
test.beforeEach(({ watch }) => {
  watch.allowHttp({
    status: [400, 401, 403, 404, 405, 500, 502, 503, 504],
    url: /^\/(mcp\/[a-z0-9_-]+|api\/v2\/[a-z0-9_-]+\/rpc|_internal\/ai\/mcp-)/,
    reason: 'no MCP daemon runs on the gate stack',
    optional: true,
  });
  // The create page asks each picked database for its tables.
  watch.allowHttp({
    status: [500, 502, 503],
    method: 'GET',
    url: /^\/api\/v2\/gate_[a-z0-9_]+\/_(table|schema)\b/,
    reason: 'the gate databases point at nothing',
    optional: true,
  });
});

test('MCP server: create with a service found by search, edit in Settings, deactivate, delete', async ({
  page,
  api,
  watch,
}) => {
  const name = uniqueName('mcpsrv');
  const label = `Flow MCP ${name}`;
  const description = 'Flow suite: MCP server over one database';
  // Far down the list of 57 databases the create page offers.
  const exposed = 'gate_trino_01';

  await loginAsRoot(page);

  await test.step('open the create page from the list', async () => {
    await openRoute(page, LIST);
    await page.waitForURL(u => routeOf(u) === '/agents');
    await page.getByTestId('agents-connect').click();
    await page.waitForURL(u => routeOf(u) === `${LIST}/create`);
    await expect(page.getByTestId('mcp-create-page')).toBeVisible({
      timeout: 30_000,
    });
  });

  const nameInput = page.getByTestId('mcp-create-name');
  const submit = page.getByTestId('mcp-create-submit');

  await test.step('validation: no name, then a name that is taken', async () => {
    await submit.click();
    await expect(page.getByTestId('mcp-create-page')).toContainText(
      'Enter a name'
    );
    await expect(nameInput).toBeFocused();
    await nameInput.fill('gate_mcp_01');
    await expect(page.getByTestId('mcp-create-page')).toContainText(
      'A service named gate_mcp_01 already exists'
    );
    await submit.click();
    await expect(nameInput).toBeFocused();
    expect(routeOf(new URL(page.url()))).toBe(`${LIST}/create`);
    expect(watch.writesTo(/\/api\/v2\/system\/service/)).toEqual([]);
  });

  await test.step('name, label, description; the URL preview follows the name', async () => {
    await nameInput.fill(name);
    await expect(page.getByTestId('mcp-create-url-preview')).toContainText(
      `/mcp/${name}`
    );
    await page
      .getByTestId('mcp-create-advanced')
      .getByRole('button', { name: 'Advanced' })
      .click();
    await page.locator('#mcp-create-label-input').fill(label);
    await page.locator('#mcp-create-desc-input').fill(description);
    await expect(submit).toBeEnabled();
  });

  await test.step('choose services: the search finds a database far down the list', async () => {
    const search = page.getByTestId('mcp-create-search');
    await search.fill('zz-no-such-service');
    await expect(page.getByTestId('mcp-create-page')).toContainText(
      "No service matches 'zz-no-such-service'."
    );
    await search.fill('trino');
    const row = page.getByTestId(`mcp-create-svc-${exposed}`);
    await expect(row).toBeVisible();
    // The search narrowed the list: seeded MySQL services are gone from it.
    await expect(page.getByTestId('mcp-create-svc-gate_mysql_01')).toHaveCount(
      0
    );
    await row.click();
    await search.fill('');
    // A new role would outlive the server.
    await page
      .getByTestId('mcp-create-new-role')
      .getByRole('checkbox')
      .uncheck();
    const consequence = page.getByTestId('mcp-create-consequence');
    await expect(consequence).toContainText(/Agents will get \d+ tools/);
    expectRealText(await consequence.innerText(), 'create consequence line');
    await expect(
      page.getByTestId('mcp-create-access-ro').getByRole('button')
    ).toHaveAttribute('aria-pressed', 'true');
  });

  let id = 0;
  await test.step('create: lands on the Connect tab of the new server', async () => {
    api.track('service', name);
    const posted = page.waitForResponse(
      r =>
        r.request().method() === 'POST' &&
        new URL(r.url()).pathname.startsWith(SERVICE_ENDPOINT)
    );
    await submit.click();
    const res = await posted;
    expect(
      res.ok(),
      `POST system/service -> HTTP ${res.status()}: ${(await res.text()).slice(0, 300)}`
    ).toBe(true);
    // The UI always sends the picked services; the stored config may not
    // keep them on a backend without the MCP exposure package.
    expect(
      res.request().postDataJSON().resource[0].config.exposed_services
    ).toEqual([exposed]);
    id = (await res.json()).resource[0].id;
    await page.waitForURL(
      u => routeOf(u) === `${LIST}/${id}` && u.hash.includes('created=1')
    );
    await expect(page.getByTestId('mcp-connect-tab')).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByTestId('mcp-endpoint-url').first()).toContainText(
      `/mcp/${name}`
    );
  });

  await test.step('the API record carries what was entered', async () => {
    const rec = await api.get('service', id);
    expect(rec).toMatchObject({
      name,
      label,
      description,
      type: 'mcp',
      is_active: true,
    });
  });

  const dirtyBar = page.getByTestId('mcp-dirty-bar');
  const setLabel = page.getByTestId('mcp-set-label');
  const setDescription = page.getByTestId('mcp-set-description');
  const editedLabel = `${label} edited`;
  const isUpdate = (r: { url(): string; request(): any }) =>
    ['PUT', 'PATCH'].includes(r.request().method()) &&
    new URL(r.url()).pathname.startsWith(`${SERVICE_ENDPOINT}/${id}`);

  await test.step('Settings: the saved values are shown; an edit raises the save bar', async () => {
    await page.getByTestId('mcp-tab-settings').click();
    await expect(page.getByTestId('mcp-settings-tab')).toBeVisible();
    await expect(page.getByTestId('mcp-set-name')).toHaveValue(name);
    await expect(setLabel).toHaveValue(label);
    await expect(setDescription).toHaveValue(description);
    await expect(dirtyBar).toHaveCount(0);
    await setLabel.fill('thrown away');
    await expect(dirtyBar).toBeVisible();
  });

  await test.step('Discard restores the saved values and sends nothing', async () => {
    const mark = watch.writes.length;
    await page.getByTestId('mcp-discard').click();
    await expect(dirtyBar).toHaveCount(0);
    await expect(setLabel).toHaveValue(label);
    await expectNoWrite(
      page,
      watch,
      mark,
      /\/api\/v2\/system\/service/,
      'Discard'
    );
  });

  await test.step('Save: label and description are stored and survive a reload', async () => {
    await setLabel.fill(editedLabel);
    await setDescription.fill(`${description} (edited)`);
    const saved = page.waitForResponse(isUpdate);
    await page.getByTestId('mcp-save').click();
    expect((await saved).ok()).toBe(true);
    await expect(dirtyBar).toHaveCount(0);

    await page.reload();
    await waitForShell(page);
    await page.getByTestId('mcp-tab-settings').click();
    await expect(setLabel).toHaveValue(editedLabel);
    await expect(setDescription).toHaveValue(`${description} (edited)`);
    const rec = await api.get('service', id);
    expect(rec.label).toBe(editedLabel);
    expect(rec.description).toBe(`${description} (edited)`);
    expect(rec.name).toBe(name);
  });

  await test.step('deactivate: the page warns, the API agrees', async () => {
    await page.getByTestId('mcp-set-active').getByRole('checkbox').click();
    await expect(page.getByTestId('mcp-settings-tab')).toContainText(
      'It stops when you save'
    );
    const saved = page.waitForResponse(isUpdate);
    await page.getByTestId('mcp-save').click();
    expect((await saved).ok()).toBe(true);
    await expect(dirtyBar).toHaveCount(0);
    expect((await api.get('service', id)).is_active).toBe(false);
  });

  await test.step('delete: a wrong name in the confirmation deletes nothing', async () => {
    await page.getByTestId('mcp-delete-server').click();
    await page.getByTestId('mcp-confirm-name').fill('not-the-name');
    await expect(page.getByTestId('mcp-confirm-action')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('mcp-confirm')).toHaveCount(0);
    await expect(page.getByTestId('mcp-settings-tab')).toBeVisible();
    expect(await api.findByName('service', name)).not.toBeNull();
    expect(
      watch
        .writesTo(/\/api\/v2\/system\/service/)
        .filter(w => w.method === 'DELETE')
    ).toEqual([]);
  });

  await test.step('delete: the typed name removes the server and returns to the list', async () => {
    const deleted = page.waitForResponse(
      r =>
        r.request().method() === 'DELETE' &&
        new URL(r.url()).pathname.startsWith(`${SERVICE_ENDPOINT}/${id}`)
    );
    await page.getByTestId('mcp-delete-server').click();
    await page.getByTestId('mcp-confirm-name').fill(name);
    await page.getByTestId('mcp-confirm-action').click();
    expect((await deleted).ok()).toBe(true);
    await expectSnackbar(page, /server deleted/i);
    await page.waitForURL(u => routeOf(u) === '/agents');
    await expect(page.getByTestId('agents-connected')).toBeVisible();
    await expect(
      page.getByRole('link', { name: editedLabel, exact: true })
    ).toHaveCount(0);
    expect(await api.findByName('service', name)).toBeNull();
  });
});
