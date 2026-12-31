import {
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Inject,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { TranslocoPipe, provideTranslocoScope } from '@ngneat/transloco';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import {
  ROLE_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { Service } from 'src/app/shared/types/service';
import { unseenText } from 'src/app/shared/access/access-words';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';
import { DfAccessWordsComponent } from '../df-scope-map/df-access-words.component';
import { DfDisclosureComponent } from '../df-disclosure/df-disclosure.component';

interface RoleScopeAccessRow {
  id: number;
  roleId: number;
  serviceId: number;
  component: string;
  verbMask: number;
  requestorMask: number;
  filters?: unknown[];
  filterOp?: string;
}

interface RoleScopeRoleResponse {
  id: number;
  name: string;
  isActive: boolean;
  roleServiceAccessByRoleId: RoleScopeAccessRow[];
}

interface ScopeRule {
  component: string;
  verbs: string[];
  requesters: string[];
  filters: number;
}

interface ScopeServiceEntry {
  service: Service;
  rules: ScopeRule[];
}

const VERB_LABELS: Array<{ mask: number; label: string }> = [
  { mask: 1, label: 'GET' },
  { mask: 2, label: 'POST' },
  { mask: 4, label: 'PUT' },
  { mask: 8, label: 'PATCH' },
  { mask: 16, label: 'DELETE' },
];

const REQUESTER_LABELS: Array<{ mask: number; label: string }> = [
  { mask: 1, label: 'API' },
  { mask: 2, label: 'Script' },
];

@Component({
  selector: 'df-role-scope',
  templateUrl: './df-role-scope.component.html',
  styleUrls: ['./df-role-scope.component.scss'],
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    TranslocoPipe,
    DfAccessWordsComponent,
    DfDisclosureComponent,
  ],
  // Shown on pages that do not load the role texts themselves.
  providers: [provideTranslocoScope('roles')],
})
export class DfRoleScopeComponent implements OnChanges {
  @Input() roleId?: number | null;
  @Input() compact = false;
  /** Off where the page title already names the role. */
  @Input() heading = true;
  @Output() roleLoaded = new EventEmitter<string>();

  loading = false;
  error: string | null = null;
  roleName = '';

  allowedServices: ScopeServiceEntry[] = [];
  deniedServices: Service[] = [];
  expandedDenied = false;
  hasWildcardGrant = false;
  /** Says how many APIs of the role are not in the list of this account. */
  unseen: TranslatableText | null = null;

  get hasRoleId(): boolean {
    return this.roleId !== null && this.roleId !== undefined;
  }

  constructor(
    @Inject(ROLE_SERVICE_TOKEN) private roleService: DfBaseCrudService,
    @Inject(SERVICES_SERVICE_TOKEN) private servicesService: DfBaseCrudService,
    private changeDetector: ChangeDetectorRef
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if ('roleId' in changes) {
      this.load();
    }
  }

  toggleDenied(): void {
    this.expandedDenied = !this.expandedDenied;
  }

  trackByServiceId(_: number, entry: ScopeServiceEntry): number {
    return entry.service.id;
  }

  trackByDeniedId(_: number, service: Service): number {
    return service.id;
  }

  private load(): void {
    this.error = null;
    this.allowedServices = [];
    this.deniedServices = [];
    this.unseen = null;
    this.roleName = '';

    const id = this.roleId;
    if (id === null || id === undefined) {
      return;
    }

    this.loading = true;

    forkJoin({
      role: this.roleService
        .get<RoleScopeRoleResponse>(id, {
          related: 'role_service_access_by_role_id',
        })
        .pipe(catchError(() => of(null))),
      services: this.servicesService
        .getAll<GenericListResponse<Service>>({
          limit: 0,
          sort: 'name',
        })
        .pipe(catchError(() => of(null))),
    }).subscribe(({ role, services }) => {
      this.loading = false;
      // The dialog around this view is OnPush.
      this.changeDetector.markForCheck();

      if (!role) {
        this.error = 'roles.roleScope.roleFailed';
        return;
      }
      if (!services) {
        this.error = 'roles.roleScope.apisFailed';
        return;
      }

      this.roleName = role.name;
      this.roleLoaded.emit(role.name);

      this.buildScope(role, services.resource ?? []);
    });
  }

  private buildScope(role: RoleScopeRoleResponse, services: Service[]): void {
    const accessRows = role.roleServiceAccessByRoleId ?? [];
    const serviceById = new Map<number, Service>();
    services.forEach(s => serviceById.set(s.id, s));

    // service_id = 0 in DF is the "all services" wildcard — one access row
    // grants the listed verbs/components against every service in the catalog.
    // Pull those out first; they fan out across the whole denied list.
    const wildcardRules: ScopeRule[] = [];
    for (const row of accessRows) {
      if (row.serviceId === 0 || row.serviceId == null) {
        wildcardRules.push(this.rule(row));
      }
    }

    const grouped = new Map<number, ScopeServiceEntry>();

    // Seed with wildcard rules applied to every known service.
    if (wildcardRules.length > 0) {
      for (const svc of services) {
        grouped.set(svc.id, {
          service: svc,
          rules: wildcardRules.map(r => ({ ...r })),
        });
      }
    }

    // Layer in service-specific rows on top.
    for (const row of accessRows) {
      if (row.serviceId === 0 || row.serviceId == null) {
        continue;
      }
      const svc = serviceById.get(row.serviceId);
      if (!svc) {
        continue;
      }
      let entry = grouped.get(row.serviceId);
      if (!entry) {
        entry = { service: svc, rules: [] };
        grouped.set(row.serviceId, entry);
      }
      entry.rules.push(this.rule(row));
    }

    this.allowedServices = Array.from(grouped.values()).sort((a, b) =>
      a.service.name.localeCompare(b.service.name)
    );
    this.hasWildcardGrant = wildcardRules.length > 0;
    this.unseen = unseenText(
      accessRows
        .filter(({ serviceId }) => serviceId && !serviceById.has(serviceId))
        .map(({ serviceId }) => ({ service: `#${serviceId}` }))
    );

    // With a wildcard grant, nothing is denied.
    this.deniedServices = wildcardRules.length
      ? []
      : services
          .filter(s => !grouped.has(s.id))
          .sort((a, b) => a.name.localeCompare(b.name));
  }

  private rule(row: RoleScopeAccessRow): ScopeRule {
    return {
      component: row.component ?? '',
      verbs: this.decodeMask(row.verbMask, VERB_LABELS),
      requesters: this.decodeMask(row.requestorMask, REQUESTER_LABELS),
      filters: row.filters?.length ?? 0,
    };
  }

  private decodeMask(
    mask: number,
    labels: Array<{ mask: number; label: string }>
  ): string[] {
    return labels.filter(l => (mask & l.mask) === l.mask).map(l => l.label);
  }
}
