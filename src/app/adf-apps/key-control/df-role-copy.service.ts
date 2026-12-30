import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  concatMap,
  forkJoin,
  from,
  last,
  map,
  of,
  switchMap,
  throwError,
} from 'rxjs';
import {
  DfRealValuesService,
  ruleFor,
} from 'src/app/shared/access/df-real-values.service';
import type { ValuesChange } from 'src/app/shared/access/real-values';
import { VERB } from 'src/app/shared/access/access-rule';
import { URLS } from 'src/app/shared/constants/urls';
import { silent, toastOff } from 'src/app/shared/utilities/http-contexts';

interface Role {
  name: string;
  description: string | null;
  isActive: boolean;
  roleServiceAccessByRoleId?: Array<{
    serviceId: number | null;
    component: string | null;
    verbMask: number;
    requestorMask: number;
    filters: unknown[] | null;
    filterOp: string | null;
  }>;
  lookupByRoleId?: Array<{
    name: string;
    value: string;
    private: boolean;
    description: string | null;
  }>;
}

interface Limit {
  type: string;
  rate: number;
  period: string;
  name: string;
  description: string | null;
  isActive: boolean;
  roleId: number | null;
  serviceId: number | null;
  userId: number | null;
  endpoint: string | null;
  verb: string | null;
}

/** A role with what else is kept for it. */
export interface RoleSource {
  role: Role;
  names: string[];
  /** The MCP servers. The right to one is the right to call its tools; what
   *  these may do is up to the rows of the APIs behind it. */
  tools: number[];
  limits: Limit[];
  /** Its callers get masked values, and a new role would not by itself. */
  masked: boolean;
  /** Its callers get real values, or some of them. A copy does not. */
  realValues: boolean;
  /** Single columns that come masked. A new role would not mask them. */
  maskedColumns: NonNullable<ValuesChange['columns']>;
  /** A copy would get personal data as it is stored. */
  exposes: boolean;
  /** The most that it lets its callers do; null for reading alone. */
  weight: 'delete' | 'write' | null;
  /** Their values are not shown to anybody, so they cannot be copied. */
  privateLookups: string[];
}

/** Not installed: there is nothing to copy then. */
const absent =
  <T>(nothing: T) =>
  (err: unknown): Observable<T> =>
    err instanceof HttpErrorResponse && [404, 501].includes(err.status)
      ? of(nothing)
      : throwError(() => err);

/** Copies a role for one key, so that it can be changed on its own. */
@Injectable({ providedIn: 'root' })
export class DfRoleCopyService {
  private http = inject(HttpClient);
  private values = inject(DfRealValuesService);

  /** Null when a part of it could not be read: no copy without knowing. */
  read(roleId: number): Observable<RoleSource | null> {
    const context = silent();
    return forkJoin({
      role: this.http.get<Role>(`${URLS.ROLES}/${roleId}`, {
        params: { related: 'role_service_access_by_role_id,lookup_by_role_id' },
        context,
      }),
      names: this.http.get<{ resource: Array<{ name: string }> }>(URLS.ROLES, {
        params: { fields: 'name', limit: 0 },
        context,
      }),
      limits: this.http
        .get<{ resource: Limit[] }>(URLS.LIMITS, {
          params: { limit: 0 },
          context,
        })
        .pipe(catchError(absent({ resource: [] as Limit[] }))),
      values: this.values.read(true),
      servers: this.http
        .get<{ resource: Array<{ id: number }> }>(URLS.SYSTEM_SERVICE, {
          params: { fields: 'id', filter: "type='mcp'", limit: 0 },
          context,
        })
        .pipe(catchError(() => of({ resource: [] as Array<{ id: number }> }))),
    }).pipe(
      map(({ role, names, limits, values, servers }): RoleSource => {
        const rule = values && ruleFor(values, { role: roleId });
        if (!values || !rule) throw new Error('values');
        const single =
          values.callers.find(
            ({ kind, roleId: id }) => kind === 'key' && id === roleId
          )?.exceptions ?? [];
        const tools = servers.resource.map(({ id }) => id);
        return {
          role,
          tools,
          names: names.resource.map(({ name }) => name),
          limits: limits.resource.filter(limit => limit.roleId === roleId),
          masked: rule.values === 'masked' && values.newKeys === 'real',
          realValues:
            (rule.values === 'real' && values.newKeys === 'masked') ||
            single.some(e => e.values === 'real'),
          maskedColumns:
            rule.values === 'real' && values.newKeys === 'real'
              ? single
                  .filter(e => e.values === 'masked')
                  .map(({ service, table, column }) => ({
                    service,
                    table,
                    column,
                    values: 'masked' as const,
                  }))
              : [],
          weight: weightOf(role, tools),
          exposes:
            rule.values === 'real' &&
            values.newKeys === 'real' &&
            values.callers.some(
              ({ roleId: id, reads }) => id === roleId && reads.length > 0
            ),
          privateLookups: (role.lookupByRoleId ?? [])
            .filter(lookup => lookup.private)
            .map(({ name }) => name),
        };
      }),
      catchError(() => of(null))
    );
  }

  /** Emits the id of the copy when all of it is there. What was made is
   *  removed again when a part of it fails. */
  create(
    { role, names, tools, limits, masked }: RoleSource,
    wanted: string,
    less: { readOnly?: boolean; masked?: boolean } = {}
  ): Observable<number> {
    const context = toastOff();
    const name = freeName(wanted, names);
    return this.http
      .post<{ resource: Array<{ id: number }> }>(
        URLS.ROLES,
        {
          resource: [
            {
              name,
              description: role.description,
              is_active: role.isActive,
              role_service_access_by_role_id: rowsOf(
                role,
                !!less.readOnly,
                tools
              ).map(row => ({
                service_id: row.serviceId,
                component: row.component,
                verb_mask: row.verbMask,
                requestor_mask: row.requestorMask,
                filters: row.filters,
                filter_op: row.filterOp,
              })),
              lookup_by_role_id: (role.lookupByRoleId ?? [])
                .filter(lookup => !lookup.private)
                .map(lookup => ({
                  name: lookup.name,
                  value: lookup.value,
                  private: false,
                  description: lookup.description,
                })),
            },
          ],
        },
        { context }
      )
      .pipe(
        map(({ resource }) => resource[0].id),
        switchMap(id =>
          from([
            ...(masked || less.masked ? [() => this.values.maskRole(id)] : []),
            ...limits.map(limit => () => this.copyLimit(limit, id, name)),
            () => of(null),
          ]).pipe(
            concatMap(step => step()),
            last(),
            map(() => id),
            catchError(err =>
              this.remove(id).pipe(switchMap(() => throwError(() => err)))
            )
          )
        )
      );
  }

  /** The columns that come masked for the first key do so for the copy. */
  maskColumns(
    { maskedColumns: columns }: RoleSource,
    keyId: number
  ): Observable<unknown> {
    return columns.length
      ? this.values.set([{ kind: 'key', id: `${keyId}`, columns }])
      : of(null);
  }

  /** The limits of a role go with it. */
  remove(id: number): Observable<unknown> {
    return this.http
      .delete(`${URLS.ROLES}/${id}`, { context: silent() })
      .pipe(catchError(() => of(null)));
  }

  private copyLimit(limit: Limit, roleId: number, role: string) {
    return this.http.post(
      URLS.LIMITS,
      {
        resource: [
          {
            name: `${limit.name} (${role})`,
            description: limit.description,
            type: limit.type,
            rate: `${limit.rate}`,
            period: limit.period,
            is_active: limit.isActive,
            role_id: roleId,
            service_id: limit.serviceId,
            user_id: limit.userId,
            endpoint: limit.endpoint,
            verb: limit.verb,
            cache_data: {},
          },
        ],
      },
      { context: toastOff() }
    );
  }
}

const READ = 1;
/** Reading alone where that is asked for. A row without any verb stays: it
 *  takes away what a wider one gives. */
const rowsOf = (
  { roleServiceAccessByRoleId = [] }: Role,
  readOnly: boolean,
  tools: number[]
) =>
  readOnly
    ? roleServiceAccessByRoleId.map(row => ({
        ...row,
        verbMask: tools.includes(row.serviceId ?? 0)
          ? row.verbMask
          : row.verbMask & READ,
      }))
    : roleServiceAccessByRoleId;

/** The most that the role lets its callers do. */
function weightOf(role: Role, tools: number[]): RoleSource['weight'] {
  const all = (role.roleServiceAccessByRoleId ?? [])
    .filter(({ serviceId }) => !tools.includes(serviceId ?? 0))
    .reduce((mask, { verbMask }) => mask | verbMask, 0);
  return all & VERB.DELETE ? 'delete' : all & ~READ ? 'write' : null;
}

function freeName(wanted: string, taken: string[]): string {
  let name = wanted;
  for (let n = 2; taken.includes(name); n++) name = `${wanted} ${n}`;
  return name;
}
