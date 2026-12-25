/**
 * Lists the saved tool settings of services that no longer exist, all ticked.
 * Closes with the ticked keys, which the Settings tab removes from the draft;
 * Cancel removes nothing.
 */
import { CommonModule } from '@angular/common';
import { Component, Inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';

export interface McpHousekeepingDialogData {
  /** The exact orphaned disabled_tools keys, from store.orphans(). */
  keys: string[];
}

@Component({
  selector: 'df-mcp-housekeeping-dialog',
  standalone: true,
  imports: [CommonModule, MatButtonModule, MatCheckboxModule, MatDialogModule],
  template: `
    <div data-testid="mcp-housekeeping-dialog">
      <h2 mat-dialog-title>Unused tool settings</h2>
      <div mat-dialog-content>
        <mat-checkbox
          *ngFor="let key of data.keys"
          [checked]="checked[key]"
          (change)="toggle(key, $event.checked)"
          [attr.data-testid]="'mcp-orphan-' + key">
          <code>{{ key }}</code>
        </mat-checkbox>
      </div>
      <div mat-dialog-actions align="end">
        <button mat-button type="button" (click)="dialogRef.close()">
          Cancel
        </button>
        <button
          mat-flat-button
          color="warn"
          type="button"
          [disabled]="selected.length === 0"
          data-testid="mcp-housekeeping-delete"
          (click)="deleteSelected()">
          Delete {{ selected.length }}
          {{ selected.length === 1 ? 'setting' : 'settings' }}
        </button>
      </div>
    </div>
  `,
  styleUrls: ['./df-mcp-housekeeping-dialog.component.scss'],
})
export class DfMcpHousekeepingDialogComponent {
  /** Selection state; every key starts checked. */
  checked: Record<string, boolean> = {};

  constructor(
    public dialogRef: MatDialogRef<DfMcpHousekeepingDialogComponent, string[]>,
    @Inject(MAT_DIALOG_DATA) public data: McpHousekeepingDialogData
  ) {
    for (const k of data.keys) this.checked[k] = true;
  }

  toggle(key: string, value: boolean): void {
    this.checked[key] = value;
  }

  get selected(): string[] {
    return this.data.keys.filter(k => this.checked[k]);
  }

  deleteSelected(): void {
    this.dialogRef.close(this.selected);
  }
}
