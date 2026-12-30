import { Component, OnInit } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  Validators,
  ReactiveFormsModule,
} from '@angular/forms';
import { EMPTY, catchError, switchMap } from 'rxjs';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { DfSystemConfigDataService } from '../../shared/services/df-system-config-data.service';
import {
  AlertType,
  DfAlertComponent,
} from '../../shared/components/df-alert/df-alert.component';
import { matchValidator } from '../../shared/validators/match.validator';
import type { PasswordReset } from '../../shared/types/system';
import { ROUTES } from '../../shared/types/routes';
import { DfPasswordService } from '../services/df-password.service';

import { Router, RouterLink } from '@angular/router';
import { DfAuthService } from '../services/df-auth.service';
import { LoginCredentials } from '../../shared/types/user-management';
import { MatButtonModule } from '@angular/material/button';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { NgIf } from '@angular/common';
import { MatCardModule } from '@angular/material/card';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfServerCommandComponent } from 'src/app/shared/components/df-server-command/df-server-command.component';
import { DfPasswordToggleComponent } from 'src/app/shared/components/df-password-toggle/df-password-toggle.component';
import { UntilDestroy } from '@ngneat/until-destroy';

interface WithoutMail {
  who: 'everybody' | 'administrators' | 'users';
  /** Null where the command would refuse whoever gets no email. */
  command: string | null;
  /** The command is for users only, and administrators get no email. */
  askAdmin: boolean;
  /** It has to be run in the folder of DreamFactory. */
  inFolder: boolean;
}

/** Goes by the server alone, never by an account. */
export function withoutMail(reset?: PasswordReset): WithoutMail | null {
  if (!reset) return null;
  const { byMail, command, commandFor, installation } = reset;
  if (byMail.administrators && byMail.users) return null;
  const refused = commandFor !== 'all' && !byMail.administrators;
  return {
    who: byMail.users
      ? 'administrators'
      : byMail.administrators
        ? 'users'
        : 'everybody',
    command: refused && byMail.users ? null : command,
    askAdmin: refused,
    inFolder: installation !== 'docker',
  };
}

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-forgot-password',
  templateUrl: './df-forgot-password.component.html',
  styleUrls: ['../adf-user-management.scss'],
  standalone: true,
  imports: [
    MatCardModule,
    DfAlertComponent,
    NgIf,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    RouterLink,
    DfPasswordToggleComponent,
    DfServerCommandComponent,
    TranslocoPipe,
  ],
})
export class DfForgotPasswordComponent implements OnInit {
  alertMsg = '';
  showAlert = false;
  alertType: AlertType = 'error';
  loginAttribute = 'email';
  hasSecurityQuestion = false;
  /** What stands above the form where no email is sent. */
  withoutMail: WithoutMail | null = null;
  /** Which endpoint owns the account whose security question is shown. */
  private isAdmin = false;
  forgetPasswordForm: FormGroup;
  securityQuestionForm: FormGroup;

  loginRoute = `/${ROUTES.AUTH}/${ROUTES.LOGIN}`;

  constructor(
    private fb: FormBuilder,
    private systemConfigDataService: DfSystemConfigDataService,
    private passwordService: DfPasswordService,
    private translateService: TranslocoService,
    private router: Router,
    private authService: DfAuthService
  ) {
    this.forgetPasswordForm = this.fb.group({
      username: [''],
      email: [''],
    });
    this.securityQuestionForm = this.fb.group({
      securityQuestion: [''],
      securityAnswer: ['', Validators.required],
      newPassword: ['', [Validators.required, Validators.minLength(16)]],
      confirmPassword: [
        '',
        [Validators.required, matchValidator('newPassword')],
      ],
    });
  }

  ngOnInit() {
    this.systemConfigDataService.environment$.subscribe(env => {
      this.loginAttribute = env.authentication.loginAttribute;
      this.withoutMail = withoutMail(env.authentication.passwordReset);
      if (this.loginAttribute === 'username') {
        this.forgetPasswordForm.controls['username'].setValidators([
          Validators.required,
        ]);
      } else {
        this.forgetPasswordForm.controls['email'].setValidators([
          Validators.required,
          Validators.email,
        ]);
      }
    });
  }

  requestReset() {
    if (this.forgetPasswordForm.invalid) {
      return;
    }
    this.passwordService
      .requestPasswordReset(
        this.loginAttribute === 'username'
          ? { username: this.forgetPasswordForm.controls['username'].value }
          : { email: this.forgetPasswordForm.controls['email'].value }
      )
      .pipe(catchError(err => this.showError(err)))
      .subscribe(res => {
        this.showAlert = false;
        if (res.securityQuestion) {
          this.hasSecurityQuestion = true;
          this.isAdmin = res.isAdmin;
          this.securityQuestionForm.controls['securityQuestion'].setValue(
            res.securityQuestion
          );
        } else {
          // The server answers the same whether or not the address has an
          // account, so never claim that an email was sent.
          const nobody = this.withoutMail?.who === 'everybody';
          this.alertMsg = this.translateService.translate(
            `userManagement.alerts.${nobody ? 'noResetEmail' : 'resetEmailSent'}`
          );
          this.alertType = nobody ? 'error' : 'success';
          this.showAlert = true;
        }
      });
  }

  resetPassword() {
    if (this.securityQuestionForm.invalid) {
      return;
    }
    this.passwordService
      .resetPasswordWithSecurityAnswer(
        {
          ...this.forgetPasswordForm.value,
          ...this.securityQuestionForm.value,
        },
        this.isAdmin
      )
      .pipe(
        switchMap(() => {
          const credentials: LoginCredentials = {
            password: this.securityQuestionForm.controls['newPassword'].value,
          };
          if (this.loginAttribute === 'username') {
            credentials['username'] =
              this.forgetPasswordForm.controls['username'].value;
          } else {
            credentials['email'] =
              this.forgetPasswordForm.controls['email'].value;
          }
          return this.authService.login(credentials);
        }),
        catchError(err => this.showError(err))
      )
      .subscribe(() => {
        this.showAlert = false;
        this.router.navigate([`/`]);
      });
  }

  private showError(err: unknown) {
    this.alertMsg = normalizeError(err).message;
    this.alertType = 'error';
    this.showAlert = true;
    return EMPTY;
  }
}
