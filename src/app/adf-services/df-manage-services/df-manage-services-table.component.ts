import { countBy, countText } from 'src/app/shared/calls/call-counts';
import { knownSince } from 'src/app/shared/calls/call-words';
import {
  DfCallCountsService,
  daysAgo,
} from 'src/app/shared/calls/df-call-counts.service';
import { DfNewsService } from 'src/app/shared/news/df-news.service';
import { LiveAnnouncer } from '@angular/cdk/a11y';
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
  CallsCell,
  DfManageTableComponent,
  DfManageTableModules,
  IN_PLACE,
} from 'src/app/shared/components/df-manage-table/df-manage-table.component';
import {
  GenericListResponse,
  RequestOptions,
} from 'src/app/shared/types/generic-http';
import { Service, ServiceRow, ServiceType } from 'src/app/shared/types/service';
import { Column } from 'src/app/shared/types/table';
import { ROUTES } from 'src/app/shared/types/routes';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { DfDuplicateDialogComponent } from 'src/app/shared/components/df-duplicate-dialog/df-duplicate-dialog.component';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { reaches } from 'src/app/shared/access/access-rule';
import { DfDeleteApiService } from '../delete-question/df-delete-api-dialog.component';
import { apiNote } from '../delete-question/keys-left.service';
import { McpServerSwitchService } from 'src/app/adf-mcp/mcp-server-switch.service';
import { McpServerApiService } from 'src/app/adf-mcp/mcp-server-api.service';
import { isTestId, ownToolCalls } from 'src/app/adf-mcp/own-tool-calls';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { shortTime } from 'src/app/shared/calls/when';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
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

/** What the list of MCP servers shows in place of a description. */
interface ServerRow extends ServiceRow {
  apis?: string;
  /** Null where the server hands them out on demand. */
  tools?: number | null;
  /** In milliseconds, for sorting. */
  lastCall?: number;
}
const SERVER_COLUMNS = ['apis', 'tools', 'lastCall'];
const NAMED_APIS = 3;
/** Tool calls read to find one that is not a test. */
const NEWEST_CALLS = 50;
/** The key of these pages. */
const CONSOLE_KEY = 'admin';
const CALL_DAYS = 7;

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

  private callCounts = inject(DfCallCountsService);
  private news = inject(DfNewsService);
  private callersService = inject(DfCallersService);
  private serverSwitch = inject(McpServerSwitchService);
  private deletion = inject(DfDeleteApiService);
  private transloco = inject(TranslocoService);
  private servers = inject(McpServerApiService);
  private toolCalls = inject(DfCallsService);
  /** The list holds MCP servers. */
  private agentServers = false;
  /** The list holds APIs, not sign-on or AI connections. */
  private listsApis = false;
  /** null until read; the column goes when they cannot be. */
  private calls: Map<
    string,
    CallsCell & { calls: number; tested: boolean }
  > | null = null;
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
      if (this.agentServers) this.compactColumns = ['lastCall'];
      const hidden = [
        ...(this.listsApis || this.agentServers ? ['description'] : []),
        ...(this.listsApis ? [] : API_COLUMNS),
        ...(this.agentServers ? [] : SERVER_COLUMNS),
      ];
      this.columns = this.columns.filter(
        ({ columnDef }) => !hidden.includes(columnDef)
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

  /** Which types the page is about is still being read. */
  private typesDue: (() => void) | null = null;

  private loadTableData(routeData: any): void {
    const groups: string[] =
      routeData['groups'] ||
      this._activatedRoute.snapshot.parent?.data?.['groups'] ||
      [];
    this.scopedByGroups = groups.length > 0;
    this.typesDue = groups.length ? () => this.loadTableData(routeData) : null;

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
          this.typesDue = null;
          return this.serviceService.getAll<GenericListResponse<Service>>({
            ...IN_PLACE,
            sort: 'name',
            filter: this.withScope(this.searchFilter()),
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
    const since = daysAgo(CALL_DAYS);
    this.callCounts
      .perApi(since)
      .pipe(
        switchMap(counted =>
          counted
            ? of({
                rows: [...countBy(counted.rows, 'api')].map(
                  ([name, { calls, tested }]) => ({ name, calls, tested })
                ),
                counted,
              })
            : this.news.apiCalls(CALL_DAYS).pipe(
                map(({ rows, missing }) => {
                  if (missing.length && !rows.length) throw new Error();
                  return {
                    rows: rows.map(row => ({ ...row, tested: false })),
                    counted: null,
                  };
                })
              )
        ),
        untilDestroyed(this)
      )
      .subscribe({
        next: ({ rows, counted }) => {
          this.calls = new Map(
            rows.map(({ name, calls, tested }) => [
              name,
              {
                api: name,
                since: counted?.madeAt.get(name)?.toISOString(),
                calls,
                tested,
                text: calls ? countText(calls, counted?.atLeast) : '',
              },
            ])
          );
          this.callsNote = counted
            ? knownSince({ since }, counted.recorded)
            : '';
          this.dataSource.data = [...this.dataSource.data];
        },
        // Not every instance counts calls.
        error: () => this.dropColumn('calls'),
      });
  }

  override callsOf(row: ServiceRow): CallsCell | null {
    const cell = this.listsApis && this.calls?.get(row.name);
    return cell && (cell.calls || cell.tested) ? cell : null;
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
        ? '(id = 0)'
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
      cell: (row: ServiceRow) =>
        this.calls && (this.calls.get(row.name)?.calls ?? 0),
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
      columnDef: 'apis',
      cell: (row: ServerRow) => row.apis,
      header: 'services.list.apis',
    },
    {
      columnDef: 'tools',
      cell: (row: ServerRow) =>
        row.tools === null
          ? this.transloco.translate('services.list.onDemand')
          : row.tools,
      header: 'services.list.tools',
    },
    {
      columnDef: 'lastCall',
      cell: (row: ServerRow) =>
        shortTime(row.lastCall ? new Date(row.lastCall) : null),
      header: 'services.list.lastCall',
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
        : apiNote(this.serviceGroup);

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
      if (this.agentServers) this.describeServer(row, service);
      return row;
    });
    this.addScriptColumn(rows);
    return rows;
  }

  /** What a server offers and when it was last used, tests left out. */
  private describeServer(row: ServerRow, service: Service): void {
    const exposed: unknown = service.config?.['exposedServices'];
    if (Array.isArray(exposed) && exposed.length) {
      const more = exposed.length - NAMED_APIS;
      row.apis =
        exposed.slice(0, NAMED_APIS).join(', ') + (more > 0 ? ` +${more}` : '');
    }
    const repaint = () => {
      if (this.dataSource.data.includes(row)) {
        this.dataSource.data = [...this.dataSource.data];
      }
    };
    if (row.active) {
      this.servers
        .catalog(row.name, {})
        .pipe(untilDestroyed(this))
        .subscribe(catalog => {
          if (!catalog) return;
          row.tools = catalog.count;
          repaint();
        });
    }
    this.toolCalls
      .tools(row.name, { limit: NEWEST_CALLS, console: false })
      .pipe(untilDestroyed(this))
      .subscribe(page => {
        if (!page) {
          // Not every instance lists them.
          this.dropColumn('lastCall');
          return;
        }
        const own = ownToolCalls();
        row.lastCall = page.rows
          .find(
            ({ traceId, client }) =>
              client !== CONSOLE_KEY &&
              !isTestId(traceId) &&
              !own.has(traceId ?? '')
          )
          ?.at.getTime();
        repaint();
      });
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
      .probe(row.name, this.serviceGroup, row.type)
      .pipe(untilDestroyed(this))
      .subscribe(result => {
        if (this.agentServers && result.state === 'unsupported') {
          // This server does not tell.
          this.dropColumn('health');
        }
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
    this.remove(row).subscribe(() => this.refreshTable());
  }

  private remove(
    row: ServiceRow,
    options: Partial<RequestOptions> = {}
  ): Observable<unknown> {
    return this.serviceService.delete(row.id, {
      ...options,
      snackbarSuccess: `emptyState.${this.section}.deleted`,
    });
  }

  /** Keys stay when their API goes, so the question names them. */
  override confirmDelete(row: ServiceRow): void {
    if (!this.listsApis && !this.agentServers) {
      super.confirmDelete(row);
      return;
    }
    this.deletion
      .ask(
        {
          id: row.id,
          name: row.name,
          server: this.agentServers,
          message: this.deleteNote(),
        },
        options => this.remove(row, options)
      )
      .subscribe(() => this.refreshTable());
  }

  refreshTable(
    limit?: number | undefined,
    offset?: number | undefined,
    filter = this.searchFilter(),
    refresh?: true
  ): void {
    // A search that is quicker than the types is part of the first read.
    if (this.typesDue) return this.typesDue();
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
