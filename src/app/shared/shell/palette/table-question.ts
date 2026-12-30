import type {
  Reader,
  TableReaders,
} from 'src/app/adf-data-explorer/table-readers';
import { columnId, type RealValues } from 'src/app/shared/access/real-values';
import { wayOf } from 'src/app/shared/access/what-arrives';
import { normalize } from './palette-index';

/** "who can read claims", "which keys see the table loan in lending" */
const ASKS =
  /^\s*(?:who|(?:what|which)(?:\s+(?:keys?|agents?|apps?|people|admins?))?)\s+(?:else\s+)?(?:(?:can|may|could)\s+)?(?:read|see|view|access|open|query|get|(?:has|have)\s+access\s+to)s?(?:es)?\s+(.+)$/i;

export interface AskedTable {
  service: string;
  api: string;
  table: string;
  /** Its columns, where a scan has read them. */
  columns?: string[];
}

/** Somebody asked about one column of it. */
export interface AskedPlace extends AskedTable {
  column?: string;
}

/** The tables somebody asks about; empty when it is no such question. */
export function tablesAsked(text: string, tables: AskedTable[]): AskedTable[] {
  const asked = text.match(ASKS)?.[1];
  if (!asked) return [];
  const words = normalize(asked)
    .split(' ')
    .filter(word => !['the', 'my', 'our', 'table', 'data'].includes(word))
    .join(' ');
  if (!words) return [];
  return tables.filter(({ service, api, table }) => {
    const name = normalize(table);
    return (
      words === name ||
      [service, api].map(normalize).some(
        place =>
          words === `${place} ${name}` ||
          // Without "in", "from" and "of", as people write it.
          words.replace(/ (in|from|of|on) /, ' ') === `${name} ${place}`
      )
    );
  });
}

/** The columns somebody asks about by name, with or without their table. */
export function columnsAsked(text: string, tables: AskedTable[]): AskedPlace[] {
  const asked = text.match(ASKS)?.[1];
  if (!asked) return [];
  const words = normalize(asked)
    .replace(/^(the|my|our) /, '')
    .replace(/^column | column\b/, '')
    .replace(/ (as (it is )?stored|covered|masked|unmasked)$/, '');
  return tables.flatMap(place =>
    (place.columns ?? [])
      .filter(column => {
        const [name, table] = [column, place.table].map(normalize);
        return (
          words === name ||
          words === `${table} ${name}` ||
          words.replace(/ (in|from|of) /, ' ') === `${name} ${table}`
        );
      })
      .map(column => ({ ...place, column }))
  );
}

const NAMED = 3;

/** "the key A", "the keys A and B", "the keys A, B, C and 4 more" */
function named(kind: string, names: string[]): string {
  const shown = names.slice(0, NAMED);
  const rest = names.length - shown.length;
  if (rest) shown.push(`${rest} more`);
  const last = shown.pop();
  return `the ${kind}${names.length === 1 ? '' : 's'} ${
    shown.length ? `${shown.join(', ')} and ${last}` : last
  }`;
}

function joined(parts: string[], word: string): string {
  const all = [...parts];
  const last = all.pop() ?? '';
  return all.length ? `${all.join(', ')} ${word} ${last}` : last;
}

const quoted: Record<Reader['ways'][number]['by'], (name: string) => string> = {
  key: name => `with the key ${name}`,
  person: name => `signed in as ${name}`,
  admin: () => 'signed in as an admin',
};

/** "Data agent (with the key Portal or signed in as an admin)" */
function withWays({ name, ways }: Reader): string {
  const all = (ways ?? []).map(way => quoted[way.by](way.name));
  const shown = all.slice(0, NAMED);
  const rest = all.length - shown.length;
  if (rest) shown.push(`${rest} more ways`);
  return shown.length ? `${name} (${joined(shown, 'or')})` : name;
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** Who reads a table, in one or two sentences. What could not be read is said
 *  and never passed off as nobody. */
export function readersSentence(
  readers: TableReaders,
  { table, api }: AskedTable
): string {
  const groups = (
    [
      ['key', readers.keys],
      ['agent', readers.agents],
      ['user', readers.people],
      ['admin', readers.admins],
    ] as const
  ).map(([kind, found]) => ({ kind, names: found?.map(withWays) }));
  const reading = groups.flatMap(({ kind, names }) =>
    names?.length ? [named(kind, names)] : []
  );
  const none = groups
    // Users without a role are the usual case, not an answer.
    .filter(({ kind, names }) => names?.length === 0 && kind !== 'user')
    .map(({ kind }) => `no ${kind}`);
  const unknown = groups
    .filter(({ names }) => !names)
    .map(({ kind }) => `${kind}s`);
  const what = `${table} in ${api}`;
  return [
    reading.length
      ? `${capital(joined(reading, 'and'))} can read ${what}.`
      : none.length
        ? `${capital(joined(none, 'and'))} can read ${what}.`
        : '',
    reading.length && none.length ? `${capital(joined(none, 'and'))} can.` : '',
    unknown.length
      ? `Which ${joined(unknown, 'and')} can${
          reading.length || none.length ? '' : ` read ${what}`
        } could not be looked up.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** How a column arrives for each caller who reads it, from what the server
 *  says about them. */
export function columnSentence(
  { callers }: RealValues,
  { service, table, column = '' }: AskedPlace
): string {
  const id = columnId({ service, table, column });
  const real: string[] = [];
  const covered: string[] = [];
  const held: string[] = [];
  const nothing: string[] = [];
  const listed = callers.some(
    ({ reads, waiting = [] }) =>
      waiting.some(one => columnId(one) === id) ||
      reads.some(
        one =>
          one.service === service &&
          one.table === table &&
          one.columns.some(({ name }) => name === column)
      )
  );
  for (const { active, name, reads, waiting = [] } of callers) {
    if (!active) continue;
    const read = reads.find(
      one => one.service === service && one.table === table
    );
    const found = read?.columns.find(one => one.name === column);
    const gets = found?.gets as string | undefined;
    if (gets === 'masked') {
      const none = found && wayOf(found) === 'nothing';
      (none ? nothing : covered).push(name);
    } else if (gets === 'held') held.push(name);
    // A column that is not in the list comes as it is stored.
    else if (
      gets === 'real' ||
      (read && !found) ||
      waiting.some(one => columnId(one) === id)
    ) {
      real.push(name);
    }
  }
  if (!real.length && !covered.length && !held.length && !nothing.length) {
    return `Nobody reads ${column} in ${table}.`;
  }
  if (!listed) {
    return `Whoever reads ${table} gets ${column} as it is stored.`;
  }
  const all = (names: string[]) => {
    const rest = names.length - NAMED;
    return joined(
      rest > 0 ? [...names.slice(0, NAMED), `${rest} more`] : names,
      'and'
    );
  };
  const parts = [
    ...(real.length ? [`as it is stored for ${all(real)}`] : []),
    ...(covered.length ? [`covered for ${all(covered)}`] : []),
    ...(nothing.length ? [`not at all for ${all(nothing)}`] : []),
    ...(held.length
      ? [`held back until somebody decides for ${all(held)}`]
      : []),
  ];
  return `${column} in ${table} arrives ${parts.join(', ')}.`;
}
