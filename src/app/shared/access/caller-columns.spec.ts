import {
  SaidColumn,
  TableColumn,
  getsFor,
  arrivesIn,
  givesPersonal,
  inOrder,
  listOf,
  placesIn,
  presetOf,
  waysOf,
  withOpen,
} from './caller-columns';
import type { Way } from './what-arrives';

const COLUMNS: TableColumn[] = [
  { id: 's.t.status', name: 'status', kind: null, stands: 'plain' },
  {
    id: 's.t.born',
    name: 'born',
    kind: 'date_of_birth',
    stands: 'personal',
    format: 'year',
    formats: [
      { format: 'year', example: '1984' },
      { format: 'null', example: null },
    ],
    why: 'looks like a date of birth',
  },
  { id: 's.t.ref', name: 'ref', kind: null, stands: 'decide' },
];
const said = (column: string, more: Partial<SaidColumn>): SaidColumn => ({
  role: 'r1',
  service: 's',
  table: 't',
  column,
  id: `s.t.${column}`,
  class: null,
  undecided: false,
  why: null,
  now: 'real',
  gets: 'real',
  decided: false,
  choices: [],
  ...more,
});
const none = () => null;
const list = (
  ways: Record<string, Way> = {},
  now: SaidColumn[] | null = null
) => listOf(COLUMNS, now, ({ name }) => ways[name] ?? null);
const short = (columns: ReturnType<typeof list>) =>
  columns.map(({ name, gets }) => `${name} ${gets}`);

describe('the columns of one caller', () => {
  it('covers personal data and holds back what is undecided at first', () => {
    expect(short(list())).toEqual(['status real', 'born covered', 'ref held']);
  });

  it('puts undecided ones on top and folds the plain ones', () => {
    const { asked, rest } = inOrder(list());
    expect(asked.map(({ name }) => name)).toEqual(['ref', 'born']);
    expect(rest.map(({ name }) => name)).toEqual(['status']);
    // One that somebody chose is not folded away.
    expect(inOrder(list({ status: 'nothing' })).rest).toEqual([]);
  });

  it('starts from what somebody gets who is there already', () => {
    const now = [
      said('born', { class: 'date_of_birth', now: 'real' }),
      said('ref', { undecided: true, now: 'real' }),
      said('status', { now: 'held', gets: 'held' }),
    ];
    expect(short(list({}, now))).toEqual([
      'status held',
      'born real',
      'ref real',
    ]);
    const [, born, ref] = list({ born: 'covered', ref: 'nothing' }, now);
    expect([born.gets, ref.gets]).toEqual(['covered', 'held']);
    // It had the values before, so nobody is asked why.
    expect(givesPersonal(list({ born: 'stored' }, now)[1])).toBe(false);
    expect(givesPersonal(list({ born: 'stored' })[1])).toBe(true);
  });

  it('lists a column that only the server knows', () => {
    const now = [said('late', { undecided: true })];
    expect(listOf(COLUMNS, now, none).map(({ name }) => name)).toContain(
      'late'
    );
  });

  it('offers nothing but what the server takes', () => {
    const [, born, ref] = list();
    expect(born.choices.map(({ gets }) => gets)).toEqual([
      'real',
      'covered',
      'format:null',
    ]);
    expect(ref.choices.map(({ gets }) => gets)).toEqual(['real', 'held']);
    // Without a kind it has no form to be covered in.
    expect(getsFor('covered', ref.choices)).toBe('held');
  });

  it('shows how a value arrives', () => {
    const [status, born, ref] = list();
    expect(arrivesIn({ ...status, value: 'open' })).toEqual({
      as: 'text',
      text: 'open',
    });
    expect(arrivesIn(status)).toEqual({ as: 'stored' });
    expect(arrivesIn(born)).toEqual({
      as: 'part',
      text: '1984',
      format: 'year',
    });
    expect(arrivesIn(ref)).toEqual({ as: 'nothing', waits: true });
    // Chosen on purpose, the same waits for nobody.
    expect(arrivesIn(list({ ref: 'nothing' })[2])).toEqual({ as: 'nothing' });
  });

  it('sends what is held back on purpose as a decision', () => {
    const choices: SaidColumn['choices'] = [
      { gets: 'real', format: null, example: null },
      { gets: 'held', format: 'held', example: '***' },
    ];
    const nothing = {
      gets: 'format:nothing' as const,
      format: 'held',
      example: '***',
    };
    const now = [
      said('ref', {
        undecided: true,
        now: 'held',
        gets: 'held',
        choices,
        nothing,
      }),
    ];
    expect(list({}, now)[2]).toMatchObject({ gets: 'held', chosen: false });
    expect(list({ ref: 'nothing' }, now)[2]).toMatchObject({
      gets: 'format:nothing',
      chosen: true,
    });
    // Nobody chose anything: it goes on waiting.
    expect(presetOf({ stands: 'decide' }, [...choices, nothing])).toBe('held');
    // A server that cannot keep it has the one word for both.
    const older = [said('ref', { undecided: true, gets: 'held', choices })];
    expect(list({ ref: 'nothing' }, older)[2].gets).toBe('held');
  });

  it('names another number in place of an id as covered', () => {
    const [id] = listOf(
      [{ id: 's.t.ref', name: 'ref', kind: null, stands: 'decide' }],
      [
        said('ref', {
          undecided: true,
          now: 'held',
          gets: 'held',
          choices: [
            { gets: 'real', format: null, example: null },
            { gets: 'held', format: 'number', example: '-48213' },
          ],
        }),
      ],
      none
    );
    expect(waysOf(id.choices)).toEqual(['stored', 'covered']);
    expect(arrivesIn(id)).toMatchObject({ as: 'covered', waits: true });
  });
});

describe('what is undecided in all tables of a caller', () => {
  const NUMBER = [
    { gets: 'real' as const, format: null, example: null },
    { gets: 'held' as const, format: 'number', example: '-48213' },
  ];
  const open = (table: string, column: string, more = {}) =>
    said(column, {
      table,
      id: `s.${table}.${column}`,
      undecided: true,
      now: 'held',
      gets: 'held',
      ...more,
    });
  const at = (
    table: string,
    now: SaidColumn[],
    ways: Record<string, Way> = {}
  ) => ({
    api: 's',
    table,
    columns: listOf([], now, ({ name }) => ways[name] ?? null),
  });

  it('asks about an id once for all tables that hold it', () => {
    const lines = withOpen([
      at('orders', [
        open('orders', 'id', { choices: NUMBER }),
        open('orders', 'member_id', { choices: NUMBER }),
        said('ssn', { table: 'orders', class: 'us_ssn' }),
      ]),
      at('visits', [
        open('visits', 'id', { choices: NUMBER }),
        open('visits', 'member_id', { choices: NUMBER }),
        said('email', { table: 'visits', class: 'email' }),
      ]),
    ]);
    // `id` alone is another number in every table.
    expect(lines.map(({ name }) => name)).toEqual([
      'id',
      'member_id',
      'visits.id',
      'ssn',
    ]);
    const here = { api: 's', table: 'orders' };
    expect(placesIn(lines, ['member_id'], here).map(one => one.table)).toEqual([
      'orders',
      'visits',
    ]);
    expect(placesIn(lines, ['ssn'], here)).toEqual([
      { ...here, column: 'ssn' },
    ]);
    expect(waysOf(lines[1].choices)).toEqual(['stored', 'covered']);
  });

  it('leaves two questions where the choices differ', () => {
    const lines = withOpen([
      at('orders', [open('orders', 'ref', { choices: NUMBER })]),
      at('visits', [open('visits', 'ref')]),
    ]);
    expect(lines.map(({ name }) => name)).toEqual(['ref', 'visits.ref']);
  });

  it('is answered when all of them are, and leaves out what was before', () => {
    const both = (ways: Record<string, Way>) =>
      withOpen([
        at('orders', [open('orders', 'ref')], { ref: 'nothing' }),
        at('visits', [open('visits', 'ref')], ways),
      ]);
    expect(both({})[0].chosen).toBe(false);
    expect(both({ ref: 'nothing' })[0].chosen).toBe(true);
    const settled = open('visits', 'ref', { decided: true });
    expect(withOpen([at('orders', []), at('visits', [settled])])).toEqual([]);
  });
});
