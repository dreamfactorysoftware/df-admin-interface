import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, throwError } from 'rxjs';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { AGENT_RECORDS_URL } from 'src/app/shared/access/df-ai-agents.service';
import { URLS } from 'src/app/shared/constants/urls';
import { silent } from 'src/app/shared/utilities/http-contexts';

/** A role that nothing else uses, with the rate limits that go with it. */
export interface RoleAlone {
  id: number;
  name: string;
  limits: string[];
}

interface RoleUse {
  id: number;
  userToAppToRoleByRoleId?: Array<{ appId: number | null }>;
}

/** Whether a setting that is about roles names this one, at any depth. */
export function namesRole(config: unknown, id: number, about = false): boolean {
  if (Array.isArray(config)) {
    return config.some(item => namesRole(item, id, about));
  }
  if (config && typeof config === 'object') {
    return Object.entries(config).some(([key, value]) =>
      namesRole(value, id, about || /role/i.test(key))
    );
  }
  return (
    about &&
    (typeof config === 'number' || typeof config === 'string') &&
    `${config}`.split(',').some(part => part.trim() === `${id}`)
  );
}

/** Not installed is not the same as not known. */
const absent = <T>(answer: Observable<{ resource?: T[] }>) =>
  answer.pipe(
    catchError((err: unknown) =>
      err instanceof HttpErrorResponse && [404, 501].includes(err.status)
        ? of<{ resource?: T[] }>({ resource: [] })
        : throwError(() => err)
    )
  );

/** Finds the roles that only certain keys use, and deletes them. */
@Injectable({ providedIn: 'root' })
export class RoleAloneService {
  private http = inject(HttpClient);
  private callers = inject(DfCallersService);

  /** Key -> its role, for these keys going together. A role that a key, a
   *  person, an agent or the settings of a service also use is not in it, and
   *  none is when that could not be read. */
  of(keyIds: number[]): Observable<Map<number, RoleAlone>> {
    const list = <T>(url: string, params: Record<string, string>) =>
      this.http.get<{ resource?: T[] }>(url, {
        params: { limit: 0, ...params },
        context: silent(),
      });
    return forkJoin({
      keys: this.callers.all(true),
      roles: list<RoleUse>(URLS.ROLES, {
        fields: 'id',
        related: 'user_to_app_to_role_by_role_id',
      }),
      services: list<{ config?: unknown }>(URLS.SYSTEM_SERVICE, {}),
      agents: absent(
        list<{ roleId?: number | null }>(AGENT_RECORDS_URL, {
          fields: 'id,role_id',
        })
      ),
      limits: absent(
        list<{ name: string; roleId?: number | null }>(URLS.LIMITS, {
          fields: 'name,role_id',
        })
      ),
    }).pipe(
      map(({ keys, roles, services, agents, limits }) => {
        const going = new Set(keyIds);
        const alone = (id: number) => {
          const role = roles.resource?.find(role => role.id === id);
          return (
            !!role &&
            !!services.resource &&
            !keys.some(key => key.roleId === id && !going.has(key.keyId)) &&
            !role.userToAppToRoleByRoleId?.some(
              ({ appId }) => !appId || !going.has(appId)
            ) &&
            !agents.resource?.some(agent => agent.roleId === id) &&
            !services.resource.some(({ config }) => namesRole(config, id))
          );
        };
        return new Map(
          keys.flatMap(({ keyId, roleId, roleName }) =>
            going.has(keyId) && roleId && roleName && alone(roleId)
              ? [
                  [
                    keyId,
                    {
                      id: roleId,
                      name: roleName,
                      limits: (limits.resource ?? [])
                        .filter(limit => limit.roleId === roleId)
                        .map(({ name }) => name),
                    },
                  ] as [number, RoleAlone],
                ]
              : []
          )
        );
      }),
      catchError(() => of(new Map<number, RoleAlone>()))
    );
  }

  /** The limits of a role go with it. False when it is still there. */
  remove(id: number): Observable<boolean> {
    return this.http.delete(`${URLS.ROLES}/${id}`, { context: silent() }).pipe(
      map(() => true),
      catchError(err =>
        // Of two keys with one role, the first took it along.
        of(err instanceof HttpErrorResponse && err.status === 404)
      )
    );
  }
}
