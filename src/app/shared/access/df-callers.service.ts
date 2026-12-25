import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  EMPTY,
  Observable,
  catchError,
  defer,
  distinctUntilChanged,
  exhaustMap,
  filter,
  forkJoin,
  map,
  merge,
  of,
  shareReplay,
  switchMap,
  takeWhile,
  tap,
  throwError,
  timer,
} from 'rxjs';
import { URLS } from '../constants/urls';
import { DfAccessUsageService } from '../services/df-access-usage.service';
import { AccessUsageResult } from '../types/access-usage';
import { parseDfDate } from '../utilities/access-usage';
import { normalizeError } from '../utilities/app-error';
import { silent } from '../utilities/http-contexts';
import { AccessRow, reaches } from './access-rule';
import { Caller } from './access.types';

const FRESH_MS = 5_000;
const POLL_MS = 2_000;
/** Reads that may fail in a row before `watch` gives up. */
const MISSES = 5;

interface AppRecord {
  id: number;
  name: string;
  apiKey: string | null;
  isActive: boolean;
  roleId: number | null;
}

interface RoleRecord {
  id: number;
  name: string;
  isActive: boolean;
  roleServiceAccessByRoleId?: Array<{
    serviceId: number | null;
    component: string | null;
    verbMask: number;
    requestorMask: number;
  }>;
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
  private cache?: { at: number; callers$: Observable<Caller[]> };

  /**
   * Every key. Cached for a few seconds; `fresh` reads again. Fails with an
   * AppError when the keys cannot be read.
   */
  all(fresh = false): Observable<Caller[]> {
    return defer(() => {
      if (fresh || !this.cache || Date.now() - this.cache.at > FRESH_MS) {
        const callers$ = this.read().pipe(
          catchError(error => {
            this.cache = undefined;
            return throwError(() => normalizeError(error));
          }),
          shareReplay(1)
        );
        this.cache = { at: Date.now(), callers$ };
      }
      return this.cache.callers$;
    });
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
      map(usage => ({ ...caller, ...usageOf(caller.keyId, usage) })),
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
    return forkJoin({
      apps: list<AppRecord>(URLS.APP, {
        fields: 'id,name,api_key,is_active,role_id',
        sort: 'name',
      }),
      roles: list<RoleRecord>(URLS.ROLES, {
        fields: 'id,name,is_active',
        related: 'role_service_access_by_role_id',
      }).pipe(catchError(() => of(null))),
      services: list<{ id: number; name: string }>(URLS.SYSTEM_SERVICE, {
        fields: 'id,name',
      }).pipe(catchError(() => of(null))),
      usage: this.usage.load('app'),
    }).pipe(
      map(({ apps, roles, services, usage }) => {
        const names = new Map(services?.map(({ id, name }) => [id, name]));
        const byId = new Map(roles?.map(role => [role.id, role]));
        return apps.map(app => {
          const role = app.roleId ? byId.get(app.roleId) : undefined;
          return {
            keyId: app.id,
            name: app.name,
            apiKey: app.apiKey ?? '',
            active: app.isActive,
            roleId: app.roleId,
            roleName: role?.name ?? null,
            roleActive: !!role?.isActive,
            accessKnown: !!services && !!roles,
            rows: services ? rowsOf(role, names) : [],
            ...usageOf(app.id, usage),
          };
        });
      })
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
