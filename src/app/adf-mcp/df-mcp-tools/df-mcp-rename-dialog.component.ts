/**
 * "It was renamed…" successor picker (§7): repoints an orphaned
 * exposed_services entry at a live service and previews the disabled_tools
 * key rewrite before confirming. Returns the chosen successor name; the
 * caller performs store.renameExposedEntry().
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
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { McpBackendService } from '../mcp-effective';
import { McpEditorStore } from '../mcp-store';

export interface McpRenameDialogData {
  store: McpEditorStore;
  oldName: string;
}

@Component({
  selector: 'df-mcp-rename-dialog',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatSelectModule,
  ],
  template: `
    <h2 mat-dialog-title>What is {{ data.oldName }} called now?</h2>
    <div mat-dialog-content>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Service</mat-label>
        <mat-select [(ngModel)]="newName" data-testid="mcp-rename-select">
          <mat-option *ngFor="let svc of candidates()" [value]="svc.name">
            {{ svc.label }} ({{ svc.name }})
          </mat-option>
        </mat-select>
        <mat-hint *ngIf="newName">
          {{ keyCount() }} saved tool
          {{ keyCount() === 1 ? 'setting moves' : 'settings move' }} to
          {{ newName }}.
        </mat-hint>
      </mat-form-field>
    </div>
    <div mat-dialog-actions align="end">
      <button mat-button type="button" (click)="dialogRef.close()">
        Cancel
      </button>
      <button
        mat-flat-button
        color="primary"
        type="button"
        data-testid="mcp-rename-confirm"
        [disabled]="!newName"
        (click)="dialogRef.close(newName)">
        Use this service
      </button>
    </div>
  `,
  styleUrls: ['./df-mcp-dialog.scss'],
})
export class DfMcpRenameDialogComponent {
  newName: string | undefined = undefined;

  constructor(
    public dialogRef: MatDialogRef<DfMcpRenameDialogComponent, string>,
    @Inject(MAT_DIALOG_DATA) public data: McpRenameDialogData
  ) {}

  /** Live services not already carried by another exposed entry. */
  candidates(): McpBackendService[] {
    return this.data.store.backendServices.filter(
      s => !this.data.store.cfg.exposedServices.includes(s.name)
    );
  }

  keyCount(): number {
    return this.data.store.dormantCurationCount(this.data.oldName);
  }
}
