import {
  ALL_VERBS,
  AccessRow,
  VERB,
  verbsFor,
} from 'src/app/shared/access/access-rule';

/** An access row with what decides whether it can be changed by a tick. */
export interface RoleRow extends AccessRow {
  /** It lets only some records through. */
  filtered?: boolean;
  /** Which records, as text to compare with. */
  filters?: string;
}

/** What a tick stands for. */
export const ACTIONS = [
  { name: 'read', mask: VERB.GET },
  { name: 'create', mask: VERB.POST },
  { name: 'change', mask: VERB.PUT | VERB.PATCH },
  { name: 'delete', mask: VERB.DELETE },
] as const;
export type Action = (typeof ACTIONS)[number];

/** Every part of an API, tables that do not exist yet included. */
export const EVERYTHING = '*';
export const EVERY_TABLE = '_table/*';
export const tablePath = (table: string) => `_table/${table}/*`;

const API = 1;

export const plainPath = (component: string | null) =>
  (component ?? '').toLowerCase().replace(/^\/+|\/+$/g, '');

const sameApi = (row: AccessRow, api: string | null) =>
  (row.service ?? '').toLowerCase() === (api ?? '').toLowerCase();

/** The rows that are about exactly this path, with and without its star. */
export function ownRows<T extends RoleRow>(
  rows: T[],
  api: string | null,
  path: string
): T[] {
  const wanted = plainPath(path);
  const list = wanted.replace(/\/\*$/, '');
  return rows.filter(row => {
    if (!(row.requestorMask & API) || !sameApi(row, api)) return false;
    const component = plainPath(row.component);
    return (
      component === wanted ||
      (component === list && path !== EVERY_TABLE && path !== EVERYTHING)
    );
  });
}

/** `wide`: a row for more than this allows it, so it cannot be unticked here.
 *  `list`: the list only, not single records. */
export type TickState = 'on' | 'off' | 'wide' | 'list' | 'some';

export interface PathLine {
  path: string;
  ticks: TickState[];
  /** The wider path that allows something here. */
  from: string | null;
  filtered: boolean;
}

function probes(path: string): [string, string] {
  if (path === EVERYTHING) return ['_other/a', '_other/a/1'];
  if (path === EVERY_TABLE) return ['_table/\u0000', '_table/\u0000/1'];
  const list = path.replace(/\/\*$/, '');
  return [list, `${list}/1`];
}

export function lineFor(
  rows: RoleRow[],
  api: string | null,
  path: string
): PathLine {
  const own = ownRows(rows, api, path);
  const others = rows.filter(row => !own.includes(row));
  const [list, record] = probes(path);
  const service = api ?? '\u0000';
  const whole = verbsFor(rows, service, list);
  const single = verbsFor(rows, service, record);
  const wide = verbsFor(others, service, record);
  const from = wide
    ? ([EVERY_TABLE, EVERYTHING].find(
        wider =>
          wider !== path &&
          ownRows(others, api, wider).some(row => row.verbMask)
      ) ?? '')
    : null;
  return {
    path,
    from,
    filtered: own.some(row => row.filtered),
    ticks: ACTIONS.map(({ name, mask }) => {
      // An exact row can still keep back what a wider one allows.
      const allowed = name === 'create' ? whole : whole & single;
      if ((wide & allowed & mask) === mask) return 'wide';
      if (name === 'create') return whole & mask ? 'on' : 'off';
      if ((whole & single & mask) === mask) return 'on';
      if ((whole & mask) === mask && !(single & mask)) return 'list';
      return (whole | single) & mask ? 'some' : 'off';
    }),
  };
}

/** Whether the ticks show all that a row allows. It may count for scripts as
 *  well, and what goes with a ticked table adds nothing to say: the list of
 *  tables, their structure and the description of the API. */
export function fitsTicks(row: RoleRow, rows: RoleRow[] = []): boolean {
  if (!(row.requestorMask & API) || row.filtered) return false;
  const path = plainPath(row.component);
  if (!row.service) return path === EVERYTHING;
  if (/^(\*|_table\/.+)$/.test(path)) return true;
  if (row.verbMask & ~VERB.GET) return false;
  if (path === '_table' || path === '_spec') return true;
  const [, table] = /^_schema\/(.+?)(\/\*)?$/.exec(path) ?? [];
  return (
    !!table &&
    rows.some(
      other =>
        sameApi(other, row.service) &&
        [tablePath(table), EVERY_TABLE].some(
          wanted => plainPath(other.component) === plainPath(wanted)
        ) &&
        !!(other.verbMask & VERB.GET)
    )
  );
}

/** What to do to the rows for one tick. A mask of 0 takes the row away. */
export interface RowChanges<T extends RoleRow> {
  change: Array<{ row: T; verbMask: number }>;
  add: { component: string; verbMask: number } | null;
}

export function tick<T extends RoleRow>(
  rows: T[],
  api: string | null,
  path: string,
  mask: number,
  on: boolean
): RowChanges<T> {
  const own = ownRows(rows, api, path);
  if (!on) {
    return {
      change: own
        .filter(row => row.verbMask & mask)
        .map(row => ({ row, verbMask: row.verbMask & ~mask })),
      add: null,
    };
  }
  const change = own
    .filter(row => (row.verbMask & mask) !== mask)
    .map(row => ({ row, verbMask: row.verbMask | mask }));
  if (own.some(row => plainPath(row.component) === plainPath(path))) {
    return { change, add: null };
  }
  // The first row for a path of this API ends what a row for every API gave.
  const others = rows.filter(row => !own.includes(row));
  const inherited = api ? verbsFor(others, api, probes(path)[1]) : 0;
  const fromHere = others.some(
    row => sameApi(row, api) && row.requestorMask & API && row.verbMask
  );
  return {
    change,
    add: {
      component: path,
      verbMask: (mask | (fromHere ? 0 : inherited)) & ALL_VERBS,
    },
  };
}

/** Whether a wildcard row of the same API covers this one as well. */
function covers(wide: AccessRow, narrow: AccessRow): boolean {
  const star = plainPath(wide.component);
  const at = star.indexOf('*');
  if (at < 0) return false;
  // A star that stands for a tail reaches everything that starts like it.
  return `${plainPath(narrow.component).replace(/\*$/, '')}/`.startsWith(
    star.slice(0, at)
  );
}

/**
 * The path of a wider row that already allows all that `rows[index]` does, or
 * null. The row then changes nothing: rows for the same path add up. Rows with
 * a filter do more than allow, so nothing is said about them.
 */
export function pointlessBecause(
  rows: RoleRow[],
  index: number
): string | null {
  const row = rows[index];
  const component = plainPath(row?.component ?? null);
  if (!row || row.filtered || !component.includes('/') || !row.verbMask) {
    return null;
  }
  const wider = rows.filter(
    (other, i) =>
      i !== index &&
      !!other.service &&
      sameApi(other, row.service) &&
      (other.requestorMask & row.requestorMask) === row.requestorMask &&
      covers(other, row) &&
      (plainPath(other.component) !== component || i < index)
  );
  if (!wider.length || wider.some(other => other.filtered)) return null;
  if (!component.endsWith('*')) {
    // An exact row decides alone: without it the same must stay allowed.
    const without = rows.filter((_, i) => i !== index);
    const service = row.service ?? '';
    const same = [1, 2].every(
      caller =>
        !(row.requestorMask & caller) ||
        verbsFor(without, service, component, caller) ===
          verbsFor(rows, service, component, caller)
    );
    return same ? wider[0].component : null;
  }
  const found = wider.find(
    other => (other.verbMask & row.verbMask) === row.verbMask
  );
  return found?.component ?? null;
}

/** What a path stands for, in words; null when it speaks for itself. */
export function pathMeaning(path: string): string | null {
  if (path === '') return 'root';
  if (path === '*') return 'everything';
  const [, part, name, star] =
    /^_(table|schema|proc|func)\/(?:([^*]+?)\/?)?(\*)?$/.exec(path) ?? [];
  if (part) {
    const kind = name ? 'one' : 'all';
    return `${part}.${kind}${star ? 'Star' : ''}`;
  }
  if (path.endsWith('/*')) return 'folderStar';
  return path.endsWith('/') ? 'folder' : null;
}

const PARTS = ['', '*', '_table', '_schema', '_proc', '_func', '_spec'];

/** Tables first, and for each the row with its records before the list. */
export function sortPaths(paths: string[]): string[] {
  const rank = (path: string) => {
    const at = PARTS.indexOf(path === '*' ? '*' : path.split('/')[0]);
    return at < 0 ? PARTS.length : at;
  };
  const name = (path: string) => path.replace(/\/?\*?$/, '');
  const first = new Map<string, number>();
  paths.forEach((path, i) => {
    if (!first.has(name(path))) first.set(name(path), i);
  });
  return paths
    .map((path, i) => ({ path, i }))
    .sort(
      (a, b) =>
        rank(a.path) - rank(b.path) ||
        (first.get(name(a.path)) ?? 0) - (first.get(name(b.path)) ?? 0) ||
        Number(b.path.endsWith('*')) - Number(a.path.endsWith('*')) ||
        a.i - b.i
    )
    .map(({ path }) => path);
}
