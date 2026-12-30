import { HttpClient } from '@angular/common/http';
import { NgZone, Injectable, computed, inject, signal } from '@angular/core';
import {
  Observable,
  Subject,
  catchError,
  debounceTime,
  filter,
  finalize,
  first,
  forkJoin,
  map,
  of,
  share,
  shareReplay,
  switchMap,
  take,
  tap,
  timeout,
} from 'rxjs';
import {
  SemanticOverviewRow,
  overviewTotals,
} from 'src/app/adf-semantic-catalog/semantic-catalog';
import { BASE_URL } from '../constants/urls';
import {
  ALERTS_API,
  delivers,
  missingBasics,
} from 'src/app/adf-alerts/alert-basics';
import type {
  AlertChannel,
  AlertRule,
} from 'src/app/adf-alerts/df-alert-channels.service';
import type { BaselineDetail } from 'src/app/adf-compliance/compliance.types';
import type {
  MaskingOverview,
  ServiceTables,
} from 'src/app/adf-data-masking/data-masking.types';
import {
  DfAccessUsageService,
  toAccessUsageResult,
} from '../services/df-access-usage.service';
import { DfPaywallService } from '../services/df-paywall.service';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { canManageAdmins } from '../utilities/admins-access';
import { AppError, normalizeError } from '../utilities/app-error';
import { withoutOwnCalls } from '../live/own-calls';
import { silent } from '../utilities/http-contexts';
import { systemWrites$ } from '../utilities/system-writes';
import { DfDecisionsService } from '../decisions/df-decisions.service';
import { StateKind, movedBy } from '../state/changes';
import { filterUserServices } from '../utilities/user-services';
import { ServerConfig, offeredBy, opensFor } from '../access/ai-agents';
import { DfCallsService } from '../calls/df-calls.service';
import { DfRealValuesService } from '../access/df-real-values.service';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import {
  maskingState,
  readDatabases,
} from 'src/app/adf-compliance/masking-state';
import { followedChecks } from './followed-baseline';
import { columnsToCount, maskingFact } from './masking-fact';
import {
  BaselineFact,
  SETUP_NAV,
  SetupFacts,
  UsageFact,
  deriveSetup,
  followedOf,
} from './setup.logic';
import { keyUsage$, savesUnderWay$ } from './setup.interceptor';
import { FollowedCheck, SetupId, SetupState } from './setup.types';

type Source = Exclude<keyof SetupFacts, 'locked'>;
type List<T> = { resource?: T[] };
/** null = refused, undefined = the read failed. */
type Read<T> = Observable<T | null | undefined>;

const FACTS_KEY = 'setupFacts';
/** One action often writes several records. */
const WRITE_PAUSE_MS = 150;
/** So long at most for the rest of an action that saves one after another. */
const SAVES_WAIT_MS = 5000;
/** When to look again at a scan that is still running: soon at first. */
const SCAN_PAUSE_MS = 3000;
const SCAN_PAUSE_MAX_MS = 30_000;
const LICENSE_WAIT_MS = 10_000;
const NOTHING_KNOWN: Record<keyof SetupFacts, unknown> = {
  services: null,
  groups: null,
  labels: null,
  roles: null,
  apps: null,
  usage: null,
  outside: null,
  limits: null,
  masking: null,
  baselines: null,
  mcp: null,
  agents: null,
  admins: null,
  catalog: null,
  alerts: null,
  scripts: null,
  tasks: null,
  aauth: null,
  locked: [],
};

/** A write to one of these paths changes one of the facts. */
const REFRESH_ON: Array<[RegExp, Source[]]> = [
  [/^\/api\/v2\/system\/security_baseline/, ['baselines']],
  [/^\/api\/v2\/system\/admin(\/|\?|$)/, ['admins']],
  [/^\/api\/v2\/system\/semantic/, ['catalog']],
  [/^\/_internal\/alerts/, ['alerts']],
  [/^\/api\/v2\/system\/event_script/, ['scripts']],
  [/^\/api\/v2\/system\/scheduler/, ['tasks']],
  [/^\/api\/v2\/system\/aauth/, ['aauth']],
  [/^\/api\/v2\/system\/access_usage/, ['usage', 'outside']],
  [/^\/api\/v2\/system\/(import|package|config_package)/, ['scripts']],
];
/** The rest follows the map that every page goes by. */
const SOURCES: Record<StateKind, Source[]> = {
  apis: ['services', 'catalog'],
  keys: ['apps'],
  roles: ['roles'],
  limits: ['limits'],
  servers: ['mcp'],
  agents: ['agents'],
  people: [],
  values: ['masking'],
};

/** Nearly every setting is behind some check of a baseline. */
const CHECKED = /^\/api\/v2\/system\/(?!custom|access_usage)/;

/** The system resource that has to exist for an item to be available. */
const NEEDS: Partial<Record<SetupId, string>> = {
  limit: 'limit',
  mask: 'data_masking',
  baseline: 'security_baseline',
  catalog: 'semantic',
  script: 'event_script',
  task: 'scheduler',
  aauth: 'aauth',
};

/**
 * What is set up on this instance and what is still open. One set of reads,
 * made after the page has painted, shared by every page that shows some of it,
 * and refreshed when this browser changes something.
 */
@Injectable({ providedIn: 'root' })
export class DfSetupService {
  private http = inject(HttpClient);
  private accessUsage = inject(DfAccessUsageService);
  private calls = inject(DfCallsService);
  private zone = inject(NgZone);
  private systemConfig = inject(DfSystemConfigDataService);
  private paywall = inject(DfPaywallService);
  private userData = inject(DfUserDataService);
  private maskingApi = inject(DfDataMaskingApiService);
  private values = inject(DfRealValuesService);
  private decisions = inject(DfDecisionsService);

  private facts = signal<SetupFacts | null>(null);
  private dismissed = this.decisions.marks;
  /** null until the first read has finished, or when the APIs are unknown. */
  readonly state = computed<SetupState | null>(() => {
    const facts = this.facts();
    // Without the APIs nothing can be said about any step.
    return facts?.services && facts.groups
      ? deriveSetup(facts, this.dismissed(), this.decisions.decided())
      : null;
  });

  /** The baseline somebody follows, with its checks as far as they are known. */
  readonly followed = computed(
    () => followedOf(this.facts()?.baselines ?? null) ?? null
  );

  /** Why the APIs could not be read the last time, or null. */
  readonly failure = signal<AppError | null>(null);

  private errors = new Map<Source, AppError>();
  private userId?: number;
  private stale = new Set<Source>();
  private refresh$ = new Subject<void>();

  constructor() {
    systemWrites$.subscribe(url => this.noteWrite(url));
    this.refresh$
      .pipe(
        debounceTime(WRITE_PAUSE_MS),
        // Between a new key and its limit the counts would be out of date.
        switchMap(() =>
          savesUnderWay$.pipe(
            first(count => !count),
            timeout({ first: SAVES_WAIT_MS, with: () => of(0) })
          )
        ),
        switchMap(() => {
          const sources = [...this.stale];
          this.stale.clear();
          let answered = false;
          return this.read(sources).pipe(
            tap(() => (answered = true)),
            // A later write ends this read; its sources are still due.
            finalize(() => {
              if (!answered) sources.forEach(s => this.stale.add(s));
            })
          );
        })
      )
      .subscribe(partial => this.update(partial));
    keyUsage$.subscribe(answer => this.noteUsage(answer));
    // Whoever asks first starts it: no page has to be open for that.
    this.start();
  }

  private update(partial: Partial<SetupFacts>): void {
    if (this.facts()) this.merge(partial);
  }

  /** A page that waits for the first call of a key asks every few seconds. What
   *  it hears must not be news to the counts beside it. */
  private noteUsage(answer: unknown): void {
    const { available, rows } = toAccessUsageResult(answer);
    if (!available || !this.facts()) return;
    const called = (usage: UsageFact[] | null | undefined) =>
      JSON.stringify(
        (usage ?? []).map(row => [
          row.subjectId,
          row.topServices?.map(({ service }) => service).sort(),
        ])
      );
    const usage = [...rows.values()].map(withoutOwnCalls) as UsageFact[];
    if (called(usage) !== called(this.facts()?.usage)) this.update({ usage });
  }

  /** Follow the session: read once per signed-in admin, forget on sign-out. */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.userData.userData$.subscribe(user => {
      if (user?.id === this.userId) return;
      this.userId = user?.id;
      if (!user) sessionStorage.removeItem(FACTS_KEY);
      this.facts.set(user?.isSysAdmin ? this.remembered(user.id) : null);
      this.errors.clear();
      this.failure.set(null);
      if (user?.isSysAdmin) {
        // Browsers call back outside the zone. A page whose guard shares one of
        // these reads would open there too, and never update.
        whenIdle(() =>
          this.zone.run(() => user.id === this.userId && this.load())
        );
      }
    });
  }

  private started = false;
  private loading = false;
  /** What was written during `load()`. */
  private missed = new Set<Source>();

  load(): void {
    this.loading = true;
    const all = Object.keys(this.sources) as Source[];
    this.available()
      .pipe(
        switchMap(locked =>
          this.read(all, locked).pipe(map(facts => ({ ...facts, locked })))
        )
      )
      .subscribe(facts => {
        this.loading = false;
        this.merge(facts);
        // Written while this was being read: the answer may be older.
        this.missed.forEach(source => this.stale.add(source));
        this.missed.clear();
        if (this.stale.size) this.refresh$.next();
      });
    this.decisions.load();
  }

  /** The user's services in these groups, or undefined while unknown. */
  countIn(groups: string[]): number | undefined {
    const facts = this.facts();
    if (!facts?.services || !facts.groups) return undefined;
    return filterUserServices(facts.services).filter(s =>
      groups.includes(facts.groups[s.type])
    ).length;
  }

  /** Those the instance came with, which the lists show as well. */
  builtInOf(groups: string[]): number {
    const { services, groups: groupOf } = this.facts() ?? {};
    const all = services?.filter(
      // One named after its type serves the pages of a package.
      ({ name, type }) =>
        name !== type && groups.includes(groupOf?.[type] ?? '')
    );
    return (all?.length ?? 0) - (this.countIn(groups) ?? 0);
  }

  /** A read that failed (undefined) leaves the last answer in place. */
  private merge(read: Partial<SetupFacts>): void {
    const known = Object.entries(read).filter(([, v]) => v !== undefined);
    this.facts.update(
      facts =>
        ({
          ...NOTHING_KNOWN,
          ...facts,
          ...Object.fromEntries(known),
        }) as SetupFacts
    );
    this.failure.set(
      this.errors.get('services') ?? this.errors.get('groups') ?? null
    );
    this.remember();
  }

  /** Something behind this address changed. */
  noteWrite(url: string): void {
    const sources = [
      ...REFRESH_ON.filter(([pattern]) => pattern.test(url)).flatMap(
        ([, list]) => list
      ),
      ...movedBy(url).flatMap(kind => SOURCES[kind]),
      ...(this.follows() && CHECKED.test(url) ? ['baselines' as const] : []),
    ];
    if (this.loading) sources.forEach(s => this.missed.add(s));
    if (this.facts()) sources.forEach(s => this.stale.add(s));
    if (this.facts() && this.stale.size) this.refresh$.next();
  }

  private follows(): boolean {
    return !!this.followed();
  }

  /** The last answer of this tab, so a reload shows the lights at once. */
  private remembered(id: number): SetupFacts | null {
    try {
      const saved = JSON.parse(sessionStorage.getItem(FACTS_KEY) ?? 'null');
      return saved?.id === id ? saved.facts : null;
    } catch {
      return null;
    }
  }

  private remember(): void {
    try {
      sessionStorage.setItem(
        FACTS_KEY,
        JSON.stringify({ id: this.userId, facts: this.facts() })
      );
    } catch {
      // Full or blocked storage only costs the head start.
    }
  }

  /** Items this licence or build does not have. */
  private available(): Observable<SetupId[]> {
    // The licence is not in the environment the login page reads. The page
    // after it reads it again, which can take longer than this one's turn.
    const license$ = this.systemConfig.environment$.pipe(
      map(environment => environment.platform?.license),
      filter(Boolean),
      take(1),
      timeout({ first: LICENSE_WAIT_MS, with: () => of('OPEN SOURCE') })
    );
    const system$ = this.systemConfig.system.resource.length
      ? of(this.systemConfig.system)
      : this.systemConfig.fetchSystemData().pipe(catchError(() => of(null)));
    return forkJoin([license$, system$.pipe(take(1))]).pipe(
      map(([license, system]) => {
        const names = new Set(system?.resource.map(r => r.name));
        return (Object.keys(NEEDS) as SetupId[]).filter(
          id =>
            this.paywall.isFeatureLocked(SETUP_NAV[id], license) ||
            (names.size > 0 && !names.has(NEEDS[id] as string))
        );
      })
    );
  }

  private read(
    names: Source[],
    locked: SetupId[] = this.facts()?.locked ?? []
  ): Observable<Partial<SetupFacts>> {
    const skip = new Set<Source>(
      locked.flatMap(id => {
        const source: Partial<Record<SetupId, Source>> = {
          limit: 'limits',
          mask: 'masking',
          baseline: 'baselines',
          catalog: 'catalog',
          script: 'scripts',
          task: 'tasks',
          aauth: 'aauth',
        };
        return source[id] ?? [];
      })
    );
    this.masking = this.readMasking();
    const reads: Record<string, Observable<unknown>> = {};
    for (const name of names) {
      reads[name] = skip.has(name) ? of(null) : this.sources[name]();
    }
    return names.length
      ? (forkJoin(reads) as Observable<Partial<SetupFacts>>)
      : of({});
  }

  /** Two facts come from masking; each round of reads asks for it once. */
  private readMasking() {
    return {
      overview$: this.get<MaskingOverview>(
        `${BASE_URL}/system/data_masking`
      ).pipe(shareReplay(1)),
      services$: this.list<ServiceTables>('system/data_masking/table').pipe(
        shareReplay(1)
      ),
    };
  }
  private masking = this.readMasking();

  private readonly types$ = this.get<
    List<{ name: string; group: string; label: string }>
  >(`${BASE_URL}/system/service_type?fields=name,group,label`, 'groups').pipe(
    // One request for both facts below.
    share()
  );

  private readonly sources: Record<Source, () => Read<unknown>> = {
    services: () =>
      this.list(
        'system/service?fields=id,name,label,type,is_active,created_by_id',
        'services'
      ),
    groups: () =>
      this.types$.pipe(
        known(res =>
          Object.fromEntries((res.resource ?? []).map(t => [t.name, t.group]))
        )
      ),
    labels: () =>
      this.types$.pipe(
        known(res =>
          Object.fromEntries((res.resource ?? []).map(t => [t.name, t.label]))
        )
      ),
    roles: () =>
      this.list(
        'system/role?fields=id,name,is_active,last_modified_date&related=role_service_access_by_role_id'
      ),
    apps: () =>
      this.list(
        'system/app?fields=id,name,description,is_active,role_id,created_by_id,last_modified_date'
      ),
    usage: () =>
      this.accessUsage
        .load('app')
        .pipe(
          map(usage => (usage.available ? [...usage.rows.values()] : null))
        ),
    // Tests from these pages are in none of its counts.
    outside: () =>
      this.calls.used().pipe(
        switchMap(used => {
          const last = (used ?? []).flatMap(({ lastAt }) =>
            lastAt ? [lastAt.getTime()] : []
          );
          return forkJoin([
            of(used),
            last.length
              ? this.calls.apisMadeAfter(new Date(Math.min(...last)))
              : of(new Map<string, Date>()),
          ]);
        }),
        map(
          ([used, madeAt]) =>
            used && [
              ...new Set(
                used
                  .filter(
                    // The built-in keys come with a session, not with a role.
                    ({ appId, roleId, ok, service, lastAt }) =>
                      appId !== null &&
                      roleId !== null &&
                      ok > 0 &&
                      // Not what an older API with this name got.
                      !(lastAt && lastAt < (madeAt.get(service) ?? 0))
                  )
                  .map(({ service }) => service)
              ),
            ]
        ),
        catchError(() => of(undefined))
      ),
    limits: () => this.list('system/limit'),
    masking: () =>
      forkJoin([
        this.masking.overview$.pipe(
          tap(res => this.followScan(res?.scan?.status))
        ),
        this.masking.services$,
        this.values.read().pipe(map(values => values ?? undefined)),
        this.masking.services$.pipe(
          switchMap(services => columnsToCount(services ?? [], this.maskingApi))
        ),
      ]).pipe(
        map(([overview, services, values, columns]) =>
          !overview
            ? overview
            : !services
              ? services
              : // Without an answer the last one stays.
                values && maskingFact(services, values, columns)
        )
      ),
    baselines: () =>
      this.list<BaselineFact>('system/security_baseline').pipe(
        switchMap(list => {
          const followed = followedOf(list ?? null);
          if (!list || !followed?.id) return of(list);
          return this.checksOf(followed.id).pipe(
            map(checks =>
              // Without an answer the last one stays.
              checks === undefined
                ? undefined
                : list.map(b =>
                    b === followed && checks ? { ...b, checks } : b
                  )
            )
          );
        })
      ),
    mcp: () =>
      this.list<{
        id: number;
        name: string;
        label?: string;
        isActive?: boolean;
        config?: ServerConfig;
      }>('system/service?filter=type=mcp').pipe(
        known(rows =>
          rows.map(row => ({
            id: row.id,
            name: row.name,
            label: row.label,
            isActive: row.isActive,
            exposed: offeredBy(row.config),
            letsIn: opensFor(row.config),
          }))
        )
      ),
    // Nothing where that package is missing.
    agents: () => this.list('agents/agents?fields=id,name,role_id,is_active'),
    // Only for those who can create admins.
    admins: () =>
      canManageAdmins(this.userData.userData)
        ? this.count('system/admin?fields=id&limit=2')
        : of(null),
    // Agents get approved entries only.
    catalog: () =>
      this.list<SemanticOverviewRow>('system/semantic').pipe(
        known(
          rows =>
            rows.filter(row => row.counts && overviewTotals(row).approved > 0)
              .length
        )
      ),
    alerts: () =>
      this.get<List<AlertChannel>>(`${ALERTS_API}/channels`).pipe(
        switchMap(channels => {
          if (!channels?.resource) return of(channels && null);
          // Set up is not enough: a message has to have arrived.
          const working = channels.resource.filter(delivers);
          return working.length ? this.hasBasics(working) : of(false);
        })
      ),
    scripts: () => this.count('system/event_script?fields=name&limit=1'),
    tasks: () => this.count('system/scheduler?fields=id&limit=1'),
    aauth: () => this.get(`${BASE_URL}/system/aauth`),
  };

  /** A channel alone tells nobody anything. A server that does not watch calls
   *  has no more to offer than that. */
  private hasBasics(channels: AlertChannel[]): Read<boolean> {
    return forkJoin([
      this.get<List<{ pattern: string }>>(`${ALERTS_API}/events`),
      this.get<List<AlertRule>>(`${ALERTS_API}/rules`),
    ]).pipe(
      map(([events, rules]) => {
        if (events === undefined || rules === undefined) return undefined;
        const offered = new Set(events?.resource?.map(e => e.pattern));
        return !missingBasics(channels, rules?.resource ?? []).some(event =>
          offered.has(event)
        );
      })
    );
  }

  /** The checks of the baseline that is followed, as they stand. */
  private checksOf(id: string): Read<FollowedCheck[]> {
    return forkJoin([
      this.get<BaselineDetail>(
        `${BASE_URL}/system/security_baseline/${encodeURIComponent(id)}`
      ),
      this.masking.overview$,
      this.masking.services$,
      this.values.read(),
    ]).pipe(
      switchMap(
        ([detail, overview, services, values]): Read<FollowedCheck[]> => {
          if (!detail) return of(detail);
          return readDatabases(services ?? [], name =>
            this.maskingApi.tableCount(name)
          ).pipe(
            map(databases =>
              followedChecks(detail, maskingState(overview, databases, values))
            )
          );
        }
      )
    );
  }

  private scanTimer?: ReturnType<typeof setTimeout>;
  private scanPause = SCAN_PAUSE_MS;
  private scanning = false;

  /** The end of a scan is no write of this browser. */
  private followScan(status?: string): void {
    clearTimeout(this.scanTimer);
    if (status !== 'running') {
      this.scanPause = SCAN_PAUSE_MS;
      if (this.scanning && this.follows()) {
        this.stale.add('baselines');
        this.refresh$.next();
      }
      this.scanning = false;
      return;
    }
    this.scanning = true;
    this.scanTimer = setTimeout(() => {
      if (!this.facts()) return;
      this.stale.add('masking');
      this.refresh$.next();
    }, this.scanPause);
    this.scanPause = Math.min(this.scanPause * 1.5, SCAN_PAUSE_MAX_MS);
  }

  private list<T>(path: string, source?: Source): Read<T[]> {
    return this.get<List<T>>(`${BASE_URL}/${path}`, source).pipe(
      known(res => res.resource ?? null)
    );
  }

  private count(path: string): Read<number> {
    return this.list(path).pipe(known(rows => rows.length));
  }

  /** Reads never raise a toast. `source` keeps the reason of a failure. */
  private get<T>(url: string, source?: Source): Read<T> {
    return this.http.get<T>(url, { context: silent() }).pipe(
      tap(() => source && this.errors.delete(source)),
      catchError(err => {
        const error = normalizeError(err, { url, method: 'GET' });
        if (source) this.errors.set(source, error);
        return of(error.status && error.status < 500 ? null : undefined);
      })
    );
  }
}

/** Reads an answer, and passes on that there was none. */
function known<T, R>(read: (answer: T) => R) {
  return map((answer: T | null | undefined): R | null | undefined =>
    answer === null
      ? null
      : answer === undefined
        ? undefined
        : read(answer as T)
  );
}

function whenIdle(run: () => void): void {
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(run, { timeout: 1500 });
  } else {
    setTimeout(run, 300);
  }
}
