import type { CallerColumn } from '../shared/access/caller-columns';
import { tableColumn } from '../shared/access/caller-columns';
import type { ScannedValue } from '../shared/access/one-record';
import { DraftCaller, RowFilter, emptyAccess, newCaller } from './draft-model';
import { neededBy } from './needed-columns';

const TABLES = ['dbo.orders', 'dbo.customers', 'dbo.sites'];
/** Foreign keys as a scan says them. */
const LINKS: Record<string, Record<string, string>> = {
  'dbo.orders': { customer_id: 'customers.id' },
};
const COLUMNS: Record<string, string[]> = {
  'dbo.orders': ['id', 'customer_id', 'region'],
  'dbo.customers': ['id', 'city'],
  'dbo.sites': ['id'],
};

const scanned = (table: string) =>
  COLUMNS[table].map(column =>
    tableColumn(
      {
        table,
        column,
        verdict: 'clear',
        stands: 'decide',
        key: LINKS[table]?.[column]
          ? { kind: 'foreign', ref: LINKS[table][column] }
          : null,
      } as unknown as ScannedValue,
      'shop',
      table
    )
  );

const callerWith = (
  tables: Record<string, RowFilter[]>,
  before: Record<string, RowFilter[]> = {}
): DraftCaller => {
  const access = (from: Record<string, RowFilter[]>) => ({
    shop: {
      ...emptyAccess(),
      tables: Object.fromEntries(
        Object.entries(from).map(([table, filters]) => [
          table,
          { verbs: ['read' as const], filters },
        ])
      ),
    },
  });
  return newCaller(3, {
    name: 'Board',
    access: access(tables),
    before: access(before),
  });
};

const needs = (
  caller: DraftCaller,
  decided: string[] = [],
  known = true
): string[] =>
  neededBy([caller], {
    tables: () => TABLES,
    looked: (_, table) => (known ? scanned(table) : null),
    arriving: (_, __, table) =>
      known
        ? COLUMNS[table].map(
            name =>
              ({
                name,
                undecided: true,
                gets: decided.includes(`${table}.${name}`) ? 'real' : 'held',
                chosen: decided.includes(`${table}.${name}`),
              }) as CallerColumn
          )
        : null,
    isNew: (one, api, table) => !one.before[api]?.tables[table],
  }).map(
    ({ ref, who, by, columns }) =>
      `${ref} ${who} ${by}: ${columns.map(c => `${c.table}.${c.column}`).join()}`
  );

const by = (name: string, value = '3'): RowFilter => ({
  name,
  operator: '=',
  value,
});

describe('columns that a draft needs before anybody has decided', () => {
  it('names the column of a condition, once', () => {
    const caller = callerWith({ 'dbo.orders': [by('Region'), by('region')] });
    expect(needs(caller)).toEqual(['3 Board rows: dbo.orders.region']);
    expect(needs(caller, ['dbo.orders.region'])).toEqual([]);
  });

  it('names both ends of a link between two tables it reads', () => {
    const caller = callerWith({ 'dbo.orders': [], 'dbo.customers': [] });
    expect(needs(caller)).toEqual([
      '3 Board links: dbo.orders.customer_id,dbo.customers.id',
    ]);
    expect(needs(caller, ['dbo.orders.customer_id'])).toEqual([
      '3 Board links: dbo.customers.id',
    ]);
    expect(
      needs(caller, ['dbo.orders.customer_id', 'dbo.customers.id'])
    ).toEqual([]);
  });

  it('says nothing of a link to a table that it does not read', () => {
    expect(needs(callerWith({ 'dbo.orders': [], 'dbo.sites': [] }))).toEqual(
      []
    );
  });

  it('says nothing of what the draft leaves as it is', () => {
    const now = { 'dbo.orders': [by('region')], 'dbo.customers': [] };
    expect(needs(callerWith(now, now))).toEqual([]);
    // Another condition on a table it reads already.
    expect(
      needs(callerWith({ ...now, 'dbo.orders': [by('region', '4')] }, now))
    ).toEqual(['3 Board rows: dbo.orders.region']);
  });

  it('says nothing while nobody has looked at the columns', () => {
    expect(
      needs(callerWith({ 'dbo.orders': [by('region')] }), [], false)
    ).toEqual([]);
  });
});
