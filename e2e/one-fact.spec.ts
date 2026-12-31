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
  SERVER,
  Seeded,
  Send,
  clean,
  hasCallers,
  must,
  seed,
} from './fixtures/real-values-seed';
import { realSaid } from './fixtures/rules-said';

/**
 * One fact, one sentence. Who gets which column as it is stored is read from
 * the server once; then every page that speaks of it has to say the same:
 * Home, the page of the API, Data masking, Compliance, its report, the page
 * for a meeting, the comparison, the pages of the keys, Connect.
 *
 * The two keys read different columns on purpose: a page that adds them up
 * says something wrong about one of them. Creates its own records and takes
 * back what it changed.
 */
const APP = '/dreamfactory/dist/#';
const [DESK, BILLING] = KEYS;
const ADMINS = ['Administrators', 'AI signed in as an administrator'];
const FIELDS = ['full_name', 'email', 'date_of_birth'];

test.describe.configure({ mode: 'serial', timeout: 150_000 });
test.use({ actionTimeout: 15_000 });

interface Caller {
  kind: string;
  id: string;
  name: string;
  active: boolean;
  peopleReal?: unknown[] | null;
  waiting?: Array<{ service: string; table: string; column: string }>;
  reads: Array<{
    service: string;
    table: string;
    columns: Array<{ name: string; class: string; gets: string }>;
  }>;
}
/** What the server says, read once. */
interface Fact {
  readers: Caller[];
  personal: number;
}

let http: APIRequestContext;
let send: Send;
let session = '';
let made: Seeded | undefined;
let fact: Fact;
let previous: unknown;
let decided: { name: string; value: unknown } | undefined;

const decisions = async (): Promise<typeof decided> =>
  (await send('GET', 'system/custom')).body.resource?.find(
    ({ name }: { name: string }) => name === 'ui_decisions'
  );

/** "table.column" of what comes as it is stored, of our database or all. */
const realOf = (c: Caller, service?: string): string[] =>
  c.reads
    .filter(r => !service || r.service === service)
    .flatMap(({ table, columns }) =>
      columns
        .filter(({ gets }) => gets === 'real')
        .map(({ name }) => `${table}.${name}`)
    );
const isAdmin = ({ name }: Caller) => ADMINS.includes(name);
const called = (name: string): Caller => {
  const found = fact.readers.find(c => c.name === name);
  if (!found) throw new Error(`${name} is not in the list of the server`);
  return found;
};
/** Everybody but administrators who gets some of our database as stored. */
const openReaders = () =>
  fact.readers.filter(c => !isAdmin(c) && realOf(c, API).length);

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
      headers: { 'X-DreamFactory-Session-Token': session },
      data,
    });
    return { status: answer.status(), body: await answer.json() };
  };
  const { features = [] } = (await send('GET', 'system/data_masking')).body;
  test.skip(
    !(await hasCallers(send)) || !features.includes('caller_columns'),
    'This server does not set single columns for a caller.'
  );
  decided = await decisions();
  made = await seed(send);
  const [desk, billing] = made.keys;
  const column = (name: string, values: string) => ({
    service: API,
    table: 'members',
    column: name,
    values,
  });
  const onlyEmail = FIELDS.map(name =>
    column(name, name === 'email' ? 'real' : 'masked')
  );
  // One key reads one column as it is stored, the other all but one.
  const changed = await must(send, 'PATCH', 'system/data_masking/callers', {
    changes: [
      { kind: 'key', id: `${desk.id}`, columns: onlyEmail },
      // The agent that calls with this key, by its own name: what a key gets is
      // not given to its agent where new callers start with masked values.
      {
        kind: 'agent',
        id: `mcp:${made.server}:key:${desk.id}`,
        columns: onlyEmail,
      },
      {
        kind: 'key',
        id: `${billing.id}`,
        columns: FIELDS.map(name =>
          column(name, name === 'full_name' ? 'masked' : 'real')
        ),
      },
    ],
  });
  previous = changed.previous;

  const [{ callers }, overview] = [
    await must(send, 'GET', 'system/data_masking/callers'),
    await must(send, 'GET', 'system/data_masking'),
  ];
  fact = {
    readers: callers.filter((c: Caller) => c.active && c.reads.length),
    personal: overview.counts.masked,
  };
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  if (made) {
    if (previous) {
      await send('PATCH', 'system/data_masking/callers', { previous });
    }
    await clean(send);
    if (decided) await send('PUT', 'system/custom', { resource: [decided] });
    else if (await decisions()) {
      await send('DELETE', 'system/custom/ui_decisions');
    }
  }
  await http?.dispose();
});

test.beforeEach(async ({ page }) => {
  await loginAsAdmin(page);
});

async function open(page: Page, route: string): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`${APP}${route}`);
}

/** A sentence with a hole in it says nothing. */
async function whole(page: Page): Promise<void> {
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/\{\{|\{table_name\}|\bundefined\b|\[object /);
}

const namesIn = (list: string): string[] =>
  list.split(list.includes(';') ? '; ' : ', ').map(name => name.trim());

/** The line on top of Data masking and of Compliance. */
async function banner(page: Page): Promise<string> {
  const line = page.getByTestId('dm-status').getByRole('status');
  // First the number, then, once it is known, who gets them.
  await expect(line).toContainText(/real values|covered/i, {
    timeout: 25_000,
  });
  const said = (await line.innerText()).replace(/\s+/g, ' ').trim();
  await countsRight(send, said);
  return said;
}

test('Data masking and Compliance begin with the same sentence', async ({
  page,
}) => {
  await open(page, '/api-security/data-masking');
  const said = await banner(page);
  await whole(page);
  await open(page, '/api-security/compliance?baseline=hipaa');
  expect(await banner(page)).toBe(said);
  await whole(page);
});

test('whoever comes back finds the last change with its undo', async ({
  page,
}) => {
  const { features = [] } = await must(send, 'GET', 'system/data_masking');
  test.skip(
    !features.includes('activity_actions'),
    'This server does not keep together what one press wrote.'
  );
  await open(page, '/api-security/data-masking');
  const line = page.getByTestId('dm-last-change');
  // Two keys and the agent of one of them; the undo is for all three.
  await expect(line).toContainText(
    // By number, or each of them with what it gets.
    /truth_.*, and 2 more|truth_.* now get |truth_Billing gets .*; truth_Front desk and truth_agent, key truth_Front desk get /,
    { timeout: 25_000 }
  );
  await expect(page.getByTestId('dm-last-change-undo')).toBeVisible();
});

test('the box above the columns says which API they are of', async ({
  page,
}) => {
  await open(page, `/api-security/data-masking?service=${API}&filter=real`);
  const rows = page.getByTestId('dm-row');
  await expect(rows.first()).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('dm-service')).toContainText(API);
  // Not what only administrators get, nor what nobody has decided about.
  const real = new Set(openReaders().flatMap(c => realOf(c, API)));
  await expect(rows, [...real].join()).toHaveCount(real.size);
});

test('the button that counts undecided columns leads to exactly these', async ({
  page,
}) => {
  await open(page, `/home?api=${API}&table=members`);
  const button = page.getByTestId('table-decide');
  await expect(button).toBeVisible({ timeout: 25_000 });
  const n = Number(/\d+/.exec(await button.innerText())?.[0]);
  expect(n).toBeGreaterThan(0);
  await button.click();
  const rows = page.getByTestId('dm-row');
  await expect(rows.first()).toBeVisible({ timeout: 25_000 });
  await expect(rows).toHaveCount(n);
});

test('Rules and the page of the API name the same readers', async ({
  page,
}) => {
  await open(page, `/home?api=${API}&table=members`);
  for (const name of KEYS) {
    const real = fact.readers
      .filter(one => one.name === name)
      .flatMap(one => realOf(one, API))
      .filter(column => column.startsWith('members.'))
      .map(column => column.slice('members.'.length));
    expect(await realSaid(page, name), name).toEqual(real.sort());
  }
  await whole(page);
  await open(page, `/api-connections/api-types/database/${made!.api}`);
  const guard = page.getByTestId('guard-personalData');
  await expect(guard).toContainText('Real values for', { timeout: 25_000 });
  await countsRight(send, await guard.innerText(), API);
  await whole(page);
});

test('the report names for each reader only the columns it gets', async ({
  page,
}) => {
  await open(page, '/api-security/compliance?baseline=hipaa&report=1');
  const first = page.getByTestId('cp-short-strict');
  await expect(first).toBeVisible({ timeout: 30_000 });
  const said = (await first.innerText()).replace(/\s+/g, ' ');
  const sentences = [...said.matchAll(/\(([^)]*)\): real values for (.*?)\./g)];
  expect(sentences.length, said).toBeGreaterThan(0);
  for (const [, columns, names] of sentences) {
    for (const name of namesIn(names)) {
      for (const column of columns.split(', ')) {
        const real = realOf(called(name));
        // Tables of one name in two APIs have the API before them.
        expect(
          real.some(id => column === id || column.endsWith(`.${id}`)),
          `${name} does not get ${column}`
        ).toBe(true);
      }
    }
  }
  for (const name of KEYS) {
    const row = page
      .getByTestId('cp-report-readers')
      .locator('tbody tr')
      .filter({ has: page.locator('td').first().getByText(name) })
      .first();
    await expect(row, name).toContainText('Partly covered');
  }
  await expect(page.getByTestId('cp-short-personal')).toBeVisible();
  const short = await page.getByTestId('cp-short-personal').innerText();
  await whole(page);

  // The same groups as on Data masking.
  await open(page, '/api-security/data-masking');
  const group = async (name: string) =>
    Number(
      await page
        .getByTestId(`dm-filter-${name}`)
        .locator('.filter-n')
        .innerText()
    );
  await expect(page.getByTestId('dm-filter-review')).toBeVisible({
    timeout: 25_000,
  });
  // Data masking lists the likely ones with the personal ones and marks them;
  // the report counts them with the undecided.
  const found = await group('masked');
  await page.getByTestId('dm-filter-masked').click();
  const rows = page.getByTestId('dm-row');
  await expect(rows).toHaveCount(found);
  const likely = await page.getByTestId('dm-likely').count();
  expect(short).toContain(`${found - likely} personal`);
  expect(short).toContain(`${await group('review')} to check`);
});

/** Each line of a picture against what the server says of that caller. */
async function drawnRight(picture: Locator): Promise<void> {
  for (const name of KEYS) {
    const line = picture
      .locator('[data-testid^="compare-key-"]')
      .filter({ hasText: name });
    const real = realOf(called(name), API);
    let seen = 0;
    for (const field of FIELDS) {
      const cell = line.locator(`[data-field="${field}"]`);
      if (!(await cell.count())) continue;
      seen++;
      await expect(cell, `${name}, ${field}`).toHaveAttribute(
        'data-kind',
        real.includes(`members.${field}`) ? 'real' : 'masked'
      );
    }
    expect(seen).toBeGreaterThan(0);
  }
  // Green and red said the opposite of what stood beside them.
  await expect(picture.locator('.port')).toHaveCount(0);
}

test('the comparison and the page for a meeting draw the same', async ({
  page,
}) => {
  await open(
    page,
    `/api-connections/api-types/database/${made!.api}?compare=members`
  );
  const picture = page.getByTestId('compare-picture');
  await expect(picture).toBeVisible({ timeout: 25_000 });
  await drawnRight(picture);
  await page.getByTestId('compare-page').click();
  const sheet = page.getByTestId('compare-sheet');
  await expect(sheet).toBeVisible({ timeout: 20_000 });
  await drawnRight(sheet.getByTestId('compare-picture'));
  const some = sheet
    .locator('dl > div')
    .filter({ has: page.getByText('Some real values', { exact: true }) });
  for (const name of [DESK, BILLING]) {
    // The agent calls with the key of the desk, which says so.
    const withAi = name === DESK ? ', also for AI' : '';
    await expect(some).toContainText(`${name} (key${withAi})`);
  }
  await whole(page);
});

test('the pages of the keys and Connect say it too', async ({ page }) => {
  for (const { id, name } of made!.keys) {
    await open(page, `/api-connections/api-keys/${id}`);
    const but = page
      .locator('df-caller-values')
      .getByTestId('values-exceptions');
    await expect(but, name).toBeVisible({ timeout: 25_000 });
    const real = realOf(called(name), API);
    const general =
      (await page
        .locator('df-caller-values')
        .getByTestId('values-real')
        .getAttribute('aria-pressed')) === 'true';
    const said = await but.innerText();
    for (const field of FIELDS) {
      const gets = real.includes(`members.${field}`);
      // "Only" names what is on its side, "Except" what is not.
      const differs = /^Only /.test(said) ? gets === general : gets !== general;
      expect(said.includes(field), `${name}: ${said}`).toBe(differs);
    }
    await whole(page);
  }
  await open(page, `/ai/mcp/${made!.server}`);
  await expect(page.getByTestId('mcp-who')).toContainText(DESK, {
    timeout: 25_000,
  });
  expect(
    /gets the real values|real values/.test(
      await page.getByTestId('mcp-connect-tab').innerText()
    )
  ).toBe(realOf(called(`${SERVER}, key ${DESK}`), API).length > 0);
  await whole(page);
});
