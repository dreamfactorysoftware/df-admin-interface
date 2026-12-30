import type { Say } from 'src/app/shared/rules/say';
import { listed } from 'src/app/shared/rules/sentence';
import type { CallerColumn } from 'src/app/shared/access/caller-columns';
import {
  DraftCaller,
  DraftColumn,
  RowFilter,
  placeOf,
  tablesOf,
} from './draft-model';

/** A column that a draft needs for more than showing it. */
export interface NeededAt {
  api: string;
  table: string;
  column: string;
}

/** Columns of one caller that wait for a decision and are needed before it:
 *  `rows`: a condition says by them which rows come. `links`: they lead from
 *  one table it reads to another one. */
export interface Needed {
  ref: number;
  who: string;
  by: 'rows' | 'links';
  columns: NeededAt[];
}

/** What is known of the tables of a draft. No row is read for it. */
export interface NeededFrom {
  tables(api: string): readonly string[];
  /** Null: no scan has read them. */
  looked(api: string, table: string): readonly DraftColumn[] | null;
  /** The same as this caller gets them; null while that is not known. */
  arriving(
    caller: DraftCaller,
    api: string,
    table: string
  ): readonly CallerColumn[] | null;
  /** The draft gives something new of it. */
  isNew(caller: DraftCaller, api: string, table: string): boolean;
}

/** Nothing of it arrives as stored, and nobody has said so. */
const waits = (one: CallerColumn): boolean =>
  one.gets === 'held' && one.undecided && !one.chosen && !one.decided;

const isSame = (a: string, b: string): boolean =>
  a.toLowerCase() === b.toLowerCase();
/** A database can put the name of its schema in front: "dbo.orders". */
const isTable = (table: string, named: string): boolean =>
  isSame(table, named) ||
  isSame(table.split('.').at(-1) ?? table, named.split('.').at(-1) ?? named);

const asText = (filters: readonly RowFilter[] | undefined): string =>
  JSON.stringify(
    (filters ?? []).map(({ name, operator, value }) => [name, operator, value])
  );

export function neededBy(
  callers: readonly DraftCaller[],
  from: NeededFrom
): Needed[] {
  return callers.flatMap(caller => {
    const rows: NeededAt[] = [];
    const links = new Map<string, NeededAt>();
    for (const [api, access] of Object.entries(caller.access)) {
      if (access.whole) continue;
      const read = tablesOf(access, from.tables(api), 'read');
      const waiting = new Map(
        read.map(table => [
          table,
          (from.arriving(caller, api, table) ?? []).filter(waits),
        ])
      );
      const waitsAt = (table: string, column: string) =>
        waiting.get(table)?.find(({ name }) => isSame(name, column))?.name;
      for (const table of read) {
        const { filters } = access.tables[table] ?? {};
        const had = caller.before[api]?.tables[table]?.filters;
        const isNew =
          from.isNew(caller, api, table) || asText(filters) !== asText(had);
        for (const { name } of isNew ? (filters ?? []) : []) {
          const column = waitsAt(table, name);
          if (
            column &&
            !rows.some(o => o.table === table && o.column === column)
          )
            rows.push({ api, table, column });
        }
        for (const { name, leadsTo } of from.looked(api, table) ?? []) {
          if (!leadsTo) continue;
          const other = read.find(one => isTable(one, leadsTo.table));
          if (
            !other ||
            ![table, other].some(one => from.isNew(caller, api, one))
          ) {
            continue;
          }
          for (const [at, column] of [
            [table, waitsAt(table, name)],
            [other, waitsAt(other, leadsTo.column)],
          ] as const) {
            if (column)
              links.set(`${placeOf(api, at)}.${column}`, {
                api,
                table: at,
                column,
              });
          }
        }
      }
    }
    const said = { ref: caller.ref, who: caller.name.trim() };
    return [
      ...(rows.length ? [{ ...said, by: 'rows' as const, columns: rows }] : []),
      ...(links.size
        ? [{ ...said, by: 'links' as const, columns: [...links.values()] }]
        : []),
    ];
  });
}

/** What it means that they are held back. */
export const neededText = ({ by, who, columns }: Needed, say: Say): string =>
  say.text(
    `draft.needed.${by}`,
    {
      who: who || say.text('draft.cell.nameless'),
      columns: listed(
        columns.map(({ table, column }) => `${table}.${column}`),
        say
      ),
    },
    columns.length
  );
