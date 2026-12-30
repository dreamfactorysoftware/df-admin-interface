/**
 * HTTP for the Tools tab's Access section: df-mcp-server's admin-only
 * mcp-access endpoint plus the standard system role / app API. Reads are
 * silent (the section degrades); writes are toast-off (the caller shows
 * the error inline).
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import type { ToolCall } from 'src/app/shared/calls/calls.types';
import { FOR_AGENT } from 'src/app/shared/access/agent-mark';
import { BASE_URL, URLS } from 'src/app/shared/constants/urls';
import { silent, toastOff } from 'src/app/shared/utilities/http-contexts';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { RoleAccessRow } from './mcp-access';
import { McpTestsService, isKeyTest } from './mcp-tests.service';

/** `/_internal` responses are not camelCased by the case interceptor. */
export interface McpAccessRole {
  role_id: number;
  name: string;
  granted: boolean;
  requests: number;
  denied: number;
  last_seen: string | null;
}

export interface McpAccess {
  service_id: number;
  service: string;
  require_role_access: boolean;
  roles: McpAccessRole[];
}

export interface McpRole {
  id: number;
  name: string;
  isActive?: boolean;
  rows: RoleAccessRow[];
}

export interface McpApp {
  id: number;
  name: string;
  roleId: number | null;
  stopped?: boolean;
}

export type EndingKeys = ReadonlyMap<
  string,
  { name: string; ends: Date | null }
>;

const SAME_CALL_MS = 3000;

export function accessWithoutTests(
  access: McpAccess,
  calls: ToolCall[] | null
): McpAccess {
  const tests = (calls ?? []).filter(isKeyTest);
  if (!tests.length) return access;
  return {
    ...access,
    roles: access.roles.map(role => {
      // The newest call comes first.
      const own = tests.filter(({ roleId }) => roleId === role.role_id);
      if (!own.length) return role;
      const requests = Math.max(0, role.requests - own.length);
      const seen = parseDfDate(role.last_seen)?.getTime() ?? 0;
      const byTest = Math.abs(seen - own[0].at.getTime()) < SAME_CALL_MS;
      const real = calls?.find(
        call => call.roleId === role.role_id && !isKeyTest(call)
      );
      return {
        ...role,
        requests,
        denied: Math.max(
          0,
          role.denied - own.filter(c => c.outcome === 'refused').length
        ),
        last_seen: !requests
          ? null
          : byTest
            ? (real?.at.toISOString() ?? null)
            : role.last_seen,
      };
    }),
  };
}

/** "Billing MCP, read-only" -> "Billing-MCP-read-only". */
export const plainName = (name: string): string =>
  name
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .slice(0, 64)
    .replace(/^-+|-+$/g, '') || 'agent';

@Injectable({ providedIn: 'root' })
export class DfMcpAccessApiService {
  private tests = inject(McpTestsService);

  constructor(private http: HttpClient) {}

  /** Roles seen / granted on the server over the last 30 days, without tests
   *  from these pages; null if the endpoint is missing. */
  access(server: { id: number; name: string }): Observable<McpAccess | null> {
    return forkJoin([
      this.report(server.id),
      this.tests.read(server.name),
    ]).pipe(
      map(([access, calls]) => access && accessWithoutTests(access, calls))
    );
  }

  private report(serviceId: number): Observable<McpAccess | null> {
    return this.http
      .get<McpAccess>('/_internal/ai/mcp-access', {
        params: { service: String(serviceId), period: '30d' },
        context: silent(),
      })
      .pipe(catchError(() => of(null)));
  }

  roles(): Observable<McpRole[]> {
    return this.http
      .get<any>(`${BASE_URL}/system/role`, {
        params: {
          fields: 'id,name,is_active',
          related: 'role_service_access_by_role_id',
          limit: '1000',
        },
        context: silent(),
      })
      .pipe(
        map(res =>
          (res?.resource ?? []).map(
            (r: any): McpRole => ({
              id: r.id,
              name: r.name,
              isActive: r.isActive,
              rows: (r.roleServiceAccessByRoleId ?? []).map(
                (row: any): RoleAccessRow => ({
                  id: row.id,
                  serviceId: row.serviceId,
                  component: row.component,
                  verbMask: row.verbMask ?? 0,
                  requestorMask: row.requestorMask,
                  filters: row.filters ?? null,
                })
              ),
            })
          )
        ),
        catchError(() => of([]))
      );
  }

  /** Apps bound to a role (the role's API keys, by name only), the running
   *  ones first. */
  apps(): Observable<McpApp[]> {
    return this.http
      .get<any>(`${BASE_URL}/system/app`, {
        params: { fields: 'id,name,role_id,is_active', limit: '1000' },
        context: silent(),
      })
      .pipe(
        map(res =>
          (res?.resource ?? [])
            .filter((a: any) => a.roleId != null)
            .map(
              (a: any): McpApp => ({
                id: a.id,
                name: a.name,
                roleId: a.roleId,
                stopped: a.isActive === false,
              })
            )
            .sort(
              (a: McpApp, b: McpApp) => Number(a.stopped) - Number(b.stopped)
            )
        ),
        catchError(() => of([]))
      );
  }

  /** Table names of a database service (for table-level grants). */
  listTables(serviceName: string): Observable<string[]> {
    return this.http
      .get<any>(`${BASE_URL}/${serviceName}/_table`, {
        params: { as_list: 'true' },
        context: silent(),
      })
      .pipe(
        map(res => (Array.isArray(res?.resource) ? res.resource : [])),
        catchError(() => of([]))
      );
  }

  /** PATCH role access rows (update by id / create / unlink with role_id null). */
  patchRoleAccess(
    roleId: number,
    rows: Array<Record<string, unknown>>
  ): Observable<unknown> {
    return this.http.patch(
      `${BASE_URL}/system/role/${roleId}`,
      { role_service_access_by_role_id: rows },
      { context: toastOff() }
    );
  }

  createRole(
    name: string,
    description: string,
    rows: Array<Record<string, unknown>>
  ): Observable<number> {
    return this.http
      .post<any>(
        `${BASE_URL}/system/role`,
        {
          resource: [
            {
              name,
              description,
              is_active: true,
              role_service_access_by_role_id: rows,
            },
          ],
        },
        { params: { fields: 'id' }, context: toastOff() }
      )
      .pipe(map(res => res?.resource?.[0]?.id));
  }

  /** Beside the roles they have for other keys. */
  giveRole(userId: number, roleId: number, keyId: number): Observable<unknown> {
    return this.http.patch(
      `${URLS.SYSTEM_USER}/${userId}`,
      {
        user_to_app_to_role_by_user_id: [{ app_id: keyId, role_id: roleId }],
      },
      { context: toastOff() }
    );
  }

  /** Whether a key can be given that ends by itself. */
  keysEnd(): Observable<boolean> {
    return this.http
      .get(`${BASE_URL}/agents/agents`, {
        params: { fields: 'id', limit: '1' },
        context: silent(),
      })
      .pipe(
        map(() => true),
        catchError(() => of(false))
      );
  }

  /** Keys that end by themselves, under the name the list of keys has. */
  endingKeys(): Observable<EndingKeys> {
    return this.http
      .get<{
        resource?: Array<{
          id: number;
          name: string;
          keyTtlHours: number;
          keyIssuedAt: string | null;
        }>;
      }>(`${BASE_URL}/agents/agents`, {
        params: { fields: 'id,name,key_ttl_hours,key_issued_at' },
        context: silent(),
      })
      .pipe(
        map(
          ({ resource }) =>
            new Map(
              (resource ?? []).map(one => {
                const from = parseDfDate(one.keyIssuedAt);
                const ends =
                  from &&
                  new Date(from.getTime() + one.keyTtlHours * 3_600_000);
                return [`agent:${one.id}`, { name: one.name, ends }];
              })
            )
        ),
        catchError(() => of(new Map()))
      );
  }

  /** A key that ends after these hours. The server keeps it with whoever
   *  answers for it, and under a name without spaces. */
  createEndingKey(
    name: string,
    roleId: number,
    hours: number,
    ownerId: number
  ): Observable<unknown> {
    return this.http.post(
      `${BASE_URL}/agents/agents`,
      {
        resource: [
          {
            name: plainName(name),
            role_id: roleId,
            owner_id: ownerId,
            key_ttl_hours: hours,
          },
        ],
      },
      { context: toastOff() }
    );
  }

  /** Create an app (API key) bound to a role; resolves to the key. */
  createAppKey(name: string, roleId: number): Observable<string | null> {
    return this.http
      .post<any>(
        `${BASE_URL}/system/app`,
        {
          resource: [
            {
              name,
              description: FOR_AGENT,
              type: 0,
              role_id: roleId,
              is_active: true,
            },
          ],
        },
        { params: { fields: 'id,api_key' }, context: toastOff() }
      )
      .pipe(map(res => res?.resource?.[0]?.apiKey ?? null));
  }
}
