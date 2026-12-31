import { DfCopyComponent } from '../../shared/components/df-copy/df-copy.component';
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
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { TranslocoService } from '@ngneat/transloco';
import { MatDialog } from '@angular/material/dialog';
import { getFilterQuery } from 'src/app/shared/utilities/filter-queries';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { AdditonalAction, Column } from 'src/app/shared/types/table';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { Observable, Subscription, catchError, forkJoin, of } from 'rxjs';
import { UsageService, n } from 'src/app/adf-ai-usage/services/usage.service';
import { LimitType } from 'src/app/shared/types/limit';
import { DfAccessUsageService } from 'src/app/shared/services/df-access-usage.service';
import { isBuiltIn } from 'src/app/shared/utilities/built-in-key';
import { ownCalls } from 'src/app/shared/live/own-calls';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { DfKeyWatchComponent } from '../df-key-watch/df-key-watch.component';
import { DfKeyControlService } from '../key-control/df-key-control.service';
import { StartKeyChoice } from '../key-control/df-start-key-dialog.component';
import { noLimits } from 'src/app/adf-limits/types';
import { KeyState, KeyWord, keyState } from '../key-control/key-state';
import { DfPresentationService } from 'src/app/shared/services/df-presentation.service';
import { maskSecret } from 'src/app/shared/utilities/mask';
import { countText } from 'src/app/shared/calls/call-counts';
import { shortTime } from 'src/app/shared/calls/when';
import {
  DfKeyCallsService,
  KeyCalls,
  deniedIn,
  onlyTested,
  weekOf,
} from './key-calls.service';

/** Threshold state for a key's rate-limit meter. */
type MeterVariant = 'ok' | 'warning' | 'danger';

/** A key's live budget meter: real consumed-vs-cap pulled from the rate-limit
 *  cache counter that governs the key's role. Never synthesized. */
interface KeyMeter {
  /** Its rate limit. */
  id: number;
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

/** What a key is, whoever calls with it. */
const WITHOUT_CALLS: KeyWord[] = ['stopped', 'roleOff', 'noRole', 'builtIn'];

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
    DfCopyComponent,
    DecimalPipe,
    CurrencyPipe,
    DfKeyWatchComponent,
  ],
})
export class DfManageAppsTableComponent extends DfManageTableComponent<VirtualKeyRow> {
  override emptyStateMessage = 'emptyState.apps.message';
  override emptyStateActionLabel = 'emptyState.apps.action';

  // Live metering, keyed for O(1) lookup during row mapping. Populated once,
  // asynchronously; every fetch reads through these so re-fetches stay enriched.
  private usageByApp = new Map<number, { tokens: number; spend: number }>();
  private meterByRole = new Map<number, KeyMeter>();
  /** Undefined until the rate limits are read, false when they could not be. */
  limitsKnown: boolean | undefined;
  private control = inject(DfKeyControlService);
  private table = inject<ElementRef<HTMLElement>>(ElementRef);
  private keyCalls = inject(DfKeyCallsService);
  private readingCalls = new Subscription();
  /** Null where the server keeps no log of calls, undefined until it is read. */
  calls: KeyCalls | null | undefined;
  /** Key -> what its cells say. */
  callCells = new Map<
    number,
    { calls: string; refused: string | 0; limited: string | 0 }
  >();
  private lastTexts = new Map<number, string>();
  /** Key -> when it was made. A database can give it the number of an earlier
   *  one, whose calls are not its own. */
  private made = new Map<number, Date | null>();
  /** Keys somebody asked to see; all others are covered. */
  private shownKeys = new Set<number>();
  /** The key that was just stopped: somebody may still try it. */
  stopped: { id: number; name: string } | null = null;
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
        label: 'giveAccess.copyKey',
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
    this.loadCalls();
    inject(DfPresentationService)
      .on$.pipe(untilDestroyed(this))
      .subscribe(on => on && this.shownKeys.clear());
    this.enableAccessUsage('app', {
      header: 'accessUsage.lastUsed',
      before: 'meter',
    });
    inject(DfAccessUsageService)
      .load('app')
      .subscribe(({ available }) => {
        this.lastTexts.clear();
        if (available && !this.columns.includes(this.callsColumn)) {
          this.insert('meter', this.callsColumn);
        }
      });
  }

  private readonly callsColumn = {
    columnDef: 'calls',
    // The log where there is one. Until that is known nothing is shown: the
    // older count is for another period, and of an earlier key as well.
    cell: (row: VirtualKeyRow) =>
      this.calls
        ? (this.calls.counts.get(row.id)?.calls ?? 0)
        : this.calls === null
          ? this.accessUsage?.get(row.id)?.requests30d
          : undefined,
    header: 'apps.facts.callsWeek',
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

  /** Working, refused, stopped, built in: every key has something to say. */
  protected override showsState = () => true;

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
    for (const app of data) this.made.set(app.id, parseDfDate(app.createdDate));
    this.lastTexts.clear();
    const all = data.map((app: AppType) => this.enrich(this.baseRow(app)));
    // Those every install comes with are not what people look for.
    const rows = [
      ...all.filter(row => !isBuiltIn(row)),
      ...all.filter(isBuiltIn),
    ];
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
   *  cap). A failure of one never turns the key list into an error screen: the
   *  usage is left out, and the limits are said to be not known. */
  private loadMetrics(): void {
    forkJoin({
      usage: this.usageService.loadAll('30d').pipe(catchError(() => of(null))),
      limits: this.limitService
        .getAll<GenericListResponse<LimitType>>({
          limit: 0,
          related: 'limit_cache_by_limit_id',
          errorHandling: 'silent',
        })
        .pipe(catchError(error => noLimits<LimitType>(error))),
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
      this.limitsKnown = !!limits;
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
      const meter = this.toMeter(limit.id, consumed, cap, limit.period);
      const existing = byRole.get(limit.roleId);
      if (!existing || meter.ratio > existing.ratio) {
        byRole.set(limit.roleId, meter);
      }
    }
    return byRole;
  }

  private toMeter(
    id: number,
    consumed: number,
    cap: number,
    period: string
  ): KeyMeter {
    const ratio = Math.max(0, Math.min(1, cap > 0 ? consumed / cap : 0));
    let variant: MeterVariant = 'ok';
    if (ratio >= 0.9) {
      variant = 'danger';
    } else if (ratio >= 0.75) {
      variant = 'warning';
    }
    return {
      id,
      consumed,
      cap,
      ratio,
      period,
      variant,
      label: `${consumed} / ${cap}`,
    };
  }

  private loadCalls(): void {
    // An older answer must not follow a newer one.
    this.readingCalls.unsubscribe();
    this.readingCalls = this.keyCalls
      .read()
      .pipe(untilDestroyed(this))
      .subscribe(calls => {
        this.calls = calls;
        this.callCells = new Map(
          [...(calls?.counts ?? [])]
            .filter(([, count]) => count.calls)
            .map(([id, count]) => [
              id,
              {
                calls: countText(count.calls, calls?.atLeast),
                refused:
                  count.refused && countText(count.refused, calls?.atLeast),
                limited:
                  count.limited && countText(count.limited, calls?.atLeast),
              },
            ])
        );
        this.lastTexts.clear();
        if (!calls) {
          this.callsColumn.header = 'apps.facts.calls';
          return;
        }
        if (this.accessUsage) this.accessUsage.lastOf = this.lastCall;
        if (!this.columns.includes(this.callsColumn)) {
          this.insert('meter', this.callsColumn);
        }
      });
  }

  /** From the log; from before the log began, what was known until then. */
  private lastCall = (id: number): Date | null => {
    const { calls } = this;
    const before = this.own(id, this.accessUsage?.get(id)?.lastUsedAt);
    return (
      calls?.last.get(id) ??
      (calls && before && before < calls.from ? before : null)
    );
  };

  private own(id: number, at?: string | null): Date | null {
    const date = parseDfDate(at);
    const made = this.made.get(id);
    return date && made && date < made ? null : date;
  }

  lastText(id: number): string {
    let text = this.lastTexts.get(id);
    if (text === undefined) {
      text = shortTime(this.lastCall(id));
      this.lastTexts.set(id, text);
    }
    return text;
  }

  private enrichExistingRows(): void {
    if (!this.dataSource.data.length) {
      return;
    }
    this.dataSource.data = this.dataSource.data.map(row => this.enrich(row));
  }

  protected override compactColumns = ['role'];

  filterQuery = getFilterQuery('apps');

  /**
   * How the key is doing, by the same rule as on its own page. With a log of
   * calls a refusal is a rule at work, and only one that needs somebody
   * carries the orange light.
   */
  stateOf(row: VirtualKeyRow): KeyState {
    const usage = this.accessUsage?.get(row.id);
    const lastDeniedAt = deniedIn(
      this.calls,
      row.id,
      this.own(row.id, usage?.lastDeniedAt)
    );
    return keyState(
      {
        ...row,
        builtIn: isBuiltIn(row),
        // A key it does not list yet was only just made.
        usageKnown: !!this.accessUsage?.available,
        lastUsedAt: this.own(row.id, usage?.lastUsedAt),
        lastDeniedAt,
        ownRefusalAt: ownCalls(row.id, lastDeniedAt).refusedAt,
        look: this.calls ? this.calls.look.has(row.id) : null,
        tested: this.onlyTested(row.id),
        week: weekOf(this.calls, row.id),
      },
      Date.now()
    );
  }

  /** Null while the log is read, where the state depends on its calls. */
  knownState(row: VirtualKeyRow): KeyState | null {
    const state = this.stateOf(row);
    return this.calls === undefined && !WITHOUT_CALLS.includes(state.word)
      ? null
      : state;
  }

  onlyTested = (id: number): boolean =>
    onlyTested(
      this.calls,
      id,
      this.own(id, this.accessUsage?.get(id)?.lastUsedAt)
    );

  isShown = (row: VirtualKeyRow): boolean => this.shownKeys.has(row.id);

  keyText(row: VirtualKeyRow): string {
    return this.isShown(row) ? row.apiKey : maskSecret(row.apiKey);
  }

  toggleKey(row: VirtualKeyRow): void {
    if (!this.shownKeys.delete(row.id)) this.shownKeys.add(row.id);
  }

  /** Only what is wrong has a mark; red where it gets no answer at all. */
  squareOf({ light }: KeyState): string {
    return { warn: 'un', open: 'no', ok: '', idle: '' }[light];
  }

  /** Where there is no room for a column, only this is worth a word. */
  refuses({ word }: KeyState): boolean {
    return ['stopped', 'stoppedCalled', 'refused', 'some', 'roleOff'].includes(
      word
    );
  }

  /** Stopping asks first; starting takes nothing away. */
  toggle(row: VirtualKeyRow): void {
    const asked: Observable<void | StartKeyChoice> = row.active
      ? this.control.stop(row)
      : this.control.start(row);
    asked.subscribe({
      next: choice => {
        if (choice === 'replace') {
          this.replaceKey(row);
          return;
        }
        this.stopped = row.active ? { id: row.id, name: row.name } : null;
        this.refreshTable();
        this.loadCalls();
      },
      // The interceptor has said what went wrong.
      error: () => undefined,
    });
  }

  copyKey(row: VirtualKeyRow): void {
    if (this.clipboard.copy(row.apiKey)) {
      this.snackbarService.openSnackBar('apps.key.copied', 'success');
    }
  }

  /** The page of the key asks, and leads through what comes after. */
  private replaceKey(row: VirtualKeyRow): void {
    this.router.navigate(this.linkOf(row) ?? [row.id], {
      relativeTo: this._activatedRoute,
      queryParams: { replace: 1 },
    });
  }

  /** Names what nobody would need after it. */
  override confirmDelete(row: VirtualKeyRow): void {
    this.control.delete(row).subscribe({
      next: () => this.refreshTable(),
      // The interceptor has said what went wrong.
      error: () => undefined,
    });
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
    this.control.duplicate(row.id).subscribe({
      next: id => {
        this.newId = id;
        this.showAll();
      },
      // The interceptor has said what went wrong.
      error: () => undefined,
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
