import { Component, Inject } from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import { ConfirmDialogData } from '../../types/dialog';

export interface ConfirmDialogOptions extends ConfirmDialogData {
  /** What the action is about, such as the role's name. Shown in the title of
   *  a delete, and available to title and message as {{name}}. */
  item?: string;
  /** Key for the confirm button. It names the action: "Reset", "Stop agent". */
  confirm?: string;
  /** Default: true when a key contains "delete". */
  destructive?: boolean;
}

/** The generic keys list pages pass; the item's name says more. */
const PLAIN_DELETE = 'confirmDelete';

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
  ) {}

  get title(): string {
    if (this.data.message !== PLAIN_DELETE) return this.data.title ?? '';
    return this.data.item ? 'confirmDeleteItem' : PLAIN_DELETE;
  }

  get message(): string {
    return this.data.message === PLAIN_DELETE ? '' : this.data.message;
  }

  get confirmLabel(): string {
    return this.data.confirm ?? (this.isDestructive ? 'delete' : 'confirm');
  }

  get isDestructive(): boolean {
    return (
      this.data.destructive ??
      /delete/i.test(`${this.data.title} ${this.data.message}`)
    );
  }

  onClose(): void {
    this.dialogRef.close(true);
  }
}
