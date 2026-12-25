import { Clipboard } from '@angular/cdk/clipboard';
import { NgIf } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe, provideTranslocoScope } from '@ngneat/transloco';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { DfSchemaContractsService } from '../services/df-schema-contracts.service';
import { TableOpenApiResponse } from '../types';

/** The schema that the API docs publish for one table. */
@Component({
  selector: 'df-openapi-dialog',
  standalone: true,
  imports: [MatButtonModule, MatDialogModule, NgIf, TranslocoPipe],
  providers: [provideTranslocoScope('schemaContracts')],
  template: `
    <h2 mat-dialog-title>
      <span
        [textContent]="
          'schemaContracts.openapiDialog.title'
            | transloco: { name: data.table }
        "></span>
    </h2>
    <mat-dialog-content>
      <p *ngIf="error" role="alert">{{ error }}</p>
      <ng-container *ngIf="response">
        <p>
          {{
            'schemaContracts.openapiDialog.' + response.source
              | transloco: { version: response.snapshotVersion }
          }}
        </p>
        <pre class="df-code">{{ schemaJson }}</pre>
      </ng-container>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-stroked-button mat-dialog-close type="button">
        {{ 'close' | transloco }}
      </button>
      <button
        *ngIf="response"
        mat-flat-button
        color="primary"
        type="button"
        (click)="copy()">
        {{
          (copied
            ? 'schemaContracts.openapiDialog.copied'
            : 'schemaContracts.openapiDialog.copy'
          ) | transloco
        }}
      </button>
    </mat-dialog-actions>
  `,
  styleUrls: ['./df-openapi-dialog.component.scss'],
})
export class DfOpenApiDialogComponent implements OnInit {
  private readonly contracts = inject(DfSchemaContractsService);
  private readonly clipboard = inject(Clipboard);
  readonly data: { service: string; table: string } = inject(MAT_DIALOG_DATA);

  response: TableOpenApiResponse | null = null;
  schemaJson = '';
  error = '';
  copied = false;

  ngOnInit(): void {
    this.contracts
      .getTableOpenApi(this.data.service, this.data.table)
      .subscribe({
        next: response => {
          this.response = response;
          this.schemaJson = JSON.stringify(
            { [response.schemaName]: response.schema },
            null,
            2
          );
        },
        error: err => (this.error = normalizeError(err).message),
      });
  }

  copy(): void {
    this.copied = this.clipboard.copy(this.schemaJson);
    setTimeout(() => (this.copied = false), 2000);
  }
}
