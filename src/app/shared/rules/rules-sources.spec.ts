import type { RoleAccess } from 'src/app/adf-data-explorer/table-readers';
import { realValues, valuesCaller } from '../access/real-values.fixture';
import { mapSnakeToCamel } from '../utilities/case';
import { RuleBook } from './rule-book';
import {
  rightsFromRoles,
  sheetFromRoles,
  valuesFromCallers,
} from './rules-from-roles';
import {
  RuleSheetAnswer,
  rightsFrom,
  sheetFrom,
  valuesFrom,
} from './rules-from-server';
import { bookOf, RULE_FIXTURES } from './rules.fixture';
import type { Api } from './rules.types';
import { NOTHING_MASKS } from '../access/real-values';

interface Case {
  name: string;
  rows: Array<{
    service_id: number | null;
    component: string;
    verb_mask: number;
    requestor_mask: number;
    filters: unknown[];
  }>;
  apis: Record<string, object>;
  tables: Record<string, string>;
  filtered: string[];
}
const cases: {
  services: Array<{ id: number; name: string; kind: string; tables: string[] }>;
  cases: Case[];
  // eslint-disable-next-line @typescript-eslint/no-var-requires
} = require('./rule-cases.json');

const ROLE = 4;
const names = new Map(cases.services.map(({ id, name }) => [id, name]));
const apis = cases.services.map(
  ({ id, name, kind }): Api => ({
    id,
    name,
    label: name,
    type: '',
    kind: kind as Api['kind'],
    on: true,
    tables: null,
  })
);
const tables = new Map(cases.services.map(s => [s.name, s.tables]));

const roleOf = ({ rows }: Case): RoleAccess => ({
  id: ROLE,
  name: 'Role',
  active: true,
  rows: rows.map(row => ({
    service: row.service_id === null ? null : (names.get(row.service_id) ?? ''),
    component: row.component,
    verbMask: row.verb_mask,
    requestorMask: row.requestor_mask,
    filtered: row.filters.length > 0,
  })),
});

/** The answer the server owes for a case, as it arrives in the interface. */
const answerOf = (one: Case): RuleSheetAnswer =>
  mapSnakeToCamel({
    version: '1',
    apis: cases.services.map(({ id, name, kind, tables: list }) => ({
      service_id: id,
      service: name,
      label: name,
      type: '',
      kind,
      is_active: true,
      tables: kind === 'tables' ? list.length : null,
      tables_known: true,
      roles: name in one.apis ? { [ROLE]: one.apis[name] } : {},
    })),
    tables: cases.services.flatMap(({ name, tables: list }) =>
      list.map(table => {
        const can = one.tables[`${name}.${table}`];
        return {
          service: name,
          table,
          can: can ? { [ROLE]: can } : {},
          filtered: one.filtered.includes(`${name}.${table}`)
            ? [`${ROLE}`]
            : [],
        };
      })
    ),
    other: one.rows
      .filter(({ component }) => /^_(?!table)/.test(component))
      .map(row => ({
        service: names.get(row.service_id ?? 0) ?? '',
        component: row.component,
        can: { [ROLE]: 'r' },
      })),
    roles: [],
    callers: [],
    admins: [],
    without_role: 0,
    hidden: { apis: 0, roles: 0, callers: 0 },
  }) as unknown as RuleSheetAnswer;

describe('one answer from two sources', () => {
  it.each(cases.cases.map((one): [string, Case] => [one.name, one]))(
    '%s',
    (_, one) => {
      const server = rightsFrom([answerOf(one)]);
      const roles = rightsFromRoles([roleOf(one)], tables);
      const known = sheetFrom(answerOf(one)).apis;
      for (const api of apis) {
        for (const table of tables.get(api.name) ?? []) {
          expect([table, roles.reach(ROLE, api, table)]).toEqual([
            table,
            server.reach(ROLE, api, table),
          ]);
        }
        expect(roles.reach(ROLE, api, null)).toEqual(
          server.reach(ROLE, api, null)
        );
        const { names: _names, ...worked } = {
          names: null,
          ...roles.span(ROLE, api),
        };
        const { names: _none, ...said } = {
          names: null,
          ...server.span(ROLE, known.find(({ id }) => id === api.id) ?? api),
        };
        expect([api.name, worked]).toEqual([api.name, said]);
      }
    }
  );
});

describe('rights from roles, while a list of tables is not read', () => {
  const span = (index: number, api = apis[0]) =>
    rightsFromRoles([roleOf(cases.cases[index])], new Map()).span(ROLE, api);

  it('counts the tables that are named', () => {
    expect(span(0)).toMatchObject({
      of: null,
      counts: { read: 1, create: 0, change: 0, delete: 0 },
      names: ['item'],
    });
  });

  it('says every table for a wildcard, and never a number', () => {
    expect(span(2)).toMatchObject({
      of: null,
      counts: { read: 'all' },
      names: null,
    });
  });
});

describe('the sheet from roles', () => {
  const facts = {
    roles: [
      roleOf(cases.cases[0]),
      { ...roleOf(cases.cases[0]), id: 5, active: false },
    ],
    keys: [
      { id: 12, name: 'Shop', active: true, roleId: 4 },
      { id: 13, name: 'Old shop', active: true, roleId: 5 },
      { id: 14, name: 'Loose', active: true, roleId: null },
    ],
    agents: [{ id: 5, name: 'Helper', active: true, roleId: 4 }],
    people: [{ id: 9, name: 'Somebody', active: true, roleIds: [4, 4] }],
    admins: null,
    servers: [],
    apis,
  } as unknown as Parameters<typeof sheetFromRoles>[0];

  it('names callers as the server does and gives equal rights one mark', () => {
    const { roles, withoutRole, adminCount } = sheetFromRoles(facts);
    expect(roles[0].callers.map(({ id }) => id)).toEqual([
      'key:12',
      'agent:5',
      'person:9:4',
    ]);
    expect(roles[0].rights).toBe(roles[1].rights);
    expect(roles[1].callers[0]).toMatchObject({ on: true, works: false });
    expect(withoutRole).toBe(1);
    expect(adminCount).toBeNull();
  });
});

describe('values', () => {
  it('has nothing to say where nothing masks', () => {
    expect(valuesFromCallers(NOTHING_MASKS)).toBeNull();
  });

  it('tells what is known, open and held apart, and gives the reasons', () => {
    const book = bookOf(RULE_FIXTURES.small);
    const orders = book.api('orders') as Api;
    expect(book.rule('role:4', orders, 'customer')?.values).toMatchObject({
      real: ['person_name', 'date_of_birth'],
      covered: [{ kind: 'email', style: null }],
      reasons: true,
      yes: [],
    });
    expect(
      book.rule('role:4', orders, 'customer_archive')?.values
    ).toMatchObject({
      real: [],
      open: [{ table: 'customer_archive', column: 'note' }],
    });
    const lending = book.api('lending') as Api;
    expect(
      book.rule('key:13', lending, 'borrower')?.values?.yes.map(y => y.kind)
    ).toEqual(['person_name', 'tax_id']);
  });

  it('counts to check what reaches somebody, the rest apart', () => {
    const book = bookOf(RULE_FIXTURES.small);
    const orders = book.api('orders') as Api;
    const note = {
      service: 'orders',
      table: 'customer_archive',
      column: 'note',
    };
    expect(book.toCheck(orders)).toEqual({ now: [note], later: [] });
    expect(book.toCheck(orders, 'customer').now).toEqual([]);

    // The list of callers knows which of them are probably personal.
    const key = valuesCaller('key', 12, { roleId: 4, waiting: [] });
    const known = new RuleBook({
      ...book.facts,
      values: valuesFrom(RULE_FIXTURES.small.data!, realValues([key])),
    });
    expect(known.toCheck(orders)).toEqual({ now: [], later: [note] });
    expect(
      known.rule('role:4', orders, 'customer_archive')?.values?.open
    ).toEqual([]);
  });

  it('answers whether somebody reads a table, with its columns by name', () => {
    const book = bookOf(RULE_FIXTURES.small);
    const orders = book.api('orders') as Api;
    expect(book.canRead('key:12', orders, 'customer')).toMatchObject({
      reads: true,
      covered: ['mail'],
      real: ['full_name', 'born'],
      open: [],
    });
    expect(book.canRead('key:12', orders, 'customer_archive')?.open).toEqual([
      'note',
    ]);
    expect(book.canRead('key:12', orders, 'card_vault')).toMatchObject({
      reads: false,
      covered: [],
    });
    expect(book.canRead('key:99', orders, 'customer')).toBeNull();
  });

  it('does not count a column as covered of which nothing arrives', () => {
    const book = bookOf(RULE_FIXTURES.small);
    const orders = book.api('orders') as Api;
    const role = Number(book.rule('key:12', orders, 'customer')?.who.slice(5));
    const mail = {
      name: 'mail',
      class: 'email',
      gets: 'masked' as const,
      format: 'null',
      example: null,
      exception: true,
    };
    const callers = realValues([
      valuesCaller('key', 12, {
        roleId: role,
        reads: [{ service: 'orders', table: 'customer', columns: [mail] }],
      }),
    ]);
    const known = new RuleBook({
      ...book.facts,
      values: valuesFrom(RULE_FIXTURES.small.data!, callers),
    });
    expect(known.canRead('key:12', orders, 'customer')).toMatchObject({
      covered: [],
      real: ['full_name', 'born'],
    });
  });

  it('counts calls of a table apart from all of a caller', () => {
    const book = bookOf(RULE_FIXTURES.small);
    const orders = book.api('orders') as Api;
    const key = [{ id: 'key:12' }];
    expect(book.calls(key)?.read).toBe(180);
    expect(book.calls(key, orders, 'item')?.refused).toBe(5);
    expect(book.calls(key, orders, 'customer')?.read).toBe(0);
  });

  it('knows whether anybody has looked in a database', () => {
    const { data } = RULE_FIXTURES.small;
    const book = valuesFrom(data!);
    expect(book.api('orders')?.looked).toBe(true);
    // The search ended without a table: it was not reached.
    const none = { ...data!, tables: [] };
    expect(valuesFrom(none).api('orders')?.looked).toBe(false);
  });

  it('takes only a yes to real values for a reason', () => {
    const { sheet, data, ...rest } = RULE_FIXTURES.small;
    const [first, second] = data!.yes;
    const yes = [
      { ...first, answer: 'covered' },
      { ...second, answer: 'real' },
    ];
    const book = bookOf({ sheet, data: { ...data!, yes }, ...rest });
    expect(
      book
        .rule('key:13', book.api('lending') as Api, 'borrower')
        ?.values?.yes.map(({ kind }) => kind)
    ).toEqual(['tax_id']);
  });

  it('a column that is held back counts as covered, with its own word', () => {
    const { sheet, data, ...rest } = RULE_FIXTURES.small;
    const tables = data!.tables.map(table =>
      table.table === 'item'
        ? { ...table, held: { 'role:9': ['misc'] } }
        : table
    );
    const book = bookOf({ sheet, data: { ...data!, tables }, ...rest });
    expect(
      book.rule('role:9', book.api('orders') as Api, 'item')?.values
    ).toMatchObject({
      real: [],
      open: [],
      held: [{ table: 'item', column: 'misc' }],
    });
  });

  it('waits for nobody where a caller was left out of a decided column', () => {
    const { data } = RULE_FIXTURES.small;
    const tables = data!.tables.map(table =>
      table.table === 'item'
        ? {
            ...table,
            open: { columns: ['misc'], by: {} },
            held: { 'role:9': ['misc', 'color'] },
          }
        : table
    );
    const values = (decides: boolean) =>
      valuesFrom({ ...data!, tables }, { ...realValues([]), decides }).of(
        'role:9',
        'orders',
        'item'
      );
    expect(values(true)).toMatchObject({
      held: [{ column: 'misc' }],
      left: [{ column: 'color' }],
    });
    // A server without answers for one caller only holds back what waits.
    expect(values(false)).toMatchObject({
      held: [{ column: 'misc' }, { column: 'color' }],
      left: [],
    });
  });

  it('says nothing of a column that somebody left empty for one caller', () => {
    const table = {
      service: 'orders',
      table: 'item',
      columns: [
        ['mail', 'email', 'null', null],
        ['tax_no', 'national_id', 'redact', '••••'],
      ].map(([name, kind, format, example]) => ({
        name: name as string,
        class: kind,
        gets: 'masked' as const,
        format,
        example,
        exception: true,
      })),
    };
    const callers = realValues([
      valuesCaller('key', 1, { roleId: 9, reads: [table] }),
    ]);
    const { data } = RULE_FIXTURES.small;
    const by = { 'role:9': 'covered' as const };
    const sheet = {
      ...data!,
      tables: [
        {
          service: 'orders',
          table: 'item',
          lookedAt: true,
          kinds: [
            { kind: 'email', columns: ['mail'], by },
            { kind: 'national_id', columns: ['tax_no'], by },
          ],
        },
      ],
    };
    for (const book of [
      valuesFrom(sheet, callers),
      valuesFromCallers(callers),
    ]) {
      expect(book?.of('role:9', 'orders', 'item')).toMatchObject({
        covered: [{ kind: 'national_id' }],
        left: [{ column: 'mail' }],
        held: [],
      });
    }
  });

  it('says of each column which of the three arrives, and whether it waits', () => {
    const { data } = RULE_FIXTURES.small;
    const who = 'role:9';
    const book = valuesFrom({
      ...data!,
      roles: { ...data!.roles, [who]: { mask: 'x', yes: 0, noReason: 0 } },
      tables: [
        {
          service: 'orders',
          table: 'item',
          lookedAt: true,
          kinds: [
            {
              kind: 'email',
              columns: ['mail', 'other_mail', 'work_mail', 'lost_mail'],
              by: { [who]: 'part' },
            },
          ],
          open: { columns: ['ref', 'plan', 'note'], by: { [who]: 'covered' } },
          part: { [who]: ['mail', 'other_mail', 'lost_mail'] },
          held: { [who]: ['ref', 'plan'] },
          nothing: { [who]: ['note', 'owner_id', 'lost_mail'] },
          numbers: ['ref', 'owner_id'],
          empty: { [who]: ['other_mail'] },
        },
      ],
    });
    const got = Object.fromEntries(
      (book.columns?.('orders', 'item') ?? []).map(({ column, gets }) => {
        const { way, waits } = gets(who) ?? {};
        return [column, `${way}${waits ? ', waits' : ''}`];
      })
    );
    expect(got).toEqual({
      mail: 'covered',
      other_mail: 'nothing',
      // Of the same kind, and for this caller each as it was chosen.
      work_mail: 'stored',
      lost_mail: 'nothing',
      // Another number in place of an id is a cover, decided or not.
      ref: 'covered, waits',
      owner_id: 'covered',
      plan: 'nothing, waits',
      note: 'nothing',
    });
    expect(book.waits?.('orders').map(({ column }) => column.column)).toEqual([
      'ref',
      'plan',
    ]);
  });

  it('counts an undecided column that is covered and leaves nothing', () => {
    const { data } = RULE_FIXTURES.small;
    const who = 'role:9';
    const values = valuesFrom({
      ...data!,
      roles: { ...data!.roles, [who]: { mask: 'x', yes: 0, noReason: 0 } },
      tables: [
        {
          service: 'orders',
          table: 'item',
          lookedAt: true,
          kinds: [],
          open: { columns: ['ref', 'plan', 'note'], by: { [who]: 'part' } },
          part: { [who]: ['ref', 'plan'] },
          empty: { [who]: ['ref'] },
        },
      ],
    });
    expect(values.of(who, 'orders', 'item')).toMatchObject({
      left: [{ column: 'ref' }],
      open: [{ column: 'note' }],
    });
  });
});
