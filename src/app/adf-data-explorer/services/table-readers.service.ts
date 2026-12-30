import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  filter,
  forkJoin,
  map,
  of,
  shareReplay,
  switchMap,
} from 'rxjs';
import { parseMcpConfig } from 'src/app/adf-mcp/mcp-effective';
import { serverMask } from 'src/app/adf-mcp/mcp-reach';
import {
  DfKeyCallsService,
  KeyCalls,
} from 'src/app/adf-apps/df-manage-apps/key-calls.service';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfRealValuesService } from 'src/app/shared/access/df-real-values.service';
import { BASE_URL, URLS } from 'src/app/shared/constants/urls';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { systemWrites$ } from 'src/app/shared/utilities/system-writes';
import {
  AgentRecord,
  KeyRecord,
  McpRecord,
  PersonRecord,
  PersonalScan,
  ReaderSources,
  RoleAccess,
} from '../table-readers';

interface Role {
  id: number;
  name: string;
  isActive: boolean;
  roleServiceAccessByRoleId?: Array<{
    serviceId: number | null;
    component: string | null;
    verbMask: number;
    requestorMask: number;
    filters?: unknown[] | null;
  }>;
}

interface Person {
  id: number;
  name: string;
  email: string;
  isActive: boolean;
  lastLoginDate?: string | null;
  userToAppToRoleByUserId?: Array<{ roleId: number | null }>;
}

interface Agent {
  id: number;
  name: string;
  isActive: boolean;
  roleId: number | null;
  lastActiveAt: string | null;
}

interface McpSettings {
  exposedServices?: string[] | null;
  requireRoleAccess?: boolean;
  allowApiKeyAuth?: boolean;
}

type Rights = Omit<ReaderSources, 'values'>;

const MASKING = `${URLS.SYSTEM}/data_masking`;
/** This part is not installed or not in the license. */
const ABSENT = [404, 501];
const KEEP_MS = 30_000;

/** Reads everything that decides who gets the rows of a table. */
@Injectable({ providedIn: 'root' })
export class TableReadersService {
  private http = inject(HttpClient);
  private callers = inject(DfCallersService);

  private values = inject(DfRealValuesService);
  private keyCalls = inject(DfKeyCallsService);

  private log?: { at: number; calls$: Observable<KeyCalls | null> };
  private read?: { at: number; rights$: Observable<Rights> };
  private scans = new Map<
    string,
    { at: number; scan$: Observable<PersonalScan | null> }
  >();

  constructor() {
    this.values.changes$.subscribe(() => (this.read = undefined));
    systemWrites$
      .pipe(filter(url => url.includes(MASKING)))
      .subscribe(() => this.scans.clear());
  }

  /** Who can read what, and what they get of it. */
  sources(fresh = false): Observable<ReaderSources> {
    return forkJoin([this.rights(fresh), this.values.read(fresh)]).pipe(
      map(([rights, values]) => ({ ...rights, values }))
    );
  }

  /** The same, with the last real call of each key, by the log that its own
   *  page reads. */
  sourcesWithUse(fresh = false): Observable<ReaderSources> {
    return forkJoin([this.sources(fresh), this.lastCalls(fresh)]).pipe(
      map(([sources, log]) => ({
        ...sources,
        keys:
          sources.keys?.map(key => ({ ...key, realAt: lastReal(log, key) })) ??
          null,
      }))
    );
  }

  private lastCalls(fresh: boolean): Observable<KeyCalls | null> {
    if (fresh || !this.log || Date.now() - this.log.at > KEEP_MS) {
      this.log = {
        at: Date.now(),
        calls$: this.keyCalls.read().pipe(shareReplay(1)),
      };
    }
    return this.log.calls$;
  }

  /** Kept for a short while, so going from table to table asks nothing. */
  rights(fresh = false): Observable<Rights> {
    if (fresh || !this.read || Date.now() - this.read.at > KEEP_MS) {
      this.read = {
        at: Date.now(),
        rights$: this.readRights(fresh).pipe(shareReplay(1)),
      };
    }
    return this.read.rights$;
  }

  /** The columns a scan found personal data in; null without a scan. */
  personal(service: string): Observable<PersonalScan | null> {
    let kept = this.scans.get(service);
    if (!kept || Date.now() - kept.at > KEEP_MS) {
      kept = {
        at: Date.now(),
        scan$: this.readScan(service).pipe(shareReplay(1)),
      };
      this.scans.set(service, kept);
    }
    return kept.scan$;
  }

  private readRights(fresh: boolean): Observable<Rights> {
    return forkJoin({
      keys: this.callers.all(fresh).pipe(
        map(callers =>
          callers.map(
            (c): KeyRecord => ({
              id: c.keyId,
              name: c.name,
              apiKey: c.apiKey,
              active: c.active,
              roleId: c.roleId,
              lastUsedAt: c.lastUsedAt,
              calls: c.calls,
              usageKnown: c.usageKnown !== false,
            })
          )
        ),
        catchError(() => of(null))
      ),
      roles: this.roles(),
      people: this.people(URLS.SYSTEM_USER),
      admins: this.people(URLS.SYSTEM_ADMIN),
      agents: this.agents(),
      servers: this.servers(),
    });
  }

  private readScan(service: string): Observable<PersonalScan | null> {
    return this.list<{
      table: string;
      column: string;
      verdict: string;
      tier: string | null;
      class?: string | null;
      evidence?: { lines?: Array<{ text: string }> };
    }>(`${MASKING}/column`, { service }).pipe(
      map(columns => {
        const scan: PersonalScan = new Map();
        for (const { table, column, verdict, evidence, ...is } of columns) {
          const found = scan.get(table) ?? [];
          // A new table is under review as a whole until a scan has read it.
          const unread = evidence?.lines?.some(({ text }) =>
            text.startsWith('Not scanned yet')
          );
          if (verdict !== 'clear' && !unread) {
            found.push({
              name: column,
              tier: is.tier,
              class: is.class,
              ...(verdict === 'review' && { waits: true }),
            });
          }
          scan.set(table, found);
        }
        return scan;
      }),
      catchError(() => of(null))
    );
  }

  private roles(): Observable<RoleAccess[] | null> {
    return forkJoin([
      this.list<Role>(URLS.ROLES, {
        fields: 'id,name,is_active',
        related: 'role_service_access_by_role_id',
      }),
      this.list<{ id: number; name: string }>(URLS.SYSTEM_SERVICE, {
        fields: 'id,name',
      }),
    ]).pipe(
      map(([roles, services]) => {
        const names = new Map(services.map(s => [s.id, s.name]));
        return roles.map(role => ({
          id: role.id,
          name: role.name,
          active: role.isActive,
          rows: (role.roleServiceAccessByRoleId ?? []).map(row => ({
            // No service means every service; an unknown one is not that.
            service: row.serviceId
              ? (names.get(row.serviceId) ?? `#${row.serviceId}`)
              : null,
            component: row.component,
            verbMask: row.verbMask,
            requestorMask: row.requestorMask,
            filtered: !!row.filters?.length,
          })),
        }));
      }),
      catchError(() => of(null))
    );
  }

  private people(url: string): Observable<PersonRecord[] | null> {
    return this.list<Person>(url, {
      fields: 'id,name,email,is_active,last_login_date',
      related: 'user_to_app_to_role_by_user_id',
    }).pipe(
      map(people =>
        people.map(p => ({
          id: p.id,
          name: p.name || p.email,
          active: p.isActive,
          lastSignIn:
            p.lastLoginDate === undefined
              ? undefined
              : parseDfDate(p.lastLoginDate),
          roleIds: (p.userToAppToRoleByUserId ?? [])
            .map(({ roleId }) => roleId)
            .filter((id): id is number => id !== null),
        }))
      ),
      catchError(() => of(null))
    );
  }

  private agents(): Observable<AgentRecord[] | null> {
    return this.list<Agent>(`${BASE_URL}/agents/agents`).pipe(
      map(agents =>
        agents.map(a => ({
          id: a.id,
          name: a.name,
          active: a.isActive,
          roleId: a.roleId,
          lastUsedAt: parseDfDate(a.lastActiveAt),
        }))
      ),
      catchError(noneWhenAbsent)
    );
  }

  /** The list leaves the settings out, so each server is asked for its own. */
  private servers(): Observable<McpRecord[] | null> {
    return this.list<{ id: number; name: string; label: string }>(
      URLS.SYSTEM_SERVICE,
      { fields: 'id,name,label', filter: '(type="mcp") and (is_active=1)' }
    ).pipe(
      switchMap(servers =>
        servers.length
          ? forkJoin(
              servers.map(server =>
                this.http
                  .get<{
                    config?: McpSettings;
                  }>(`${URLS.SYSTEM_SERVICE}/${server.id}`, {
                    context: silent(),
                  })
                  .pipe(
                    map(({ config }) => config ?? null),
                    catchError(() => of(null)),
                    map(
                      (config): McpRecord => ({
                        ...server,
                        exposes: config ? (config.exposedServices ?? []) : null,
                        asksRole: !!config?.requireRoleAccess,
                        takesKeys: config?.allowApiKeyAuth !== false,
                        verbs: offeredVerbs(config),
                      })
                    )
                  )
              )
            )
          : of([])
      ),
      catchError(noneWhenAbsent)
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
      .pipe(map(res => res?.resource ?? []));
  }
}

/** From before the log began, what was known until then. */
function lastReal(
  log: KeyCalls | null,
  { id, lastUsedAt }: KeyRecord
): Date | null | undefined {
  if (!log) return undefined;
  const before = lastUsedAt && lastUsedAt < log.from ? lastUsedAt : null;
  return log.last.get(id) ?? before;
}

/** The methods a server passes on to each of its databases. */
function offeredVerbs(config: McpSettings | null): Record<string, number> {
  const parsed = parseMcpConfig(config);
  return Object.fromEntries(
    parsed.exposedServices.map(name => [
      name,
      serverMask(parsed, { name, label: name, kind: 'db', active: true }),
    ])
  );
}

function isAbsent(error: unknown): boolean {
  return error instanceof HttpErrorResponse && ABSENT.includes(error.status);
}

function noneWhenAbsent(error: unknown): Observable<[] | null> {
  return of(isAbsent(error) ? [] : null);
}
