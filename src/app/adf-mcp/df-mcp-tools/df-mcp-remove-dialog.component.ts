/**
 * Remove-from-server confirm: keep the saved tool settings (default) or
 * delete them too. Used for single rows, orphaned entries and bulk removal.
 * Returns { clear: boolean } or undefined on cancel.
 */
import { CommonModule } from '@angular/common';
import { Component, Inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatRadioModule } from '@angular/material/radio';

export interface McpRemoveDialogData {
  names: string[];
  /** True when the entry no longer matches a live service. */
  orphan?: boolean;
}

export interface McpRemoveDialogResult {
  clear: boolean;
}

@Component({
  selector: 'df-mcp-remove-dialog',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatRadioModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ title }}</h2>
    <div mat-dialog-content>
      <mat-radio-group [(ngModel)]="clear" aria-label="Saved tool settings">
        <mat-radio-button [value]="false">
          Keep the tool settings in case you expose
          {{ data.names.length === 1 ? 'it' : 'them' }} again
        </mat-radio-button>
        <mat-radio-button [value]="true">
          Delete the tool settings too
        </mat-radio-button>
      </mat-radio-group>
    </div>
    <div mat-dialog-actions align="end">
      <button mat-button type="button" (click)="dialogRef.close()">
        Cancel
      </button>
      <button
        mat-flat-button
        color="warn"
        type="button"
        data-testid="mcp-remove-confirm"
        (click)="dialogRef.close({ clear })">
        Remove from server
      </button>
    </div>
  `,
  styleUrls: ['./df-mcp-dialog.scss'],
})
export class DfMcpRemoveDialogComponent {
  clear = false;

  constructor(
    public dialogRef: MatDialogRef<
      DfMcpRemoveDialogComponent,
      McpRemoveDialogResult
    >,
    @Inject(MAT_DIALOG_DATA) public data: McpRemoveDialogData
  ) {}

  get title(): string {
    return this.data.names.length === 1
      ? `Remove ${this.data.names[0]} from this server?`
      : `Remove ${this.data.names.length} services from this server?`;
  }
}
