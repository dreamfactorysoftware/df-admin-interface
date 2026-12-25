import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, provideTranslocoScope } from '@ngneat/transloco';
import { DfAuthService } from 'src/app/adf-user-management/services/df-auth.service';
import { DfSessionService } from '../../services/df-session.service';
import { DfSystemConfigDataService } from '../../services/df-system-config-data.service';
import { DfUserDataService } from '../../services/df-user-data.service';
import { normalizeError } from '../../utilities/app-error';
import { DfAlertComponent } from '../df-alert/df-alert.component';
import { DfPasswordToggleComponent } from '../df-password-toggle/df-password-toggle.component';

/** Logs the same person in again; closes with the new session token. */
@Component({
  selector: 'df-session-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
    DfAlertComponent,
    DfPasswordToggleComponent,
  ],
  providers: [provideTranslocoScope('userManagement')],
  template: `
    <h2 mat-dialog-title>{{ 'session.ended' | transloco }}</h2>
    <form [formGroup]="form" (ngSubmit)="login()" data-testid="session-dialog">
      <mat-dialog-content class="fields">
        <df-alert
          *ngIf="error()"
          alertType="error"
          [showAlert]="true"
          [dismissible]="false"
          >{{ error() | transloco }}</df-alert
        >
        <mat-form-field appearance="outline">
          <mat-label>{{
            'userManagement.controls.' +
              (byEmail ? 'email' : 'username') +
              '.label' | transloco
          }}</mat-label>
          <input
            matInput
            type="text"
            autocomplete="username"
            formControlName="name"
            [readonly]="byEmail" />
          <mat-error>{{
            'userManagement.controls.username.errors.required' | transloco
          }}</mat-error>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>{{
            'userManagement.controls.password.label' | transloco
          }}</mat-label>
          <input
            matInput
            #password
            cdkFocusInitial
            type="password"
            autocomplete="current-password"
            formControlName="password" />
          <df-password-toggle matSuffix [field]="password"></df-password-toggle>
          <mat-error>{{
            'userManagement.controls.password.errors.required' | transloco
          }}</mat-error>
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button
          mat-button
          mat-dialog-close
          type="button"
          data-testid="session-other-way">
          {{ 'session.otherWay' | transloco }}
        </button>
        <button mat-flat-button color="primary" type="submit">
          {{ 'userManagement.login' | transloco }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: [
    `
      .fields.mat-mdc-dialog-content {
        display: grid;
        gap: 4px;
        padding-top: 8px;
      }
      df-alert {
        margin-bottom: 12px;
      }
    `,
  ],
})
export class DfSessionDialogComponent {
  private auth = inject(DfAuthService);
  private session = inject(DfSessionService);
  private userData = inject(DfUserDataService);
  private ref = inject(MatDialogRef<DfSessionDialogComponent, string>);
  private user = this.userData.userData;

  /** The session names the address only, never a user name. */
  readonly byEmail =
    inject(DfSystemConfigDataService).environment.authentication
      .loginAttribute !== 'username';
  readonly form = inject(FormBuilder).nonNullable.group({
    name: [this.byEmail ? (this.user?.email ?? '') : '', Validators.required],
    password: ['', Validators.required],
  });
  readonly error = signal('');
  private busy = false;

  login(): void {
    if (this.form.invalid || this.busy) return;
    const { name, password } = this.form.getRawValue();
    this.busy = true;
    this.error.set('');
    this.auth
      .login({
        email: name,
        password,
        ...(!this.byEmail && { username: name }),
      })
      .subscribe({
        next: user => {
          if (user.id === this.user?.id) this.ref.close(user.sessionToken);
          else this.session.startOver();
        },
        error: err => {
          this.busy = false;
          this.error.set(normalizeError(err).message);
        },
      });
  }
}
