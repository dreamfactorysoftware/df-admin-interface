import { DfServerAddressComponent } from 'src/app/shared/access/df-server-address.component';
import { DfRequestTextComponent } from 'src/app/shared/components/df-request-text/df-request-text.component';
import { Component, Inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { UserProfile, UserProfileType } from 'src/app/shared/types/user';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { DfUserDetailsBaseComponent } from 'src/app/shared/components/df-user-details/df-user-details-base.component';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { USER_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfLookupKeysComponent } from '../../shared/components/df-lookup-keys/df-lookup-keys.component';
import { DfDisclosureComponent } from '../../shared/components/df-disclosure/df-disclosure.component';
import { DfUserAppRolesComponent } from '../../shared/components/df-user-app-roles/df-user-app-roles.component';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatButtonModule } from '@angular/material/button';
import { MatRadioModule } from '@angular/material/radio';
import { NgIf, NgFor } from '@angular/common';
import { DfProfileDetailsComponent } from '../../shared/components/df-profile-details/df-profile-details.component';
import { DfAlertComponent } from '../../shared/components/df-alert/df-alert.component';
import { DfErrorDetailComponent } from '../../shared/components/df-error-detail/df-error-detail.component';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfPasswordToggleComponent } from 'src/app/shared/components/df-password-toggle/df-password-toggle.component';
import { UntilDestroy } from '@ngneat/until-destroy';
import { DfPaywallService } from 'src/app/shared/services/df-paywall.service';
import {
  GenericCreateResponse,
  GenericUpdateResponse,
} from 'src/app/shared/types/generic-http';
@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-user-details',
  templateUrl:
    '../../shared/components/df-user-details/df-user-details-base.component.html',
  styleUrls: [
    '../../shared/components/df-user-details/df-user-details-base.component.scss',
  ],
  standalone: true,
  imports: [
    DfAlertComponent,
    DfErrorDetailComponent,
    ReactiveFormsModule,
    DfProfileDetailsComponent,
    NgIf,
    MatRadioModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    NgFor,
    DfDisclosureComponent,
    DfUserAppRolesComponent,
    DfLookupKeysComponent,
    RouterLink,
    DfPasswordToggleComponent,
    DfRequestTextComponent,
    DfServerAddressComponent,
    TranslocoPipe,
  ],
})
export class DfUserDetailsComponent extends DfUserDetailsBaseComponent<UserProfile> {
  userType: UserProfileType = 'users';

  constructor(
    fb: FormBuilder,
    activatedRoute: ActivatedRoute,
    systemConfigDataService: DfSystemConfigDataService,
    @Inject(USER_SERVICE_TOKEN)
    protected people: DfBaseCrudService,
    private router: Router,
    paywallService: DfPaywallService
  ) {
    super(fb, activatedRoute, systemConfigDataService, paywallService);
  }

  get userAppRoles() {
    const userAppRoles = this.userForm.value.appRoles.map((item: any) => {
      const appRole = {
        userId: this.currentProfile.id,
        appId: this.apps.find(app => app.name === item.app)?.id,
        roleId: this.roles.find(role => role.name === item.role)?.id,
      };
      if (this.type === 'create') {
        return appRole;
      }
      const modified = this.currentProfile.userToAppToRoleByUserId.find(
        userApp =>
          userApp.appId === appRole.appId && userApp.roleId === appRole.roleId
      );
      if (modified) {
        return {
          ...appRole,
          id: modified.id,
        };
      }
      return appRole;
    });

    if (this.type === 'create') {
      return userAppRoles;
    }

    this.currentProfile.userToAppToRoleByUserId
      .filter(
        userApp =>
          !userAppRoles.find(
            (appRole: any) =>
              appRole.appId === userApp.appId &&
              appRole.roleId === userApp.roleId
          )
      )
      .forEach(userApp => {
        userAppRoles.push({
          ...userApp,
          userId: null,
        });
      });
    return userAppRoles;
  }

  save() {
    if (this.userForm.invalid) {
      this.userForm.markAllAsTouched();
      return;
    }
    this.showAlert = false;
    const data: UserProfile = {
      ...this.userForm.value.profileDetailsGroup,
      isActive: this.userForm.value.isActive,
      lookupByUserId: this.lookupKeys,
      userToAppToRoleByUserId: this.userAppRoles,
    };
    if (this.type === 'create') {
      const sendInvite = this.userForm.value['pass-invite'] === 'invite';
      if (!sendInvite) {
        data.password = this.userForm.value.password;
      }
      this.people
        .create<GenericCreateResponse>(
          { resource: [data] },
          {
            errorHandling: 'toast-off',
            snackbarSuccess: 'users.alerts.createdSuccess',
            additionalParams: [{ key: 'send_invite', value: sendInvite }],
          }
        )
        .pipe(
          catchError(err => {
            this.showServerErrors(err);
            return throwError(() => normalizeError(err));
          })
        )
        .subscribe(res => {
          this.userForm.markAsPristine();
          this.router.navigate(['../', res.resource[0].id], {
            relativeTo: this.activatedRoute,
          });
        });
    } else {
      if (this.userForm.value.setPassword) {
        data.password = this.userForm.value.password;
      }
      this.people
        .update<GenericUpdateResponse, UserProfile>(
          this.currentProfile.id,
          data,
          {
            errorHandling: 'toast-off',
            snackbarSuccess: 'users.alerts.updateSuccess',
          }
        )
        .pipe(
          catchError(err => {
            this.showServerErrors(err);
            return throwError(() => normalizeError(err));
          })
        )
        .subscribe(() => {
          this.userForm.markAsPristine();
          this.router.navigateByUrl(this.cancelRoute);
        });
    }
  }
}
