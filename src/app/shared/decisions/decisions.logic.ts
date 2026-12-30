import {
  RealValues,
  ValuesCaller,
  ValuesRequest,
  columnId,
  readersOf,
} from '../access/real-values';
import { isAdminCaller, stateOf } from '../access/values-state';

/** Who decided it. */
export interface Decider {
  by: number | null;
  byName: string;
}
/** A caller, or a key without a limit. The name goes along because a number
 *  can be given again. */
interface About {
  who: string;
  name: string;
}
/** Columns that somebody gave to a caller as they are stored. */
export interface Opened extends About, Decider {
  /** "api.table.column" */
  columns: string[];
}
export type Unlimited = About & Decider;

/** What people decided on purpose, beyond what the settings say. */
export interface Decided {
  opened: Opened[];
  unlimited: Unlimited[];
  /** New keys get real values because somebody wants it so. */
  newKeys?: Decider | null;
}
export const NOTHING_DECIDED: Decided = { opened: [], unlimited: [] };

export const callerKey = ({ kind, id }: Pick<ValuesCaller, 'kind' | 'id'>) =>
  `${kind}:${id}`;
const isAbout = (entry: About, who: string, name: string) =>
  entry.who === who && entry.name === name;

const without = <T extends About>(list: T[], who: string): T[] =>
  list.filter(entry => entry.who !== who);

/** The columns a caller gets as they are stored. */
export const realOf = ({ reads }: ValuesCaller): string[] =>
  reads.flatMap(({ service, table, columns }) =>
    columns
      .filter(({ gets }) => gets === 'real')
      .map(({ name: column }) => columnId({ service, table, column }))
  );

/** These columns of a caller are real on purpose from now on. */
export function withOpened(
  decided: Decided,
  caller: ValuesCaller,
  columns: string[],
  by: Decider
): Decided {
  const who = callerKey(caller);
  const real = new Set(realOf(caller));
  const known = decided.opened.find(e => isAbout(e, who, caller.name));
  const all = [...new Set([...(known?.columns ?? []), ...columns])].filter(id =>
    real.has(id)
  );
  const rest = without(decided.opened, who);
  return {
    ...decided,
    opened: all.length
      ? [
          ...rest,
          {
            who,
            name: caller.name,
            columns: all,
            // Adding nothing leaves it with whoever decided it.
            ...(known && all.every(id => known.columns.includes(id))
              ? { by: known.by, byName: known.byName }
              : by),
          },
        ]
      : rest,
  };
}

export function withUnlimited(
  decided: Decided,
  about: About,
  by: Decider | null
): Decided {
  const rest = without(decided.unlimited, about.who);
  return { ...decided, unlimited: by ? [...rest, { ...about, ...by }] : rest };
}

/** Without what is masked again, whoever did that. */
export function stillOpened(decided: Decided, now: RealValues): Decided {
  const real = new Map(
    now.callers.map(c => [callerKey(c), new Set(realOf(c))])
  );
  return {
    ...decided,
    opened: decided.opened
      .map(entry => ({
        ...entry,
        columns: entry.columns.filter(
          id => real.get(entry.who)?.has(id) ?? true
        ),
      }))
      .filter(({ columns }) => columns.length),
    ...(now.newKeys === 'masked' && { newKeys: null }),
  };
}

const tableOf = ({ service, table }: { service: string; table: string }) =>
  `${service}.${table}.`;

/**
 * What a saved change decided. All columns of a caller that somebody went
 * through were seen, so those left real are meant to be; of a change about one
 * column only that one was. What else became real by it was said before.
 */
export function openedBy(
  request: ValuesRequest,
  before: RealValues | null,
  now: RealValues
): Array<{ caller: ValuesCaller; columns: string[] }> {
  return now.callers.flatMap(caller => {
    const real = realOf(caller);
    const who = callerKey(caller);
    const change = request.changes?.find(c => callerKey(c) === who);
    const was = before?.callers.find(c => callerKey(c) === who);
    const masked = new Set(
      was?.reads.flatMap(({ service, table, columns }) =>
        columns
          .filter(({ gets }) => gets === 'masked')
          .map(({ name: column }) => columnId({ service, table, column }))
      )
    );
    const named = new Set([
      ...(change?.columns ?? [])
        .filter(({ values }) => values === 'real')
        .map(columnId),
      ...(request.column?.values === 'real' ? [columnId(request.column)] : []),
    ]);
    const tables = (change?.columns ?? []).map(tableOf);
    // Of several tables, those where nothing was set may not have been opened.
    const seen = (id: string) =>
      change?.values === 'real' ||
      (!!change &&
        !!request.seenAll &&
        (!tables.length || tables.some(table => id.startsWith(table))));
    const columns = real.filter(
      id => seen(id) || named.has(id) || masked.has(id)
    );
    return columns.length ? [{ caller, columns }] : [];
  });
}

export const isOpened = (
  { opened }: Decided,
  caller: ValuesCaller,
  column: string
): boolean =>
  opened.some(
    e =>
      isAbout(e, callerKey(caller), caller.name) && e.columns.includes(column)
  );

/** Columns known to be personal that go out as they are stored to anybody but the
 *  administrators: on purpose for all who get them, or not. */
export interface RealColumns {
  /** "api.table.column" of those that nobody decided. */
  open: string[];
  onPurpose: string[];
}

export function realColumns(
  values: RealValues,
  decided: Decided,
  service?: string
): RealColumns {
  const open = new Set<string>();
  const onPurpose = new Set<string>();
  for (const caller of readersOf(values)) {
    if (isAdminCaller(caller)) continue;
    for (const id of stateOf(caller, service).real.map(columnId)) {
      (isOpened(decided, caller, id) ? onPurpose : open).add(id);
    }
  }
  return {
    open: [...open],
    onPurpose: [...onPurpose].filter(id => !open.has(id)),
  };
}

/** Somebody chose that this key has no limit. */
export const isUnlimited = (
  { unlimited }: Decided,
  key: { id: number; name: string }
): boolean =>
  unlimited.some(entry => isAbout(entry, `key:${key.id}`, key.name));
