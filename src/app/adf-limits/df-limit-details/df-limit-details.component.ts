import { Component, Inject, OnInit, inject } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  Validators,
  ReactiveFormsModule,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, debounceTime, of, take, throwError } from 'rxjs';
import {
  applyServerErrorsToForm,
  normalizeError,
} from 'src/app/shared/utilities/app-error';
import { fieldError } from '../../adf-config/form-errors';
import { RoleType } from 'src/app/shared/types/role';
import { HasUnsavedChanges } from 'src/app/shared/guards/unsaved-changes.guard';
import { AlertType } from 'src/app/shared/components/df-alert/df-alert.component';

import { LIMIT_TYPES } from '../types';
import {
  LimitType,
  CreateLimitPayload,
  UpdateLimitPayload,
} from 'src/app/shared/types/limit';
import { UserProfile } from 'src/app/shared/types/user';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatOptionModule } from '@angular/material/core';
import { NgFor, NgIf } from '@angular/common';
import { MatSelectModule } from '@angular/material/select';
import { MatInputModule } from '@angular/material/input';
import { TextFieldModule } from '@angular/cdk/text-field';
import { MatFormFieldModule } from '@angular/material/form-field';
import { DfAlertComponent } from '../../shared/components/df-alert/df-alert.component';
import { LIMIT_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { sharedWith } from 'src/app/shared/access/sharing';
import {
  GenericCreateResponse,
  GenericUpdateResponse,
} from 'src/app/shared/types/generic-http';
import { Service } from 'src/app/shared/types/service';
import { DfRehearsalComponent } from 'src/app/shared/rehearsal/df-rehearsal.component';
import { DfRehearsalSinceComponent } from 'src/app/shared/rehearsal/df-rehearsal-since.component';
import { DfRehearsalService } from 'src/app/shared/rehearsal/df-rehearsal.service';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { pressId } from 'src/app/shared/interceptors/change-id.interceptor';
import { watchedAfter } from 'src/app/shared/rehearsal/watched-after';
import type {
  Rehearsal,
  RehearsalRequest,
  Watched,
} from 'src/app/shared/rehearsal/rehearsal.types';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';

type Target = 'serviceId' | 'roleId' | 'userId' | 'endpoint';

/** What each limit type needs to know besides the rate. */
const TARGETS: Record<string, Target[]> = {
  instance: [],
  'instance.user': ['userId'],
  'instance.each_user': [],
  'instance.service': ['serviceId'],
  'instance.role': ['roleId'],
  'instance.user.service': ['serviceId', 'userId'],
  'instance.each_user.service': ['serviceId'],
  'instance.service.endpoint': ['serviceId', 'endpoint'],
  'instance.user.service.endpoint': ['serviceId', 'endpoint', 'userId'],
  'instance.each_user.service.endpoint': ['serviceId', 'endpoint'],
};
const ALL_TARGETS: Target[] = ['serviceId', 'roleId', 'userId', 'endpoint'];

/** What the limit is for stands in its field with its number where the list
 *  does not have it: an empty field reads as if nothing was chosen. */
const listed = <T extends { id: number; name: string }>(
  all: T[] = [],
  id: number | null
): T[] =>
  !id || all.some(one => one.id === id)
    ? all
    : [...all, { id, name: `#${id}` } as T];

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-limit',
  templateUrl: './df-limit-details.component.html',
  styles: [
    '.counts { margin: 0; color: var(--df-text-2); }',
    '.rehearsal { display: block; margin-top: var(--df-gap-block); max-width: var(--df-measure); }',
    '.rehearsal:empty { display: none; }',
    '.df-actions { max-width: var(--df-measure); }',
  ],
  standalone: true,
  imports: [
    DfAlertComponent,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    NgFor,
    MatOptionModule,
    NgIf,
    MatCheckboxModule,
    MatButtonModule,
    TranslocoPipe,
    TextFieldModule,
    DfRehearsalComponent,
    DfRehearsalSinceComponent,
  ],
})
export class DfLimitDetailsComponent implements OnInit, HasUnsavedChanges {
  readonly limitTypes = LIMIT_TYPES;
  readonly limitPeriods = [
    { value: 'minute', label: 'limits.limitPeriods.minute' },
    { value: 'hour', label: 'limits.limitPeriods.hour' },
    { value: 'day', label: 'limits.limitPeriods.day' },
    { value: '7-day', label: 'limits.limitPeriods.week' },
    { value: '30-day', label: 'limits.limitPeriods.30Days' },
  ];
  readonly verbs = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

  formGroup: FormGroup;

  limitTypeToEdit: LimitType | null = null;

  roleDropdownOptions: RoleType[] = [];
  userDropdownOptions: UserProfile[] = [];
  serviceDropdownOptions: Service[] = [];

  trackById = (_: number, item: { id: number }): number => item.id;
  trackByValue = (_: number, item: { value: string }): string => item.value;

  alertMsg = '';
  showAlert = false;
  alertType: AlertType = 'error';

  type = 'create';

  private callers = inject(DfCallersService);
  private calls = inject(DfCallsService);
  private keys: Caller[] = [];
  /** The keys of the chosen role: they use up one limit together. */
  sharing = '';
  private rehearsal = inject(DfRehearsalService);
  /** The limit as it would be; null while it is not complete, switched off or
   *  as it is saved. */
  change: RehearsalRequest | null = null;
  rehearsed: Rehearsal | null = null;
  /** Whose calls came since it was made, on the page it leads to. */
  readonly watched: Watched | null = window.history.state?.watched ?? null;
  private asSaved = '';

  constructor(
    @Inject(LIMIT_SERVICE_TOKEN)
    private limitService: DfBaseCrudService,
    private router: Router,
    private activatedRoute: ActivatedRoute,
    private translateService: TranslocoService,
    private formBuilder: FormBuilder,
    private snackbarService: DfSnackbarService
  ) {
    this.formGroup = this.formBuilder.group({
      limitName: ['', Validators.required],
      description: [''],
      limitType: ['instance', Validators.required],
      limitRate: [
        null,
        [Validators.required, Validators.min(1), Validators.pattern(/^\d+$/)],
      ],
      limitPeriod: ['minute', Validators.required],
      verb: [null],
      active: [true],
    });
  }

  ngOnInit(): void {
    this.callers
      .all()
      .pipe(
        catchError(() => of([])),
        untilDestroyed(this)
      )
      .subscribe(keys => {
        this.keys = keys;
        this.nameKeys();
      });
    this.formGroup.valueChanges.subscribe(() => this.nameKeys());
    this.formGroup.controls['limitType'].valueChanges.subscribe(type =>
      this.showTargets(type)
    );
    this.activatedRoute.data.subscribe(
      ({ data, type, services, users, roles }) => {
        this.type = type;
        this.serviceDropdownOptions = services.resource;
        this.userDropdownOptions = users.resource;
        this.roleDropdownOptions = roles.resource;
        if (type === 'edit') {
          const { serviceId, userId, roleId } = data as LimitType;
          this.serviceDropdownOptions = listed(services.resource, serviceId);
          this.userDropdownOptions = listed(users.resource, userId);
          this.roleDropdownOptions = listed(roles.resource, roleId);
          this.edit(data as LimitType);
        } else {
          this.preselectService();
          this.preselectRole();
        }
        this.asSaved = type === 'edit' ? JSON.stringify(this.limit()) : '';
        this.rehearse();
      }
    );
    this.formGroup.valueChanges
      .pipe(debounceTime(300), untilDestroyed(this))
      .subscribe(() => this.rehearse());
  }

  /** What the server needs to know of it, to look at the calls on record. */
  private limit(): Record<string, unknown> | null {
    const { formGroup } = this;
    const value = formGroup.value;
    const targets = TARGETS[value.limitType] ?? [];
    if (
      !value.active ||
      formGroup.controls['limitRate'].invalid ||
      targets.some(name => !value[name])
    ) {
      return null;
    }
    return {
      type: value.limitType,
      rate: Number(value.limitRate),
      period: value.limitPeriod,
      verb: value.verb ?? null,
      ...Object.fromEntries(targets.map(name => [name, value[name]])),
    };
  }

  private rehearse(): void {
    const limit = this.limit();
    this.change =
      limit && JSON.stringify(limit) !== this.asSaved ? { limit } : null;
  }

  private nameKeys(): void {
    this.sharing = sharedWith(this.keys, this.formGroup.value.roleId || null);
  }

  private edit(limit: LimitType): void {
    this.limitTypeToEdit = limit;
    this.snackbarService.setSnackbarLastEle(limit.name, true);
    // The type first: it decides which of the other fields exist.
    this.formGroup.patchValue({ limitType: limit.type });
    this.formGroup.patchValue({
      limitName: limit.name,
      serviceId: limit.serviceId,
      roleId: limit.roleId,
      userId: limit.userId,
      limitRate: limit.rate,
      // One limit answers with the number of the first period, a list with
      // its name.
      limitPeriod: limit.period || 'minute',
      active: limit.isActive,
      description: limit.description,
      endpoint: limit.endpoint,
      verb: limit.verb || null,
    });
  }

  /** Setup links open this form for one service (?service=<id>). */
  private preselectService(): void {
    const id = Number(
      this.activatedRoute.snapshot?.queryParamMap?.get('service')
    );
    const service = this.serviceDropdownOptions.find(s => s.id === id);
    if (!service) return;
    this.formGroup.patchValue({ limitType: 'instance.service' });
    this.formGroup.patchValue({
      serviceId: service.id,
      limitRate: 1000,
      limitPeriod: 'minute',
    });
    this.translateService
      .selectTranslate('suggestedLimitName', {
        service: service.label || service.name,
      })
      .pipe(take(1))
      .subscribe(limitName => this.formGroup.patchValue({ limitName }));
  }

  /** The pages of a key and of a role open it for one role (?role=<id>). */
  private preselectRole(): void {
    const id = Number(this.activatedRoute.snapshot?.queryParamMap?.get('role'));
    const role = this.roleDropdownOptions?.find(option => option.id === id);
    if (!role) return;
    this.formGroup.patchValue({ limitType: 'instance.role' });
    this.formGroup.patchValue({
      roleId: role.id,
      limitRate: 1000,
      limitPeriod: 'minute',
    });
    this.translateService
      .selectTranslate('suggestedLimitName', { service: role.name })
      .pipe(take(1))
      .subscribe(limitName => this.formGroup.patchValue({ limitName }));
  }

  hasUnsavedChanges(): boolean {
    return this.formGroup.dirty;
  }

  /** The select reads the text of an option once, before texts have loaded. */
  labelOf(options: { value: string; label: string }[], name: string): string {
    const value = this.formGroup.controls[name].value;
    return options.find(option => option.value === value)?.label ?? value;
  }

  /** The message under a field; only read while the field is invalid. */
  errorOf(name: string): string {
    const control = this.formGroup.controls[name];
    return name === 'limitRate' && control?.invalid
      ? 'limits.wholeNumber'
      : fieldError(control);
  }

  onSubmit() {
    if (this.formGroup.invalid) {
      this.formGroup.markAllAsTouched();
      return;
    }
    this.showAlert = false;
    if (this.type === 'edit') {
      const payload = this.assembleLimitPayload() as UpdateLimitPayload;
      this.limitService
        .update<GenericUpdateResponse, UpdateLimitPayload>(
          payload.id,
          payload,
          {
            errorHandling: 'toast-off',
            snackbarSuccess: 'limits.updateSuccessMessage',
          }
        )
        .pipe(catchError(err => this.showErrors(err)))
        .subscribe(() => {
          this.formGroup.markAsPristine();
          this.onCancel();
        });
    } else {
      const payload = this.assembleLimitPayload() as CreateLimitPayload;
      const press = pressId();
      this.limitService
        .create<GenericCreateResponse>(
          { resource: [payload] },
          {
            errorHandling: 'toast-off',
            snackbarSuccess: 'limits.createSuccessMessage',
          }
        )
        .pipe(catchError(err => this.showErrors(err)))
        .subscribe(res => {
          this.formGroup.markAsPristine();
          this.router.navigate(['../', res.resource[0].id], {
            relativeTo: this.activatedRoute,
            state: {
              watched: watchedAfter(this.rehearsal, this.rehearsed),
              press,
            },
          });
        });
    }
  }

  /** At the field where one can be named, above the form otherwise. */
  private showErrors(err: unknown) {
    const e = normalizeError(err);
    const rest = applyServerErrorsToForm(this.formGroup, e);
    if (rest.length || !e.fields.length) {
      this.alertMsg = rest.length ? rest.join('\n') : e.message;
      this.showAlert = true;
    }
    return throwError(() => e);
  }

  /** Takes back the limit that was made a moment ago. */
  undo(): void {
    const id = this.limitTypeToEdit?.id;
    if (!id) return;
    this.calls
      .takeBack(window.history.state?.press, ['limit'], () =>
        this.limitService.delete(id)
      )
      .subscribe({
        next: () => {
          this.snackbarService.openSnackBar('limits.undone', 'success');
          this.formGroup.markAsPristine();
          this.onCancel();
        },
        error: err => this.snackbarService.openError(normalizeError(err)),
      });
  }

  onCancel(): void {
    this.router.navigate(['../'], { relativeTo: this.activatedRoute });
  }

  private assembleLimitPayload(): CreateLimitPayload | UpdateLimitPayload {
    const data = {
      description: this.formGroup.value.description ?? null,
      endpoint: this.formGroup.value.endpoint ?? null,
      isActive: this.formGroup.value.active as boolean,
      name: this.formGroup.value.limitName as string,
      period: this.formGroup.value.limitPeriod as string,
      roleId: this.formGroup.value.roleId ?? null,
      serviceId: this.formGroup.value.serviceId ?? null,
      userId: this.formGroup.value.userId ?? null,
      type: this.formGroup.value.limitType as string,
      verb: this.formGroup.value.verb,
    };

    if (this.type === 'edit') {
      return {
        id: this.limitTypeToEdit?.id,
        createdDate: this.limitTypeToEdit?.createdDate,
        lastModifiedDate: this.limitTypeToEdit?.lastModifiedDate,
        rate: this.formGroup.value.limitRate ?? null,
        ...data,
      } as UpdateLimitPayload;
    } else {
      return {
        cacheData: {},
        rate: this.formGroup.value.limitRate
          ? this.formGroup.value.limitRate.toString()
          : '1',
        ...data,
      } as CreateLimitPayload;
    }
  }

  private showTargets(type: string): void {
    const needed = TARGETS[type] ?? [];
    ALL_TARGETS.forEach(name => {
      if (!needed.includes(name)) {
        this.formGroup.removeControl(name);
      } else if (!this.formGroup.contains(name)) {
        this.formGroup.addControl(
          name,
          this.formBuilder.control('', Validators.required)
        );
      }
    });
  }
}
