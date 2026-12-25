import { HttpClient } from '@angular/common/http';
import { NgZone, Injectable, computed, inject, signal } from '@angular/core';
import {
  Observable,
  Subject,
  catchError,
  concatMap,
  debounceTime,
  filter,
  finalize,
  forkJoin,
  map,
  of,
  share,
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
import { DfAccessUsageService } from '../services/df-access-usage.service';
import { DfPaywallService } from '../services/df-paywall.service';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { canManageAdmins } from '../utilities/admins-access';
import { AppError, normalizeError } from '../utilities/app-error';
import { silent } from '../utilities/http-contexts';
import { systemWrites$ } from '../utilities/system-writes';
import { filterUserServices } from '../utilities/user-services';
import {
  FinishedStep,
  LaterChoices,
  deriveGoals,
  finishedBetween,
  needsByPath,
  newByPath,
  nextFor,
} from './goals.logic';
import { SETUP_NAV, SetupFacts, apiRowKey, deriveSetup } from './setup.logic';
import {
  API_PORTS,
  ApiPort,
  GoalState,
  GoalStep,
  SetupId,
  SetupState,
  StepId,
} from './setup.types';

type Source = Exclude<keyof SetupFacts, 'locked'>;
type List<T> = { resource?: T[] };
/** null = refused, undefined = the read failed. */
type Read<T> = Observable<T | null | undefined>;

const DISMISSED_NAME = 'ui_setup';
const DISMISSED_URL = `${BASE_URL}/system/custom`;
const LATER_NAME = 'ui_setup_later';
const LATER_URL = `${BASE_URL}/user/custom`;
const LATER_KEY = 'setupLater';
const HIDDEN_KEY = 'setupHidden';
const DISMISSED_KEY = 'setupDismissed';
const FACTS_KEY = 'setupFacts';
const MAX_AGE_MS = 60_000;
const LICENSE_WAIT_MS = 10_000;
const NOTHING_KNOWN: Record<keyof SetupFacts, unknown> = {
  services: null,
  groups: null,
  labels: null,
  roles: null,
  apps: null,
  usage: null,
  limits: null,
  masking: null,
  baselines: null,
  mcp: null,
  admins: null,
  catalog: null,
  channels: null,
  scripts: null,
  tasks: null,
  aauth: null,
  agentCalls: null,
  locked: [],
};

/** A write to one of these paths changes one of the facts. */
const REFRESH_ON: Array<[RegExp, Source[]]> = [
  [/^\/api\/v2\/system\/service(\/|\?|$)/, ['services', 'mcp', 'masking']],
  [/^\/api\/v2\/api_builder/, ['services']],
  [/^\/api\/v2\/system\/role/, ['roles']],
  [/^\/api\/v2\/system\/app/, ['apps']],
  [/^\/api\/v2\/system\/limit/, ['limits']],
  [/^\/api\/v2\/system\/data_masking/, ['masking']],
  [/^\/api\/v2\/system\/security_baseline/, ['baselines', 'masking']],
  [/^\/api\/v2\/system\/admin(\/|\?|$)/, ['admins']],
  [/^\/api\/v2\/system\/semantic/, ['catalog']],
  [/^\/_internal\/alerts/, ['channels']],
  [/^\/api\/v2\/system\/event_script/, ['scripts']],
  [/^\/api\/v2\/system\/scheduler/, ['tasks']],
  [/^\/api\/v2\/system\/aauth/, ['aauth']],
  [/^\/api\/v2\/system\/access_usage/, ['usage']],
  [/^\/api\/v2\/system\/(import|package|config_package)/, ['services']],
];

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
 * made after the page has painted, shared by Home, the sidebar and the goal in
 * the top bar, and refreshed when this browser changes something.
 */
@Injectable({ providedIn: 'root' })
export class DfSetupService {
  private http = inject(HttpClient);
  private accessUsage = inject(DfAccessUsageService);
  private zone = inject(NgZone);
  private systemConfig = inject(DfSystemConfigDataService);
  private paywall = inject(DfPaywallService);
  private userData = inject(DfUserDataService);

  private facts = signal<SetupFacts | null>(null);
  private dismissed = signal<ReadonlySet<string>>(new Set());
  private later = signal<LaterChoices>({});
  /** Moves on with every read, so a step put away until now comes back. */
  private now = signal(Date.now());
  readonly hidden = signal(localStorage.getItem(HIDDEN_KEY) === 'true');

  /** null until the first read has finished, or when the APIs are unknown. */
  readonly state = computed<SetupState | null>(() => {
    const facts = this.facts();
    // Without the APIs nothing can be said about any step.
    return facts?.services && facts.groups
      ? deriveSetup(facts, this.dismissed())
      : null;
  });

  /** The four goals, or null while `state` is. */
  readonly goals = computed<GoalState | null>(() => {
    const [state, facts] = [this.state(), this.facts()];
    return state && facts
      ? deriveGoals(state, facts, this.dismissed(), this.later(), this.now())
      : null;
  });

  /** Service type -> its name for people; what this installation can connect. */
  readonly typeNames = computed(() => this.facts()?.labels ?? {});

  /** Why the APIs could not be read the last time, or null. */
  readonly failure = signal<AppError | null>(null);

  /** The step this browser just finished. */
  readonly finished = signal<FinishedStep | null>(null);

  /** Sidebar path -> number of open items behind it. */
  readonly navTodo = computed(() => {
    const todo = new Map<string, number>();
    if (this.hidden()) return todo;
    for (const item of this.state()?.items ?? []) {
      if (item.state === 'open') todo.set(SETUP_NAV[item.id], 1);
    }
    return todo;
  });

  /** Sidebar path -> number of things that need a person now. */
  readonly navNeeds = computed(() => {
    const [state, facts] = [this.state(), this.facts()];
    return state && facts
      ? needsByPath(state, facts, this.dismissed(), this.now())
      : new Map<string, number>();
  });

  /** Sidebar path -> 1 for what is available there and not used yet. */
  readonly navNew = computed(() => {
    const state = this.state();
    return state && !this.hidden()
      ? newByPath(state, this.isAway)
      : new Map<string, number>();
  });

  private errors = new Map<Source, AppError>();
  private userId?: number;
  private readAt = 0;
  /** The shared "not needed" record exists, so it is updated, not created. */
  private saved = false;
  /** Choices made before that record was read, to put on top of it; null
   *  once it is known. */
  private waiting: Map<string, boolean> | null = new Map();
  private save$ = new Subject<void>();
  private stale = new Set<Source>();
  private refresh$ = new Subject<void>();

  constructor() {
    systemWrites$.subscribe(url => this.noteWrite(url));
    // One at a time: the first write creates the record, the rest update it.
    this.save$
      .pipe(
        concatMap(() =>
          this.http
            .request(this.saved ? 'PUT' : 'POST', DISMISSED_URL, {
              body: {
                resource: [
                  {
                    name: DISMISSED_NAME,
                    value: { dismissed: [...this.dismissed()] },
                  },
                ],
              },
              context: silent(),
            })
            .pipe(catchError(() => of(null)))
        )
      )
      .subscribe(res => (this.saved = this.saved || !!res));
    this.refresh$
      .pipe(
        debounceTime(400),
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
      .subscribe(partial => {
        const before = this.snapshot();
        if (this.facts()) this.merge(partial);
        const after = this.snapshot();
        const finished = before && after && finishedBetween(before, after);
        if (finished) this.finished.set(finished);
      });
  }

  /** Follow the session: read once per signed-in admin, forget on sign-out. */
  start(): void {
    this.userData.userData$.subscribe(user => {
      if (user?.id === this.userId) return;
      this.userId = user?.id;
      this.waiting = new Map();
      if (!user) sessionStorage.removeItem(FACTS_KEY);
      this.later.set(user ? this.rememberedLater(user.id) : {});
      this.finished.set(null);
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
        this.readAt = Date.now();
        this.loading = false;
        this.merge(facts);
        // Written while this was being read: the answer may be older.
        this.missed.forEach(source => this.stale.add(source));
        this.missed.clear();
        if (this.stale.size) this.refresh$.next();
      });
    this.readDismissed();
    this.readLater();
  }

  /** The user's services in these groups, or undefined while unknown. */
  countIn(groups: string[]): number | undefined {
    const facts = this.facts();
    if (!facts?.services || !facts.groups) return undefined;
    return filterUserServices(facts.services).filter(s =>
      groups.includes(facts.groups[s.type])
    ).length;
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
    this.now.set(Date.now());
    this.remember();
  }

  /**
   * Someone looks at the setup again. Calls made in the meantime do not pass
   * through this app, and other admins work here too, so read what may have
   * moved: the usage always, the rest when it is older than a minute.
   */
  revisit(): void {
    if (!this.facts()) return;
    this.stale.add('usage');
    if (!this.facts()?.agentCalls) this.stale.add('agentCalls');
    if (this.failure() || Date.now() - this.readAt > MAX_AGE_MS) {
      (Object.keys(this.sources) as Source[]).forEach(s => this.stale.add(s));
      this.readAt = Date.now();
    }
    this.refresh$.next();
  }

  /** Something behind this address changed. */
  noteWrite(url: string): void {
    for (const [pattern, sources] of REFRESH_ON) {
      if (!pattern.test(url)) continue;
      if (this.loading) sources.forEach(s => this.missed.add(s));
      if (this.facts()) sources.forEach(s => this.stale.add(s));
    }
    if (this.facts() && this.stale.size) this.refresh$.next();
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

  private snapshot() {
    const [state, goals] = [this.state(), this.goals()];
    return state && goals ? { state, goals } : null;
  }

  /** What to do after `finished`: first for the same API, then anywhere. */
  nextStep(): GoalStep | undefined {
    const row = this.state()?.rows.find(r => r.id === this.finished()?.apiId);
    return (row && nextFor(row, this.isAway)) ?? this.goals()?.next;
  }

  /** The next step on one API, for its own page. */
  nextStepFor(apiId: number): GoalStep | undefined {
    const row = this.state()?.rows.find(r => r.id === apiId);
    return row && !this.hidden() ? nextFor(row, this.isAway) : undefined;
  }

  private isAway = (id: StepId): boolean => {
    const until = this.later()[id];
    return until === 'never' || (!!until && until > this.now());
  };

  /** Puts a step away for this person, or takes it back with null. */
  putAway(id: StepId, until: number | 'never' | null): void {
    this.now.set(Date.now());
    this.later.update(({ [id]: _, ...rest }) =>
      until === null ? rest : { ...rest, [id]: until }
    );
    this.rememberLater();
    this.http
      .post(
        LATER_URL,
        {
          resource: [
            {
              name: LATER_NAME,
              // A list, as step names in keys would change their case, and
              // never empty, as an empty value comes back as text.
              value: {
                version: 1,
                steps: Object.entries(this.later()).map(([step, time]) => ({
                  step,
                  until: time,
                })),
              },
            },
          ],
        },
        { context: silent() }
      )
      .pipe(catchError(() => of(null)))
      .subscribe();
  }

  private readLater(): void {
    const user = this.userId;
    const mine = this.later();
    this.get<
      List<{
        name: string;
        value?: { steps?: Array<{ step: StepId; until: number | 'never' }> };
      }>
    >(LATER_URL).subscribe(res => {
      const steps = res?.resource?.find(r => r.name === LATER_NAME)?.value
        ?.steps;
      // Something put away while this was read is newer than the answer.
      if (user !== this.userId || mine !== this.later()) return;
      if (!Array.isArray(steps)) return;
      this.later.set(
        Object.fromEntries(steps.map(({ step, until }) => [step, until]))
      );
      this.rememberLater();
    });
  }

  private rememberedLater(id: number): LaterChoices {
    try {
      const saved = JSON.parse(localStorage.getItem(LATER_KEY) ?? 'null');
      return saved?.id === id ? saved.later : {};
    } catch {
      return {};
    }
  }

  private rememberLater(): void {
    localStorage.setItem(
      LATER_KEY,
      JSON.stringify({ id: this.userId, later: this.later() })
    );
  }

  /** "Not needed", for an item or for one API's port. Shared by all admins. */
  setDismissed(id: SetupId, value: boolean, api?: string): void {
    const key = api ? apiRowKey(id as ApiPort, api) : id;
    this.dismissed.update(set => withChoices(set, [[key, value]]));
    if (this.waiting) this.waiting.set(key, value);
    else this.saveDismissed();
  }

  private saveDismissed(): void {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...this.dismissed()]));
    this.save$.next();
  }

  setHidden(value: boolean): void {
    this.hidden.set(value);
    localStorage.setItem(HIDDEN_KEY, String(value));
  }

  private readDismissed(): void {
    this.waiting ??= new Map();
    try {
      const local = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]');
      this.dismissed.set(withChoices(local, this.waiting));
    } catch {
      localStorage.removeItem(DISMISSED_KEY);
    }
    // The list, not the record: a missing record is a 404.
    this.get<List<{ name: string; value?: { dismissed?: string[] } }>>(
      DISMISSED_URL
    ).subscribe(res => {
      const saved = res?.resource?.find(r => r.name === DISMISSED_NAME);
      this.saved = !!saved;
      const waiting = this.waiting ?? new Map<string, boolean>();
      this.waiting = null;
      if (saved?.value?.dismissed) {
        this.dismissed.set(withChoices(saved.value.dismissed, waiting));
      }
      if (waiting.size) this.saveDismissed();
    });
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
    const reads: Record<string, Observable<unknown>> = {};
    for (const name of names) {
      reads[name] = skip.has(name) ? of(null) : this.sources[name]();
    }
    return names.length
      ? (forkJoin(reads) as Observable<Partial<SetupFacts>>)
      : of({});
  }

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
        'system/app?fields=id,name,is_active,role_id,created_by_id,last_modified_date'
      ),
    usage: () =>
      this.accessUsage
        // A test call is a first call too.
        .load('app', { own: true })
        .pipe(
          map(usage => (usage.available ? [...usage.rows.values()] : null))
        ),
    limits: () => this.list('system/limit'),
    masking: () =>
      forkJoin([
        this.get<{ mode?: string }>(`${BASE_URL}/system/data_masking`),
        this.list<{
          service: string;
          scannedAt?: string | null;
          tables?: Array<{
            name: string;
            columns?: { masked?: number; review?: number };
          }>;
        }>('system/data_masking/table'),
      ]).pipe(
        map(([overview, services]) => {
          if (!overview) return overview;
          if (!services) return services;
          return {
            mode: overview.mode,
            services: Object.fromEntries(
              services.map(({ service, scannedAt, tables = [] }) => {
                const count = (of: 'masked' | 'review') =>
                  tables.reduce((sum, t) => sum + (t.columns?.[of] ?? 0), 0);
                return [
                  service,
                  {
                    scanned: !!scannedAt,
                    masked: count('masked'),
                    review: count('review'),
                    tables: tables.flatMap(({ name, columns }) =>
                      columns?.masked ? [{ name, masked: columns.masked }] : []
                    ),
                  },
                ];
              })
            ),
          };
        })
      ),
    baselines: () => this.list('system/security_baseline'),
    mcp: () =>
      this.list<{
        id: number;
        name: string;
        label?: string;
        isActive?: boolean;
        config?: { exposedServices?: string[] | null };
      }>('system/service?filter=type=mcp').pipe(
        known(rows =>
          rows.map(row => ({
            id: row.id,
            name: row.name,
            label: row.label,
            isActive: row.isActive,
            exposed: row.config?.exposedServices ?? null,
          }))
        )
      ),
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
    channels: () =>
      this.get<List<{ is_active?: boolean; target?: string }>>(
        '/_internal/alerts/channels'
      ).pipe(
        known(
          res =>
            res.resource?.map(c => ({
              isActive: c.is_active,
              target: c.target,
            })) ?? null
        )
      ),
    scripts: () => this.count('system/event_script?fields=name&limit=1'),
    tasks: () => this.count('system/scheduler?fields=id&limit=1'),
    aauth: () => this.get(`${BASE_URL}/system/aauth`),
    // Listing the tools is what this interface does itself; a call is not.
    agentCalls: () =>
      this.get<{ by_tool?: Array<{ requests?: number }> }>(
        '/_internal/ai/mcp-usage?period=30d'
      ).pipe(
        known(res =>
          Array.isArray(res.by_tool)
            ? res.by_tool.reduce((sum, t) => sum + (t.requests ?? 1), 0)
            : null
        )
      ),
  };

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

function withChoices(
  dismissed: Iterable<string>,
  choices: Iterable<[string, boolean]>
): Set<string> {
  const next = new Set(dismissed);
  for (const [key, value] of choices) {
    value ? next.add(key) : next.delete(key);
  }
  return next;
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
