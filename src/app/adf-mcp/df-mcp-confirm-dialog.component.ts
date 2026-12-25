/** Asks before an action on an MCP server, with the server's name to type when
 *  it cannot be undone. Closes with true. */
import { NgIf } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Observable, map } from 'rxjs';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';

export interface McpConfirmData {
  title: string;
  text: string;
  /** Names the action: "Stop server". */
  action: string;
  destructive?: boolean;
  /** This has to be typed first. */
  typeName?: string;
}

@Component({
  selector: 'df-mcp-confirm-dialog',
  standalone: true,
  imports: [
    NgIf,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  template: `
    <form
      (ngSubmit)="confirm()"
      data-testid="mcp-confirm"
      [attr.aria-label]="data.title">
      <h2 mat-dialog-title>{{ data.title }}</h2>
      <div mat-dialog-content>
        <p>{{ data.text }}</p>
        <mat-form-field
          *ngIf="data.typeName"
          appearance="outline"
          subscriptSizing="dynamic">
          <mat-label>Type {{ data.typeName }}</mat-label>
          <input
            matInput
            name="typed"
            autocomplete="off"
            spellcheck="false"
            cdkFocusInitial
            [(ngModel)]="typed"
            data-testid="mcp-confirm-name" />
        </mat-form-field>
      </div>
      <div mat-dialog-actions align="end">
        <button mat-button type="button" [mat-dialog-close]="false">
          Cancel
        </button>
        <button
          mat-flat-button
          type="submit"
          [color]="data.destructive ? 'warn' : 'primary'"
          [disabled]="!ready"
          data-testid="mcp-confirm-action">
          {{ data.action }}
        </button>
      </div>
    </form>
  `,
  styles: ['p { margin: 0 0 16px; }', 'mat-form-field { width: 100%; }'],
})
export class DfMcpConfirmDialogComponent {
  readonly data: McpConfirmData = inject(MAT_DIALOG_DATA);
  private ref = inject(MatDialogRef<DfMcpConfirmDialogComponent, boolean>);
  typed = '';

  get ready(): boolean {
    return !this.data.typeName || this.typed.trim() === this.data.typeName;
  }

  confirm(): void {
    if (this.ready) this.ref.close(true);
  }
}

export function mcpConfirm(
  dialog: MatDialog,
  data: McpConfirmData
): Observable<boolean> {
  return dialog
    .open(DfMcpConfirmDialogComponent, {
      data,
      width: '440px',
      maxWidth: '95vw',
      restoreFocus: dialogOpener(),
    })
    .afterClosed()
    .pipe(map(yes => yes === true));
}
