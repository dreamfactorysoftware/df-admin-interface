import { TranslatableText } from '../utilities/access-usage';
import {
  ALL_VERBS,
  AccessRow,
  VERB,
  reaches,
  tableVerbs,
  verbsFor,
} from './access-rule';

const CHANGES = VERB.POST | VERB.PUT | VERB.PATCH;
/** One path of every part of an API; whoever may use them all has it whole. */
const PARTS = ['', '_table/a/1', '_schema/a/1', '_proc/a/1', '_func/a/1'];

const text = (
  key: string,
  params?: TranslatableText['params']
): TranslatableText => ({ key: `access.words.${key}`, params });

/** "claims", "claims and members", "4 of 8 tables", "every table". */
function some(
  chosen: string[],
  total: number
): { size: string; params: Record<string, string | number> } {
  if (chosen.length <= 2 && chosen.length < Math.max(total, 2)) {
    return {
      size: chosen.length === 2 ? 'Two' : 'One',
      params: { first: chosen[0], second: chosen[1] ?? '' },
    };
  }
  return chosen.length === total
    ? { size: 'All', params: {} }
    : { size: 'Some', params: { count: chosen.length, total } };
}

/** An API that is not in the list of this account stands in its rows with its
 *  number, `#7`: there is one, and its name is not known. */
const NUMBER = /^#\d+$/;

/** How many APIs of these rows this account does not see; null when it sees
 *  all of them. `notNamed` says it to whoever builds with a key. */
export function unseenText(
  rows: ReadonlyArray<Pick<AccessRow, 'service'>>,
  says: 'unseen' | 'notNamed' = 'unseen'
): TranslatableText | null {
  const names = rows.map(({ service }) => service ?? '');
  const n = new Set(names.filter(name => NUMBER.test(name))).size;
  return n
    ? { key: `scopeMap.${says}${n === 1 ? 'One' : ''}`, params: { n } }
    : null;
}

/** Whether these words only name tables, and say nothing of how many there
 *  are. */
export const namesTables = ({ key, params }: TranslatableText): boolean =>
  /(One|Two)$/.test(key) && !('total' in (params ?? {}));

/** Its paths are no data: whoever reaches it uses the tools it offers. */
export const hasTools = (type: string): boolean =>
  type === 'mcp' || type === 'system_mcp';

/** The same for a service of any type. */
export const describeService = (
  type: string,
  ...[rows, service, tables, caller]: Parameters<typeof describeAccess>
): TranslatableText =>
  hasTools(type) && reaches(rows, service, caller)
    ? text('tools')
    : describeAccess(rows, service, tables, caller);

/**
 * What a role can do with an API in a few plain words, as a translation key
 * and its values: "Reads 4 of 8 tables", "Reads and writes claims",
 * "Reads, writes and deletes everything". `tables` is empty for an API without tables, or while its
 * tables are not known.
 */
export function describeAccess(
  rows: AccessRow[],
  service: string,
  tables: string[] = [],
  caller = 1
): TranslatableText {
  if (!reaches(rows, service, caller)) return text('none');

  const parts = PARTS.map(path => verbsFor(rows, service, path, caller));
  const verbs = tables.map(table => tableVerbs(rows, service, table, caller));
  const least = [...parts, ...verbs].reduce((all, mask) => all & mask);
  if (least === ALL_VERBS) return text('everything');

  if (!tables.length) {
    if (!(least & VERB.GET)) return text('parts');
    if (least === VERB.GET) return text('reads');
    if (!(least & CHANGES)) return text('parts');
    return text(least & VERB.DELETE ? 'everything' : 'readsAndChanges');
  }

  const may = (mask: number) => tables.filter((_, i) => verbs[i] & mask);
  const [read, changed, deleted] = [VERB.GET, CHANGES, VERB.DELETE].map(may);
  if (!read.length && !changed.length && !deleted.length) {
    return text('noTables');
  }
  if (!changed.length && !deleted.length) {
    // Tables to alter, or procedures to run with what they need.
    if (parts.slice(2).some(mask => mask & ~VERB.GET)) {
      return text('readsMore', { count: read.length, total: tables.length });
    }
    const { size, params } = some(read, tables.length);
    return text(`reads${size}`, params);
  }
  const same = (a: string[], b: string[]) => a.join('/') === b.join('/');
  if (
    (!read.length || same(read, changed)) &&
    (!deleted.length || same(deleted, changed))
  ) {
    const { size, params } = some(changed, tables.length);
    return text(
      (read.length ? 'readsAndChanges' : 'changes') +
        (deleted.length ? 'Deletes' : '') +
        size,
      params
    );
  }
  // What it can change is named as long as that is short.
  const [first, second = ''] = changed;
  const reads = read.length === tables.length ? 'mixedAll' : 'mixed';
  if (!deleted.length && changed.length <= 2) {
    return text(`${reads}${second ? 'Two' : 'One'}`, {
      reads: read.length,
      total: tables.length,
      first,
      second,
    });
  }
  if (changed.length === 1 && same(deleted, changed)) {
    return text(`${reads}DeletesOne`, {
      reads: read.length,
      total: tables.length,
      first,
    });
  }
  return text(deleted.length ? 'mixedDeletes' : 'mixed', {
    reads: read.length,
    changes: changed.length,
    deletes: deleted.length,
    total: tables.length,
  });
}
