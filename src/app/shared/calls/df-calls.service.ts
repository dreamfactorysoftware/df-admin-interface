import {
  HttpClient,
  HttpErrorResponse,
  HttpParams,
} from '@angular/common/http';
import { Injectable, Injector, inject } from '@angular/core';
import {
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  switchMap,
  throwError,
} from 'rxjs';
import { DfAiAgentsService } from '../access/df-ai-agents.service';
import { BASE_URL } from '../constants/urls';
import { DfUserDataService } from '../services/df-user-data.service';
import { parseDfDate } from '../utilities/access-usage';
import { silent } from '../utilities/http-contexts';
import {
  AddressUse,
  Call,
  CallFilter,
  CallLog,
  ChangeFilter,
  LoggedChange,
  Page,
  Press,
  Recorded,
  Refusal,
  Summary,
  ToolCall,
  Undone,
  Used,
} from './calls.types';
import {
  MaskingNote,
  creditScan,
  mayBeOfScan,
  nameCors,
} from './change-origin';

type Dates = 'at' | 'firstAt' | 'lastAt' | 'lastRefusedAt';
type Raw<T> = Omit<T, Dates> & Partial<Record<Dates, string>>;
interface Reply<T> {
  resource?: Raw<T>[];
  meta?: {
    nextBefore?: number | null;
    since?: string | null;
    refusedSince?: string | null;
    fieldsSince?: string | null;
    views?: string[];
    /** The same three times, on servers that say them in one place. */
    recordedSince?: {
      calls: string | null;
      refused: string | null;
      columns: string | null;
    };
    retentionDays?: number | null;
    retentionSetting?: string | null;
    truncated?: boolean;
    /** Only of the list of addresses. */
    recorded?: boolean;
    counts?: Page<unknown>['counts'];
    totals?: Page<unknown>['totals'];
    refusals?: Raw<Refusal>[];
    older?: unknown[];
    olderMore?: boolean;
    beforeSince?: Page<unknown>['beforeSince'];
  };
}

/** Not there: an older server, or not for this admin. */
const GONE = [401, 403, 404, 501];
/** The most the server gives at once, and how often to ask for one screen. */
const MOST = 200;
const MOST_PAGES = 5;
/** A change of just now is among so many of the newest. */
const LATELY = 50;

/**
 * The single calls and changes the server wrote down. Every read gives null
 * where the server keeps no such log.
 */
@Injectable({ providedIn: 'root' })
export class DfCallsService {
  private http = inject(HttpClient);
  private injector = inject(Injector);
  /** Logs that turned out to be missing, so that nobody asks twice. */
  private gone = new Set<string>();

  constructor() {
    inject(DfUserDataService).userData$.subscribe(() => this.gone.clear());
  }

  calls(filter: CallFilter = {}): Observable<Page<Call> | null> {
    return this.withAgentKeys(
      filter,
      own => this.page<Call>('request_log', params(own)),
      (all, ofKeys) => mergePages(all, ofKeys, filter.slow)
    );
  }

  /** The server knows an agent by its tools and by the list of agents. What a
   *  key made for one does by itself is asked for besides. */
  private withAgentKeys<T>(
    filter: CallFilter,
    read: (filter: CallFilter) => Observable<T | null>,
    merge: (all: T, ofKeys: T[], keys: number[]) => T
  ): Observable<T | null> {
    if (!filter.agents) return read(filter);
    return this.injector
      .get(DfAiAgentsService)
      .all()
      .pipe(
        switchMap(agents => {
          const own = new Map(
            (agents ?? [])
              .flatMap(({ ownKeys }) => ownKeys)
              .map(({ id, since }) => [id, since])
          );
          const { agents: _, ...rest } = filter;
          const ofKey = (appId: number) => {
            const from = own.get(appId);
            const since =
              from && (!rest.since || from > rest.since) ? from : rest.since;
            return read({ ...rest, appId, since });
          };
          if (filter.appId) {
            return own.has(filter.appId) ? ofKey(filter.appId) : read(filter);
          }
          const keys = [...own.keys()];
          if (!keys.length) return read(filter);
          return forkJoin([read(filter), ...keys.map(ofKey)]).pipe(
            map(
              ([all, ...ofKeys]) =>
                all && merge(all, ofKeys.filter(isThere), keys)
            )
          );
        })
      );
  }

  /** What one call wrote into the log of the server. Null on a server that does
   *  not mark its lines. A number can belong to several calls, an id cannot. */
  log(of: { id: number } | { traceId: string }): Observable<CallLog | null> {
    return this.http
      .get<{
        resource?: Array<{ at: string; level: string; message: string }>;
        meta?: Partial<Omit<CallLog, 'lines'>>;
      }>(`${BASE_URL}/system/request_log`, {
        params: { ...params(of), view: 'log' },
        context: silent(),
      })
      .pipe(
        map(reply => {
          const { state, firstError, more, file, traceId } = reply?.meta ?? {};
          if (!state) return null;
          return {
            state,
            firstError: firstError ?? null,
            more: !!more,
            file: file ?? null,
            traceId: traceId ?? null,
            lines: (reply.resource ?? []).map(({ at, level, message }) => ({
              at: parseDfDate(at),
              level,
              message,
            })),
          };
        })
      );
  }

  /** What agents did on one MCP server. */
  tools(
    server: string,
    filter: CallFilter = {}
  ): Observable<Page<ToolCall> | null> {
    return this.page<ToolCall>('request_log', {
      ...params(filter),
      view: 'tools',
      server,
    });
  }

  /** What was really used, busiest first. Calls from here are no use. */
  used(filter: CallFilter = {}): Observable<Used[] | null> {
    return this.summary(filter).pipe(map(summary => summary && summary.rows));
  }

  /** The same with the date from which it is known. */
  summary(filter: CallFilter = {}): Observable<Summary | null> {
    return this.withAgentKeys(filter, own => this.sums(own), mergeSums);
  }

  /** Where calls came from, most first. Null too on a server that does not add
   *  them up. */
  addresses(filter: CallFilter = {}): Observable<AddressUse[] | null> {
    return this.read<AddressUse>('request_log', {
      ...params(filter),
      view: 'addresses',
    }).pipe(
      map(reply =>
        reply?.meta?.recorded === undefined
          ? null
          : (reply.resource ?? [])
              .map(row => ({
                address: row.address,
                calls: row.calls,
                tests: row.tests ?? 0,
                lastAt: parseDfDate(row.lastAt),
              }))
              .sort((a, b) => b.calls - a.calls)
      )
    );
  }

  private sums(filter: CallFilter): Observable<Summary | null> {
    return this.read<Used>('request_log', {
      ...params(filter),
      view: 'summary',
    }).pipe(
      map(
        reply =>
          reply && {
            rows: (reply.resource ?? []).map(
              row =>
                ({
                  ...row,
                  firstAt: parseDfDate(row.firstAt),
                  lastAt: parseDfDate(row.lastAt),
                  lastRefusedAt: parseDfDate(row.lastRefusedAt),
                }) as Used
            ),
            truncated: !!reply.meta?.truncated,
            ...recorded(reply),
          }
      )
    );
  }

  /** APIs made after `since`. The log knows an API by its name, which an older
   *  one can have had as well. */
  apisMadeAfter(since: Date): Observable<Map<string, Date>> {
    const { at } = params({ at: since });
    return this.http
      .get<{ resource?: Array<{ name: string; createdDate?: string }> }>(
        `${BASE_URL}/system/service`,
        {
          params: {
            fields: 'name,created_date',
            filter: `created_date>'${at}'`,
          },
          context: silent(),
        }
      )
      .pipe(
        map(
          res =>
            new Map(
              (res?.resource ?? []).flatMap(({ name, createdDate }) => {
                const madeAt = parseDfDate(createdDate);
                return madeAt ? [[name, madeAt] as const] : [];
              })
            )
        ),
        catchError(() => of(new Map<string, Date>()))
      );
  }

  /** Puts back everything that a press had changed. */
  undo({ id }: Pick<Press, 'id'>, reason = ''): Observable<unknown> {
    return this.http.post(
      `${BASE_URL}/system/change_log/${id}/undo`,
      reason ? { reason } : {},
      { params: { whole: true }, context: silent() }
    );
  }

  /** Undo right after a press. The history takes it back where it has the press
   *  and nothing in it but `types`, so that it says "Undone" there as well;
   *  else `otherwise` writes back what was. Null: the history did it. */
  takeBack<T>(
    press: string | undefined,
    /** Null: whatever it wrote. */
    types: Array<LoggedChange['type']> | null,
    otherwise: () => Observable<T>
  ): Observable<T | null> {
    if (!press) return otherwise();
    return this.presses({ limit: LATELY }).pipe(
      catchError(() => of(null)),
      switchMap((page): Observable<T | null> => {
        const found = page?.rows.find(({ actionId }) => actionId === press);
        return found?.undo?.possible &&
          found.entries.every(({ type }) => types?.includes(type) ?? true)
          ? this.undo(found).pipe(map(() => null))
          : otherwise();
      })
    );
  }

  /** The changes, one entry for each press. */
  presses(filter: ChangeFilter = {}): Observable<Page<Press> | null> {
    return this.read<RawPress>('change_log', {
      ...params(filter),
      grouped: 'true',
      undo: 'true',
    }).pipe(
      switchMap(reply => {
        if (!reply) return of(null);
        const { older, ...page } = pageOf<RawPress>(reply);
        const old = (older?.rows ?? []) as unknown as LoggedChange[];
        const presses = (page.rows as unknown as Array<RawPress & Press>).map(
          (row): Press => ({
            ...row,
            undone: undoneOf(row.undone),
            entries: (row.entries ?? [row]).map(entry => ({
              ...(entry as unknown as LoggedChange),
              at: parseDfDate(`${entry.at}`) ?? row.at,
              undone: undoneOf(entry.undone),
            })),
          })
        );
        return this.named([...presses.flatMap(p => p.entries), ...old]).pipe(
          map(entries => {
            let from = 0;
            const all = [
              ...presses.map(press => ({
                ...press,
                entries: entries.slice(from, (from += press.entries.length)),
              })),
              ...entries.slice(from).map(entry => ({
                ...entry,
                entries: [entry],
              })),
            ].map((press): Press => {
              const [entry] = press.entries;
              return entry.via === 'scan'
                ? { ...press, actor: entry.actor, via: 'scan' }
                : press;
            });
            return {
              ...page,
              rows: all.slice(0, presses.length),
              ...(older && {
                older: { ...older, rows: all.slice(presses.length) },
              }),
            };
          })
        );
      })
    );
  }

  changes(filter: ChangeFilter = {}): Observable<Page<LoggedChange> | null> {
    return this.page<LoggedChange>('change_log', {
      ...params(filter),
      undo: 'true',
    }).pipe(
      switchMap(page => {
        if (!page) return of(null);
        const { rows: logged, older } = page;
        return this.named([...logged, ...(older?.rows ?? [])]).pipe(
          map(all => ({
            ...page,
            rows: all.slice(0, logged.length),
            ...(older && {
              older: { ...older, rows: all.slice(logged.length) },
            }),
          }))
        );
      })
    );
  }

  /** With the names and the person that the log itself does not know. */
  private named(rows: LoggedChange[]): Observable<LoggedChange[]> {
    const all = nameCors(rows);
    return all.some(mayBeOfScan)
      ? this.maskingNotes().pipe(
          map(notes => all.map(row => creditScan(row, notes)))
        )
      : of(all);
  }

  /** What data masking noted about its scans; empty when it cannot be read. */
  private maskingNotes(): Observable<MaskingNote[]> {
    return this.http
      .get<{
        resource?: Array<Omit<MaskingNote, 'at'> & { at: string }>;
      }>(`${BASE_URL}/system/data_masking/activity`, {
        params: { kind: 'scan,mode', limit: 200 },
        context: silent(),
      })
      .pipe(
        map(res =>
          (res?.resource ?? []).map(note => ({
            ...note,
            at: parseDfDate(note.at) ?? new Date(0),
          }))
        ),
        catchError(() => of([]))
      );
  }

  /**
   * Reads on until `want` rows pass the test, for what the server cannot
   * filter by itself. `before` is where to go on; it is not null when it gave
   * up early.
   */
  collect<T>(
    read: (paging: {
      before?: number;
      limit: number;
    }) => Observable<Page<T> | null>,
    want: number,
    {
      before,
      only,
      pages = MOST_PAGES,
    }: { before?: number; only?: (row: T) => boolean; pages?: number } = {}
  ): Observable<Page<T> | null> {
    const limit = only ? MOST : Math.min(want, MOST);
    return read({ before, limit }).pipe(
      switchMap(page => {
        if (!page) return of(null);
        const rows = only ? page.rows.filter(only) : page.rows;
        if (page.before === null || rows.length >= want || pages <= 1) {
          return of({ ...page, rows });
        }
        return this.collect(read, want - rows.length, {
          before: page.before,
          only,
          pages: pages - 1,
        }).pipe(
          // A page that is suddenly gone must not pass for the end.
          map(rest =>
            rest
              ? {
                  ...rest,
                  rows: [...rows, ...rest.rows],
                  ...(page.older && { older: page.older }),
                }
              : { ...page, rows }
          )
        );
      })
    );
  }

  private page<T>(
    log: string,
    query: Record<string, string>
  ): Observable<Page<T> | null> {
    return this.read<T>(log, query).pipe(map(reply => reply && pageOf(reply)));
  }

  private read<T>(
    log: string,
    query: Record<string, string>
  ): Observable<Reply<T> | null> {
    if (this.gone.has(log)) return of(null);
    return this.http
      .get<Reply<T>>(`${BASE_URL}/system/${log}`, {
        params: new HttpParams({ fromObject: query }),
        context: silent(),
      })
      .pipe(
        catchError((err: unknown) => {
          if (!(err instanceof HttpErrorResponse && GONE.includes(err.status)))
            return throwError(() => err);
          if (err.status !== 401) this.gone.add(log);
          return of(null);
        })
      );
  }
}

interface RawPress {
  at?: string;
  undone?: Raw<Undone> | null;
  entries?: Array<Raw<Omit<LoggedChange, 'undone'>> & Pick<RawPress, 'undone'>>;
}

const undoneOf = (raw: unknown): Undone | null => {
  const undone = raw as Raw<Undone> | null | undefined;
  return undone
    ? { ...undone, at: parseDfDate(undone.at) ?? new Date(0) }
    : null;
};

function pageOf<T>(reply: Reply<T>): Page<T> {
  const { meta } = reply;
  const dated = (row: Raw<T>) =>
    ({ ...row, at: parseDfDate(row.at) ?? new Date(0) }) as T;
  return {
    rows: (reply.resource ?? []).map(dated),
    before: meta?.nextBefore ?? null,
    ...recorded(reply),
    ...(meta?.older && {
      older: {
        more: !!meta.olderMore,
        rows: (meta.older as Raw<T>[]).map((row, i) => ({
          ...dated(row),
          id: -1 - i,
        })),
      },
    }),
    ...(meta?.totals && { totals: meta.totals }),
    ...(meta?.beforeSince && { beforeSince: meta.beforeSince }),
    ...(meta?.counts && {
      counts: meta.counts,
      refusals: (meta.refusals ?? []).map(
        row => ({ ...row, lastAt: parseDfDate(row.lastAt) }) as Refusal
      ),
    }),
  };
}

const isThere = <T>(value: T | null): value is T => value !== null;

/** Newest first and each call once. What one of the lists has not reached yet
 *  waits for the next page. */
export function mergePages(
  all: Page<Call>,
  ofKeys: Page<Call>[],
  slow = false
): Page<Call> {
  const pages = [all, ...ofKeys];
  const before = Math.max(...pages.map(page => page.before ?? 0)) || null;
  const rows = new Map(
    pages.flatMap(page => page.rows).map(row => [row.id, row])
  );
  const newest = (a: Call, b: Call) => b.id - a.id;
  const longest = (a: Call, b: Call) =>
    (b.durationMs ?? 0) - (a.durationMs ?? 0);
  return {
    ...all,
    before,
    // One call can be in two of the lists.
    ...(ofKeys.length && { counts: undefined, refusals: undefined }),
    rows: [...rows.values()]
      .filter(({ id }) => !before || id >= before)
      .sort(slow ? longest : newest),
  };
}

/** The sums of a key hold what it did through a tool as well. */
export function mergeSums(
  all: Summary,
  ofKeys: Summary[],
  keys: number[]
): Summary {
  return {
    ...all,
    truncated: all.truncated || ofKeys.some(({ truncated }) => truncated),
    rows: [
      ...all.rows.filter(
        ({ appId }) => appId === null || !keys.includes(appId)
      ),
      ...ofKeys.flatMap(({ rows }) => rows),
    ],
  };
}

function recorded({ meta }: Reply<unknown>): Recorded {
  const { calls, refused, columns } = meta?.recordedSince ?? {
    calls: meta?.since,
    refused: meta?.refusedSince,
    columns: meta?.fieldsSince,
  };
  return {
    since: parseDfDate(calls),
    refusedSince: parseDfDate(refused),
    ...(columns !== undefined && { fieldsSince: parseDfDate(columns) }),
    retentionDays: meta?.retentionDays ?? null,
    ...(meta?.views && { views: meta.views }),
    ...(meta?.retentionSetting && { retentionSetting: meta.retentionSetting }),
  };
}

/** `{ appId: 4, since: … }` as the server names and writes it. */
function params(filter: object): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(filter)) {
    if (value === undefined || value === null || value === '') continue;
    const key = name.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
    out[key] =
      value instanceof Date
        ? value.toISOString().slice(0, 19).replace('T', ' ')
        : Array.isArray(value)
          ? value.join()
          : `${value}`;
  }
  return out;
}
