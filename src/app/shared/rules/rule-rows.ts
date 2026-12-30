import type { RuleBook } from './rule-book';
import type { Group, RuleColumn } from './rule-groups';
import { FEW_CALLERS } from './rule-groups';
import { runsTogether } from './runs';
import type { Api, Rule, Runs, Verb } from './rules.types';

/** `lines`: each table has its line and the words stand in it. `counts`: an API
 *  is one line with "6 of 22" until it is unfolded. */
export type Layout = 'lines' | 'counts';
/** More tables than this are folded into their APIs. */
const FEW_TABLES = 60;

export type RuleRow =
  | { kind: 'api'; id: string; api: Api; open: boolean }
  | { kind: 'table'; id: string; api: Api; table: string; found: boolean }
  /** Personal data no key reads. */
  | { kind: 'closed'; id: string; api: Api; table: string; found: boolean }
  /** The tables beside the one that was searched for. */
  | { kind: 'more'; id: string; api: Api; tables: string[] }
  | {
      kind: 'note';
      id: string;
      api: Api;
      /** `unread`: reading them can cost money, so somebody has to ask. */
      state: 'reading' | 'failed' | 'empty' | 'unread';
    };

export interface Shown {
  layout: Layout;
  /** APIs that were folded or unfolded by hand; the rest follows the layout. */
  turned?: ReadonlySet<number>;
  found?: { api: string; table: string } | null;
  only?: 'personal' | 'broken' | null;
  /** Names somebody typed; null: everything. */
  tables?: ((api: Api, table: string) => boolean) | null;
  apis?: ((api: Api) => boolean) | null;
}

/** A role without a key gets nothing yet, but what it may read is shown. */
const shut = (book: RuleBook, api: Api, table: string): boolean =>
  book.closed(api, table) &&
  !book.seats.some(({ who }) =>
    book.rule(who, api, table)?.verbs.includes('read')
  );

export function layoutOf(book: RuleBook): Layout {
  const callers = book.groups.reduce((n, g) => n + g.callers.length, 0);
  const tables = book.apis.reduce((n, api) => n + (api.tables ?? 0), 0);
  return callers > FEW_CALLERS || tables > FEW_TABLES || book.groups.length > 6
    ? 'counts'
    : 'lines';
}

/** The rule of a group: all its seats have the same one. */
export const ruleOf = (
  book: RuleBook,
  group: Group,
  api: Api,
  table: string | null = null
): Rule => book.rule(group.id, api, table) as Rule;

const isWrong = (rule: Rule | null) =>
  !!rule?.proof && rule.proof.result !== 'as-said';
const isPersonal = (rule: Rule | null) =>
  !!rule?.values && !!(rule.values.real.length || rule.values.open.length);

export function rowsOf(book: RuleBook, shown: Shown): RuleRow[] {
  const { layout, turned, found, only, tables: named, apis } = shown;
  const fits = (api: Api, table: string | null) =>
    !only ||
    book.groups.some(group => {
      const rule = ruleOf(book, group, api, table);
      return only === 'broken' ? isWrong(rule) : isPersonal(rule);
    });
  // Somebody who asks for one API asks for its tables.
  const alone = !!apis && book.apis.filter(apis).length === 1;
  return book.apis.flatMap((api): RuleRow[] => {
    if (apis && !apis(api)) return [];
    const { state, names } = book.tables(api);
    const listed = api.kind === 'tables' && state === 'ready';
    const own = listed
      ? names.filter(table => (!named || named(api, table)) && fits(api, table))
      : [];
    const narrowed = !!only || !!named;
    if (narrowed && (listed ? !own.length : !fits(api, null))) return [];
    const target = found?.api === api.name ? found.table : null;
    const byDefault =
      layout === 'lines' || narrowed || alone || target !== null;
    const open = api.kind === 'tables' && byDefault !== !!turned?.has(api.id);
    const rows: RuleRow[] = [{ kind: 'api', id: api.name, api, open }];
    if (!open) return rows;
    if (state === 'reading' || state === 'failed') {
      return [...rows, { kind: 'note', id: `${api.name}\n`, api, state }];
    }
    if (state === 'unread' && api.charged) {
      return [...rows, { kind: 'note', id: `${api.name}\n`, api, state }];
    }
    if (!listed) return rows;
    if (!own.length) {
      return [
        ...rows,
        { kind: 'note', id: `${api.name}\n`, api, state: 'empty' },
      ];
    }
    const line = (table: string): RuleRow => ({
      kind: shut(book, api, table) ? 'closed' : 'table',
      id: `${api.name}\n${table}`,
      api,
      table,
      found: table === target,
    });
    if (target === null || layout === 'lines' || !own.includes(target)) {
      return [...rows, ...own.map(line)];
    }
    // The one that was asked for, large; the others in one line; and what no
    // key reads, which is never folded away.
    const others = own.filter(table => table !== target);
    const closed = others.filter(table => shut(book, api, table));
    const rest = others.filter(table => !closed.includes(table));
    return [
      ...rows,
      line(target),
      ...(rest.length
        ? [
            {
              kind: 'more' as const,
              id: `${api.name}\n\n`,
              api,
              tables: rest,
            },
          ]
        : []),
      ...closed.map(line),
    ];
  });
}

/** Callers of a column that may do anything here. */
export function reachingOf(
  book: RuleBook,
  { groups }: RuleColumn,
  api: Api,
  table: string | null
): Group[] {
  return groups.filter(group => {
    const { verbs, span } = ruleOf(book, group, api, table);
    return verbs.length > 0 || !!span?.other;
  });
}

/** Stored procedures it may run, all APIs together. What they change is not
 *  known, so somebody with one of them never "changes nothing". */
export const runsOf = (book: RuleBook, group: Group): Runs =>
  runsTogether(book.apis.map(api => ruleOf(book, group, api).span?.other ?? 0));

const WRITES: readonly Verb[] = ['create', 'change', 'delete'];

/** What it may do beside reading, where that is the same for every table it
 *  reads. Null: it differs, it writes nothing, or not all tables are known. */
export function sameWritesOf(book: RuleBook, group: Group): Verb[] | null {
  let same: string | null = null;
  for (const api of book.apis) {
    if (api.kind === 'whole') continue;
    if (!ruleOf(book, group, api).verbs.length) continue;
    const { state, names } = book.tables(api);
    if (state !== 'ready') return null;
    for (const table of names) {
      const { verbs } = ruleOf(book, group, api, table);
      if (!verbs.length) continue;
      if (!verbs.includes('read')) return null;
      const own = WRITES.filter(verb => verbs.includes(verb)).join();
      if (!own || (same !== null && same !== own)) return null;
      same = own;
    }
  }
  return same ? (same.split(',') as Verb[]) : null;
}

/** Whether a column writes, all APIs together: tables it can change, `all`
 *  where that is every table it reads or the number is not known. */
export function writesOf(book: RuleBook, group: Group): number | 'all' {
  let written = 0;
  let read = 0;
  let unknown = false;
  for (const api of book.apis) {
    const { verbs, span } = ruleOf(book, group, api);
    if (!span) continue;
    const counts = (['create', 'change', 'delete'] as const).map(verb =>
      verbs.includes(verb) ? span.counts[verb] : 0
    );
    if (counts.includes('all')) unknown = true;
    written += Math.max(...counts.map(n => (n === 'all' ? 1 : n)));
    read += span.counts.read === 'all' ? 1 : span.counts.read;
  }
  return unknown || (written > 0 && written >= read) ? 'all' : written;
}
