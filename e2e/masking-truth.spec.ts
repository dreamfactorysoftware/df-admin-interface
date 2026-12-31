import {
  APIRequestContext,
  Locator,
  Page,
  expect,
  request,
  test,
} from '@playwright/test';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  loginAsAdmin,
} from './fixtures/admin-login';
import { countsRight } from './fixtures/columns-said';
import {
  API,
  KEYS,
  LIMIT,
  MEMBERS,
  PREFIX,
  SERVER,
  Seeded,
  Send,
  VISITS,
  clean,
  hasCallers,
  must,
  seed,
} from './fixtures/real-values-seed';
import { realSaid } from './fixtures/rules-said';

/**
 * Every screen that says who gets real values says what callers really get.
 *
 * Each test sets who gets what, asks for a record as each of them, and then
 * reads the screens. Nothing here knows what a setting ought to do: the
 * answers decide what has to be on the screen.
 *
 * It creates its own database, keys and MCP server, puts the settings back
 * step by step and removes what it made. An instance that does not list its
 * callers is left alone.
 */
const APP = '/dreamfactory/dist/#';
const [DESK, BILLING] = KEYS;
const AGENT = `${SERVER}, key ${DESK}`;
const ADMINS = 'Administrators';
const AI_ADMIN = 'AI signed in as an administrator';
const BOTH_ADMINS = 'Administrators, and AI signed in as one';
const ALL = [DESK, BILLING, AGENT, AI_ADMIN, ADMINS] as const;
type Name = (typeof ALL)[number];
type Values = 'masked' | 'real';

test.describe.configure({ mode: 'serial', timeout: 150_000 });
test.use({ actionTimeout: 15_000 });

let http: APIRequestContext;
let send: Send;
let session = '';
let made: Seeded;
/** What takes each change back, the last one first. */
const undo: unknown[] = [];
/** What was set for administrators and agents before. */
let before: { admins: { mode: string }; ai: string };
/** What people decided before; the screens note what is decided here. */
let decided: { name: string; value: unknown } | undefined;

async function decisions(): Promise<typeof decided> {
  const { resource } = (await send('GET', 'system/custom')).body as {
    resource?: Array<NonNullable<typeof decided>>;
  };
  return resource?.find(({ name }) => name === 'ui_decisions');
}

const auth = () => ({ 'X-DreamFactory-Session-Token': session });

test.beforeAll(async ({ baseURL }) => {
  test.setTimeout(120_000);
  http = await request.newContext({ baseURL });
  const login = await http.post('/api/v2/system/admin/session', {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  session = (await login.json()).session_token;
  send = async (method, path, data) => {
    const answer = await http.fetch(`/api/v2/${path}`, {
      method,
      headers: auth(),
      data,
    });
    return { status: answer.status(), body: await answer.json() };
  };
  test.skip(!(await hasCallers(send)), 'This server does not list callers.');
  before = (await send('GET', 'system/data_masking/access'))
    .body as typeof before;
  decided = await decisions();
  made = await seed(send);
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  if (made) {
    await takeBack();
    for (const previous of undo.splice(0).reverse()) {
      await send('PATCH', 'system/data_masking/callers', { previous });
    }
    const { admins, ai } = before;
    await send('PATCH', 'system/data_masking/access', {
      admins: { mode: admins.mode },
      ai,
    });
    await clean(send);
    if (decided) {
      await send('PUT', 'system/custom', { resource: [decided] });
    } else if (await decisions()) {
      await send('DELETE', 'system/custom/ui_decisions');
    }
  }
  await http?.dispose();
});

/* ---- what callers get ---- */

type Row = Record<string, unknown>;

async function toolAnswer(url: string, headers: Record<string, string>) {
  const answer = await http.post(url, {
    headers: { ...headers, Accept: 'application/json, text/event-stream' },
    data: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'get_table_data',
        arguments: { table_name: 'members', limit: 1, order: 'email' },
      },
    },
  });
  const text = await answer.text();
  const { result } = JSON.parse(text.replace(/^[\s\S]*?data: /, ''));
  expect(result.isError ?? false, text).toBe(false);
  return result.content[0].text as string;
}

const query = 'limit=1&order=email';

async function rowFor(headers: Record<string, string>): Promise<string> {
  const answer = await http.get(`/api/v2/${API}/_table/members?${query}`, {
    headers,
  });
  expect(answer.status()).toBe(200);
  return answer.text();
}

/** The columns of a record that came as they were written. */
function realIn(answer: string, columns: string[]): string[] {
  return columns.filter(column =>
    MEMBERS.some((row: Row) => {
      const value = row[column];
      return answer.includes(`"${column}":${JSON.stringify(value)}`);
    })
  );
}

/** Who gets which personal columns as they are stored. */
async function truth(columns: string[]): Promise<Record<Name, string[]>> {
  const [desk, billing] = made.keys.map(({ key }) => ({
    'X-DreamFactory-API-Key': key,
  }));
  const answers = {
    [DESK]: await rowFor(desk),
    [BILLING]: await rowFor(billing),
    [AGENT]: await toolAnswer(`/mcp/${SERVER}`, desk),
    [AI_ADMIN]: await toolAnswer(`/api/v2/${SERVER}/rpc`, auth()),
    [ADMINS]: await rowFor(auth()),
  };
  return Object.fromEntries(
    Object.entries(answers).map(([name, text]) => [
      name,
      realIn(text.replace(/\\"/g, '"').replace(/": /g, '":'), columns),
    ])
  ) as Record<Name, string[]>;
}

/* ---- settings ---- */

const callersOf = (): Array<[Name, string, string]> => {
  const [desk, billing] = made.keys;
  return [
    [DESK, 'key', `${desk.id}`],
    [BILLING, 'key', `${billing.id}`],
    [AGENT, 'agent', `mcp:${made.server}:key:${desk.id}`],
    [ADMINS, 'admins', 'admins'],
    [AI_ADMIN, 'agent_as_admin', 'admins'],
  ];
};

/** Single columns that differ from the rest of a caller. */
async function except(
  who: Name,
  columns: Record<string, Values>,
  table = 'members'
): Promise<void> {
  const [, kind, id] = callersOf().find(([name]) => name === who)!;
  const { previous } = await must(
    send,
    'PATCH',
    'system/data_masking/callers',
    {
      changes: [
        {
          kind,
          id,
          columns: Object.entries(columns).map(([column, values]) => ({
            service: API,
            table,
            column,
            values,
          })),
        },
      ],
    }
  );
  undo.push(previous);
}

/** The number of a member as personal data, in both tables. */
const keyIsPersonal = (more: object = {}) =>
  must(send, 'PATCH', 'system/data_masking/column', {
    id: `${API}.members.member_id`,
    class: 'username',
    linked: true,
    ...more,
  });

/** No single columns any more for the callers of these tests. */
async function takeBack(): Promise<void> {
  const { callers } = await must(send, 'GET', 'system/data_masking/callers');
  const changes = callersOf().flatMap(([, kind, id]) => {
    const caller = callers.find(
      (c: { kind: string; id: string }) => c.kind === kind && `${c.id}` === id
    );
    const columns = (caller?.exceptions ?? [])
      .filter((e: { service: string }) => e.service === API)
      .map(({ service, table, column }: Record<string, string>) => ({
        service,
        table,
        column,
        values: null,
      }));
    return columns.length ? [{ kind, id, columns }] : [];
  });
  if (changes.length) {
    await must(send, 'PATCH', 'system/data_masking/callers', { changes });
  }
}

const hasColumns = async () =>
  (await must(send, 'GET', 'system/data_masking')).features.includes(
    'caller_columns'
  );

async function set(real: Name[]): Promise<void> {
  const { previous } = await must(
    send,
    'PATCH',
    'system/data_masking/callers',
    {
      changes: callersOf().map(([name, kind, id]) => ({
        kind,
        id,
        values: real.includes(name) ? 'real' : 'masked',
      })),
    }
  );
  if (previous) undo.push(previous);
}

/* ---- screens ---- */

async function open(page: Page, route: string): Promise<void> {
  // A new document, so that nothing is left from the screen before.
  await page.goto('about:blank');
  await page.goto(`${APP}${route}`);
}

/** Which side of the switch is on. */
async function side(row: Locator): Promise<Values> {
  const real = row.getByTestId('values-real');
  await expect(real).toBeVisible({ timeout: 20_000 });
  return (await real.getAttribute('aria-pressed')) === 'true'
    ? 'real'
    : 'masked';
}

async function check(page: Page, columns: string[]): Promise<void> {
  const gets = await truth(columns);
  const [desk, billing] = made.keys;
  const readers = ALL.filter(name => name !== ADMINS && name !== AI_ADMIN);
  // One column as it is stored is a real value.
  const onSide = (name: Name): Values =>
    gets[name].length ? 'real' : 'masked';
  // Columns nobody has decided about are no real values.
  const real = readers.filter(name => gets[name].length);

  await test.step('Data masking', async () => {
    await open(page, '/api-security/data-masking');
    const rows = page.getByTestId('dm-callers');
    await expect(rows).toBeVisible({ timeout: 20_000 });
    for (const name of ALL) {
      const row = rows
        .locator('li')
        .filter({
          has: page
            .getByText(name, { exact: true })
            // One row for both as long as they get the same.
            .or(
              page.getByText(
                name === ADMINS || name === AI_ADMIN ? BOTH_ADMINS : name,
                { exact: true }
              )
            ),
        })
        .first();
      expect(await side(row), name).toBe(onSide(name));
      const also = row.getByTestId('values-shared');
      if (await also.count()) {
        const said = await also.innerText();
        for (const other of ALL) {
          if (other !== name && said.includes(other)) {
            expect(gets[other], `${name}: ${said}`).toEqual(gets[name]);
          }
        }
      }
      // "Except" names the columns that are not as the switch says, "Only"
      // those that are.
      const but = row.getByTestId('values-exceptions');
      const differ = columns.filter(
        column => gets[name].includes(column) !== (onSide(name) === 'real')
      );
      expect(await but.count(), `${name}: Except`).toBe(differ.length ? 1 : 0);
      if (differ.length) {
        const said = await but.innerText();
        for (const column of columns) {
          expect(said.includes(column), `${name}: ${said}`).toBe(
            differ.includes(column) !== /^Only /.test(said)
          );
        }
      }
      await columnsRight(page, row, name, gets, columns);
    }
    await countsRight(send, await page.locator('df-dm-status').innerText());
  });

  await test.step('Rules', async () => {
    await open(page, `/home?api=${API}&table=members`);
    for (const name of [DESK, BILLING]) {
      expect(await realSaid(page, name), name).toEqual(
        gets[name].filter(column => columns.includes(column)).sort()
      );
    }
    // The sentence above the table does not say more than the table.
    const said = await page.getByTestId('table-headline').innerText();
    expect(/with real/.test(said), said).toBe(real.length > 0);
  });

  const api = `/api-connections/api-types/database/${made.api}`;
  await test.step('API page and Compare', async () => {
    await open(page, `${api}?compare=members`);
    const picture = page.getByTestId('compare-picture');
    await expect(picture).toBeVisible({ timeout: 25_000 });
    await comparesRight(page, picture, gets, columns);
    for (const [key, name] of [
      [desk, DESK],
      [billing, BILLING],
    ] as const) {
      const row = page.getByTestId(`caller-${key.id}`);
      expect(await side(row), `API page, ${name}`).toBe(onSide(name));
    }
    const agent = page
      .locator('[data-testid^="caller-agent-"]')
      .filter({ hasText: SERVER })
      .filter({ hasText: `key ${DESK}` });
    expect(await side(agent), 'API page, agent').toBe(onSide(AGENT));
    const guard = page.getByTestId('guard-personalData');
    await expect(guard).toHaveAttribute(
      'data-state',
      real.length ? 'open' : /ok|idle/
    );
    await countsRight(send, await guard.innerText(), API);

    await page.getByTestId('compare-page').click();
    const sheet = page.getByTestId('compare-sheet');
    await expect(sheet).toBeVisible({ timeout: 20_000 });
    await comparesRight(
      page,
      sheet.getByTestId('compare-picture'),
      gets,
      columns
    );
    const cell = (field: string) =>
      sheet.getByTestId('compare-you').locator(`[data-field="${field}"]`);
    // The page covers what the comparison covers: whose record it is, and
    // nothing that says nothing about a person.
    if (await cell('member_id').count()) {
      await expect(cell('member_id').getByRole('img')).toBeVisible();
      await expect(cell('member_id')).toHaveText('real');
    }
    await expect(cell('plan').getByRole('img')).toHaveCount(0);
    await readersRight(sheet, gets, columns);
  });

  await test.step('Key pages', async () => {
    for (const [key, name] of [
      [desk, DESK],
      [billing, BILLING],
    ] as const) {
      await open(page, `/api-connections/api-keys/${key.id}`);
      const values = page.locator('df-caller-values');
      expect(await side(values), `key page, ${name}`).toBe(onSide(name));
      const words = page.locator('df-access-words');
      await expect(words, name).toContainText(/Reads/, { timeout: 20_000 });
      // The switch has said it.
      await expect(words, name).not.toContainText(/real values|Personal/);
    }
  });

  await test.step('Give access', async () => {
    await open(page, api);
    for (const name of [DESK, BILLING] as const) {
      await page.getByTestId('hub-give-access').click();
      await page.getByTestId('give-access-key').click();
      await page.getByRole('option', { name }).click();
      const note = page
        .locator('mat-dialog-container tr')
        .filter({ hasText: 'members' });
      await expect(note, `Give access, ${name}`).toContainText(
        gets[name].length ? /looks? personal/ : /covered/
      );
      await page.getByTestId('give-access-cancel').click();
    }
  });

  await test.step('MCP server', async () => {
    await open(page, `/ai/mcp/${made.server}`);
    const reach = page.getByTestId('mcp-reach');
    await expect(reach).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('mcp-who')).toContainText(DESK);
    expect(
      /gets the real values/.test(
        await page.getByTestId('mcp-connect-tab').innerText()
      ),
      'Connect'
    ).toBe(gets[AGENT].length > 0);
    await open(page, `/ai/mcp/${made.server}?tab=tools`);
    const access = page.getByTestId('mcp-access');
    await expect(access).toBeVisible({ timeout: 20_000 });
    expect(await side(page.getByTestId('mcp-access-admin')), AI_ADMIN).toBe(
      onSide(AI_ADMIN)
    );
    const role = access.locator(`[data-role="${DESK}"]`);
    expect(await side(role), `access, ${AGENT}`).toBe(onSide(AGENT));
  });

  await test.step('Compliance and its report', async () => {
    await open(page, '/api-security/compliance?baseline=hipaa');
    await expect(page.locator('df-dm-status')).toContainText(
      /[Rr]eal values|covered/,
      {
        timeout: 25_000,
      }
    );
    await countsRight(send, await page.locator('df-dm-status').innerText());
    // Somebody gets real values now, so the check is open, whatever new keys
    // get.
    for (const [check, who] of [
      ['access.ai', [AGENT, AI_ADMIN]],
      ['access.admins_all', [ADMINS]],
    ] as Array<[string, Name[]]>) {
      if (who.some(name => gets[name].length)) {
        await expect(page.getByTestId(`cp-control-${check}`)).toHaveClass(
          /is-fail/
        );
      }
    }
    const masked = page.getByTestId('cp-control-masking.mode');
    // A check that passes has no sentence about who gets real values.
    if (/real values/i.test(await masked.innerText())) {
      // With masking on it is about keys and agents: administrators have a
      // check of their own, above.
      const ofKeys = /without a recorded reason/.test(await masked.innerText());
      await countsRight(send, await masked.innerText(), undefined, !ofKeys);
    }
    await expect(masked).not.toContainText(/Masking is (on|off)|Preview/);
    await page.getByTestId('cp-export').click();
    await page.getByTestId('cp-export-report').click();
    const report = page.getByTestId('cp-report');
    await expect(report).toBeVisible({ timeout: 20_000 });
    await countsRight(
      send,
      await page.getByTestId('cp-report-mode').innerText()
    );
    for (const name of [DESK, BILLING] as const) {
      const row = page
        .getByTestId('cp-report-readers')
        .locator('tbody tr')
        .filter({ has: page.locator('td').first().getByText(name) })
        .first();
      await expect(row, `report, ${name}`).toContainText(
        gets[name].length === columns.length
          ? 'Real values'
          : gets[name].length
            ? 'Partly covered'
            : 'Covered'
      );
    }
  });
}

/** Column by column, what the dialog of a caller says it gets now. */
async function columnsRight(
  page: Page,
  row: Locator,
  name: Name,
  gets: Record<Name, string[]>,
  columns: string[]
): Promise<void> {
  if (!(await hasColumns())) return;
  await row.getByTestId('values-columns').click();
  const dialog = page.getByTestId('values-preview');
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByTestId('record').first()).toBeVisible();
  // Beside tables of other APIs only the first is open.
  const folded = dialog.getByRole('button', {
    name: new RegExp(`^open: .*${API}/_table/members`, 'i'),
  });
  if (await folded.count()) await folded.click();
  for (const column of columns) {
    const value = dialog
      .locator(`[data-line="${API}.members.${column}"]`)
      .getByTestId('column-menu');
    await expect(value, `${name}, ${column}`).toHaveAttribute(
      'data-values',
      gets[name].includes(column) ? 'real' : 'masked'
    );
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

/** Each line of the comparison against the answer to the same caller. */
async function comparesRight(
  page: Page,
  picture: Locator,
  gets: Record<Name, string[]>,
  columns: string[]
): Promise<void> {
  // On the page for a meeting, those who get the same share a line.
  const ofKey = (name: string) =>
    picture.locator('[data-testid^="compare-key-"]').filter({ hasText: name });
  const lines: Array<[Name, Locator]> = [
    [ADMINS, picture.getByTestId('compare-you')],
    [DESK, ofKey(DESK)],
    [BILLING, ofKey(BILLING)],
    [AGENT, picture.locator('tr').filter({ hasText: `key ${DESK}` })],
    [
      AI_ADMIN,
      picture.locator('tr').filter({ hasText: 'signed in as an admin' }),
    ],
  ];
  for (const [name, line] of lines) {
    const masked = columns.length - gets[name].length;
    await expect(line, name).toHaveAttribute(
      'data-outcome',
      masked ? 'masked' : 'everything'
    );
    const said = line.locator('th');
    if (masked) {
      await expect(said, `Compare, ${name}`).toContainText(
        `All rows, ${masked} column${masked === 1 ? '' : 's'} covered`
      );
      await expect(said, `Compare, ${name}`).not.toContainText('Everything');
    } else {
      await expect(said, `Compare, ${name}`).toContainText('Everything');
    }
    for (const column of columns) {
      const cell = line.locator(`[data-field="${column}"]`);
      if (!(await cell.count())) continue;
      await expect(cell, `Compare, ${name}, ${column}`).toHaveAttribute(
        'data-kind',
        gets[name].includes(column) ? 'real' : 'masked'
      );
      if (!gets[name].includes(column)) {
        await expect(cell.locator('.mask')).toHaveText('covered');
      }
    }
  }
}

/** Under the comparison: names with real values, and names with masked ones. */
async function readersRight(
  sheet: Locator,
  gets: Record<Name, string[]>,
  columns: string[]
): Promise<void> {
  const after = (word: string) =>
    sheet
      .locator('dl > div')
      // "Covered", or "Covered, some to check".
      .filter({
        has: sheet
          .page()
          .locator('dt')
          .filter({ hasText: new RegExp(`^${word}`) }),
      })
      .innerText();
  for (const name of [DESK, BILLING] as const) {
    const group =
      gets[name].length === columns.length
        ? 'Real values'
        : gets[name].length
          ? 'Some real values'
          : 'Covered';
    // An agent that calls with the key of the desk, and gets the same, is
    // named with it.
    const withAi =
      name === DESK && `${gets[AGENT]}` === `${gets[DESK]}`
        ? ', also for AI'
        : '';
    expect(await after(group), `Meeting page, ${group}`).toContain(
      `${name} (key${withAi})`
    );
  }
}

/* ---- the states ---- */

const PERSONAL = ['full_name', 'email', 'date_of_birth'];

test.beforeEach(async ({ page }) => {
  await loginAsAdmin(page);
});

test('nothing masked', async ({ page }) => {
  await set([...ALL]);
  await check(page, PERSONAL);
});

test('one key masked', async ({ page }) => {
  await set([DESK, AGENT, ADMINS, AI_ADMIN]);
  await check(page, PERSONAL);
});

test('all but one key masked', async ({ page }) => {
  await set([BILLING]);
  await check(page, PERSONAL);
});

test('admins masked', async ({ page }) => {
  await set([DESK, BILLING, AGENT]);
  await check(page, PERSONAL);
});

test('agents masked', async ({ page }) => {
  await set([DESK, BILLING, ADMINS]);
  await check(page, PERSONAL);
});

test('single columns that differ from the rest', async ({ page }) => {
  test.skip(!(await hasColumns()), 'This server masks callers as a whole.');
  await set([DESK, AGENT, ADMINS, AI_ADMIN]);
  await except(BILLING, { email: 'real' });
  await except(DESK, { full_name: 'masked' });
  await except(ADMINS, { date_of_birth: 'masked' });
  const gets = await truth(PERSONAL);
  expect(gets[BILLING]).toEqual(['email']);
  expect(gets[DESK]).toEqual(['email', 'date_of_birth']);
  // The assistant comes in with the key.
  expect(gets[AGENT]).toEqual(gets[DESK]);
  await check(page, PERSONAL);
  await takeBack();
});

test('one column masked for all who read it', async ({ page }) => {
  test.skip(!(await hasColumns()), 'This server masks callers as a whole.');
  await set([...ALL]);
  await open(page, `/api-security/data-masking?filter=masked&service=${API}`);
  const row = page
    .getByTestId('dm-row')
    .filter({ hasText: 'email' })
    .filter({ hasText: `members, ${API}` });
  await row.getByTestId('dm-gets').click({ timeout: 20_000 });
  const dialog = page.getByTestId('values-preview');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('values-masked').click();
  await expect(page.locator('mat-dialog-container')).toContainText(
    'Stored data does not change'
  );
  await page.getByTestId('values-preview-confirm').click();
  await expect(page.getByTestId('dm-gets-undo')).toBeVisible({
    timeout: 20_000,
  });
  const gets = await truth(PERSONAL);
  for (const name of ALL) {
    expect(gets[name], name).toEqual(['full_name', 'date_of_birth']);
  }
  await page.getByTestId('dm-gets-undo').click();
  await expect
    .poll(async () => (await truth(PERSONAL))[DESK])
    .toEqual(PERSONAL);
  await takeBack();
});

test('a new key gets what Give access shows', async ({ page }) => {
  await set([DESK, AGENT, ADMINS, AI_ADMIN]);
  for (const values of ['masked', 'real'] as const) {
    const name = `${API}_${values}`;
    await open(page, `/api-connections/api-types/database/${made.api}`);
    await page.getByTestId('hub-give-access').click({ timeout: 20_000 });
    await page.getByTestId('give-access-name').fill(name);
    await page
      .getByTestId('give-access-table-members')
      .locator('input')
      .check();
    await page
      .getByTestId('give-access-values')
      .getByTestId(`values-${values}`)
      .click();
    // Below its table, with the value that a call would bring.
    await page.getByTestId('give-access-columns-members').click();
    const cell = page
      .getByTestId('personal-column')
      .filter({ hasText: 'email' })
      .getByTestId('column-menu');
    await expect(cell).toHaveAttribute('data-values', values);
    const shown = await cell.getAttribute('data-values');
    await page.getByTestId('give-access-submit').click();
    await expect(page.getByTestId('give-access-done')).toBeVisible({
      timeout: 20_000,
    });
    const { resource } = await must(
      send,
      'GET',
      'system/app?fields=name,api_key'
    );
    const key = resource.find((app: { name: string }) => app.name === name);
    const row = await rowFor({ 'X-DreamFactory-API-Key': key.api_key });
    const real = realIn(row, PERSONAL);
    expect(real.length, `${name}: ${row}`).toBe(values === 'real' ? 3 : 0);
    expect(shown === 'real', `${name}: ${shown}`).toBe(real.includes('email'));
  }
  // The next test counts readers.
  for (const path of ['system/app', 'system/role']) {
    const { resource } = await must(send, 'GET', `${path}?fields=id,name`);
    for (const { id, name } of resource) {
      if ([`${API}_masked`, `${API}_real`].includes(name)) {
        await must(send, 'DELETE', `${path}/${id}`);
      }
    }
  }
});

test('the link to real values opens exactly those columns', async ({
  page,
}) => {
  await set([DESK, BILLING, AGENT]);
  const gets = await truth(PERSONAL);
  await open(page, `/api-security/data-masking?filter=real&service=${API}`);
  await expect(page.getByTestId('dm-id-filter')).toBeVisible({
    timeout: 20_000,
  });
  const rows = page.getByTestId('dm-row');
  await expect(rows).not.toHaveCount(0);
  const text = (await rows.allTextContents()).join('\n');
  for (const column of PERSONAL) {
    expect(text.includes(column), column).toBe(gets[DESK].includes(column));
  }
  expect(text).not.toContain('plan');
});

test('what new keys get changes after its effect was shown', async ({
  page,
}) => {
  const now = async () =>
    (await must(send, 'GET', 'system/data_masking/callers')).new_keys;
  const newKeys = await now();
  test.skip(newKeys !== 'real', 'New keys are masked here already.');
  await open(page, '/api-security/data-masking');
  const row = page.getByTestId('dm-new-keys');
  await row.getByTestId('values-masked').click({ timeout: 20_000 });
  const dialog = page.locator('mat-dialog-container');
  await expect(dialog.getByTestId('values-preview-confirm')).toBeVisible();
  expect(await now()).toBe(newKeys);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await side(row)).toBe(newKeys);
  expect(await now()).toBe(newKeys);
});

test('a change is taken back where it is listed', async ({ page }) => {
  const { features } = await must(send, 'GET', 'system/data_masking');
  test.skip(
    !features.includes('activity_undo'),
    'This server takes back nothing later.'
  );
  await set([...ALL]);
  await set([DESK, AGENT, ADMINS, AI_ADMIN]);
  expect((await truth(PERSONAL))[BILLING]).toEqual([]);
  await open(page, '/api-security/data-masking?tab=activity');
  await page.getByTestId('dm-activity-undo').first().click({ timeout: 20_000 });
  await page.getByTestId('dm-activity-undo-why').fill('taken back by a test');
  await page.getByTestId('dm-activity-undo-send').click();
  await expect
    .poll(async () => (await truth(PERSONAL))[BILLING])
    .toEqual(PERSONAL);
  await takeBack();
});

test('a link with a number opens that many roles', async ({ page }) => {
  const { resource } = await must(
    send,
    'GET',
    `system/app?fields=role_id&ids=${made.keys.map(({ id }) => id)}`
  );
  const ids = [
    ...new Set(resource.map(({ role_id }: { role_id: number }) => role_id)),
  ].slice(0, 2);
  await open(page, `/api-connections/role-based-access?only=${ids}`);
  const rows = page.locator('tr.mat-mdc-row');
  await expect(rows).toHaveCount(ids.length, { timeout: 20_000 });
  const all = await must(send, 'GET', 'system/role?fields=id');
  await page.getByTestId('manage-table-only').click();
  await expect(page.getByTestId('manage-table-only')).toHaveCount(0);
  // More than ten are on several pages.
  const roles = all.resource.length;
  await expect(rows).toHaveCount(Math.min(roles, 10));
  if (roles > 10)
    await expect(page.locator('.mat-mdc-paginator-range-label')).toContainText(
      String(roles)
    );
});

test('a limit for one key, and the calls it held back', async ({ page }) => {
  const [, billing] = made.keys;
  const limit = await must(send, 'POST', 'system/limit', {
    resource: [
      {
        name: LIMIT,
        type: 'instance.role',
        rate: 2,
        period: 'minute',
        role_id: billing.roleId,
        is_active: true,
      },
    ],
  });
  const statuses: number[] = [];
  for (let i = 0; i < 4; i++) {
    const answer = await http.get(`/api/v2/${API}/_table/visits?limit=1`, {
      headers: { 'X-DreamFactory-API-Key': billing.key },
    });
    statuses.push(answer.status());
  }
  const held = statuses.filter(status => status === 429).length;
  expect(held).toBeGreaterThan(0);

  await open(page, `/home?caller=key:${billing.id}`);
  await page
    .locator('df-rule-table')
    .getByRole('button', { name: new RegExp(billing.name + '.*' + API) })
    .first()
    .click();
  await expect(page.locator('df-cell-open')).toContainText(/\b2\b.*minute/, {
    timeout: 20_000,
  });
  await open(page, `/api-connections/api-keys/${billing.id}`);
  await expect(page.getByTestId('key-limited-count').first()).toHaveText(
    `${held} over the limit`,
    { timeout: 20_000 }
  );
  // The next test reads with this key again.
  await must(send, 'DELETE', `system/limit/${limit.resource[0].id}`);
});

test('a test from these pages is no call of a client', async ({ page }) => {
  const url = `/mcp/${SERVER}`;
  const key = { 'X-DreamFactory-API-Key': made.keys[0].key };
  const count = async () => {
    await open(page, `/ai/mcp/${made.server}?tab=activity`);
    const callers = page.getByTestId('mcp-activity-callers');
    await expect(callers).toBeVisible({ timeout: 20_000 });
    return callers.innerText();
  };
  await toolAnswer(url, key);
  const was = await count();
  // The server says what marks a test; an older one goes by "1".
  const label = 'X-DreamFactory-Console';
  const asked = await http.get('/api/v2/system/admin/session', {
    headers: { ...auth(), [label]: 'ask' },
  });
  const mark = asked.headers()[label.toLowerCase()] ?? '1';
  await toolAnswer(url, {
    ...key,
    [label]: mark,
    'X-DreamFactory-Trace-Id': `console-${Date.now().toString(16)}`,
  });
  expect(await count()).toBe(was);
});

test('key columns and dates with their formats', async ({ page }) => {
  const column = (id: string, more: object) =>
    must(send, 'PATCH', 'system/data_masking/column', {
      id: `${API}.${id}`,
      ...more,
    });
  await keyIsPersonal({ format: 'number' });
  await column('members.date_of_birth', { format: 'year_month' });
  await column('visits.visit_date', {
    class: 'date_of_birth',
    format: 'year',
  });
  await set([DESK, AGENT, ADMINS, AI_ADMIN]);
  const billing = { 'X-DreamFactory-API-Key': made.keys[1].key };
  const read = async (table: string) =>
    (
      await (
        await http.get(`/api/v2/${API}/_table/${table}`, { headers: billing })
      ).json()
    ).resource as Row[];
  const members = await read('members');
  const visits = await read('visits');
  // Both tables still fit together, and the numbers are not the stored ones.
  expect(visits.map(v => v['member_id'])).toEqual(
    members.map(m => m['member_id'])
  );
  expect(members[0]['member_id']).not.toBe(MEMBERS[0].member_id);
  expect(typeof members[0]['member_id']).toBe('number');

  await open(page, `/api-security/data-masking?filter=masked&service=${API}`);
  const formatOf = async (column: string, table: string) => {
    const row = page
      .getByTestId('dm-row')
      .filter({ hasText: column })
      .filter({ hasText: `${table}, ${API}` });
    await expect(row).toBeVisible({ timeout: 20_000 });
    return row.getByTestId('dm-format');
  };
  const shown = async (column: string, table: string) =>
    (await formatOf(column, table)).innerText();
  /** The part of a date that is left, as an answer has it. */
  const left = (value: unknown) => `${value}`.replace(/[^\d]+$/, '');
  expect(left(members[0]['date_of_birth'])).toBe(
    MEMBERS[0].date_of_birth.slice(0, 7)
  );
  expect(await shown('date_of_birth', 'members')).toMatch(/\d{4}-\d{2}/);
  expect(left(visits[0]['visit_date'])).toBe(VISITS[0].visit_date.slice(0, 4));
  expect(await shown('visit_date', 'visits')).toMatch(/\d{4}(?!-\d)/);
  // A number in the place of another reads like a real one: a bar, no digit.
  const number = await formatOf('member_id', 'members');
  await expect(number.locator('.mv-bar')).toBeVisible();
  await expect(number).not.toContainText(/\d/);

  await check(page, ['member_id', ...PERSONAL]);
});

test('linked key columns are treated alike', async ({ page }) => {
  test.skip(!(await hasColumns()), 'This server masks callers as a whole.');
  await keyIsPersonal();
  await set([DESK, AGENT, ADMINS, AI_ADMIN]);
  const billing = { 'X-DreamFactory-API-Key': made.keys[1].key };
  const ids = async (table: string) => {
    const answer = await http.get(`/api/v2/${API}/_table/${table}?limit=3`, {
      headers: billing,
    });
    const { resource } = await answer.json();
    return (resource as Row[]).map(row => row['member_id']);
  };
  const stored = MEMBERS.slice(0, 3).map(({ member_id }) => member_id);
  expect(await ids('members')).not.toEqual(stored);

  await open(page, `/api-connections/api-keys/${made.keys[1].id}`);
  await page.getByTestId('values-columns').first().click({ timeout: 20_000 });
  const dialog = page.getByTestId('values-preview');
  // What names the same record in another table goes along.
  await dialog
    .locator(`[data-line="${API}.members.member_id"]`)
    .getByTestId('column-menu')
    .click();
  await page.getByTestId('column-show').click();
  await page.getByTestId('values-preview-confirm').click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  // It is saved once the dialog has closed.
  await expect.poll(() => ids('members')).toEqual(stored);
  expect(await ids('visits')).toEqual(stored);
  await expect(page.getByTestId('values-exceptions').first()).toContainText(
    'member_id'
  );
  await except(BILLING, { member_id: 'masked' });
  expect(await ids('visits')).toEqual(await ids('members'));
  await takeBack();
});

test('every form of a mask in Compare', async ({ page }) => {
  await keyIsPersonal();
  await set([DESK, AGENT, ADMINS, AI_ADMIN]);
  const headers = { 'X-DreamFactory-API-Key': made.keys[1].key };
  // The kinds of personal data that come with these forms.
  const forms: Array<Record<string, [string, string]>> = [
    { full_name: ['person_name', 'token'], date_of_birth: ['', 'year'] },
    { full_name: ['person_name', 'initial'], date_of_birth: ['', 'token'] },
    { full_name: ['phone', 'last4'], date_of_birth: ['', 'redact'] },
    { full_name: ['free_text_pii', 'span'], date_of_birth: ['', 'null'] },
    { full_name: ['street_address', 'redact'], email: ['email', 'initial'] },
    { full_name: ['person_name', 'null'], email: ['email', 'redact'] },
  ];
  if (await hasColumns()) {
    forms.push({
      date_of_birth: ['', 'year_month'],
      email: ['email', 'token'],
    });
  }
  for (const form of forms) {
    for (const [column, [kind, format]] of Object.entries(form)) {
      await must(send, 'PATCH', 'system/data_masking/column', {
        id: `${API}.members.${column}`,
        class: kind || column,
        format,
      });
    }
    const answer = await http.get(`/api/v2/${API}/_table/members?limit=1`, {
      headers,
    });
    const [row] = (await answer.json()).resource as Row[];
    await open(
      page,
      `/api-connections/api-types/database/${made.api}?compare=members`
    );
    const picture = page.getByTestId('compare-picture');
    await expect(picture).toBeVisible({ timeout: 25_000 });
    const line = picture.getByTestId(`compare-key-${made.keys[1].id}`);
    await expect(line.locator('th')).toContainText(
      'All rows, 4 columns covered'
    );
    for (const column of ['member_id', ...PERSONAL]) {
      const what = `${column} as ${form[column]?.[1] ?? 'before'}: ${row[column]}`;
      const cell = line.locator(`[data-field="${column}"]`);
      await expect(cell, what).toHaveAttribute('data-kind', 'masked');
      await expect(cell.locator('.mask'), what).toBeVisible();
      // The masked value as it comes.
      if (row[column] !== null) {
        await expect(cell, what).toContainText(`${row[column]}`);
      }
    }
  }
});

test('tools of the server are on only where an agent gets them', async ({
  page,
}) => {
  const answer = await http.post(`/mcp/${SERVER}`, {
    headers: {
      'X-DreamFactory-API-Key': made.keys[0].key,
      Accept: 'application/json, text/event-stream',
    },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
  });
  const listed: string = await answer.text();
  expect(listed).toContain('get_table_data');
  expect(listed).not.toContain('"create_records"');
  await open(page, `/ai/mcp/${made.server}?tab=tools`);
  const row = page.getByTestId(`mcp-svc-row-${API}`);
  await expect(row).toContainText('0 of 3 on, writes are off', {
    timeout: 30_000,
  });
  await expect(page.getByTestId(`mcp-svc-access-${API}`)).toHaveText(
    'Read-only'
  );
});

test('a new key has no calls from before it was made', async ({ page }) => {
  const [, billing] = made.keys;
  const fresh = await must(send, 'POST', 'system/app', {
    resource: [
      {
        name: `${PREFIX}Fresh`,
        type: 0,
        is_active: true,
        role_id: billing.roleId,
      },
    ],
  });
  const { id } = fresh.resource[0];
  const { api_key } = await must(send, 'GET', `system/app/${id}`);
  await open(page, `/api-connections/api-keys/${id}`);
  await expect(page.getByTestId('calls-none')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId('key-state')).toHaveText('Not used yet');
  await expect(page.getByTestId('nearest-earlier')).toHaveCount(0);
  const facts = page.getByTestId('key-facts');
  // Nothing to count yet, or zeros.
  if (await facts.count()) await expect(facts).toContainText(/Calls\s*0\s*0/);

  const answer = await http.get(`/api/v2/${API}/_table/visits?limit=3`, {
    headers: { 'X-DreamFactory-API-Key': api_key },
  });
  expect(answer.status()).toBe(200);
  await open(page, `/api-connections/api-keys/${id}`);
  await expect(facts).toContainText(/Calls\s*1\s*1/, { timeout: 20_000 });
  await expect(facts).toContainText(/Rows\s*3\s*3/);
  await must(send, 'DELETE', `system/app/${id}`);
});
