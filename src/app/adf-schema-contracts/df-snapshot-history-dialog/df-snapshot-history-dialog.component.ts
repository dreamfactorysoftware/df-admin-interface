import { DatePipe, NgFor, NgIf } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe, provideTranslocoScope } from '@ngneat/transloco';
import { DfBadgeComponent } from 'src/app/shared/components/df-badge/df-badge.component';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { DfSchemaContractsService } from '../services/df-schema-contracts.service';
import { SnapshotHistoryEntry } from '../types';

/** Every locked version of a table, each with its schema. */
@Component({
  selector: 'df-snapshot-history-dialog',
  standalone: true,
  imports: [
    DatePipe,
    DfBadgeComponent,
    MatButtonModule,
    MatDialogModule,
    NgFor,
    NgIf,
    TranslocoPipe,
  ],
  providers: [provideTranslocoScope('schemaContracts')],
  template: `
    <h2 mat-dialog-title>
      <span
        [textContent]="
          'schemaContracts.historyDialog.title'
            | transloco: { name: data.table }
        "></span>
    </h2>
    <mat-dialog-content>
      <p *ngIf="error" role="alert">{{ error }}</p>
      <p *ngIf="versions && !versions.length">
        {{ 'schemaContracts.historyDialog.empty' | transloco }}
      </p>
      <table class="rows" *ngIf="versions?.length">
        <thead>
          <tr>
            <th>{{ 'schemaContracts.version' | transloco }}</th>
            <th>{{ 'schemaContracts.historyDialog.status' | transloco }}</th>
            <th>{{ 'schemaContracts.historyDialog.locked' | transloco }}</th>
            <th class="hash">
              {{ 'schemaContracts.historyDialog.hash' | transloco }}
            </th>
            <th class="fit"></th>
          </tr>
        </thead>
        <tbody>
          <ng-container *ngFor="let v of versions">
            <tr>
              <td>{{ v.contractVersion }}</td>
              <td>
                <df-badge
                  [variant]="v.status === 'active' ? 'success' : 'neutral'"
                  [label]="
                    'schemaContracts.historyDialog.' + v.status | transloco
                  "></df-badge>
              </td>
              <td>{{ v.createdDate | date: 'MMM d, y, HH:mm' }}</td>
              <td class="hash df-mono" [title]="v.schemaHash">
                {{ v.schemaHash.slice(0, 12) }}
              </td>
              <td class="fit">
                <button
                  mat-stroked-button
                  type="button"
                  [attr.aria-expanded]="selected === v.contractVersion"
                  (click)="viewVersion(v)">
                  {{
                    (selected === v.contractVersion
                      ? 'schemaContracts.historyDialog.hide'
                      : 'schemaContracts.historyDialog.show'
                    ) | transloco
                  }}
                </button>
              </td>
            </tr>
            <tr *ngIf="selected === v.contractVersion" class="open">
              <td colspan="5">
                <pre class="df-code">{{ schemaJson }}</pre>
              </td>
            </tr>
          </ng-container>
        </tbody>
      </table>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-stroked-button mat-dialog-close type="button">
        {{ 'close' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
  styleUrls: ['./df-snapshot-history-dialog.component.scss'],
})
export class DfSnapshotHistoryDialogComponent implements OnInit {
  private readonly contracts = inject(DfSchemaContractsService);
  readonly data: { service: string; table: string } = inject(MAT_DIALOG_DATA);

  /** Null until loaded. */
  versions: SnapshotHistoryEntry[] | null = null;
  selected: number | null = null;
  schemaJson = '';
  error = '';

  ngOnInit(): void {
    this.contracts.listSnapshots(this.data.service, this.data.table).subscribe({
      next: response => (this.versions = response.versions ?? []),
      error: err => (this.error = normalizeError(err).message),
    });
  }

  viewVersion({ contractVersion }: SnapshotHistoryEntry): void {
    if (this.selected === contractVersion) {
      this.selected = null;
      return;
    }
    this.error = '';
    this.contracts
      .getSnapshotVersion(this.data.service, this.data.table, contractVersion)
      .subscribe({
        next: snapshot => {
          this.selected = contractVersion;
          this.schemaJson = JSON.stringify(snapshot.schema, null, 2);
        },
        error: err => (this.error = normalizeError(err).message),
      });
  }
}
