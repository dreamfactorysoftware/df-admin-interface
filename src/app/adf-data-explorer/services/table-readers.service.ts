import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  shareReplay,
  switchMap,
} from 'rxjs';
import { AccessSettings } from 'src/app/adf-data-masking/data-masking.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { BASE_URL, URLS } from 'src/app/shared/constants/urls';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { silent } from 'src/app/shared/utilities/http-contexts';
import {
  AgentRecord,
  KeyRecord,
  Masking,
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
  userToAppToRoleByUserId?: Array<{ roleId: number | null }>;
}

interface Agent {
  id: number;
  name: string;
  isActive: boolean;
  roleId: number | null;
  lastActiveAt: string | null;
}

interface McpConfig {
  exposedServices?: string[] | null;
  requireRoleAccess?: boolean;
  allowApiKeyAuth?: boolean;
}

const MASKING = `${URLS.SYSTEM}/data_masking`;
/** This part is not installed or not in the license. */
const ABSENT = [404, 501];
const KEEP_MS = 30_000;

/** Reads everything that decides who gets the rows of a table. */
@Injectable({ providedIn: 'root' })
export class TableReadersService {
  private http = inject(HttpClient);
  private callers = inject(DfCallersService);

  private read?: { at: number; sources$: Observable<ReaderSources> };
  private scans = new Map<
    string,
    { at: number; scan$: Observable<PersonalScan | null> }
  >();

  /** Kept for a short while, so going from table to table asks nothing. */
  sources(fresh = false): Observable<ReaderSources> {
    if (fresh || !this.read || Date.now() - this.read.at > KEEP_MS) {
      this.read = {
        at: Date.now(),
        sources$: this.readSources(fresh).pipe(shareReplay(1)),
      };
    }
    return this.read.sources$;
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

  private readSources(fresh: boolean): Observable<ReaderSources> {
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
      masking: this.masking(),
    });
  }

  private readScan(service: string): Observable<PersonalScan | null> {
    return this.list<{
      table: string;
      column: string;
      verdict: string;
      tier: string | null;
      evidence?: { lines?: Array<{ text: string }> };
    }>(`${MASKING}/column`, { service }).pipe(
      map(columns => {
        const scan: PersonalScan = new Map();
        for (const { table, column, verdict, tier, evidence } of columns) {
          const found = scan.get(table) ?? [];
          // A new table is under review as a whole until a scan has read it.
          const unread = evidence?.lines?.some(({ text }) =>
            text.startsWith('Not scanned yet')
          );
          if (verdict !== 'clear' && !unread) {
            found.push({ name: column, tier });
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
      fields: 'id,name,email,is_active',
      related: 'user_to_app_to_role_by_user_id',
    }).pipe(
      map(people =>
        people.map(p => ({
          id: p.id,
          name: p.name || p.email,
          active: p.isActive,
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
                    config?: McpConfig;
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

  private masking(): Observable<Masking | null> {
    return this.http.get<{ mode: string }>(MASKING, { context: silent() }).pipe(
      switchMap(({ mode }) =>
        mode === 'on'
          ? this.http
              .get<AccessSettings>(`${MASKING}/access`, { context: silent() })
              .pipe(
                catchError(() => of(null)),
                map(access => ({ on: true, access }))
              )
          : of({ on: false, access: null })
      ),
      catchError((error: unknown) =>
        of(
          // Nothing masks anything without the package.
          isAbsent(error) ? { on: false, access: null } : null
        )
      )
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

function isAbsent(error: unknown): boolean {
  return error instanceof HttpErrorResponse && ABSENT.includes(error.status);
}

function noneWhenAbsent(error: unknown): Observable<[] | null> {
  return of(isAbsent(error) ? [] : null);
}
