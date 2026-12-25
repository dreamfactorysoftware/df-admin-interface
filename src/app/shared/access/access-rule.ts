/** What a role may do, by the same rule the server applies. */
export interface AccessRow {
  /** Service name; empty = every service. */
  service: string | null;
  component: string | null;
  verbMask: number;
  /** API 1, script 2, agent 4. */
  requestorMask: number;
}

export const VERB = { GET: 1, POST: 2, PUT: 4, PATCH: 8, DELETE: 16 } as const;
export type Verb = keyof typeof VERB;
export const ALL_VERBS = 31;

/** Closest match first: the first level with a match decides alone. */
const LEVELS = ['exact', 'wildcard', 'service', 'all'] as const;
type Level = (typeof LEVELS)[number];

const lower = (text: string | null) => (text ?? '').toLowerCase();

function levelOf(row: AccessRow, service: string, path: string): Level | null {
  const component = lower(row.component).replace(/^\/+|\/+$/g, '');
  if (!row.service) {
    return component === '*' || (!component && !path) ? 'all' : null;
  }
  if (lower(row.service) !== service) return null;
  if (!path) {
    return component === '' ? 'exact' : component === '*' ? 'service' : null;
  }
  if (component === path) return 'exact';
  const star = component.indexOf('*');
  return star >= 0 && `${path}/`.slice(0, star) + '*' === component
    ? 'wildcard'
    : null;
}

/** The verbs these rows allow on a path, as a mask. */
export function verbsFor(
  rows: AccessRow[],
  service: string,
  path: string,
  caller = 1
): number {
  const name = lower(service);
  const target = lower(path)
    .replace(/^\/+/, '')
    .replace(/\([^)]*\)/, '');
  const masks: Partial<Record<Level, number>> = {};
  let mask = 0;
  let anyRead = false;
  for (const row of rows) {
    if (!(row.requestorMask & caller)) continue;
    if (lower(row.service) === name && row.verbMask & VERB.GET) anyRead = true;
    const level = levelOf(row, name, target);
    if (level) masks[level] = (masks[level] ?? 0) | row.verbMask;
  }
  for (const level of LEVELS) {
    const found = masks[level];
    if (found !== undefined) {
      mask = found;
      break;
    }
  }
  // The list of tables opens for whoever reads anything of the service.
  return target === '_schema' && anyRead ? mask | VERB.GET : mask;
}

/**
 * Whether a role with these rows may make a call. `path` is what follows the
 * service name, without a query. An inactive key or role may do nothing; that
 * is for the caller to check.
 */
export function canCall(
  rows: AccessRow[],
  service: string,
  verb: Verb,
  path: string,
  caller = 1
): boolean {
  return (verbsFor(rows, service, path, caller) & VERB[verb]) !== 0;
}

/** Verbs on a table: the list and its single records together. */
export function tableVerbs(
  rows: AccessRow[],
  service: string,
  table: string,
  caller = 1
): number {
  return (
    verbsFor(rows, service, `_table/${table}`, caller) |
    verbsFor(rows, service, `_table/${table}/1`, caller)
  );
}

/** The tables these rows can read, or do something else with. */
export function reachableTables(
  rows: AccessRow[],
  service: string,
  tables: string[],
  verb: Verb = 'GET',
  caller = 1
): string[] {
  return tables.filter(
    table => tableVerbs(rows, service, table, caller) & VERB[verb]
  );
}

/** Whether these rows open anything of the service. */
export function reaches(
  rows: AccessRow[],
  service: string,
  caller = 1
): boolean {
  const name = lower(service);
  return rows.some(
    row =>
      !!(row.requestorMask & caller) &&
      row.verbMask > 0 &&
      (lower(row.service) === name ||
        // A row for every service still gives way to one for this service.
        (!row.service &&
          (verbsFor(rows, service, '', caller) > 0 ||
            verbsFor(rows, service, '_table/any', caller) > 0)))
  );
}
