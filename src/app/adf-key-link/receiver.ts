import { Arrives, Got, arrivedAs } from '../shared/access/what-arrives';
import {
  type NamedTable,
  type OpenedKey,
  type OpenedTable,
  namedTables,
} from './opened-key';

/** A sentence of the scope `keyPage`, with what goes into it. */
export interface Said {
  key: string;
  params: Record<string, string>;
}

export interface Field {
  name: string;
  cells: Arrives[];
}

export interface Sample {
  table: string;
  /** Named where the key reaches several APIs. */
  api: string;
  fields: Field[];
  notes: Said[];
  /** Columns that nobody has decided about. */
  waiting: string;
}

const MOST_NAMES = 3;
const list = (names: string[]) =>
  new Intl.ListFormat('en', { type: 'conjunction' }).format(names);
/** Reasons the page has a sentence for. */
const WHY = ['charged', 'slow', 'failed', 'not_a_table', 'not_read', 'limited'];

const reads = ({ can }: OpenedTable) => can.includes('r');
const adds = ({ can }: OpenedTable) => can.includes('c');
const changes = ({ can }: OpenedTable) => /[ud]/.test(can);

/** "You read claims and members and change nothing". Null where the server does
 *  not name the tables: then the page is headed by the name of the key. */
export function headline(key: OpenedKey): Said | null {
  const { more_tables: more = 0 } = key;
  const tables = namedTables(key);
  if (!tables.length) return null;
  const names = (all: NamedTable[], rest = 0): string => {
    const shown = all.slice(0, MOST_NAMES).map(({ table }) => table);
    const left = all.length - shown.length + rest;
    return list([...shown, ...(left ? [`${left} more`] : [])]);
  };
  const read = tables.filter(reads);
  const change = tables.filter(changes);
  const add = tables.filter(one => adds(one) && !changes(one));
  const write = [...change, ...add];
  if (!read.length) {
    return {
      key: change.length ? 'headline.changes' : 'headline.adds',
      params: { tables: names(write, more) },
    };
  }
  // Those that are not named may be open for more than reading.
  if (more) {
    return { key: 'headline.reads', params: { tables: names(read, more) } };
  }
  const elsewhere = key.can.some(({ service, verbs }) => {
    const here = tables.some(one => one.service === service);
    return !here || (!write.length && verbs.some(verb => verb !== 'GET'));
  });
  if (!write.length) {
    return {
      key: elsewhere ? 'headline.reads' : 'headline.readsOnly',
      params: { tables: names(read) },
    };
  }
  const same =
    write.length === read.length && write.every(one => read.includes(one));
  return {
    key: `headline.${same ? 'same' : 'both'}${change.length ? 'Change' : 'Add'}`,
    params: { tables: names(read), changed: names(write) },
  };
}

/** Rows as the key gets them, turned by a quarter: a column is a line. */
export function samplesOf(key: OpenedKey): Sample[] {
  const { can } = key;
  const tables = namedTables(key);
  const several = new Set(tables.map(({ service }) => service)).size > 1;
  return tables.map((one): Sample => {
    const rows = one.rows ?? [];
    // Held back, a column shows by its value which of the two arrives.
    const got = new Map<string, Got | true>([
      // Undecided and not stored: one that comes as it is stored is not named.
      ...[...(one.waiting ?? []), ...(one.covered ?? [])].map(
        (name): [string, Got] => [name, { way: 'covered', waits: false }]
      ),
      ...(one.nothing ?? []).map((name): [string, true] => [name, true]),
      ...(one.held ?? []).map((name): [string, true] => [name, true]),
    ]);
    const waiting = new Set([...(one.waiting ?? []), ...(one.held ?? [])]);
    const names = rows.length ? Object.keys(rows[0]) : (one.columns ?? []);
    const bars: string[] = [];
    const parts: string[] = [];
    const fields = names.map((name): Field => {
      const cells = rows.map(row =>
        arrivedAs(row[name], got.get(name) ?? false)
      );
      for (const cell of cells) {
        if (cell.as !== 'covered') continue;
        bars.push(`${name} "${cell.example}"`);
        break;
      }
      if (cells.some(({ as }) => as === 'part')) parts.push(name);
      return { name, cells };
    });
    const why = one.rows_why;
    const notes: Said[] = [
      ...(why
        ? [
            {
              key: `why.${WHY.includes(why) ? why : 'failed'}`,
              params: { table: one.table },
            },
          ]
        : one.rows && !rows.length
          ? [{ key: 'why.none', params: { table: one.table } }]
          : []),
      ...(bars.length ? [{ key: 'black', params: { as: list(bars) } }] : []),
      ...(parts.length
        ? [{ key: 'inPart', params: { names: list(parts) } }]
        : []),
    ];
    return {
      table: one.table,
      api: several
        ? (can.find(({ service }) => service === one.service)?.label ??
          one.service)
        : '',
      fields,
      notes,
      waiting: list([...waiting]),
    };
  });
}

/** Really read with this key when the page was opened. */
export const wasTried = ({ tables }: OpenedKey): boolean =>
  !!tables?.some(({ rows }) => !!rows);

/** A name for the file that every system takes. */
export const fileName = (name: string): string =>
  `${
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'api'
  }.json`;
