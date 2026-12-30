import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import {
  Observable,
  TimeoutError,
  catchError,
  from,
  map,
  merge,
  mergeMap,
  of,
  switchMap,
  tap,
  timeout,
} from 'rxjs';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { ApiRow } from 'src/app/shared/setup/setup.types';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import {
  decodeEntities,
  friendlyMessage,
  normalizeError,
} from 'src/app/shared/utilities/app-error';
import { silent } from 'src/app/shared/utilities/http-contexts';

/** Few at a time: the page and other people need the server, too. */
const AT_ONCE = 2;
/** How long a check stands before the page makes another by itself. */
const STANDS_MS = 5 * 60_000;
const KEPT = 'homeHealth';
const PATIENCE_MS = 20_000;

/** A cheap read, by the part of the address where an API of that kind lives. */
const READS: Record<string, { path: string; params?: Record<string, string> }> =
  {
    // The list of tables is remembered; only a fresh one asks the database.
    database: { path: '/_table', params: { as_list: 'true', refresh: 'true' } },
    file: { path: '/' },
    network: { path: '/' },
  };

export interface ApiHealth {
  id: number;
  label: string;
  link: string;
  /** `skipped`: a call could do more than read, or cost money. */
  state: 'answered' | 'failed' | 'skipped';
  /** What came back instead of an answer: a text, or the key of one. */
  error?: string;
  /** The server's own words, where the text above puts them plainly. */
  detail?: string;
  charged?: boolean;
}

/** One part of the server itself, in the words of its answer. */
export interface ServerPart {
  name: string;
  /** Null when the server cannot tell. */
  ok: boolean | null;
  code: string;
  params?: { free?: number; total?: number; lastAt?: string };
  /** What a failed check means, in a sentence. The rest is missing on an older
   *  server, too. */
  consequence?: string | null;
  affects?: Array<{ what: string; count: number }>;
  /** The last problem, for a day after it ended. */
  gone?: { to: string; detail: string } | null;
}

/** One thing of how the server is set up (`setup` of system/health): its
 *  packages, app key, address and mail. */
export interface SetupCheck {
  name: string;
  /** Null when it could not be checked. */
  ok: boolean | null;
  code: string;
  /** The server's own sentence. */
  detail: string;
  params?: {
    count?: number;
    host?: string;
    savedAt?: string;
    readable?: number;
    apis?: Array<{ id: number; name: string; label: string }>;
    packages?: string[];
  };
  /** Only for whoever may do it. */
  fix?: SetupFix | null;
}

/** Commands to run on the server, in order, or a page of the interface. */
export interface SetupFix {
  kind: 'commands' | 'page';
  installation?: 'docker' | 'windows' | 'server';
  commands?: Array<{ do: string; command: string }>;
  /** Somebody can say that it is done; the server cannot see it. */
  confirm?: string;
  page?: 'email_service' | 'system_service';
  serviceId?: number | null;
}

interface HealthAnswer {
  checks?: ServerPart[];
  setup?: SetupCheck[];
}

export interface HealthCheck {
  /** Empty where the server does not check itself. */
  parts: ServerPart[];
  /** How many are called, and how many of these came back so far. */
  total: number;
  back: number;
  answered: number;
  failed: ApiHealth[];
  skipped: ApiHealth[];
  /** Had a problem in the check before, and has none now. */
  over?: Array<{ part: string } | { label: string }>;
  /** Set when all are back. */
  at: Date | null;
}

/** How the server itself is, and when it said so. */
export interface ServerCheck {
  /** Empty where it does not check itself, or not for this person. */
  parts: ServerPart[];
  at: Date;
}

/** One API, called alone or among all. */
export interface OneCheck {
  /** Null while it is called. */
  at: Date | null;
  /** Empty when it answered. */
  error: string;
  detail?: string;
}

/** What has to be known of an API to call it. */
export type CheckedApi = Pick<ApiRow, 'id' | 'name' | 'label' | 'link'> & {
  /** Each call can cost money: never called by itself. */
  charged?: boolean;
};

export const kindOf = ({ link }: Pick<ApiRow, 'link'>): string =>
  link.match(/\/api-types\/([^/]+)/)?.[1] ?? '';

interface Kept extends Omit<HealthCheck, 'at'> {
  at: string;
  user: number;
}

/** Calls every API once and asks the server how it is. */
@Injectable({ providedIn: 'root' })
export class DfApiHealthService {
  private http = inject(HttpClient);
  /** The last check of this visit; its time stands beside it. */
  readonly check = signal<HealthCheck | null>(null);
  /** The server's own answer (system/health), the same that the alerts for a
   *  problem of the server go by. */
  readonly server = signal<ServerCheck | null>(null);
  /** How the server is set up; null where it does not say. */
  readonly setup = signal<SetupCheck[] | null>(null);
  /** APIs that were called alone since. */
  private readonly alone = signal<Record<number, OneCheck>>({});
  /** Since when calls of an API fail without an answer in between, as the log
   *  has it, by its name. Without those where the server does not say, or where
   *  it began with an earlier API of the same name. */
  readonly failingSince = signal<Record<string, Date>>({});
  private run = 0;
  /** The last check that came to its end. */
  private before: HealthCheck | null = null;

  private user: number | null = null;

  constructor() {
    inject(DfUserDataService).userData$.subscribe(user => {
      const id = user?.id ?? null;
      if (id === this.user) return;
      this.user = id;
      this.run++;
      this.alone.set({});
      this.failingSince.set({});
      this.setup.set(null);
      this.before = this.kept();
      this.check.set(this.before);
      this.server.set(
        this.before?.at
          ? { parts: this.before.parts, at: this.before.at }
          : null
      );
      if (this.before?.failed.length) this.readFailing();
    });
  }

  /** What the page does by itself: a check when the last one is too old. */
  refresh(apis: CheckedApi[]): void {
    const check = this.check();
    if (check && (!check.at || Date.now() - check.at.getTime() < STANDS_MS)) {
      return;
    }
    this.start(apis);
  }

  /** Only the server itself, which costs it next to nothing: for a page that
   *  says how it is and calls no API. */
  askServer(): void {
    const known = this.server();
    if (known && Date.now() - known.at.getTime() < STANDS_MS) return;
    const take = this.takeParts();
    this.askParts().subscribe(parts => take(parts));
  }

  /** The server itself, now. False when it did not answer: what is known of it
   *  stays. */
  askNow(): Observable<boolean> {
    const take = this.takeParts();
    return this.http
      .get<HealthAnswer>(`${BASE_URL}/system/health`, { context: silent() })
      .pipe(
        timeout(PATIENCE_MS),
        tap(answer => take(answer?.checks ?? [], answer)),
        map(() => true),
        catchError(() => of(false))
      );
  }

  /** Somebody has the app key in a safe place. The key is not sent. */
  confirmKeySaved(): Observable<unknown> {
    const take = this.takeParts();
    return this.http
      .post<HealthAnswer>(`${BASE_URL}/system/health`, {
        confirm: 'app_key_saved',
      })
      .pipe(tap(answer => take(answer?.checks ?? [], answer)));
  }

  /** Sends the codes for forgotten passwords of administrators through this
   *  email service, then asks the server how it is. */
  useForPasswords(serviceId: number): Observable<boolean> {
    const services = `${BASE_URL}/system/service`;
    return this.http
      .get<{ resource: Array<{ id: number }> }>(services, {
        params: { filter: 'type="system"', fields: 'id' },
      })
      .pipe(
        switchMap(({ resource: [{ id }] }) =>
          this.http.patch(`${services}/${id}`, {
            config: { password_email_service_id: serviceId },
          })
        ),
        switchMap(() => this.askNow())
      );
  }

  /** For an answer to whoever is signed in now, not to the next one. */
  private takeParts(): (parts: ServerPart[], answer?: HealthAnswer) => void {
    const { user } = this;
    return (parts, answer) => {
      if (user !== this.user) return;
      if (answer) this.setup.set(answer.setup ?? null);
      this.server.set({ parts, at: new Date() });
      // Whoever reads the last check sees the same.
      this.check.update(check => (check?.at ? { ...check, parts } : check));
    };
  }

  /** What the last call of one API brought; null when it was not called. */
  of(id: number): OneCheck | null {
    const alone = this.alone()[id];
    const check = this.check();
    if (alone && (!check?.at || !alone.at || alone.at >= check.at)) {
      return alone;
    }
    if (!check?.at || check.skipped.some(api => api.id === id)) return null;
    const failed = check.failed.find(api => api.id === id);
    return failed ? { at: check.at, ...wordsOf(failed) } : null;
  }

  /** Calls one API; what Home says of it follows. `agreed`: somebody said yes
   *  to a call that may do more than read. */
  again(api: CheckedApi, agreed = false): void {
    const known = this.of(api.id);
    if (!(agreed || kindOf(api) in READS) || (known && !known.at)) return;
    const user = this.user;
    const set = (one: OneCheck) =>
      this.alone.update(all => ({ ...all, [api.id]: one }));
    set({ at: null, ...wordsOf(known) });
    this.call(api).subscribe(result => {
      if (user !== this.user) return;
      set({ at: new Date(), ...wordsOf(result) });
      if (result.error) this.readFailing();
      const check = this.check();
      if (!check?.at) return;
      const others = check.failed.filter(({ id }) => id !== api.id);
      const failed = result.state === 'failed' ? [...others, result] : others;
      // One that was left out counts from now on.
      const skipped = check.skipped.filter(({ id }) => id !== api.id);
      const more = check.skipped.length - skipped.length;
      const next = {
        ...check,
        failed,
        skipped,
        total: check.total + more,
        back: check.back + more,
        answered: check.answered + more + check.failed.length - failed.length,
        over: [
          ...(check.over ?? []),
          ...(others.length < check.failed.length && failed === others
            ? [{ label: api.label }]
            : []),
        ],
      };
      this.check.set(next);
      this.keep(next);
    });
  }

  /** The last check outlives a reload of the page, not the browser tab. */
  private kept(): HealthCheck | null {
    try {
      const kept: Kept = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null');
      return kept && kept.user === this.user
        ? { ...kept, at: new Date(kept.at) }
        : null;
    } catch {
      return null;
    }
  }

  private keep(check: HealthCheck): void {
    this.before = check;
    try {
      sessionStorage.setItem(
        KEPT,
        JSON.stringify({ ...check, user: this.user })
      );
    } catch {
      // Without room for it the next visit checks again.
    }
  }

  start(apis: CheckedApi[]): void {
    const run = ++this.run;
    const called = apis.filter(api => kindOf(api) in READS && !api.charged);
    const skipped = apis
      .filter(api => !called.includes(api))
      .map((api): ApiHealth => ({ ...named(api), state: 'skipped' }));
    const results: ApiHealth[] = [];
    let parts: ServerPart[] = [];
    const show = (at: Date | null) =>
      this.check.set({
        parts,
        total: called.length,
        back: results.length,
        answered: results.filter(r => r.state === 'answered').length,
        failed: results.filter(r => r.state === 'failed'),
        skipped,
        over: at ? overSince(this.before, parts, results) : [],
        at,
      });
    show(null);
    merge(
      this.askParts().pipe(
        tap(found => {
          parts = found;
          if (run === this.run) {
            this.server.set({ parts: found, at: new Date() });
          }
        })
      ),
      from(called).pipe(
        mergeMap(api => this.call(api), AT_ONCE),
        tap(result => results.push(result))
      )
    ).subscribe({
      next: () => run === this.run && show(null),
      complete: () => {
        if (run !== this.run) return;
        show(new Date());
        this.keep(this.check() as HealthCheck);
        this.readFailing();
      },
    });
  }

  /** Only asked where something fails. */
  private readFailing(): void {
    const failing =
      !!this.check()?.failed.length ||
      Object.values(this.alone()).some(({ error }) => error);
    if (!failing) return;
    const user = this.user;
    this.http
      .get<{ resource?: Array<{ service?: string; since?: string }> }>(
        `${BASE_URL}/system/request_log`,
        { params: { view: 'failing' }, context: silent() }
      )
      .pipe(
        map(answer =>
          (answer?.resource ?? []).flatMap(({ service, since }) => {
            const at = since ? parseDfDate(since) : null;
            return service && at ? [{ service, at }] : [];
          })
        ),
        switchMap(found =>
          found.length
            ? this.madeAt().pipe(
                map(made =>
                  found.filter(({ service, at }) => {
                    const from = made.get(service.toLowerCase());
                    return from !== undefined && from <= at.getTime();
                  })
                )
              )
            : of(found)
        ),
        catchError(() => of([]))
      )
      .subscribe(found => {
        if (user !== this.user) return;
        this.failingSince.set(
          Object.fromEntries(found.map(({ service, at }) => [service, at]))
        );
      });
  }

  /** When each API was created, by its name in small letters, as the log has
   *  it; 0 where that is not known. The log goes by the name alone. */
  private madeAt(): Observable<Map<string, number>> {
    return this.http
      .get<{
        resource?: Array<{ name: string; createdDate?: string }>;
      }>(`${BASE_URL}/system/service`, {
        params: { fields: 'name,created_date', limit: 0 },
        context: silent(),
      })
      .pipe(
        map(
          ({ resource }) =>
            new Map(
              (resource ?? []).map(({ name, createdDate }) => [
                name.toLowerCase(),
                parseDfDate(createdDate)?.getTime() ?? 0,
              ])
            )
        )
      );
  }

  /** An older server, or a restricted admin: only the APIs are checked. */
  private askParts(): Observable<ServerPart[]> {
    const { user } = this;
    return this.http
      .get<HealthAnswer>(`${BASE_URL}/system/health`, {
        context: silent(),
      })
      .pipe(
        timeout(PATIENCE_MS),
        tap(answer => {
          if (user === this.user) this.setup.set(answer?.setup ?? null);
        }),
        map(answer => answer?.checks ?? []),
        catchError(() => of([]))
      );
  }

  private call(api: CheckedApi): Observable<ApiHealth> {
    const kind = kindOf(api);
    const { path, params } = READS[kind] ?? { path: '', params: undefined };
    const url = `${BASE_URL}/${encodeURIComponent(api.name)}${path}`;
    const answered: ApiHealth = { ...named(api), state: 'answered' };
    // Without the mark of a test: a page reads here, nobody tried anything.
    return this.http
      .get(url, {
        params,
        context: silent(),
        // A remote service may answer with anything.
        responseType: 'text' as 'json',
      })
      .pipe(
        timeout(PATIENCE_MS),
        map(() => answered),
        catchError((err: unknown) =>
          of(
            // Its start page may not exist; saying so is an answer.
            (kind === 'network' || !(kind in READS)) &&
              err instanceof HttpErrorResponse &&
              err.status >= 400 &&
              err.status < 500
              ? answered
              : {
                  ...named(api),
                  state: 'failed' as const,
                  ...reasonOf(err, url),
                }
          )
        )
      );
  }
}

/** What was wrong in one check and is well in the next. */
export function overSince(
  before: HealthCheck | null,
  parts: ServerPart[],
  apis: ApiHealth[]
): HealthCheck['over'] {
  return [
    ...(before?.parts ?? [])
      .filter(
        ({ ok, name }) =>
          ok === false &&
          // The server says it itself, and for how long it was.
          parts.some(now => now.name === name && now.ok && !now.gone)
      )
      .map(({ name }) => ({ part: name })),
    ...apis
      .filter(
        ({ id, state }) =>
          state === 'answered' && before?.failed.some(api => api.id === id)
      )
      .map(({ label }) => ({ label })),
  ];
}

const named = ({ id, label, link, charged }: CheckedApi) => ({
  id,
  label,
  link,
  ...(charged && { charged }),
});

/** The last words stand until the next answer. */
const wordsOf = (
  from: Pick<ApiHealth, 'error' | 'detail'> | null
): Pick<OneCheck, 'error' | 'detail'> => ({
  error: from?.error ?? '',
  ...(from?.detail && { detail: from.detail }),
});

function reasonOf(
  err: unknown,
  url: string
): Pick<OneCheck, 'error' | 'detail'> {
  if (err instanceof TimeoutError) {
    return { error: `No answer in ${PATIENCE_MS / 1000} seconds` };
  }
  const said = err instanceof HttpErrorResponse ? messageIn(err.error) : '';
  if (!said) {
    return { error: normalizeError(err, { url, method: 'GET' }).message };
  }
  const error = friendlyMessage(said, 'GET');
  return { error, ...(error !== said && { detail: said }) };
}

/** The body is read as text, so the server's words have to be taken out. */
function messageIn(body: unknown): string {
  try {
    const message = JSON.parse(String(body))?.error?.message;
    return typeof message === 'string' ? decodeEntities(message) : '';
  } catch {
    return '';
  }
}
