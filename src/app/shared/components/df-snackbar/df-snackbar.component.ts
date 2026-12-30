import { Component, Inject, ViewEncapsulation } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_SNACK_BAR_DATA,
  MatSnackBarRef,
} from '@angular/material/snack-bar';
import { MatIconModule } from '@angular/material/icon';
import { ALERT_TONE, AlertType } from '../df-alert/df-alert.component';
import { TranslocoPipe } from '@ngneat/transloco';
import { NgIf } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { DF_DIALOG } from '../../constants/dialog';
import { AppError } from '../../utilities/app-error';
import { DfErrorDetailDialogComponent } from '../df-error-detail/df-error-detail-dialog.component';

@Component({
  selector: 'df-snackbar',
  templateUrl: './df-snackbar.component.html',
  styleUrls: ['./df-snackbar.component.scss'],
  // The toast has its own surface, so Material's container around it has to go.
  encapsulation: ViewEncapsulation.None,
  standalone: true,
  imports: [
    MatButtonModule,
    MatIconModule,
    TranslocoPipe,
    NgIf,
    MatDialogModule,
    RouterLink,
  ],
})
export class DfSnackbarComponent {
  message: string;
  alertType: AlertType = 'success';
  error: AppError | null = null;
  link: { text: string; path: string } | null = null;
  constructor(
    public snackBarRef: MatSnackBarRef<DfSnackbarComponent>,
    private dialog: MatDialog,
    @Inject(MAT_SNACK_BAR_DATA) public data: any
  ) {
    this.message = data.message;
    this.alertType = data.alertType;
    this.error = data.error ?? null;
    this.link = data.link ?? null;
  }

  openDetails(): void {
    this.dialog.open(DfErrorDetailDialogComponent, {
      data: { error: this.error },
      ...DF_DIALOG.middle,
    });
    this.snackBarRef.dismiss();
  }

  get tone(): string | undefined {
    return ALERT_TONE[this.alertType];
  }

  onAction(): void {
    this.snackBarRef.dismissWithAction();
  }
}
