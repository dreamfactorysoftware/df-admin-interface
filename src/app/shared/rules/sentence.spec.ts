import { RuleBook } from './rule-book';
import { ruleText } from './rule-text';
import { ALL_ROWS, windowOf } from './rule-window';
import { RULE_FIXTURES, bookOf } from './rules.fixture';
import type { Api, Rule, Span, Values, Verb } from './rules.types';
import { sayIn, textOf } from './say';
import { About, markOf, sentenceOf } from './sentence';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en: object = require('../../../assets/i18n/rules/en.json');

function flat(node: object, path = 'rules'): Array<[string, string]> {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[`${path}.${key}`, value] as [string, string]]
      : flat(value as object, `${path}.${key}`)
  );
}
const texts = new Map(flat((en as { default?: object }).default ?? en));
const say = sayIn('en', key => texts.get(key));

const DATABASE = {
  id: 7,
  name: 'orders',
  label: 'Orders',
  kind: 'tables',
} as Api;
const SCRIPT = {
  id: 8,
  name: 'score',
  label: 'Risk score',
  kind: 'whole',
} as Api;

const values = (more: Partial<Values> = {}): Values => ({
  real: [],
  covered: [],
  open: [],
  held: [],
  yes: [],
  reasons: true,
  shownToYou: true,
  ...more,
});
const rule = (more: Partial<Rule> = {}): Rule => ({
  role: 4,
  who: 'role:4',
  callers: [{ id: 'key:12', name: 'Shop' }],
  api: 7,
  table: 'customer',
  verbs: ['read'],
  rows: 'all',
  span: null,
  values: null,
  limit: null,
  calls7: null,
  proof: null,
  ...more,
});
const span = (
  counts: Partial<Span['counts']>,
  of: number | null = 22,
  more: Partial<Span> = {}
): Partial<Rule> => ({
  table: null,
  verbs: (Object.keys(counts) as Verb[]).filter(v => counts[v] !== 0),
  span: {
    of,
    counts: { read: 0, create: 0, change: 0, delete: 0, ...counts },
    filtered: 0,
    other: 0,
    names: null,
    ...more,
  },
});
const covered = (...kinds: string[]) =>
  kinds.map(kind => ({ kind, style: null }));
const columns = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ table: 't', column: `c${i}` }));
const whole = { api: SCRIPT };
const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

type Row = [Partial<Rule>, Partial<About>, string];
const ROWS: Row[] = [
  // verbs, one and many
  [{}, {}, 'reads customer'],
  [{}, { many: 2 }, 'read customer'],
  [{ verbs: ['create'] }, {}, 'adds to customer'],
  [{ verbs: ['change'] }, {}, 'changes customer'],
  [{ verbs: ['delete'] }, {}, 'deletes from customer'],
  [{ verbs: ['read', 'create'] }, {}, 'reads and adds to customer'],
  [{ verbs: ['read', 'change'] }, {}, 'reads and changes customer'],
  [{ verbs: ['read', 'delete'] }, {}, 'reads and deletes from customer'],
  [{ verbs: ['create', 'change'] }, {}, 'adds to and changes customer'],
  [
    { verbs: ['read', 'create', 'change'] },
    {},
    'reads, adds to and changes customer',
  ],
  [
    { verbs: ['read', 'create', 'change', 'delete'] },
    { many: 3 },
    'read, add to, change and delete from customer',
  ],
  // the order in which they arrive does not matter
  [{ verbs: ['change', 'read'] }, {}, 'reads and changes customer'],
  // with a subject, and with the API
  [{}, { who: 'Shop' }, 'Shop reads customer'],
  [{}, { who: 'Shop and Bot', many: 2 }, 'Shop and Bot read customer'],
  [{}, { inApi: true }, 'reads customer of Orders'],
  // nothing
  [{ verbs: [] }, {}, 'gets nothing of customer'],
  [{ verbs: [] }, { many: 2 }, 'get nothing of customer'],
  [{ verbs: [] }, { who: 'Shop' }, 'Shop gets nothing of customer'],
  [span({}), {}, 'gets nothing'],
  [span({}), { inApi: true }, 'gets nothing of Orders'],
  [
    { verbs: [], values: values({ real: ['email'] }) },
    {},
    'gets nothing of customer',
  ],
  // many tables
  [span({ read: 6 }), {}, 'reads 6 of 22 tables'],
  [span({ read: 6 }), { many: 4 }, 'read 6 of 22 tables'],
  [span({ read: 22 }), {}, 'reads all 22 tables'],
  [span({ read: 1 }, 1), {}, 'reads its one table'],
  [
    span({ read: 2 }, 2, { names: ['part', 'shelf'] }),
    {},
    'reads part and shelf',
  ],
  [span({ read: 'all' }, null), {}, 'reads every table'],
  [span({ read: 4 }, null), {}, 'reads 4 tables'],
  [span({ read: 1 }, null), {}, 'reads 1 table'],
  [span({ read: 6 }), { inApi: true }, 'reads 6 of 22 tables of Orders'],
  [
    span({ read: 2 }, 22, { names: ['part', 'shelf'] }),
    {},
    'reads part and shelf',
  ],
  [
    span({ read: 4 }, 22, { names: ['a', 'b', 'c', 'd'] }),
    {},
    'reads 4 of 22 tables',
  ],
  // exceptions: at most three, and only where that is shorter
  [
    span({ read: 6 }, 7),
    { tables: seven, reads: seven.slice(1) },
    'reads everything but a',
  ],
  [
    span({ read: 2 }, 3),
    {
      tables: ['part', 'shelf', 'warehouse_archive'],
      reads: ['part', 'shelf'],
    },
    'reads part and shelf',
  ],
  [
    span({ read: 4 }, 8),
    { tables: [...seven, 'h'], reads: seven.slice(0, 4) },
    'reads 4 of 8 tables',
  ],
  // verbs with other tables
  [
    span({ read: 6, create: 2, change: 2 }),
    {},
    'reads 6 of 22 tables, adds to and changes 2 of 22 tables',
  ],
  [span({ read: 3, change: 3 }), {}, 'reads and changes 3 of 22 tables'],
  [span({}, 22, { other: 1 }), {}, 'runs 1 procedure'],
  [span({}, 22, { other: 3 }), {}, 'runs 3 procedures'],
  [span({}, 22, { other: 'procedures' }), {}, 'runs every procedure'],
  [span({}, 22, { other: 'functions' }), {}, 'runs every function'],
  [span({}, 22, { other: 'both' }), {}, 'runs every procedure and function'],
  [span({}, 22, { other: 'some' }), { many: 2 }, 'run procedures'],
  [
    span({ read: 6 }, 22, { other: 1 }),
    {},
    'runs 1 procedure, reads 6 of 22 tables',
  ],
  // an API without tables
  [{ api: 8, table: null, verbs: ['read'] }, whole, 'calls Risk score'],
  [{ api: 8, table: null }, { ...whole, many: 2 }, 'call Risk score'],
  [{ api: 8, table: null, verbs: [] }, whole, 'does not call Risk score'],
  // rows
  [{ rows: 'filtered' }, {}, 'reads customer, only some rows'],
  [
    span({ read: 6 }, 22, { filtered: 2 }),
    {},
    'reads 6 of 22 tables, only some rows in 2 of them',
  ],
  [
    span({ read: 1 }, 22, { filtered: 1, names: ['customer'] }),
    {},
    'reads customer, only some rows',
  ],
  [
    span({ read: 1 }, 22, { filtered: 1 }),
    {},
    'reads 1 of 22 tables, only some rows',
  ],
  // values: without masking no word about them
  [{ values: null }, {}, 'reads customer'],
  [{ values: values() }, {}, 'reads customer'],
  [
    { values: values({ real: ['person_name'] }) },
    {},
    'reads customer, with real names',
  ],
  [
    { values: values({ real: ['person_name', 'email', 'phone'] }) },
    {},
    'reads customer, with real names, mail addresses, and phone numbers',
  ],
  [
    {
      values: values({
        real: ['person_name', 'email', 'phone', 'tax_id', 'card_number'],
      }),
    },
    {},
    'reads customer, with real names, mail addresses, and 3 more',
  ],
  [
    { values: values({ covered: covered('email') }) },
    {},
    'reads customer, mail addresses covered',
  ],
  [
    { values: values({ real: ['person_name'], covered: covered('email') }) },
    {},
    'reads customer, with real names, mail addresses covered',
  ],
  // one table covers what another one shows: it is real
  [
    { values: values({ real: ['email'], covered: covered('email') }) },
    {},
    'reads customer, with real mail addresses',
  ],
  // a kind this version does not know is still named
  [
    { values: values({ real: ['blood_group'] }) },
    {},
    'reads customer, with real blood group',
  ],
  [
    { values: values({ open: columns(1) }) },
    {},
    'reads customer, 1 undecided column',
  ],
  [
    { values: values({ open: columns(22) }) },
    {},
    'reads customer, 22 undecided columns',
  ],
  [
    { values: values({ held: columns(2) }) },
    {},
    'reads customer, 2 columns held back until somebody decides',
  ],
  [
    { values: values({ left: columns(1) }) },
    {},
    'reads customer, nothing of 1 column',
  ],
  // limits
  [
    { limit: { rate: 100, period: 'minute' } },
    {},
    'reads customer, at most 100 calls a minute',
  ],
  [
    { limit: { rate: 1, period: 'hour' } },
    {},
    'reads customer, at most 1 call an hour',
  ],
  [
    { limit: { rate: 5000, period: '7-day' } },
    {},
    'reads customer, at most 5,000 calls in 7 days',
  ],
  [{ limit: { rate: 5, period: 'fortnight' } }, {}, 'reads customer'],
  [
    {
      limit: {
        rate: 30,
        period: 'minute',
        more: [
          { rate: 500, period: 'day' },
          { rate: 10, period: 'day', verb: 'POST' },
        ],
      },
    },
    {},
    'reads customer, at most 30 calls a minute, at most 500 calls a day, at most 10 POST calls a day',
  ],
  [
    {
      limit: {
        rate: 30,
        period: 'minute',
        more: ['hour', 'day', '7-day'].map(period => ({ rate: 500, period })),
      },
    },
    {},
    'reads customer, with 4 limits',
  ],
  [
    {
      ...span({}, 22, { other: 'procedures' }),
      limit: { rate: 30, period: 'minute' },
    },
    {},
    'runs every procedure, at most 30 calls a minute',
  ],
  // all of it, in its order
  [
    {
      verbs: ['read', 'change'],
      rows: 'filtered',
      values: values({ real: ['person_name'], covered: covered('email') }),
      limit: { rate: 10, period: 'day' },
    },
    { who: 'Shop' },
    'Shop reads and changes customer, only some rows, with real names, mail addresses covered, at most 10 calls a day',
  ],
];

describe('a rule as a sentence', () => {
  it.each(
    ROWS.map(([r, about, text]): [string, Row] => [text, [r, about, text]])
  )('%s', (text, [r, about]) => {
    expect(textOf(sentenceOf(rule(r), { api: DATABASE, ...about }, say))).toBe(
      text
    );
  });

  it('keeps what can be pressed apart from the words around it', () => {
    const words = sentenceOf(
      rule({ values: values({ real: ['person_name'] }) }),
      { api: DATABASE, who: 'Shop' },
      say
    );
    expect(
      words.filter(({ slot }) => slot).map(({ slot, text }) => [slot, text])
    ).toEqual([
      ['who', 'Shop'],
      ['what', 'customer'],
      ['real', 'names'],
    ]);
  });

  it('a language may put the parts in another order, with fewer forms', () => {
    const other: Record<string, string> = {
      'rules.does.read.other': '{{what}} <lesen>',
      'rules.with.real': 'mit echten {{real}}: {{main}}',
      'rules.subject': '{{main}} ({{who}})',
      'rules.kinds.person_name': 'Namen',
    };
    const words = sentenceOf(
      rule({ values: values({ real: ['person_name'] }) }),
      { api: DATABASE, who: 'Shop' },
      sayIn('de', key => other[key])
    );
    expect(textOf(words)).toBe('mit echten Namen: customer <lesen> (Shop)');
    expect(words.map(({ slot }) => slot).filter(Boolean)).toEqual([
      'real',
      'what',
      'who',
    ]);
  });
});

describe('the mark of a rule', () => {
  const at = '2026-12-28T06:00:00';
  const real = values({ real: ['email'] });
  const yes = [{ id: 1, kind: 'email', by: 'Office', on: null, until: null }];
  it.each<[string, Partial<Rule>, unknown]>([
    ['worked out', {}, null],
    ['no reason', { values: real }, { tone: 'un', word: 'no reason yet' }],
    ['a reason', { values: { ...real, yes } }, null],
    ['no reasons kept here', { values: { ...real, reasons: false } }, null],
    [
      'undecided',
      { values: values({ open: columns(1) }) },
      {
        tone: 'un',
        word: '1 column undecided',
        short: 'columns undecided',
      },
    ],
    ['held back', { values: values({ held: columns(1) }) }, null],
    [
      'tried',
      { proof: { at, result: 'as-said' } },
      { tone: 'on', word: 'tried 06:00' },
    ],
    [
      'broken, whatever else',
      { values: real, proof: { at, result: 'broken' } },
      { tone: 'no', word: 'broken' },
    ],
    [
      'let in',
      { proof: { at, result: 'not-refused' } },
      { tone: 'no', word: 'not refused, as it should be' },
    ],
  ])('%s', (_, more, mark) => {
    expect(markOf(rule(more), say)).toEqual(mark);
  });
});

describe('the book', () => {
  const book: RuleBook = bookOf(RULE_FIXTURES.small);
  const text = (who: string, api: string, table: string | null = null) => {
    const place = book.api(api) as Api;
    return ruleText(book, book.rule(who, place, table) as Rule, place, say);
  };

  it('names a cell with everything it shows', () => {
    expect(text('key:12', 'orders', 'customer')).toBe(
      'Order dashboard and Data agent read customer of Orders, with real names and birth dates, mail addresses covered, no reason yet'
    );
    expect(text('key:13', 'lending', 'loan')).toBe(
      'Branch portal reads, adds to and changes loan of Branch lending, at most 100 calls a minute'
    );
    expect(text('key:13', 'lending', 'payment')).toContain(', broken');
    expect(text('role:9', 'orders')).toBe('Underwriting reads item of Orders');
    expect(text('key:12', 'score')).toBe(
      'Order dashboard and Data agent do not call Risk score'
    );
  });

  it('green only when every working caller was refused', () => {
    const orders = book.api('orders') as Api;
    expect(book.closed(orders, 'card_vault')).toBe(true);
    expect(book.closed(orders, 'customer')).toBe(false);
    // Nobody reads it, but it holds nothing personal.
    expect(book.closed(orders, 'active_customers')).toBe(false);
    expect(book.closedProof(orders, 'card_vault')?.result).toBe('as-said');
    const { tries, ...rest } = RULE_FIXTURES.small;
    const fewer = {
      ...tries!,
      results: tries!.results.filter(({ caller }) => caller !== 'agent:5'),
    };
    expect(
      bookOf({ ...rest, tries: fewer }).closedProof(orders, 'card_vault')
    ).toBeNull();
  });

  it('forgets a try when the rights changed after it', () => {
    const { sheet, ...rest } = RULE_FIXTURES.small;
    const changed = bookOf({
      ...rest,
      sheet: {
        ...sheet,
        roles: sheet.roles.map(role => ({ ...role, rights: 'new' })),
      },
    });
    expect(
      changed.rule('key:12', changed.api('orders') as Api, 'item')?.proof
    ).toBeNull();
  });
});

describe('rows in sight', () => {
  it('draws everything up to the limit, then what is seen and some more', () => {
    expect(windowOf(ALL_ROWS, 27, 5000, 800)).toEqual({ from: 0, to: 200 });
    expect(windowOf(1000, 27, 0, 810)).toEqual({ from: 0, to: 50 });
    expect(windowOf(1000, 27, 2700, 810)).toEqual({ from: 80, to: 150 });
    expect(windowOf(1000, 27, 99999, 810)).toEqual({ from: 960, to: 1000 });
    expect(windowOf(1000, 27, -4000, 810).from).toBe(0);
  });
});
