import { Component, Inject } from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import { DF_DIALOG } from '../../constants/dialog';
import { ConfirmDialogData } from '../../types/dialog';

export interface ConfirmDialogOptions extends ConfirmDialogData {
  /** What the action is about, such as the role's name. Shown in the title of
   *  a delete, and available to title and message as {{name}}. */
  item?: string;
  /** What the message names besides. */
  params?: Record<string, unknown>;
  /** Key for the confirm button. It names the action: "Reset", "Stop agent". */
  confirm?: string;
  /** Key for the way out, which is understood without the question: "Stay".
   *  Default: "Keep it" beside "Delete", otherwise "Cancel". */
  cancel?: string;
  /** Default: true when a key contains "delete". */
  destructive?: boolean;
}

/** The generic keys list pages pass; the item's name says more. */
const PLAIN_DELETE = 'confirmDelete';

/** Of a double click whose first half opened the question. */
const isSecondHalf = (event: MouseEvent) => event.detail > 1;

/** Asks before an action. Closes with true, or undefined when cancelled. */
@Component({
  selector: 'df-confirm-dialog',
  templateUrl: './df-confirm-dialog.component.html',
  styleUrls: ['./df-confirm-dialog.component.scss'],
  standalone: true,
  imports: [NgIf, MatDialogModule, MatButtonModule, TranslocoPipe],
})
export class DfConfirmDialogComponent {
  constructor(
    public dialogRef: MatDialogRef<DfConfirmDialogComponent>,
    @Inject(MAT_DIALOG_DATA) public data: ConfirmDialogOptions
  ) {
    // Here and not at every caller, so that no question is as wide as its text.
    dialogRef.updateSize?.(DF_DIALOG.small.width);
    // The second half of a double click must not close the question unread.
    if (!dialogRef.disableClose) {
      dialogRef.disableClose = true;
      dialogRef.backdropClick?.().subscribe(event => {
        if (!isSecondHalf(event)) dialogRef.close();
      });
      dialogRef.keydownEvents?.().subscribe(event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        dialogRef.close();
      });
    }
  }

  get title(): string {
    if (this.data.message !== PLAIN_DELETE) return this.data.title ?? '';
    return this.data.item ? 'confirmDeleteItem' : PLAIN_DELETE;
  }

  get message(): string {
    return this.data.message === PLAIN_DELETE ? '' : this.data.message;
  }

  readonly messageParams = { name: this.data.item, ...this.data.params };

  get confirmLabel(): string {
    return this.data.confirm ?? (this.isDestructive ? 'delete' : 'confirm');
  }

  get cancelLabel(): string {
    return (
      this.data.cancel ?? (this.confirmLabel === 'delete' ? 'keepIt' : 'cancel')
    );
  }

  get isDestructive(): boolean {
    return (
      this.data.destructive ??
      /delete/i.test(`${this.data.title} ${this.data.message}`)
    );
  }

  onClose(event?: MouseEvent): void {
    if (event && isSecondHalf(event)) return;
    this.dialogRef.close(true);
  }
}
