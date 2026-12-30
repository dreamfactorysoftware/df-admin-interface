import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  forkJoin,
  last,
  map,
  of,
  switchMap,
  take,
} from 'rxjs';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import {
  CallCount,
  Counted,
  countBy,
  countOf,
} from 'src/app/shared/calls/call-counts';
import {
  CallGroup,
  Kept,
  groupCalls,
  isKept,
  knownSince,
  needsLook,
  nowFor,
  recordedSince,
  refusedByRole,
  turnedDown,
} from 'src/app/shared/calls/call-words';
import { Call, Used } from 'src/app/shared/calls/calls.types';
import {
  DfCallCountsService,
  daysAgo,
} from 'src/app/shared/calls/df-call-counts.service';
import { DfCallContextService } from 'src/app/shared/calls/df-call-context.service';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { inText } from 'src/app/shared/calls/when';

/** What the log of single calls says about keys. */
export interface KeyCalls {
  /** Key -> its calls in 7 days. A key without any is not in it. */
  counts: Map<number, CallCount>;
  /** Every number is a minimum. */
  atLeast: boolean;
  /** Tests were counted, all of them or some. */
  tests: Counted['tests'];
  /** Key -> its last call, as far back as the log goes. */
  last: Map<number, Date>;
  /** Key -> its last refused call, tests left out, as far back. */
  denied: Map<number, Date>;
  /** Key -> calls that came with one it had before: how many of 7 days were
   *  refused for that, and whether there were no others. */
  old?: Map<number, { refused: number; only: boolean }>;
  /** Before this only the older statistics know of a last call. */
  from: Date;
  /** The same inside a sentence. */
  known: string;
  /** The sentence for it, where that is not the whole 7 days. */
  since: string;
  /** Since when the calls of `counts` were counted, inside a sentence; empty
   *  where that is the whole 7 days. */
  begins: string;
  /** Keys with a refusal that needs somebody. */
  look: Set<number>;
}

/** Somebody tested the key from these pages, and nobody called with it. */
export function onlyTested(
  log: KeyCalls | null | undefined,
  id: number,
  lastUsedAt: Date | null = null
): boolean {
  const count = log?.counts.get(id);
  return (
    !!log &&
    !!count?.tested &&
    !count.calls &&
    !log.last.has(id) &&
    !(lastUsedAt && lastUsedAt < log.from)
  );
}

/** When a call was last refused. The older statistics count a test like any
 *  other call, so they only say it for the time before the log. */
export function deniedIn(
  log: KeyCalls | null | undefined,
  id: number,
  counted: Date | null
): Date | null {
  if (!log) return counted;
  return log.denied.get(id) ?? (counted && counted < log.from ? counted : null);
}

/** What a key did in 7 days, as its state asks for it. */
export function weekOf(log: KeyCalls | null | undefined, id: number) {
  if (!log) return undefined;
  const { ok = 0, refused = 0, tested } = log.counts.get(id) ?? {};
  const old = log.old?.get(id);
  return {
    ok,
    // Its role did not refuse those.
    refused: refused - (old?.refused ?? 0),
    atLeast: log.atLeast,
    ...(old?.only && ({ fresh: tested ? 'tested' : 'waiting' } as const)),
  };
}

const byOldKey = ({ refused, lastReason }: Used): boolean =>
  !!refused && lastReason === 'old_key';

function oldIn(week: Used[], used: Used[]): NonNullable<KeyCalls['old']> {
  const old: NonNullable<KeyCalls['old']> = new Map();
  for (const { appId } of used.filter(byOldKey)) {
    if (appId === null) continue;
    const own = (row: Used) => row.appId === appId;
    old.set(appId, {
      refused: countOf(week.filter(row => own(row) && byOldKey(row))).refused,
      only: used
        .filter(own)
        .every(
          row =>
            !row.ok &&
            !row.limited &&
            !row.failed &&
            (!row.refused || byOldKey(row))
        ),
    });
  }
  return old;
}

export const KEY_CALL_DAYS = 7;
const MONTH = 30;

/** The calls of a key start with it: a database can give the number of a
 *  deleted key to a new one. */
export function sinceKey(since: Date, created?: Date | null): Date {
  return created && created > since ? created : since;
}
const NEWEST = 200;

/** A refusal that only the sums know of: the newest calls were others. */
function fromSum(used: Used): Call | null {
  const { appId, caller, roleId, service, table, verb } = used;
  if (!used.refused || !used.lastRefusedAt || !used.lastReason) return null;
  return {
    id: 0,
    at: used.lastRefusedAt,
    traceId: null,
    appId,
    caller,
    userId: used.userId ?? null,
    user: null,
    agent: null,
    roleId,
    role: null,
    service,
    resource: table && `_table/${table}`,
    table,
    verb,
    status: 401,
    outcome: 'refused',
    reason: used.lastReason,
    error: null,
    rows: null,
    durationMs: null,
    query: null,
    clientIp: null,
    console: false,
    tool: null,
    refusedService: used.lastRefusedService,
    refusedTable: used.lastRefusedTable,
  };
}

function tableOf(call: Call): [service: string, table: string] {
  const { service, table } = turnedDown(call) ?? call;
  return [service, table as string];
}

/** Every kind of refused call, from the calls where they were read. */
export function refusals(calls: Call[], used: Used[]): CallGroup[] {
  const groups = groupCalls(calls.filter(refusedByRole));
  const rest = used.flatMap(row => {
    const seen = groups.some(
      ({ last }) =>
        last.appId === row.appId &&
        last.service === row.service &&
        last.table === row.table &&
        last.verb === row.verb
    );
    return (!seen && fromSum(row)) || [];
  });
  return [...groups, ...groupCalls(rest.filter(refusedByRole))];
}

/** Reads what the log says about all keys, by the rule of the list of calls. */
@Injectable({ providedIn: 'root' })
export class DfKeyCallsService {
  private calls = inject(DfCallsService);
  private counts = inject(DfCallCountsService);
  private callers = inject(DfCallersService);
  private context = inject(DfCallContextService);

  /** Of all keys, or of one with its tests. Null where the server keeps no
   *  such log, or did not answer. */
  read(now = new Date(), appId?: number): Observable<KeyCalls | null> {
    return this.callers.all().pipe(
      catchError(() => of([] as Caller[])),
      take(1),
      switchMap(callers => {
        const made = new Map(
          callers.map(({ keyId, createdAt }) => [keyId, createdAt ?? null])
        );
        return this.readSince(made, now, appId);
      }),
      catchError(() => of(null))
    );
  }

  private readSince(
    made: Map<number, Date | null>,
    now: Date,
    appId?: number
  ): Observable<KeyCalls | null> {
    const from = (days: number) =>
      sinceKey(
        daysAgo(days, now.getTime()),
        appId === undefined ? null : made.get(appId)
      );
    const since = from(KEY_CALL_DAYS);
    const month = from(MONTH);
    const own = (id: number | null, at: Date | null) => {
      const start = id === null ? null : made.get(id);
      return !start || !at || at >= start;
    };
    const rowsOf = (rows: Used[]) =>
      rows.filter(row => own(row.appId, row.test?.at ?? row.lastAt));
    return this.counts
      .read({ appId, since }, { tests: appId !== undefined })
      .pipe(
        last(),
        switchMap(week =>
          week
            ? forkJoin({
                week: of(week),
                // Whether a refusal matters depends on what came before.
                before: this.calls.used({ appId, since: month }),
                page: this.calls.calls({
                  appId,
                  outcome: ['refused'],
                  console: false,
                  since,
                  limit: NEWEST,
                }),
              })
            : of(null)
        ),
        switchMap(read => {
          if (!read) return of(null);
          return this.ownTests(read.week.rows, made).pipe(
            map(rows => ({ ...read, week: { ...read.week, rows } }))
          );
        }),
        switchMap(read => {
          if (!read) return of(null);
          const { week, page } = read;
          const used = rowsOf(read.before ?? []);
          const known = recordedSince(week.recorded);
          const start = known && known > month ? known : month;
          const refused = (page?.rows ?? []).filter(call =>
            own(call.appId, call.at)
          );
          const latest = new Map<number, Date>();
          for (const [id, { lastAt }] of countBy(used, 'key')) {
            if (lastAt) latest.set(id, lastAt);
          }
          const denied = new Map<number, Date>();
          for (const { appId: id, lastRefusedAt: at } of used) {
            if (id === null || !at || !own(id, at)) continue;
            const before = denied.get(id);
            if (!before || at > before) denied.set(id, at);
          }
          return this.look(refusals(refused, used), used, now).pipe(
            map(look => ({
              counts: countBy(rowsOf(week.rows), 'key'),
              atLeast: week.atLeast,
              tests: week.tests,
              last: latest,
              denied,
              old: oldIn(rowsOf(week.rows), used),
              from: start,
              known: inText(start, now),
              since: knownSince({ since }, week.recorded, now),
              begins:
                week.recorded.since && week.recorded.since > since
                  ? inText(week.recorded.since, now)
                  : '',
              look,
            }))
          );
        })
      );
  }

  /** Tests come without a date. Where an older key had the same number, those
   *  of this one are asked for from the day it was made. */
  private ownTests(
    rows: Used[],
    made: Map<number, Date | null>
  ): Observable<Used[]> {
    const isOlder = ({ appId, firstAt }: Used) => {
      const start = appId === null ? null : made.get(appId);
      return !!start && !!firstAt && firstAt < start;
    };
    const again = [
      ...new Set(rows.filter(isOlder).map(({ appId }) => appId as number)),
    ].filter(id => rows.some(row => row.appId === id && !row.lastAt));
    if (!again.length) return of(rows);
    return forkJoin(
      again.map(appId =>
        this.counts.read({ appId, since: made.get(appId) as Date }).pipe(
          last(),
          map(own => own?.rows ?? [])
        )
      )
    ).pipe(
      map(own => [
        ...rows.filter(({ appId }) => appId === null || !again.includes(appId)),
        ...own.flat(),
      ])
    );
  }

  private look(
    groups: CallGroup[],
    used: Used[],
    today: Date
  ): Observable<Set<number>> {
    if (!groups.length) return of(new Set<number>());
    return forkJoin([this.callers.all(true), this.context.loadKept()]).pipe(
      switchMap(([callers, kept]) => {
        const wanted = groups.filter(group =>
          this.needs(group, used, callers, kept, true, today)
        );
        if (!wanted.length) return of<number[][]>([]);
        return forkJoin(
          wanted.map(group =>
            this.context
              .exists(...tableOf(group.last))
              .pipe(
                map(exists =>
                  this.needs(group, used, callers, kept, exists, today)
                    ? [group.last.appId as number]
                    : []
                )
              )
          )
        );
      }),
      map(found => new Set(found.flat()))
    );
  }

  private needs(
    group: CallGroup,
    used: Used[],
    callers: Caller[],
    kept: Kept[],
    exists: boolean | null,
    today: Date
  ): boolean {
    const { last } = group;
    const caller = callers.find(({ keyId }) => keyId === last.appId);
    return !!needsLook(group, {
      now: nowFor(last, caller),
      kept: kept.some(choice => isKept(choice, last)),
      used,
      exists,
      today,
    });
  }
}
