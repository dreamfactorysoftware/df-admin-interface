import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  Component,
  ElementRef,
  Inject,
  OnInit,
  ViewChild,
  inject,
} from '@angular/core';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import {
  ActivatedRoute,
  ParamMap,
  Params,
  Router,
  RouterLink,
} from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import {
  Subscription,
  catchError,
  finalize,
  map,
  of,
  switchMap,
  throwError,
} from 'rxjs';
import { DfAiChatPrereqsComponent } from 'src/app/adf-ai-chat/components/df-ai-chat-prereqs/df-ai-chat-prereqs.component';
import { SemanticAvailabilityService } from 'src/app/adf-semantic-catalog/semantic-availability.service';
import { DfAceEditorComponent } from 'src/app/shared/components/df-ace-editor/df-ace-editor.component';
import { DfAiAllowedRolesComponent } from 'src/app/shared/components/df-ai-allowed-roles/df-ai-allowed-roles.component';
import { DfAiDataServicesComponent } from 'src/app/shared/components/df-ai-data-services/df-ai-data-services.component';
import { DfAiMcpServersComponent } from 'src/app/shared/components/df-ai-mcp-servers/df-ai-mcp-servers.component';
import { DfAiModelPickerComponent } from 'src/app/shared/components/df-ai-model-picker/df-ai-model-picker.component';
import { DfAiTestConnectionComponent } from 'src/app/shared/components/df-ai-test-connection/df-ai-test-connection.component';
import { focusFirstInvalid } from 'src/app/shared/utilities/invalid-fields';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import {
  ArtifactKeyOption,
  DfArtifactCardComponent,
} from 'src/app/shared/components/df-artifact-card/df-artifact-card.component';
import { DfCelebrationDialogComponent } from 'src/app/shared/components/df-celebration-dialog/df-celebration-dialog.component';
import { DfCurlImportDialogComponent } from 'src/app/shared/components/df-curl-import-dialog/df-curl-import-dialog.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { DfDynamicFieldComponent } from 'src/app/shared/components/df-dynamic-field/df-dynamic-field.component';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { DfArrayFieldComponent } from 'src/app/shared/components/df-field-array/df-array-field.component';
import { DfFileGithubComponent } from 'src/app/shared/components/df-file-github/df-file-github.component';
import { DfPaywallModal } from 'src/app/shared/components/df-paywall-modal/df-paywall-modal.component';
import { DfPaywallComponent } from 'src/app/shared/components/df-paywall/df-paywall.component';
import { DfPipelineStripComponent } from 'src/app/shared/components/df-pipeline-strip/df-pipeline-strip.component';
import { DfRoleScopeComponent } from 'src/app/shared/components/df-role-scope/df-role-scope.component';
import { DfScopeMatrixComponent } from 'src/app/shared/components/df-scope-matrix/df-scope-matrix.component';
import { DfScriptEditorComponent } from 'src/app/shared/components/df-script-editor/df-script-editor.component';
import { DfSecurityConfigComponent } from 'src/app/shared/components/df-security-config/df-security-config.component';
import {
  GOLD_SERVICES,
  SILVER_SERVICES,
} from 'src/app/shared/constants/services';
import {
  CACHE_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { HasUnsavedChanges } from 'src/app/shared/guards/unsaved-changes.guard';
import { DfAnalyticsService } from 'src/app/shared/services/df-analytics.service';
import { DfArtifactResolverService } from 'src/app/shared/services/df-artifact-resolver.service';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfCurrentServiceService } from 'src/app/shared/services/df-current-service.service';
import {
  DfScopeService,
  ScopeVerb,
} from 'src/app/shared/services/df-scope.service';
import { DfScriptEnginesService } from 'src/app/shared/services/df-script-engines.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { ROUTES } from 'src/app/shared/types/routes';
import { AceEditorMode } from 'src/app/shared/types/scripts';
import {
  ConfigSchema,
  Service,
  ServiceType,
} from 'src/app/shared/types/service';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { snakeToCamelString } from 'src/app/shared/utilities/case';
import { sentenceCase } from 'src/app/shared/utilities/sentence-case';
import { ParsedCurl } from 'src/app/shared/utilities/curl-parser';
import { toastOff } from 'src/app/shared/utilities/http-contexts';
import {
  SCRIPT_SERVICE_GROUP,
  ScriptingOff,
  isEngineAvailable,
  offeredServiceTypes,
  scriptingOffError,
} from 'src/app/shared/utilities/script-engines';
import { DfServiceHealthPanelComponent } from '../df-service-health-panel/df-service-health-panel.component';
import {
  backendAuthDefaultsToApply,
  backendAuthState,
  missingBackendAuthFields,
  pickBackendAuthFields,
} from './backend-auth-fields';
import { DfApiSummaryComponent } from './df-api-summary.component';
import { DfServiceRoleScopeDialogComponent } from './df-service-role-scope-dialog.component';
import { DfServiceTypePickerComponent } from './df-service-type-picker.component';
import { isRequired, splitFields } from './service-fields';

/** Up to this many types fit a select; more get the searchable picker. */
const SELECT_MAX = 4;

/** The create and edit page of every service type but MCP. */
@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-service-details',
  templateUrl: './df-service-details.component.html',
  styleUrls: ['./df-service-details.component.scss'],
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatButtonToggleModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    TranslocoPipe,
    DfAceEditorComponent,
    DfAiAllowedRolesComponent,
    DfAiChatPrereqsComponent,
    DfAiDataServicesComponent,
    DfAiMcpServersComponent,
    DfAiModelPickerComponent,
    DfAiTestConnectionComponent,
    DfAlertComponent,
    DfApiSummaryComponent,
    DfArrayFieldComponent,
    DfArtifactCardComponent,
    DfDisclosureComponent,
    DfDynamicFieldComponent,
    DfErrorDetailComponent,
    DfFileGithubComponent,
    DfPaywallComponent,
    DfPipelineStripComponent,
    DfRoleScopeComponent,
    DfScopeMatrixComponent,
    DfScriptEditorComponent,
    DfSecurityConfigComponent,
    DfServiceHealthPanelComponent,
    DfServiceTypePickerComponent,
  ],
})
export class DfServiceDetailsComponent implements OnInit, HasUnsavedChanges {
  edit = false;
  isDatabase = false;
  isNetworkService = false;
  isScriptService = false;
  /** A DreamFactory platform API; those are not governed by roles. */
  isPlatformService = false;
  /** Route group ('Database', 'File', ...); selects the connection check. */
  serviceGroup: string | null = null;

  /** The page's own title: "Create connection". */
  readonly createLabel = `nav${this.router.url
    .split('?')[0]
    .replace(/\//g, '.')}.header`;

  serviceTypes: ServiceType[] = [];
  /** For the picker: what can be created, and what the licence lacks. */
  offeredTypes: ServiceType[] = [];
  lockedTypes: ServiceType[] = [];
  usePicker = false;
  choosing = false;
  typeLabel = '';

  readonly steps = ['database', 'connection', 'access'];
  /** The new database API, while its access is being set up. */
  createdId: number | null = null;
  createdName = '';
  private firstApi = false;

  serviceForm: FormGroup;
  serviceData: Service;
  configSchema: ConfigSchema[];
  basicFields: ConfigSchema[] = [];
  advancedFields: ConfigSchema[] = [];
  networkBackendAuthFields: ConfigSchema[] = [];
  /** Config types df-dynamic-field renders; the others stay hidden. */
  readonly simpleTypes: ReadonlySet<string> = new Set([
    'integer',
    'password',
    'string',
    'text',
    'picklist',
    'multi_picklist',
    'boolean',
    'file_certificate',
    'file_certificate_api',
  ]);
  /** The script, or a remote service's OpenAPI definition. */
  content = '';
  serviceDefinitionType = '0';
  /** The same choice for the file editor, which takes a control. */
  readonly definitionFormat = new FormControl(AceEditorMode.JSON);
  /** Where the API will answer, from the name typed so far. */
  apiPath = '';
  availableFileServices: Service[] = [];

  saving = false;
  saveError: AppError | null = null;
  /** An AI chat was submitted without the connection it runs on. */
  connectionMissing = false;
  /** The database did not answer; what was typed is kept. */
  connectionFailed = false;

  advancedOpen = false;
  sampleOpen = false;
  pipelineOpen = false;
  accessOpen = false;

  /** Counts for the closed Access section's header line; the template
   *  translates them, see loadAccessSummary(). */
  accessCounts: { granted: number; total: number } | null = null;
  artifactKeys: ArtifactKeyOption[] = [];
  artifactSampleTable = 'your_table';
  artifactNoTables = false;

  /** Script engines available on this instance (scripted services only);
   *  null until read, or when the list cannot be read. */
  availableEngines: string[] | null = null;
  /** Creating: some scripted service types are not offered because their
   *  engine is turned off. */
  scriptTypesLeftOut = false;
  /** Set when the server refused a save because an engine is turned off. */
  scriptSaveRefused: ScriptingOff | null = null;
  /** Labels of the scripted service types, including those not offered. */
  private scriptTypeLabels: Record<string, string> = {};
  /** Service types of the route, before engines are taken into account. */
  private scriptRouteServiceTypes: ServiceType[] = [];

  readonly semanticAvailable$ = inject(SemanticAvailabilityService).available$;
  readonly semanticCatalogPath = `/${ROUTES.AI}/${ROUTES.AI_SEMANTIC_CATALOG}`;
  private readonly setup = inject(DfSetupService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly scope = inject(DfScopeService);
  private readonly transloco = inject(TranslocoService);
  private readonly scriptEngines = inject(DfScriptEnginesService);

  @ViewChild(DfServiceHealthPanelComponent)
  private healthPanel?: DfServiceHealthPanelComponent;

  constructor(
    private activatedRoute: ActivatedRoute,
    private fb: FormBuilder,
    @Inject(SERVICES_SERVICE_TOKEN) private servicesService: DfBaseCrudService,
    @Inject(CACHE_SERVICE_TOKEN) private cacheService: DfBaseCrudService,
    private router: Router,
    private systemConfigDataService: DfSystemConfigDataService,
    private http: HttpClient,
    public dialog: MatDialog,
    private snackbarService: DfSnackbarService,
    private currentServiceService: DfCurrentServiceService,
    private analyticsService: DfAnalyticsService,
    private artifactResolver: DfArtifactResolverService
  ) {
    this.serviceForm = this.fb.group({
      type: ['', Validators.required],
      name: ['', Validators.required],
      label: [''],
      description: [''],
      isActive: [true],
      // Excel only: the file service that holds the workbooks.
      storageServiceId: [null],
      config: this.fb.group({}),
      service_doc_by_service_id: this.fb.group({
        format: [0],
        content: [''],
      }),
    });
    this.edit = !!this.activatedRoute.snapshot.paramMap.get('id');
  }

  ngOnInit(): void {
    this.serviceForm.controls['name'].valueChanges
      .pipe(untilDestroyed(this))
      .subscribe(name => {
        const path = this.edit ? name : this.formatServiceName(name ?? '');
        this.apiPath = path ? `${BASE_URL}/${path}` : '';
      });
    if (!this.edit) {
      this.serviceForm.controls['type'].valueChanges
        .pipe(untilDestroyed(this))
        .subscribe(type => this.applyType(type));
    }
    this.systemConfigDataService.environment$
      .pipe(
        switchMap(env =>
          this.activatedRoute.data.pipe(map(route => ({ env, route })))
        ),
        untilDestroyed(this)
      )
      .subscribe(({ env, route }) => {
        const groups: string[] = route['groups'] ?? [];
        this.serviceGroup = groups[0] ?? null;
        this.isDatabase = this.serviceGroup === 'Database';
        this.isNetworkService = this.serviceGroup === 'Remote Service';
        this.isScriptService = this.serviceGroup === SCRIPT_SERVICE_GROUP;
        // Set on the platform APIs route and inherited by its children.
        this.isPlatformService =
          route['system'] ||
          this.activatedRoute.snapshot.parent?.data?.['system'] ||
          false;
        this.setTypes(route['serviceTypes'], groups, env.platform?.license);
        this.serviceData = route['data'];
        this.publishTitle();
        if (this.edit) {
          this.loadService();
        } else {
          this.selectDefaultType();
          this.followAddress();
        }
      });
  }

  hasUnsavedChanges(): boolean {
    return this.serviceForm.dirty;
  }

  get type(): string {
    return this.serviceForm.controls['type'].value;
  }

  get stepIndex(): number {
    return this.createdId ? 2 : this.choosing ? 0 : 1;
  }

  private setTypes(
    types: ServiceType[],
    groups: string[],
    license?: string
  ): void {
    // Python 2 is not offered for new scripts.
    const offered = types.filter(
      t => this.edit || t.name.toLowerCase() !== 'python'
    );
    const missing =
      license === 'OPEN SOURCE'
        ? [...SILVER_SERVICES, ...GOLD_SERVICES]
        : license === 'SILVER'
          ? GOLD_SERVICES
          : [];
    this.offeredTypes = offered;
    this.lockedTypes = missing.filter(t => groups.includes(t.group));
    this.serviceTypes = [...offered, ...this.lockedTypes];
    this.usePicker =
      !this.edit && (this.isDatabase || this.serviceTypes.length > SELECT_MAX);
    if (this.isScriptService) {
      this.scriptRouteServiceTypes = this.serviceTypes;
      this.offerAvailableScriptTypes();
      this.loadScriptEngines();
    }
  }

  private publishTitle(): void {
    const { label, name, id } = this.serviceData ?? {};
    this.snackbarService.setSnackbarLastEle(
      label || name || 'Unknown label',
      false
    );
    // Keyed to this URL, so the page title reads "Health claims", not "10".
    if (this.edit && this.serviceData) {
      this.snackbarService.setPageLabel(
        this.router.url,
        label || name || String(id ?? '')
      );
    }
  }

  private loadService(): void {
    const data = this.serviceData;
    const doc = data?.serviceDocByServiceId as unknown as {
      content?: string;
      format?: number;
    } | null;
    let config = data.config ?? {};
    let definition = doc?.content ?? '';

    if (this.isScriptService && !config.content?.trim() && definition) {
      // Old services kept the script where the OpenAPI definition belongs.
      if (!isLikelyOpenApiSpec(definition)) {
        config = { ...config, content: definition };
        definition = '';
      }
    }
    this.serviceForm.controls['type'].setValue(data.type);
    this.applyType(data.type);
    this.serviceForm.patchValue({
      ...data,
      config,
      storageServiceId: config.storageServiceId ?? null,
    });
    this.getServiceDocByServiceIdControl('content').setValue(definition);
    if (doc) {
      this.setDefinitionType(String(doc.format));
    }
    if (this.isNetworkService && doc) {
      this.getConfigControl('content')?.setValue(definition);
    }
    this.content = this.isScriptService ? config.content || '' : definition;
    this.serviceForm.controls['type'].disable();

    this.loadAccessSummary();
    if (
      this.isDatabase &&
      this.activatedRoute.snapshot.queryParamMap?.has('created')
    ) {
      this.sampleOpen = true;
      this.loadSampleCall();
    }
  }

  /** Type and fields follow from each other; the fields come from the server. */
  private applyType(type: string): void {
    const before = this.serviceForm.get('config') as FormGroup;
    const serviceType = this.serviceTypes.find(t => t.name === type);
    const group = serviceType?.group;
    this.typeLabel = serviceType?.label ?? type;
    if (group) {
      this.isNetworkService = group === 'Remote Service';
      this.isScriptService = group === SCRIPT_SERVICE_GROUP;
    }
    this.configSchema = this.getConfigSchema(type);
    this.initializeConfig();
    this.carryOver(before);
    this.saveError = null;
    if (type === 'excel') {
      this.loadAvailableFileServices();
    }
  }

  /** Changing the type keeps what was typed into fields both types have. */
  private carryOver(before: FormGroup): void {
    for (const [name, control] of Object.entries(before.controls)) {
      if (control.dirty) this.getConfigControl(name)?.setValue(control.value);
    }
  }

  private initializeConfig(): void {
    const config = this.fb.group({});
    this.configSchema.forEach(field =>
      config.addControl(
        field.name,
        new FormControl(
          field.default ?? this.usualPort(field),
          field.required ? [Validators.required] : []
        )
      )
    );
    this.backendAuthOpen = false;
    this.setDefinitionType('0');
    const view = this.configSchema.filter(
      field => !['storageServiceId', 'storagePath'].includes(field.name)
    );
    this.networkBackendAuthFields = this.isNetworkService
      ? pickBackendAuthFields(view)
      : [];
    const { basic, advanced } = splitFields(
      view.filter(
        field =>
          !this.networkBackendAuthFields.includes(field) &&
          !(this.isNetworkService && field.name === 'content')
      ),
      this.type,
      this.serviceGroup
    );
    this.basicFields = basic;
    this.advancedFields = advanced;
    if (
      this.configSchema.length &&
      (this.isNetworkService || this.isScriptService) &&
      !config.get('content')
    ) {
      config.addControl('content', new FormControl(''));
    }
    this.wireBackendAuthDefaults(config);
    this.serviceForm.setControl('config', config);
  }

  /** The schema names a database's usual port only in prose: "i.e. 3306". */
  private usualPort(field: ConfigSchema): number | null {
    if (this.edit || !this.isDatabase || field.name !== 'port') {
      return field.default;
    }
    const port = field.description?.match(/\bi\.e\.\s*(\d{2,5})\b/)?.[1];
    return port ? Number(port) : null;
  }

  setDefinitionType(value: string): void {
    this.serviceDefinitionType = value;
    this.definitionFormat.setValue(this.serviceDefinitionMode);
  }

  /** The steps are in the address, so Back and a reload keep their place. */
  private followAddress(): void {
    this.address?.unsubscribe();
    this.address = this.activatedRoute.queryParamMap
      .pipe(untilDestroyed(this))
      .subscribe(query => this.showStep(query));
  }
  private address?: Subscription;

  private showStep(query: ParamMap): void {
    const created = this.isDatabase ? Number(query.get('created')) : 0;
    if (created) {
      if (created !== this.createdId) this.resumeAccess(created);
      return;
    }
    if (this.createdId) {
      // Back from the last step: the API is saved, so there is no form to
      // go back to. The list has it.
      this.router.navigate(['../'], {
        relativeTo: this.activatedRoute,
        replaceUrl: true,
      });
      return;
    }
    const name = query.get('type');
    const type = this.offeredTypes.find(t => t.name === name);
    if (type) {
      this.pickType(type);
    } else {
      this.choosing = this.usePicker && (name !== null || !this.defaultType);
      if (!this.choosing) this.selectDefaultType();
    }
  }

  /** A reload in the access step comes back to it. */
  private resumeAccess(id: number): void {
    this.createdId = id;
    this.servicesService
      .get<Service>(id, { fields: 'id,name', errorHandling: 'silent' })
      .subscribe({
        next: ({ name }) => (this.createdName = name),
        error: () => this.goBack(),
      });
  }

  private goToStep(queryParams: Params, replaceUrl = false): void {
    this.router.navigate([], {
      relativeTo: this.activatedRoute,
      queryParams,
      replaceUrl,
    });
  }

  chooseType(type: ServiceType): void {
    this.pickType(type);
    this.goToStep({ type: type.name });
  }

  changeType(): void {
    this.choosing = true;
    this.goToStep({ type: '' });
  }

  private pickType(type: ServiceType): void {
    if (type.name !== this.type) {
      this.serviceForm.controls['type'].setValue(type.name);
    }
    if (this.choosing) {
      this.choosing = false;
      setTimeout(() =>
        this.host.nativeElement
          .querySelector<HTMLElement>('[formControlName="name"]')
          ?.focus()
      );
    }
  }

  showPaywall(type: ServiceType): void {
    this.dialog.open(DfPaywallModal, { data: { serviceName: type.label } });
  }

  /** Nothing to choose when there is one type; HTTP is the usual remote. */
  private get defaultType(): ServiceType | undefined {
    if (this.serviceTypes.length === 1) return this.serviceTypes[0];
    return this.serviceGroup === 'Remote Service'
      ? this.serviceTypes.find(t => t.name === 'rws')
      : undefined;
  }

  private selectDefaultType(): void {
    const type = this.defaultType?.name;
    if (type && type !== this.type) {
      this.serviceForm.controls['type'].setValue(type);
    }
  }

  // Entering a token URL turns outbound OAuth2 on. A service saved before the
  // OAuth2 columns existed loads its grant type and auth method as null, so
  // fill the empty picklists from the schema defaults at that point. Nothing
  // is touched while the token URL is blank, so a service that does not use
  // the feature saves the same config as before.
  private wireBackendAuthDefaults(config: FormGroup): void {
    const fields = this.networkBackendAuthFields;
    const tokenUrl = config.get('oauthTokenUrl');
    if (!fields.length || !tokenUrl) {
      return;
    }
    tokenUrl.valueChanges.subscribe(() => {
      backendAuthDefaultsToApply(
        fields,
        name => config.get(name)?.value
      ).forEach(([name, value]) => config.get(name)?.setValue(value));
    });
  }

  /**
   * Reads the engines available on this instance. Creating, only those are
   * offered; editing a service of a turned-off engine shows its script read
   * only (see scriptEngineOff).
   */
  loadScriptEngines(): void {
    this.scriptEngines.available().subscribe(available => {
      this.availableEngines = available;
      this.offerAvailableScriptTypes();
    });
  }

  /**
   * Creating, offers the route's service types whose engine is available.
   * Filtered from the route's list each time, so engines turned back on are
   * offered again when the engines are read again.
   */
  private offerAvailableScriptTypes(): void {
    const types = this.scriptRouteServiceTypes;
    types
      .filter(type => type.group === SCRIPT_SERVICE_GROUP)
      .forEach(type => (this.scriptTypeLabels[type.name] = type.label));
    if (this.edit || !this.isScriptService) {
      return;
    }
    const offered = offeredServiceTypes(types, this.availableEngines);
    this.scriptTypesLeftOut = offered.length !== types.length;
    this.serviceTypes = offered;
  }

  /** Creating a scripted service while every engine is turned off. */
  get scriptingOff(): boolean {
    return (
      !this.edit &&
      this.isScriptService &&
      !!this.availableEngines &&
      this.availableEngines.length === 0
    );
  }

  /**
   * Editing a scripted service whose engine is turned off. Its script cannot
   * be saved then; the service can still be switched off, relabeled or
   * deleted, so a save leaves the script settings out.
   */
  get scriptEngineOff(): boolean {
    const type = this.serviceData?.type;
    return (
      this.edit &&
      this.isScriptService &&
      !!type &&
      !isEngineAvailable(this.availableEngines, type)
    );
  }

  /** Label of a scripted service type, e.g. "PHP" for php. */
  scriptTypeLabel(type: string | null | undefined): string {
    const name = type ?? this.serviceData?.type ?? '';
    return this.scriptTypeLabels[name] ?? name;
  }

  /** The chosen type has no fields to fill in: the licence lacks it. */
  get subscriptionRequired(): boolean {
    // Open source types whose schema can be empty.
    if (['local_email', 'api_builder'].includes(this.type)) {
      return false;
    }
    return !!this.type && this.configSchema?.length === 0;
  }

  get hasAdvanced(): boolean {
    return (
      !this.edit ||
      this.advancedFields.length > 0 ||
      this.isNetworkService ||
      this.isScriptService
    );
  }

  get scriptMode() {
    const type = this.serviceForm.getRawValue().type;
    if (type === 'nodejs') {
      return AceEditorMode.NODEJS;
    }
    if (type === 'python') {
      return AceEditorMode.PYTHON;
    }
    if (type === 'python3') {
      return AceEditorMode.PYTHON3;
    }
    if (type === 'php') {
      return AceEditorMode.PHP;
    }
    return AceEditorMode.TEXT;
  }

  get serviceDefinitionMode(): AceEditorMode {
    return this.serviceDefinitionType === '0'
      ? AceEditorMode.JSON
      : AceEditorMode.YAML;
  }

  getConfigSchema(type: string) {
    return (
      this.serviceTypes
        .find(serviceType => serviceType.name === type)
        ?.configSchema.map(control => {
          const items =
            control.type === 'array' && Array.isArray(control.items)
              ? control.items.map((each: ConfigSchema) => ({
                  ...each,
                  name: snakeToCamelString(each.name),
                  label: sentenceCase(each.label),
                }))
              : control.items;

          return {
            ...control,
            name: snakeToCamelString(control.name),
            // "Base URL (required if not defined in Service Definition)"
            label: sentenceCase(
              control.label.replace(/ \(required if .*\)$/, '')
            ),
            items: items,
          };
        })
        .map(field => ({ ...field, required: isRequired(type, field) })) ?? []
    );
  }

  /** Open state of the Backend Authentication disclosure. */
  backendAuthOpen = false;

  private readonly backendAuthValue = (name: string): unknown =>
    this.serviceForm.get(`config.${name}`)?.value;

  /** Transloco key for the one-line state in the panel header. */
  get backendAuthSummaryKey(): string {
    return `services.backendAuth.summary.${backendAuthState(
      this.networkBackendAuthFields,
      this.backendAuthValue
    )}`;
  }

  /** Labels of the fields still empty although a token URL is set. Empty
   *  string when the panel is complete, turned off, or not shown. */
  get backendAuthMissingLabels(): string {
    return missingBackendAuthFields(
      this.networkBackendAuthFields,
      this.backendAuthValue
    )
      .map(field => field.label)
      .join(', ');
  }

  trackByName = (_: number, item: { name: string }): string => item.name;
  trackById = (_: number, item: { id: number }): number => item.id;

  // curl import only makes sense where the schema exposes a base URL to point
  // at, which is what the HTTP (rws) style services provide.
  get showCurlImport(): boolean {
    return this.isNetworkService && !!this.getConfigControl('baseUrl');
  }

  openCurlImport(): void {
    this.dialog
      .open(DfCurlImportDialogComponent, { width: '46rem' })
      .afterClosed()
      .subscribe((parsed?: ParsedCurl) => {
        if (parsed) {
          this.applyCurlImport(parsed);
        }
      });
  }

  // Verb bitmask used by rws_parameters_config.action / rws_headers_config.action.
  private static readonly VERB_MASK: Record<string, number> = {
    GET: 1,
    POST: 2,
    PUT: 4,
    PATCH: 8,
    DELETE: 16,
  };

  private applyCurlImport(parsed: ParsedCurl): void {
    const config = this.serviceForm.get('config');
    if (!config) {
      return;
    }

    const setIfPresent = (name: string, value: any) => {
      const control = config.get(name);
      if (control) {
        control.setValue(value);
        control.markAsDirty();
      }
    };

    // A verb we cannot represent (HEAD, OPTIONS) leaves action at 0, which the
    // backend treats as "applies to every verb".
    const action = DfServiceDetailsComponent.VERB_MASK[parsed.method] ?? 0;

    setIfPresent('baseUrl', parsed.baseUrl);

    setIfPresent(
      'parameters',
      parsed.parameters.map(param => ({
        name: param.name,
        value: param.value,
        exclude: false,
        outbound: true,
        cacheKey: false,
        action,
      }))
    );

    setIfPresent(
      'headers',
      parsed.headers.map(header => ({
        name: header.name,
        value: header.value,
        passFromClient: false,
        action,
      }))
    );

    if (Object.keys(parsed.options).length) {
      // CURL options are an object field, so merge rather than clobber whatever
      // the user already configured.
      const existing = config.get('options')?.value ?? {};
      setIfPresent('options', { ...existing, ...parsed.options });
    }

    this.serviceForm.markAsDirty();
  }

  getConfigControl(name: string) {
    return this.serviceForm.get(`config.${name}`) as FormControl;
  }

  // df-service-details camelCases all schema field names when building the
  // form (see getConfigSchema -> snakeToCamelString). So ai_role_id is
  // exposed on the form as aiRoleId, ai_service_id as aiServiceId, etc.
  get aiRoleId(): number | null {
    const c = this.serviceForm.get('config.aiRoleId');
    const v = c?.value;
    return typeof v === 'number' ? v : null;
  }

  get aiServiceId(): number | null {
    const c = this.serviceForm.get('config.aiServiceId');
    const v = c?.value;
    return typeof v === 'number' ? v : null;
  }

  setAiServiceId(id: number): void {
    this.serviceForm.get('config.aiServiceId')?.setValue(id);
    this.serviceForm.markAsDirty();
  }

  setAiRoleId(id: number | null): void {
    this.serviceForm.get('config.aiRoleId')?.setValue(id);
    this.serviceForm.markAsDirty();
  }

  getServiceDocByServiceIdControl(name: string) {
    return this.serviceForm.get(
      `service_doc_by_service_id.${name}`
    ) as FormControl;
  }

  getControl(name: string) {
    return this.serviceForm.controls[name] as FormControl;
  }

  private loadAvailableFileServices(): void {
    this.http
      .get<GenericListResponse<Service>>(`${BASE_URL}/system/service`, {
        params: { filter: 'type=local_file', fields: 'id,name,label,type' },
      })
      .pipe(untilDestroyed(this))
      .subscribe(res => (this.availableFileServices = res.resource ?? []));
  }

  /**
   * Create or save. A new database API is kept only when its database answers;
   * `test` false keeps it anyway.
   */
  save(clearCache = false, test = true): void {
    if (this.saving) return;
    const { storageServiceId, ...data } = this.serviceForm.getRawValue();
    const missing = this.missingFields();
    if (!data.type || !data.name || missing) {
      this.serviceForm.markAllAsTouched();
      // "Save and clear cache" does not submit the form.
      setTimeout(() => focusFirstInvalid(this.host.nativeElement));
      return;
    }
    // A token URL without the rest leaves outbound OAuth2 silently off in the
    // backend. Only reachable when the Backend Authentication panel is shown.
    const backendAuthMissing = this.backendAuthMissingLabels;
    if (backendAuthMissing) {
      this.backendAuthOpen = true;
      this.snackbarService.openSnackBar(
        this.transloco.translate('services.backendAuth.saveBlocked', {
          fields: backendAuthMissing,
        }),
        'error'
      );
      return;
    }

    const definition = this.isNetworkService
      ? data.config.content
      : this.isScriptService
        ? data.service_doc_by_service_id.content?.trim() &&
          data.service_doc_by_service_id.content
        : null;
    if (this.isNetworkService && definition) {
      delete data.config.content;
    }
    data.service_doc_by_service_id = definition
      ? { content: definition, format: Number(this.serviceDefinitionType) }
      : null;
    if (data.type === 'excel') {
      data.config = { ...data.config, storage_service_id: storageServiceId };
    }

    this.saving = true;
    this.saveError = null;
    this.connectionFailed = false;
    this.scriptSaveRefused = null;
    if (this.edit) {
      this.update(data, clearCache);
    } else {
      this.create(data, test);
    }
  }

  private update(data: any, clearCache: boolean): void {
    const payload: any = {
      ...this.serviceData,
      ...data,
      config: { ...this.serviceData.config, ...data.config },
      service_doc_by_service_id: data.service_doc_by_service_id && {
        // Keeps the id of the existing definition, so it is updated.
        ...((this.serviceData.serviceDocByServiceId as object | null) ?? {}),
        ...data.service_doc_by_service_id,
      },
    };
    if (this.scriptEngineOff) {
      // Saved without its script settings, which the server refuses while
      // the engine is turned off (they are shown read only).
      delete payload.config;
      delete payload.service_doc_by_service_id;
      delete payload.serviceDocByServiceId;
    }
    this.servicesService
      .update(this.serviceData.id, payload, {
        snackbarSuccess: 'services.updateSuccessMsg',
        errorHandling: 'toast-off',
      })
      .pipe(finalize(() => (this.saving = false)))
      .subscribe({
        next: () => {
          const { name, label, description, isActive } = data;
          this.serviceData = {
            ...this.serviceData,
            name,
            label,
            description,
            isActive,
          };
          this.serviceForm.markAsPristine();
          this.publishTitle();
          // The connection may answer differently now.
          this.healthPanel?.recheck();
          if (clearCache) {
            this.cacheService
              .delete(name, { snackbarSuccess: 'cache.serviceCacheFlushed' })
              .subscribe();
          }
        },
        error: error => this.onSaveError(error),
      });
  }

  private create(data: any, test: boolean): void {
    const typedName: string = data.name;
    // The server accepts only what can stand in a URL.
    const name = this.formatServiceName(typedName);
    const payload = {
      ...data,
      id: null,
      name,
      label: data.label || typedName,
    };
    const params = {
      snackbarSuccess: 'services.createSuccessMsg',
      errorHandling: 'toast-off' as const,
      ...((this.isNetworkService || this.isScriptService) && {
        fields: '*',
        related: 'service_doc_by_service_id',
      }),
    };
    const testing = test && this.isDatabase;
    this.firstApi = this.setup.state()?.rows.length === 0;
    this.servicesService
      .create<GenericListResponse<{ id: number }>>(
        { resource: [payload] },
        // Not a success yet: the database still has to answer.
        testing ? { ...params, snackbarSuccess: undefined } : params
      )
      .pipe(
        map(response => response.resource?.[0]?.id),
        switchMap(id => (testing ? this.testConnection(id, name) : of(id))),
        finalize(() => (this.saving = false))
      )
      .subscribe({
        next: id => {
          // The cached API count predates this one.
          this.analyticsService.clearCache();
          this.serviceForm.markAsPristine();
          if (this.isDatabase && id) {
            this.createdName = name;
            this.createdId = id;
            this.goToStep({ created: id }, true);
          } else {
            this.openCreated(id);
          }
        },
        error: error => this.onSaveError(error),
      });
  }

  /** Reads the tables; a database that does not answer is not kept. */
  private testConnection(id: number, name: string) {
    return this.http
      .get(`${BASE_URL}/${name}/_table`, { context: toastOff() })
      .pipe(
        map(() => id),
        catchError(error => {
          this.connectionFailed = true;
          return this.servicesService
            .delete(id, { errorHandling: 'silent' })
            .pipe(
              catchError(() => of(null)),
              switchMap(() => throwError(() => error))
            );
        })
      );
  }

  private onSaveError(error: unknown): void {
    if (this.isScriptService) {
      this.scriptSaveRefused = scriptingOffError(error);
      if (this.scriptSaveRefused) {
        // The setting may have changed since the page opened.
        this.loadScriptEngines();
        return;
      }
    }
    const normalized = normalizeError(error);
    if (/service_name_unique/.test(JSON.stringify(normalized.raw ?? ''))) {
      this.serviceForm.controls['name'].setErrors({ taken: true });
      this.serviceForm.controls['name'].markAsTouched();
      setTimeout(() => focusFirstInvalid(this.host.nativeElement));
      return;
    }
    this.saveError = normalized;
  }

  /** A required field is empty. Creating, opens Advanced when it is there. */
  private missingFields(): boolean {
    this.connectionMissing = this.type === 'ai_chat' && !this.aiServiceId;
    if (this.connectionMissing || this.getControl('storageServiceId').invalid) {
      return true;
    }
    if (this.edit) return false;
    const missing = (field: ConfigSchema) =>
      this.simpleTypes.has(field.type) &&
      !!this.getConfigControl(field.name)?.hasError('required');
    if (this.advancedFields.some(missing)) this.advancedOpen = true;
    return [...this.basicFields, ...this.advancedFields].some(missing);
  }

  /** On the new API's own page, which offers its next open step. */
  openCreated(id: number | null = this.createdId): Promise<boolean> {
    return this.router.navigate(id ? ['../', id] : ['../'], {
      relativeTo: this.activatedRoute,
      // The access step is done: Back must not offer it again.
      replaceUrl: !!this.createdId,
      ...(id && { queryParams: { created: 1 } }),
    });
  }

  /** The access step is done, or skipped when there is no key. */
  async finish(apiKey: string | null): Promise<void> {
    await this.openCreated();
    if (apiKey && this.firstApi) {
      this.dialog.open(DfCelebrationDialogComponent, {
        width: '550px',
        maxWidth: '90vw',
        data: { serviceName: this.createdName, apiKey, isFirstTime: true },
      });
    }
  }

  formatServiceName(name: string): string {
    return name
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[^a-z0-9_-]/g, '');
  }

  goBack(): void {
    this.router.navigate(['../'], { relativeTo: this.activatedRoute });
  }

  /** The API docs page opens on this service. */
  rememberForDocs(): void {
    this.currentServiceService.setCurrentServiceId(this.serviceData.id);
  }

  createKey(): void {
    this.router.navigate(['/api-connections/api-keys/create']);
  }

  get artifactBaseUrl(): string {
    return `${window.location.origin}${BASE_URL}/${this.serviceData?.name}`;
  }

  private loadAccessSummary(): void {
    this.accessCounts = null;
    const id = this.serviceData?.id;
    if (!this.isDatabase || !id) {
      return;
    }
    // Keep the counts and let the transloco pipe in the template translate
    // them. The roles can already be cached by an earlier page, so this can
    // run before the lazily loaded "services" scope has arrived, and
    // transloco.translate() would then return the raw key for good.
    this.scope
      .matrixForService(id)
      .pipe(untilDestroyed(this))
      .subscribe(matrix => {
        const granted = matrix.roles.filter(row =>
          Object.values(row.verbs).some(state => state !== 'none')
        ).length;
        this.accessCounts = { granted, total: matrix.roles.length };
      });
  }

  onScopeCellClick(event: { roleId: number; verb: ScopeVerb }): void {
    this.dialog.open(DfServiceRoleScopeDialogComponent, {
      width: '720px',
      maxWidth: '92vw',
      autoFocus: false,
      data: {
        roleId: event.roleId,
        verb: event.verb,
        serviceLabel: this.serviceData?.label || this.serviceData?.name || '',
      },
    });
  }

  /** A table and a key that work together; tries keys, so only when asked. */
  async loadSampleCall(): Promise<void> {
    if (!this.sampleOpen || this.artifactKeys.length) return;
    const found = await this.artifactResolver.resolveWorkingKeyAndTable(
      this.serviceData.id,
      this.serviceData.name,
      this.artifactSampleTable
    );
    this.artifactSampleTable = found.sampleTable;
    this.artifactNoTables = !!found.noTables;
    this.artifactKeys = found.keys;
  }
}

/** Tells an OpenAPI document from a script. */
function isLikelyOpenApiSpec(content: string): boolean {
  return [
    /^\s*\{?\s*["']?(openapi|swagger)["']?\s*:/im,
    /["']paths["']\s*:\s*\{/i,
    /^\s*paths\s*:/im,
  ].some(pattern => pattern.test(content));
}
