import { NgIf, NgTemplateOutlet } from '@angular/common';
import { TextFieldModule } from '@angular/cdk/text-field';
import { Component, ElementRef, Inject, OnInit, inject } from '@angular/core';
import {
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  EMPTY,
  Observable,
  catchError,
  finalize,
  map,
  of,
  switchMap,
  take,
  tap,
  throwError,
} from 'rxjs';
import {
  AlertType,
  DfAlertComponent,
} from 'src/app/shared/components/df-alert/df-alert.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { DfLookupKeysComponent } from 'src/app/shared/components/df-lookup-keys/df-lookup-keys.component';
import { ROLE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { HasUnsavedChanges } from 'src/app/shared/guards/unsaved-changes.guard';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfScopeService } from 'src/app/shared/services/df-scope.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { GenericCreateResponse } from 'src/app/shared/types/generic-http';
import {
  applyServerErrorsToForm,
  normalizeError,
} from 'src/app/shared/utilities/app-error';
import { focusFirstInvalid } from 'src/app/shared/utilities/invalid-fields';
import { noWhitespaceValidator } from 'src/app/shared/validators/no-whitespace.validator';
import {
  AccessForm,
  RolePayload,
  RoleServiceAccessType,
  ServiceResponseObj,
} from '../../shared/types/roles';
import {
  accessGroup,
  dropRow,
  isBlank,
  toRoleRow,
} from '../df-roles-access/access-row';
import { DfRoleKeysComponent } from '../df-role-keys/df-role-keys.component';
import { DfRoleReachComponent } from '../df-role-reach/df-role-reach.component';
import { ROLE_WITH_ACCESS } from '../resolvers/role.resolver';
import { DfRolesAccessComponent } from '../df-roles-access/df-roles-access.component';
import { fitsTicks } from '../role-rows';

const PATHS_OPEN = 'dfRolePathsOpen';

@Component({
  selector: 'df-role-details',
  templateUrl: './df-role-details.component.html',
  styleUrls: ['./df-role-details.component.scss'],
  standalone: true,
  imports: [
    NgIf,
    NgTemplateOutlet,
    RouterLink,
    TranslocoPipe,
    ReactiveFormsModule,
    TextFieldModule,
    MatInputModule,
    MatFormFieldModule,
    MatSlideToggleModule,
    MatButtonModule,
    DfDisclosureComponent,
    DfLookupKeysComponent,
    DfRoleKeysComponent,
    DfRoleReachComponent,
    DfRolesAccessComponent,
    DfAlertComponent,
  ],
})
export class DfRoleDetailsComponent implements OnInit, HasUnsavedChanges {
  roleForm: FormGroup;
  type = '';
  alertMsg = '';
  showAlert = false;
  alertType: AlertType = 'error';
  visibilityArray: boolean[] = [];
  originalLookupKeyIds: number[] = [];
  /** The role as it was opened; saving replaces all of it. */
  private opened = '';
  /** What the form said when it was opened or saved. */
  private untouched = '';
  services: ServiceResponseObj[] = [];
  /** The rows as paths, for what the ticks cannot say. */
  pathsOpen = false;
  saving = false;
  /** Someone else saved it since. */
  outdated = false;
  /** Arrived here from the create form: offer the next step. */
  created = false;
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor(
    @Inject(ROLE_SERVICE_TOKEN)
    private roleService: DfBaseCrudService,
    private fb: FormBuilder,
    private router: Router,
    private activatedRoute: ActivatedRoute,
    private snackbarService: DfSnackbarService,
    private scopeService: DfScopeService,
    private transloco: TranslocoService
  ) {
    this.roleForm = this.fb.group({
      id: [0],
      name: ['', Validators.required],
      description: [''],
      active: [true],
      serviceAccess: this.fb.array([]),
      lookupKeys: this.fb.array([]),
    });
  }

  ngOnInit(): void {
    const query = this.activatedRoute.snapshot?.queryParamMap;
    this.activatedRoute.data.subscribe(({ data, type, services }) => {
      this.type = type;
      this.services = services?.resource ?? [];
      this.created = type === 'edit' && query?.get('created') === '1';
      if (data) this.fill(data);
      this.untouched = this.state();
      if (type === 'create') {
        this.preselectService(Number(query?.get('service')), services);
      }
      this.pathsOpen =
        remembersPaths() ||
        this.serviceAccess.controls.some(control => {
          const row = toRoleRow(control as FormGroup, String);
          return !!row && !fitsTicks(row);
        });
    });
  }

  /** Shows a role as the server has it. */
  private fill(data: any): void {
    this.opened = JSON.stringify(data);
    this.snackbarService.setSnackbarLastEle(data.label || data.name, true);
    this.visibilityArray.length = 0;
    this.serviceAccess.clear({ emitEvent: false });
    const lookupKeys = this.roleForm.controls['lookupKeys'] as FormArray;
    lookupKeys.clear({ emitEvent: false });
    this.roleForm.patchValue({
      id: data.id,
      name: data.name,
      description: data.description,
      active: data.isActive,
    });
    data.roleServiceAccessByRoleId.forEach((item: RoleServiceAccessType) =>
      // The server stores "every service" as no service.
      this.addAccess({ ...item, serviceId: item.serviceId ?? 0 })
    );
    // Which saved keys are gone by the time of the save.
    this.originalLookupKeyIds = data.lookupByRoleId
      .map((item: any) => item.id)
      .filter(Boolean);
    data.lookupByRoleId.forEach((item: any) =>
      lookupKeys.push(
        new FormGroup({
          id: new FormControl(item.id),
          // The name of a saved key is fixed.
          name: new FormControl({ value: item.name, disabled: !!item.id }, [
            Validators.required,
            noWhitespaceValidator,
          ]),
          value: new FormControl(item.value),
          private: new FormControl(item.private),
        })
      )
    );
  }

  /** All that a save would send, to tell whether anything was changed. */
  private state(): string {
    const { serviceAccess, description, ...rest } = this.roleForm.getRawValue();
    return JSON.stringify({
      ...rest,
      description: description ?? '',
      serviceAccess: serviceAccess.filter(
        (_: unknown, i: number) =>
          this.visibilityArray[i] &&
          !isBlank(this.serviceAccess.at(i) as FormGroup)
      ),
    });
  }

  get rowCount(): number {
    return this.visibilityArray.filter(Boolean).length;
  }

  setPathsOpen(open: boolean): void {
    this.pathsOpen = open;
    try {
      localStorage.setItem(PATHS_OPEN, open ? '1' : '');
    } catch {
      // Without storage it is only not remembered.
    }
  }

  /** Setup links open this form for one service: start with read access to
   *  it. An id that is not a service changes nothing. */
  private preselectService(
    id: number,
    services?: { resource?: ServiceResponseObj[] }
  ) {
    const service = services?.resource?.find(option => option.id === id);
    if (!service) return;
    this.addAccess({ serviceId: service.id, component: '*' });
    this.transloco
      .selectTranslate('roles.suggestedName', {
        service: service.label || service.name,
      })
      .pipe(take(1))
      .subscribe(name => this.roleForm.patchValue({ name }));
  }

  private addAccess(row: Parameters<typeof accessGroup>[0]) {
    // First, as whoever hears of the new row looks this up.
    this.visibilityArray.push(true);
    this.serviceAccess.push(accessGroup(row));
  }

  triggerAlert(type: AlertType, msg: string) {
    this.alertType = type;
    this.alertMsg = msg;
    this.showAlert = true;
  }

  get serviceAccess(): FormArray {
    return this.roleForm.get('serviceAccess') as FormArray;
  }

  onSubmit(overwrite = false) {
    if (this.saving) return;
    this.outdated = false;
    (this.serviceAccess.controls.slice() as FormGroup[])
      .filter(isBlank)
      .forEach(row => dropRow(this.serviceAccess, this.visibilityArray, row));
    if (this.roleForm.invalid) {
      if (this.serviceAccess.invalid) this.pathsOpen = true;
      // Mark all controls as touched to show validation errors
      this.roleForm.markAllAsTouched();
      return;
    }
    const formValue = this.roleForm.getRawValue();
    if (formValue.name === '' || formValue.name === null) {
      return;
    }
    this.showAlert = false;
    const payload: RolePayload = {
      id: formValue.id,
      name: formValue.name,
      description: formValue.description,
      isActive: formValue.active,
      roleServiceAccessByRoleId: formValue.serviceAccess.map(
        (val: AccessForm, index: number) => {
          const filtersArray = val.advancedFilters.map((filter: any) => ({
            name: filter.expandField,
            operator: filter.expandOperator,
            value: filter.expandValue,
          }));
          const filterOp = val.advancedFilters.map(
            (filter: any) => filter.filterOp
          );
          const roleId = this.visibilityArray[index] ? formValue.id : null;
          return {
            id: val.id,
            roleId: roleId,
            serviceId: val.service === 0 ? null : val.service,
            component: val.component,
            verbMask: val.access.reduce((acc, cur) => acc + cur, 0), // add up all the values in the array
            requestorMask: val.requester.reduce((acc, cur) => acc + cur, 0), // 1 = API, 2 = SCRIPT, 3 = API & SCRIPT
            filters: filtersArray,
            filterOp: filterOp[0],
          };
        }
      ),
      lookupByRoleId: this.getLookupKeysWithDeletions(formValue),
    };
    const createPayload = {
      resource: [payload],
    };
    if (this.type === 'edit' && payload.id) {
      const id = payload.id;
      const outdated$ = overwrite
        ? of(false)
        : this.roleService
            .get(id, { ...ROLE_WITH_ACCESS, errorHandling: 'silent' })
            .pipe(
              map(now => JSON.stringify(now) !== this.opened),
              // The save itself says what is wrong.
              catchError(() => of(false))
            );
      this.saving = true;
      outdated$
        .pipe(
          switchMap(outdated => {
            this.outdated = outdated;
            return outdated
              ? EMPTY
              : this.roleService.update(id, payload, {
                  errorHandling: 'toast-off',
                  snackbarSuccess: 'roles.updateSuccess',
                });
          }),
          catchError(err => {
            this.showServerErrors(err);
            return throwError(() => normalizeError(err));
          }),
          tap(() => {
            this.untouched = this.state();
            this.scopeService.refresh();
          }),
          // Saving stays closed until the new rows have their ids.
          switchMap(() => this.showSaved(id)),
          finalize(() => (this.saving = false))
        )
        .subscribe();
    } else {
      this.roleService
        .create<GenericCreateResponse>(createPayload, {
          errorHandling: 'toast-off',
          snackbarSuccess: 'roles.createSuccess',
          fields: '*',
          related: 'role_service_access_by_role_id,lookup_by_role_id',
        })
        .pipe(
          catchError(err => {
            this.showServerErrors(err);
            return throwError(() => normalizeError(err));
          })
        )
        .subscribe(response => {
          this.untouched = this.state();
          this.scopeService.refresh();
          this.router.navigate(['../', response.resource[0].id], {
            relativeTo: this.activatedRoute,
            queryParams: { created: 1 },
          });
        });
    }
  }

  /** New rows have an id now, which the next save has to name. */
  private showSaved(id: number): Observable<unknown> {
    return this.roleService
      .get(id, { ...ROLE_WITH_ACCESS, errorHandling: 'silent' })
      .pipe(
        tap(role => {
          this.fill(role);
          const name = this.roleForm.value.name;
          this.snackbarService.setPageLabel(this.router.url, name, name);
          this.roleForm.markAsPristine();
          this.roleForm.markAsUntouched();
          this.untouched = this.state();
        }),
        // Saving again without the ids would add the new rows twice.
        catchError(() => {
          this.goBack();
          return EMPTY;
        })
      );
  }

  /** Map server validation errors onto controls; banner shows whatever
   * could not be mapped (all messages, not just the first). */
  private showServerErrors(err: unknown) {
    const e = normalizeError(err);
    if (/role_name_unique/.test(JSON.stringify(e.raw ?? ''))) {
      const name = this.roleForm.controls['name'];
      name.setErrors({ taken: true });
      name.markAsTouched();
      setTimeout(() => focusFirstInvalid(this.host.nativeElement));
      return;
    }
    const leftovers = applyServerErrorsToForm(this.roleForm, e);
    if (leftovers.length || !e.fields.length) {
      this.triggerAlert(
        'error',
        leftovers.length ? leftovers.join('\n') : e.message
      );
    }
  }

  getLookupKeysWithDeletions(formValue: any) {
    const currentLookupKeys = formValue.lookupKeys;
    const result = [...currentLookupKeys];

    // Find IDs that were deleted (present in original but not in current)
    const currentIds = currentLookupKeys
      .map((lk: any) => lk.id)
      .filter((id: any) => id);

    const deletedIds = this.originalLookupKeyIds.filter(
      (id: number) => !currentIds.includes(id)
    );

    // Add deleted lookup keys with role_id set to null to trigger deletion
    deletedIds.forEach((id: number) => {
      result.push({
        id: id,
        role_id: null,
      });
    });

    return result;
  }

  reload(): void {
    window.location.reload();
  }

  hasUnsavedChanges(): boolean {
    return this.state() !== this.untouched;
  }

  goBack() {
    this.router.navigate(['../'], { relativeTo: this.activatedRoute });
  }

  viewScope() {
    this.router.navigate(['scope'], { relativeTo: this.activatedRoute });
  }
}

function remembersPaths(): boolean {
  try {
    return !!localStorage.getItem(PATHS_OPEN);
  } catch {
    return false;
  }
}
