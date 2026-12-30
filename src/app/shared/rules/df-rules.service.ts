import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, Signal, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import {
  EMPTY,
  Observable,
  Subject,
  catchError,
  combineLatest,
  concat,
  debounceTime,
  distinctUntilChanged,
  forkJoin,
  map,
  merge,
  mergeMap,
  of,
  startWith,
  switchMap,
  tap,
  throwError,
} from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { DfRealValuesService } from '../access/df-real-values.service';
import { DfPaidReadsService } from '../live/paid-reads.service';
import { DfCallCountsService, daysAgo } from '../calls/df-call-counts.service';
import { SERVICE_GROUPS } from '../constants/serviceGroups';
import { BASE_URL, URLS } from '../constants/urls';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { costsPerUse } from './charged';
import { DfMayOpenService } from '../shell/may-open.service';
import { changesOf } from '../state/changes';
import { ROUTES } from '../types/routes';
import { silent } from '../utilities/http-contexts';
import { filterUserServices } from '../utilities/user-services';
import { CallsOf, WeekAnswer, callsFrom, callsFromWeek } from './rule-calls';
import { RuleBook, Tries } from './rule-book';
import { TryAnswer, triesFrom } from './rule-tries';
import {
  rightsFromRoles,
  sheetFromRoles,
  valuesFromCallers,
} from './rules-from-roles';
import {
  DataSheetAnswer,
  RuleSheetAnswer,
  rightsFrom,
  sheetFrom,
  tablesFrom,
  valuesFrom,
} from './rules-from-server';
import type { ValuesBook } from './rule-values';
import type {
  Admin,
  Api,
  Limit,
  Part,
  Rights,
  Rule,
  Sheet,
  State,
  Tables,
} from './rules.types';
import type { Group } from './rule-groups';

/** Lists of tables that are read from databases at the same time. */
const AT_ONCE = 4;
const PAUSE_MS = 150;
const DAYS = 7;
const OWN = `${BASE_URL}/user/custom`;
const PINNED = 'ui_pinned';
const PERIODS = ['minute', 'hour', 'day', '7-day', '30-day'];
/** The shortest period first. */
const inOrder = (all: readonly Limit[]): Limit[] =>
  [...all].sort(
    (a, b) => PERIODS.indexOf(a.period) - PERIODS.indexOf(b.period)
  );

const DATABASE = SERVICE_GROUPS[ROUTES.DATABASE];
/** What an app calls. Sign-in, mail out, logs and AI servers are no data. */
const SHOWN = new Set([
  ...DATABASE,
  ...SERVICE_GROUPS[ROUTES.API_BUILDER],
  ...SERVICE_GROUPS[ROUTES.SCRIPTING],
  ...SERVICE_GROUPS[ROUTES.NETWORK],
  ...SERVICE_GROUPS[ROUTES.FILE],
]);

interface ServiceRow {
  id: number;
  name: string;
  label: string | null;
  type: string;
  isActive: boolean;
  createdById?: number | null;
}

/** The two parts nothing can be said without. */
interface Base {
  sheet: Sheet;
  rights: (tables: ReadonlyMap<string, Tables>) => Rights;
  /** From the server's sheet, which also names the tables. */
  answers: RuleSheetAnswer[] | null;
}

/**
 * Who may do what, and what arrives: read once for every page, and again after
 * each change made in this window. What stands stays while it is read again.
 * Ask `book()` for rules; ask `readTables()` for the tables of an API before
 * naming them.
 */
@Injectable({ providedIn: 'root' })
export class DfRulesService {
  private http = inject(HttpClient);
  private may = inject(DfMayOpenService);
  private user = inject(DfUserDataService);
  private config = inject(DfSystemConfigDataService);
  private masking = inject(DfDataMaskingApiService);
  private values = inject(DfRealValuesService);
  private readers = inject(TableReadersService);
  private counts = inject(DfCallCountsService);
  private paid = inject(DfPaidReadsService);

  private base = signal<Base | null>(null);
  private failed = signal(false);
  private valuesBook = signal<ValuesBook | null>(null);
  private callsOf = signal<CallsOf | null>(null);
  private limits = signal<ReadonlyMap<number, Limit> | null>(null);
  private tries = signal<Tries | null>(null);
  private lists = signal<ReadonlyMap<string, Tables>>(new Map());
  private gone = signal<ReadonlySet<Part>>(new Set());
  private busy = signal(true);

  /** When all of it was read the last time. */
  readonly stand = signal<Date | null>(null);
  /** What could not be read while the rest stands. */
  readonly missing: Signal<readonly Part[]> = computed(() => [...this.gone()]);
  /** `partly`: something in `missing`. `failed`: there is no book. */
  readonly state = computed<State>(() => {
    if (this.failed()) return 'failed';
    if (!this.base()) return 'loading';
    return this.gone().size ? 'partly' : 'ready';
  });
  /** Reading, also while an older book stands. */
  readonly reading = this.busy.asReadonly();

  /** Null until the first read is done, or when it failed. */
  readonly book = computed<RuleBook | null>(() => {
    const base = this.base();
    if (!base) return null;
    const lists = this.lists();
    return new RuleBook({
      sheet: {
        ...base.sheet,
        apis: base.sheet.apis.map(api => {
          const list = lists.get(api.name);
          return list?.state === 'ready'
            ? { ...api, tables: list.names.length }
            : api;
        }),
      },
      rights: base.rights(lists),
      values: this.valuesBook(),
      calls: this.callsOf(),
      limits: this.limits(),
      tries: this.tries(),
      tables: lists,
    });
  });

  readonly sheet = computed(() => this.book()?.facts.sheet ?? null);
  /** Groups with equal rights. */
  readonly callers = computed<readonly Group[]>(
    () => this.book()?.groups ?? []
  );
  readonly apis = computed<readonly Api[]>(() => this.book()?.apis ?? []);

  /** Callers and groups this person wants in front, on every device. */
  readonly pinned = signal<readonly string[]>([]);

  private again = new Subject<void>();
  private recount = new Subject<void>();
  /** Reads the number of calls; null for whom it is not read. */
  private calls$: Observable<unknown> | null = null;
  private wanted = new Subject<{ api: Api; fresh: boolean }>();

  constructor() {
    const parts$ = this.config.environment$.pipe(
      map(({ platform }) => platform?.rules),
      distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b))
    );
    const moved$ = merge(
      changesOf(
        'apis',
        'keys',
        'roles',
        'limits',
        'agents',
        'people',
        'values'
      ).pipe(
        tap(kinds => {
          if (kinds.includes('apis')) this.lists.set(new Map());
        }),
        debounceTime(PAUSE_MS)
      ),
      this.again
    ).pipe(startWith(null));
    const who$ = this.user.userData$.pipe(
      map(user => user?.id ?? null),
      distinctUntilChanged(),
      // Nothing of the person before.
      tap(() => this.clear())
    );
    combineLatest([who$, parts$, toObservable(this.may.who), moved$])
      .pipe(
        debounceTime(0),
        switchMap(([id, parts]) =>
          id === null ? EMPTY : this.readAll(parts ?? {})
        ),
        takeUntilDestroyed()
      )
      .subscribe();
    who$
      .pipe(
        switchMap(id => (id === null ? of([]) : this.readPinned())),
        takeUntilDestroyed()
      )
      .subscribe(pinned => this.pinned.set(pinned));
    who$
      .pipe(
        switchMap(() => this.recount),
        switchMap(() => (this.busy() ? EMPTY : (this.calls$ ?? EMPTY))),
        takeUntilDestroyed()
      )
      .subscribe();
    this.wanted
      .pipe(
        mergeMap(({ api, fresh }) => this.readList(api, fresh), AT_ONCE),
        takeUntilDestroyed()
      )
      .subscribe();
  }

  /** One rule by the id of a role or caller; null while it is not known. */
  rule(caller: string, api: Api, table: string | null = null): Rule | null {
    return this.book()?.rule(caller, api, table) ?? null;
  }

  /** Of these APIs, the paid databases that nobody has searched for personal
   *  data: nothing can be said about them. */
  unsearched(names: readonly string[]): Api[] {
    return this.apis().filter(
      api =>
        api.kind === 'tables' &&
        names.includes(api.name) &&
        costsPerUse(api) &&
        !(
          this.valuesBook()?.api(api.name)?.looked ??
          this.tables(api).state === 'ready'
        )
    );
  }

  tables(api: Api): Tables {
    return this.lists().get(api.name) ?? { state: 'unread', names: [] };
  }

  /** Call it when an API is unfolded. `fresh` asks the database again. */
  readTables(api: Api, fresh = false): void {
    const { state } = this.tables(api);
    if (api.kind === 'whole' || state === 'reading') return;
    if (state === 'ready' && !fresh) return;
    if (!fresh || !api.charged) return this.want(api, fresh);
    // This asks the database itself.
    this.paid.ask([api.name]).subscribe(may => may && this.want(api, true));
  }

  private want(api: Api, fresh: boolean): void {
    this.put(api.name, { state: 'reading', names: this.tables(api).names });
    this.wanted.next({ api, fresh });
  }

  /** For a page that is opened: calls are made without a rule being changed,
   *  so nothing else says that their number is an older one. */
  countAgain(): void {
    this.recount.next();
  }

  /** "Try again". */
  readAgain(): void {
    this.failed.set(false);
    this.again.next();
  }

  pin(id: string, on = true): void {
    const others = this.pinned().filter(one => one !== id);
    this.pinned.set(on ? [...others, id] : others);
    this.http
      .post(
        OWN,
        { resource: [{ name: PINNED, value: { callers: this.pinned() } }] },
        { context: silent() }
      )
      .pipe(catchError(() => of(null)))
      .subscribe();
  }

  private clear(): void {
    this.base.set(null);
    this.failed.set(false);
    this.valuesBook.set(null);
    this.callsOf.set(null);
    this.limits.set(null);
    this.tries.set(null);
    this.lists.set(new Map());
    this.gone.set(new Set());
    this.stand.set(null);
    this.busy.set(true);
  }

  private put(service: string, tables: Tables): void {
    this.lists.update(lists => new Map(lists).set(service, tables));
  }

  private lost(part: Part, is: boolean): void {
    if (this.gone().has(part) === is) return;
    this.gone.update(gone => {
      const next = new Set(gone);
      if (is) next.add(part);
      else next.delete(part);
      return next;
    });
  }

  // ---- reading ----

  private readAll(parts: {
    sheet?: boolean;
    tries?: boolean;
  }): Observable<unknown> {
    this.busy.set(true);
    const admin = this.may.who() === 'admin';
    this.calls$ = admin ? this.readCalls(!!parts.sheet) : null;
    // The rights stand first; the rest arrives in its own time.
    const base$ = (
      parts.sheet
        ? this.fromServer().pipe(
            catchError((error: unknown) =>
              // Its own role does not name the sheet: what it may see stands
              // in the lists.
              isRefused(error) ? this.fromRoles() : throwError(() => error)
            )
          )
        : this.fromRoles()
    ).pipe(
      tap(base => {
        this.base.set(base);
        this.failed.set(false);
      }),
      catchError(() => {
        // What was read before still holds more than nothing.
        if (this.base()) this.lost('rights', true);
        else this.failed.set(true);
        return EMPTY;
      }),
      tap(() => this.lost('rights', false))
    );
    const rest$ = merge(
      admin ? this.readValues() : EMPTY,
      this.readLimits(),
      this.calls$ ?? EMPTY,
      parts.tries ? this.readTries() : EMPTY
    );
    return concat(
      merge(base$, rest$),
      new Observable<never>(done => {
        this.busy.set(false);
        if (!this.failed()) this.stand.set(new Date());
        done.complete();
      })
    );
  }

  private fromServer(): Observable<Base> {
    return this.sheetOf({ tables: '1' }).pipe(
      map(answer => {
        const known = tablesFrom([answer]);
        if (!answer.meta?.tooLarge) {
          this.lists.set(
            new Map(
              answer.apis
                .filter(api => api.kind === 'tables' && api.tablesKnown)
                .map(({ service }) => [
                  service,
                  { state: 'ready', names: known.get(service) ?? [] },
                ])
            )
          );
        }
        const answers = [answer];
        return {
          sheet: sheetFrom(answer),
          rights: () => rightsFrom(answers),
          answers,
        };
      })
    );
  }

  private sheetOf(params: Record<string, string>): Observable<RuleSheetAnswer> {
    return this.http.get<RuleSheetAnswer>(`${URLS.SYSTEM}/rule_sheet`, {
      params,
      context: silent(),
    });
  }

  private fromRoles(): Observable<Base> {
    return forkJoin([
      this.readers.rights(true),
      this.list<ServiceRow>(URLS.SYSTEM_SERVICE, {
        fields: 'id,name,label,type,is_active,created_by_id',
      }),
      this.list<{ name: string; group: string }>(URLS.SERVICE_TYPE, {
        fields: 'name,group',
      }),
    ]).pipe(
      map(([facts, services, types]) => {
        const { roles } = facts;
        if (!roles || !facts.keys) throw new Error('errors.unknown');
        const group = new Map(types.map(type => [type.name, type.group]));
        const apis = filterUserServices(services)
          .filter(({ type }) => SHOWN.has(group.get(type) ?? ''))
          .map(
            ({ id, name, label, type, isActive }): Api => ({
              id,
              name,
              label: label || name,
              type,
              kind: DATABASE.includes(group.get(type) ?? '')
                ? 'tables'
                : 'whole',
              on: isActive !== false,
              tables: null,
            })
          )
          .sort((a, b) => a.label.localeCompare(b.label));
        const full = this.may.who() === 'admin';
        // Others cannot read these lists, which is no fault.
        this.lost('people', full && facts.people === null);
        this.lost('admins', full && facts.admins === null);
        const you = this.user.userData?.id;
        const sheet = sheetFromRoles({
          ...facts,
          roles,
          apis,
          admins:
            facts.admins?.map(
              ({ id, name, roleIds }): Admin => ({
                id,
                name,
                you: id === you,
                limited: roleIds.length > 0,
              })
            ) ?? null,
        });
        return {
          sheet,
          rights: lists =>
            rightsFromRoles(
              roles,
              new Map(
                [...lists]
                  .filter(([, { state }]) => state === 'ready')
                  .map(([name, { names }]) => [name, names])
              )
            ),
          answers: null,
        };
      })
    );
  }

  private readList(api: Api, fresh: boolean): Observable<unknown> {
    const answers = this.base()?.answers;
    // Without a sheet the list comes from the database itself.
    if (!answers && !fresh && api.charged) {
      this.put(api.name, { state: 'unread', names: [] });
      return of(null);
    }
    const names$: Observable<string[] | null> = answers
      ? this.sheetOf({
          service: api.name,
          tables: '1',
          limit: '1000',
          ...(fresh && { refresh: '1' }),
        }).pipe(
          map(answer => {
            answers.push(answer);
            this.base.update(
              base => base && { ...base, rights: () => rightsFrom(answers) }
            );
            const known = answer.apis.find(
              ({ service }) => service === api.name
            )?.tablesKnown;
            return known === false
              ? null
              : (tablesFrom([answer]).get(api.name) ?? []);
          })
        )
      : this.http
          .get<{ resource?: string[] }>(
            `${BASE_URL}/${encodeURIComponent(api.name)}/_table`,
            {
              params: { as_list: 'true', ...(fresh && { refresh: 'true' }) },
              context: silent(),
            }
          )
          .pipe(map(answer => answer.resource ?? []));
    return names$.pipe(
      switchMap(names => {
        if (names) {
          this.put(api.name, { state: 'ready', names });
          return of(null);
        }
        // The server has no list, and asks the database only when told to.
        // Where that can cost money, a person does.
        if (!fresh && !api.charged) return this.readList(api, true);
        this.put(api.name, { state: fresh ? 'failed' : 'unread', names: [] });
        return of(null);
      }),
      catchError(() => {
        this.put(api.name, { state: 'failed', names: [] });
        return of(null);
      })
    );
  }

  private readValues(): Observable<unknown> {
    const fromCallers = () =>
      this.values.read(true).pipe(
        map(values => {
          this.lost('values', values === null);
          return values && valuesFromCallers(values);
        })
      );
    return this.masking.overview(true).pipe(
      switchMap(({ features }) =>
        features?.includes('data_sheet')
          ? forkJoin([
              this.http.get<DataSheetAnswer>(`${URLS.SYSTEM}/data_sheet`, {
                context: silent(),
              }),
              this.values.read(true).pipe(catchError(() => of(null))),
            ]).pipe(
              map(([answer, callers]) => {
                this.lost('values', false);
                return valuesFrom(answer, callers);
              })
            )
          : fromCallers()
      ),
      catchError((error: unknown) => {
        // Not installed, not licensed or not for this person: no fault.
        this.lost('values', !isAbsent(error));
        return of(null);
      }),
      tap(book => this.valuesBook.set(book))
    );
  }

  private readLimits(): Observable<unknown> {
    if (!this.may.mayOpen('/api-security/rate-limiting')) return EMPTY;
    return this.list<{
      type: string;
      roleId: number | null;
      rate: number;
      period: string;
      verb?: string | null;
      isActive: boolean;
    }>(URLS.LIMITS, { fields: 'type,role_id,rate,period,verb,is_active' }).pipe(
      tap(limits => {
        this.lost('limits', false);
        const byRole = new Map<number, Limit[]>();
        for (const { type, roleId, isActive, rate, period, verb } of limits) {
          if (!isActive || type !== 'instance.role' || !roleId) continue;
          byRole.set(roleId, [
            ...(byRole.get(roleId) ?? []),
            { rate, period, ...(verb && { verb }) },
          ]);
        }
        this.limits.set(
          new Map(
            [...byRole].map(([role, all]): [number, Limit] => {
              const [first, ...more] = inOrder(all);
              return [role, { ...first, ...(more.length && { more }) }];
            })
          )
        );
      }),
      catchError((error: unknown) => {
        this.lost('limits', !isAbsent(error));
        return of(null);
      })
    );
  }

  private readCalls(counted: boolean): Observable<unknown> {
    const fromLog = () =>
      this.counts
        .read({ since: daysAgo(DAYS) })
        .pipe(map(found => (found ? callsFrom(found.rows) : null)));
    return (
      counted
        ? this.http
            .get<WeekAnswer>(`${URLS.SYSTEM}/request_log`, {
              params: { view: 'week' },
              context: silent(),
            })
            .pipe(
              map(callsFromWeek),
              // An older log knows no such view.
              catchError(() => fromLog())
            )
        : fromLog()
    ).pipe(
      tap(calls => {
        this.lost('calls', false);
        this.callsOf.set(calls);
      }),
      catchError((error: unknown) => {
        this.lost('calls', !isAbsent(error));
        return of(null);
      })
    );
  }

  private readTries(): Observable<unknown> {
    return this.http
      .get<TryAnswer>(`${URLS.SYSTEM}/rule_try`, { context: silent() })
      .pipe(
        tap(answer => {
          this.lost('tries', false);
          this.tries.set(triesFrom(answer));
        }),
        catchError((error: unknown) => {
          // 404: no run yet.
          this.lost('tries', !isAbsent(error));
          this.tries.set(null);
          return of(null);
        })
      );
  }

  private readPinned(): Observable<readonly string[]> {
    return this.list<{ name: string; value?: { callers?: string[] } }>(
      OWN
    ).pipe(
      map(all => all.find(({ name }) => name === PINNED)?.value?.callers ?? []),
      catchError(() => of([]))
    );
  }

  private list<T>(
    url: string,
    params: Record<string, string> = {}
  ): Observable<T[]> {
    return this.http
      .get<{ resource?: T[] }>(url, {
        params: { limit: 0, ...params },
        context: silent(),
      })
      .pipe(map(answer => answer?.resource ?? []));
  }
}

const isRefused = (error: unknown): boolean =>
  error instanceof HttpErrorResponse && [401, 403, 404].includes(error.status);

/** Not installed, not in the license, or not for this person. */
const isAbsent = (error: unknown): boolean =>
  error instanceof HttpErrorResponse &&
  [401, 402, 403, 404, 501].includes(error.status);
