import { RuleBook } from './rule-book';
import { WeekAnswer, callsFromWeek } from './rule-calls';
import { TryAnswer, triesFrom } from './rule-tries';
import {
  DataSheetAnswer,
  RuleSheetAnswer,
  rightsFrom,
  sheetFrom,
  tablesFrom,
  valuesFrom,
} from './rules-from-server';
import type { Limit } from './rules.types';

/**
 * Servers to draw and test with, as the real one answers, after the keys
 * were renamed. Development and tests only: no page of the product loads it.
 */
export interface RuleFixture {
  sheet: RuleSheetAnswer;
  data: DataSheetAnswer | null;
  week: WeekAnswer | null;
  tries: TryAnswer | null;
  limits: Array<[role: number, limit: Limit]>;
}

type Can = Record<string, string>;
type SheetTable = NonNullable<RuleSheetAnswer['tables']>[number];
type SheetApi = RuleSheetAnswer['apis'][number];
type SheetCaller = RuleSheetAnswer['callers'][number];
type DataTable = DataSheetAnswer['tables'][number];

const AT = '2026-12-28T06:00:00Z';

const row = (
  service: string,
  table: string,
  can: Can = {},
  filtered: string[] = []
): SheetTable => ({ service, table, can, filtered });

/** An API with its sums, from the tables that belong to it. */
function api(
  serviceId: number,
  service: string,
  label: string,
  tables: SheetTable[],
  more: Partial<SheetApi> = {}
): SheetApi {
  const own = tables.filter(one => one.service === service);
  const roles: Record<
    string,
    {
      r: number;
      c: number;
      u: number;
      d: number;
      filtered: number;
      other: number;
    }
  > = {};
  for (const { can, filtered = [] } of own) {
    for (const [role, verbs] of Object.entries(can)) {
      const sum = (roles[role] ??= {
        r: 0,
        c: 0,
        u: 0,
        d: 0,
        filtered: 0,
        other: 0,
      });
      for (const verb of verbs) sum[verb as 'r' | 'c' | 'u' | 'd']++;
      if (filtered.map(String).includes(role)) sum.filtered++;
    }
  }
  return {
    serviceId,
    service,
    label,
    type: 'pgsql',
    kind: 'tables',
    isActive: true,
    tables: own.length,
    tablesKnown: true,
    roles,
    ...more,
  };
}

const whole = (
  serviceId: number,
  service: string,
  label: string,
  type: string,
  roles: Record<string, { can: string }> = {}
): SheetApi => ({
  serviceId,
  service,
  label,
  type,
  kind: 'whole',
  isActive: true,
  tables: null,
  tablesKnown: true,
  roles,
});

const caller = (
  id: string,
  name: string,
  roleId: number,
  more: Partial<SheetCaller> = {}
): SheetCaller => ({
  id,
  name,
  roleId,
  isActive: true,
  works: true,
  through: [],
  owner: null,
  madeAt: '2026-11-02T09:00:00Z',
  ...more,
});

const roles = (
  list: Array<[id: number, name: string, rights?: string]>,
  callers: SheetCaller[]
): RuleSheetAnswer['roles'] =>
  list.map(([id, name, rights]) => ({
    id,
    name,
    isActive: true,
    rights: rights ?? `r${id}`,
    callers: callers.filter(c => c.roleId === id).map(c => c.id),
  }));

const ADMINS = [
  { userId: 1, name: 'First administrator', you: true, restricted: false },
  { userId: 2, name: 'Second administrator', you: false, restricted: false },
];
const ALL_SEEN = { apis: 0, roles: 0, callers: 0 };

const kind = (
  name: string,
  columns: string[],
  by: Record<string, 'covered' | 'real' | 'part'>
) => ({ kind: name, columns, by });

const looked = (
  service: string,
  table: string,
  kinds: DataTable['kinds'] = [],
  more: Partial<DataTable> = {}
): DataTable => ({
  service,
  table,
  lookedAt: true,
  kinds,
  open: null,
  held: {},
  ...more,
});

// ---- small: a few callers, two databases, a script and a remote service ----

const smallTables = [
  row('orders', 'active_customers'),
  row('orders', 'address', { 4: 'r' }),
  row('orders', 'card_vault'),
  row('orders', 'customer', { 4: 'r' }),
  row('orders', 'customer_archive', { 4: 'r' }),
  row('orders', 'item', { 4: 'r', 9: 'r' }),
  row('orders', 'price', { 4: 'r' }),
  row('lending', 'borrower', { 7: 'r' }, ['7']),
  row('lending', 'branch', { 9: 'r' }),
  row('lending', 'loan', { 7: 'rcu', 9: 'r' }),
  row('lending', 'payment', { 7: 'r' }),
];
const smallCallers = [
  caller('key:12', 'Order dashboard', 4),
  caller('agent:5', 'Data agent', 4),
  caller('key:13', 'Branch portal', 7, {
    owner: { contactId: 3, name: 'Portal team', deputy: null },
  }),
];
const refused = (id: string, rights: string) => ({
  caller: id,
  rights,
  service: 'orders',
  table: 'card_vault',
  want: 'refusal' as const,
  status: 403,
  result: 'as_it_should' as const,
  at: AT,
});
const answered = (
  id: string,
  rights: string,
  service: string,
  table: string
) => ({
  caller: id,
  rights,
  service,
  table,
  want: 'answer' as const,
  status: 200,
  result: 'as_it_should' as const,
  at: AT,
});

const small: RuleFixture = {
  sheet: {
    version: 'small',
    apis: [
      api(7, 'orders', 'Orders', smallTables),
      api(8, 'lending', 'Branch lending', smallTables),
      whole(11, 'rates', 'Exchange rates', 'rws'),
      whole(12, 'score', 'Risk score', 'nodejs', { 7: { can: 'r' } }),
    ],
    tables: smallTables,
    roles: roles(
      [
        [4, 'Order analyst'],
        [7, 'Branch app'],
        [9, 'Underwriting'],
      ],
      smallCallers
    ),
    callers: smallCallers,
    admins: ADMINS,
    withoutRole: 1,
    hidden: ALL_SEEN,
  },
  data: {
    version: 'small',
    apis: [
      {
        service: 'orders',
        scannedAt: AT,
        coveredByMasking: true,
        waiting: 2,
        deciders: [{ contactId: 5, name: 'Data office', deputy: null }],
        asked: 0,
      },
      {
        service: 'lending',
        scannedAt: AT,
        coveredByMasking: true,
        waiting: 0,
        deciders: [],
        asked: 0,
      },
    ],
    tables: [
      looked('orders', 'address', [
        kind('street_address', ['street'], { 'role:4': 'covered' }),
        kind('postal_code', ['zip'], { 'role:4': 'covered' }),
      ]),
      looked('orders', 'card_vault', [kind('card_number', ['number'], {})]),
      looked('orders', 'customer', [
        kind('person_name', ['full_name'], { 'role:4': 'real' }),
        kind('date_of_birth', ['born'], { 'role:4': 'real' }),
        kind('email', ['mail'], { 'role:4': 'covered' }),
      ]),
      looked(
        'orders',
        'customer_archive',
        [kind('person_name', ['full_name'], { 'role:4': 'covered' })],
        { open: { columns: ['note'], by: { 'role:4': 'real' } } }
      ),
      looked('orders', 'item'),
      looked('orders', 'price'),
      looked('lending', 'borrower', [
        kind('person_name', ['name'], { 'role:7': 'real' }),
        kind('tax_id', ['tax_no'], { 'role:7': 'real' }),
      ]),
      looked('lending', 'loan'),
    ],
    roles: {
      'role:4': { mask: 'a', yes: 0, noReason: 2 },
      'role:7': { mask: 'b', yes: 2, noReason: 0 },
      'role:9': { mask: 'c', yes: 0, noReason: 0 },
    },
    yes: [
      {
        id: 31,
        who: 'role:7',
        service: 'lending',
        kind: 'person_name',
        by: 'Data office',
        saidOn: '2026-12-12',
        until: '2027-03-31',
        stillSo: true,
      },
      {
        id: 32,
        who: 'role:7',
        service: 'lending',
        kind: 'tax_id',
        by: 'Data office',
        saidOn: '2026-12-12',
        until: '2027-03-31',
        stillSo: true,
      },
    ],
    you: { shown: {} },
  },
  week: {
    resource: [
      {
        caller: 'key:12',
        service: 'orders',
        table: 'item',
        read: 180,
        create: 0,
        change: 0,
        delete: 0,
        refused: 5,
        limited: 0,
        failed: 1,
        lastAt: AT,
      },
      {
        caller: 'key:13',
        service: 'lending',
        table: 'loan',
        read: 52,
        create: 6,
        change: 2,
        delete: 0,
        refused: 0,
        limited: 0,
        failed: 0,
        lastAt: AT,
      },
    ],
  },
  tries: {
    day: '2026-12-28',
    state: 'done',
    startedAt: AT,
    endedAt: AT,
    callers: 3,
    allowedOk: 2,
    refusalsOk: 3,
    wrong: 1,
    notTried: 0,
    results: [
      refused('key:12', 'r4'),
      refused('agent:5', 'r4'),
      refused('key:13', 'r7'),
      answered('key:12', 'r4', 'orders', 'item'),
      {
        ...answered('key:13', 'r7', 'lending', 'payment'),
        status: 500,
        result: 'broken',
      },
      { ...refused('nokey', ''), rights: undefined, status: 401 },
    ],
  },
  limits: [[7, { rate: 100, period: 'minute' }]],
};

// ---- large: 14 APIs, 212 tables, 41 callers ----

const LARGE: Array<[label: string, tables: number]> = [
  ['Orders', 8],
  ['Branch locations', 6],
  ['Card payments', 22],
  ['Branch lending', 4],
  ['Customer master', 31],
  ['General ledger', 40],
  ['Staff', 27],
  ['Loan archive', 19],
  ['Marketing', 13],
  ['Mortgage', 24],
  ['Disputes', 18],
];
const LARGE_ROLES: Array<[name: string, callers: number]> = [
  ['Order analyst', 2],
  ['Branch app', 9],
  ['Report', 6],
  ['AI assistant', 5],
  ['Night job', 7],
  ['Partner', 4],
  ['Service desk', 1],
  ['Quality check', 1],
  ['Auditing', 1],
  ['Collections', 1],
  ['Print shop', 1],
  ['Data export', 1],
  ['Monitoring', 1],
  ['Test bench', 1],
];
const NOUNS =
  'account,balance,branch,card,case,contact,contract,customer,document,entry,event,fee,history,invoice,item,letter,limit,note,offer,payment'.split(
    ','
  );
const slug = (label: string) => label.toLowerCase().replace(/ /g, '_');
/** The same "chance" every time. */
const dice = (...seed: number[]) =>
  seed.reduce((n, one) => (n * 31 + one * 17 + 7) % 101, 5);

function largeSheet(
  apis: Array<[string, number]>,
  people: Array<[string, number]>
): Pick<RuleFixture, 'sheet' | 'data'> {
  const tables = apis.flatMap(([label, count], a) =>
    Array.from({ length: count }, (_, t) => {
      const name = `${NOUNS[t % NOUNS.length]}${t < NOUNS.length ? '' : '_old'}`;
      const can: Can = {};
      people.forEach((_who, r) => {
        const open = dice(a, r) % 3 === 0;
        const wide = dice(r, a, 3) % 4 === 0;
        if (open && (wide || dice(a, t, r) % 5 < 2)) {
          can[r + 1] = dice(r, 9) % 7 === 0 ? 'rcu' : 'r';
        }
      });
      return row(slug(label), name, can);
    })
  );
  let id = 0;
  const callers = people.flatMap(([name, count], r) =>
    Array.from({ length: count }, (_, n) =>
      caller(
        `${name === 'AI assistant' ? 'agent' : 'key'}:${++id}`,
        count === 1 ? name : `${name} ${n + 1}`,
        r + 1
      )
    )
  );
  const personal = new Set(['contact', 'customer', 'card', 'letter']);
  return {
    sheet: {
      version: 'large',
      apis: [
        ...apis.map(([label], a) => api(a + 1, slug(label), label, tables)),
        whole(101, 'documents', 'Document store', 'local_file', {
          2: { can: 'r' },
          4: { can: 'r' },
        }),
        whole(102, 'score', 'Risk score', 'nodejs', { 2: { can: 'r' } }),
        whole(103, 'rates', 'Exchange rates', 'rws'),
      ],
      tables,
      roles: roles(
        people.map(([name], r) => [r + 1, name]),
        callers
      ),
      callers,
      admins: ADMINS,
      withoutRole: 0,
      hidden: ALL_SEEN,
    },
    data: {
      version: 'large',
      apis: apis.map(([label]) => ({
        service: slug(label),
        scannedAt: AT,
        coveredByMasking: true,
        waiting: 0,
        deciders: [],
        asked: 0,
      })),
      tables: tables.map(({ service, table, can }) =>
        looked(
          service,
          table,
          personal.has(table)
            ? [
                kind(
                  'person_name',
                  ['name'],
                  Object.fromEntries(
                    Object.keys(can).map(role => [
                      `role:${role}`,
                      +role % 5 === 1 ? 'real' : 'covered',
                    ])
                  )
                ),
              ]
            : []
        )
      ),
      roles: Object.fromEntries(
        people.map((_, r) => [
          `role:${r + 1}`,
          { mask: `m${r}`, yes: 0, noReason: 0 },
        ])
      ),
      yes: [],
      you: { shown: {} },
    },
  };
}

const large: RuleFixture = {
  ...largeSheet(LARGE, LARGE_ROLES),
  week: null,
  tries: null,
  limits: [],
};

/** 300 roles, no two alike. */
const manyRoles: RuleFixture = {
  ...largeSheet(
    LARGE.slice(0, 5),
    Array.from({ length: 300 }, (_, n) => [`Team ${n + 1}`, 1])
  ),
  week: null,
  tries: null,
  limits: [],
};

/** The open part alone: nothing masks, nothing was tried or counted. */
const withoutMasking: RuleFixture = {
  ...small,
  data: null,
  week: null,
  tries: null,
};

/** An administrator whose role names some APIs: rights only, and what is not
 *  theirs is counted. */
const limited: RuleFixture = {
  sheet: {
    ...small.sheet,
    version: 'limited',
    apis: small.sheet.apis.filter(({ service }) => service === 'orders'),
    tables: smallTables.filter(({ service }) => service === 'orders'),
    admins: 2,
    hidden: { apis: 3, roles: 0, callers: 0 },
  },
  data: null,
  week: null,
  tries: null,
  limits: [],
};

export const RULE_FIXTURES = {
  small,
  large,
  roles: manyRoles,
  plain: withoutMasking,
  limited,
} satisfies Record<string, RuleFixture>;
export type RuleFixtureName = keyof typeof RULE_FIXTURES;

/** The sheet of a fixture, ready to be asked. */
export function bookOf({
  sheet,
  data,
  week,
  tries,
  limits,
}: RuleFixture): RuleBook {
  return new RuleBook({
    sheet: sheetFrom(sheet),
    rights: rightsFrom([sheet]),
    values: data && valuesFrom(data),
    calls: week && callsFromWeek(week),
    tries: tries && triesFrom(tries),
    limits: new Map(limits),
    tables: new Map(
      [...tablesFrom([sheet])].map(([service, names]) => [
        service,
        { state: 'ready', names },
      ])
    ),
  });
}
