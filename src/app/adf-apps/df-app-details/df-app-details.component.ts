import { Clipboard } from '@angular/cdk/clipboard';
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
  inject,
} from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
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
import {
  AlertType,
  DfAlertComponent,
} from 'src/app/shared/components/df-alert/df-alert.component';
import { DfConfirmDialogComponent } from 'src/app/shared/components/df-confirm-dialog/df-confirm-dialog.component';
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
import { generateApiKey } from 'src/app/shared/utilities/hash';
import { AppPayload, AppType } from '../../shared/types/apps';
import { DfKeyPanelComponent } from '../df-key-panel/df-key-panel.component';
import { DfKeyStateComponent } from '../df-key-state/df-key-state.component';

/** One rate limit governing this key's role, resolved to a live meter. */
interface RoleLimitMeter {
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

@Component({
  selector: 'df-app-details',
  templateUrl: './df-app-details.component.html',
  styleUrls: ['./df-app-details.component.scss'],
  standalone: true,
  imports: [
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
    MatIconModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    MatSlideToggleModule,
    TranslocoPipe,
    DfAlertComponent,
    DfDisclosureComponent,
    DfAccessWordsComponent,
    DfKeyPanelComponent,
    DfKeyStateComponent,
    DfScopeMapComponent,
  ],
})
export class DfAppDetailsComponent implements OnInit, HasUnsavedChanges {
  readonly isBuiltIn = isBuiltIn;
  private destroyRef = inject(DestroyRef);
  @ViewChild('nameInput') private nameInput?: ElementRef<HTMLInputElement>;
  @ViewChild('rolesInput') rolesInput: ElementRef<HTMLInputElement>;
  appForm: FormGroup;
  roles: RoleType[] = [];
  filteredRoles: RoleType[] = [];

  trackById = (_: number, item: { id: number }): number => item.id;
  editApp: AppType;
  urlOrigin: string;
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
  access: RoleAccess | null = null;
  /** Counts up when the role may have changed on the server. */
  version = 0;
  /** A GET the key can make. */
  sample: string | null = null;
  saving = false;
  /** What the form said when it was opened or saved. */
  private untouched = '';
  roleLimits: RoleLimitMeter[] = [];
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
  private allLimits: LimitType[] = [];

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
    private clipboard: Clipboard,
    private dialog: MatDialog
  ) {
    this.urlOrigin = window.location.origin;

    this.appForm = this.fb.group({
      name: ['', Validators.required],
      description: [''],
      defaultRole: [null],
      active: [true],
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
      this.filteredRoles = roles.resource || [];
      this.editApp = appData || null;
    });
    if (this.editApp) {
      this.snackbarService.setSnackbarLastEle(this.editApp.name, true);
      this.appForm.patchValue({
        name: this.editApp.name,
        description: this.editApp.description,
        defaultRole: this.editApp.roleByRoleId,
        active: this.editApp.isActive,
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
        this.access = null;
        this.recomputeRoleLimits();
      }
    );
    this.untouched = this.state();
    if (!this.editApp) {
      this.preselectRole();
      // After the page has moved the focus.
      setTimeout(() => this.nameInput?.nativeElement.focus());
    }
    this.loadMetering();
    // Search asks for it, also while this page is open.
    this.activatedRoute.queryParamMap
      ?.pipe(
        filter(query => !!this.editApp && query.has('replace')),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => {
        // A dialog closes when the address changes, so that comes first.
        void this.router
          .navigate([], {
            relativeTo: this.activatedRoute,
            queryParams: { replace: null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
          })
          .then(() => {
            if (!isBuiltIn(this.editApp)) this.refreshApiKey();
          });
      });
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
   *  cap + live counter) and this key's slice of the AI usage aggregate. Both
   *  degrade silently to an honest empty. */
  private loadMetering(): void {
    this.limitService
      .getAll<GenericListResponse<LimitType>>({
        limit: 0,
        related: 'limit_cache_by_limit_id',
        errorHandling: 'silent',
      })
      .pipe(
        catchError(() =>
          of({
            resource: [],
            meta: { count: 0 },
          } as GenericListResponse<LimitType>)
        )
      )
      .subscribe(res => {
        this.allLimits = res.resource ?? [];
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
    this.roleLimits = this.allLimits
      .filter(l => l.isActive && l.roleId === roleId)
      .map(l => this.toMeter(l))
      .filter((m): m is RoleLimitMeter => m !== null);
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
    return [this.urlOrigin, ...parts]
      .filter(Boolean)
      .map(part => part.replace(/^\/+|\/+$/g, ''))
      .join('/');
  }

  copyAppUrl() {
    if (this.clipboard.copy(this.appUrl)) {
      this.snackbarService.openSnackBar('apps.key.urlCopied', 'success');
    }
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
        },
        error: () => undefined,
      });
  }

  goBack() {
    this.router.navigate(['../'], { relativeTo: this.activatedRoute });
  }

  save() {
    if (this.saving) return;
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
      // A saved key is stopped and started by its own button.
      ...(this.editApp ? {} : { is_active: this.appForm.value.active }),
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

  refreshApiKey() {
    this.dialog
      .open(DfConfirmDialogComponent, {
        data: {
          title: 'apps.key.replaceTitle',
          message: this.editApp.isActive
            ? 'apps.key.replaceMessage'
            : 'apps.key.replaceStopped',
          confirm: 'apps.key.replace',
          item: this.editApp.name,
          destructive: true,
        },
      })
      .afterClosed()
      .pipe(
        filter(Boolean),
        switchMap(() => {
          const apiKey = generateApiKey();
          return this.appsService
            .update(
              this.editApp.id,
              { apiKey },
              { snackbarSuccess: 'apps.key.replaced' }
            )
            .pipe(map(() => apiKey));
        })
      )
      .subscribe(apiKey => (this.editApp = { ...this.editApp, apiKey }));
  }
}
