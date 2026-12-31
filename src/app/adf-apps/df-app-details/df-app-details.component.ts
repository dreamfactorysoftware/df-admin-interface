import { TextFieldModule } from '@angular/cdk/text-field';
import {
  CurrencyPipe,
  DecimalPipe,
  NgFor,
  NgIf,
  NgTemplateOutlet,
} from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Inject,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { DfRulesService } from 'src/app/shared/rules/df-rules.service';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import {
  catchError,
  filter,
  map,
  of,
  switchMap,
  throwError,
  finalize,
} from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { UsageService, n } from 'src/app/adf-ai-usage/services/usage.service';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallerValuesComponent } from 'src/app/shared/access/df-caller-values.component';
import type { Who } from 'src/app/shared/access/real-values';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { CallFilter } from 'src/app/shared/calls/calls.types';
import { daysAgo } from 'src/app/shared/calls/df-call-counts.service';
import { KEY_CALL_DAYS, sinceKey } from '../df-manage-apps/key-calls.service';
import { DfCallsComponent } from 'src/app/shared/calls/df-calls.component';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { onlyThese } from 'src/app/shared/setup/setup.logic';
import { SetupLink } from 'src/app/shared/setup/setup.types';
import { sharedWith } from 'src/app/shared/access/sharing';
import {
  AlertType,
  DfAlertComponent,
} from 'src/app/shared/components/df-alert/df-alert.component';
import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import { DfCopyComponent } from 'src/app/shared/components/df-copy/df-copy.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import {
  DfAccessWordsComponent,
  RoleAccess,
} from 'src/app/shared/components/df-scope-map/df-access-words.component';
import {
  DfScopeMapComponent,
  ScopeMapSummary,
} from 'src/app/shared/components/df-scope-map/df-scope-map.component';
import {
  APP_SERVICE_TOKEN,
  LIMIT_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
  SERVICE_TYPE_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { HasUnsavedChanges } from 'src/app/shared/guards/unsaved-changes.guard';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfScopeService } from 'src/app/shared/services/df-scope.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import {
  GenericCreateResponse,
  GenericListResponse,
} from 'src/app/shared/types/generic-http';
import { LimitType } from 'src/app/shared/types/limit';
import { RoleType } from 'src/app/shared/types/role';
import { ROUTES } from 'src/app/shared/types/routes';
import { Service, ServiceType } from 'src/app/shared/types/service';
import {
  applyServerErrorsToForm,
  normalizeError,
} from 'src/app/shared/utilities/app-error';
import { isBuiltIn } from 'src/app/shared/utilities/built-in-key';
import { AppPayload, AppType } from '../../shared/types/apps';
import { DfKeyControlService } from '../key-control/df-key-control.service';
import { DfKeyAddressesComponent } from '../df-key-addresses/df-key-addresses.component';
import {
  DfKeyHandoverDialogComponent,
  HandoverData,
} from '../df-key-handover/df-key-handover-dialog.component';
import {
  DfKeyTextsDialogComponent,
  KeyTextsData,
} from '../df-key-handover/df-key-texts-dialog.component';
import type { KeyLink } from 'src/app/shared/key-link/df-key-links.service';
import { DfKeyLinkListComponent } from 'src/app/shared/key-link/df-key-link-list.component';
import { noLimits } from 'src/app/adf-limits/types';
import { DfCallProofComponent } from 'src/app/adf-activity/df-call-proof.component';
import { DfKeyOwnerComponent } from '../df-key-owner/df-key-owner.component';
import { DfKeyPanelComponent } from '../df-key-panel/df-key-panel.component';
import { DfKeyStateComponent } from '../df-key-state/df-key-state.component';

/** One rate limit governing this key's role, resolved to a live meter. */
interface RoleLimitMeter {
  id: number;
  name: string;
  consumed: number;
  cap: number;
  ratio: number;
  period: string;
  variant: 'ok' | 'warning' | 'danger';
  label: string;
}

/** This key's 30-day usage, from the AI usage aggregate. */
interface KeyUsage {
  tokens: number;
  spend: number;
  requests: number;
}

/** What the address can ask this page to do. Whatever takes something away
 *  asks first. */
const ASKED_FOR = ['replace', 'delete', 'stop', 'start', 'copy'] as const;

@Component({
  selector: 'df-app-details',
  templateUrl: './df-app-details.component.html',
  styleUrls: ['./df-app-details.component.scss'],
  standalone: true,
  imports: [
    DfCallerValuesComponent,
    MatDialogModule,
    CurrencyPipe,
    DecimalPipe,
    NgFor,
    NgIf,
    NgTemplateOutlet,
    ReactiveFormsModule,
    RouterLink,
    TextFieldModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    DfCopyComponent,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    TranslocoPipe,
    DfAlertComponent,
    DfDisclosureComponent,
    DfAccessWordsComponent,
    DfCallProofComponent,
    DfCallsComponent,
    DfKeyOwnerComponent,
    DfKeyAddressesComponent,
    DfKeyLinkListComponent,
    DfKeyPanelComponent,
    DfKeyStateComponent,
    DfScopeMapComponent,
  ],
})
export class DfAppDetailsComponent implements OnInit, HasUnsavedChanges {
  readonly isBuiltIn = isBuiltIn;
  private destroyRef = inject(DestroyRef);
  private keyControl = inject(DfKeyControlService);
  private callers = inject(DfCallersService);
  private server = inject(DfServerAddressService);
  private rules = inject(DfRulesService);
  private reached = signal<readonly string[]>([]);
  /** Paid databases it reaches, in which nobody has looked. */
  readonly unsearched = computed(() =>
    this.rules
      .unsearched(this.reached())
      .map(({ label }) => label)
      .join(', ')
  );
  @ViewChild('nameInput') private nameInput?: ElementRef<HTMLInputElement>;
  @ViewChild(DfKeyStateComponent) private keyState?: DfKeyStateComponent;
  @ViewChild(DfKeyPanelComponent) private keyPanel?: DfKeyPanelComponent;
  @ViewChild(DfAccessWordsComponent) private words?: DfAccessWordsComponent;
  @ViewChild('rolesInput') rolesInput: ElementRef<HTMLInputElement>;
  appForm: FormGroup;
  roles: RoleType[] = [];
  /** The roles could not be read, so an empty list says nothing. */
  rolesFailed = false;
  filteredRoles: RoleType[] = [];

  trackById = (_: number, item: { id: number }): number => item.id;
  editApp: AppType;
  /** The key, as the switch for its values asks for it. */
  keyWho: Who | null = null;
  /** File services an app can be stored on. Loaded when that is chosen. */
  fileServices: Service[] = [];
  /** Hosting is rarely used with a key; it opens when set, or when it has a
   *  field to correct. */
  hostingOpen = false;
  alertMsg = '';
  showAlert = false;
  alertType: AlertType = 'error';

  /** The role picked in the form, not the saved one: reach and limits follow
   *  the choice. */
  selectedRoleId: number | null = null;
  reachSummary: ScopeMapSummary | null = null;
  /** What that role allows, in words. */
  /** By the saved role: another one that is only chosen changes nothing yet. */
  access: { roleId: number; is: RoleAccess } | null = null;
  accessFailed = false;
  /** Counts up when the role may have changed on the server. */
  version = 0;
  callFilter: CallFilter = {};
  callsVersion = 0;
  /** The server keeps single calls; null until it has answered. */
  callsListed: boolean | null = null;
  /** A GET the key can make. */
  sample: string | null = null;
  /** The newest link to the key. */
  link: KeyLink | null = null;
  saving = false;
  /** What the form said when it was opened or saved. */
  private untouched = '';
  /** There is something to save. */
  dirty = false;
  roleLimits: RoleLimitMeter[] = [];
  /** One limit opens itself, several the list with just these. */
  limitsLink: SetupLink = { path: '' };
  /** It was made a moment ago. */
  readonly fresh = !!window.history.state?.fresh;
  /** The other keys with the chosen role. */
  sharedWith = '';
  private keys: Caller[] = [];
  /** 30 days of AI usage, or null when there was none. */
  keyUsage: KeyUsage | null = null;
  readonly limitsRoute = `/${ROUTES.API_SECURITY}/${ROUTES.RATE_LIMITING}`;
  readonly rolesRoute = `/${ROUTES.API_CONNECTIONS}/${ROUTES.ROLE_BASED_ACCESS}`;
  readonly createRoleRoute = [
    '/',
    ROUTES.API_CONNECTIONS,
    ROUTES.ROLE_BASED_ACCESS,
    ROUTES.CREATE,
  ];
  /** Undefined while they are read, null when they could not be. */
  allLimits: LimitType[] | null | undefined;

  constructor(
    private fb: FormBuilder,
    @Inject(APP_SERVICE_TOKEN)
    private appsService: DfBaseCrudService,
    @Inject(LIMIT_SERVICE_TOKEN)
    private limitService: DfBaseCrudService,
    private usageService: UsageService,
    private activatedRoute: ActivatedRoute,
    private router: Router,
    private snackbarService: DfSnackbarService,
    @Inject(SERVICES_SERVICE_TOKEN)
    private servicesService: DfBaseCrudService,
    @Inject(SERVICE_TYPE_SERVICE_TOKEN)
    private serviceTypeService: DfBaseCrudService,
    private scopeService: DfScopeService,
    private dialog: MatDialog
  ) {
    this.appForm = this.fb.group({
      name: ['', Validators.required],
      description: [''],
      defaultRole: [null],
      appLocation: ['0'], // "type" property
      storageServiceId: [null], // type 1
      storageContainer: ['applications'], // type 1
      path: [''], // type 1, 3
      url: [''], // type 2
    });
  }

  ngOnInit(): void {
    this.activatedRoute.data.subscribe(({ roles, appData }) => {
      this.roles = roles.resource || [];
      this.rolesFailed = !!roles['__error'];
      this.filteredRoles = roles.resource || [];
      this.editApp = appData || null;
      this.keyWho = this.editApp ? { key: this.editApp.id } : null;
      // The calls that are counted above; tests have a number of their own.
      this.callFilter = {
        appId: this.editApp?.id,
        since: sinceKey(
          daysAgo(KEY_CALL_DAYS),
          parseDfDate(this.editApp?.createdDate)
        ),
        console: false,
      };
    });
    if (this.editApp) {
      this.snackbarService.setSnackbarLastEle(this.editApp.name, true);
      this.appForm.patchValue({
        name: this.editApp.name,
        description: this.editApp.description,
        defaultRole: this.editApp.roleByRoleId,
        appLocation: `${this.editApp.type}`,
        storageServiceId: this.editApp.storageServiceId,
        storageContainer: this.editApp.storageContainer,
        path: this.editApp.path,
        url: this.editApp.url,
      });
    }

    this.appForm.controls['appLocation'].valueChanges.subscribe(value =>
      this.onLocationChange(value)
    );
    this.hostingOpen = this.appForm.value.appLocation !== '0';
    if (this.appForm.value.appLocation === '1') this.loadFileServices();

    this.selectedRoleId = this.editApp?.roleId ?? null;
    this.appForm.controls['defaultRole'].valueChanges.subscribe(
      (role: RoleType | null) => {
        this.selectedRoleId = role?.id ?? null;
        this.nameOthers();
        this.recomputeRoleLimits();
      }
    );
    this.untouched = this.state();
    this.appForm.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => (this.dirty = this.hasUnsavedChanges()));
    if (!this.editApp) {
      this.preselectRole();
      // After the page has moved the focus.
      setTimeout(() => this.nameInput?.nativeElement.focus());
    }
    this.loadMetering();
    if (this.editApp) this.server.load().subscribe();
    this.callers
      .all()
      .pipe(
        catchError(() => of([])),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(keys => {
        this.keys = keys;
        this.nameOthers();
      });
    // Search asks for it, also while this page is open.
    this.activatedRoute.queryParamMap
      ?.pipe(
        map(query => ASKED_FOR.find(action => query.has(action))),
        filter(action => !!this.editApp && !!action),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(action => {
        // A dialog closes when the address changes, so that comes first.
        void this.router
          .navigate([], {
            relativeTo: this.activatedRoute,
            queryParams: {
              replace: null,
              delete: null,
              stop: null,
              start: null,
              copy: null,
            },
            queryParamsHandling: 'merge',
            replaceUrl: true,
          })
          .then(() => {
            if (isBuiltIn(this.editApp)) return;
            if (action === 'delete') this.deleteKey();
            else if (action === 'replace') this.refreshApiKey();
            else if (action === 'copy') this.openTexts();
            else if (this.editApp.isActive === (action === 'stop')) {
              this.keyState?.toggle();
            }
          });
      });
  }

  private nameOthers(): void {
    this.sharedWith = sharedWith(
      this.keys,
      this.selectedRoleId,
      this.editApp?.id
    );
  }

  /** Setup links open this form for one role. An id that is not a role changes
   *  nothing. */
  private preselectRole(): void {
    const id = Number(
      this.activatedRoute.snapshot?.queryParamMap?.get('role') ?? NaN
    );
    const role = this.roles.find(option => option.id === id);
    if (role) this.appForm.patchValue({ defaultRole: role, appLocation: '0' });
  }

  /** Only the fields of the chosen location have to be filled in. */
  private onLocationChange(value: string): void {
    const { path, url, storageServiceId } = this.appForm.controls;
    path.setValidators(value === '3' ? [Validators.required] : null);
    url.setValidators(value === '2' ? [Validators.required] : null);
    storageServiceId.setValidators(
      value === '1' ? [Validators.required] : null
    );
    [path, url, storageServiceId].forEach(control =>
      control.updateValueAndValidity()
    );
    if (value === '1') this.loadFileServices();
  }

  private loadFileServices(): void {
    if (this.fileServices.length) return;
    this.serviceTypeService
      .getAll<GenericListResponse<ServiceType>>({
        fields: 'name',
        additionalParams: [{ key: 'group', value: 'File' }],
      })
      .pipe(
        switchMap(types =>
          this.servicesService.getAll<GenericListResponse<Service>>({
            fields: 'id,name,label',
            sort: 'name',
            filter: `type in ("${types.resource.map(t => t.name).join('","')}")`,
          })
        )
      )
      .subscribe(({ resource }) => {
        this.fileServices = resource;
        const storage = this.appForm.controls['storageServiceId'];
        if (storage.value === null && resource.length) {
          storage.setValue(resource[0].id);
        }
      });
  }

  /** Pull the two real metering sources once: the rate-limit list (for the
   *  cap + live counter) and this key's slice of the AI usage aggregate. The
   *  page says when the limits could not be read; the usage is left out. */
  private loadMetering(): void {
    this.limitService
      .getAll<GenericListResponse<LimitType>>({
        limit: 0,
        related: 'limit_cache_by_limit_id',
        errorHandling: 'silent',
      })
      .pipe(catchError(error => noLimits<LimitType>(error)))
      .subscribe(res => {
        this.allLimits = res && (res.resource ?? []);
        this.recomputeRoleLimits();
      });

    if (this.editApp?.id != null) {
      const appId = this.editApp.id;
      this.usageService
        .loadAll('30d')
        .pipe(catchError(() => of(null)))
        .subscribe(bundle => {
          const row = bundle?.raw.by_app?.find(r => r.app_id === appId);
          this.keyUsage = row
            ? {
                tokens: n(row.input_tokens) + n(row.output_tokens),
                spend: n(row.cost_usd),
                requests: n(row.requests),
              }
            : null;
        });
    }
  }

  /** Resolve every active rate limit bound to the selected role into a live
   *  meter. Consumed and cap both come off the limit cache counter. */
  private recomputeRoleLimits(): void {
    const roleId = this.selectedRoleId;
    if (roleId == null) {
      this.roleLimits = [];
      return;
    }
    this.roleLimits = (this.allLimits ?? [])
      .filter(l => l.isActive && l.roleId === roleId)
      .map(l => this.toMeter(l))
      .filter((m): m is RoleLimitMeter => m !== null);
    this.limitsLink =
      this.roleLimits.length === 1
        ? { path: `${this.limitsRoute}/${this.roleLimits[0].id}` }
        : { path: this.limitsRoute, query: onlyThese(this.roleLimits) };
  }

  private toMeter(limit: LimitType): RoleLimitMeter | null {
    const cache = limit.limitCacheByLimitId?.[0];
    const cap = cache?.max ?? limit.rate;
    if (!cap || cap <= 0) {
      return null;
    }
    const consumed = cache?.attempts ?? 0;
    const ratio = Math.max(0, Math.min(1, consumed / cap));
    let variant: 'ok' | 'warning' | 'danger' = 'ok';
    if (ratio >= 0.9) {
      variant = 'danger';
    } else if (ratio >= 0.75) {
      variant = 'warning';
    }
    return {
      id: limit.id,
      name: limit.name,
      consumed,
      cap,
      ratio,
      period: limit.period,
      variant,
      label: `${consumed} / ${cap}`,
    };
  }

  filter(): void {
    const filterValue = this.rolesInput.nativeElement.value.toLowerCase();
    this.filteredRoles = this.roles.filter(o =>
      o.name.toLowerCase().includes(filterValue)
    );
  }

  displayFn(role: RoleType): string {
    return role && role.name ? role.name : '';
  }

  /** Where the app opens; the server builds its launch URL the same way. */
  get appUrl(): string {
    const { appLocation, storageServiceId, storageContainer, path } =
      this.appForm.value;
    const service = this.fileServices.find(({ id }) => id === storageServiceId);
    const parts =
      appLocation === '1' ? [service?.name, storageContainer, path] : [path];
    return [this.server.origin(), ...parts]
      .filter(Boolean)
      .map(part => part.replace(/^\/+|\/+$/g, ''))
      .join('/');
  }

  triggerAlert(type: AlertType, msg: string) {
    this.alertType = type;
    this.alertMsg = msg;
    this.showAlert = true;
  }

  /** What a save would send, to tell whether anything was changed. */
  private state(): string {
    const { defaultRole, description, ...rest } = this.appForm.getRawValue();
    return JSON.stringify({
      ...rest,
      role: defaultRole?.id ?? null,
      description: description ?? '',
    });
  }

  hasUnsavedChanges(): boolean {
    return this.state() !== this.untouched;
  }

  /** Reads the key again after a change on the server. What is typed into the
   *  form stays. */
  reload(): void {
    this.scopeService.refresh();
    this.appsService
      .get<AppType>(this.editApp.id, {
        related: 'role_by_role_id',
        fields: '*',
        showSpinner: false,
        errorHandling: 'silent',
      })
      .subscribe({
        next: app => {
          this.editApp = app;
          this.version++;
          this.callsVersion++;
        },
        error: () => undefined,
      });
  }

  goBack() {
    this.router.navigate(['../'], { relativeTo: this.activatedRoute });
  }

  save() {
    if (this.saving || (this.editApp && !this.hasUnsavedChanges())) return;
    if (this.appForm.invalid) {
      this.appForm.markAllAsTouched();
      const { path, url, storageServiceId } = this.appForm.controls;
      if (path.invalid || url.invalid || storageServiceId.invalid) {
        this.hostingOpen = true;
      }
      return;
    }
    this.showAlert = false;
    const payload: Partial<AppPayload> = {
      name: this.appForm.value.name,
      description: this.appForm.value.description,
      type: this.appForm.value.appLocation,
      role_id: this.appForm.value.defaultRole
        ? this.appForm.value.defaultRole.id
        : null,
      // A new key works; a saved one is stopped and started by its own button.
      ...(this.editApp ? {} : { is_active: true }),
      url:
        this.appForm.value.appLocation === '2' ? this.appForm.value.url : null,
      storage_service_id:
        this.appForm.value.appLocation === '1'
          ? this.appForm.value.storageServiceId
          : null,
      storage_container:
        this.appForm.value.appLocation === '1'
          ? this.appForm.value.storageContainer
          : null,
      path:
        this.appForm.value.appLocation === '1' ||
        this.appForm.value.appLocation === '3'
          ? this.appForm.value.path
          : null,
    };
    this.saving = true;
    if (this.editApp) {
      this.appsService
        .update(this.editApp.id, payload, {
          errorHandling: 'toast-off',
          snackbarSuccess: 'apps.updateSuccess',
        })
        .pipe(
          catchError(err => this.showErrors(err)),
          finalize(() => (this.saving = false))
        )
        .subscribe(() => {
          this.untouched = this.state();
          this.dirty = false;
          const { name } = this.appForm.value;
          this.snackbarService.setPageLabel(this.router.url, name, name);
          this.reload();
        });
    } else {
      this.appsService
        .create<GenericCreateResponse>(
          { resource: [payload] },
          {
            errorHandling: 'toast-off',
            snackbarSuccess: 'apps.createSuccess',
            fields: '*',
            related: 'role_by_role_id',
          }
        )
        .pipe(
          catchError(err => this.showErrors(err)),
          finalize(() => (this.saving = false))
        )
        .subscribe(response => {
          this.untouched = this.state();
          this.scopeService.refresh();
          // The key is on the page of the new record.
          this.router.navigate(['../', response.resource[0].id], {
            relativeTo: this.activatedRoute,
            // The page begins with the first call.
            state: { fresh: true },
          });
        });
    }
  }

  /** At the field where one can be named, next to the save button otherwise. */
  private showErrors(err: unknown) {
    const e = normalizeError(err);
    const rest = applyServerErrorsToForm(this.appForm, e);
    if (rest.length || !e.fields.length) {
      this.triggerAlert('error', rest.length ? rest.join('\n') : e.message);
    }
    return throwError(() => e);
  }

  refreshApiKey(leaked = false): void {
    const { apiKey: oldKey } = this.editApp;
    this.keyControl.replace(this.editApp, leaked).subscribe({
      next: ({ apiKey, hours }) => {
        this.editApp = { ...this.editApp, apiKey, isActive: true };
        // The page has to have the new key before it is tried.
        setTimeout(() => {
          this.keyState?.showReplaced(hours ? null : oldKey, this.editApp);
          this.reload();
        });
      },
      // The interceptor has said what went wrong.
      error: () => undefined,
    });
  }

  /** Null for a key without a role, and while it is read. */
  get savedAccess(): RoleAccess | null {
    const { access } = this;
    return access && access.roleId === this.editApp?.roleId ? access.is : null;
  }

  noteAccess(is: RoleAccess): void {
    const roleId = this.selectedRoleId;
    if (roleId === null || roleId !== this.editApp?.roleId) return;
    this.access = { roleId, is };
    this.reached.set(is.apis.flatMap(({ name }) => (name ? [name] : [])));
    this.accessFailed = false;
  }

  readAccessAgain(): void {
    this.accessFailed = false;
    this.words?.again();
  }

  /** Its hand-over was put off until the address is known. */
  get waits(): boolean {
    return this.server.waiting().includes(this.editApp?.id);
  }

  /** Whoever built with it knows how; null while that is read. */
  hasCalls(word?: string): boolean | null {
    return word
      ? ['working', 'some', 'partly', 'refused', 'stoppedCalled'].includes(word)
      : null;
  }

  /** How to call with a stopped key is of no use before it is started. */
  wasCalled(key: DfKeyStateComponent): boolean | null {
    return !this.editApp.isActive && !key.startsNext()
      ? true
      : this.hasCalls(key.state()?.word);
  }

  /** What to copy for a key that nobody has called with, or for others. */
  openTexts(first?: 'developer'): void {
    this.dialog.open<DfKeyTextsDialogComponent, KeyTextsData>(
      DfKeyTextsDialogComponent,
      {
        ...DF_DIALOG.middle,
        autoFocus: 'dialog',
        data: {
          name: this.editApp.name,
          apiKey: this.editApp.apiKey,
          keyId: this.editApp.id,
          texts: () => {
            const texts = this.keyPanel?.texts() ?? [];
            return first ? texts.filter(({ id }) => id === first) : texts;
          },
          lacks: () => this.keyPanel?.lacks ?? null,
          again: () => this.readAccessAgain(),
          waits: () => !this.hasCalls(this.keyState?.state()?.word),
          copied: () => this.keyState?.noteCopied(),
        },
      }
    );
  }

  /** The sheet for whoever has to use the new key. */
  handOver(active = this.editApp.isActive): void {
    // Nobody has an older one, so everything has to be said.
    if (!this.keyState?.way()) {
      this.openTexts('developer');
      return;
    }
    this.dialog.open<DfKeyHandoverDialogComponent, HandoverData>(
      DfKeyHandoverDialogComponent,
      {
        ...DF_DIALOG.middle,
        autoFocus: 'dialog',
        data: {
          name: this.editApp.name,
          apiKey: this.editApp.apiKey,
          keyId: this.editApp.id,
          active,
          oldUntil: this.keyState?.oldUntil(),
          copied: () => this.keyState?.noteCopied(),
        },
      }
    );
  }

  private deleteKey(): void {
    const { id, name, apiKey, isActive: active } = this.editApp;
    this.keyControl.delete({ id, name, apiKey, active }).subscribe({
      next: done => {
        if (done === 'stopped') {
          this.reload();
          return;
        }
        // What was typed goes with the key.
        this.untouched = this.state();
        this.router.navigate(['../'], { relativeTo: this.activatedRoute });
      },
      // The interceptor has said what went wrong.
      error: () => undefined,
    });
  }

  /** Goes to the copy, which has a key of its own. */
  duplicate(): void {
    this.keyControl.duplicate(this.editApp.id).subscribe({
      next: id =>
        this.router.navigate(['../', id], {
          relativeTo: this.activatedRoute,
          state: { fresh: true },
        }),
      // The interceptor has said what went wrong.
      error: () => undefined,
    });
  }
}
