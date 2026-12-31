import { Inject, Injectable } from '@angular/core';
import { Observable, forkJoin, of, throwError } from 'rxjs';
import { catchError, map, shareReplay, switchMap } from 'rxjs/operators';
import { changesOf } from '../state/changes';
import {
  APP_SERVICE_TOKEN,
  ROLE_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { Service } from 'src/app/shared/types/service';
import { AppType } from 'src/app/shared/types/apps';

/**
 * DfScopeService — the derived-access engine.
 *
 * One fetch of the role graph (`role?related=role_service_access_by_role_id`),
 * the service catalog, and the app/key list. From those three facts it derives
 * every access view the governance surfaces render. Nothing here writes; it is
 * pure client-side derivation over the grants DreamFactory already stores. No
 * backend change, no new store. A list that cannot be read makes the view fail:
 * that is not the same as an empty one, and the next one asks again.
 *
 * verbMask bits: GET=1 POST=2 PUT=4 PATCH=8 DELETE=16.
 * serviceId null (or 0) on a grant row = the "all services" wildcard.
 * component `_table/{name}/*` narrows a grant to one table (row-scoped);
 * `_table/*` or `*` = the whole service (full). Empty = the service root only,
 * nothing below it. On an "all services" row the server knows just `*` and the
 * empty component; any other component there grants nothing.
 */

export const SCOPE_VERBS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type ScopeVerb = (typeof SCOPE_VERBS)[number];

const VERB_BITS: Record<ScopeVerb, number> = {
  GET: 1,
  POST: 2,
  PUT: 4,
  PATCH: 8,
  DELETE: 16,
};

/** How wide a grant reaches: whole service, a narrowed slice, or nothing. */
export type CellState = 'full' | 'filtered' | 'none';

/** Where a reachable service came from: named on the role, or fanned in from
 * an all-services wildcard grant the role inherited across the estate. */
export type ScopeSource = 'explicit' | 'inherited';

interface ScopeAccessRow {
  id: number;
  roleId: number;
  serviceId: number | null;
  component: string;
  verbMask: number;
  requestorMask: number;
  filters?: unknown[];
  filterOp?: string;
}

interface ScopeRole {
  id: number;
  name: string;
  description?: string;
  isActive?: boolean;
  roleServiceAccessByRoleId?: ScopeAccessRow[];
}

/** One role's row in the roles x verbs matrix for a single service. */
export interface ScopeMatrixRoleRow {
  roleId: number;
  roleName: string;
  verbs: Record<ScopeVerb, CellState>;
}

export interface ScopeMatrix {
  serviceId: number;
  roles: ScopeMatrixRoleRow[];
}

/** One resolved grant a role holds: what it can reach, how, and how it got it. */
export interface ReachEntry {
  /** Null: every service, see `reachForRole`. */
  serviceId: number | null;
  /** `#7` for one that is not in the list of this account. */
  serviceName: string;
  serviceLabel: string;
  /** Raw grant component, e.g. `_table/customers/*` or `*`; '' is the
   *  service root. */
  component: string;
  verbs: ScopeVerb[];
  scope: 'full' | 'filtered';
  /** verbMask granted anything (allow) vs an explicit zero-verb deny row. */
  allow: boolean;
  source: ScopeSource;
}

@Injectable({ providedIn: 'root' })
export class DfScopeService {
  private roles$?: Observable<ScopeRole[]>;
  private services$?: Observable<Service[]>;
  private apps$?: Observable<AppType[]>;

  constructor(
    @Inject(ROLE_SERVICE_TOKEN) private roleService: DfBaseCrudService,
    @Inject(SERVICES_SERVICE_TOKEN) private servicesService: DfBaseCrudService,
    @Inject(APP_SERVICE_TOKEN) private appService: DfBaseCrudService
  ) {
    changesOf('apis', 'keys', 'roles').subscribe(() => this.refresh());
  }

  /** Drop every cache so the next derivation refetches (post-edit refresh). */
  refresh(): void {
    this.roles$ = undefined;
    this.services$ = undefined;
    this.apps$ = undefined;
  }

  private getRoles(): Observable<ScopeRole[]> {
    if (!this.roles$) {
      this.roles$ = this.roleService
        .getAll<GenericListResponse<ScopeRole>>({
          limit: 0,
          related: 'role_service_access_by_role_id',
          sort: 'name',
        })
        .pipe(
          map(res => res.resource ?? []),
          catchError(error => {
            this.roles$ = undefined;
            return throwError(() => error);
          }),
          shareReplay(1)
        );
    }
    return this.roles$;
  }

  private getServices(): Observable<Service[]> {
    if (!this.services$) {
      this.services$ = this.servicesService
        .getAll<GenericListResponse<Service>>({ limit: 0, sort: 'name' })
        .pipe(
          map(res => res.resource ?? []),
          catchError(error => {
            this.services$ = undefined;
            return throwError(() => error);
          }),
          shareReplay(1)
        );
    }
    return this.services$;
  }

  private getApps(): Observable<AppType[]> {
    if (!this.apps$) {
      this.apps$ = this.appService
        .getAll<GenericListResponse<AppType>>({ limit: 0 })
        .pipe(
          map(res => res.resource ?? []),
          catchError(error => {
            this.apps$ = undefined;
            return throwError(() => error);
          }),
          shareReplay(1)
        );
    }
    return this.apps$;
  }

  /**
   * Roles x verbs for one service. Every role appears as a row; a verb the role
   * cannot use on this service reads 'none' (muted), so the grid also proves the
   * absence of access, not only its presence.
   */
  matrixForService(serviceId: number): Observable<ScopeMatrix> {
    return this.getRoles().pipe(
      map(roles => ({
        serviceId,
        roles: roles
          .map(role => this.matrixRowForRole(role, serviceId))
          .sort((a, b) => a.roleName.localeCompare(b.roleName)),
      }))
    );
  }

  private matrixRowForRole(
    role: ScopeRole,
    serviceId: number
  ): ScopeMatrixRoleRow {
    const all = role.roleServiceAccessByRoleId ?? [];
    const own = all.filter(r => r.serviceId === serviceId);
    // A grant on this service's `*` replaces the ones on all services.
    const rows = own.some(r => r.component === '*')
      ? own
      : [...own, ...all.filter(r => this.reachesAllServices(r))];
    const verbs = {} as Record<ScopeVerb, CellState>;
    for (const verb of SCOPE_VERBS) {
      verbs[verb] = this.resolveVerbState(rows, verb);
    }
    return { roleId: role.id, roleName: role.name, verbs };
  }

  /** full beats filtered beats none across every grant row touching a verb. */
  private resolveVerbState(rows: ScopeAccessRow[], verb: ScopeVerb): CellState {
    let state: CellState = 'none';
    for (const row of rows) {
      if ((row.verbMask & VERB_BITS[verb]) !== VERB_BITS[verb]) {
        continue;
      }
      const rowScope = this.rowScope(row);
      if (rowScope === 'full') {
        return 'full';
      }
      state = 'filtered';
    }
    return state;
  }

  /**
   * Everything a role can reach, one entry per (service, component). Wildcard
   * "all services" grants fan out across the catalog as inherited entries;
   * a service-named grant on `*` is explicit and wins for its service.
   * `asOne`: such a grant stays one entry without a service, for an account
   * whose catalog may not be all of it.
   */
  reachForRole(roleId: number, asOne = false): Observable<ReachEntry[]> {
    return forkJoin({
      roles: this.getRoles(),
      services: this.getServices(),
    }).pipe(
      map(({ roles, services }) =>
        this.buildReach(roleId, roles, services, asOne)
      )
    );
  }

  /** Resolve a key/app to its attached role, then its reach. */
  reachForKey(keyId: number, asOne = false): Observable<ReachEntry[]> {
    return this.roleIdForApp(keyId).pipe(
      switchMap(roleId =>
        roleId == null
          ? of([] as ReachEntry[])
          : this.reachForRole(roleId, asOne)
      )
    );
  }

  /** Agents attach a role through the same app record; resolve identically. */
  reachForAgent(agentId: number, asOne = false): Observable<ReachEntry[]> {
    return this.reachForKey(agentId, asOne);
  }

  /** The role id an app/key operates under, or null if unscoped. */
  roleIdForApp(appId: number): Observable<number | null> {
    return this.getApps().pipe(
      map(apps => apps.find(a => a.id === appId)?.roleId ?? null)
    );
  }

  private buildReach(
    roleId: number,
    roles: ScopeRole[],
    services: Service[],
    asOne: boolean
  ): ReachEntry[] {
    const role = roles.find(r => r.id === roleId);
    // Nothing is known of it, which is not the same as no access.
    if (!role) throw new Error('errors.notFound');
    const rows = role.roleServiceAccessByRoleId ?? [];
    const serviceById = new Map<number, Service>();
    services.forEach(s => serviceById.set(s.id, s));

    const explicit: ReachEntry[] = [];
    const coveredServiceIds = new Set<number>();
    const wildcardRows: ScopeAccessRow[] = [];

    for (const row of rows) {
      if (!row.serviceId) {
        if (this.reachesAllServices(row)) wildcardRows.push(row);
        continue;
      }
      const svc = serviceById.get(row.serviceId) ?? {
        id: row.serviceId,
        name: `#${row.serviceId}`,
      };
      // Paths a named grant does not cover still fall through to a grant on
      // all services.
      if (row.component === '*') coveredServiceIds.add(svc.id);
      explicit.push(this.reachEntry(row, svc, 'explicit'));
    }

    const inherited: ReachEntry[] = [];
    for (const row of wildcardRows) {
      if (asOne) {
        inherited.push(
          this.reachEntry(row, { id: null, name: '' }, 'inherited')
        );
        continue;
      }
      for (const svc of services) {
        if (coveredServiceIds.has(svc.id)) {
          continue;
        }
        inherited.push(this.reachEntry(row, svc, 'inherited'));
      }
    }

    return [...explicit, ...inherited].sort(
      (a, b) =>
        a.serviceName.localeCompare(b.serviceName) ||
        a.component.localeCompare(b.component)
    );
  }

  private reachEntry(
    row: ScopeAccessRow,
    service: { id: number | null; name: string; label?: string },
    source: ScopeSource
  ): ReachEntry {
    const verbs = this.decodeVerbs(row.verbMask);
    return {
      serviceId: service.id,
      serviceName: service.name,
      serviceLabel: service.label || service.name,
      component: row.component ?? '',
      verbs,
      scope: this.rowScope(row),
      allow: verbs.length > 0,
      source,
    };
  }

  private reachesAllServices(row: ScopeAccessRow): boolean {
    return !row.serviceId && ['', '*'].includes((row.component ?? '').trim());
  }

  /** A row is full only for the broad wildcards; filters or a named component
   * narrow it to a row/table slice. */
  private rowScope(row: ScopeAccessRow): 'full' | 'filtered' {
    if (row.filters && row.filters.length > 0) {
      return 'filtered';
    }
    const c = (row.component || '').trim();
    if (c === '*' || c === '_table/*') {
      return 'full';
    }
    return 'filtered';
  }

  private decodeVerbs(mask: number): ScopeVerb[] {
    return SCOPE_VERBS.filter(v => (mask & VERB_BITS[v]) === VERB_BITS[v]);
  }
}
