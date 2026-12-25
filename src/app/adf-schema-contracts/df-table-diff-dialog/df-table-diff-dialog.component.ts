import { KeyValuePipe, NgFor, NgIf } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe, provideTranslocoScope } from '@ngneat/transloco';
import { Observable } from 'rxjs';
import {
  BadgeVariant,
  DfBadgeComponent,
} from 'src/app/shared/components/df-badge/df-badge.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { DfSchemaContractsService } from '../services/df-schema-contracts.service';
import {
  DriftChange,
  DriftSeverity,
  TableDiffResponse,
  TestResponse,
} from '../types';

/** `diff` = drift from the locked version; `test` = what locking would do. */
export type DiffDialogMode = 'diff' | 'test';

interface DialogData {
  service: string;
  table: string;
  mode: DiffDialogMode;
}

const ORDER: DriftSeverity[] = [
  'breaking',
  'potentially_breaking',
  'additive',
  'cosmetic',
];

/** Closes with true when the user wants to lock the table as it is now. */
@Component({
  selector: 'df-table-diff-dialog',
  standalone: true,
  imports: [
    DfBadgeComponent,
    DfDisclosureComponent,
    KeyValuePipe,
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
          (data.mode === 'test'
            ? 'schemaContracts.diff.previewTitle'
            : 'schemaContracts.diff.title'
          ) | transloco: { name: data.table }
        "></span>
    </h2>
    <mat-dialog-content>
      <p *ngIf="error" role="alert">{{ error }}</p>
      <ng-container *ngIf="report">
        <p>{{ headline | transloco: { version } }}</p>
        <table class="rows" *ngIf="changes.length">
          <tbody>
            <tr *ngFor="let c of changes">
              <td class="fit">
                <df-badge
                  [variant]="lights[c.severity]"
                  [label]="
                    'schemaContracts.state.' + c.severity | transloco
                  "></df-badge>
              </td>
              <td>
                <span class="df-mono">{{ c.path }}</span>
                <span class="kind">{{ c.kind }}</span>
                <dl *ngIf="c.detail">
                  <div *ngFor="let d of c.detail | keyvalue">
                    <dt>{{ d.key }}</dt>
                    <dd>{{ d.value }}</dd>
                  </div>
                </dl>
              </td>
            </tr>
          </tbody>
        </table>
        <df-disclosure
          *ngIf="candidateJson"
          [title]="'schemaContracts.diff.candidate' | transloco">
          <pre class="df-code">{{ candidateJson }}</pre>
        </df-disclosure>
      </ng-container>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-stroked-button mat-dialog-close type="button">
        {{ 'close' | transloco }}
      </button>
      <button
        *ngIf="canLock"
        mat-flat-button
        color="primary"
        type="button"
        [mat-dialog-close]="true">
        {{ 'schemaContracts.diff.lock' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
  styleUrls: ['./df-table-diff-dialog.component.scss'],
})
export class DfTableDiffDialogComponent implements OnInit {
  private readonly contracts = inject(DfSchemaContractsService);
  readonly data: DialogData = inject(MAT_DIALOG_DATA);

  readonly lights: Record<DriftSeverity, BadgeVariant> = {
    breaking: 'danger',
    potentially_breaking: 'warning',
    additive: 'warning',
    cosmetic: 'neutral',
  };

  report: TableDiffResponse | TestResponse | null = null;
  changes: DriftChange[] = [];
  candidateJson = '';
  headline = '';
  version: number | null = null;
  canLock = false;
  error = '';

  ngOnInit(): void {
    const { service, table, mode } = this.data;
    const report$: Observable<TableDiffResponse | TestResponse> =
      mode === 'test'
        ? this.contracts.testTable(service, table)
        : this.contracts.getTableDiff(service, table);
    report$.subscribe({
      next: report => this.show(report),
      error: err => (this.error = normalizeError(err).message),
    });
  }

  private show(report: TableDiffResponse | TestResponse): void {
    this.report = report;
    this.changes = report.changes
      .map(c => ({ ...c, detail: flat(c.detail) }))
      .sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
    this.candidateJson = report.candidate
      ? JSON.stringify(report.candidate, null, 2)
      : '';
    this.canLock =
      'wouldBeAction' in report
        ? report.wouldBeAction !== 'no_change'
        : report.hasDrift;
    if (!this.canLock) {
      this.headline = 'schemaContracts.diff.same';
      this.version = report.activeSnapshotVersion;
    } else if ('wouldBeVersion' in report) {
      this.headline = 'schemaContracts.diff.next';
      this.version = report.wouldBeVersion;
    } else {
      this.headline = 'schemaContracts.diff.since';
      this.version = report.activeSnapshotVersion;
    }
  }
}

/** One line per detail: nested values as JSON, without their empty parts. */
function flat(detail: Record<string, unknown>): Record<string, unknown> {
  const filled = (_: string, value: unknown) =>
    value === null || value === false || (value as [])?.length === 0
      ? undefined
      : value;
  return Object.fromEntries(
    Object.entries(detail ?? {}).map(([key, value]) => [
      key,
      value && typeof value === 'object'
        ? JSON.stringify(value, filled)
        : String(value),
    ])
  );
}
