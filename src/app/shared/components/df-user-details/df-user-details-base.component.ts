import {
  Component,
  OnInit,
  ViewChild,
  ViewContainerRef,
  inject,
} from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  Validators,
} from '@angular/forms';
import { AlertType } from '../df-alert/df-alert.component';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { ActivatedRoute } from '@angular/router';
import {
  AppError,
  applyServerErrorsToForm,
  normalizeError,
} from '../../utilities/app-error';
import { matchValidator } from '../../validators/match.validator';
import { MatCheckboxChange } from '@angular/material/checkbox';
import { UserProfile, UserProfileType } from '../../types/user';
import { URLS } from 'src/app/shared/constants/urls';
import { ROUTES } from 'src/app/shared/types/routes';
import { uniqueNameValidator } from '../../validators/unique-name.validator';
import { noWhitespaceValidator } from '../../validators/no-whitespace.validator';
import { AppType } from 'src/app/shared/types/apps';
import { RoleType } from '../../types/role';
import { UntilDestroy } from '@ngneat/until-destroy';
import { DfPaywallService } from '../../services/df-paywall.service';
import { finalize, of, switchMap } from 'rxjs';
import { TranslocoService } from '@ngneat/transloco';
import { inviteState } from 'src/app/adf-users/people';
import { DfBaseCrudService } from '../../services/df-base-crud.service';
import { HasUnsavedChanges } from 'src/app/shared/guards/unsaved-changes.guard';
import { DfServerAddressService } from '../../access/df-server-address.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-user-details',
  template: '',
})
export abstract class DfUserDetailsBaseComponent<T>
  implements OnInit, HasUnsavedChanges
{
  abstract userType: UserProfileType;
  userForm: FormGroup;
  currentProfile: T;
  loginAttribute = 'email';
  type = 'create';
  alertMsg = '';
  showAlert = false;
  alertType: AlertType = 'error';
  apps: Array<AppType>;
  roles: Array<RoleType>;
  /** The areas a restricted admin may open; shown when some are off. */
  areasOpen = false;
  /** All of them were ticked when the page opened. */
  private hadAllAreas = false;
  private savedLookupKeyIds: number[] = [];

  accessByTabs = [
    { control: 'apps' },
    { control: 'users' },
    { control: 'services' },
    { control: 'apidocs', label: 'api-docs' },
    { control: 'schema/data', label: 'schema' },
    { control: 'files' },
    { control: 'scripts' },
    { control: 'config' },
    { control: 'packages', label: 'package-manager' },
    { control: 'limits' },
    { control: 'scheduler' },
  ];

  constructor(
    private fb: FormBuilder,
    public activatedRoute: ActivatedRoute,
    private systemConfigDataService: DfSystemConfigDataService,
    private paywallService: DfPaywallService
  ) {
    this.userForm = this.fb.group({
      profileDetailsGroup: this.fb.group({
        username: ['', Validators.minLength(6)],
        email: ['', Validators.email],
        firstName: [''],
        lastName: [''],
        name: ['', Validators.required],
        phone: [''],
      }),
      isActive: [true],
      tabs: this.buildTabs(),
      lookupKeys: this.fb.array([], [uniqueNameValidator]),
      appRoles: this.fb.array([]),
    });
  }
  snackbarService = inject(DfSnackbarService);

  get cancelRoute() {
    let route = `/${ROUTES.ADMIN_SETTINGS}/`;
    if (this.userType === 'admins') {
      route += ROUTES.ADMINS;
    }
    if (this.userType === 'users') {
      route += ROUTES.USERS;
    }
    return route;
  }

  hasUnsavedChanges(): boolean {
    return this.userForm.dirty;
  }

  /** The people of this page: users or admins. */
  protected abstract people: DfBaseCrudService;

  @ViewChild('reach', { read: ViewContainerRef, static: true })
  private reach?: ViewContainerRef;

  /** Above the form of somebody there is: what they can read, and with what. */
  private async showReach(id: number): Promise<void> {
    const { DfPersonReachComponent } =
      await import('./df-person-reach.component');
    this.reach?.clear();
    this.reach
      ?.createComponent(DfPersonReachComponent)
      .setInput(
        'of',
        `${this.userType === 'admins' ? URLS.SYSTEM_ADMIN : URLS.SYSTEM_USER}/${id}`
      );
  }

  /** What stopped the last invitation. */
  inviteError: AppError | null = null;
  inviting = false;
  /** Creating somebody failed because the invitation could not be sent. */
  notInvited = false;
  signInOpen = false;
  private server = inject(DfServerAddressService);
  private transloco = inject(TranslocoService);

  sendInvite(): void {
    const { id } = this.currentProfile as { id: number };
    this.inviteError = null;
    this.inviting = true;
    this.people
      .patch(id, null, {
        // Without it the server answers and sends nothing.
        additionalParams: [{ key: 'send_invite', value: true }],
        errorHandling: 'toast-off',
        snackbarSuccess: 'inviteSent',
      })
      .pipe(finalize(() => (this.inviting = false)))
      .subscribe({
        error: (err: unknown) => (this.inviteError = normalizeError(err)),
      });
  }

  inviteState = inviteState;

  /** A new person gets the password from whoever creates them. */
  passwordInstead(): void {
    this.showAlert = this.notInvited = false;
    this.userForm.patchValue(
      this.type === 'create'
        ? { 'pass-invite': 'password' }
        : { setPassword: true }
    );
    setTimeout(() =>
      document
        .querySelector<HTMLInputElement>('.user-details-set-password')
        ?.focus()
    );
  }

  /** What somebody needs to sign in, but for the password. */
  get signInText(): string {
    if (!this.signInOpen) return '';
    const { email, username } = this.userForm.getRawValue().profileDetailsGroup;
    return this.transloco.translate('userManagement.invite.text', {
      address: `${this.server.origin()}${window.location.pathname}`,
      name: this.loginAttribute === 'username' ? username : email,
    });
  }

  toggleSignIn(): void {
    this.signInOpen = !this.signInOpen;
    if (this.signInOpen) this.server.load().subscribe();
  }

  abstract save(): void;

  ngOnInit(): void {
    this.paywallService
      .activatePaywall('limit')
      .pipe(
        switchMap(activate => {
          if (activate) {
            return this.paywallService.activatePaywall('service_report');
          }
          return of(false);
        })
      )
      .subscribe(activate => {
        if (activate) {
          this.accessByTabs = [];
        }
      });
    this.activatedRoute.data.subscribe(({ type, data, apps, roles }) => {
      if (data) {
        this.snackbarService.setSnackbarLastEle(data.name, true);
      }
      this.type = type;
      if (this.userType === 'users') {
        this.apps = apps.resource;
        this.roles = roles.resource;
      }
      if (type === 'edit') {
        this.currentProfile = data;
        void this.showReach(data.id);
        this.userForm.patchValue({
          profileDetailsGroup: {
            username: data.username,
            email: data.email,
            firstName: data.firstName,
            lastName: data.lastName,
            name: data.name,
            phone: data.phone,
          },
          isActive: data.isActive,
        });
        this.userForm.addControl('setPassword', new FormControl(false));
        this.userForm.controls['setPassword'].valueChanges.subscribe(value => {
          if (value) {
            this.addPasswordControls();
          } else {
            this.removePasswordControls();
          }
        });
        if (this.userType === 'admins') {
          if (data.isRootAdmin) {
            this.userForm.removeControl('tabs');
          }
          if (data.userToAppToRoleByUserId.length > 0) {
            this.changeAllTabs(false);
            data.role?.accessibleTabs?.forEach((tab: string) => {
              const control = this.tabs.controls.find(
                c => c.value.name === tab
              );
              if (control) {
                control.patchValue({ checked: true });
              }
            });
            this.hadAllAreas = this.allTabsSelected;
            this.areasOpen = !this.hadAllAreas;
          }
        }
        if (this.userType === 'users') {
          if (data.userToAppToRoleByUserId.length > 0) {
            data.userToAppToRoleByUserId.forEach((item: any) => {
              (this.userForm.controls['appRoles'] as FormArray).push(
                new FormGroup({
                  app: new FormControl(
                    this.apps.find(app => app.id === item.appId)?.name,
                    [Validators.required]
                  ),
                  role: new FormControl(
                    this.roles.find(role => role.id === item.roleId)?.name,
                    [Validators.required]
                  ),
                })
              );
            });
          }
        }
        if (data.lookupByUserId.length > 0) {
          this.savedLookupKeyIds = data.lookupByUserId.map(
            (item: any) => item.id
          );
          data.lookupByUserId.forEach((item: any) => {
            (this.userForm.controls['lookupKeys'] as FormArray).push(
              new FormGroup({
                name: new FormControl(item.name, [
                  Validators.required,
                  noWhitespaceValidator,
                ]),
                value: new FormControl(item.value),
                private: new FormControl(item.private),
                id: new FormControl(item.id),
              })
            );
          });
        }
      } else {
        this.currentProfile = { id: 0 } as T;
        this.userForm.addControl(
          'pass-invite',
          new FormControl('', [Validators.required])
        );
        this.userForm.controls['pass-invite'].valueChanges.subscribe(value => {
          if (value === 'password') {
            this.addPasswordControls();
          } else {
            this.removePasswordControls();
          }
        });
      }
    });
    this.systemConfigDataService.environment$.subscribe(env => {
      this.loginAttribute = env.authentication.loginAttribute;
      if (this.loginAttribute === 'username') {
        this.userForm
          .get('profileDetailsGroup.username')
          ?.addValidators([Validators.required]);
      } else {
        this.userForm
          .get('profileDetailsGroup.email')
          ?.addValidators([Validators.required]);
      }
    });
  }

  addPasswordControls() {
    this.userForm.addControl(
      'password',
      new FormControl('', [Validators.required, Validators.minLength(16)])
    );
    this.userForm.addControl(
      'confirmPassword',
      new FormControl('', [Validators.required, matchValidator('password')])
    );
    this.userForm
      .get('password')
      ?.valueChanges.subscribe(() =>
        this.userForm.get('confirmPassword')?.updateValueAndValidity()
      );
  }

  removePasswordControls() {
    this.userForm.removeControl('password');
    this.userForm.removeControl('confirmPassword');
  }

  get tabs() {
    return this.userForm.controls['tabs'] as FormArray;
  }

  selectAllTabs(event: MatCheckboxChange) {
    this.changeAllTabs(event.checked);
    this.tabs.markAsDirty();
  }

  changeAllTabs(checked: boolean) {
    this.tabs.controls.forEach(control => {
      control.patchValue({ checked });
    });
  }

  get allTabsSelected() {
    return this.tabs.controls.every(control => control.value.checked);
  }

  get selectedTabCount() {
    return this.tabs.controls.filter(control => control.value.checked).length;
  }

  /** The role that an admin with some areas has. */
  get areasRole(): number | undefined {
    const { userToAppToRoleByUserId } = this
      .currentProfile as Partial<UserProfile>;
    return userToAppToRoleByUserId?.[0]?.roleId;
  }

  /** Saving takes the admin out of the role. A role that has all areas stays:
   *  ticking them again changes nothing. */
  get leavesRole(): boolean {
    return !!this.areasRole && !this.hadAllAreas && this.allTabsSelected;
  }

  trackByControl = (_: number, control: AbstractControl) => control;

  /** A saved key is only deleted when it is sent without its user. */
  get lookupKeys() {
    const keys: any[] = this.userForm.getRawValue().lookupKeys;
    return [
      ...keys,
      ...this.savedLookupKeyIds
        .filter(id => !keys.some(key => key.id === id))
        .map(id => ({ id, userId: null })),
    ];
  }

  buildTabs() {
    const arr = this.accessByTabs.map(tab => {
      return this.fb.group({
        name: tab.control,
        title: tab.label || tab.control,
        checked: true,
      });
    });
    return this.fb.array(arr);
  }

  triggerAlert(type: AlertType, msg: string) {
    this.alertType = type;
    this.alertMsg = msg;
    this.showAlert = true;
  }

  /** At the field where one can be named, next to the save button otherwise. */
  protected showServerErrors(err: unknown) {
    const e = normalizeError(err);
    this.notInvited =
      this.userForm.value['pass-invite'] === 'invite' &&
      /invite/i.test(e.message);
    if (this.notInvited) {
      this.triggerAlert('error', 'userManagement.invite.notCreated');
      return;
    }
    const fields = e.fields.map(field => ({
      ...field,
      message: field.message.replace(/^Invalid data supplied\.\s*/, ''),
    }));
    const rest = applyServerErrorsToForm(
      this.userForm.get('profileDetailsGroup') as FormGroup,
      { ...e, fields }
    );
    const unmatched = applyServerErrorsToForm(this.userForm, {
      ...e,
      fields: fields.filter(field => rest.includes(field.message)),
    });
    if (unmatched.length || !fields.length) {
      this.triggerAlert(
        'error',
        unmatched.length ? unmatched.join('\n') : e.message
      );
    }
  }
}
