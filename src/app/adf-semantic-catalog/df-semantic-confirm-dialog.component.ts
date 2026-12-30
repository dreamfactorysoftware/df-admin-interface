import { NgIf } from '@angular/common';
import { Component, Inject, ViewContainerRef } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
} from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import { Observable, map } from 'rxjs';
import { DF_DIALOG } from '../shared/constants/dialog';

export interface SemanticConfirmData {
  title: string;
  message?: string;
  /** What happens, as a verb: the button never just says "Yes". */
  confirm: string;
  /** The button that changes nothing, when "Cancel" would not say so. */
  cancel?: string;
  danger?: boolean;
  /** Something that can happen as well; the dialog writes the answer here. */
  also?: { label: string; note?: string; on: boolean };
}

/** Asks before something that is hard to take back. */
@Component({
  selector: 'df-semantic-confirm-dialog',
  standalone: true,
  imports: [
    NgIf,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    TranslocoPipe,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content *ngIf="data.message || data.also">
      {{ data.message }}
      <ng-container *ngIf="data.also as also">
        <mat-checkbox
          class="also"
          [checked]="also.on"
          (change)="also.on = $event.checked"
          data-testid="semantic-confirm-also"
          >{{ also.label }}</mat-checkbox
        >
        <span *ngIf="also.note" class="note">{{ also.note }}</span>
      </ng-container>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button
        mat-flat-button
        type="button"
        color="primary"
        [mat-dialog-close]="true"
        data-testid="semantic-confirm">
        {{ data.confirm }}
      </button>
      <button
        mat-button
        type="button"
        [mat-dialog-close]="false"
        data-testid="semantic-confirm-cancel">
        {{ data.cancel || ((data.danger ? 'keepIt' : 'cancel') | transloco) }}
      </button>
    </mat-dialog-actions>
  `,
  styleUrls: ['./df-semantic-confirm-dialog.component.scss'],
})
export class DfSemanticConfirmDialogComponent {
  constructor(@Inject(MAT_DIALOG_DATA) public data: SemanticConfirmData) {}
}

/**
 * Emits once: true only when the action was confirmed. `restoreFocus` gets the
 * focus back when what had it is gone by then, like the item of a menu.
 */
export function confirmSemantic(
  dialog: MatDialog,
  viewContainerRef: ViewContainerRef,
  data: SemanticConfirmData,
  restoreFocus?: HTMLElement | null
): Observable<boolean> {
  return dialog
    .open<DfSemanticConfirmDialogComponent, SemanticConfirmData, boolean>(
      DfSemanticConfirmDialogComponent,
      {
        data,
        ...DF_DIALOG.small,
        // Enter must not repeat into something that cannot be undone.
        autoFocus: `[data-testid="semantic-confirm${
          data.danger ? '-cancel' : ''
        }"]`,
        // It takes an element, as the CDK does; only Material's type does not.
        restoreFocus: (restoreFocus ?? true) as boolean,
        viewContainerRef,
      }
    )
    .afterClosed()
    .pipe(map(ok => ok === true));
}
