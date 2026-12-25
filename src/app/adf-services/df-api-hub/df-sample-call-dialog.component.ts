import { Component, Inject, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import {
  ArtifactKeyOption,
  DfArtifactCardComponent,
} from 'src/app/shared/components/df-artifact-card/df-artifact-card.component';
import { reachableTables } from 'src/app/shared/access/access-rule';
import { Caller } from 'src/app/shared/access/access.types';

export interface SampleCallData {
  name: string;
  label: string;
  baseUrl: string;
  tables: string[];
  /** Active keys that reach the API. */
  callers: Caller[];
}

/** The same request as curl, JavaScript and Python. */
@Component({
  selector: 'df-sample-call-dialog',
  standalone: true,
  imports: [
    MatButtonModule,
    MatDialogModule,
    TranslocoPipe,
    DfArtifactCardComponent,
  ],
  template: `
    <h2 mat-dialog-title>
      {{ 'services.hub.code.title' | transloco: { name: data.label } }}
    </h2>
    <mat-dialog-content class="card" data-testid="sample-call">
      <df-artifact-card
        [serviceName]="data.name"
        [baseUrl]="data.baseUrl"
        [sampleTable]="table"
        [noTables]="noTables"
        [keys]="keys"
        (createKey)="createKey()"></df-artifact-card>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>
        {{ 'services.access.dialog.close' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
  // Room for the label that stands on the edge of the first field.
  styles: ['.card { padding-top: 8px !important; }'],
})
export class DfSampleCallDialogComponent {
  private router = inject(Router);
  private ref = inject(MatDialogRef);

  /** Keys that read a table, each with one it can read. */
  readonly keys: ArtifactKeyOption[];
  readonly table: string;
  readonly noTables: boolean;

  constructor(@Inject(MAT_DIALOG_DATA) readonly data: SampleCallData) {
    const { name, tables, callers } = data;
    this.keys = callers.flatMap(caller => {
      const [table] = reachableTables(caller.rows, name, tables);
      return table
        ? [{ label: caller.name, apiKey: caller.apiKey, table }]
        : [];
    });
    this.table = tables[0] ?? 'your_table';
    this.noTables = !tables.length;
  }

  createKey(): void {
    this.ref.close();
    this.router.navigate(['/api-connections/api-keys/create']);
  }
}
