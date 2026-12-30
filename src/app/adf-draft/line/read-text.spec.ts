import { baseOf, nameOfHost } from './read-network';
import { Names, readLine, readText } from './read-text';

const NAMES: Names = {
  apis: [
    {
      name: 'shop',
      label: 'Web shop',
      kind: 'tables',
      tables: ['orders', 'customer', 'price_list', 'notes'],
    },
    {
      name: 'claims',
      label: 'Claims',
      kind: 'tables',
      tables: ['claims', 'members', 'notes'],
    },
    { name: 'rates', label: 'Rates', kind: 'whole', tables: [] },
  ],
  callers: [
    { id: 'key:4', name: 'Shop portal', role: 2 },
    { id: 'key:5', name: 'Claims dashboard', role: 3 },
  ],
  roles: [{ id: 3, name: 'Underwriting' }],
};
const read = (text: string) => readLine(text, NAMES);
const took = (text: string) =>
  read(text)
    .words.filter(({ as }) => as !== 'filler')
    .map(({ text: word, as }) => `${word}=${as}`);

describe('readLine', () => {
  it('reads who gets what', () => {
    const { kind, asks, unknown } = read(
      'dashboard team reads members, claims'
    );
    expect(kind).toBe('rule');
    expect(unknown).toEqual([]);
    expect(asks).toEqual([
      {
        who: { name: 'Dashboard team', kind: 'new', agent: false },
        verbs: ['read'],
        columns: [],
        rows: [],
        places: [
          { table: 'members', apis: ['claims'] },
          { table: 'claims', apis: ['claims'] },
        ],
        limit: null,
        like: null,
      },
    ]);
  });

  it.each([
    ['Own Brand Portal reads orders in shop', 'Own Brand Portal', 'orders'],
    ['own brand portal may only read orders', 'Own brand portal', 'orders'],
    ['The Brand Own Portal reads orders', 'Brand Own Portal', 'orders'],
    ['Make Your Own reads orders', 'Own', 'orders'],
    ['Own Shop Kiosk needs orders', 'Own Shop Kiosk', 'orders'],
    [
      'Own Brand Portal: orders, customer',
      'Own Brand Portal',
      'orders customer',
    ],
  ])('takes "own" for a word of the name in "%s"', (text, name, tables) => {
    const { kind, asks } = read(text);
    expect(kind).toBe('rule');
    expect(asks).toHaveLength(1);
    expect(asks[0].who).toMatchObject({ name, kind: 'new' });
    expect(asks[0].places.map(({ table }) => table).join(' ')).toBe(tables);
    expect(asks[0].rows).toEqual([]);
  });

  it('knows a caller whose name begins with "own"', () => {
    const callers = [{ id: 'key:9', name: 'Own Brand Portal', role: 2 }];
    const { asks } = readLine('Own Brand Portal reads orders', {
      ...NAMES,
      callers,
    });
    expect(asks.map(({ who }) => who.id)).toEqual(['key:9']);
  });

  it('reads "own" as a name and as a condition in one line', () => {
    const { asks } = read(
      'Own Brand Portal reads only their own orders and Own Label reads members'
    );
    expect(asks.map(({ who }) => who.name)).toEqual([
      'Own Brand Portal',
      'Own Label',
    ]);
    expect(asks.map(({ rows }) => rows.map(({ text }) => text))).toEqual([
      ['own'],
      [],
    ]);
  });

  it.each([
    'Kiosk reads orders, only their own rows',
    'Kiosk reads own orders and changes notes',
    'Kiosk reads orders with own notes',
    'Kiosk reads orders, own rows only',
  ])('leaves "own" about rows in "%s"', text => {
    const { asks } = read(text);
    expect([...new Set(asks.map(({ who }) => who.name))]).toEqual(['Kiosk']);
    expect(asks.flatMap(({ rows }) => rows).some(({ open }) => open)).toBe(
      true
    );
  });

  it('reads two rules and a limit in one line', () => {
    const { asks } = read(
      'dashboard reads claims price_list 60 calls batch writes claims'
    );
    expect(asks.map(({ who }) => who.name)).toEqual(['Dashboard', 'Batch']);
    // A name that is no plain word stays as it was typed.
    const [ask] = read('pos_7 reads claims').asks;
    expect(ask.who.name).toBe('pos_7');
    expect(asks[0].limit).toEqual({ rate: 60, period: 'minute' });
    expect(asks[1]).toMatchObject({
      verbs: ['read', 'create', 'change'],
      limit: null,
    });
  });

  it.each([
    ['app reads orders, 100 calls a day', 100, 'day'],
    ['app reads orders 5 requests per hour', 5, 'hour'],
    ['app reads orders 30/min', 30, 'minute'],
  ])('reads the limit of "%s"', (text, rate, period) => {
    expect(read(text).asks[0].limit).toEqual({ rate, period });
  });

  it.each([
    ['app reads orders, max 60 a minute', 60, 'minute'],
    ['app reads orders maximum of 60 calls a minute', 60, 'minute'],
    ['app reads orders limited to 5 per hour', 5, 'hour'],
    ['app reads orders, at most 100 calls a day', 100, 'day'],
    ['app reads orders, up to 100 calls a day', 100, 'day'],
    ['app reads orders, no more than 20/min', 20, 'minute'],
    ['app reads orders 60 calls a minute max', 60, 'minute'],
    ['app reads orders, max 60', 60, 'minute'],
  ])('understands every word of "%s"', (text, rate, period) => {
    const { asks, unknown } = read(text);
    expect(unknown).toEqual([]);
    expect(asks).toHaveLength(1);
    expect(asks[0].limit).toEqual({ rate, period });
  });

  it('reads limits of several periods', () => {
    const [ask] = read(
      'app reads orders, 60 calls a minute, 1000 calls a day and changes claims'
    ).asks;
    expect(ask.limit).toEqual({ rate: 60, period: 'minute' });
    expect(ask.also).toEqual([{ rate: 1000, period: 'day' }]);
    // The same period twice: the last one said counts.
    const [again] = read(
      'app reads orders, 1000 a day, 60 a minute, 30 a minute'
    ).asks;
    expect(again.limit).toEqual({ rate: 1000, period: 'day' });
    expect(again.also).toEqual([{ rate: 30, period: 'minute' }]);
  });

  it('keeps a caller who is called like a word before a number', () => {
    const { asks, unknown } = read('Max reads orders');
    expect(unknown).toEqual([]);
    expect(asks[0].who.name).toBe('Max');
  });

  it('keeps the person for a second verb', () => {
    const { asks } = read('Kiosk reads orders and changes customer');
    expect(asks.map(({ who }) => who.name)).toEqual(['Kiosk', 'Kiosk']);
    expect(asks[1].verbs).toEqual(['read', 'change']);
  });

  it.each([
    ['App reads and writes orders', ['read', 'create', 'change']],
    ['App changes orders', ['read', 'change']],
    ['App adds orders', ['read', 'create']],
    ['App writes and deletes orders', ['read', 'create', 'change', 'delete']],
  ])('knows what "%s" means', (text, verbs) => {
    expect(read(text).asks[0].verbs).toEqual(verbs);
  });

  const given = (text: string) =>
    read(text).asks.flatMap(({ places }) =>
      places.map(({ table, apis }) => table ?? `${apis.join()}.*`)
    );
  const taken = (text: string) =>
    read(text).asks.flatMap(({ not = [] }) =>
      not.flatMap(({ verbs, places }) => [
        verbs.length === 4 ? 'all' : verbs.join('+'),
        ...places.map(({ table, apis }) => table ?? `${apis.join()}.*`),
      ])
    );

  it.each([
    ['Kiosk reads orders, not customer', 'orders', 'all customer'],
    [
      'Kiosk reads orders but not customer or notes',
      'orders',
      'all customer notes',
    ],
    ['Kiosk reads orders. Never customer', 'orders', 'all customer'],
    ['Kiosk reads orders but may not read customer', 'orders', 'all customer'],
    ["Kiosk doesn't need customer but reads orders", 'orders', 'all customer'],
    [
      'Kiosk reads neither notes nor customer but orders',
      'orders',
      'all notes all customer',
    ],
    ['Kiosk reads orders, nothing from Claims', 'orders', 'all claims.*'],
    [
      'Kiosk reads everything in Web shop except customer',
      'shop.*',
      'all customer',
    ],
    ['Kiosk reads all but customer in Web shop', 'shop.*', 'all customer'],
    ['Kiosk reads not customer, also orders', 'orders', 'all customer'],
    ['Kiosk writes orders but cannot delete', 'orders', 'delete'],
    ['Shop portal no longer reads orders', '', 'all orders'],
    ['stop Shop portal reading orders and notes', '', 'all orders notes'],
    ['Shop portal cannot delete orders', '', 'delete orders'],
  ])('"%s" does not give what it takes back', (text, gets, not) => {
    const { kind, unknown } = read(text);
    expect(kind).toBe('rule');
    expect(unknown).toEqual([]);
    expect(given(text).join(' ')).toBe(gets);
    expect(taken(text).join(' ')).toBe(not);
  });

  it.each(['Kiosk no longer reads orders', 'stop Kiosk reading orders'])(
    'has nothing to take from somebody new: "%s"',
    text => expect(read(text)).toMatchObject({ kind: 'unknown', asks: [] })
  );

  it('keeps the taken back out of a copy', () => {
    const { asks } = read('give Kiosk the same as Shop portal but not notes');
    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatchObject({
      who: { name: 'Kiosk', kind: 'new' },
      like: 'key:4',
      places: [],
      not: [{ places: [{ table: 'notes' }] }],
    });
  });

  it('asks which rows of a table are still given', () => {
    const text = 'Kiosk reads orders, not notes where amount > 100';
    expect(given(text)).toEqual(['orders']);
    expect(read(text).asks[0].rows).toMatchObject([{ open: true, places: [] }]);
  });

  it.each([
    ['Kiosk reads orders for 7 days', '7 days'],
    ['Kiosk reads orders of the last 30 days', 'last 30 days'],
  ])('takes no time for a limit: "%s"', (text, words) => {
    const { asks, unknown } = read(text);
    expect(asks[0].limit).toBeNull();
    expect(asks[0].rows).toMatchObject([{ text: words, open: true }]);
    expect(unknown).toEqual([words]);
  });

  it.each([
    ['partner reads orders', 'Partner'],
    ['Kiosk from https://shop.example.com reads orders', 'Kiosk'],
    ['Billing needs orders', 'Billing'],
    ['rates portal reads orders', 'Rates portal'],
    ['dana@example.com reads orders', 'dana@example.com'],
  ])('knows who is meant in "%s"', (text, name) => {
    expect(read(text).asks.map(({ who }) => who.name)).toEqual([name]);
    expect(given(text)).toEqual(['orders']);
  });

  it('makes nobody of "show me orders"', () => {
    expect(read('show me orders').asks).toEqual([]);
  });

  it.each([
    ['Can the claims dashboard read customer', ['key:5'], ['customer']],
    ['can dashboard read customer?', ['key:5'], ['customer']],
    ['may Underwriting change orders', ['role:3'], ['orders']],
    ['who can read members', [], ['members']],
    ['Shop portal reads orders?', ['key:4'], ['orders']],
    ['what does Shop portal get', ['key:4'], []],
    ['tell me which keys read orders', [], ['orders']],
  ])('takes "%s" for a question, never for a rule', (text, who, tables) => {
    const { kind, asks, about } = read(text);
    expect(kind).toBe('question');
    expect(asks).toEqual([]);
    expect(about?.who).toEqual(who);
    expect(about?.places.map(({ table }) => table)).toEqual(tables);
  });

  it('knows that nobody has the name in a question', () => {
    expect(read('can Kiosk read orders').about).toMatchObject({
      who: [],
      strangers: ['Kiosk'],
    });
  });

  it.each([
    'Can you give Kiosk read access to orders',
    'Kiosk can read orders',
    'please let Kiosk read orders',
  ])('still takes "%s" for a rule', text => {
    expect(read(text).kind).toBe('rule');
  });

  it('takes the short form without a verb', () => {
    const { asks } = read('dashboard team, claims, members');
    expect(asks).toHaveLength(1);
    expect(asks[0].verbs).toEqual(['read']);
    expect(asks[0].places.map(({ table }) => table)).toEqual([
      'claims',
      'members',
    ]);
  });

  it('knows a ticket, a role and what is not needed', () => {
    expect(took('CHG0412 Underwriting needs to read customer')).toEqual([
      'CHG0412=ticket',
      'Underwriting=role',
      'read=read',
      'customer=table',
    ]);
    expect(
      read('CHG0412 Underwriting needs to read customer').asks[0].who
    ).toEqual({
      name: 'Underwriting',
      kind: 'role',
      id: 'role:3',
      agent: false,
    });
  });

  it('makes one like another', () => {
    expect(read('new partner key North portal like Shop portal').asks).toEqual([
      expect.objectContaining({
        who: { name: 'North portal', kind: 'new', agent: false },
        like: 'key:4',
        places: [],
      }),
    ]);
  });

  it('takes an assistant for an agent and an API as a whole', () => {
    const { asks, words } = read('Claude reads Web shop without personal data');
    expect(asks[0].who.agent).toBe(true);
    expect(asks[0].places).toEqual([{ table: null, apis: ['shop'] }]);
    expect(words.at(-1)).toEqual({
      text: 'without personal data',
      as: 'covered',
    });
  });

  it('says where a name stands for more than one table', () => {
    expect(read('App reads notes').asks[0].places).toEqual([
      { table: 'notes', apis: ['shop', 'claims'] },
    ]);
    expect(read('App reads notes in Web shop').asks[0].places).toEqual([
      { table: 'notes', apis: ['shop'] },
    ]);
  });

  it('names what it does not understand', () => {
    const line = read('Kiosk reads orders fortnightly');
    expect(line.unknown).toEqual(['fortnightly']);
    expect(line.asks).toHaveLength(1);
    expect(read('says it is slow again').kind).toBe('unknown');
  });

  it('tells a question about a refusal from a rule', () => {
    const line = read('Claims dashboard gets an error on members');
    expect(line.kind).toBe('refused');
    expect(line.asks).toEqual([]);
    expect(line.words[0]).toEqual({ text: 'Claims dashboard', as: 'caller' });
  });

  it('knows the address of a page', () => {
    expect(read('allow https://portal.example.org')).toMatchObject({
      kind: 'web',
      web: 'https://portal.example.org',
    });
  });

  it('takes a connection string out of the words', () => {
    const line = read('postgres://app:pw@db1:5432/claims kiosk reads members');
    expect(line.connection).toMatchObject({
      engine: 'pgsql',
      values: { host: 'db1', port: 5432, database: 'claims' },
    });
    expect(line.words.map(({ text }) => text).join(' ')).not.toContain('pw@');
    expect(line.asks[0].who.name).toBe('Kiosk');
  });
});

describe('readText', () => {
  it('reads each line by itself, without its bullet', () => {
    const lines = readText(
      '- Kiosk reads orders\n\n2. allow https://a.example.org\nsomething else',
      NAMES
    );
    expect(lines.map(({ kind }) => kind)).toEqual(['rule', 'web', 'unknown']);
  });

  it('reads settings over several lines as one connection', () => {
    const lines = readText(
      'DB_HOST=db1\nDB_USERNAME=app\nDB_PASSWORD=pw\nDB_DATABASE=shop',
      NAMES
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].connection?.values['host']).toBe('db1');
  });

  it('reads a mail with a connection, and the rule in it', () => {
    const lines = readText(
      'Hi Kim,\nhost db1, port 5432, database shop\nuser app, password s3cret\nKiosk reads orders\nBest regards',
      NAMES
    );
    expect(lines.map(({ kind }) => kind)).toEqual(['connection', 'rule']);
    expect(lines[0].connection?.values).toMatchObject({
      host: 'db1',
      password: 's3cret',
    });
    expect(JSON.stringify(lines.map(({ words }) => words))).not.toContain(
      's3cret'
    );
  });
});

describe('columns in a sentence', () => {
  const columns = [
    ...['member_id', 'birth_date', 'email', 'name'].map(name => ({
      api: 'claims',
      table: 'members',
      name,
    })),
    ...['id', 'status', 'email'].map(name => ({
      api: 'shop',
      table: 'orders',
      name,
    })),
  ];
  const said = (text: string) => {
    const { asks, unknown } = readLine(text, { ...NAMES, columns });
    return {
      columns: asks.flatMap(ask =>
        ask.columns.map(({ name, wish }) => `${name} ${wish}`)
      ),
      tables: asks.flatMap(({ places }) => places.map(({ table }) => table)),
      unknown,
    };
  };

  it.each([
    ['dashboard gets member_id covered', ['member_id covered'], []],
    [
      'dashboard reads members without birth_date',
      ['birth_date nothing'],
      ['members'],
    ],
    [
      'dashboard gets only id and status of orders',
      ['id only', 'status only'],
      ['orders'],
    ],
    ['Shop portal gets status as stored', ['status stored'], []],
    [
      'dashboard reads members without birth date and member_id, email covered',
      ['birth_date nothing', 'member_id nothing', 'email covered'],
      ['members'],
    ],
    [
      'dashboard reads members, but not the email',
      ['email nothing'],
      ['members'],
    ],
  ])('reads "%s"', (text, names, tables) => {
    expect(said(text)).toEqual({ columns: names, tables, unknown: [] });
  });

  it('keeps what a sentence says of kinds, and the names of callers', () => {
    // "Names" are a kind, not the column with that name.
    expect(said('dashboard reads members without names').columns).toEqual([]);
    const [{ who }] = readLine('status board reads orders', {
      ...NAMES,
      columns,
    }).asks;
    expect(who.name).toBe('Status board');
  });

  it('says what it did not understand', () => {
    expect(said('dashboard reads members without birthday').unknown).toEqual([
      'without birthday',
    ]);
  });
});

describe('rows in a sentence', () => {
  const columns = [
    ...['id', 'region', 'status', 'amount', 'birth_date', 'state'].map(
      name => ({ api: 'claims', table: 'claims', name })
    ),
    ...['id', 'name', 'status', 'plan_code'].map(name => ({
      api: 'claims',
      table: 'members',
      name,
    })),
    ...['id', 'total', 'state'].map(name => ({
      api: 'shop',
      table: 'orders',
      name,
    })),
  ];
  const line = (text: string, names: Names = { ...NAMES, columns }) =>
    readLine(text, names);
  /** Each rule: its tables, then "column operator value" for the rows, and
   *  "?words" for what a person has to settle. */
  const said = (text: string) =>
    line(text).asks.map(({ rows, limit, places }) => ({
      tables: places.map(({ table }) => table).join(),
      rows: rows.map(
        ({ conditions, open, text: words, places: of }) =>
          `${of.map(({ table }) => table).join()}: ` +
          (open
            ? `?${words}`
            : conditions
                .map(one => `${one.column} ${one.operator} ${one.value}`.trim())
                .join(' & '))
      ),
      limit: limit ? `${limit.rate} ${limit.period}` : '',
    }));

  it.each([
    ['Kiosk reads claims where region is 3', 'claims: region = 3'],
    ['Kiosk reads claims where region = 7', 'claims: region = 7'],
    [
      'Kiosk reads claims where region is 3 and nothing else',
      'claims: region = 3',
    ],
    ['Kiosk reads claims region=7', 'claims: region = 7'],
    ['Kiosk reads claims with amount > 100', 'claims: amount > 100'],
    ['Kiosk reads claims where amount < 100', 'claims: amount < 100'],
    ['Kiosk reads claims, only status is open', 'claims: status = open'],
    ['Kiosk reads claims with status open', 'claims: status = open'],
    ['Kiosk reads only claims of region 3', 'claims: region = 3'],
    ['Kiosk reads claims for region 3', 'claims: region = 3'],
    [
      'Kiosk reads claims whose status is not closed',
      'claims: status != closed',
    ],
    ['Kiosk reads claims where state is New York', 'claims: state = New York'],
    [
      'Kiosk reads claims where status is "in progress"',
      'claims: status = in progress',
    ],
    ["Kiosk reads claims where status = 'on hold'", 'claims: status = on hold'],
    [
      'Kiosk reads claims where region is 3 and status is open',
      'claims: region = 3 & status = open',
    ],
    [
      'Kiosk reads claims where region is 3, status is open',
      'claims: region = 3 & status = open',
    ],
    ['Kiosk reads claims where region is 3 or 4', 'claims: region in (3, 4)'],
    ['Kiosk reads claims where region in (3, 4)', 'claims: region in (3, 4)'],
    [
      'Kiosk reads claims where amount is between 10 and 20',
      'claims: amount >= 10 & amount <= 20',
    ],
    ['Kiosk reads claims where amount is at least 10', 'claims: amount >= 10'],
    ['Kiosk reads claims where amount is 10 or more', 'claims: amount >= 10'],
    [
      'Kiosk reads claims where amount is greater than 100',
      'claims: amount > 100',
    ],
    [
      'Kiosk reads claims where birth date is after 1980-01-01',
      'claims: birth date > 1980-01-01',
    ],
    ['Kiosk reads claims where status is empty', 'claims: status is null'],
    ['Kiosk reads claims except region 3', 'claims: region != 3'],
    [
      'Kiosk reads members where plan code starts with GO',
      'members: plan code starts with GO',
    ],
  ])('reads "%s"', (text, rows) => {
    const [one, ...others] = said(text);
    expect(others).toEqual([]);
    expect(one.rows).toEqual([rows]);
    expect(one.limit).toBe('');
    expect(line(text).unknown).toEqual([]);
  });

  it.each([
    [
      'Kiosk reads claims where region is 3, 60 a minute',
      ['claims: region = 3'],
      '60 minute',
    ],
    [
      'Kiosk reads claims where region is 3 max 60',
      ['claims: region = 3'],
      '60 minute',
    ],
    [
      'Kiosk reads claims 60 a minute where region is 3',
      ['claims: region = 3'],
      '60 minute',
    ],
    ['Kiosk reads claims, 60 a minute', [], '60 minute'],
  ])('tells a limit from a condition in "%s"', (text, rows, limit) => {
    expect(said(text)).toEqual([{ tables: 'claims', rows, limit }]);
  });

  it.each([
    ['Kiosk reads claims 60', 'claims: ?60'],
    ['Kiosk reads claims except urgent ones', 'claims: ?except urgent ones'],
    ['Kiosk reads claims except status ones', 'claims: ?except status ones'],
    ['Kiosk reads status claims', 'claims: ?status'],
    ['Kiosk reads claims where amount > 1.000', 'claims: ?amount > 1.000'],
    ['Kiosk reads only open claims', 'claims: ?open'],
    ['Kiosk reads open claims', 'claims: ?open'],
    ['Kiosk reads claims from Ohio', 'claims: ?Ohio'],
    ['Kiosk reads only their own claims', 'claims: ?own'],
    ['Kiosk reads claims of zone 3', 'claims: ?zone 3'],
    ['Kiosk reads claims where it matters', 'claims: ?it matters'],
    ['Kiosk reads claims where', 'claims: ?where'],
    ['Kiosk reads claims where region is', 'claims: ?region is'],
    ['Kiosk reads claims where region is theirs', 'claims: ?region is theirs'],
    [
      'Kiosk reads claims where region is 3 and urgent',
      'claims: ?region is 3 and urgent',
    ],
    [
      'Kiosk reads claims where region is 3 or status is open',
      'claims: ?region is 3 or status is open',
    ],
    ['Kiosk reads claims max 100 rows', 'claims: ?100'],
    [
      'Kiosk reads claims where amount > 100 dollars',
      'claims: ?amount > 100 dollars',
    ],
  ])('leaves what "%s" means to a person', (text, rows) => {
    const [one] = said(text);
    expect(one.rows).toEqual([rows]);
    expect(one.limit).toBe('');
    expect(line(text).unknown.length).toBeGreaterThan(0);
  });

  it('gives each table the condition behind it', () => {
    expect(
      said(
        'Kiosk reads claims where region is 3 and members where status is open'
      )[0].rows
    ).toEqual(['claims: region = 3', 'members: status = open']);
    expect(
      said('Kiosk reads claims and members where status is open')[0].rows
    ).toEqual(['claims,members: status = open']);
  });

  it('keeps the next caller out of a value', () => {
    const asks = line(
      'Kiosk reads claims where status is open batch writes members'
    ).asks;
    expect(asks.map(({ who }) => who.name)).toEqual(['Kiosk', 'Batch']);
    expect(asks[0].rows[0].conditions[0].value).toBe('open');
    expect(asks[1].rows).toEqual([]);
  });

  it('keeps a condition that stands before the caller or a whole API', () => {
    expect(said('for region 3, Kiosk reads claims')[0].rows).toEqual([
      'claims: ?region 3',
    ]);
    expect(said('Kiosk reads Web shop where state is OH')[0]).toMatchObject({
      tables: '',
      rows: [': state = OH'],
    });
  });

  it('reads conditions without knowing the columns', () => {
    const { asks } = line('Kiosk reads claims where region is 3', NAMES);
    expect(asks[0].rows[0]).toMatchObject({
      open: false,
      known: [],
      conditions: [{ column: 'region', operator: '=', value: '3', at: [] }],
    });
  });

  it('takes a word behind "where" for a column, though a table has its name', () => {
    const { asks } = line('Kiosk reads claims where members is 3', NAMES);
    expect(asks[0].rows[0]).toMatchObject({
      open: false,
      conditions: [{ column: 'members', operator: '=', value: '3' }],
    });
    expect(asks[0].places).toHaveLength(1);
  });

  it('says "except" where a condition is shown', () => {
    const { asks } = line('Kiosk reads claims except region 3');
    expect(asks[0].rows[0].text).toBe('except region 3');
  });

  it('puts a value with "and" in it in quotes', () => {
    const { asks } = line('Kiosk reads claims where status is "on and off"');
    expect(asks[0].rows[0].conditions[0].value).toBe("'on and off'");
  });

  it('adds a line that only says which rows', () => {
    const lines = readText(
      'Kiosk reads claims\nwhere region is 3\nBatch reads members',
      { ...NAMES, columns }
    );
    expect(lines.map(({ kind }) => kind)).toEqual(['rule', 'rule']);
    expect(lines[0].asks[0].rows[0].conditions[0].value).toBe('3');
  });

  it('names the rows of a question, which its answer leaves open', () => {
    expect(line('can Kiosk read claims where region is 3').rows).toEqual([
      'where region is 3',
    ]);
  });

  it.each([
    'Kiosk reads claims for testing',
    'Kiosk reads claims from now on',
    'Kiosk reads only claims',
    'Kiosk reads claims with personal data covered',
    'please let Kiosk read claims, thanks',
    'Kiosk is an app that reads claims',
  ])('says nothing of rows in "%s"', text => {
    expect(said(text)[0].rows).toEqual([]);
  });
});

describe('other everyday words', () => {
  it.each(['join', 'combine', 'show', 'run'])(
    'never takes "%s" at the start for a name',
    verb => {
      expect(read(`${verb} claims and members`).asks).toEqual([]);
      expect(
        read(`${verb} Kiosk reads claims`).asks.map(({ who }) => who.name)
      ).toEqual(['Kiosk']);
    }
  );

  it('knows an agent behind "connect"', () => {
    expect(read('connect Claude to claims').asks[0].who).toMatchObject({
      name: 'Claude',
      agent: true,
    });
  });

  it.each([
    ['group Sales reads claims', 'Sales'],
    ['the group North Sales reads claims', 'North Sales'],
  ])('makes no key for "%s"', (text, group) => {
    expect(read(text)).toMatchObject({ kind: 'group', group, asks: [] });
  });

  it('draws up nothing from words it hardly understands', () => {
    const line = read(
      'Kiosk reads claims quarterly churn dashboards marketing wanted yesterday urgently'
    );
    expect(line).toMatchObject({
      kind: 'vague',
      asks: [],
      vague: { apis: ['claims'] },
    });
    expect(line.unknown.length).toBeGreaterThan(0);
  });
});

describe('a part of an API', () => {
  it('leaves which tables they are to whoever writes', () => {
    for (const [text, who] of [
      ['our partner wants to have a look at stuff in shop', 'Partner'],
      ['kiosk reads some tables of shop', 'Kiosk'],
    ]) {
      expect(read(text)).toMatchObject({
        kind: 'vague',
        asks: [],
        vague: { apis: ['shop'], who },
      });
    }
    expect(read('kiosk reads shop').kind).toBe('rule');
    expect(read('kiosk looks at claims').asks[0].places[0].table).toBe(
      'claims'
    );
  });
});

describe('another server', () => {
  it('reads a request to it', () => {
    const [line, ...others] = readText(
      "curl -X POST 'https://api.weather.example.com/v1/now?units=si' \\\n  -H 'X-Token: abc'",
      NAMES
    );
    expect(others).toEqual([]);
    expect(line).toMatchObject({
      kind: 'network',
      words: [],
      network: { type: 'rws', host: 'api.weather.example.com' },
    });
    expect(line.network?.curl?.headers).toEqual([
      { name: 'X-Token', value: 'abc' },
    ]);
  });

  it.each([
    ['https://pets.example.com/v2/swagger.json', 'rws'],
    ['https://pets.example.com/v3/api-docs', 'rws'],
    ['https://pets.example.com/openapi.yaml', 'rws'],
    ['https://old.example.com/Rates.asmx?WSDL', 'soap'],
  ])('reads the address of a description, %s', (address, type) => {
    expect(read(address)).toMatchObject({
      kind: 'network',
      network: { type, address },
    });
  });

  it('keeps every other line, and a sentence with an address in it', () => {
    const kinds = (text: string) =>
      readText(text, NAMES).map(({ kind }) => kind);
    expect(
      kinds('Kiosk reads claims\nhttps://pets.example.com/openapi.json')
    ).toEqual(['rule', 'network']);
    expect(
      kinds("curl https://a.example.com/x -d '{\n1}'\nKiosk reads claims")
    ).toEqual(['network', 'rule']);
    expect(
      read('Kiosk reads claims, see https://pets.example.com/openapi.json').kind
    ).toBe('rule');
  });

  it('leaves the address of a page, and calls of this server, as they were', () => {
    expect(read('https://portal.example.org').kind).toBe('web');
    expect(
      read('curl https://df.example.com/api/v2/shop/_table/orders').kind
    ).not.toBe('network');
  });

  it('names its API and says where it is', () => {
    expect(nameOfHost('api.weather.example.com')).toBe('weather');
    expect(nameOfHost('10.0.0.5:8080')).toBe('10_0_0_5_8080');
    expect(baseOf('https://pets.example.com/v2/swagger.json')).toBe(
      'https://pets.example.com/v2'
    );
    expect(baseOf('https://pets.example.com/swagger/openapi.json')).toBe(
      'https://pets.example.com'
    );
  });
});

describe('stored procedures in a line', () => {
  it('takes a name behind "may call" for one', () => {
    const { kind, asks, unknown } = read('bot may call close_month');
    expect(kind).toBe('rule');
    expect(unknown).toEqual([]);
    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatchObject({
      who: { name: 'Bot' },
      places: [],
      calls: ['close_month'],
    });
    expect(took('bot may call close_month')).toContain('close_month=procedure');
  });

  it('reads tables beside them, and several of them', () => {
    const { asks } = read(
      'dashboard reads claims and may call close_month and add_rate'
    );
    expect(asks.map(({ who }) => who.name)).toEqual(['Dashboard', 'Dashboard']);
    expect(asks[0].places).toEqual([{ table: 'claims', apis: ['claims'] }]);
    expect(asks[1].calls).toEqual(['close_month', 'add_rate']);
  });

  it('takes an API behind them for where they are, and gives no table', () => {
    const [ask] = read('bot may call close_month in shop').asks;
    expect(ask).toMatchObject({ calls: ['close_month'], callsAt: ['shop'] });
    expect(ask.places).toEqual([]);
  });

  it('gives none that it may not call', () => {
    const [ask, more] = read(
      'dashboard reads claims, may not call close_month or add_rate'
    ).asks;
    expect(more).toBeUndefined();
    expect(ask.calls).toBeUndefined();
    expect(ask.callsNot).toEqual(['close_month', 'add_rate']);
    expect(ask.places).toEqual([{ table: 'claims', apis: ['claims'] }]);
    // And nothing else of its access goes.
    expect(ask.not).toBeUndefined();
  });

  it('goes on with what it may do', () => {
    const [ask] = read('dashboard may not call close_month, reads claims').asks;
    expect(ask).toMatchObject({ verbs: ['read'], callsNot: ['close_month'] });
    expect(ask.places).toEqual([{ table: 'claims', apis: ['claims'] }]);
  });

  it('leaves it to a person which are meant by all of them', () => {
    const { asks, unknown } = read(
      'dashboard may call all procedures in rates'
    );
    expect(unknown).toEqual(['all procedures']);
    expect(asks[0].places).toEqual([]);
    expect(
      read('dashboard may call procedures except close_month').asks.flatMap(
        ({ calls = [] }) => calls
      )
    ).toEqual([]);
  });

  it('leaves limits, APIs and tables what they are', () => {
    for (const text of [
      'dashboard reads claims 60 calls per hour',
      'dashboard calls rates',
      'dashboard reads claims, 100 calls a day',
    ]) {
      expect(read(text).asks.some(({ calls }) => calls)).toBe(false);
    }
    expect(read('dashboard calls rates').asks[0].places).toEqual([
      { table: null, apis: ['rates'] },
    ]);
  });
});
