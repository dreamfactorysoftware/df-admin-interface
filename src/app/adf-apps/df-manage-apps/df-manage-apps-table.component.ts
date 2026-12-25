import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Clipboard } from '@angular/cdk/clipboard';
import { Component, ElementRef, Inject, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import {
  DfManageTableComponent,
  DfManageTableModules,
} from 'src/app/shared/components/df-manage-table/df-manage-table.component';
import { AppType } from '../../shared/types/apps';
import {
  APP_SERVICE_TOKEN,
  LIMIT_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import {
  GenericCreateResponse,
  GenericListResponse,
} from 'src/app/shared/types/generic-http';
import { TranslocoService } from '@ngneat/transloco';
import { MatDialog } from '@angular/material/dialog';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { UntilDestroy } from '@ngneat/until-destroy';
import { generateApiKey } from 'src/app/shared/utilities/hash';
import { AdditonalAction, Column } from 'src/app/shared/types/table';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfDuplicateDialogComponent } from 'src/app/shared/components/df-duplicate-dialog/df-duplicate-dialog.component';
import { DfConfirmDialogComponent } from 'src/app/shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { faCopy } from 'src/app/shared/icons';
import { catchError, filter, forkJoin, of, switchMap, throwError } from 'rxjs';
import { UsageService, n } from 'src/app/adf-ai-usage/services/usage.service';
import { LimitType } from 'src/app/shared/types/limit';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';
import { DfAccessUsageService } from 'src/app/shared/services/df-access-usage.service';
import { isBuiltIn } from 'src/app/shared/utilities/built-in-key';
import { ownCalls } from 'src/app/shared/live/own-calls';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { DfKeyControlService } from '../key-control/df-key-control.service';
import { KeyState, keyState } from '../key-control/key-state';
import { DfSecretComponent } from 'src/app/shared/components/df-secret/df-secret.component';

/** Threshold state for a key's rate-limit meter. */
type MeterVariant = 'ok' | 'warning' | 'danger';

/** A key's live budget meter: real consumed-vs-cap pulled from the rate-limit
 *  cache counter that governs the key's role. Never synthesized. */
interface KeyMeter {
  consumed: number;
  cap: number;
  ratio: number; // clamped 0..1 for the bar width
  period: string;
  variant: MeterVariant;
  label: string; // "42 / 1000"
}

/** A virtual-key row: the API-key record plus the live metering figures that
 *  turn it from a credential into a metered key. Every metric field is
 *  nullable; null means "no real source for this key" and renders as an honest
 *  empty, never a zero we made up. */
interface VirtualKeyRow {
  id: number;
  name: string;
  role: string;
  roleId: number | null;
  apiKey: string;
  description?: string;
  active: boolean;
  launchUrl: string;
  createdById: number;
  tokens: number | null;
  spendUsd: number | null;
  meter: KeyMeter | null;
  roleActive: boolean;
  changedAt: Date | null;
  roleChangedAt: Date | null;
}

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-apps-table',
  templateUrl: './df-manage-apps-table.component.html',
  styleUrls: [
    '../../shared/components/df-manage-table/df-manage-table.component.scss',
    './df-manage-apps-table.component.scss',
  ],
  standalone: true,
  imports: [
    ...DfManageTableModules,
    DfSecretComponent,
    DecimalPipe,
    CurrencyPipe,
  ],
})
export class DfManageAppsTableComponent extends DfManageTableComponent<VirtualKeyRow> {
  override emptyStateMessage = 'emptyState.apps.message';
  override emptyStateActionLabel = 'emptyState.apps.action';

  // Live metering, keyed for O(1) lookup during row mapping. Populated once,
  // asynchronously; every fetch reads through these so re-fetches stay enriched.
  private usageByApp = new Map<number, { tokens: number; spend: number }>();
  private meterByRole = new Map<number, KeyMeter>();
  private control = inject(DfKeyControlService);
  private table = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The copy that was just made, until its row is shown. */
  private newId: number | null = null;

  constructor(
    @Inject(APP_SERVICE_TOKEN)
    private appsService: DfBaseCrudService,
    @Inject(LIMIT_SERVICE_TOKEN)
    private limitService: DfBaseCrudService,
    private usageService: UsageService,
    router: Router,
    activatedRoute: ActivatedRoute,
    liveAnnouncer: LiveAnnouncer,
    translateService: TranslocoService,
    dialog: MatDialog,
    private snackbarService: DfSnackbarService,
    private clipboard: Clipboard
  ) {
    super(router, activatedRoute, liveAnnouncer, translateService, dialog);
    this.snackbarService.setSnackbarLastEle('', false);
    const extraActions: Array<AdditonalAction<VirtualKeyRow>> = [
      {
        label: 'apps.launchApp',
        function: (row: VirtualKeyRow) => {
          window.open(row.launchUrl, '_blank');
        },
        disabled: (row: VirtualKeyRow) => !row.launchUrl,
      },
      {
        label: 'apps.key.copy',
        function: (row: VirtualKeyRow) => this.copyKey(row),
      },
      {
        label: 'apps.key.replace',
        function: (row: VirtualKeyRow) => this.replaceKey(row),
        disabled: row => isBuiltIn(row),
      },
    ];

    // Add duplicate action before delete action
    const duplicateAction = {
      label: 'duplicate',
      function: (row: VirtualKeyRow) => this.duplicateApp(row),
      icon: faCopy,
    };

    if (this.actions.additional) {
      // Find the delete action index
      const deleteIndex = this.actions.additional.findIndex(
        action => action.label === 'delete'
      );
      if (deleteIndex !== -1) {
        // Insert duplicate before delete
        this.actions.additional.splice(deleteIndex, 0, duplicateAction);
      } else {
        // Add at the beginning if no delete found
        this.actions.additional.unshift(duplicateAction);
      }
      // Add the extra actions at the end
      this.actions.additional.push(...extraActions);
    } else {
      this.actions.additional = [duplicateAction, ...extraActions];
    }

    this.loadMetrics();
    this.enableAccessUsage('app', {
      header: 'accessUsage.lastUsed',
      before: 'meter',
    });
    inject(DfAccessUsageService)
      .load('app')
      .subscribe(({ available }) => {
        if (available) this.insert('meter', this.callsColumn);
      });
  }

  private readonly callsColumn = {
    columnDef: 'calls',
    cell: (row: VirtualKeyRow) => this.accessUsage?.get(row.id)?.requests30d,
    header: 'apps.facts.calls',
  };
  /** Only shown when some key has used AI. */
  private readonly aiColumns = [
    {
      columnDef: 'tokens',
      cell: (row: VirtualKeyRow) => row.tokens,
      header: 'apps.virtualKey.tokens',
    },
    {
      columnDef: 'spend',
      cell: (row: VirtualKeyRow) => row.spendUsd,
      header: 'apps.virtualKey.spend',
    },
  ];

  private insert(before: string, ...added: Array<Column<VirtualKeyRow>>): void {
    const at = this.columns.findIndex(c => c.columnDef === before);
    this.columns = [
      ...this.columns.slice(0, at),
      ...added,
      ...this.columns.slice(at),
    ];
  }

  override columns: Array<Column<VirtualKeyRow>> = [
    {
      columnDef: 'active',
      cell: (row: VirtualKeyRow) => row.active,
      header: 'apps.state.header',
    },
    {
      columnDef: 'name',
      cell: (row: VirtualKeyRow) => row.name,
      header: 'name',
    },
    {
      columnDef: 'role',
      cell: (row: VirtualKeyRow) => row.role,
      header: 'role',
    },
    {
      columnDef: 'apiKey',
      cell: (row: VirtualKeyRow) => row.apiKey,
      header: 'apiKey',
    },
    {
      columnDef: 'meter',
      cell: (row: VirtualKeyRow) => row.meter,
      header: 'apps.virtualKey.rateLimit',
    },
    {
      columnDef: 'actions',
    },
  ];

  mapDataToTable(data: AppType[]): VirtualKeyRow[] {
    const rows = data.map((app: AppType) => this.enrich(this.baseRow(app)));
    this.goToNew(rows);
    return rows;
  }

  private baseRow(app: AppType): VirtualKeyRow {
    return {
      id: app.id,
      name: app.name,
      role: app.roleByRoleId?.name || '',
      roleId: app.roleId ?? null,
      apiKey: app.apiKey,
      description: app.description,
      active: app.isActive,
      launchUrl: app.launchUrl,
      createdById: app.createdById,
      roleActive: app.roleByRoleId?.isActive !== false,
      changedAt: parseDfDate(app.lastModifiedDate),
      roleChangedAt: parseDfDate(app.roleByRoleId?.lastModifiedDate),
      tokens: null,
      spendUsd: null,
      meter: null,
    };
  }

  /** Fold the live metering maps onto a row. Missing entries stay null so the
   *  template can show an honest empty instead of a fabricated zero. */
  private enrich(row: VirtualKeyRow): VirtualKeyRow {
    const usage = this.usageByApp.get(row.id);
    const meter = row.roleId != null ? this.meterByRole.get(row.roleId) : null;
    return {
      ...row,
      tokens: usage ? usage.tokens : null,
      spendUsd: usage ? usage.spend : null,
      meter: meter ?? null,
    };
  }

  /** One-shot load of the two real metering sources: the AI usage aggregate
   *  (per-app tokens + spend) and the rate-limit cache (per-role consumed vs
   *  cap). Both degrade silently to "no data" so a metering hiccup never turns
   *  the key list into an error screen. */
  private loadMetrics(): void {
    forkJoin({
      usage: this.usageService.loadAll('30d').pipe(catchError(() => of(null))),
      limits: this.limitService
        .getAll<GenericListResponse<LimitType>>({
          limit: 0,
          related: 'limit_cache_by_limit_id',
          errorHandling: 'silent',
        })
        .pipe(catchError(() => of(null))),
    }).subscribe(({ usage, limits }) => {
      if (usage) {
        this.usageByApp.clear();
        for (const row of usage.raw.by_app ?? []) {
          if (row.app_id == null) {
            continue;
          }
          this.usageByApp.set(row.app_id, {
            tokens: n(row.input_tokens) + n(row.output_tokens),
            spend: n(row.cost_usd),
          });
        }
      }
      if ([...this.usageByApp.values()].some(u => u.tokens || u.spend)) {
        this.insert('actions', ...this.aiColumns);
      }
      if (limits) {
        this.meterByRole = this.buildMeters(limits.resource ?? []);
      }
      this.enrichExistingRows();
    });
  }

  /** Tightest active role-scoped limit per role. A key runs under its role, so
   *  that role's rate limit is the real cap governing the key. Global and
   *  user/service-scoped limits are intentionally excluded: they don't map to a
   *  single key. */
  private buildMeters(limits: LimitType[]): Map<number, KeyMeter> {
    const byRole = new Map<number, KeyMeter>();
    for (const limit of limits) {
      if (!limit.isActive || limit.roleId == null) {
        continue;
      }
      const cache = limit.limitCacheByLimitId?.[0];
      const cap = cache?.max ?? limit.rate;
      if (!cap || cap <= 0) {
        continue;
      }
      const consumed = cache?.attempts ?? 0;
      const meter = this.toMeter(consumed, cap, limit.period);
      const existing = byRole.get(limit.roleId);
      if (!existing || meter.ratio > existing.ratio) {
        byRole.set(limit.roleId, meter);
      }
    }
    return byRole;
  }

  private toMeter(consumed: number, cap: number, period: string): KeyMeter {
    const ratio = Math.max(0, Math.min(1, cap > 0 ? consumed / cap : 0));
    let variant: MeterVariant = 'ok';
    if (ratio >= 0.9) {
      variant = 'danger';
    } else if (ratio >= 0.75) {
      variant = 'warning';
    }
    return {
      consumed,
      cap,
      ratio,
      period,
      variant,
      label: `${consumed} / ${cap}`,
    };
  }

  private enrichExistingRows(): void {
    if (!this.dataSource.data.length) {
      return;
    }
    this.dataSource.data = this.dataSource.data.map(row => this.enrich(row));
  }

  protected override compactColumns = ['role'];

  filterQuery = getFilterQuery('apps');

  protected override deleteNote = () => 'deleteNote.app';

  /** How the key is doing, by the same rule as on its own page. */
  stateOf(row: VirtualKeyRow): KeyState {
    const usage = this.accessUsage?.get(row.id);
    const lastDeniedAt = parseDfDate(usage?.lastDeniedAt);
    return keyState(
      {
        ...row,
        // A key it does not list yet was only just made.
        usageKnown: !!this.accessUsage?.available,
        lastUsedAt: parseDfDate(usage?.lastUsedAt),
        lastDeniedAt,
        ownRefusalAt: ownCalls(row.id, lastDeniedAt).refusedAt,
      },
      Date.now()
    );
  }

  /** Where there is no room for a column, only this is worth a word. */
  refuses({ word }: KeyState): boolean {
    return ['stopped', 'stoppedCalled', 'refused', 'roleOff'].includes(word);
  }

  /** Stopping asks first; starting takes nothing away. */
  toggle(row: VirtualKeyRow): void {
    (row.active ? this.control.stop(row) : this.control.start(row)).subscribe({
      next: () => this.refreshTable(),
      // The interceptor has said what went wrong.
      error: () => undefined,
    });
  }

  copyKey(row: VirtualKeyRow): void {
    if (this.clipboard.copy(row.apiKey)) {
      this.snackbarService.openSnackBar('apps.key.copied', 'success');
    }
  }

  private replaceKey(row: VirtualKeyRow): void {
    this.dialog
      .open(DfConfirmDialogComponent, {
        data: {
          title: 'apps.key.replaceTitle',
          message: row.active
            ? 'apps.key.replaceMessage'
            : 'apps.key.replaceStopped',
          confirm: 'apps.key.replace',
          item: row.name,
          destructive: true,
        },
        restoreFocus: dialogOpener(),
      })
      .afterClosed()
      .pipe(
        filter(Boolean),
        switchMap(() =>
          this.appsService.update(
            row.id,
            { api_key: generateApiKey() },
            { snackbarSuccess: 'apps.key.replaced' }
          )
        )
      )
      .subscribe(() => this.refreshTable());
  }

  override deleteRow(row: VirtualKeyRow): void {
    this.appsService
      .delete(row.id, { snackbarSuccess: 'apps.deleteSuccess' })
      .subscribe(() => this.refreshTable());
  }

  refreshTable(
    limit?: number,
    offset?: number,
    filter = this.searchFilter()
  ): void {
    this.fetchTable(this.appsService, {
      limit,
      offset,
      filter,
      related: 'role_by_role_id',
      fields: '*',
      sort: 'name',
    });
  }

  duplicateApp(row: VirtualKeyRow): void {
    // First, get the full app details
    this.appsService
      .get<AppType>(row.id)
      .pipe(
        catchError(error => {
          console.error('Failed to fetch app details:', error);
          return throwError(() => error);
        })
      )
      .subscribe(app => {
        // Get all existing app names for validation
        this.appsService
          .getAll<GenericListResponse<AppType>>({ limit: 1000 })
          .subscribe(allApps => {
            const existingNames = allApps.resource.map(a => a.name);

            const dialogRef = this.dialog.open(DfDuplicateDialogComponent, {
              width: '400px',
              data: {
                title: 'apps.duplicate.title',
                message: 'apps.duplicate.message',
                label: 'apps.duplicate.nameLabel',
                note: app.roleId
                  ? this._translateService.translate('apps.duplicate.note')
                  : undefined,
                originalName: app.name,
                existingNames: existingNames,
              },
            });

            dialogRef.afterClosed().subscribe(newName => {
              if (newName) {
                // Create a copy of the app with the new name
                // Using snake_case as expected by the API
                const duplicatedApp = {
                  name: newName,
                  description: app.description,
                  api_key: generateApiKey(),
                  is_active: app.isActive,
                  type: app.type,
                  role_id: app.roleId || null,
                  // Copy app location specific fields
                  url: app.url || null,
                  storage_service_id: app.storageServiceId || null,
                  storage_container: app.storageContainer || null,
                  path: app.path || null,
                  // Copy additional settings
                  requires_fullscreen: app.requiresFullscreen,
                  allow_fullscreen_toggle: app.allowFullscreenToggle,
                  toggle_location: app.toggleLocation,
                };

                // Wrap in resource array as expected by the API
                const payload = {
                  resource: [duplicatedApp],
                };

                // Create the new app
                this.appsService
                  .create<GenericCreateResponse>(payload, {
                    snackbarSuccess: 'apps.alerts.duplicateSuccess',
                    fields: '*',
                    related: 'role_by_role_id',
                  })
                  .pipe(
                    catchError(error => {
                      console.error('Failed to duplicate app:', error);
                      return throwError(() => error);
                    })
                  )
                  .subscribe(({ resource }) => {
                    this.newId = resource[0].id;
                    this.showAll();
                  });
              }
            });
          });
      });
  }

  /** A search or filter would hide the row that was just made. */
  private showAll(): void {
    this.accessUsage?.filter.setValue('any');
    this.currentFilter.setValue('', { emitEvent: false });
    this.refreshTable();
  }

  /** Turns to the page of the new row and puts the focus on its name. */
  private goToNew(rows: VirtualKeyRow[]): void {
    const at = rows.findIndex(row => row.id === this.newId);
    if (at < 0) return;
    this.newId = null;
    setTimeout(() => {
      // Sorted by something else, it is where the sorting puts it.
      const shown = this.dataSource.sortData(rows, this.sort);
      const page = Math.floor(
        shown.findIndex(row => row.id === rows[at].id) / this.paginator.pageSize
      );
      if (page !== this.paginator.pageIndex) {
        this.paginator.pageIndex = page;
        this.dataSource.paginator = this.paginator;
      }
      setTimeout(() =>
        this.table.nativeElement
          .querySelector<HTMLElement>(`a.row-link[href$="/${rows[at].id}"]`)
          ?.focus()
      );
    });
  }
}
