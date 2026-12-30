import type { Call, CallFilter, Recorded, Used } from './calls.types';

/** `calls` is the sum of the four endings. Tests are never in it. */
export interface CallCount {
  calls: number;
  ok: number;
  refused: number;
  limited: number;
  failed: number;
  /** Rows in the answers. */
  rows: number;
  /** Sent from these pages with a key, or to change something. */
  tests: number;
  /** Somebody tested it from these pages; known without reading the tests. */
  tested: boolean;
  /** The last call that is no test. */
  lastAt: Date | null;
}

export const ENDINGS = ['ok', 'refused', 'limited', 'failed'] as const;

export type CountBy = 'api' | 'key' | 'table';

const NONE: CallCount = {
  calls: 0,
  ok: 0,
  refused: 0,
  limited: 0,
  failed: 0,
  rows: 0,
  tests: 0,
  tested: false,
  lastAt: null,
};

const later = (a: Date | null, b: Date | null) => (!a || (b && b > a) ? b : a);

/** Adds up what was used. */
export function countOf(rows: Used[]): CallCount {
  return rows.reduce(
    (all, row) => ({
      calls: all.calls + ENDINGS.reduce((sum, ending) => sum + row[ending], 0),
      ok: all.ok + row.ok,
      refused: all.refused + row.refused,
      limited: all.limited + row.limited,
      failed: all.failed + row.failed,
      rows: all.rows + (row.rows ?? 0),
      tests: all.tests + (row.tests ?? 0),
      tested: all.tested || !!row.tests || (!!row.tried && row.userId == null),
      lastAt: later(all.lastAt, row.lastAt),
    }),
    NONE
  );
}

/** The same rows with the tests counted like calls, for a list of tests. */
export const withTests = (rows: Used[]): Used[] =>
  rows.map(row =>
    row.test ? { ...row, [row.test.ending]: 1, lastAt: row.test.at } : row
  );

/** Calls without a key, or without a table, are in no group of that kind. */
export function countBy(rows: Used[], by: 'key'): Map<number, CallCount>;
export function countBy(
  rows: Used[],
  by: 'api' | 'table'
): Map<string, CallCount>;
export function countBy(
  rows: Used[],
  by: CountBy
): Map<number | string, CallCount> {
  const groups = new Map<number | string, Used[]>();
  for (const row of rows) {
    const id = {
      api: row.service,
      key: row.keyDeleted ? null : row.appId,
      table: row.table,
    }[by];
    if (id === null) continue;
    groups.set(id, [...(groups.get(id) ?? []), row]);
  }
  return new Map([...groups].map(([id, own]) => [id, countOf(own)]));
}

/** The calls of one period, from the log and from nothing else. */
export interface Counted {
  rows: Used[];
  /** The log left some out, so every number is a minimum. */
  atLeast: boolean;
  /** Null where tests were not asked for. */
  tests: 'all' | 'atLeast' | null;
  recorded: Recorded;
}

/** The same of every API, from when it was made. */
export interface CountedPerApi extends Counted {
  /** Those whose name an older API had in the same period. */
  madeAt: Map<string, Date>;
}

/** "1,204", or "1,204+" where there may be more. */
export const countText = (n: number, atLeast = false): string =>
  `${n.toLocaleString('en-US')}${atLeast ? '+' : ''}`;

/** An older server does not know every filter. */
export const fits = (
  row: Pick<Used, 'appId' | 'userId' | 'roleId' | 'service' | 'table' | 'verb'>,
  filter: CallFilter
): boolean =>
  (filter.appId === undefined || (row.appId ?? 0) === filter.appId) &&
  (filter.userId === undefined || row.userId === filter.userId) &&
  (filter.verb === undefined || row.verb === filter.verb);

/** One entry per test; in no number but `tests` until `withTests`. */
export const usedByTest = (call: Call): Used => ({
  appId: call.appId,
  ...(call.keyDeleted && { keyDeleted: true }),
  userId: call.userId,
  caller: call.caller,
  roleId: call.roleId,
  service: call.service,
  table: call.table,
  verb: call.verb,
  ok: 0,
  refused: 0,
  limited: 0,
  failed: 0,
  rows: 0,
  lastAt: null,
  tests: 1,
  test: { ending: call.outcome, at: call.at },
});
