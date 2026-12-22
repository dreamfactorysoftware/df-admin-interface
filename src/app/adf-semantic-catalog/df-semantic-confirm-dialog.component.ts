import { NgIf } from '@angular/common';
import { Component, Inject, ViewContainerRef } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
} from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import { Observable, map } from 'rxjs';

export interface SemanticConfirmData {
  title: string;
  message?: string;
  /** What happens, as a verb: the button never just says "Yes". */
  confirm: string;
  /** The button that changes nothing, when "Cancel" would not say so. */
  cancel?: string;
  danger?: boolean;
}

/** Asks before something that is hard to take back. */
@Component({
  selector: 'df-semantic-confirm-dialog',
  standalone: true,
  imports: [NgIf, MatButtonModule, MatDialogModule, TranslocoPipe],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content *ngIf="data.message">{{
      data.message
    }}</mat-dialog-content>
    <mat-dialog-actions align="end">
      <button
        mat-flat-button
        type="button"
        class="cancel-btn"
        [mat-dialog-close]="false"
        data-testid="semantic-confirm-cancel">
        {{ data.cancel || ('semanticCatalog.actions.cancel' | transloco) }}
      </button>
      <button
        mat-flat-button
        type="button"
        [class]="data.danger ? 'confirm--danger' : 'save-btn'"
        [mat-dialog-close]="true"
        data-testid="semantic-confirm">
        {{ data.confirm }}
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
        width: '440px',
        maxWidth: '95vw',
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
