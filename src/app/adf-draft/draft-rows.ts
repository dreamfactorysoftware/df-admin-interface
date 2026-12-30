import type { RuleBook } from 'src/app/shared/rules/rule-book';
import type { Api, Kind, Rule } from 'src/app/shared/rules/rules.types';
import { Arrives, Got, arrivesAs } from 'src/app/shared/access/what-arrives';
import {
  DraftCaller,
  DraftColumn,
  columnsFor,
  gets,
  tablesOf,
} from './draft-model';
import { DraftStore, shortText } from './draft.store';

/** More tables than this are found by typing. */
export const FEW_TABLES = 8;
/** So many are listed at once; typing finds the others. */
export const MOST_TABLES = 100;
/** So many tables of one caller show their columns. */
const UNFOLDED = 3;
/** Plain columns with a value of their own. */
const PLAIN = 3;
/** So many of the other plain columns are named in their line. */
const NAMED = 6;

export interface ColumnLine {
  /** One column, or some of them together. */
  name: string;
  /** So many more that are not named. */
  rest: number;
  column: DraftColumn | null;
  draft: Arrives;
  others: Arrives[];
  /** The first of its kind in the draft: says in words what it is. */
  say: boolean;
}

/** One form has one look, whoever gets the column in it. `said`: what the
 *  server made of one for somebody new. */
function coveredIn(
  { formats, format: usual }: DraftColumn,
  own?: string | null,
  example?: string | null
): Arrives {
  const format = own ?? usual ?? null;
  const known = formats?.find(one => one.format === format)?.example;
  return arrivesAs({
    gets: 'covered',
    format,
    example: known ?? example ?? null,
  });
}

const plainOf = (row: Record<string, unknown> | null, name: string): Arrives =>
  row && name in row
    ? { as: 'text', text: shortText(row[name]) }
    : { as: 'stored' };

/** The columns of a table in a draft of one caller, beside those who read it
 *  today. */
export function columnLines(
  store: DraftStore,
  caller: DraftCaller,
  api: Api,
  table: string,
  others: readonly string[],
  /** Each column in a line of its own. */
  all = false
): ColumnLine[] {
  const row = store.row(api.name, table);
  const look = store.look(api.name, table);
  const coverage = store.coverage();
  // Nothing is said about values before it is known what is covered.
  if (
    coverage === 'reading' ||
    (coverage === 'covers' && (!look || look.state === 'reading'))
  ) {
    return [];
  }
  const known =
    coverage === 'none' || (coverage === 'covers' && look?.state === 'ready');
  const columns: DraftColumn[] =
    look?.state === 'ready'
      ? look.columns
      : store.columnNames(api.name, table).map(name => ({
          id: name,
          name,
          kind: null,
          stands: 'plain',
        }));
  const had = store.had(caller, api.name, table);
  const as = new Map(
    columnsFor(caller, api.name, table, store.knowing(), had).map(one => [
      one.column.name,
      one,
    ])
  );
  const examples = new Map(
    (store.check()?.data?.newRoles ?? [])
      .filter(({ role }) => role === `r${caller.ref}`)
      .flatMap(({ columns: all }) => all)
      .filter(one => one.service === api.name && one.table === table)
      .map(one => [one.column, one])
  );
  const book = store.rules.book();
  const rules = others.map(who => book?.rule(who, api, table) ?? null);
  const inForce = new Map(
    (book?.facts.values?.columns?.(api.name, table) ?? []).map(one => [
      one.column,
      one,
    ])
  );
  const of = (rule: Rule | null, column: DraftColumn): Arrives =>
    otherOf(
      rule,
      column,
      row,
      rule && inForce.get(column.name)?.gets(rule.who)
    );
  const { existing } = caller;
  // What somebody has today stays as it is.
  const today =
    existing && had
      ? (book?.rule(existing.caller ?? `role:${existing.role}`, api, table) ??
        null)
      : null;
  const shown = (column: DraftColumn): Arrives => {
    if (!known) return { as: 'unknown' };
    const how = as.get(column.name);
    if (!how) return today ? of(today, column) : plainOf(row, column.name);
    if (how.way === 'stored') return plainOf(row, column.name);
    const said = examples.get(column.name) ?? how.choice;
    const arrives =
      how.gets === 'covered'
        ? coveredIn(column, said.format, said.example)
        : arrivesAs(said.gets === how.gets ? said : how.choice);
    const { waits: _waits, ...comes } = arrives;
    return how.waits ? { ...comes, waits: true } : (comes as Arrives);
  };
  const line = (column: DraftColumn): ColumnLine => ({
    name: column.name,
    rest: 0,
    column,
    draft: shown(column),
    others: rules.map(rule =>
      known || !rule?.verbs.includes('read')
        ? of(rule, column)
        : { as: 'unknown' }
    ),
    say: false,
  });
  // What somebody chose has a line of its own.
  const plain = columns.filter(
    ({ stands, name }) => stands === 'plain' && !as.has(name)
  );
  // Without a value to show one line says it of all of them.
  const own = coverage === 'covers' ? PLAIN : 0;
  const single = all || plain.length <= own + 1 ? plain : plain.slice(0, own);
  const held = columns.filter(one => {
    const { as: comes, waits } = shown(one);
    return waits && comes === 'nothing';
  });
  /** What one line can say of several columns to each of the others. */
  const alike = (some: DraftColumn[]): Arrives[] | null => {
    const out = rules.map((_, i): Arrives | null => {
      const looks = some.map((column): Arrives => {
        const one = line(column).others[i];
        // The values differ, and all of them come as they are stored.
        return one.as === 'text' ? { as: 'stored' } : one;
      });
      const [first] = looks;
      return looks.every(
        one =>
          one.as === first.as && one.as !== 'part' && one.waits === first.waits
      )
        ? first
        : null;
    });
    return out.every((one): one is Arrives => !!one) ? out : null;
  };
  const inOne = !all && held.length > 2 ? alike(held) : null;
  const together = inOne ? held : [];
  // In the order of the table, so that it is known again.
  const lines = columns
    .filter(
      one =>
        !together.includes(one) &&
        (!plain.includes(one) || single.includes(one))
    )
    .map(line);
  if (together.length) {
    const named = together.slice(0, NAMED).map(({ name }) => name);
    lines.push({
      ...line(together[0]),
      column: null,
      name: named.join(', '),
      rest: together.length - named.length,
      others: inOne ?? [],
    });
  }
  const rest = plain.slice(single.length);
  if (rest.length) {
    lines.push({
      name: rest
        .slice(0, NAMED)
        .map(({ name }) => name)
        .join(', '),
      rest: Math.max(0, rest.length - NAMED),
      column: null,
      draft: { as: known ? 'stored' : 'unknown' },
      others: rules.map(rule =>
        rule?.verbs.includes('read')
          ? { as: known ? 'stored' : 'unknown' }
          : { as: 'none' }
      ),
      say: false,
    });
  }
  return lines;
}

function otherOf(
  rule: Rule | null,
  column: DraftColumn,
  row: Record<string, unknown> | null,
  got: Got | null | undefined
): Arrives {
  if (!rule?.verbs.includes('read')) return { as: 'none' };
  const { values } = rule;
  if (!values || !got) return plainOf(row, column.name);
  if (got.way === 'stored') {
    return values.shownToYou || column.stands !== 'personal'
      ? plainOf(row, column.name)
      : { as: 'hidden' };
  }
  const waits = got.waits && { waits: true as const };
  // One caller can have a column in a form of its own.
  if (got.form && got.way === 'covered') {
    return { ...arrivesAs({ gets: 'covered', ...got.form }), ...waits };
  }
  if (got.way === 'nothing' || column.stands !== 'personal') {
    return { as: got.way, ...waits };
  }
  const kind = column.kind as Kind;
  const known = values.covered.find(one => one.kind === kind);
  return coveredIn(column, known?.style);
}

/** Whether the columns of its tables are shown: one caller with a few. */
export function unfolds(
  callers: readonly DraftCaller[],
  apis: readonly Api[],
  changed: (caller: DraftCaller, api: string) => Array<string | null>
): ReadonlySet<string> {
  const [caller, ...more] = callers;
  if (!caller || more.length) return new Set();
  const read = apis.flatMap(({ name }) =>
    changed(caller, name)
      .filter(
        (table): table is string =>
          table !== null && gets(caller.access[name], table).includes('read')
      )
      .map(table => `${name}.${table}`)
  );
  return new Set(read.length <= UNFOLDED ? read : []);
}

/** Who reads the same today, for comparison: the one it is like, then those
 *  with the most calls. */
export function comparedWith(
  book: RuleBook | null,
  callers: readonly DraftCaller[],
  apis: readonly Api[],
  tables: (api: string) => readonly string[],
  most: number
): Array<{ id: string; name: string }> {
  const [caller, ...more] = callers;
  if (!book || !caller || more.length || !most) return [];
  const read = apis.flatMap(api =>
    tablesOf(caller.access[api.name], tables(api.name), 'read').map(table => ({
      api,
      table,
    }))
  );
  const all = book.seats
    .filter(({ role }) => role.id !== caller.existing?.role)
    .flatMap(({ callers: own }) =>
      own.filter(({ works }) => works).slice(0, 1)
    );
  const like = all.filter(({ id }) => id === caller.like?.caller);
  const others = all
    .filter(
      ({ id }) =>
        id !== caller.like?.caller &&
        read.some(({ api, table }) =>
          book.rule(id, api, table)?.verbs.includes('read')
        )
    )
    .sort(
      (a, b) => (book.calls([b])?.read ?? 0) - (book.calls([a])?.read ?? 0)
    );
  return [...like, ...others].slice(0, most).map(({ id, name }) => ({
    id,
    name,
  }));
}
