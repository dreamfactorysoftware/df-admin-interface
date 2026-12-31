import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  EMPTY,
  Observable,
  catchError,
  distinctUntilChanged,
  exhaustMap,
  filter,
  forkJoin,
  map,
  merge,
  of,
  switchMap,
  takeWhile,
  tap,
  throwError,
  timer,
} from 'rxjs';
import { noLimits } from 'src/app/adf-limits/types';
import { BASE_URL, URLS } from '../constants/urls';
import { DfAccessUsageService } from '../services/df-access-usage.service';
import { AccessUsageResult } from '../types/access-usage';
import { parseDfDate } from '../utilities/access-usage';
import { normalizeError } from '../utilities/app-error';
import { Kept } from '../state/kept';
import { silent } from '../utilities/http-contexts';
import { AccessRow, reaches } from './access-rule';
import { Caller } from './access.types';
import { ofThisKey } from './first-call';

const FRESH_MS = 5_000;
const AGENTS_URL = `${BASE_URL}/agents/agents`;
const POLL_MS = 2_000;
/** Reads that may fail in a row before `watch` gives up. */
const MISSES = 5;

/** The server names the key of an agent by the number of the agent. */
const agentIdOf = (name: string): number | undefined => {
  const id = /^agent:(\d+)$/.exec(name)?.[1];
  return id === undefined ? undefined : +id;
};

interface AppRecord {
  id: number;
  name: string;
  description?: string | null;
  apiKey: string | null;
  isActive: boolean;
  roleId: number | null;
  createdDate?: string;
  lastModifiedDate?: string;
}

interface RoleRecord {
  id: number;
  name: string;
  description?: string | null;
  isActive: boolean;
  lastModifiedDate?: string;
  roleServiceAccessByRoleId?: Array<{
    serviceId: number | null;
    component: string | null;
    verbMask: number;
    requestorMask: number;
  }>;
}

interface LimitRecord {
  type: string;
  roleId: number | null;
  rate: number;
  period: string;
  isActive: boolean;
}

/** What the usage report adds to a key. */
function usageOf(
  id: number,
  usage: AccessUsageResult
): Pick<
  Caller,
  | 'calls'
  | 'lastUsedAt'
  | 'lastDeniedAt'
  | 'lastService'
  | 'lastStatus'
  | 'neverUsed'
  | 'topServices'
  | 'usageKnown'
> {
  const row = usage.rows.get(id);
  return {
    calls: row?.requests30d ?? null,
    // Sent in UTC without saying so.
    lastUsedAt: parseDfDate(row?.lastUsedAt),
    lastDeniedAt: parseDfDate(row?.lastDeniedAt),
    lastService: row?.lastService ?? null,
    lastStatus: row?.lastStatus ?? null,
    neverUsed: !!row?.neverUsed,
    topServices: row?.topServices ?? [],
    usageKnown: usage.available && !!row,
  };
}

/** The parts of a caller that a new call can move. The dates alone do not do:
 *  the server moves them once in five minutes at most. */
function callState(caller: Caller): string {
  return JSON.stringify([
    caller.calls,
    caller.lastUsedAt,
    caller.lastDeniedAt,
    caller.neverUsed,
    caller.usageKnown,
  ]);
}

/** Keys, their roles and what they did. */
@Injectable({ providedIn: 'root' })
export class DfCallersService {
  private http = inject(HttpClient);
  private usage = inject(DfAccessUsageService);
  private kept = new Kept(
    () => this.read(),
    FRESH_MS,
    'keys',
    'limits',
    'agents'
  );

  /** Now, and again after every change made in this window. */
  readonly live$: Observable<Caller[] | null> = this.kept.live$;

  /**
   * Every key. Kept for a few seconds or until one changes; `fresh` reads again. Fails with an
   * AppError when the keys cannot be read.
   */
  all(fresh = false): Observable<Caller[]> {
    return this.kept.get(fresh);
  }

  /** Keys whose role reaches the service at all, stopped ones included. Fails
   *  when the roles cannot be read: that is not the same as no keys. */
  forService(serviceName: string, fresh = false): Observable<Caller[]> {
    return this.all(fresh).pipe(
      map(callers => {
        if (callers.some(caller => caller.accessKnown === false)) {
          throw normalizeError(new Error('errors.forbidden'));
        }
        return callers.filter(caller => reaches(caller.rows, serviceName));
      })
    );
  }

  /**
   * Emits the key's state now and each time it changes, reading every 2 s
   * while the page is visible. Completes on unsubscribe, and by itself when
   * the instance does not report calls.
   */
  watch(keyId: number): Observable<Caller> {
    return this.all().pipe(
      switchMap(callers =>
        callers.some(caller => caller.keyId === keyId)
          ? of(callers)
          : this.all(true)
      ),
      switchMap(callers => {
        const caller = callers.find(({ keyId: id }) => id === keyId);
        if (!caller) return EMPTY;
        return merge(of(caller), this.poll(caller));
      }),
      distinctUntilChanged((a, b) => callState(a) === callState(b))
    );
  }

  private poll(caller: Caller): Observable<Caller> {
    let misses = 0;
    return timer(caller.usageKnown ? POLL_MS : 0, POLL_MS).pipe(
      filter(() => !document.hidden),
      exhaustMap(() => this.usage.load('app')),
      map(usage =>
        ofThisKey(
          { ...caller, ...usageOf(caller.keyId, usage) },
          caller.createdAt
        )
      ),
      tap(({ usageKnown }) => (misses = usageKnown ? 0 : misses + 1)),
      takeWhile(() => misses < MISSES, true),
      // One failed read says nothing yet.
      filter(({ usageKnown }) => !!usageKnown || misses >= MISSES)
    );
  }

  private read(): Observable<Caller[]> {
    const list = <T>(url: string, params: Record<string, string>) =>
      this.http
        .get<{ resource?: T[] }>(url, {
          params: { limit: 0, ...params },
          context: silent(),
        })
        .pipe(map(res => res?.resource ?? []));
    /** Asked only where a key belongs to one. Without an answer the key keeps
     *  the name that the server gave it. */
    const agents = (apps: AppRecord[]) =>
      apps.some(({ name }) => agentIdOf(name) !== undefined)
        ? list<{ id: number; name: string }>(AGENTS_URL, {
            fields: 'id,name',
          }).pipe(
            catchError(() => of([])),
            map(found => new Map(found.map(({ id, name }) => [id, name])))
          )
        : of(new Map<number, string>());
    return forkJoin({
      keys: list<AppRecord>(URLS.APP, {
        fields:
          'id,name,description,api_key,is_active,role_id,created_date,last_modified_date',
        sort: 'name',
      }).pipe(
        switchMap(apps =>
          agents(apps).pipe(map(agentNames => ({ apps, agentNames })))
        )
      ),
      roles: list<RoleRecord>(URLS.ROLES, {
        fields: 'id,name,description,is_active,last_modified_date',
        related: 'role_service_access_by_role_id',
      }).pipe(catchError(() => of(null))),
      services: list<{ id: number; name: string }>(URLS.SYSTEM_SERVICE, {
        fields: 'id,name',
      }).pipe(catchError(() => of(null))),
      usage: this.usage.load('app'),
      limits: list<LimitRecord>(URLS.LIMITS, {
        fields: 'type,role_id,rate,period,is_active',
      }).pipe(
        catchError(error =>
          noLimits<LimitRecord>(error).pipe(map(none => none?.resource ?? null))
        )
      ),
    }).pipe(
      map(({ keys, roles, services, usage, limits }) => {
        const { apps, agentNames } = keys;
        const names = new Map(services?.map(({ id, name }) => [id, name]));
        const byId = new Map(roles?.map(role => [role.id, role]));
        return apps.map(app => {
          const role = app.roleId ? byId.get(app.roleId) : undefined;
          const createdAt = parseDfDate(app.createdDate);
          const agentId = agentIdOf(app.name);
          const caller: Caller = {
            keyId: app.id,
            name: agentNames.get(agentId ?? 0) ?? app.name,
            ...(agentId !== undefined && { agentId }),
            apiKey: app.apiKey ?? '',
            active: app.isActive,
            roleId: app.roleId,
            roleName: role?.name ?? null,
            roleActive: !!role?.isActive,
            description: app.description,
            roleDescription: role?.description,
            createdAt,
            changedAt: parseDfDate(app.lastModifiedDate),
            roleChangedAt: parseDfDate(role?.lastModifiedDate),
            accessKnown: !!services && !!roles,
            rows: services ? rowsOf(role, names) : [],
            limits: limits
              ?.filter(
                limit =>
                  limit.isActive &&
                  limit.type === 'instance.role' &&
                  !!app.roleId &&
                  limit.roleId === app.roleId
              )
              .map(({ rate, period }) => ({ rate, period })),
            ...usageOf(app.id, usage),
          };
          return ofThisKey(caller, createdAt);
        });
      }),
      catchError(error => throwError(() => normalizeError(error)))
    );
  }
}

function rowsOf(
  role: RoleRecord | undefined,
  names: Map<number, string>
): AccessRow[] {
  return (role?.roleServiceAccessByRoleId ?? []).map(row => ({
    // No service means every service, so an unknown one must not end up empty.
    service: row.serviceId
      ? (names.get(row.serviceId) ?? `#${row.serviceId}`)
      : null,
    component: row.component,
    verbMask: row.verbMask,
    requestorMask: row.requestorMask,
  }));
}
