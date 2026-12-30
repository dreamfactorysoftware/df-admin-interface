import { DatePipe, NgFor, NgIf } from '@angular/common';
import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import { Component, OnInit, inject } from '@angular/core';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { Router } from '@angular/router';
import {
  TranslocoPipe,
  TranslocoService,
  provideTranslocoScope,
} from '@ngneat/transloco';
import { EMPTY, Observable, catchError, finalize, forkJoin, of } from 'rxjs';
import {
  AlertType,
  DfAlertComponent,
} from 'src/app/shared/components/df-alert/df-alert.component';
import {
  BadgeVariant,
  DfBadgeComponent,
} from 'src/app/shared/components/df-badge/df-badge.component';
import {
  ConfirmDialogOptions,
  DfConfirmDialogComponent,
} from 'src/app/shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { DfEmptyStateComponent } from 'src/app/shared/components/df-empty-state/df-empty-state.component';
import { SERVICES_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { ROUTES } from 'src/app/shared/types/routes';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';
import { DfOpenApiDialogComponent } from '../df-openapi-dialog/df-openapi-dialog.component';
import { DfSnapshotHistoryDialogComponent } from '../df-snapshot-history-dialog/df-snapshot-history-dialog.component';
import {
  DfTableDiffDialogComponent,
  DiffDialogMode,
} from '../df-table-diff-dialog/df-table-diff-dialog.component';
import { DfSchemaContractsService } from '../services/df-schema-contracts.service';
import {
  ContractMode,
  DriftSeverity,
  RuntimeEnforcement,
  ServiceDescriptor,
  ServiceSummary,
  TableEntry,
  TablesResponse,
} from '../types';

/**
 * Service types treated as SQL for the purposes of the schema-contracts
 * picker. Mirrors the connector list in
 * df-schema-contracts/docs/CANONICAL_SCHEMA_JSON.md.
 */
const SQL_SERVICE_TYPES: ReadonlySet<string> = new Set([
  'mysql',
  'pgsql',
  'sqlite',
  'sqlsrv',
  'oracle',
  'snowflake',
  'ibmdb2',
  'informix',
  'firebird',
  'sqlanywhere',
  'memsql',
  'databricks',
  'trino',
  'hana',
  'dremio',
]);

type TableState = DriftSeverity | 'none' | 'unlocked';
type TableRow = TableEntry & { state: TableState; light: BadgeVariant };

const LIGHTS: Record<TableState, BadgeVariant> = {
  unlocked: 'neutral',
  none: 'success',
  breaking: 'danger',
  potentially_breaking: 'warning',
  additive: 'warning',
  cosmetic: 'neutral',
};

@Component({
  selector: 'df-manage-schema-contracts',
  templateUrl: './df-manage-schema-contracts.component.html',
  styleUrls: ['./df-manage-schema-contracts.component.scss'],
  standalone: true,
  imports: [
    DatePipe,
    DfAlertComponent,
    DfBadgeComponent,
    DfEmptyStateComponent,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatSelectModule,
    MatTableModule,
    NgFor,
    NgIf,
    ReactiveFormsModule,
    TranslocoPipe,
  ],
  providers: [provideTranslocoScope('schemaContracts')],
})
export class DfManageSchemaContractsComponent implements OnInit {
  private readonly servicesApi = inject(SERVICES_SERVICE_TOKEN);
  private readonly contracts = inject(DfSchemaContractsService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly snackbar = inject(DfSnackbarService);
  private readonly transloco = inject(TranslocoService);

  readonly serviceControl = new FormControl<string | null>(null);
  readonly displayedColumns = ['name', 'drift', 'version', 'actions'];
  readonly modes: ContractMode[] = ['none', 'auto', 'strict'];
  readonly enforcements: RuntimeEnforcement[] = [
    'off',
    'shape_response',
    'strict',
  ];
  readonly rules = new FormGroup({
    mode: new FormControl<ContractMode>('none', { nonNullable: true }),
    runtimeEnforcement: new FormControl<RuntimeEnforcement>('off', {
      nonNullable: true,
    }),
    archiveRetentionCount: new FormControl<number | null>(
      null,
      Validators.min(0)
    ),
  });

  /** Null until loaded. */
  sqlServices: ServiceDescriptor[] | null = null;
  tablesResponse: (TablesResponse & { tables: TableRow[] }) | null = null;
  serviceSummary: ServiceSummary | null = null;
  loadError = '';
  busyAction = false;

  trackByName = (_: number, item: { name: string }) => item.name;

  ngOnInit(): void {
    this.servicesApi
      .getAll<{ resource: ServiceDescriptor[] }>({ limit: 1000, sort: 'name' })
      .subscribe(({ resource }) => {
        this.sqlServices = (resource ?? []).filter(s =>
          SQL_SERVICE_TYPES.has((s.type ?? '').toLowerCase())
        );
        if (this.sqlServices.length === 1) {
          this.serviceControl.setValue(this.sqlServices[0].name);
          this.refreshTables();
        }
      });
  }

  connect(): void {
    this.router.navigate([
      ROUTES.API_CONNECTIONS,
      ROUTES.API_TYPES,
      ROUTES.DATABASE,
      ROUTES.CREATE,
    ]);
  }

  refreshTables(): void {
    const name = this.serviceControl.value;
    if (!name) return;
    this.loadError = '';
    forkJoin({
      tables: this.contracts.listTables(name).pipe(
        catchError(err => {
          this.loadError = normalizeError(err).message;
          return of(null);
        })
      ),
      summary: this.contracts
        .getServiceSummary(name)
        .pipe(catchError(() => of(null))),
    }).subscribe(({ tables, summary }) => {
      // Another database was picked in the meantime.
      if (name !== this.serviceControl.value) return;
      this.tablesResponse = tables && {
        ...tables,
        tables: tables.tables.map(t => {
          const state = stateOf(t);
          return { ...t, state, light: LIGHTS[state] };
        }),
      };
      this.showSummary(summary);
    });
  }

  private showSummary(summary: ServiceSummary | null): void {
    this.serviceSummary = summary;
    this.rules.reset({
      mode: summary?.mode,
      runtimeEnforcement: summary?.runtimeEnforcement,
      archiveRetentionCount: summary?.archiveRetentionCount ?? null,
    });
  }

  /** One change at a time; the toast of a failed one comes from the shell. */
  private run<T>(request: Observable<T>, done: (result: T) => void): void {
    this.busyAction = true;
    request
      .pipe(
        catchError(() => EMPTY),
        finalize(() => (this.busyAction = false))
      )
      .subscribe(done);
  }

  private notify(
    key: string,
    params: Record<string, unknown> = {},
    type: AlertType = 'success'
  ): void {
    this.snackbar.openSnackBar(this.text(key, params), type);
  }

  private text(key: string, params: Record<string, unknown> = {}): string {
    return this.transloco.translate(`schemaContracts.${key}`, params);
  }

  saveConfig(): void {
    const name = this.serviceControl.value;
    if (!name || this.rules.invalid) return;
    this.run(
      this.contracts.updateServiceConfig(name, this.rules.getRawValue()),
      updated => {
        this.showSummary(updated);
        this.notify('settings.saved');
      }
    );
  }

  promote(): void {
    const name = this.serviceControl.value;
    if (!name) return;
    this.run(this.contracts.promoteService(name), ({ summary }) => {
      const parts = [
        summary.tablesPromoted &&
          this.text('result.promoted', { n: summary.tablesPromoted }),
        summary.tablesNeedsReview &&
          this.text('result.review', { n: summary.tablesNeedsReview }),
        summary.tablesNoDrift &&
          this.text('result.unchanged', { n: summary.tablesNoDrift }),
      ].filter(Boolean);
      this.snackbar.openSnackBar(
        parts.join(', ') || this.text('result.nothing'),
        summary.tablesNeedsReview ? 'warning' : 'success'
      );
      this.refreshTables();
    });
  }

  private confirm(data: ConfirmDialogOptions, then: () => void): void {
    this.dialog
      .open(DfConfirmDialogComponent, { data, restoreFocus: dialogOpener() })
      .afterClosed()
      .subscribe(ok => ok && then());
  }

  unlockService(): void {
    const name = this.serviceControl.value;
    if (!name) return;
    this.confirm(
      {
        title: 'schemaContracts.confirm.unlockAllTitle',
        message: 'schemaContracts.confirm.unlockAll',
        confirm: 'schemaContracts.settings.unlockAll',
        item: name,
        destructive: true,
      },
      () =>
        this.run(this.contracts.unlockService(name), () => {
          this.notify('result.unlockedAll', { name });
          this.refreshTables();
        })
    );
  }

  lock(table: string): void {
    const service = this.serviceControl.value;
    if (!service) return;
    this.run(this.contracts.lockTable(service, table), result => {
      const same = result.lockResult === 'no_change';
      this.notify(
        same ? 'result.no_change' : 'result.locked',
        { name: table, version: result.contractVersion },
        same ? 'info' : 'success'
      );
      this.refreshTables();
    });
  }

  unlock(row: TableEntry): void {
    const service = this.serviceControl.value;
    if (!service) return;
    this.confirm(
      {
        title: 'schemaContracts.confirm.unlockTitle',
        message: 'schemaContracts.confirm.unlock',
        confirm: 'schemaContracts.unlock',
        item: row.name,
        destructive: true,
      },
      () =>
        this.run(this.contracts.unlockTable(service, row.name), () => {
          this.notify('result.unlocked', { name: row.name });
          this.refreshTables();
        })
    );
  }

  /** `diff` shows the drift, `test` what locking would do right now. */
  viewDiff(row: TableEntry, mode: DiffDialogMode): void {
    this.dialog
      .open(DfTableDiffDialogComponent, {
        ...DF_DIALOG.large,
        restoreFocus: dialogOpener(),
        data: { service: this.serviceControl.value, table: row.name, mode },
      })
      .afterClosed()
      .subscribe(lock => lock && this.lock(row.name));
  }

  viewHistory(row: TableEntry): void {
    this.dialog.open(DfSnapshotHistoryDialogComponent, {
      ...DF_DIALOG.large,
      restoreFocus: dialogOpener(),
      data: { service: this.serviceControl.value, table: row.name },
    });
  }

  viewOpenApi(row: TableEntry): void {
    this.dialog.open(DfOpenApiDialogComponent, {
      ...DF_DIALOG.large,
      restoreFocus: dialogOpener(),
      data: { service: this.serviceControl.value, table: row.name },
    });
  }
}

/** The worst change on the table, not the most common one. */
function stateOf({ locked, drift }: TableEntry): TableState {
  if (!locked) return 'unlocked';
  if (!drift?.hasDrift) return 'none';
  if (drift.hasBreaking) return 'breaking';
  if (drift.summary.potentiallyBreakingCount) return 'potentially_breaking';
  return drift.summary.additiveCount ? 'additive' : 'cosmetic';
}
