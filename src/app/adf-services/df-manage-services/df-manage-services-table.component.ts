import { LiveAnnouncer } from '@angular/cdk/a11y';
import { HttpClient } from '@angular/common/http';
import { Component, Inject, OnInit, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoService } from '@ngneat/transloco';
import {
  SERVICES_SERVICE_TOKEN,
  SERVICE_TYPE_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import {
  DfManageTableComponent,
  DfManageTableModules,
  IN_PLACE,
} from 'src/app/shared/components/df-manage-table/df-manage-table.component';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { Service, ServiceRow, ServiceType } from 'src/app/shared/types/service';
import { Column } from 'src/app/shared/types/table';
import { ROUTES } from 'src/app/shared/types/routes';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { DfDuplicateDialogComponent } from 'src/app/shared/components/df-duplicate-dialog/df-duplicate-dialog.component';
import { faCopy } from 'src/app/shared/icons';
import { catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { reaches } from 'src/app/shared/access/access-rule';
import { McpServerSwitchService } from 'src/app/adf-mcp/mcp-server-switch.service';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { formatDay } from './api-list';
import { PLATFORM_SERVICES_FILTER } from 'src/app/shared/constants/services';
import {
  DfServiceHealthService,
  ServiceHealthContext,
} from './df-service-health.service';
import { DfServiceProbeService } from './df-service-probe.service';

/** Texts of the lists that do not hold APIs, by their first group. */
const SECTIONS: Record<string, string> = {
  LDAP: 'authentication',
  AI: 'aiConnections',
  'AI Chat': 'aiChat',
  MCP: 'mcp',
};
/** The API types, whose create button is named like the page it opens. */
const API_TYPES: Record<string, ROUTES> = {
  Database: ROUTES.DATABASE,
  Script: ROUTES.SCRIPTING,
  'Remote Service': ROUTES.NETWORK,
  File: ROUTES.FILE,
  Cache: ROUTES.UTILITY,
};

/** What the API lists show in place of a description. */
interface ApiRow extends ServiceRow {
  changed?: string;
}
const API_COLUMNS = ['calls', 'keys', 'changed'];
const DAY_MS = 86_400_000;

const SCRIPT_COLUMN: Column<ServiceRow> = { columnDef: 'scripting' };

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-services-table',
  templateUrl:
    '../../shared/components/df-manage-table/df-manage-table.component.html',
  styleUrls: [
    '../../shared/components/df-manage-table/df-manage-table.component.scss',
  ],
  standalone: true,
  imports: DfManageTableModules,
})
export class DfManageServicesTableComponent
  extends DfManageTableComponent<ServiceRow>
  implements OnInit
{
  override emptyStateMessage = 'emptyState.services.message';
  override emptyStateActionLabel = 'emptyState.services.action';
  serviceTypes: Array<ServiceType> = [];
  system = false;
  private section = 'services';
  private scopedByGroups = false;
  private isSignOn = false;
  private typeLabels = new Map<string, string>();
  constructor(
    router: Router,
    activatedRoute: ActivatedRoute,
    liveAnnouncer: LiveAnnouncer,
    translateService: TranslocoService,
    @Inject(SERVICES_SERVICE_TOKEN)
    private serviceService: DfBaseCrudService,
    @Inject(SERVICE_TYPE_SERVICE_TOKEN)
    private serviceTypeService: DfBaseCrudService,
    private healthService: DfServiceHealthService,
    private probeService: DfServiceProbeService,
    dialog: MatDialog
  ) {
    super(router, activatedRoute, liveAnnouncer, translateService, dialog);
  }

  private http = inject(HttpClient);
  private callersService = inject(DfCallersService);
  private serverSwitch = inject(McpServerSwitchService);
  /** The list holds MCP servers. */
  private agentServers = false;
  /** The list holds APIs, not sign-on or AI connections. */
  private listsApis = false;
  /** null until read; the column goes when they cannot be. */
  private calls: Map<number, number> | null = null;
  private keys: ((service: string) => number) | null = null;

  private healthContext?: ServiceHealthContext;
  /** Route group ('Database', 'File', ...) - picks the probe endpoint for
   * every row on this page, the same way the service page picks its own. */
  private serviceGroup: string | null = null;

  override ngOnInit(): void {
    // Call parent's ngOnInit first to set up the data source
    super.ngOnInit();

    // Score the catalog client-side. The context loads once; mapDataToTable
    // (every fetch path funnels through it) derives per-row health when it is
    // ready, and this re-derives whatever rows already rendered first.
    this.healthService.getContext().subscribe(context => {
      this.healthContext = context;
      if (this.dataSource.data.length) {
        // Mutated in place, not re-spread: a probe verdict may already have
        // landed on these rows, and new row objects would orphan the
        // subscriptions still holding the old ones. withProbe re-applies the
        // connection rule that derive() alone knows nothing about.
        this.dataSource.data.forEach(row => {
          row.health = this.healthService.withProbe(
            this.score(row, context),
            row.probe === 'failed'
          );
        });
        this.dataSource.data = [...this.dataSource.data];
      }
    });

    // Then subscribe to route data for additional setup
    this._activatedRoute.data.subscribe(routeData => {
      const { data } = routeData;
      this.system =
        routeData['system'] ||
        this._activatedRoute.snapshot.parent?.data?.['system'] ||
        false;
      this.serviceTypes = data?.serviceTypes ?? [];
      this.nameTypes(this.serviceTypes);
      this.isSignOn = routeData['groups']?.[0] === 'LDAP';
      // "Log" is one of several groups on the Utility page.
      const group = routeData['groups']?.[0];
      this.section =
        routeData['groups']?.join() === 'Log'
          ? 'logs'
          : (SECTIONS[group] ?? 'services');
      this.emptyStateMessage = `emptyState.${this.section}.message`;
      this.emptyStateActionLabel = API_TYPES[group]
        ? `nav.api-connections.api-types.${API_TYPES[group]}.create.nav`
        : `emptyState.${this.section}.action`;
      this.serviceGroup =
        routeData['groups']?.[0] ??
        this._activatedRoute.snapshot.parent?.data?.['groups']?.[0] ??
        null;
      this.allowCreate = !this.system;
      this.agentServers = group === 'MCP';
      this.listsApis = !this.system && !!API_TYPES[group];
      this.columns = this.columns.filter(({ columnDef }) =>
        this.listsApis
          ? columnDef !== 'description'
          : !API_COLUMNS.includes(columnDef)
      );
      if (this.listsApis) this.readKeysAndCalls();
      if (!data?.resource) {
        this.loadTableData(routeData);
      }
      this.loadEventScripts();
      if (this.system) {
        // Health does not apply to the DreamFactory Platform APIs: they are
        // reached with an admin session rather than a role grant (so the
        // governance rule is meaningless on them) and the route defines no
        // service group, so there is no connection to probe either. Drop the
        // column rather than fill it with "Not checked". Reassigning the array
        // is what invalidates the displayedColumns memo.
        this.columns = this.columns.filter(
          column => column.columnDef !== 'health'
        );
        this.actions = {
          default: this.actions.default,
          additional:
            this.actions.additional?.filter(
              action => action.label !== 'delete'
            ) ?? null,
        };
      } else {
        // Add duplicate action for non-system services
        const duplicateAction = {
          label: 'duplicate',
          function: (row: ServiceRow) => this.duplicateService(row),
          icon: faCopy,
        };

        if (this.agentServers) {
          const turn = (on: boolean) => ({
            label: `services.agentServer.${on ? 'start' : 'stop'}`,
            function: (row: ServiceRow) =>
              this.serverSwitch
                .set(row, on)
                .subscribe(() => this.refreshTable()),
            disabled: (row: ServiceRow) => row.active === on,
          });
          this.actions.additional?.unshift(turn(false), turn(true));
        }
        if (this.actions.additional) {
          // Insert duplicate action before delete action
          const deleteIndex = this.actions.additional.findIndex(
            action => action.label === 'delete'
          );
          if (deleteIndex !== -1) {
            this.actions.additional.splice(deleteIndex, 0, duplicateAction);
          } else {
            this.actions.additional.push(duplicateAction);
          }
        }
      }
    });
  }

  private loadTableData(routeData: any): void {
    const groups: string[] =
      routeData['groups'] ||
      this._activatedRoute.snapshot.parent?.data?.['groups'] ||
      [];
    this.scopedByGroups = groups.length > 0;

    // Without groups the types only give the labels.
    const typesOf = (group?: string) =>
      this.serviceTypeService
        .getAll<GenericListResponse<ServiceType>>({
          ...IN_PLACE,
          fields: 'name,label',
          additionalParams: group ? [{ key: 'group', value: group }] : [],
        })
        .pipe(map(types => types.resource));

    this.read(() =>
      (groups.length
        ? forkJoin(groups.map(typesOf)).pipe(map(types => types.flat()))
        : typesOf()
      ).pipe(
        switchMap(types => {
          this.nameTypes(types);
          this.serviceTypes = groups.length ? types : [];
          return this.serviceService.getAll<GenericListResponse<Service>>({
            ...IN_PLACE,
            sort: 'name',
            filter: this.withScope(),
          });
        })
      )
    );
  }

  /** The Keys column says whether a key can call it, so health need not. */
  private score(row: ServiceRow, context: ServiceHealthContext) {
    const health = this.healthService.derive(row, context);
    if (!this.listsApis) return health;
    const rules = health.rules.filter(rule => rule.id !== 'noAccess');
    return { rules, level: rules.length ? health.level : 'success' } as const;
  }

  private readKeysAndCalls(): void {
    this.callersService
      .all()
      .pipe(untilDestroyed(this))
      .subscribe({
        next: callers => {
          if (callers.some(caller => caller.accessKnown === false)) {
            this.dropColumn('keys');
            return;
          }
          const active = callers.filter(key => key.active && key.roleActive);
          this.keys = service =>
            active.filter(key => reaches(key.rows, service)).length;
          this.dataSource.data = [...this.dataSource.data];
        },
        error: () => this.dropColumn('keys'),
      });
    const day = (ago: number) =>
      new Date(Date.now() - ago * DAY_MS).toISOString().slice(0, 10);
    this.http
      .get<{
        resource?: Array<{ serviceId: number | null; value: number }>;
      }>(`${BASE_URL}/system/statistics/daily`, {
        params: {
          view: 'calls',
          group_by: 'service',
          from: day(6),
          to: day(0),
        },
        context: silent(),
      })
      .pipe(untilDestroyed(this))
      .subscribe({
        next: ({ resource }) => {
          const calls = new Map<number, number>();
          for (const { serviceId, value } of resource ?? []) {
            if (serviceId) {
              calls.set(serviceId, (calls.get(serviceId) ?? 0) + Number(value));
            }
          }
          this.calls = calls;
          this.dataSource.data = [...this.dataSource.data];
        },
        // Not every instance counts calls.
        error: () => this.dropColumn('calls'),
      });
  }

  private dropColumn(name: string): void {
    this.columns = this.columns.filter(({ columnDef }) => columnDef !== name);
  }

  private nameTypes(types: ServiceType[]): void {
    this.typeLabels = new Map(types.map(type => [type.name, type.label]));
  }

  /** Keeps a filter to the services this page is about. */
  private withScope(filter?: string): string | undefined {
    const scope = this.serviceTypes.length
      ? `(type in ("${this.serviceTypes.map(type => type.name).join('","')}"))`
      : this.scopedByGroups
        ? '(id = -1)'
        : '';
    return (
      [filter && `(${filter})`, this.system && PLATFORM_SERVICES_FILTER, scope]
        .filter(Boolean)
        .join(' and ') || undefined
    );
  }

  override columns: Array<Column<ServiceRow>> = [
    {
      columnDef: 'active',
      cell: (row: ServiceRow) => row.active,
      header: 'active',
    },
    {
      columnDef: 'name',
      cell: (row: ServiceRow) => row.name,
      header: 'name',
    },
    {
      columnDef: 'label',
      cell: (row: ServiceRow) => row.label,
      header: 'label',
    },
    {
      columnDef: 'description',
      cell: (row: ServiceRow) => row.description,
      header: 'description',
    },
    {
      columnDef: 'type',
      cell: (row: ServiceRow) => this.typeLabels.get(row.type) ?? row.type,
      header: 'type',
    },
    {
      columnDef: 'calls',
      cell: (row: ServiceRow) => this.calls && (this.calls.get(row.id) ?? 0),
      header: 'services.list.calls',
    },
    {
      columnDef: 'keys',
      cell: (row: ServiceRow) => this.keys?.(row.name),
      header: 'services.list.keys',
    },
    {
      columnDef: 'changed',
      cell: (row: ApiRow) => row.changed,
      header: 'services.list.changed',
    },
    {
      columnDef: 'health',
      cell: (row: ServiceRow) => row.health?.level,
      header: 'services.health.header',
    },
    {
      columnDef: 'actions',
    },
  ];

  protected override compactColumns = ['health'];

  protected override deleteNote = () =>
    this.isSignOn
      ? 'deleteNote.signOn'
      : this.section === 'mcp'
        ? 'deleteNote.mcp'
        : 'deleteNote.service';

  private eventScripts: Service[] = [];

  override mapDataToTable(data: any[]): ServiceRow[] {
    const rows = data.map(service => {
      const row: ApiRow = {
        id: service.id,
        name: service.name,
        label: service.label,
        description: service.description,
        scripting: this.scriptingFor(service.name),
        active: service.isActive,
        deletable: service.deletable,
        type: service.type,
        // Opt-in signal; absent on stock DF services so the deprecated rule
        // never fires unless a service explicitly carries the flag.
        deprecated: service.deprecated === true,
        changed: formatDay(service.lastModifiedDate),
      };
      if (this.healthContext) {
        row.health = this.score(row, this.healthContext);
      }
      this.probeRow(row);
      return row;
    });
    this.addScriptColumn(rows);
    return rows;
  }

  /**
   * Ask each row on the current page whether it can actually answer.
   *
   * Scoped to the rendered page (the table pages server-side, so
   * dataSource.data is exactly what is on screen), never the whole catalog:
   * every probe opens a real connection. Verdicts are cached per service by
   * DfServiceProbeService, so paging back and forth does not re-ask.
   */
  private probeRow(row: ServiceRow): void {
    // One that is switched off cannot answer.
    if (this.system || !row.active) {
      return;
    }
    this.probeService
      .probe(row.name, this.serviceGroup)
      .pipe(untilDestroyed(this))
      .subscribe(result => {
        row.probe = result.state;
        row.health = this.healthService.withProbe(
          row.health,
          result.state === 'failed'
        );
        // The row object is mutated in place, so nudge the data source to
        // repaint the one column that changed. Skipped for the synchronous
        // 'checking' emission, which happens while this page is still being
        // mapped and is not in dataSource yet.
        if (this.dataSource.data.includes(row)) {
          this.dataSource.data = [...this.dataSource.data];
        }
      });
  }

  private scriptingFor(serviceName: string): string {
    const match = this.eventScripts.find(script =>
      script.name.startsWith(`${serviceName}.`)
    );
    return match?.name ?? '';
  }

  filterQuery = getFilterQuery('services');

  override deleteRow(row: ServiceRow): void {
    this.serviceService
      .delete(row.id, { snackbarSuccess: `emptyState.${this.section}.deleted` })
      .subscribe(() => {
        this.refreshTable();
      });
  }

  refreshTable(
    limit?: number | undefined,
    offset?: number | undefined,
    filter = this.searchFilter(),
    refresh?: true
  ): void {
    this.fetchTable(this.serviceService, {
      limit,
      offset,
      filter: this.withScope(filter),
      sort: 'name',
      refresh,
    });
    this.loadEventScripts();
  }

  /** Only a list with a script in it has the script column. */
  private addScriptColumn(rows: ServiceRow[]): void {
    const actions = this.columns.length - 1;
    if (
      rows.some(row => row.scripting) &&
      !this.columns.includes(SCRIPT_COLUMN)
    ) {
      this.columns = [
        ...this.columns.slice(0, actions),
        SCRIPT_COLUMN,
        ...this.columns.slice(actions),
      ];
    }
  }

  /** Only the database list shows scripts. */
  private loadEventScripts(): void {
    if (this.serviceGroup !== 'Database') {
      return;
    }
    this.serviceService
      .getEventScripts<GenericListResponse<Service>>()
      .pipe(catchError(() => of({ resource: [] as Service[] })))
      .subscribe(scriptsData => {
        this.eventScripts = scriptsData.resource;
        this.dataSource.data.forEach(row => {
          row.scripting = this.scriptingFor(row.name);
        });
        this.addScriptColumn(this.dataSource.data);
      });
  }

  duplicateService(row: ServiceRow): void {
    // First, get the full service details
    this.serviceService.get<Service>(row.id).subscribe(service => {
      // Get all existing service names for validation
      this.serviceService
        .getAll<GenericListResponse<Service>>({ limit: 1000 })
        .subscribe(allServices => {
          const existingNames = allServices.resource.map(s => s.name);

          const dialogRef = this.dialog.open(DfDuplicateDialogComponent, {
            width: '400px',
            data: {
              title: 'services.duplicate.title',
              message: 'services.duplicate.message',
              label: 'services.duplicate.nameLabel',
              originalName: service.name,
              existingNames: existingNames,
            },
          });

          dialogRef.afterClosed().subscribe(newName => {
            if (newName) {
              // Create a copy of the service with the new name, including all config
              const duplicatedService = {
                name: newName,
                label: service.label || newName,
                description: `${service.description || ''} (copy)`,
                is_active: service.isActive,
                type: service.type,
                // Copy the entire config object which contains all service-specific settings
                config: service.config ? { ...service.config } : {},
              };

              // Wrap in resource array as expected by the API
              const payload = {
                resource: [duplicatedService],
              };

              // Create the new service
              this.serviceService
                .create(payload, {
                  snackbarSuccess: 'services.alerts.duplicateSuccess',
                })
                .subscribe(() => {
                  this.refreshTable();
                });
            }
          });
        });
    });
  }
}
