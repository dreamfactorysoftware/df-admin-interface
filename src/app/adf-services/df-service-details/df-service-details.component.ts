import { showFirstRows } from 'src/app/shared/live/first-rows';
import { DfRequestTextComponent } from 'src/app/shared/components/df-request-text/df-request-text.component';
import { DF_DIALOG } from 'src/app/shared/constants/dialog';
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
import { ErrorStateMatcher } from '@angular/material/core';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import {
  Subscription,
  catchError,
  finalize,
  map,
  of,
  switchMap,
  take,
  throwError,
} from 'rxjs';
import { DfAiChatPrereqsComponent } from 'src/app/adf-ai-chat/components/df-ai-chat-prereqs/df-ai-chat-prereqs.component';
import { DfAceEditorComponent } from 'src/app/shared/components/df-ace-editor/df-ace-editor.component';
import { DfAiAllowedRolesComponent } from 'src/app/shared/components/df-ai-allowed-roles/df-ai-allowed-roles.component';
import { DfAiDataServicesComponent } from 'src/app/shared/components/df-ai-data-services/df-ai-data-services.component';
import { DfAiMcpServersComponent } from 'src/app/shared/components/df-ai-mcp-servers/df-ai-mcp-servers.component';
import { DfAiModelPickerComponent } from 'src/app/shared/components/df-ai-model-picker/df-ai-model-picker.component';
import { DfAiTestConnectionComponent } from 'src/app/shared/components/df-ai-test-connection/df-ai-test-connection.component';
import { focusFirstInvalid } from 'src/app/shared/utilities/invalid-fields';
import { DfDeleteApiService } from '../delete-question/df-delete-api-dialog.component';
import { apiNote } from '../delete-question/keys-left.service';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfCurlImportDialogComponent } from 'src/app/shared/components/df-curl-import-dialog/df-curl-import-dialog.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { DfDynamicFieldComponent } from 'src/app/shared/components/df-dynamic-field/df-dynamic-field.component';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { DfArrayFieldComponent } from 'src/app/shared/components/df-field-array/df-array-field.component';
import { DfFileGithubComponent } from 'src/app/shared/components/df-file-github/df-file-github.component';
import { DfPaywallModalComponent } from 'src/app/shared/components/df-paywall-modal/df-paywall-modal.component';
import { DfPaywallComponent } from 'src/app/shared/components/df-paywall/df-paywall.component';
import { DfPipelineStripComponent } from 'src/app/shared/components/df-pipeline-strip/df-pipeline-strip.component';
import { DfProductMarkComponent } from 'src/app/shared/components/df-product-mark/df-product-mark.component';
import { DfRoleScopeComponent } from 'src/app/shared/components/df-role-scope/df-role-scope.component';
import { DfScopeMatrixComponent } from 'src/app/shared/components/df-scope-matrix/df-scope-matrix.component';
import { DfScriptEditorComponent } from 'src/app/shared/components/df-script-editor/df-script-editor.component';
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
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import {
  DfScopeService,
  ScopeVerb,
} from 'src/app/shared/services/df-scope.service';
import { DfScriptEnginesService } from 'src/app/shared/services/df-script-engines.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { AceEditorMode } from 'src/app/shared/types/scripts';
import {
  Driver,
  ConfigSchema,
  Service,
  ServiceType,
} from 'src/app/shared/types/service';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import {
  NetworkAsked,
  baseOf,
  nameOfHost,
} from 'src/app/adf-draft/line/read-network';
import { ParsedCurl } from 'src/app/shared/utilities/curl-parser';
import { toastOff } from 'src/app/shared/utilities/http-contexts';
import {
  SCRIPT_SERVICE_GROUP,
  ScriptingOff,
  isEngineAvailable,
  offeredServiceTypes,
  scriptingOffError,
} from 'src/app/shared/utilities/script-engines';
import { DfApiHubComponent } from '../df-api-hub/df-api-hub.component';
import { ProbeState } from '../df-manage-services/df-service-probe.service';
import { DfServiceHealthPanelComponent } from '../df-service-health-panel/df-service-health-panel.component';
import {
  backendAuthDefaultsToApply,
  backendAuthState,
  missingBackendAuthFields,
  pickBackendAuthFields,
} from './backend-auth-fields';
import { DfServiceRoleScopeDialogComponent } from './df-service-role-scope-dialog.component';
import { DfServiceTypePickerComponent } from './df-service-type-picker.component';
import { DfMailServiceNoteComponent } from './df-mail-service-note.component';
import { DfSampleOfferComponent } from './df-sample-offer.component';
import { connectionRequest, isOpen } from './connection-request';
import {
  ConnectionProblem,
  connectionProblem,
  saidBy,
  trusting,
} from './connection-problem';
import { DfCertificateTrustComponent } from './df-certificate-trust.component';
import { DfDriverMissingComponent } from './df-driver-missing.component';
import { DfCallLogComponent } from 'src/app/shared/calls/df-call-log.component';
import { HandedOver } from 'src/app/shared/shell/doors';
import { secretsIn } from 'src/app/shared/shell/line-text';
import { ConnectionParts, readConnection } from './connection-string';
import { DfConnectionPasteComponent } from './df-connection-paste.component';
import {
  configFromCurl,
  configSchemaOf,
  isLikelyOpenApiSpec,
  scriptModeOf,
  toServiceName,
  usualPort,
} from './service-config';
import { splitFields } from './service-fields';

/** Up to this many types fit a select; more get the searchable picker. */
const SELECT_MAX = 4;

const NONE: string[] = [];
/** Types with a page of their own; the others open on their form. */
const HUB_GROUPS = ['Database', 'Remote Service', 'File', 'Cache'];

/** The page of every service but MCP: create, look at, and set up. */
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
    MatCheckboxModule,
    DfRequestTextComponent,
    TranslocoPipe,
    DfAceEditorComponent,
    DfAiAllowedRolesComponent,
    DfAiChatPrereqsComponent,
    DfAiDataServicesComponent,
    DfAiMcpServersComponent,
    DfAiModelPickerComponent,
    DfAiTestConnectionComponent,
    DfAlertComponent,
    DfApiHubComponent,
    DfArrayFieldComponent,
    DfCallLogComponent,
    DfCertificateTrustComponent,
    DfConnectionPasteComponent,
    DfDriverMissingComponent,
    DfDisclosureComponent,
    DfDynamicFieldComponent,
    DfErrorDetailComponent,
    DfFileGithubComponent,
    DfPaywallComponent,
    DfPipelineStripComponent,
    DfProductMarkComponent,
    DfRoleScopeComponent,
    DfMailServiceNoteComponent,
    DfSampleOfferComponent,
    DfScopeMatrixComponent,
    DfScriptEditorComponent,
    DfServiceHealthPanelComponent,
    DfServiceTypePickerComponent,
  ],
})
export class DfServiceDetailsComponent implements OnInit, HasUnsavedChanges {
  edit = false;
  /** The text for somebody else is open. */
  asking = false;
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

  /** An API opens on what it does; its form is behind Settings. */
  settings = true;
  /** A saved API of a type that has such a page. */
  hasHub = false;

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
  /** The database is a file, without host and password. */
  isFile = false;
  /** What is wrong with the connection. */
  problem: ConnectionProblem | null = null;
  /** What the server said, where the cause is none of the known ones. */
  unknownCause = '';
  /** The server cannot connect to this type yet. */
  driverMissing = false;
  /** The field to change first, until it is changed. */
  wrongField: string | null = null;
  /** Labels of the fields a pasted connection filled in. */
  pasted = '';
  /** A pasted connection that waits for its database type. */
  pendingPaste: ConnectionParts | null = null;
  /** What came of a text that was no name: the `connection` went into its
   *  fields, or it was left out because of a `secret`. */
  notAName: 'connection' | 'secret' | null = null;
  /** Name and label, and what each was before its last change. */
  private named = {
    name: { now: '', before: '' },
    label: { now: '', before: '' },
  };
  /** The name taken from a pasted line, until somebody presses into it. */
  private suggested = '';

  advancedOpen = false;
  pipelineOpen = false;
  accessOpen = false;

  /** Counts for the closed Access section's header line; the template
   *  translates them, see loadAccessSummary(). */
  accessCounts: { granted: number; total: number } | null = null;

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

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly scope = inject(DfScopeService);
  private readonly transloco = inject(TranslocoService);
  private readonly handed = inject(HandedOver);
  private readonly scriptEngines = inject(DfScriptEnginesService);

  @ViewChild(DfServiceHealthPanelComponent)
  private healthPanel?: DfServiceHealthPanelComponent;

  private deletion = inject(DfDeleteApiService);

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
    private analyticsService: DfAnalyticsService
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
        const path = this.edit ? name : toServiceName(name ?? '');
        this.apiPath = path ? `${BASE_URL}/${path}` : '';
      });
    for (const field of ['name', 'label'] as const) {
      this.serviceForm.controls[field].valueChanges
        .pipe(untilDestroyed(this))
        .subscribe((value: string | null) => {
          const before = this.named[field].now;
          if (value !== before) {
            this.named[field] = { now: value ?? '', before };
          }
        });
    }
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
        this.hasHub =
          this.edit &&
          !this.isPlatformService &&
          HUB_GROUPS.includes(this.serviceGroup ?? '');
        if (this.edit) {
          this.loadService();
        } else {
          this.selectDefaultType();
        }
        this.followAddress();
      });
  }

  /** Something to save; it stays while that is under way. */
  get changed(): boolean {
    return this.serviceForm.dirty || this.saving;
  }

  hasUnsavedChanges(): boolean {
    return this.serviceForm.dirty;
  }

  get type(): string {
    return this.serviceForm.controls['type'].value;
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
        this.hasHub && this.settings
          ? this.transloco.translate('services.hub.settingsOf', {
              name: label || name,
            })
          : label || name || String(id ?? ''),
        label || name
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
  }

  /** Type and fields follow from each other; the fields come from the server. */
  private applyType(type: string): void {
    const before = this.serviceForm.get('config') as FormGroup;
    const serviceType = this.serviceTypes.find(t => t.name === type);
    const group = serviceType?.group;
    this.typeLabel = serviceType?.label ?? type;
    this.driverMissing = serviceType?.driver?.loaded === false;
    this.isFile = type === 'sqlite';
    if (group) {
      this.isNetworkService = group === 'Remote Service';
      this.isScriptService = group === SCRIPT_SERVICE_GROUP;
    }
    this.configSchema = configSchemaOf(serviceType);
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
          field.default ??
            (this.edit || !this.isDatabase ? null : usualPort(field)),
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

  setDefinitionType(value: string): void {
    this.serviceDefinitionType = value;
    this.definitionFormat.setValue(this.serviceDefinitionMode);
  }

  /** Step and view are in the address: Back and a reload keep their place. */
  private followAddress(): void {
    this.address?.unsubscribe();
    this.address = this.activatedRoute.queryParamMap
      .pipe(untilDestroyed(this))
      .subscribe(query => {
        if (!this.edit) {
          this.showStep(query.get('type'));
          this.takeOver();
          return;
        }
        this.settings = !this.hasHub || query.get('view') === 'settings';
        this.explain();
        this.publishTitle();
        if (query.has('delete')) this.askedToDelete();
      });
  }

  /** Search asks for it. A dialog closes when the address changes, so that
   *  comes first. */
  private askedToDelete(): void {
    void this.router
      .navigate([], {
        relativeTo: this.activatedRoute,
        queryParams: { delete: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      })
      .then(() => this.deleteApi());
  }
  private address?: Subscription;

  private showStep(name: string | null): void {
    const type = this.offeredTypes.find(t => t.name === name);
    if (type) {
      this.pickType(type);
    } else {
      this.choosing = this.usePicker && (name !== null || !this.defaultType);
      if (!this.choosing) this.selectDefaultType();
    }
  }

  private goToStep(queryParams: Params, replaceUrl = false): void {
    this.router.navigate([], {
      relativeTo: this.activatedRoute,
      queryParams,
      replaceUrl,
    });
  }

  /** The query parameter is the only thing that tells the views apart. */
  openSettings(open = true): void {
    this.goToStep({ view: open ? 'settings' : null });
  }

  chooseType(type: ServiceType): void {
    const pasted = this.pendingPaste;
    this.pickType(type);
    if (pasted) this.fillIn(pasted);
    this.goToStep({ type: type.name });
  }

  /** Fills host, user and the rest from a pasted connection string. */
  usePasted(parts: ConnectionParts): void {
    const type = this.offeredTypes.find(({ name }) => name === parts.engine);
    if (type && (this.choosing || type.name !== this.type)) {
      // From the form, Back leads to the types, not to the form before.
      const replace = !this.choosing;
      this.pickType(type);
      this.goToStep({ type: type.name }, replace);
    }
    if (type || !this.choosing) this.fillIn(parts);
    else this.pendingPaste = parts;
  }

  /** What another page understood of a pasted text. */
  private takeOver(): void {
    const parts = this.isDatabase ? this.handed.take('connection') : null;
    if (parts) this.usePasted(parts);
    const other = this.isNetworkService ? this.handed.take('network') : null;
    if (other) this.useNetwork(other);
  }

  /** A pasted request to another server, or the address of its description. */
  private useNetwork({ type, curl, address, host }: NetworkAsked): void {
    if (this.choosing || this.type !== type) return;
    if (curl) this.applyCurlImport(curl);
    else {
      const field = type === 'soap' ? 'wsdl' : 'baseUrl';
      const control = this.getConfigControl(field);
      control?.setValue(type === 'soap' ? address : baseOf(address));
      control?.markAsDirty();
    }
    const name = this.getControl('name');
    if (!name.value) {
      this.suggested = nameOfHost(host);
      name.setValue(this.suggested);
      name.markAsDirty();
    }
    this.serviceForm.markAsDirty();
    this.focusName(true);
  }

  private fillIn(parts: ConnectionParts): void {
    this.pendingPaste = null;
    const filled: string[] = [];
    for (const { name, label } of this.configSchema) {
      const value = parts.values[name];
      if (value === undefined) continue;
      const control = this.getConfigControl(name);
      control.setValue(value);
      control.markAsDirty();
      filled.push(label);
    }
    this.pasted = filled.join(', ');
    const name = this.getControl('name');
    const database = parts.values['database'];
    const suggests = !name.value && typeof database === 'string';
    if (suggests) {
      this.suggested = database.split(/[\\/]/).pop() ?? '';
      name.setValue(this.suggested);
      name.markAsDirty();
    }
    // The field it was pasted into is gone. What somebody types next takes the
    // place of the suggestion.
    this.focusName(suggests);
  }

  /** A name is read by everybody, so a connection or a password never stays in
   *  one. Read before the field drops the line breaks. */
  onNamePaste(event: ClipboardEvent): void {
    this.notAName = null;
    const text = event.clipboardData?.getData('text') ?? '';
    if (this.takeOut(text)) event.preventDefault();
  }

  /** Dropped, or put there by a program: many characters at once. */
  onNameInput(field: 'name' | 'label'): void {
    this.notAName = null;
    const { now, before } = this.named[field];
    if (now.length - before.length < 2 || !isNoName(now)) return;
    this.getControl(field).setValue(before);
    this.named[field].before = '';
    this.takeOut(now);
  }

  /** Typed letter by letter, it is known at the end. False: it was no name. */
  keepPlain(field: 'name' | 'label'): boolean {
    const control = this.getControl(field);
    const text = `${control.value ?? ''}`;
    if (!control.dirty || !isNoName(text)) return true;
    control.setValue('');
    this.named[field].before = '';
    this.takeOut(text);
    return false;
  }

  /** Puts the parts of a connection where they belong. Only while something new
   *  is made: what is saved is not changed by a paste into its name. */
  private takeOut(text: string): boolean {
    if (!isNoName(text)) return false;
    const parts = readConnection(text, true)?.parts;
    const fits =
      !!parts &&
      !this.edit &&
      this.isDatabase &&
      (this.canPaste ||
        this.offeredTypes.some(({ name }) => name === parts.engine));
    if (fits) this.usePasted(parts);
    this.notAName = fits ? 'connection' : 'secret';
    return true;
  }

  /** A press into the name sets the caret behind the suggestion, and what is
   *  typed would be joined to it. */
  typeOverSuggestion({ target }: Event): void {
    const name = target as HTMLInputElement;
    if (this.suggested && name.value === this.suggested) {
      // The browser sets the caret only after the press.
      setTimeout(() => name.select());
    }
    this.suggested = '';
  }

  get canPaste(): boolean {
    return (
      !this.edit &&
      this.isDatabase &&
      !!this.getConfigControl('host') &&
      !!this.getConfigControl('database')
    );
  }

  /** Offered while something is missing or did not work. */
  get canAsk(): boolean {
    const values = this.serviceForm.controls['config'].value;
    return this.basicFields.some(field =>
      isOpen(field, values, this.problem?.fields ?? NONE)
    );
  }

  /** What to send to whoever runs the database, as it is copied. */
  get request(): string {
    return connectionRequest(
      this.typeLabel,
      this.basicFields.filter(({ type }) => this.simpleTypes.has(type)),
      this.serviceForm.controls['config'].value,
      this.problem?.fields ?? NONE,
      (key, params) => this.transloco.translate(`services.ask.${key}`, params),
      this.systemConfigDataService.environment?.server?.outgoing
    );
  }

  /** Sends mail, as alerts do. */
  get isMail(): boolean {
    return /mail|^aws_ses$|sparkpost/.test(this.type);
  }

  /** A press on another button before there is a name is no mistake. */
  readonly onceTyped: ErrorStateMatcher = {
    isErrorState: (control, form) =>
      !!control?.invalid &&
      (!!form?.submitted || (control.touched && control.dirty)),
  };

  /** The sentence about the connection stands at the field to change. */
  hintFor(field: ConfigSchema): string | undefined {
    if (this.problem && this.wrongField === field.name) {
      return `services.connect.problem.${this.problem.id}`;
    }
    return this.type === 'rws' && field.name === 'baseUrl'
      ? 'services.baseUrlHint'
      : undefined;
  }

  /** The saved connection was tried; says which setting is wrong. */
  onProbed(state: ProbeState | 'idle'): void {
    const error = this.healthPanel?.probeError;
    this.explain(state === 'failed' && this.isDatabase ? error : null);
  }

  /** The connection takes the certificate of its database as it is. */
  trustCertificate(): void {
    const change = this.trustChange;
    if (!change) return;
    for (const [name, value] of Object.entries(change)) {
      const control = this.getConfigControl(name);
      control?.setValue(value);
      control?.markAsDirty();
    }
    this.save();
  }

  get trustChange(): Record<string, unknown> | null {
    const { config } = this.serviceForm.getRawValue();
    const change = trusting(this.type, config);
    // An older server does not know the setting.
    return change && Object.keys(change).every(name => name in config)
      ? change
      : null;
  }

  /** The driver was installed while the page was open. */
  onDriver(driver: Driver): void {
    const type = this.serviceTypes.find(({ name }) => name === this.type);
    if (type) type.driver = driver;
    this.driverMissing = false;
    this.saveError = null;
    this.explain();
    if (this.edit) this.healthPanel?.recheck();
    else this.focusName();
  }

  private explain(error?: AppError | null): void {
    const { config } = this.serviceForm.getRawValue();
    this.problem = error ? connectionProblem(error, config) : null;
    this.unknownCause =
      error && !this.problem && error.kind !== 'network'
        ? saidBy(error, config.password)
        : '';
    // Found out only now: an older server says nothing before.
    if (this.problem?.id === 'driver' && this.isDatabase) {
      this.driverMissing = true;
    }
    const field = this.problem?.fields[0] ?? null;
    this.wrongField = field;
    if (!field) return;
    this.getConfigControl(field)
      .valueChanges.pipe(take(1), untilDestroyed(this))
      .subscribe(() => (this.wrongField = null));
  }

  changeType(): void {
    this.choosing = true;
    this.pasted = '';
    this.goToStep({ type: '' });
  }

  private pickType(type: ServiceType): void {
    if (type.name !== this.type) {
      this.serviceForm.controls['type'].setValue(type.name);
      this.pasted = '';
    }
    if (this.choosing) {
      this.choosing = false;
      this.focusName();
    }
  }

  private focusName(select = false): void {
    setTimeout(() => {
      const name = this.host.nativeElement.querySelector<HTMLInputElement>(
        '[formControlName="name"]'
      );
      name?.focus();
      if (select) name?.select();
    });
  }

  showPaywall(type: ServiceType): void {
    this.dialog.open(DfPaywallModalComponent, {
      data: { serviceName: type.label },
    });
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

  get scriptMode(): AceEditorMode {
    return scriptModeOf(this.serviceForm.getRawValue().type);
  }

  get serviceDefinitionMode(): AceEditorMode {
    return this.serviceDefinitionType === '0'
      ? AceEditorMode.JSON
      : AceEditorMode.YAML;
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
      .open(DfCurlImportDialogComponent, DF_DIALOG.middle)
      .afterClosed()
      .subscribe((parsed?: ParsedCurl) => {
        if (parsed) {
          this.applyCurlImport(parsed);
        }
      });
  }

  private applyCurlImport(parsed: ParsedCurl): void {
    const options = this.getConfigControl('options')?.value;
    for (const [name, value] of Object.entries(
      configFromCurl(parsed, options)
    )) {
      const control = this.getConfigControl(name);
      control?.setValue(value);
      control?.markAsDirty();
    }
    this.serviceForm.markAsDirty();
  }

  getConfigControl(name: string) {
    return this.serviceForm.get(`config.${name}`) as FormControl;
  }

  // df-service-details camelCases all schema field names when building the
  // form (see configSchemaOf). So ai_role_id is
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
    // Enter does not leave the field.
    const plain = [this.keepPlain('name'), this.keepPlain('label')];
    if (plain.includes(false)) return;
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
    this.explain();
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
    const write = () =>
      this.servicesService.update(this.serviceData.id, payload, {
        snackbarSuccess: 'services.updateSuccessMsg',
        errorHandling: 'toast-off',
      });
    const { id, name: api } = this.serviceData;
    const stops = this.serviceData.isActive && !data.isActive && this.hasHub;
    (stops
      ? this.deletion.ask(
          { id, name: api, message: 'keysLeft.stopApi', stop: true },
          write
        )
      : write()
    )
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
            // What "Cancel" goes back to.
            ...(payload.config && { config: payload.config }),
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
    const name = toServiceName(typedName);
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
          showFirstRows(name);
          this.openCreated(id);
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
    if (this.connectionFailed) this.explain(normalized);
    const field = this.connectionFailed ? this.wrongField : null;
    // What can be done stands with the reason, below a form that can be long.
    if (!field || this.problem?.id === 'certificate') {
      setTimeout(() =>
        this.host.nativeElement
          .querySelector('[data-testid="service-save-failed"]')
          ?.scrollIntoView?.({ block: 'center' })
      );
      return;
    }
    this.advancedOpen ||= this.advancedFields.some(f => f.name === field);
    // Read out with the field, where the hint now says what is wrong.
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(
          `[data-field="${field}"] :is(input, select)`
        )
        ?.focus()
    );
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

  /** On the new API's own page; Back must not offer its form again. */
  openCreated(id?: number | null): Promise<boolean> {
    return this.router.navigate(id ? ['../', id] : ['../'], {
      relativeTo: this.activatedRoute,
      replaceUrl: true,
    });
  }

  goBack(): void {
    if (this.hasHub) {
      // Cancel: the form goes back to what is saved.
      this.loadService();
      this.serviceForm.markAsPristine();
      this.openSettings(false);
      return;
    }
    this.leave();
  }

  private leave(): Promise<boolean> {
    return this.router.navigate(['../'], { relativeTo: this.activatedRoute });
  }

  deleteApi(): void {
    const { id, name, label } = this.serviceData;
    this.deletion
      .ask(
        {
          id,
          name,
          label,
          message: apiNote(
            this.serviceTypes.find(t => t.name === this.serviceData.type)
              ?.group ?? this.serviceGroup
          ),
        },
        options =>
          this.servicesService.delete(id, {
            ...options,
            snackbarSuccess: 'services.deleteSuccessMsg',
          })
      )
      .subscribe({
        next: () => {
          this.analyticsService.clearCache();
          this.serviceForm.markAsPristine();
          void this.leave();
        },
        // The interceptor has said why.
        error: () => undefined,
      });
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
      .subscribe({
        next: matrix => {
          const granted = matrix.roles.filter(row =>
            Object.values(row.verbs).some(state => state !== 'none')
          ).length;
          this.accessCounts = { granted, total: matrix.roles.length };
        },
        // Without the roles there is no count.
        error: () => undefined,
      });
  }

  onScopeCellClick(event: { roleId: number; verb: ScopeVerb }): void {
    this.dialog.open(DfServiceRoleScopeDialogComponent, {
      ...DF_DIALOG.middle,
      autoFocus: false,
      data: {
        roleId: event.roleId,
        verb: event.verb,
        serviceLabel: this.serviceData?.label || this.serviceData?.name || '',
      },
    });
  }
}

/** The text of a connection, or one with a password in it. */
const isNoName = (text: string): boolean =>
  !!secretsIn(text).length || !!readConnection(text, true);
