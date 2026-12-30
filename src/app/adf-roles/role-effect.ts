import { VERB, Verb, canCall } from 'src/app/shared/access/access-rule';
import type { Call, CallFilter, Used } from 'src/app/shared/calls/calls.types';
import { and } from 'src/app/shared/calls/leaving';
import { inText } from 'src/app/shared/calls/when';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';
import { RoleRow, plainPath } from './role-rows';

/** What a role allows, saved or as it is in the form. */
export interface Rights {
  active: boolean;
  rows: RoleRow[];
}

type Asked = Pick<Call, 'service' | 'resource' | 'verb' | 'query' | 'userId'>;

/** Ids of the admins; null when they could not be read. */
export type Admins = ReadonlySet<number> | null;
const NO_ADMINS: Admins = new Set();

/**
 * What a change does to a call that was let through. The last four depend on
 * something the record of the call does not say: whether a script made it,
 * which records a filter leaves, which other tables it read, and whether the
 * person signed in is an admin.
 */
export type Verdict =
  | 'passes'
  | 'refused'
  | 'scripts'
  | 'records'
  | 'related'
  | 'admins';

const SCRIPT = 2;
const lower = (text: string | null) => (text ?? '').toLowerCase();

const about = (rows: RoleRow[], service: string) =>
  rows.filter(row => !row.service || lower(row.service) === lower(service));

/** All that decides about one method on one API. */
function decides(rights: Rights, service: string, verb: Verb): string {
  const rows = about(rights.rows, service).map(row =>
    [
      lower(row.service),
      lower(row.component),
      row.requestorMask,
      !!(row.verbMask & VERB[verb]),
      row.filters ?? '',
    ].join('|')
  );
  return [rights.active, ...new Set(rows.sort())].join('\n');
}

/** Whether a change can matter to calls of this API and method at all. */
export const touches = (
  saved: Rights,
  next: Rights,
  service: string,
  verb: Verb
): boolean =>
  saved.active &&
  decides(saved, service, verb) !== decides(next, service, verb);

/** Whether other records come through than before. */
function filtersDiffer(saved: Rights, next: Rights, call: Asked): boolean {
  // The list of tables opens with any row, and no filter is about it.
  if (plainPath(call.resource) === '_schema') return false;
  const filters = (rights: Rights) =>
    about(rights.rows, call.service)
      .filter(
        row =>
          row.filtered &&
          canCall([row], call.service, call.verb, call.resource ?? '', 3)
      )
      .map(row => `${plainPath(row.component)}|${row.filters}`)
      .sort();
  const after = filters(next);
  return after.length > 0 && after.join('\n') !== filters(saved).join('\n');
}

export function verdict(
  saved: Rights,
  next: Rights,
  call: Asked,
  admins: Admins = NO_ADMINS
): Verdict {
  // No role applies to an admin, whichever key the call came with.
  if (call.userId !== null && admins?.has(call.userId)) return 'passes';
  const can = (rights: Rights, caller: number) =>
    rights.active &&
    canCall(rights.rows, call.service, call.verb, call.resource ?? '', caller);
  const before = [can(saved, 1), can(saved, SCRIPT)];
  const after = [can(next, 1), can(next, SCRIPT)];
  // Refused already, whatever is saved now.
  if (!before.some(Boolean)) return 'passes';
  if (!after.some(Boolean)) {
    return call.userId !== null && !admins ? 'admins' : 'refused';
  }
  if (before.some((could, i) => could && !after[i])) return 'scripts';
  if (filtersDiffer(saved, next, call)) return 'records';
  return /(^|; )related=/.test(call.query ?? '') &&
    touches(saved, next, call.service, 'GET')
    ? 'related'
    : 'passes';
}

export interface Tally {
  calls: number;
  last: Date | null;
  callers: string[];
  /** Tables, or paths where a call was for something else. */
  places: string[];
  /** Asks the server for these calls and few others. */
  filter: Pick<CallFilter, 'appId' | 'service' | 'table' | 'verb'>;
}

export interface Effect {
  refused: Tally;
  unsure: Tally;
  why: Exclude<Verdict, 'passes' | 'refused'>[];
  /** Not all calls on record were looked at, so there may be more. */
  partial: boolean;
}

/** The one value all calls share. */
function same<T>(calls: Call[], of: (call: Call) => T): T | undefined {
  const values = new Set(calls.map(of));
  return values.size === 1 ? [...values][0] : undefined;
}

const callerOf = (call: Call) => call.caller ?? call.user ?? call.agent ?? '';

function tally(calls: Call[]): Tally {
  const newest = [...calls].sort((a, b) => b.at.getTime() - a.at.getTime());
  return {
    calls: calls.length,
    last: newest[0]?.at ?? null,
    callers: [...new Set(newest.map(callerOf))].filter(Boolean),
    places: [
      ...new Set(
        newest.map(
          call =>
            call.table ??
            [call.service, call.resource].filter(Boolean).join('/')
        )
      ),
    ],
    filter: {
      appId: same(calls, call => call.appId) ?? undefined,
      service: same(calls, call => call.service),
      table: same(calls, call => call.table) ?? undefined,
      verb: same(calls, call => call.verb),
    },
  };
}

/** Null when no call is affected. */
export function effectOf(
  calls: Call[],
  partial: boolean,
  saved: Rights,
  next: Rights,
  admins?: Admins
): Effect | null {
  const refused: Call[] = [];
  const unsure: Call[] = [];
  const why = new Set<Effect['why'][number]>();
  for (const call of calls) {
    const found = verdict(saved, next, call, admins);
    if (found === 'refused') refused.push(call);
    else if (found !== 'passes') {
      unsure.push(call);
      why.add(found);
    }
  }
  return refused.length || unsure.length
    ? {
        refused: tally(refused),
        unsure: tally(unsure),
        why: [...why],
        partial,
      }
    : null;
}

const few = (names: string[], others: string) =>
  names.length < 3
    ? and(names)
    : `${names[0]} and ${names.length - 1} other ${others}`;

/** The line for the save bar, in one or two sentences. */
export function effectWords(
  { refused, unsure, why, partial }: Effect,
  now = new Date()
): TranslatableText[] {
  const what = (tally: Tally) => ({
    count: tally.calls.toLocaleString('en-US'),
    who: few(tally.callers, 'callers') || 'someone',
    what: few(tally.places, 'places'),
    last: tally.last ? inText(tally.last, now) : '',
  });
  const size = ({ calls }: Tally) => (calls === 1 ? 'One' : 'Many');
  if (!refused.calls) {
    return [
      { key: `roles.effect.unsure${size(unsure)}`, params: what(unsure) },
      { key: `roles.effect.why.${why[0]}` },
    ];
  }
  return [
    {
      key: `roles.effect.${partial ? 'atLeast' : 'refused'}${size(refused)}`,
      params: what(refused),
    },
    ...(unsure.calls
      ? [{ key: 'roles.effect.more', params: { count: what(unsure).count } }]
      : []),
  ];
}

/* ---- last used ---- */

/** `none`: no call on record. `unanswered`: only calls that were turned down.
 *  `before`: the last call of all was turned down,
 *  so the last answered one was earlier. */
export type LastUse = { at: Date; before: boolean } | 'none' | 'unanswered';

export const letThrough = (used: Used): number => used.ok + used.failed;

export function lastOf(used: Used[]): LastUse | null {
  let last: { at: Date; before: boolean } | null = null;
  for (const entry of used) {
    if (!letThrough(entry) || !entry.lastAt) continue;
    if (last && entry.lastAt <= last.at) continue;
    last = {
      at: entry.lastAt,
      before:
        entry.limited > 0 ||
        (!!entry.lastRefusedAt && entry.lastRefusedAt >= entry.lastAt),
    };
  }
  return last;
}
