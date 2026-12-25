import { Component, OnInit } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  Validators,
  ReactiveFormsModule,
} from '@angular/forms';
import { NgIf } from '@angular/common';
import {
  UserParams,
  LoginCredentials,
} from '../../shared/types/user-management';
import { DfPasswordService } from '../services/df-password.service';
import { DfSystemConfigDataService } from '../../shared/services/df-system-config-data.service';
import { matchValidator } from '../../shared/validators/match.validator';
import { EMPTY, catchError, switchMap } from 'rxjs';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import {
  AlertType,
  DfAlertComponent,
} from '../../shared/components/df-alert/df-alert.component';
import { DfAuthService } from '../services/df-auth.service';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ROUTES } from '../../shared/types/routes';

import { MatButtonModule } from '@angular/material/button';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatCardModule } from '@angular/material/card';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfPasswordToggleComponent } from 'src/app/shared/components/df-password-toggle/df-password-toggle.component';
import { UntilDestroy } from '@ngneat/until-destroy';
@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-password-reset',
  templateUrl: './df-password-reset.component.html',
  styleUrls: ['../adf-user-management.scss'],
  standalone: true,
  imports: [
    MatCardModule,
    DfAlertComponent,
    ReactiveFormsModule,
    NgIf,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    RouterLink,
    DfPasswordToggleComponent,
    TranslocoPipe,
  ],
})
export class DfPasswordResetComponent implements OnInit {
  passwordResetForm: FormGroup;
  user: UserParams = { email: '', username: '', code: '', admin: '' };
  alertMsg = '';
  showAlert = false;
  alertType: AlertType = 'error';
  loginAttribute = 'email';
  type = 'reset';

  loginRoute = `/${ROUTES.AUTH}/${ROUTES.LOGIN}`;

  constructor(
    private fb: FormBuilder,
    private passwordResetService: DfPasswordService,
    private systemConfigDataService: DfSystemConfigDataService,
    private authService: DfAuthService,
    private router: Router,
    private route: ActivatedRoute
  ) {
    this.passwordResetForm = this.fb.group({
      username: ['', [Validators.required]],
      email: ['', [Validators.required, Validators.email]],
      code: ['', [Validators.required]],
      newPassword: ['', [Validators.required, Validators.minLength(16)]],
      confirmPassword: [
        '',
        [Validators.required, matchValidator('newPassword')],
      ],
    });
  }

  ngOnInit() {
    if (this.route.queryParams) {
      this.route.queryParams.subscribe(params => {
        this.user = {
          code: params['code'],
          email: params['email'],
          username: params['username'],
          admin: params['admin'],
        };

        this.passwordResetForm.patchValue({
          email: this.user.email,
          username: this.user.username,
          code: this.user.code,
        });
      });
    }

    this.systemConfigDataService.environment$.subscribe(env => {
      this.loginAttribute = env.authentication.loginAttribute;
      // Only the identifier field on screen may be required; a hidden
      // required field blocks submit with no visible error.
      const [shown, hidden] =
        this.loginAttribute === 'username'
          ? ['username', 'email']
          : ['email', 'username'];
      this.passwordResetForm.controls[shown].setValidators(
        shown === 'email'
          ? [Validators.required, Validators.email]
          : [Validators.required]
      );
      this.passwordResetForm.controls[hidden].clearValidators();
      this.passwordResetForm.controls[shown].updateValueAndValidity();
      this.passwordResetForm.controls[hidden].updateValueAndValidity();
    });
    this.route.data.subscribe(data => {
      if ('type' in data) {
        this.type = data['type'];
      }
    });
  }

  /** Older reset links carry admin=1; newer ones do not, and the password
   * service falls back to the other endpoint on a 401 either way. */
  get isAdmin() {
    return this.user.admin === '1';
  }

  resetPassword() {
    if (this.passwordResetForm.invalid) {
      return;
    }
    const { confirmPassword, ...resetCred } = this.passwordResetForm.value;
    this.passwordResetService
      .resetPassword(resetCred, this.isAdmin)
      .pipe(
        switchMap(() => {
          const credentials: LoginCredentials = {
            password: resetCred.newPassword,
          };
          if (this.loginAttribute === 'email') {
            credentials.email = resetCred.email;
          } else {
            credentials.username = resetCred.username;
          }
          return this.authService.login(credentials);
        }),
        catchError(err => {
          this.alertMsg = normalizeError(err).message;
          this.showAlert = true;
          return EMPTY;
        })
      )
      .subscribe(() => {
        this.showAlert = false;
        this.router.navigate(['/']);
      });
  }
}
