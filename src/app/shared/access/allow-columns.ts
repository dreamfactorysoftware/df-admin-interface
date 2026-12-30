import type { MaskedColumn } from 'src/app/adf-data-masking/data-masking.types';
import { AccessRow, canCall } from './access-rule';
import { Picks, linkNotes, linkedKeys, pickedColumns } from './column-picks';
import { RecordColumn, toColumn } from './one-record';
import type { ColumnValues, Values, ValuesCaller } from './real-values';
import type { Said } from '../rehearsal/rehearsal.logic';

/** The columns of a table that a key may not read yet. */
export interface TableColumns {
  service: string;
  table: string;
  /** Personal ones, each with its own choice. */
  own: RecordColumn[];
  /** Keys that come masked because the one they are linked to does. */
  follow: RecordColumn[];
  /** What the key gets in general. */
  general: Values;
  /** Of the tables that the key reads already, and this one. */
  linked: Map<string, string[]>;
}

export function tableColumns(
  { values, exceptions }: ValuesCaller,
  rows: AccessRow[],
  service: string,
  table: string,
  personal: string[],
  scan: MaskedColumn[]
): TableColumns {
  const all = scan.filter(c => c.service === service);
  const own = all.filter(c => c.table === table);
  const reads = (id: string) => {
    const name = id.slice(0, id.lastIndexOf('.'));
    return name === table || canCall(rows, service, 'GET', `_table/${name}/1`);
  };
  const linked = new Map(
    [...linkedKeys(all)].map(([id, ids]) => [id, ids.filter(reads)])
  );
  const maskedNow = new Set(
    (exceptions ?? [])
      .filter(e => e.service === service && e.values === 'masked')
      .map(e => `${e.table}.${e.column}`)
  );
  return {
    service,
    table,
    own: personal.map(name => {
      const found = own.find(({ column }) => column === name);
      return found ? toColumn(found) : { name };
    }),
    follow: own
      .filter(
        ({ column }) =>
          !personal.includes(column) &&
          linked.get(`${table}.${column}`)?.some(id => maskedNow.has(id))
      )
      .map(toColumn),
    general: values,
    linked,
  };
}

const valuesOf = (id: string, values: Values, picks: Picks): Values =>
  picks.get(id) ?? values;

/** The columns as they will come, and what goes along with them. */
export function allowRecord(
  { table, own, follow, linked, general }: TableColumns,
  values: Values,
  picks: Picks
): {
  columns: RecordColumn[];
  real: Set<string>;
  fixed: Set<string>;
  notes: Map<string, Said[]>;
} {
  const chosen = own.map(({ name }) => {
    const id = `${table}.${name}`;
    return { id, name, is: valuesOf(id, values, picks) };
  });
  // Like the rest of what it reads: then the linked ones are that already.
  const others = new Map(
    chosen.filter(({ is }) => is !== general).map(({ id, is }) => [id, is])
  );
  const notes = linkNotes(others, linked, () => true);
  return {
    columns: [...own, ...follow],
    real: new Set(
      chosen.filter(({ is }) => is === 'real').map(({ name }) => name)
    ),
    fixed: new Set(follow.map(({ name }) => name)),
    notes: new Map<string, Said[]>([
      ...chosen.map(({ id, name }): [string, Said[]] => [
        name,
        notes.get(id) ?? [],
      ]),
      ...follow.map(({ name }): [string, Said[]] => [
        name,
        [{ key: 'forLink' }],
      ]),
    ]),
  };
}

/** Everything that is set before the table opens. `found` are the columns that
 *  a scan has seen since. */
export function allowedColumns(
  { service, table, own, follow, general, linked }: TableColumns,
  values: Values,
  picks: Picks,
  found: string[] = []
): ColumnValues[] {
  const all = new Map<string, Values>();
  for (const name of new Set([...own.map(c => c.name), ...found])) {
    const id = `${table}.${name}`;
    const is = valuesOf(id, values, picks);
    all.set(id, is);
    if (is !== general) linked.get(id)?.forEach(other => all.set(other, is));
  }
  for (const { name } of follow) all.set(`${table}.${name}`, 'masked');
  return pickedColumns(service, all, general);
}

/** What the button to allow it says. */
export function allowWord(
  { single }: { single?: TableColumns | null },
  values: Values,
  picks: Picks
): 'masked' | 'real' | 'mixed' {
  const all = new Set(
    single
      ? single.own.map(({ name }) =>
          valuesOf(`${single.table}.${name}`, values, picks)
        )
      : []
  );
  if (single?.follow.length) all.add('masked');
  if (all.size > 1) return 'mixed';
  return [...all][0] ?? values;
}
