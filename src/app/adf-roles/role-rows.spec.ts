import { canCall } from 'src/app/shared/access/access-rule';
import {
  ACTIONS,
  EVERYTHING,
  EVERY_TABLE,
  RoleRow,
  fitsTicks,
  lineFor,
  pathMeaning,
  pointlessBecause,
  sortPaths,
  tablePath,
  tick,
} from './role-rows';

const row = (
  component: string,
  verbMask = 1,
  more: Partial<RoleRow> = {}
): RoleRow => ({
  service: 'claims',
  component,
  verbMask,
  requestorMask: 1,
  ...more,
});
const ticks = (rows: RoleRow[], path: string, api: string | null = 'claims') =>
  lineFor(rows, api, path).ticks;

/** The rows after a tick, as the form ends up with them. */
function after(rows: RoleRow[], path: string, action: string, on: boolean) {
  const mask = ACTIONS.find(a => a.name === action)?.mask ?? 0;
  const { change, add } = tick(rows, 'claims', path, mask, on);
  const next = rows
    .map(r => {
      const found = change.find(c => c.row === r);
      return found ? { ...r, verbMask: found.verbMask } : r;
    })
    .filter(r => r.verbMask);
  return add ? [...next, row(add.component, add.verbMask)] : next;
}

describe('ticks of a role', () => {
  it('shows what a table row allows', () => {
    const rows = [row('_table/claims/*', 1 | 8)];
    expect(ticks(rows, tablePath('claims'))).toEqual([
      'on',
      'off',
      'some',
      'off',
    ]);
    expect(ticks(rows, tablePath('members'))).toEqual(Array(4).fill('off'));
  });

  it('tells the list of a table from its single records', () => {
    const rows = [row('_table/members/')];
    expect(ticks(rows, tablePath('members'))[0]).toBe('list');
    const full = after(rows, tablePath('members'), 'read', true);
    expect(ticks(full, tablePath('members'))[0]).toBe('on');
  });

  it('locks what a wider row allows, and names that row', () => {
    const rows = [row(EVERY_TABLE), row('_table/claims/*', 2)];
    const line = lineFor(rows, 'claims', tablePath('claims'));
    expect(line.ticks).toEqual(['wide', 'on', 'off', 'off']);
    expect(line.from).toBe(EVERY_TABLE);
    expect(lineFor([row('*', 31)], 'claims', EVERY_TABLE).from).toBe('*');
  });

  it('adds the verb to every row of the table, so that it works', () => {
    const rows = [row('_table/claims'), row('_table/claims/*')];
    const next = after(rows, tablePath('claims'), 'create', true);
    expect(next).toHaveLength(2);
    expect(canCall(next, 'claims', 'POST', '_table/claims')).toBe(true);
  });

  it('takes the rows away with the last verb', () => {
    const rows = [row('_table/claims'), row('_table/claims/*', 3)];
    const next = after(rows, tablePath('claims'), 'read', false);
    expect(next).toEqual([row('_table/claims/*', 2)]);
    expect(after(next, tablePath('claims'), 'create', false)).toEqual([]);
  });

  it('keeps what a row for every API gave when the first own row is added', () => {
    const all = row('*', 1, { service: null });
    expect(ticks([all], tablePath('claims'))[0]).toBe('wide');
    const next = after([all], tablePath('claims'), 'create', true);
    expect(canCall(next, 'claims', 'GET', '_table/claims/1')).toBe(true);
    expect(canCall(next, 'claims', 'POST', '_table/claims')).toBe(true);
  });

  it('works for every API at once', () => {
    const all = row('*', 1, { service: null });
    expect(ticks([all], EVERYTHING, null)).toEqual(['on', 'off', 'off', 'off']);
    expect(lineFor([all], null, EVERYTHING).from).toBeNull();
  });

  it('leaves rows for scripts alone', () => {
    const script = row('_table/claims/*', 31, { requestorMask: 2 });
    expect(ticks([script], tablePath('claims'))[0]).toBe('off');
    expect(
      tick([script], 'claims', tablePath('claims'), 1, true).change
    ).toEqual([]);
  });
});

describe('rows the ticks cannot show', () => {
  it.each([
    [row('_table/claims/*'), true],
    [row('*', 1, { service: null }), true],
    [row('_table/*', 1, { service: null }), false],
    [row('_schema/*'), false],
    [row('_table/claims/*', 1, { filtered: true }), false],
    [row('_table/claims/*', 1, { requestorMask: 3 }), true],
    [row('_table/claims/*', 1, { requestorMask: 2 }), false],
    [row('_table/'), true],
    [row('_table/', 3), false],
    [row('_schema/claims/*'), true],
    [row('_schema/members/*'), false],
  ])('%j: %s', (path, fits) =>
    expect(fitsTicks(path, [row('_table/claims/*')])).toBe(fits)
  );
});

describe('rows without effect', () => {
  it('names the wider row that already allows the same', () => {
    const rows = [row('*', 31), row('_table/claims/*', 1)];
    expect(pointlessBecause(rows, 1)).toBe('*');
    expect(pointlessBecause(rows, 0)).toBeNull();
  });

  it('says nothing when the narrower row adds a verb', () => {
    expect(
      pointlessBecause([row(EVERY_TABLE), row('_table/claims/*', 3)], 1)
    ).toBeNull();
  });

  it('knows that a row without a star decides alone', () => {
    const list = row('_table/claims', 1);
    expect(pointlessBecause([row(EVERY_TABLE, 3), list], 1)).toBeNull();
    expect(pointlessBecause([row(EVERY_TABLE, 1), list], 1)).toBe(EVERY_TABLE);
  });

  it('points at the second of two equal rows only', () => {
    const rows = [row('_table/claims/*'), row('_table/claims/*')];
    expect([0, 1].map(i => pointlessBecause(rows, i))).toEqual([
      null,
      '_table/claims/*',
    ]);
  });

  it('says nothing about filters, other APIs or other callers', () => {
    const narrow = row('_table/claims/*');
    const check = (wide: RoleRow, own = narrow) =>
      pointlessBecause([wide, own], 1);
    expect(check(row('*', 31, { filtered: true }))).toBeNull();
    expect(check(row('*', 31), { ...narrow, filtered: true })).toBeNull();
    expect(check(row('*', 31, { service: 'lending' }))).toBeNull();
    expect(check(row('*', 31, { service: null }))).toBeNull();
    expect(check(row('*', 31, { requestorMask: 2 }))).toBeNull();
  });
});

describe('paths', () => {
  it('lists tables before their structure, records before the list', () => {
    expect(
      sortPaths([
        '',
        '*',
        '_spec',
        '_schema/',
        '_schema/*',
        '_schema/loan/',
        '_table/',
        '_table/*',
        '_table/loan/',
        '_table/loan/*',
      ])
    ).toEqual([
      '',
      '*',
      '_table/*',
      '_table/',
      '_table/loan/*',
      '_table/loan/',
      '_schema/*',
      '_schema/',
      '_schema/loan/',
      '_spec',
    ]);
  });

  it.each([
    ['', 'root'],
    ['*', 'everything'],
    ['_table/', 'table.all'],
    ['_table/*', 'table.allStar'],
    ['_table/loan', 'table.one'],
    ['_table/loan/', 'table.one'],
    ['_table/Appeal Letters/*', 'table.oneStar'],
    ['_schema/loan/*', 'schema.oneStar'],
    ['reports/', 'folder'],
    ['reports/*', 'folderStar'],
    ['environment', null],
  ])('explains %s', (path, meaning) => {
    expect(pathMeaning(path)).toBe(meaning);
  });
});
