import { HttpClient } from '@angular/common/http';
import { NgZone, Injectable, computed, inject, signal } from '@angular/core';
import {
  Observable,
  Subject,
  catchError,
  concatMap,
  debounceTime,
  filter,
  forkJoin,
  map,
  of,
  share,
  switchMap,
  take,
  tap,
  timeout,
} from 'rxjs';
import { BASE_URL } from '../constants/urls';
import { DfPaywallService } from '../services/df-paywall.service';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { canManageAdmins } from '../utilities/admins-access';
import { AppError, normalizeError } from '../utilities/app-error';
import { silent } from '../utilities/http-contexts';
import { filterUserServices } from '../utilities/user-services';
import { SETUP_NAV, SetupFacts, apiRowKey, deriveSetup } from './setup.logic';
import {
  API_PORTS,
  ApiPort,
  SetupId,
  SetupItem,
  SetupState,
} from './setup.types';

type Source = Exclude<keyof SetupFacts, 'locked'>;
type List<T> = { resource?: T[] };
/** null = refused, undefined = the read failed. */
type Read<T> = Observable<T | null | undefined>;

const DISMISSED_NAME = 'ui_setup';
const DISMISSED_URL = `${BASE_URL}/system/custom`;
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
 * made after the page has painted, shared by Home, the sidebar dots and the
 * setup meter, and refreshed when this browser changes something.
 */
@Injectable({ providedIn: 'root' })
export class DfSetupService {
  private http = inject(HttpClient);
  private zone = inject(NgZone);
  private systemConfig = inject(DfSystemConfigDataService);
  private paywall = inject(DfPaywallService);
  private userData = inject(DfUserDataService);

  private facts = signal<SetupFacts | null>(null);
  private dismissed = signal<ReadonlySet<string>>(new Set());
  readonly hidden = signal(localStorage.getItem(HIDDEN_KEY) === 'true');

  /** null until the first read has finished, or when the APIs are unknown. */
  readonly state = computed<SetupState | null>(() => {
    const facts = this.facts();
    // Without the APIs nothing can be said about any step.
    return facts?.services && facts.groups
      ? deriveSetup(facts, this.dismissed())
      : null;
  });

  /** Why the APIs could not be read the last time, or null. */
  readonly failure = signal<AppError | null>(null);

  /** The step this browser just finished. */
  readonly finished = signal<SetupItem | null>(null);

  /** Sidebar path -> number of open items behind it. */
  readonly navTodo = computed(() => {
    const todo = new Map<string, number>();
    if (this.hidden()) return todo;
    for (const item of this.state()?.items ?? []) {
      if (item.state === 'open') todo.set(SETUP_NAV[item.id], 1);
    }
    return todo;
  });

  private finishedApi?: number;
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
          return this.read(sources);
        })
      )
      .subscribe(partial => {
        const before = this.state();
        if (this.facts()) this.merge(partial);
        this.noteFinished(before, this.state());
      });
  }

  /** Follow the session: read once per signed-in admin, forget on sign-out. */
  start(): void {
    this.userData.userData$.subscribe(user => {
      if (user?.id === this.userId) return;
      this.userId = user?.id;
      this.waiting = new Map();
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

  load(): void {
    const all = Object.keys(this.sources) as Source[];
    this.available()
      .pipe(
        switchMap(locked =>
          this.read(all, locked).pipe(map(facts => ({ ...facts, locked })))
        )
      )
      .subscribe(facts => {
        this.readAt = Date.now();
        this.merge(facts);
      });
    this.readDismissed();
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
    if (this.failure() || Date.now() - this.readAt > MAX_AGE_MS) {
      (Object.keys(this.sources) as Source[]).forEach(s => this.stale.add(s));
      this.readAt = Date.now();
    }
    this.refresh$.next();
  }

  /** Called for every successful write; see setupInterceptor. */
  noteWrite(url: string): void {
    if (!this.facts()) return;
    for (const [pattern, sources] of REFRESH_ON) {
      if (pattern.test(url)) sources.forEach(s => this.stale.add(s));
    }
    if (this.stale.size) this.refresh$.next();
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

  private noteFinished(before: SetupState | null, after: SetupState | null) {
    // A new API opens steps rather than finishing one; its own page leads on.
    if (before?.rows.length !== after?.rows.length) return;
    this.finishedApi = after?.rows.find((row, i) =>
      API_PORTS.some(
        port =>
          row.ports[port].state === 'ok' &&
          before?.rows[i].ports[port].state === 'open'
      )
    )?.id;
    const done = after?.items.find(item => {
      const old = before?.items.find(i => i.id === item.id);
      return (
        (item.state === 'ok' && old?.state === 'open') ||
        (item.done ?? 0) > (old?.done ?? 0)
      );
    });
    if (done) this.finished.set({ ...done });
  }

  /** What to do after `finished`: first for the same API, then anywhere. */
  nextStep(): SetupItem | undefined {
    const row = this.state()?.rows.find(r => r.id === this.finishedApi);
    const port = row && API_PORTS.find(p => row.ports[p].state === 'open');
    if (!row || !port) return this.state()?.next;
    const { link, count } = row.ports[port];
    return {
      id: port,
      state: 'open',
      locked: false,
      dismissed: false,
      api: row.label,
      link,
      count,
    };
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
        'system/role?fields=id,name,is_active&related=role_service_access_by_role_id'
      ),
    apps: () =>
      this.list('system/app?fields=id,name,is_active,role_id,created_by_id'),
    usage: () => this.list('system/access_usage?subject=app'),
    limits: () => this.list('system/limit'),
    masking: () =>
      forkJoin([
        this.get<{ mode?: string }>(`${BASE_URL}/system/data_masking`),
        this.list<{
          service: string;
          scannedAt?: string | null;
          tables?: Array<{ columns?: { masked?: number } }>;
        }>('system/data_masking/table'),
      ]).pipe(
        map(([overview, services]) => {
          if (!overview) return overview;
          if (!services) return services;
          return {
            mode: overview.mode,
            services: Object.fromEntries(
              services.map(s => [
                s.service,
                {
                  scanned: !!s.scannedAt,
                  masked: (s.tables ?? []).reduce(
                    (sum, t) => sum + (t.columns?.masked ?? 0),
                    0
                  ),
                },
              ])
            ),
          };
        })
      ),
    baselines: () => this.list('system/security_baseline'),
    mcp: () =>
      this.list<{
        id: number;
        name: string;
        isActive?: boolean;
        config?: { exposedServices?: string[] | null };
      }>('system/service?filter=type=mcp').pipe(
        known(rows =>
          rows.map(row => ({
            id: row.id,
            name: row.name,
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
    catalog: () => this.count('system/semantic?limit=1'),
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
