import { HttpClient } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LowerCasePipe, NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { catchError, finalize, forkJoin, map, of } from 'rxjs';
import {
  TranslocoPipe,
  TranslocoService,
  provideTranslocoScope,
} from '@ngneat/transloco';
import { DfBadgeComponent } from '../shared/components/df-badge/df-badge.component';
import { DfConfirmDialogComponent } from '../shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { DfDisclosureComponent } from '../shared/components/df-disclosure/df-disclosure.component';
import { DfEmptyStateComponent } from '../shared/components/df-empty-state/df-empty-state.component';
import { DfErrorDetailComponent } from '../shared/components/df-error-detail/df-error-detail.component';
import { DfPageHeaderComponent } from '../shared/components/df-page-header/df-page-header.component';
import { DfSkeletonComponent } from '../shared/components/df-skeleton/df-skeleton.component';
import { DfCodeTextDirective } from '../shared/components/df-try-it/df-code-text.directive';
import { BASE_URL } from '../shared/constants/urls';
import { HasUnsavedChanges } from '../shared/guards/unsaved-changes.guard';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { GenericListResponse } from '../shared/types/generic-http';
import { ROUTES } from '../shared/types/routes';
import {
  AppError,
  normalizeError,
  rawErrorBody,
} from '../shared/utilities/app-error';
import {
  VERBATIM_KEYS,
  silent,
  toastOff,
} from '../shared/utilities/http-contexts';
import { EndpointDraft, draftIn } from '../shared/shell/endpoint-draft';
import { focusFirstInvalid } from '../shared/utilities/invalid-fields';
import { ApiBuilderMapperService } from './api-builder-mapper.service';
import {
  FilterOperator,
  FilterRule,
  buildFilter,
  isNumeric,
  needsValue,
  parseFilter,
} from './endpoint-filter';
import { DfApiBuilderPreviewComponent } from './df-api-builder-preview.component';
import { DfApiBuilderWorkspaceComponent } from './df-api-builder-workspace.component';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';

type ApiDefinition = {
  id: number;
  name: string;
  label?: string;
  description?: string;
  basePath?: string;
  base_path?: string;
  status?: string;
  version?: string;
};

type EndpointDefinition = {
  id: number;
  apiId?: number;
  api_id?: number;
  method: string;
  path: string;
  label?: string;
  description?: string;
  isActive?: boolean;
  is_active?: boolean;
  executionPlan?: unknown;
  execution_plan?: unknown;
  responseMapping?: unknown;
  response_mapping?: unknown;
  requestSchema?: unknown;
  request_schema?: unknown;
};

type SourceService = {
  id: number;
  name: string;
  label?: string;
  type: string;
  typeLabel?: string;
};

type SourceTable = {
  name: string;
  label?: string;
  source?: 'openapi' | 'schema';
};

type SourceField = {
  name: string;
  label?: string;
  type?: string;
  dbType?: string;
  db_type?: string;
  length?: number | null;
  precision?: number | null;
  scale?: number | null;
  required?: boolean;
  default?: unknown;
  isPrimaryKey?: boolean;
  is_primary_key?: boolean;
  isUnique?: boolean;
  is_unique?: boolean;
  isIndex?: boolean;
  is_index?: boolean;
  isForeignKey?: boolean;
  is_foreign_key?: boolean;
  refTable?: string | null;
  ref_table?: string | null;
  refField?: string | null;
  ref_field?: string | null;
  allowNull?: boolean;
  allow_null?: boolean;
  openapi?: Record<string, unknown>;
  raw?: Record<string, unknown>;
};

type SourceRelationship = {
  name: string;
  label?: string;
  type?: string;
  field?: string;
  refTable?: string;
  ref_table?: string;
  refField?: string;
  ref_field?: string;
  refServiceId?: number | null;
};

/** The body goes out as it is: the names of columns and relationships in it
 *  must arrive as the database has them. */
const AS_IS = { 'Content-Type': 'application/json' };

type OutputShape = 'resource' | 'data' | 'table';

type FilterOperatorOption = {
  value: FilterOperator;
  label: string;
};

type OpenApiDocument = {
  openapi?: string;
  swagger?: string;
  paths?: Record<string, unknown>;
};

@Component({
  selector: 'df-api-builder',
  standalone: true,
  templateUrl: './df-api-builder.component.html',
  styleUrls: ['./df-api-builder.component.scss'],
  providers: [provideTranslocoScope('apiBuilder')],
  imports: [
    RouterLink,
    LowerCasePipe,
    NgFor,
    NgIf,
    NgTemplateOutlet,
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    TranslocoPipe,
    DfApiBuilderPreviewComponent,
    DfApiBuilderWorkspaceComponent,
    DfBadgeComponent,
    DfCodeTextDirective,
    DfDisclosureComponent,
    DfEmptyStateComponent,
    DfErrorDetailComponent,
    DfPageHeaderComponent,
    DfSkeletonComponent,
  ],
})
export class DfApiBuilderComponent implements OnInit, HasUnsavedChanges {
  private fb = inject(FormBuilder);
  private http = inject(HttpClient);
  private transloco = inject(TranslocoService);
  private snackbar = inject(DfSnackbarService);
  private dialog = inject(MatDialog);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private mapper = inject(ApiBuilderMapperService);
  private destroyRef = inject(DestroyRef);
  private paid = inject(DfPaidReadsService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** What came with the navigation; after a reload the browser has it. */
  private handed = (this.router.getCurrentNavigation()?.extras.state ??
    history.state) as { opened?: number } | null;

  apis: ApiDefinition[] = [];
  endpoints: EndpointDefinition[] = [];
  endpointCounts = new Map<number, number>();
  /** Every service; `sourceServices` are those with tables to build from. */
  allServices: SourceService[] = [];
  sourceServices: SourceService[] = [];
  sourceTables: SourceTable[] = [];
  sourceFields: SourceField[] = [];
  sourceRelationships: SourceRelationship[] = [];
  sourceOpenApiPaths: string[] = [];
  sourceServiceSearch = '';
  sourceTableSearch = '';
  /** Why the chosen source offers no tables. */
  sourceProblem = '';
  loadError: AppError | null = null;
  jsonOpen = false;
  private readonly recentSourceKey = 'df_api_builder_recent_sources';
  // Service types that expose no buildable tables/resources, so they are hidden
  // from the source picker (you can't build a data endpoint off a file store,
  // mail relay, auth provider, or the docs service).
  private readonly NON_SOURCE_TYPES = new Set<string>([
    'local_file',
    'aws_s3',
    'azure_blob',
    'rackspace_cloud_files',
    'openstack_object_storage',
    'ftp',
    'sftp',
    'webdav',
    'local_email',
    'smtp',
    'mailgun',
    'mandrill',
    'sendgrid',
    'aws_ses',
    'office365',
    'user',
    'oauth',
    'oauth_azure_ad',
    'oauth_facebook',
    'oauth_github',
    'oauth_google',
    'oauth_linkedin',
    'oauth_microsoft',
    'oauth_twitter',
    'oidc',
    'saml',
    'ldap',
    'adldap',
    'azure_ad',
    'swagger',
    'system',
    'api_builder',
  ]);
  recentSourceNames: string[] = [];
  selectedFields = new Set<string>();
  selectedRelationships = new Set<string>();
  /** The columns that a related table has, once they are read. */
  relatedColumns: Record<string, SourceField[] | undefined> = {};
  /** Those that come along; nothing here means all of them. */
  relatedFields: Record<string, string[] | undefined> = {};
  // Output rename map: source field/relationship name -> alias to emit in the
  // response. Applied as a cheap key-remap pass on the fetched rows server-side.
  fieldAliases: Record<string, string> = {};
  private pendingSelectedFieldNames: string[] | null = null;
  filterRules: FilterRule[] = [];
  fieldSearch = '';
  private readonly nullOperators: FilterOperatorOption[] = [
    { value: 'null', label: 'is null' },
    { value: 'notNull', label: 'is not null' },
  ];
  readonly needsValue = needsValue;
  private readonly textOperators: FilterOperatorOption[] = [
    { value: '=', label: 'equals' },
    { value: '!=', label: 'does not equal' },
    { value: 'like', label: 'contains' },
    { value: 'starts', label: 'starts with' },
    { value: 'ends', label: 'ends with' },
    ...this.nullOperators,
  ];
  private readonly comparableOperators: FilterOperatorOption[] = [
    { value: '=', label: 'equals' },
    { value: '!=', label: 'does not equal' },
    { value: '>', label: 'greater than' },
    { value: '>=', label: 'greater than or equal' },
    { value: '<', label: 'less than' },
    { value: '<=', label: 'less than or equal' },
    ...this.nullOperators,
  ];
  loading = false;
  saving = false;
  sourceServicesLoading = false;
  readonly builderPath = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_TYPES}/${ROUTES.API_BUILDER}`;
  /** The page shows one API, at /create or /:id, instead of the list. */
  editorOpen = false;
  creating = false;
  private openId: number | null = null;
  /** What another page wants to have saved as an endpoint. */
  draft: EndpointDraft | null = null;
  /** The APIs it can be added to; `null` as the choice makes a new one. */
  draftApis: ApiDefinition[] = [];
  /** An endpoint to open with the page. */
  private openEndpoint = 0;
  apiDetailsOpen = false;
  selectedApiId: number | null = null;
  selectedEndpointId: number | null = null;
  addingEndpoint = false;
  testResult = '';
  previewResult = '';
  previewTrace: Array<{
    key: string;
    service?: string;
    resource?: string;
    method?: string;
    ok?: boolean;
    preview?: string;
    error?: string;
    ms?: number;
  }> = [];
  previewStale = false;
  previewing = false;
  stepExample = `{
  "steps": [
    { "id": "rows", "type": "service_request",
      "service": "your_db", "resource": "_table/your_table",
      "method": "GET", "params": { "limit": "25" } },
    { "id": "shaped", "type": "transform", "from": "{steps.rows.resource}",
      "ops": [
        { "op": "pick", "fields": ["id", "name"] },
        { "op": "rename", "map": { "name": "title" } }
      ] }
  ]
}

Response Mapping  ->  { "items": "{steps.shaped}" }`;

  // Last identity values auto-generated from the source. Used so regeneration
  // only overwrites path/label/description that the user hasn't manually edited:
  // if the current field still equals what we last generated (or is empty) it's
  // safe to refresh; once the user changes it, we leave it alone.
  private lastGeneratedPath = '';
  private lastGeneratedLabel = '';
  private lastGeneratedDescription = '';

  apiForm = this.fb.group({
    name: ['', [Validators.pattern(/^[A-Za-z0-9_-]+$/)]],
    basePath: [
      '',
      [Validators.required, Validators.pattern(/^[A-Za-z0-9_-]+$/)],
    ],
    label: [''],
    description: [''],
    status: ['draft'],
  });

  endpointForm = this.fb.group({
    apiId: [null as number | null, Validators.required],
    method: ['GET', Validators.required],
    path: ['', Validators.required],
    label: [''],
    description: [''],
    executionPlan: ['{}', Validators.required],
    responseMapping: ['{}', Validators.required],
  });

  testForm = this.fb.group({
    endpointId: [null as number | null, Validators.required],
    pathParams: ['{\n  "id": 1\n}', Validators.required],
    query: ['{}', Validators.required],
  });

  sourceForm = this.fb.group({
    service: [''],
    table: [''],
    includeId: [false],
    sortField: [''],
    sortDirection: ['ASC'],
    limit: [25],
    outputShape: ['resource' as OutputShape],
  });

  // Getter results below are memoized on their inputs (all list dependencies
  // are replaced wholesale, never mutated in place) so template bindings get
  // stable references across change-detection cycles instead of fresh arrays.
  private selectedEndpointsCache: {
    endpoints: EndpointDefinition[];
    apiId: number | null;
    value: EndpointDefinition[];
  } | null = null;

  get selectedEndpoints(): EndpointDefinition[] {
    const cache = this.selectedEndpointsCache;
    if (
      cache &&
      cache.endpoints === this.endpoints &&
      cache.apiId === this.selectedApiId
    ) {
      return cache.value;
    }

    const value = !this.selectedApiId
      ? []
      : this.endpoints.filter(
          endpoint => (endpoint.apiId ?? endpoint.api_id) === this.selectedApiId
        );
    this.selectedEndpointsCache = {
      endpoints: this.endpoints,
      apiId: this.selectedApiId,
      value,
    };
    return value;
  }

  private filteredSourceServicesCache: {
    services: SourceService[];
    workspaceIds: Set<number> | null;
    search: string;
    value: SourceService[];
  } | null = null;

  get filteredSourceServices(): SourceService[] {
    const cache = this.filteredSourceServicesCache;
    if (
      cache &&
      cache.services === this.sourceServices &&
      cache.workspaceIds === this.workspaceServiceIds &&
      cache.search === this.sourceServiceSearch
    ) {
      return cache.value;
    }

    // Scope the source picker to this API's workspace. When a workspace is
    // defined, an endpoint may only build from those services (the executor
    // enforces the same at runtime). An empty/absent workspace shows all, so
    // APIs created before workspaces existed keep working.
    let value = this.sourceServices;
    if (this.workspaceServiceIds && this.workspaceServiceIds.size) {
      value = value.filter(service =>
        this.workspaceServiceIds?.has(service.id)
      );
    }

    const query = this.sourceServiceSearch.trim().toLowerCase();
    if (query) {
      value = value.filter(service => {
        const haystack =
          `${service.name} ${service.label ?? ''} ${service.type} ${service.typeLabel}`.toLowerCase();
        return haystack.includes(query);
      });
    }

    this.filteredSourceServicesCache = {
      services: this.sourceServices,
      workspaceIds: this.workspaceServiceIds,
      search: this.sourceServiceSearch,
      value,
    };
    return value;
  }

  /** The sources of the open API, or null when it has none. */
  workspaceServiceIds: Set<number> | null = null;

  private filteredSourceTablesCache: {
    tables: SourceTable[];
    search: string;
    value: SourceTable[];
  } | null = null;

  get filteredSourceTables(): SourceTable[] {
    const cache = this.filteredSourceTablesCache;
    if (
      cache &&
      cache.tables === this.sourceTables &&
      cache.search === this.sourceTableSearch
    ) {
      return cache.value;
    }

    const query = this.sourceTableSearch.trim().toLowerCase();
    const value = !query
      ? this.sourceTables
      : this.sourceTables.filter(table => {
          const haystack = `${table.name} ${table.label ?? ''}`.toLowerCase();
          return haystack.includes(query);
        });

    this.filteredSourceTablesCache = {
      tables: this.sourceTables,
      search: this.sourceTableSearch,
      value,
    };
    return value;
  }

  private recentSourceServicesCache: {
    names: string[];
    services: SourceService[];
    value: SourceService[];
  } | null = null;

  get recentSourceServices(): SourceService[] {
    const cache = this.recentSourceServicesCache;
    if (
      cache &&
      cache.names === this.recentSourceNames &&
      cache.services === this.sourceServices
    ) {
      return cache.value;
    }

    const value = this.recentSourceNames
      .map(name => this.sourceServices.find(service => service.name === name))
      .filter((service): service is SourceService => !!service);
    this.recentSourceServicesCache = {
      names: this.recentSourceNames,
      services: this.sourceServices,
      value,
    };
    return value;
  }

  get executionPlanError(): string {
    return this.jsonValidationError(
      this.endpointForm.controls.executionPlan.errors
    );
  }

  get responseMappingError(): string {
    return this.jsonValidationError(
      this.endpointForm.controls.responseMapping.errors
    );
  }

  get hasJsonErrors(): boolean {
    return !!this.executionPlanError || !!this.responseMappingError;
  }

  // selectedFields/selectedRelationships/fieldAliases are mutated in place in
  // many spots, so these can't be keyed on reference identity like the caches
  // above. Instead: recompute (cheap — bounded by the user's selection size)
  // and keep the previous array when contents are unchanged, so *ngFor differs
  // and child @Input()s ([fieldNames]/[relationshipNames]) see a stable
  // reference and skip re-render work on every CD cycle.
  private selectedFieldNamesCache: string[] = [];

  get selectedFieldNames(): string[] {
    const next = Array.from(this.selectedFields);
    if (!sameStringArray(next, this.selectedFieldNamesCache)) {
      this.selectedFieldNamesCache = next;
    }
    return this.selectedFieldNamesCache;
  }

  // The available-name Set is keyed on sourceRelationships (replaced wholesale
  // on schema load, never mutated), so it is rebuilt only on schema change.
  private availableRelationshipNamesCache: {
    relationships: SourceRelationship[];
    value: Set<string>;
  } | null = null;
  private relationshipContractWarningsCache: string[] = [];

  get relationshipContractWarnings(): string[] {
    let available = this.availableRelationshipNamesCache;
    if (!available || available.relationships !== this.sourceRelationships) {
      available = {
        relationships: this.sourceRelationships,
        value: new Set(
          this.sourceRelationships.map(relationship => relationship.name)
        ),
      };
      this.availableRelationshipNamesCache = available;
    }

    const availableNames = available.value;
    const next = Array.from(this.selectedRelationships)
      .filter(name => !availableNames.has(name))
      .map(name => `"${name}" is no longer in the schema of this table.`);
    if (!sameStringArray(next, this.relationshipContractWarningsCache)) {
      this.relationshipContractWarningsCache = next;
    }
    return this.relationshipContractWarningsCache;
  }

  relationshipContractLabel(type?: string): string {
    return type === 'belongs_to' || type === 'has_one' ? 'one' : 'many';
  }

  private displayedSourceFieldsCache: {
    fields: SourceField[];
    search: string;
    value: SourceField[];
  } | null = null;

  get displayedSourceFields(): SourceField[] {
    const search = this.fieldSearch.trim().toLowerCase();
    if (!search) {
      return this.sourceFields;
    }

    const cache = this.displayedSourceFieldsCache;
    if (
      cache &&
      cache.fields === this.sourceFields &&
      cache.search === search
    ) {
      return cache.value;
    }

    const filtered = this.sourceFields.filter(field =>
      [field.name, field.label, field.type, field.dbType, field.db_type]
        .filter(Boolean)
        .some(value => String(value).toLowerCase().includes(search))
    );
    this.displayedSourceFieldsCache = {
      fields: this.sourceFields,
      search,
      value: filtered,
    };
    return filtered;
  }

  get canGenerateFromSource(): boolean {
    return (
      !!this.sourceForm.value.service &&
      !!this.sourceForm.value.table &&
      this.selectedFields.size > 0
    );
  }

  get generatedRouteLabel(): string {
    if (!this.canGenerateFromSource) {
      return 'Choose a source and a table';
    }

    return `${this.endpointForm.value.method ?? 'GET'} ${this.endpointForm.value.path ?? ''}`;
  }

  ngOnInit(): void {
    this.recentSourceNames = this.readRecentSources();
    this.validateJsonEditors();
    this.endpointForm.controls.executionPlan.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.validateJsonEditors();
        this.markPreviewStale();
      });
    this.endpointForm.controls.responseMapping.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.validateJsonEditors();
        this.markPreviewStale();
      });
    this.creating = this.route.snapshot.routeConfig?.path === ROUTES.CREATE;
    this.openId = Number(this.route.snapshot.paramMap.get('id')) || null;
    this.editorOpen = this.creating || !!this.openId;
    const state = this.handed;
    if (this.creating) this.draft = draftIn(state);
    else this.openEndpoint = Number(state?.opened) || 0;
    this.loadSourceServices();
    this.loadAll();
  }

  hasUnsavedChanges(): boolean {
    return [this.apiForm, this.endpointForm, this.sourceForm].some(
      form => form.dirty
    );
  }

  private endpointSaved(): void {
    this.endpointForm.markAsPristine();
    this.sourceForm.markAsPristine();
  }

  /** The control just used is replaced or gone; go on from this one. */
  private focus(selector: string): void {
    setTimeout(() =>
      this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus()
    );
  }

  // Autocomplete selection handlers. The "Source API" / "Table" fields are
  // type-ahead inputs: typing filters the list live, picking an option sets the
  // form control, syncs the visible label, and triggers introspection.
  chooseSourceService(serviceName: string): void {
    if (!serviceName) {
      return;
    }
    this.sourceForm.patchValue({ service: serviceName });
    this.sourceForm.markAsDirty();
    this.sourceServiceSearch = this.serviceDisplay(serviceName);
    this.loadTables(serviceName);
  }

  chooseSourceTable(tableName: string): void {
    if (!tableName) {
      return;
    }
    this.sourceForm.patchValue({ table: tableName });
    this.sourceForm.markAsDirty();
    this.sourceTableSearch = this.tableDisplay(tableName);
    this.loadFields(tableName);
  }

  // On focus, blank the query so the autocomplete shows the FULL list (otherwise
  // the pre-filled selected label filters it down to just that one row, which
  // reads as an empty/broken dropdown). On blur, restore the selected label so
  // an abandoned search doesn't leave a stray query in the box.
  onSourceFocus(): void {
    this.sourceServiceSearch = '';
  }

  onSourceBlur(): void {
    // Deferred so a click on an option (which fires optionSelected slightly
    // after blur) isn't clobbered by re-filtering the list out from under it.
    setTimeout(() => {
      const selected = this.sourceForm.value.service;
      this.sourceServiceSearch = selected ? this.serviceDisplay(selected) : '';
    }, 150);
  }

  onTableFocus(): void {
    this.sourceTableSearch = '';
  }

  onTableBlur(): void {
    setTimeout(() => {
      const selected = this.sourceForm.value.table;
      this.sourceTableSearch = selected ? this.tableDisplay(selected) : '';
    }, 150);
  }

  private serviceDisplay(name: string): string {
    const service = this.sourceServices.find(item => item.name === name);
    return service ? service.label || service.name : name;
  }

  private tableDisplay(name: string): string {
    const table = this.sourceTables.find(item => item.name === name);
    return table
      ? table.label || this.titleFromName(table.name)
      : this.titleFromName(name);
  }

  private rememberRecentSource(serviceName: string): void {
    const next = [
      serviceName,
      ...this.recentSourceNames.filter(name => name !== serviceName),
    ].slice(0, 6);
    this.recentSourceNames = next;
    localStorage.setItem(this.recentSourceKey, JSON.stringify(next));
  }

  private readRecentSources(): string[] {
    try {
      const raw = localStorage.getItem(this.recentSourceKey);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter(item => typeof item === 'string')
        : [];
    } catch {
      return [];
    }
  }

  loadAll(): void {
    this.loading = true;
    this.loadError = null;
    this.http
      .get<GenericListResponse<ApiDefinition>>(`${BASE_URL}/api_builder/apis`, {
        params: { limit: 500 },
        context: toastOff(),
      })
      .pipe(finalize(() => (this.loading = false)))
      .subscribe({
        next: response => {
          this.apis = response.resource ?? [];
          this.loadEndpoints();
          if (this.openId) this.openApi(this.openId);
        },
        error: err => (this.loadError = normalizeError(err)),
      });
  }

  loadEndpoints(): void {
    this.http
      .get<
        GenericListResponse<EndpointDefinition>
      >(`${BASE_URL}/api_builder/endpoints`, { params: { limit: 500 }, context: toastOff().set(VERBATIM_KEYS, true) })
      .subscribe({
        next: response => {
          this.endpoints = response.resource ?? [];
          this.rebuildEndpointCounts();
          this.openAsked();
        },
        error: () => this.toast('Could not load endpoint definitions.'),
      });
  }

  loadSourceServices(): void {
    this.sourceServicesLoading = true;
    forkJoin([
      this.http.get<
        GenericListResponse<SourceService & { is_active?: boolean }>
      >(`${BASE_URL}/system/service`, {
        params: { fields: 'id,name,label,type,is_active', limit: 500 },
        context: toastOff(),
      }),
      this.http
        .get<
          GenericListResponse<{ name: string; label: string }>
        >(`${BASE_URL}/system/service_type`, { params: { fields: 'name,label' }, context: silent() })
        .pipe(
          map(
            types =>
              new Map(types.resource.map(type => [type.name, type.label]))
          ),
          catchError(() => of(new Map<string, string>()))
        ),
    ])
      .pipe(finalize(() => (this.sourceServicesLoading = false)))
      .subscribe({
        next: ([response, labels]) => {
          const services = (response.resource ?? []).map(service => ({
            ...service,
            typeLabel: labels.get(service.type) ?? service.type,
          }));
          this.allServices = services;
          this.sourceServices = services.filter(
            service =>
              service.name !== 'api_builder' &&
              service.name !== 'system' &&
              service.is_active !== false &&
              !this.NON_SOURCE_TYPES.has((service.type || '').toLowerCase())
          );
          // Do not auto-load a sample service on page load.
          // In some local environments demo services (e.g. sample_pgsql)
          // exist in metadata but are not configured/running, which can
          // trigger hard API errors and route-level error redirects.
          this.sourceForm.patchValue({ service: '', table: '' });
          this.startDraft();
          this.openAsked();
        },
        error: () => this.toast('Could not load source APIs.'),
      });
  }

  /** Opens the endpoint that was just saved, once its source is known too. */
  private openAsked(): void {
    const id = this.openEndpoint;
    if (!this.allServices.length || !this.endpoints.some(e => e.id === id)) {
      return;
    }
    this.openEndpoint = 0;
    this.selectEndpoint(id);
    this.focus('.endpoint-open[aria-expanded="true"]');
  }

  /** Fills the editor with what another page has on its screen. */
  private startDraft(): void {
    const { draft } = this;
    if (!draft) return;
    const source = this.allServices.find(({ name }) => name === draft.service);
    if (!source) {
      this.draft = null;
      this.toast(this.transloco.translate('apiBuilder.draft.gone'));
      return;
    }
    const taken = new Set(this.allServices.map(({ name }) => name));
    let path = `${source.name}-api`;
    for (let n = 2; taken.has(path); n++) path = `${source.name}-api-${n}`;
    this.apiForm.patchValue({
      label: `${source.label || source.name} API`,
      basePath: path,
    });
    this.addingEndpoint = true;
    this.useDraft(draft);
    this.endpointForm.markAsDirty();
    this.http
      .get<GenericListResponse<{ apiId: number; serviceId: number }>>(
        `${BASE_URL}/api_builder/services`,
        {
          params: { limit: 5000 },
          context: silent(),
        }
      )
      .pipe(
        map(({ resource }) => resource ?? []),
        catchError(() => of(null))
      )
      .subscribe(links => {
        // An API with sources of its own takes only those. Where they are not
        // known, none is offered that might refuse it.
        this.draftApis = !links
          ? []
          : this.apis.filter(({ id }) => {
              const own = links.filter(({ apiId }) => apiId === id);
              return (
                !own.length ||
                own.some(({ serviceId }) => serviceId === source.id)
              );
            });
      });
  }

  private useDraft(draft: EndpointDraft): void {
    const [sortField = '', direction] = (draft.order ?? '').split(/\s+/);
    this.pendingSelectedFieldNames = draft.fields;
    this.selectedRelationships = new Set(draft.related.map(one => one.name));
    this.relatedFields = Object.fromEntries(
      draft.related.map(one => [one.name, one.fields])
    );
    this.sourceForm.patchValue({
      service: draft.service,
      table: draft.table,
      sortField,
      sortDirection: direction === 'DESC' ? 'DESC' : 'ASC',
      limit: draft.limit,
    });
    this.endpointForm.patchValue({ path: draft.path });
    this.sourceServiceSearch = this.serviceDisplay(draft.service);
    this.sourceTableSearch = this.tableDisplay(draft.table);
    this.filterRules = parseFilter(draft.filter ?? '');
    this.mayRead(draft.service, () => {
      this.loadFields(draft.table);
      this.populateSourceTablesQuietly(draft.service);
    });
  }

  chooseDraftApi(id: number): void {
    this.selectedDraftApi = id;
  }
  /** 0 is a new one: a choice with no value shows an empty field. */
  selectedDraftApi = 0;

  loadTables(serviceName?: string | null): void {
    if (!serviceName) {
      return;
    }

    this.rememberRecentSource(serviceName);

    this.sourceTables = [];
    this.sourceFields = [];
    this.sourceRelationships = [];
    this.sourceOpenApiPaths = [];
    this.sourceProblem = '';
    this.sourceTableSearch = '';
    this.selectedFields.clear();
    this.clearRelated();
    this.sourceForm.patchValue({ table: '' });

    this.mayRead(serviceName, () => this.readTables(serviceName));
  }

  /** Once for all reads that follow: they are quiet, and the page would not
   *  say why nothing came. */
  private mayRead(serviceName: string, read: () => void): void {
    this.paid.ask([serviceName]).subscribe(may => {
      // Another source was chosen while the question was open.
      if (this.sourceForm.value.service !== serviceName) return;
      if (may) return read();
      this.sourceProblem = this.transloco.translate('charged.held', {
        api: this.serviceDisplay(serviceName),
      });
    });
  }

  private readTables(serviceName: string): void {
    this.http
      .get<GenericListResponse<SourceTable>>(
        `${BASE_URL}/${serviceName}/_schema`,
        {
          params: { fields: 'name,label' },
          // Silent by design: introspection falls back _schema -> api_docs
          // -> _table; a toast per failed hop would be pure noise.
          context: silent(),
        }
      )
      .subscribe({
        next: response => {
          try {
            const rawTables = Array.isArray(response?.resource)
              ? response.resource
              : [];
            const tables = rawTables.map(table => ({
              ...table,
              source: 'schema' as const,
            }));
            if (tables.length) {
              this.setSourceTables(tables);
              return;
            }

            this.loadTablesFromOpenApi(serviceName);
          } catch (error) {
            console.error('Failed to process source schema table list', {
              serviceName,
              response,
              error,
            });
            this.loadTablesFromOpenApi(serviceName);
          }
        },
        error: () => this.loadTablesFromOpenApi(serviceName),
      });
  }

  loadTablesFromOpenApi(serviceName: string): void {
    this.http
      .get<OpenApiDocument>(`${BASE_URL}/api_docs/${serviceName}`, {
        params: { expand_schema: true },
        // Silent by design: part of the introspection fallback chain.
        context: silent(),
      })
      .subscribe({
        next: document => {
          this.sourceOpenApiPaths = Object.keys(document.paths ?? {});
          const tablesFromOpenApi = this.tablesFromOpenApi(
            this.sourceOpenApiPaths
          );
          if (tablesFromOpenApi.length) {
            this.setSourceTables(tablesFromOpenApi);
            return;
          }

          this.loadTablesFromSchema(serviceName);
        },
        error: () => this.loadTablesFromSchema(serviceName),
      });
  }

  loadTablesFromSchema(serviceName: string): void {
    const serviceType = this.sourceServices.find(
      service => service.name === serviceName
    )?.type;
    const isDatabaseService = [
      'pgsql',
      'mysql',
      'sqlite',
      'sqlsrv',
      'oracle',
      'ibmdb2',
    ].includes(String(serviceType));

    if (!isDatabaseService) {
      this.sourceProblem =
        'This source has no tables to choose from. Describe the call under Advanced JSON.';
      return;
    }

    this.http
      .get<GenericListResponse<SourceTable>>(
        `${BASE_URL}/${serviceName}/_table`,
        {
          params: { limit: 500 },
          context: toastOff(),
        }
      )
      .subscribe({
        next: response => {
          this.setSourceTables(
            (response.resource ?? []).map(table => ({
              ...table,
              source: 'schema',
            }))
          );
        },
        error: () => this.toast('Could not load tables for source API.'),
      });
  }

  setSourceTables(tables: SourceTable[]): void {
    this.sourceTables = tables;
    const preferredTable = this.sourceForm.value.table;
    const preferred = preferredTable
      ? this.sourceTables.find(table => table.name === preferredTable)
      : undefined;
    const defaultTable =
      preferred ??
      this.sourceTables.find(table => table.name === 'customers') ??
      this.sourceTables[0];
    if (defaultTable) {
      this.sourceForm.patchValue({ table: defaultTable.name });
      this.sourceTableSearch = this.tableDisplay(defaultTable.name);
      this.loadFields(defaultTable.name);
    }
  }

  // Populates the table dropdown for an already-selected source WITHOUT the
  // selection-clearing side effects of loadTables(). Used when restoring a saved
  // endpoint so the user can still switch tables without re-picking the source.
  private populateSourceTablesQuietly(serviceName?: string | null): void {
    if (!serviceName) {
      return;
    }
    this.http
      .get<
        GenericListResponse<SourceTable>
      >(`${BASE_URL}/${serviceName}/_schema`, { params: { fields: 'name,label' }, context: silent() })
      .subscribe({
        next: response => {
          const raw = Array.isArray(response?.resource)
            ? response.resource
            : [];
          if (raw.length) {
            this.sourceTables = raw.map(table => ({
              ...table,
              source: 'schema' as const,
            }));
          }
        },
        error: () => {
          /* dropdown stays as-is; not fatal */
        },
      });
  }

  loadFields(tableName?: string | null): void {
    const serviceName = this.sourceForm.value.service;
    if (!serviceName || !tableName) {
      return;
    }

    this.sourceFields = [];
    this.sourceRelationships = [];
    this.selectedFields.clear();
    this.fieldSearch = '';

    this.http
      .get<{
        field?: SourceField[];
        related?: any[];
      }>(`${BASE_URL}/${serviceName}/_schema/${tableName}`, {
        // Silent by design: falls back to loadFieldsFromOpenApi on failure.
        context: silent(),
      })
      .subscribe({
        next: response => {
          try {
            const rawFields = Array.isArray(response?.field)
              ? response.field
              : [];
            this.sourceFields = rawFields.map(field => ({
              ...field,
              label: field.label || this.titleFromName(field.name),
            }));
            this.sourceRelationships = this.mapRelatedToRelationships(
              Array.isArray(response?.related) ? response.related : []
            );
            this.selectedRelationships.forEach(name =>
              this.loadRelatedColumns(name)
            );
            if (this.pendingSelectedFieldNames?.length) {
              const allowed = new Set(this.pendingSelectedFieldNames);
              this.sourceFields.forEach(field => {
                if (allowed.has(field.name)) {
                  this.selectedFields.add(field.name);
                }
              });
              this.pendingSelectedFieldNames = null;
            } else {
              this.sourceFields.forEach(field =>
                this.selectedFields.add(field.name)
              );
            }
            this.generateEndpointFromSource(false);
          } catch (error) {
            console.error('Failed to process source fields response', {
              serviceName,
              tableName,
              response,
              error,
            });
            this.loadFieldsFromOpenApi(tableName);
          }
        },
        error: () => this.loadFieldsFromOpenApi(tableName),
      });
  }

  isFieldSelected(fieldName: string): boolean {
    return this.selectedFields.has(fieldName);
  }

  aliasFor(sourceName: string): string {
    return this.fieldAliases[sourceName] ?? '';
  }

  setAlias(sourceName: string, alias: string): void {
    const trimmed = alias.trim();
    if (trimmed) {
      this.fieldAliases[sourceName] = trimmed;
    } else {
      delete this.fieldAliases[sourceName];
    }
    this.generateEndpointFromSource();
  }

  isRelationshipSelected(relationshipName: string): boolean {
    return this.selectedRelationships.has(relationshipName);
  }

  toggleRelationship(relationshipName: string, checked: boolean): void {
    if (checked) {
      this.selectedRelationships.add(relationshipName);
      this.loadRelatedColumns(relationshipName);
    } else {
      this.selectedRelationships.delete(relationshipName);
      delete this.relatedFields[relationshipName];
    }
    this.generateEndpointFromSource();
  }

  isRelatedSelected(relationshipName: string, column: string): boolean {
    const chosen = this.relatedFields[relationshipName];
    return !chosen || chosen.includes(column);
  }

  /** Without any column left the related table is not asked for. */
  toggleRelatedField(
    relationshipName: string,
    column: string,
    checked: boolean
  ): void {
    const names = (this.relatedColumns[relationshipName] ?? [])
      .map(({ name }) => name)
      .filter(name =>
        name === column
          ? checked
          : this.isRelatedSelected(relationshipName, name)
      );
    if (!names.length) {
      this.toggleRelationship(relationshipName, false);
      return;
    }
    this.relatedFields[relationshipName] = names;
    this.generateEndpointFromSource();
  }

  private clearRelated(): void {
    this.selectedRelationships.clear();
    this.relatedColumns = {};
    this.relatedFields = {};
  }

  private loadRelatedColumns(relationshipName: string): void {
    if (this.relatedColumns[relationshipName]) return;
    const relationship = this.sourceRelationships.find(
      ({ name }) => name === relationshipName
    );
    const table = relationship?.refTable;
    const service =
      this.allServices.find(({ id }) => id === relationship?.refServiceId)
        ?.name ?? this.sourceForm.value.service;
    if (!table || !service) return;
    const { sourceRelationships } = this;
    this.http
      .get<{ field?: SourceField[] }>(
        `${BASE_URL}/${service}/_schema/${encodeURIComponent(table)}`,
        // Without them all columns come along, as the line says.
        { context: silent() }
      )
      .pipe(catchError(() => of(null)))
      .subscribe(schema => {
        if (
          !schema?.field ||
          sourceRelationships !== this.sourceRelationships
        ) {
          return;
        }
        this.relatedColumns = {
          ...this.relatedColumns,
          [relationshipName]: schema.field,
        };
      });
  }

  toggleField(fieldName: string, checked: boolean): void {
    if (checked) {
      this.selectedFields.add(fieldName);
    } else {
      this.selectedFields.delete(fieldName);
    }
    this.generateEndpointFromSource();
  }

  selectAllFields(): void {
    this.sourceFields.forEach(field => this.selectedFields.add(field.name));
    this.generateEndpointFromSource();
  }

  clearAllFields(): void {
    this.selectedFields.clear();
    this.generateEndpointFromSource();
  }

  addFilter(): void {
    const field =
      this.sourceFields.find(item => item.name === 'name') ??
      this.sourceFields.find(
        item => !this.isPrimaryKey(item) && (item.type ?? '').includes('string')
      ) ??
      this.sourceFields.find(item => !this.isPrimaryKey(item)) ??
      this.sourceFields[0];
    if (!field) {
      this.toast('Choose a table before adding filters.');
      return;
    }

    this.filterRules = [
      ...this.filterRules,
      { field: field.name, operator: '=', value: '' },
    ];
    this.endpointForm.markAsDirty();
    this.markPreviewStale();
  }

  removeFilter(index: number): void {
    this.filterRules = this.filterRules.filter(
      (_, itemIndex) => itemIndex !== index
    );
    this.generateEndpointFromSource();
  }

  updateFilter(
    index: number,
    key: keyof FilterRule,
    value: string | FilterOperator
  ): void {
    const filter = this.filterRules[index];
    if (!filter) {
      return;
    }

    (filter as FilterRule)[key] = value as never;

    // When the field changes, its valid operator set may change too (e.g.
    // numeric -> text drops ">", "<"). Reset to "=" if the current operator
    // is no longer offered so the Match dropdown never renders blank.
    if (key === 'field') {
      const allowed = this.filterOperatorOptions(filter.field);
      if (!allowed.some(option => option.value === filter.operator)) {
        filter.operator = '=';
      }
    }

    this.generateEndpointFromSource();
  }

  trackByFilterIndex(index: number): number {
    return index;
  }

  // The editor binds getters that build arrays; without trackBy every pass
  // recreates the Material rows and their animations never settle.
  trackByName(_index: number, item: { name: string }): string {
    return item.name;
  }

  trackById(_index: number, item: { id: number | string }): number | string {
    return item.id;
  }

  trackByOptionValue(_index: number, option: { value: unknown }): unknown {
    return option.value;
  }

  trackByValue(_index: number, value: string): string {
    return value;
  }

  filterOperatorOptions(fieldName: string): FilterOperatorOption[] {
    const field = this.sourceFields.find(item => item.name === fieldName);
    const type = this.fieldType(field);
    if (
      this.isNumericField(field) ||
      isNumeric(this.typeText(fieldName)) ||
      ['date', 'datetime', 'timestamp'].some(item => type.includes(item))
    ) {
      return this.comparableOperators;
    }

    return this.textOperators;
  }

  generateEndpointFromSource(byUser = true): void {
    if (byUser) this.endpointForm.markAsDirty();
    const service = this.sourceForm.value.service;
    const table = this.sourceForm.value.table;
    const includeId = !!this.sourceForm.value.includeId;
    const fields = this.selectedFieldNames;
    if (!service || !table || fields.length === 0) {
      return;
    }

    const stepId = this.safeStepId(table);
    const label = includeId
      ? `Get ${this.titleFromName(table)}`
      : `List ${this.titleFromName(table)}`;
    const path = includeId ? `/${table}/{id}` : `/${table}`;
    const resource = includeId
      ? `_table/${table}/{path.id}`
      : `_table/${table}`;
    const filter = buildFilter(this.filterRules, name => this.typeText(name));
    const params: Record<string, string> = { fields: fields.join(',') };
    if (this.selectedRelationships.size) {
      params['related'] = Array.from(this.selectedRelationships).join(',');
      for (const name of this.selectedRelationships) {
        const chosen = this.relatedFields[name];
        // The server reads it under this name; in an address it is a dot.
        if (chosen) params[relatedKey(name)] = chosen.join(',');
      }
    }
    if (filter) {
      params['filter'] = filter;
    }
    const sortField = this.sourceForm.value.sortField;
    if (sortField) {
      params['order'] =
        `${sortField} ${this.sourceForm.value.sortDirection ?? 'ASC'}`;
    }
    const limit = Number(this.sourceForm.value.limit);
    if (!includeId && limit > 0) {
      params['limit'] = String(limit);
    }
    const outputKey = this.resolveOutputKey(table);
    const description = `Returns selected fields from ${service}.${table}.`;

    // Output rename map for the selected fields/relationships only. Emitted on
    // the step; the backend applies it as a key-remap on the fetched rows.
    const aliases: Record<string, string> = {};
    for (const name of [
      ...this.selectedFieldNames,
      ...this.selectedRelationships,
    ]) {
      const alias = this.fieldAliases[name];
      if (alias && alias !== name) {
        aliases[name] = alias;
      }
    }

    const step: Record<string, unknown> = {
      id: stepId,
      type: 'service_request',
      service,
      method: 'GET',
      resource,
      params,
    };
    if (Object.keys(aliases).length) {
      step['aliases'] = aliases;
    }

    // The execution plan + response mapping are the functional contract — they
    // must always track the current source/fields/filters. The identity fields
    // (path/label/description) are user-facing and are only refreshed while the
    // user hasn't customized them (still empty or still equal to our last
    // auto-generated value).
    const current = this.endpointForm.value;
    const patch: Record<string, unknown> = {
      // Of an API that is made with it, the number comes later.
      apiId: this.selectedApiId ?? (this.draft ? 0 : null),
      method: 'GET',
      executionPlan: JSON.stringify(
        {
          steps: [step],
        },
        null,
        2
      ),
      responseMapping: JSON.stringify(
        {
          [outputKey]: includeId
            ? `{steps.${stepId}}`
            : `{steps.${stepId}.resource}`,
        },
        null,
        2
      ),
    };

    if (!current.path || current.path === this.lastGeneratedPath) {
      patch['path'] = path;
      this.lastGeneratedPath = path;
    }
    if (!current.label || current.label === this.lastGeneratedLabel) {
      patch['label'] = label;
      this.lastGeneratedLabel = label;
    }
    if (
      !current.description ||
      current.description === this.lastGeneratedDescription
    ) {
      patch['description'] = description;
      this.lastGeneratedDescription = description;
    }

    this.endpointForm.patchValue(patch);
    this.testForm.patchValue({
      pathParams: includeId ? '{\n  "id": 1\n}' : '{}',
      query: '{}',
    });
    this.markPreviewStale();
  }

  runPreview(): void {
    let executionPlan: unknown;
    let responseMapping: unknown;
    try {
      executionPlan = JSON.parse(this.endpointForm.value.executionPlan ?? '{}');
      responseMapping = JSON.parse(
        this.endpointForm.value.responseMapping ?? '{}'
      );
    } catch {
      this.toast('Fix the JSON under Advanced JSON, then run the preview.');
      return;
    }

    this.previewing = true;
    this.previewedCall = this.call;
    this.http
      .post(
        `${BASE_URL}/api_builder/test`,
        JSON.stringify({
          endpoint: this.mapper.toEndpointPayload({
            apiId: this.selectedApiId ?? 0,
            method: this.endpointForm.value.method ?? 'GET',
            path: this.endpointForm.value.path ?? '',
            label: this.endpointForm.value.label ?? '',
            isActive: true,
            requestSchema: this.buildRequestSchema(
              !!this.sourceForm.value.includeId
            ),
            responseSchema: this.buildResponseSchema(
              this.resolveOutputKey(this.sourceForm.value.table ?? ''),
              !!this.sourceForm.value.includeId
            ),
            executionPlan,
            responseMapping,
          }),
          // Backend reads snake_case and defaults dry_run=true (which only echoes
          // the plan); send dry_run:false so the preview actually runs the query.
          path_params: this.sourceForm.value.includeId ? { id: 1 } : {},
          query: {},
          dry_run: false,
          trace: true,
        }),
        { context: toastOff(), headers: AS_IS }
      )
      .pipe(finalize(() => (this.previewing = false)))
      .subscribe({
        next: (result: any) => {
          this.previewTrace = result?.trace ?? [];
          this.previewResult = JSON.stringify(
            result?.result ?? result,
            null,
            2
          );
          this.markPreviewStale();
        },
        error: error => {
          const raw = normalizeError(error).raw as any;
          this.previewTrace = raw?.trace ?? [];
          this.previewResult = JSON.stringify(raw?.error ?? raw, null, 2);
          this.markPreviewStale();
        },
      });
  }

  /** What the shown result was made from. */
  private previewedCall = '';

  private get call(): string {
    const { executionPlan, responseMapping } = this.endpointForm.value;
    return `${executionPlan}${responseMapping}`;
  }

  markPreviewStale(): void {
    this.previewStale =
      !!this.previewResult && this.call !== this.previewedCall;
  }

  openApiDocs(): void {
    if (!this.selectedApiId) {
      this.toast('Save the API first so docs can be generated for it.');
      return;
    }

    const selectedApi = this.apis.find(api => api.id === this.selectedApiId);
    const basePath =
      selectedApi?.basePath ??
      selectedApi?.base_path ??
      this.apiForm.value.basePath ??
      '';
    const serviceName = basePath.replace(/^\/+|\/+$/g, '');
    if (!serviceName) {
      this.toast('API URL is empty. Set API URL and save before opening docs.');
      return;
    }

    void this.router.navigate([
      '/',
      ROUTES.API_CONNECTIONS,
      ROUTES.API_DOCS,
      serviceName,
    ]);
  }

  /** A path from the name, until someone writes their own. */
  suggestBasePath(): void {
    const path = this.apiForm.controls.basePath;
    if (!this.selectedApiId && path.pristine) {
      path.setValue(
        (this.apiForm.value.label ?? '')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '')
      );
    }
  }

  saveApi(successMessage = 'API saved', previousStatus?: string): void {
    if (this.saving) return;
    if (this.apiForm.invalid) {
      this.apiForm.markAllAsTouched();
      this.apiDetailsOpen = true;
      return;
    }

    const payload = this.apiPayload();
    const request: any = this.selectedApiId
      ? this.http.put<ApiDefinition>(
          `${BASE_URL}/api_builder/apis/${this.selectedApiId}`,
          payload,
          { context: toastOff() }
        )
      : this.http.post<GenericListResponse<ApiDefinition>>(
          `${BASE_URL}/api_builder/apis`,
          {
            resource: [payload],
          },
          { context: toastOff() }
        );

    this.saving = true;
    request.pipe(finalize(() => (this.saving = false))).subscribe({
      next: (response: GenericListResponse<ApiDefinition> | ApiDefinition) => {
        const saved =
          'resource' in response ? response.resource?.[0] : response;
        if (!saved) {
          this.toast('API save did not return a definition.');
          return;
        }

        const api = { ...payload, ...saved } as ApiDefinition;
        this.toast(this.creating ? 'API created' : successMessage, 'success');
        if (this.creating) {
          this.apiForm.markAsPristine();
          void this.router.navigate([this.builderPath, api.id]);
          return;
        }
        this.apis = [
          api,
          ...this.apis.filter(existing => existing.id !== api.id),
        ];
        this.closeDetails();
        if (previousStatus === undefined) this.focus('.edit-details');
      },
      error: (error: any) => {
        if (previousStatus !== undefined) {
          this.apiForm.patchValue({ status: previousStatus });
          this.focus('.api-status');
        }
        this.fail('Could not save the API.', error);
      },
    });
  }

  private apiPayload() {
    return this.withoutEmptyOptionalFields(
      this.mapper.toApiPayload({
        name:
          this.apiForm.value.name ||
          this.safeStepId(
            this.apiForm.value.basePath ||
              this.apiForm.value.label ||
              'custom_api'
          ),
        basePath: this.apiForm.value.basePath ?? '',
        // The server needs a label; the path is what the form insists on.
        label: this.apiForm.value.label || this.apiForm.value.basePath || '',
        description: this.apiForm.value.description ?? '',
        status: this.apiForm.value.status ?? 'draft',
      })
    );
  }

  updateApiStatus(status: 'draft' | 'published'): void {
    if (!this.selectedApiId || this.saving) {
      return;
    }
    const previous = this.apiForm.value.status ?? 'draft';
    this.apiForm.patchValue({ status });
    this.focus('.api-status');
    this.saveApi(
      status === 'published' ? 'API published' : 'API moved to draft',
      previous
    );
  }

  saveEndpoint(createAnother = false): void {
    if (this.saving) return;
    if (!this.selectedApiId && !this.draft) {
      this.toast('Save the API first, then create endpoints inside it.');
      return;
    }
    const newApi = !!this.draft && !this.selectedDraftApi;
    if (newApi && this.apiForm.invalid) {
      this.apiForm.markAllAsTouched();
      setTimeout(() => focusFirstInvalid(this.host.nativeElement));
      return;
    }
    if (this.draft && !this.canGenerateFromSource && !this.endpointForm.dirty) {
      return;
    }

    if (this.endpointForm.invalid) {
      this.endpointForm.markAllAsTouched();
      this.jsonOpen ||= this.hasJsonErrors;
      // "Save and add another" does not submit the form.
      setTimeout(() => focusFirstInvalid(this.host.nativeElement));
      this.toast(
        this.hasJsonErrors
          ? 'Fix the JSON under Advanced JSON, then save.'
          : 'Choose a table or enter a path, then save.'
      );
      return;
    }

    let executionPlan: unknown;
    let responseMapping: unknown;
    try {
      executionPlan = JSON.parse(this.endpointForm.value.executionPlan ?? '{}');
      responseMapping = JSON.parse(
        this.endpointForm.value.responseMapping ?? '{}'
      );
    } catch {
      this.toast('Execution plan and response mapping must be valid JSON.');
      return;
    }
    if (this.draft && !this.selectedApiId) {
      this.withApi(id => {
        this.selectedApiId = id;
        this.endpointForm.patchValue({ apiId: id });
        this.saveEndpoint(createAnother);
      });
      return;
    }

    const payload = this.withoutEmptyOptionalFields(
      this.mapper.toEndpointPayload({
        apiId: this.endpointForm.value.apiId,
        method: this.endpointForm.value.method ?? 'GET',
        path: this.endpointForm.value.path ?? '',
        label: this.endpointForm.value.label ?? '',
        description: this.endpointForm.value.description ?? '',
        isActive: true,
        requestSchema: this.buildRequestSchema(
          !!this.sourceForm.value.includeId
        ),
        responseSchema: this.buildResponseSchema(
          this.resolveOutputKey(this.sourceForm.value.table ?? ''),
          !!this.sourceForm.value.includeId
        ),
        executionPlan,
        responseMapping,
      })
    );

    const normalizedPath = String((payload as any).path ?? '').trim();
    const normalizedMethod = String(
      (payload as any).method ?? 'GET'
    ).toUpperCase();
    const duplicate = this.endpoints.find(endpoint => {
      const endpointId = endpoint.id;
      if (this.selectedEndpointId && endpointId === this.selectedEndpointId) {
        return false;
      }

      const endpointApiId = endpoint.apiId ?? endpoint.api_id;
      const endpointPath = String(endpoint.path ?? '').trim();
      const endpointMethod = String(endpoint.method ?? '').toUpperCase();
      return (
        endpointApiId === (payload as any).api_id &&
        endpointPath === normalizedPath &&
        endpointMethod === normalizedMethod
      );
    });

    let targetEndpointId = this.selectedEndpointId;
    if (duplicate) {
      this.toast(
        `Endpoint ${normalizedMethod} ${normalizedPath} already exists in this API (id ${duplicate.id}). Saving as update.`
      );
      this.selectEndpoint(duplicate.id);
      targetEndpointId = duplicate.id;
    }

    const request: any = targetEndpointId
      ? this.http.put<EndpointDefinition>(
          `${BASE_URL}/api_builder/endpoints/${targetEndpointId}`,
          JSON.stringify(payload),
          { context: toastOff().set(VERBATIM_KEYS, true), headers: AS_IS }
        )
      : this.http.post<GenericListResponse<EndpointDefinition>>(
          `${BASE_URL}/api_builder/endpoints`,
          JSON.stringify({ resource: [payload] }),
          { context: toastOff().set(VERBATIM_KEYS, true), headers: AS_IS }
        );

    this.saving = true;
    request.pipe(finalize(() => (this.saving = false))).subscribe({
      next: (
        response: GenericListResponse<EndpointDefinition> | EndpointDefinition
      ) => {
        const saved =
          'resource' in response ? response.resource?.[0] : response;
        if (!saved) {
          this.toast('Endpoint save did not return a definition.');
          return;
        }

        const endpoint = { ...payload, ...saved } as EndpointDefinition;
        this.toast('Endpoint saved', 'success');
        if (this.draft) {
          this.leaveDraft(endpoint.id);
          return;
        }
        this.endpoints = [
          endpoint,
          ...this.endpoints.filter(existing => existing.id !== endpoint.id),
        ];
        this.rebuildEndpointCounts();

        if (createAnother) {
          this.addEndpoint();
          return;
        }

        this.selectEndpoint(endpoint.id);
        this.focus('.endpoint-open[aria-expanded="true"]');
      },
      error: (error: any) => {
        // The API is there; the next try adds to it, or to another one.
        if (this.draft) this.selectedApiId = null;
        this.fail('Could not save the endpoint.', error);
      },
    });
  }

  /** The API that the endpoint goes into: the chosen one, or a new one. */
  private withApi(then: (id: number) => void): void {
    if (this.selectedDraftApi) {
      then(this.selectedDraftApi);
      return;
    }
    const payload = this.apiPayload();
    this.saving = true;
    this.http
      .post<GenericListResponse<ApiDefinition>>(
        `${BASE_URL}/api_builder/apis`,
        { resource: [payload] },
        { context: toastOff() }
      )
      .pipe(finalize(() => (this.saving = false)))
      .subscribe({
        next: ({ resource }) => {
          const saved = resource?.[0];
          if (!saved) {
            this.toast('API save did not return a definition.');
            return;
          }
          const api = { ...payload, ...saved } as ApiDefinition;
          this.apis = [api, ...this.apis];
          this.draftApis = [api, ...this.draftApis];
          this.selectedDraftApi = api.id;
          // After this request has ended, so that the next one may begin.
          setTimeout(() => then(api.id));
        },
        error: error => this.fail('Could not save the API.', error),
      });
  }

  /** On the page of the API, with the new endpoint open. */
  private leaveDraft(opened: number): void {
    this.apiForm.markAsPristine();
    this.endpointSaved();
    void this.router.navigate([this.builderPath, this.selectedApiId], {
      replaceUrl: true,
      state: { opened },
    });
  }

  testEndpoint(): void {
    if (this.testForm.invalid || this.saving) {
      return;
    }

    let pathParams: unknown;
    let query: unknown;
    try {
      pathParams = JSON.parse(this.testForm.value.pathParams ?? '{}');
      query = JSON.parse(this.testForm.value.query ?? '{}');
    } catch {
      this.toast('Path params and query must be valid JSON.');
      return;
    }

    this.saving = true;
    this.http
      .post(
        `${BASE_URL}/api_builder/test`,
        {
          endpoint_id: this.testForm.value.endpointId,
          path_params: pathParams,
          query,
          dry_run: false,
        },
        // toast-off: failures render in the test console, not a toast.
        { context: toastOff() }
      )
      .pipe(finalize(() => (this.saving = false)))
      .subscribe({
        next: result => (this.testResult = JSON.stringify(result, null, 2)),
        error: error => {
          const e = normalizeError(error);
          this.testResult = JSON.stringify(e.raw ?? e, null, 2);
        },
      });
  }

  /** The API this page's address names. */
  private openApi(id: number): void {
    if (!this.apis.some(api => api.id === id)) {
      this.toast('This API does not exist.');
      this.backToList();
      return;
    }
    this.selectedApiId = id;
    this.closeDetails();
    this.endpointForm.patchValue({ apiId: id });
  }

  /** Puts the saved values back, under the name they were saved with. */
  closeDetails(): void {
    this.apiDetailsOpen = false;
    const api = this.apis.find(item => item.id === this.selectedApiId);
    if (!api) return;
    this.apiForm.reset({
      name: api.name,
      basePath: api.basePath ?? api.base_path ?? '',
      label: api.label ?? '',
      description: api.description ?? '',
      status: api.status ?? 'draft',
    });
    this.snackbar.setPageLabel(this.router.url, api.label || api.name);
  }

  cancelDetails(): void {
    this.closeDetails();
    this.focus('.edit-details');
  }

  openCreate(): void {
    void this.router.navigate([this.builderPath, ROUTES.CREATE]);
  }

  private backToList(): void {
    void this.router.navigateByUrl(this.builderPath);
  }

  selectEndpoint(id: number): void {
    this.selectedEndpointId = id;
    this.addingEndpoint = false;
    // A saved endpoint's path/label/description are user content — clear the
    // generated-value trackers so later regeneration treats them as customized
    // and never overwrites them.
    this.lastGeneratedPath = '';
    this.lastGeneratedLabel = '';
    this.lastGeneratedDescription = '';
    const endpoint = this.endpoints.find(item => item.id === id);
    if (endpoint) {
      try {
        this.endpointForm.patchValue({
          apiId: endpoint.apiId ?? endpoint.api_id ?? this.selectedApiId,
          method: endpoint.method,
          path: endpoint.path,
          label: endpoint.label ?? '',
          description: endpoint.description ?? '',
          executionPlan: JSON.stringify(
            endpoint.executionPlan ?? endpoint.execution_plan ?? {},
            null,
            2
          ),
          responseMapping: JSON.stringify(
            endpoint.responseMapping ?? endpoint.response_mapping ?? {},
            null,
            2
          ),
        });

        const execution = (endpoint.executionPlan ??
          endpoint.execution_plan) as { steps?: any[] } | undefined;
        const step = Array.isArray(execution?.steps)
          ? execution?.steps?.[0]
          : null;
        const resource = String(step?.resource ?? '');
        const service = String(step?.service ?? '');
        const tableMatch = resource.match(
          /^_table\/([^/{]+)(?:\/\{path\.id\})?$/
        );
        const table = tableMatch?.[1] ?? '';
        const includeId = resource.endsWith('/{path.id}');
        const params = (step?.params ?? {}) as Record<string, unknown>;
        const fields = String(params['fields'] ?? '')
          .split(',')
          .map(item => item.trim())
          .filter(Boolean);
        const related = String(params['related'] ?? '')
          .split(',')
          .map(item => item.trim())
          .filter(Boolean);
        const order = String(params['order'] ?? '');
        const [sortField = '', rawDirection = 'ASC'] = order.split(/\s+/, 2);
        const sortDirection =
          (rawDirection || 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
        const limit = Number(params['limit'] ?? 25);

        const aliases = (step?.aliases ?? {}) as Record<string, unknown>;

        // Restore the output wrapper shape from the saved response mapping's
        // top-level key so reopening the endpoint doesn't silently switch it.
        const respMap = (endpoint.responseMapping ??
          endpoint.response_mapping ??
          {}) as Record<string, unknown>;
        const outKey = Object.keys(respMap)[0] ?? 'resource';
        const outputShape: OutputShape =
          outKey === 'data'
            ? 'data'
            : outKey === this.safeStepId(table)
              ? 'table'
              : 'resource';

        if (service && table) {
          this.pendingSelectedFieldNames = fields.length ? fields : null;
          this.clearRelated();
          this.selectedRelationships = new Set(related);
          for (const name of related) {
            const chosen = String(params[relatedKey(name)] ?? '');
            if (chosen) this.relatedFields[name] = chosen.split(',');
          }
          this.fieldAliases = Object.fromEntries(
            Object.entries(aliases)
              .filter(([, v]) => typeof v === 'string' && v)
              .map(([k, v]) => [k, String(v)])
          );
          this.sourceForm.patchValue({
            service,
            table,
            includeId,
            sortField,
            sortDirection,
            limit: Number.isFinite(limit) && limit > 0 ? limit : 25,
            outputShape,
          });
          this.sourceServiceSearch = this.serviceDisplay(service);
          this.sourceTableSearch = this.tableDisplay(table);
          this.filterRules = parseFilter(String(params['filter'] ?? ''));
          this.sourceProblem = '';
          // Re-introspect the saved endpoint's source so the Fields and
          // Relationships sections render with the saved selections checked.
          // (pendingSelectedFieldNames + selectedRelationships were set above.)
          this.mayRead(service, () => {
            this.loadFields(table);
            this.populateSourceTablesQuietly(service);
          });
        }
      } catch (error: any) {
        console.error('Failed to load endpoint into builder', {
          endpointId: id,
          error,
          endpoint,
        });
        this.toast(
          `Could not load endpoint ${id} into the builder. ${error?.message ?? ''}`
        );
        this.newEndpoint();
        return;
      }
    }
    this.testForm.patchValue({ endpointId: id });
    this.endpointSaved();
  }

  private rebuildEndpointCounts(): void {
    const counts = new Map<number, number>();
    for (const endpoint of this.endpoints) {
      const apiId = endpoint.apiId ?? endpoint.api_id;
      if (typeof apiId === 'number') {
        counts.set(apiId, (counts.get(apiId) ?? 0) + 1);
      }
    }
    this.endpointCounts = counts;
  }

  newEndpoint(): void {
    if (!this.selectedApiId) {
      this.toast('Save the API first, then add endpoints to it.');
      return;
    }

    this.resetEndpointEditor();
  }

  // Accordion controls for the endpoint list. Adding opens a blank editor panel
  // (the "new endpoint" draft); toggling an existing row loads it for editing or
  // collapses it if it is already open.
  addEndpoint(): void {
    if (!this.selectedApiId) {
      this.toast('Save the API first, then add endpoints to it.');
      return;
    }
    this.resetEndpointEditor();
    this.addingEndpoint = true;
    this.focus('.endpoint-source');
  }

  cancelAddEndpoint(): void {
    this.addingEndpoint = false;
    this.resetEndpointEditor();
    this.focus('.add-endpoint');
  }

  toggleEndpoint(endpoint: EndpointDefinition): void {
    if (this.selectedEndpointId === endpoint.id && !this.addingEndpoint) {
      this.selectedEndpointId = null;
      return;
    }
    this.addingEndpoint = false;
    this.selectEndpoint(endpoint.id);
  }

  // Clears the endpoint editor to a blank slate. Called when starting a brand
  // new API (before any API id exists) and when adding another endpoint, so a
  // fresh editor never shows leftover sample/inspector data.
  private resetEndpointEditor(): void {
    this.selectedEndpointId = null;
    this.pendingSelectedFieldNames = null;
    this.endpointForm.reset({
      apiId: this.selectedApiId,
      method: 'GET',
      path: '',
      label: '',
      description: '',
      executionPlan: '{}',
      responseMapping: '{}',
    });
    this.testForm.patchValue({ endpointId: null });
    this.testResult = '';
    this.previewResult = '';
    this.previewTrace = [];
    this.previewStale = false;

    this.selectedFields.clear();
    this.clearRelated();
    this.fieldAliases = {};
    this.filterRules = [];
    this.sourceTables = [];
    this.sourceFields = [];
    this.sourceRelationships = [];
    this.sourceServiceSearch = '';
    this.sourceTableSearch = '';
    this.lastGeneratedPath = '';
    this.lastGeneratedLabel = '';
    this.lastGeneratedDescription = '';
    this.sourceForm.patchValue({
      service: '',
      table: '',
      includeId: false,
      sortField: '',
      sortDirection: 'ASC',
      limit: 25,
      outputShape: 'resource',
    });
    this.endpointSaved();
  }

  duplicateSelectedEndpoint(): void {
    const selected = this.endpoints.find(
      endpoint => endpoint.id === this.selectedEndpointId
    );

    if (!selected || !this.selectedApiId) {
      this.toast('Select an endpoint to duplicate.');
      return;
    }

    this.selectEndpoint(selected.id);

    const sourcePath = String(selected.path ?? '').trim();
    const duplicatePath = sourcePath
      ? sourcePath.endsWith('-copy')
        ? sourcePath
        : `${sourcePath}-copy`
      : '/new-endpoint';

    const sourceLabel = String(selected.label ?? '').trim();
    const duplicateLabel = sourceLabel
      ? sourceLabel.endsWith(' (copy)')
        ? sourceLabel
        : `${sourceLabel} (copy)`
      : 'Copied endpoint';

    this.selectedEndpointId = null;
    this.addingEndpoint = true;
    this.endpointForm.patchValue({
      apiId: this.selectedApiId,
      path: duplicatePath,
      label: duplicateLabel,
    });
    this.endpointForm.markAsDirty();
    this.testForm.patchValue({ endpointId: null });
    this.toast('Copied. Save to create it.', 'success');
  }

  deleteEndpoint(id: number, event?: Event): void {
    event?.stopPropagation();
    const endpoint = this.endpoints.find(item => item.id === id);
    const label = endpoint
      ? `${endpoint.method} ${endpoint.path}`
      : `endpoint ${id}`;
    this.confirmDelete(label, 'This cannot be undone.', () =>
      this.removeEndpoint(id)
    );
  }

  private confirmDelete(item: string, message: string, then: () => void): void {
    this.dialog
      .open(DfConfirmDialogComponent, {
        data: { title: 'confirmDeleteItem', message, item, confirm: 'delete' },
      })
      .afterClosed()
      .subscribe(yes => {
        if (yes) {
          then();
        }
      });
  }

  private removeEndpoint(id: number): void {
    this.saving = true;
    this.http
      .delete(`${BASE_URL}/api_builder/endpoints/${id}`, {
        context: toastOff(),
      })
      .pipe(finalize(() => (this.saving = false)))
      .subscribe({
        next: () => {
          this.endpoints = this.endpoints.filter(item => item.id !== id);
          this.rebuildEndpointCounts();
          this.toast('Endpoint deleted', 'success');
          if (this.selectedEndpointId === id) {
            this.newEndpoint();
          }
          this.focus('.add-endpoint');
        },
        error: (error: any) =>
          this.fail('Could not delete the endpoint.', error),
      });
  }

  deleteApi(id: number, event?: Event): void {
    event?.stopPropagation();
    const api = this.apis.find(item => item.id === id);
    const label = api ? api.label || api.name : `API ${id}`;
    this.confirmDelete(
      label,
      'Its endpoints are deleted too. This cannot be undone.',
      () => this.removeApi(id)
    );
  }

  private removeApi(id: number): void {
    this.loading = true;
    this.http
      .delete(`${BASE_URL}/api_builder/apis/${id}`, {
        context: toastOff(),
      })
      .pipe(finalize(() => (this.loading = false)))
      .subscribe({
        next: () => {
          this.apis = this.apis.filter(item => item.id !== id);
          this.endpoints = this.endpoints.filter(
            endpoint => (endpoint.apiId ?? endpoint.api_id) !== id
          );
          this.rebuildEndpointCounts();
          this.toast('API deleted', 'success');
          if (this.selectedApiId === id) {
            this.apiForm.markAsPristine();
            this.endpointSaved();
            this.backToList();
          }
        },
        error: (error: any) => this.fail('Could not delete the API.', error),
      });
  }

  private validateJsonEditors(): void {
    this.applyJsonControlValidation(
      this.endpointForm.controls.executionPlan,
      'Execution plan'
    );
    this.applyJsonControlValidation(
      this.endpointForm.controls.responseMapping,
      'Response mapping'
    );
  }

  private applyJsonControlValidation(
    control: {
      value: string | null;
      errors: Record<string, any> | null;
      setErrors: (errors: Record<string, any> | null) => void;
    },
    label: string
  ): void {
    const value = control.value ?? '';
    const nextErrors: Record<string, any> = {
      ...(control.errors ?? {}),
    };
    delete nextErrors['jsonInvalid'];

    if (!value.trim()) {
      nextErrors['required'] = true;
    } else {
      delete nextErrors['required'];
      try {
        const parsed = JSON.parse(value);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          nextErrors['jsonInvalid'] = `${label} must be a JSON object`;
        }
      } catch (error: any) {
        nextErrors['jsonInvalid'] =
          `${label} JSON is invalid: ${error?.message ?? 'Parse error.'}`;
      }
    }

    control.setErrors(Object.keys(nextErrors).length ? nextErrors : null);
  }

  private jsonValidationError(
    errors: Record<string, any> | null | undefined
  ): string {
    if (!errors) {
      return '';
    }
    if (typeof errors['jsonInvalid'] === 'string') {
      return errors['jsonInvalid'];
    }
    if (errors['required']) {
      return 'Enter the JSON';
    }
    return '';
  }

  private withoutEmptyOptionalFields<T extends Record<string, unknown>>(
    payload: T
  ): T {
    return Object.fromEntries(
      Object.entries(payload).filter(
        ([key, value]) =>
          !['label', 'description'].includes(key) || value !== ''
      )
    ) as T;
  }

  private tablesFromOpenApi(paths: string[]): SourceTable[] {
    const tableNames = new Set<string>();
    paths.forEach(path => {
      const tableMatch = path.match(/^\/_table\/([^/{]+)$/);
      if (tableMatch?.[1]) {
        tableNames.add(tableMatch[1]);
        return;
      }

      const resourceMatch = path.match(/^\/([^/{]+)(?:\/\{[^}]+\})?$/);
      if (resourceMatch?.[1] && !resourceMatch[1].startsWith('_')) {
        tableNames.add(resourceMatch[1]);
      }
    });

    return Array.from(tableNames)
      .sort((a, b) => a.localeCompare(b))
      .map(name => ({ name, source: 'openapi' }));
  }

  private loadFieldsFromOpenApi(tableName: string): void {
    const serviceName = this.sourceForm.value.service;
    if (!serviceName) {
      this.toast('Could not load table fields.');
      return;
    }

    this.http
      .get<OpenApiDocument>(`${BASE_URL}/api_docs/${serviceName}`, {
        params: { expand_schema: true },
        // Silent by design: part of the introspection fallback chain.
        context: silent(),
      })
      .subscribe({
        next: document => {
          const fields = this.fieldsFromOpenApi(document, tableName);
          if (!fields.length) {
            this.toast('No field schema found in API spec for this resource.');
            return;
          }

          this.sourceFields = fields;
          this.sourceRelationships = [];
          if (this.pendingSelectedFieldNames?.length) {
            const allowed = new Set(this.pendingSelectedFieldNames);
            this.sourceFields.forEach(field => {
              if (allowed.has(field.name)) {
                this.selectedFields.add(field.name);
              }
            });
            this.pendingSelectedFieldNames = null;
          } else {
            this.sourceFields.forEach(field =>
              this.selectedFields.add(field.name)
            );
          }
          this.generateEndpointFromSource(false);
        },
        error: () => this.toast('Could not load table fields.'),
      });
  }

  private fieldsFromOpenApi(
    document: OpenApiDocument,
    resourceName: string
  ): SourceField[] {
    const paths = document.paths ?? {};
    const candidatePaths = [
      `/_table/${resourceName}`,
      `/${resourceName}`,
      `/${resourceName}/{id}`,
    ];

    for (const path of candidatePaths) {
      const pathItem = paths[path] as Record<string, any> | undefined;
      const getOperation = pathItem?.['get'];
      const schema =
        getOperation?.responses?.['200']?.content?.['application/json']?.schema;
      const rowSchema = this.resolveRowSchema(schema);
      const properties = rowSchema?.properties as
        | Record<string, any>
        | undefined;
      if (!properties) {
        continue;
      }

      return Object.entries(properties).map(([name, propertySchema]) => ({
        name,
        label: this.titleFromName(name),
        type: this.sourceFieldTypeFromOpenApi(
          propertySchema as Record<string, unknown>
        ),
        openapi: propertySchema as Record<string, unknown>,
      }));
    }

    return [];
  }

  private resolveRowSchema(schema: any): any {
    if (!schema || typeof schema !== 'object') {
      return null;
    }

    if (schema.type === 'object' && schema.properties) {
      const values = Object.values(schema.properties as Record<string, any>);
      const arrayProperty = values.find(
        value => value?.type === 'array' && value?.items
      );
      return arrayProperty?.items ?? schema;
    }

    if (schema.type === 'array' && schema.items) {
      return schema.items;
    }

    return null;
  }

  private sourceFieldTypeFromOpenApi(schema: Record<string, unknown>): string {
    const type = String(schema?.['type'] ?? 'string');
    const format = String(schema?.['format'] ?? '');
    return format ? `${type}:${format}` : type;
  }

  private mapRelatedToRelationships(related?: any[]): SourceRelationship[] {
    if (!Array.isArray(related)) {
      return [];
    }

    return related
      .map((item: any) => ({
        name: String(item?.name ?? item?.field ?? ''),
        label: String(
          item?.label ??
            this.titleFromName(String(item?.name ?? item?.field ?? ''))
        ),
        type: String(item?.type ?? 'relationship'),
        field: String(item?.field ?? ''),
        refTable: String(
          item?.refTable ?? item?.ref_table ?? item?.table ?? ''
        ),
        refField: String(
          item?.refField ??
            item?.ref_field ??
            item?.idField ??
            item?.id_field ??
            ''
        ),
        refServiceId: item?.refServiceId ?? item?.ref_service_id ?? null,
      }))
      .filter(item => !!item.name);
  }

  private typeText(name: string): string {
    const field = this.sourceFields.find(item => item.name === name);
    return `${field?.type ?? ''} ${field?.dbType ?? field?.db_type ?? ''}`;
  }

  private buildRequestSchema(includeId: boolean): Record<string, unknown> {
    if (!includeId) {
      return {};
    }

    const primaryKey =
      this.sourceFields.find(field => this.isPrimaryKey(field)) ??
      this.sourceFields.find(field => field.name === 'id');

    return {
      path: {
        id: {
          ...this.openApiSchemaForField(primaryKey),
          required: true,
          description: primaryKey
            ? `Value for ${primaryKey.label || primaryKey.name}.`
            : 'Record identifier.',
        },
      },
    };
  }

  private buildResponseSchema(
    outputKey: string,
    includeId: boolean
  ): Record<string, unknown> {
    const properties = Object.fromEntries(
      this.selectedFieldNames.map(fieldName => {
        const field = this.sourceFields.find(item => item.name === fieldName);
        return [fieldName, this.openApiSchemaForField(field)];
      })
    );
    for (const name of this.selectedRelationships) {
      properties[name] = this.relatedSchema(name);
    }
    const required = this.sourceFields
      .filter(
        field =>
          this.selectedFields.has(field.name) &&
          !!field.required &&
          !(field.allowNull ?? field.allow_null)
      )
      .map(field => field.name);
    const rowSchema: Record<string, unknown> = {
      type: 'object',
      properties,
      additionalProperties: false,
    };
    if (required.length) {
      rowSchema['required'] = required;
    }

    return {
      type: 'object',
      properties: {
        [outputKey]: includeId
          ? rowSchema
          : {
              type: 'array',
              items: rowSchema,
            },
      },
      additionalProperties: false,
    };
  }

  private relatedSchema(name: string): Record<string, unknown> {
    const columns = (this.relatedColumns[name] ?? []).filter(column =>
      this.isRelatedSelected(name, column.name)
    );
    const type = this.sourceRelationships.find(one => one.name === name)?.type;
    const record = {
      type: 'object',
      properties: Object.fromEntries(
        columns.map(column => [column.name, this.openApiSchemaForField(column)])
      ),
      additionalProperties: !columns.length,
    };
    return this.relationshipContractLabel(type) === 'one'
      ? { ...record, nullable: true }
      : { type: 'array', items: record };
  }

  private openApiSchemaForField(field?: SourceField): Record<string, unknown> {
    if (field?.openapi) {
      return field.openapi;
    }

    const type = this.fieldType(field);
    if (this.isNumericField(field)) {
      return type.includes('int') || type === 'id'
        ? { type: 'integer' }
        : { type: 'number' };
    }
    if (type.includes('bool')) {
      return { type: 'boolean' };
    }
    if (type === 'date') {
      return { type: 'string', format: 'date' };
    }
    if (type.includes('date') || type.includes('time')) {
      return { type: 'string', format: 'date-time' };
    }
    if (type === 'array') {
      return { type: 'array', items: {} };
    }
    if (type === 'object') {
      return { type: 'object', additionalProperties: true };
    }

    const schema: Record<string, unknown> = { type: 'string' };
    if (field?.length) {
      schema['maxLength'] = field.length;
    }
    if (field && (field.allowNull ?? field.allow_null)) {
      schema['nullable'] = true;
    }

    return schema;
  }

  fieldTypeLabel(field: SourceField): string {
    return field.dbType || field.db_type || field.type || '';
  }

  isPrimaryKey(field: SourceField): boolean {
    return !!(field.isPrimaryKey ?? field.is_primary_key);
  }

  isUnique(field: SourceField): boolean {
    return !!(field.isUnique ?? field.is_unique);
  }

  isForeignKey(field: SourceField): boolean {
    return !!(field.isForeignKey ?? field.is_foreign_key);
  }

  private isNumericField(field?: SourceField): boolean {
    const type = this.fieldType(field);
    return ['number', 'integer', 'decimal', 'float', 'double', 'id'].some(
      item => type.includes(item)
    );
  }

  private fieldType(field?: SourceField): string {
    return String(field?.type ?? field?.dbType ?? field?.db_type ?? '')
      .toLowerCase()
      .trim();
  }

  private safeStepId(value: string): string {
    return value.replace(/[^A-Za-z0-9_]+/g, '_');
  }

  // Top-level key the records are wrapped in. "resource" is DreamFactory's
  // standard envelope (and the default); "data" and the table name are options.
  private resolveOutputKey(tableName: string): string {
    switch (this.sourceForm.value.outputShape) {
      case 'table':
        return this.safeStepId(tableName || 'data');
      case 'data':
        return 'data';
      default:
        return 'resource';
    }
  }

  private describeHttpError(error: any): string {
    const e = normalizeError(error);
    // normalizeError hides db-driver internals behind an i18n key, so match
    // the duplicate-endpoint constraint against the raw body instead.
    if (rawErrorBody(e).includes('api_id_method_path_unique')) {
      return 'An endpoint with the same HTTP method and path already exists in this API.';
    }
    // All envelope field messages, not just resource[0]; e.message may be a
    // translation key, so run it through transloco before display.
    const message = e.fields.length
      ? e.fields.map(field => field.message).join(' ')
      : e.message;
    return this.transloco
      .translate(String(message))
      .replace(/\s+/g, ' ')
      .replace(/&quot;/g, '"')
      .trim();
  }

  // Interpolated inside several *ngFor rows (tables/fields/relationships), so
  // memoize per name; growth is bounded by distinct schema names seen.
  private titleFromNameCache = new Map<string, string>();

  titleFromName(value: string): string {
    let title = this.titleFromNameCache.get(value);
    if (title === undefined) {
      title = value
        .split(/[_-]+/)
        .filter(Boolean)
        .map(part => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
      this.titleFromNameCache.set(value, title);
    }
    return title;
  }

  private fail(what: string, error: unknown): void {
    this.toast(`${what} ${this.describeHttpError(error)}`);
  }

  private toast(message: string, type: 'success' | 'error' = 'error'): void {
    this.snackbar.openSnackBar(message, type);
  }
}

/** Where a step keeps the columns of a related table. */
const relatedKey = (relationship: string): string =>
  `${relationship.replace(/\./g, '_')}_fields`;

/** Element-wise equality; used to keep stable array refs across CD cycles. */
function sameStringArray(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}
