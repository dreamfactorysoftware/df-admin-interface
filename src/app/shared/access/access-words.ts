import { TranslatableText } from '../utilities/access-usage';
import {
  ALL_VERBS,
  AccessRow,
  VERB,
  reaches,
  tableVerbs,
  verbsFor,
} from './access-rule';

const CHANGES = ALL_VERBS & ~VERB.GET;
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

/**
 * What a role can do with an API in a few plain words, as a translation key
 * and its values: "Reads 4 of 8 tables", "Reads and changes claims",
 * "Everything". `tables` is empty for an API without tables, or while its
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
    if (least & VERB.GET) {
      return text(least & CHANGES ? 'readsAndChanges' : 'reads');
    }
    return text('parts');
  }

  const read = tables.filter((_, i) => verbs[i] & VERB.GET);
  const changed = tables.filter((_, i) => verbs[i] & CHANGES);
  if (!read.length && !changed.length) return text('noTables');
  if (!changed.length) {
    // Tables to alter, or procedures to run with what they need.
    if (parts.slice(2).some(mask => mask & CHANGES)) {
      return text('readsMore', { count: read.length, total: tables.length });
    }
    const { size, params } = some(read, tables.length);
    return text(`reads${size}`, params);
  }
  const { size, params } = some(changed, tables.length);
  if (!read.length) return text(`changes${size}`, params);
  return read.join('/') === changed.join('/')
    ? text(`readsAndChanges${size}`, params)
    : text('mixed', {
        reads: read.length,
        changes: changed.length,
        total: tables.length,
      });
}
