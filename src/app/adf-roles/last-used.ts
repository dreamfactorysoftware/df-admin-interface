import { VERB, Verb, verbsFor } from 'src/app/shared/access/access-rule';
import type { Used } from 'src/app/shared/calls/calls.types';
import { LastUse, lastOf, letThrough } from './role-effect';
import {
  ACTIONS,
  EVERYTHING,
  EVERY_TABLE,
  RoleRow,
  lineFor,
  plainPath,
  tablePath,
} from './role-rows';

const lower = (text: string | null) => (text ?? '').toLowerCase();

/** What can be said where no call was let through. */
const missing = (asked: Used[], all: boolean): LastUse | null =>
  asked.length ? 'unanswered' : all ? 'none' : null;

/** The last call of an API with a role, by any of its paths. */
export function lastOfApi(used: Used[], api: string, all: boolean) {
  const own = used.filter(entry => lower(entry.service) === lower(api));
  return lastOf(own) ?? missing(own, all);
}

/**
 * The last call that needed one right, for each of ACTIONS. Null where that is
 * not known: the totals do not name paths other than tables. `all`: `used`
 * is complete, so what is missing did not happen.
 */
export function lastUses(
  rows: RoleRow[],
  used: Used[],
  api: string,
  path: string,
  all: boolean
): Array<LastUse | null> {
  const own = used.filter(entry => lower(entry.service) === lower(api));
  const line = lineFor(rows, api, path);
  return ACTIONS.map(({ mask }, i) => {
    const asked = own.filter(entry => VERB[entry.verb as Verb] & mask);
    const allowed = line.ticks[i] !== 'off';
    if (path !== EVERYTHING && path !== EVERY_TABLE) {
      const calls = asked.filter(
        ({ table }) => table && plainPath(tablePath(table)) === plainPath(path)
      );
      return lastOf(calls) ?? (allowed ? missing(calls, all) : null);
    }
    if (!allowed) return null;
    const through = asked.filter(({ table }) => {
      if (!table) return path === EVERYTHING && !otherParts(rows, api);
      const inner = lineFor(rows, api, tablePath(table));
      return inner.ticks[i] === 'wide' && inner.from === path;
    });
    const found = lastOf(through);
    if (found) return found;
    // What was let through may have needed this right: the structure of a table
    // counts for the table, and the list of tables has no table at all.
    return asked.some(
      entry => letThrough(entry) && (path === EVERYTHING || !entry.table)
    )
      ? null
      : missing(through, all);
  });
}

/** Rows for paths that are neither tables nor the whole API. */
const otherParts = (rows: RoleRow[], api: string): boolean =>
  rows.some(
    row =>
      lower(row.service) === lower(api) &&
      !/^(\*|_table\/.+)$/.test(plainPath(row.component))
  );

/** Whether reading the structure of some table is allowed and so counted. */
export const readsStructure = (rows: RoleRow[], api: string): boolean =>
  rows.some(
    row =>
      lower(row.service) === lower(api) &&
      plainPath(row.component).startsWith('_schema/')
  ) || !!(verbsFor(rows, api, '_schema/\u0000') & VERB.GET);
