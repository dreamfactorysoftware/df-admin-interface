import { Component, Inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { NgIf } from '@angular/common';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';

export interface DmConfirmData {
  title: string;
  message: string;
  confirm: string;
  cancel: string;
  /** It takes something away: the focus starts on the way out. */
  danger?: boolean;
  /**
   * A second, alternative confirm (e.g. "Delete and unmask 3"). The dialog
   * then closes with 'extra'.
   */
  extra?: string;
}

/** Confirm: a sentence or two (one per line) carrying the real numbers. */
@Component({
  selector: 'df-dm-confirm-dialog',
  standalone: true,
  imports: [NgIf, MatButtonModule, MatDialogModule],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <div mat-dialog-content *ngIf="data.message">
      {{ data.message }}
    </div>
    <div mat-dialog-actions>
      <button
        mat-flat-button
        color="primary"
        type="button"
        [attr.cdkFocusInitial]="data.danger ? null : ''"
        [mat-dialog-close]="true"
        data-testid="dm-confirm-ok">
        {{ data.confirm }}
      </button>
      <button
        *ngIf="data.extra"
        mat-stroked-button
        type="button"
        [mat-dialog-close]="'extra'"
        data-testid="dm-confirm-extra">
        {{ data.extra }}
      </button>
      <button
        mat-button
        type="button"
        [attr.cdkFocusInitial]="data.danger ? '' : null"
        [mat-dialog-close]="false"
        data-testid="dm-confirm-cancel">
        {{ data.cancel }}
      </button>
    </div>
  `,
  styles: [
    `
      @use '../../shared/components/df-dialog-surface' as *;
      @include df-dialog-surface;

      [mat-dialog-content] {
        // One sentence per line (what is deleted, then what stays).
        white-space: pre-line;
      }
    `,
  ],
})
export class DfDmConfirmDialogComponent {
  constructor(@Inject(MAT_DIALOG_DATA) public data: DmConfirmData) {}
}
