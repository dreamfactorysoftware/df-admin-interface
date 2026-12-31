import { Component, OnInit } from '@angular/core';
import { DfProfileService } from '../services/df-profile.service';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  FormGroupDirective,
  Validators,
  ReactiveFormsModule,
} from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { DfSystemConfigDataService } from '../../shared/services/df-system-config-data.service';
import { matchValidator } from '../../shared/validators/match.validator';
import { HasUnsavedChanges } from '../../shared/guards/unsaved-changes.guard';
import { DfSnackbarService } from '../../shared/services/df-snackbar.service';
import {
  applyServerErrorsToForm,
  normalizeError,
} from '../../shared/utilities/app-error';
import {
  AlertType,
  DfAlertComponent,
} from '../../shared/components/df-alert/df-alert.component';

import { DfPasswordService } from '../../adf-user-management/services/df-password.service';
import { UserProfile } from '../../shared/types/user';
import { MatButtonModule } from '@angular/material/button';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { NgIf, NgTemplateOutlet } from '@angular/common';
import { DfProfileDetailsComponent } from '../../shared/components/df-profile-details/df-profile-details.component';
import { MatTabsModule } from '@angular/material/tabs';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfPasswordToggleComponent } from 'src/app/shared/components/df-password-toggle/df-password-toggle.component';
import { UntilDestroy } from '@ngneat/until-destroy';
@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-profile',
  templateUrl: './df-profile.component.html',
  styleUrls: ['./df-profile.component.scss'],
  standalone: true,
  imports: [
    MatTabsModule,
    DfAlertComponent,
    ReactiveFormsModule,
    DfProfileDetailsComponent,
    NgIf,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    NgTemplateOutlet,
    DfPasswordToggleComponent,
    TranslocoPipe,
  ],
})
export class DfProfileComponent implements OnInit, HasUnsavedChanges {
  profileForm: FormGroup;
  securityQuestionForm: FormGroup;
  updatePasswordForm: FormGroup;
  loginAttribute = 'email';
  alertMsg = '';
  showAlert = false;
  alertType: AlertType = 'error';
  currentProfile: UserProfile;
  needPassword = false;
  /** The server gives no profile to this person; the password can be changed. */
  passwordOnly = false;
  /** 0 details, 1 security question, 2 password; `?tab=password` opens 2. */
  selectedTab = 0;

  constructor(
    private profileService: DfProfileService,
    private fb: FormBuilder,
    private activatedRoute: ActivatedRoute,
    private systemConfigDataService: DfSystemConfigDataService,
    private snackbarService: DfSnackbarService,
    private passwordService: DfPasswordService
  ) {
    this.profileForm = this.fb.group({
      profileDetailsGroup: this.fb.group({
        username: [''],
        email: ['', Validators.email],
        firstName: [''],
        lastName: [''],
        name: ['', Validators.required],
        phone: [''],
      }),
    });
    this.securityQuestionForm = this.fb.group({
      securityQuestion: [''],
      securityAnswer: [''],
    });
    this.updatePasswordForm = this.fb.group({
      oldPassword: ['', Validators.required],
      newPassword: ['', [Validators.required, Validators.minLength(16)]],
      confirmPassword: [
        '',
        [Validators.required, matchValidator('newPassword')],
      ],
    });
  }

  ngOnInit() {
    const { newPassword, confirmPassword } = this.updatePasswordForm.controls;
    newPassword.valueChanges.subscribe(() =>
      confirmPassword.updateValueAndValidity()
    );
    if (
      this.activatedRoute.snapshot?.queryParamMap?.get('tab') === 'password'
    ) {
      this.selectedTab = 2;
    }
    this.activatedRoute.data.subscribe(({ data }) => {
      this.passwordOnly = !data;
      if (!data) {
        this.selectedTab = 0;
        return;
      }
      this.currentProfile = data;
      this.profileForm.patchValue({
        profileDetailsGroup: {
          username: data.username,
          email: data.email,
          firstName: data.firstName,
          lastName: data.lastName,
          name: data.name,
          phone: data.phone,
        },
      });
      this.securityQuestionForm.patchValue({
        securityQuestion: data.securityQuestion,
      });
    });
    this.systemConfigDataService.environment$.subscribe(env => {
      this.loginAttribute = env.authentication.loginAttribute;
      if (this.loginAttribute === 'username') {
        this.profileForm
          .get('profileDetailsGroup.username')
          ?.addValidators([Validators.required]);
      } else {
        this.profileForm
          .get('profileDetailsGroup.email')
          ?.addValidators([Validators.required]);
      }
    });
    this.profileForm
      .get('profileDetailsGroup.email')
      ?.valueChanges.subscribe(val => {
        if (this.currentProfile.email !== val) {
          this.needPassword = true;
          this.profileForm.addControl(
            'currentPassword',
            new FormControl('', Validators.required)
          );
        } else {
          this.needPassword = false;
          this.profileForm.removeControl('currentPassword');
        }
      });
  }

  hasUnsavedChanges(): boolean {
    return [
      this.profileForm,
      this.securityQuestionForm,
      this.updatePasswordForm,
    ].some(form => form.dirty);
  }

  updateProfile() {
    if (this.profileForm.invalid) {
      this.profileForm.markAllAsTouched();
      return;
    }
    this.showAlert = false;
    const details = this.profileForm.controls['profileDetailsGroup'];
    const body: UserProfile = { ...this.currentProfile, ...details.value };
    if (this.needPassword) {
      body.currentPassword = this.profileForm.controls['currentPassword'].value;
    }
    this.profileService
      .saveProfile(body)
      .pipe(catchError(err => this.showErrors(err, details as FormGroup)))
      .subscribe(() => {
        this.currentProfile = { ...this.currentProfile, ...details.value };
        this.needPassword = false;
        this.profileForm.removeControl('currentPassword');
        this.profileForm.markAsPristine();
        this.saved('userManagement.profile.alerts.detailsUpdated');
      });
  }

  updateSecurityQuestion(form?: FormGroupDirective) {
    const { securityQuestion, securityAnswer } =
      this.securityQuestionForm.controls;
    // A question alone cannot be used to sign in again.
    if (securityQuestion.value && !securityAnswer.value) {
      securityAnswer.setErrors({ required: true });
      securityAnswer.markAsTouched();
      return;
    }
    if (this.securityQuestionForm.pristine) {
      return;
    }
    this.showAlert = false;
    const body = { ...this.currentProfile, ...this.securityQuestionForm.value };
    this.profileService
      .saveProfile(body)
      .pipe(catchError(err => this.showErrors(err, this.securityQuestionForm)))
      .subscribe(() => {
        // The answer is never shown again; the question stays, also when the
        // details are saved next.
        this.currentProfile = {
          ...this.currentProfile,
          securityQuestion: body.securityQuestion,
        };
        form?.resetForm({ securityQuestion: body.securityQuestion });
        this.saved('userManagement.profile.alerts.securtyQuestionUpdated');
      });
  }

  updatePassword(form?: FormGroupDirective) {
    if (this.updatePasswordForm.invalid) {
      this.updatePasswordForm.markAllAsTouched();
      return;
    }
    this.showAlert = false;
    this.passwordService
      .updatePassword(this.updatePasswordForm.value)
      .pipe(catchError(err => this.showErrors(err, this.updatePasswordForm)))
      .subscribe(() => {
        form?.resetForm();
        this.saved('userManagement.profile.alerts.passwordUpdated');
      });
  }

  triggerAlert(type: AlertType, msg: string) {
    this.alertType = type;
    this.alertMsg = msg;
    this.showAlert = true;
  }

  private saved(message: string) {
    this.snackbarService.openSnackBar(message, 'success');
  }

  private showErrors(err: unknown, form: FormGroup) {
    const e = normalizeError(err);
    const rest = applyServerErrorsToForm(form, e);
    if (rest.length || !e.fields.length) {
      this.triggerAlert('error', rest.length ? rest.join('\n') : e.message);
    }
    return throwError(() => e);
  }
}
