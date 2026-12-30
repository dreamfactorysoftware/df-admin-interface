import {
  ChangeDetectorRef,
  AfterViewChecked,
  Component,
  OnDestroy,
  OnInit,
  ViewChild,
  inject,
} from '@angular/core';
import {
  NgFor,
  NgIf,
  NgSwitch,
  NgSwitchCase,
  NgSwitchDefault,
  NgTemplateOutlet,
} from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import {
  MatButtonToggleGroup,
  MatButtonToggleModule,
} from '@angular/material/button-toggle';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import { Subscription } from 'rxjs';
import { DfPaywallComponent } from 'src/app/shared/components/df-paywall/df-paywall.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { DfEmptyStateComponent } from 'src/app/shared/components/df-empty-state/df-empty-state.component';
import { ROUTES } from 'src/app/shared/types/routes';
import { ColumnFilter, DataMaskingStore } from '../data-masking.store';
import { MaskedColumn, MaskingMode } from '../data-masking.types';
import { DfDmStatusComponent } from '../df-dm-status/df-dm-status.component';
import { StatusNext } from '../df-dm-status/dm-status';
import { relTime } from '../dm-time';
import { columnNames } from '../masking-impact';
import { DfDmCallersComponent } from '../df-dm-callers/df-dm-callers.component';
import { DfDmColumnsComponent } from '../df-dm-columns/df-dm-columns.component';
import { DfDmAccessComponent } from '../df-dm-access/df-dm-access.component';
import { DfDmMasksComponent } from '../df-dm-masks/df-dm-masks.component';
import { DfDmDetectionComponent } from '../df-dm-detection/df-dm-detection.component';
import { DfUndoComponent } from 'src/app/shared/components/df-undo/df-undo.component';
import { DfDmChangeTextComponent } from '../df-dm-change-text.component';
import { DfDmActivityComponent } from '../df-dm-activity/df-dm-activity.component';
import { DfMayOpenService } from 'src/app/shared/shell/may-open.service';
import {
  DfDmConfirmDialogComponent,
  DmConfirmData,
} from './df-dm-confirm-dialog.component';

/** The page itself, and what is behind "More". */
export type DmTab = 'columns' | DmMore;
type DmMore = 'access' | 'masks' | 'detection' | 'activity';
const COLUMN_FILTERS: ColumnFilter[] = [
  'review',
  'masked',
  'notChecked',
  'unchecked',
  'clear',
  'all',
];
export const DM_MORE: DmMore[] = ['access', 'masks', 'detection', 'activity'];

/**
 * Data masking (/api-security/data-masking): who gets real values, and what
 * is personal. Everything else is under "More", each at its own ?tab=, so
 * links and reloads keep it. A server that does not set values caller by
 * caller still has its one mode for all of them.
 */
@Component({
  selector: 'df-data-masking',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    NgSwitch,
    NgSwitchCase,
    NgSwitchDefault,
    NgTemplateOutlet,
    MatButtonModule,
    MatButtonToggleModule,
    MatDialogModule,
    MatIconModule,
    RouterLink,
    TranslocoPipe,
    DfPaywallComponent,
    DfSkeletonComponent,
    DfEmptyStateComponent,
    DfDmStatusComponent,
    DfDmCallersComponent,
    DfDmColumnsComponent,
    DfDmAccessComponent,
    DfDmMasksComponent,
    DfDmDetectionComponent,
    DfDmActivityComponent,
    DfDmChangeTextComponent,
    DfUndoComponent,
  ],
  providers: [DataMaskingStore],
  templateUrl: './df-data-masking.component.html',
  styleUrls: ['./df-data-masking.component.scss'],
})
export class DfDataMaskingComponent
  implements OnInit, AfterViewChecked, OnDestroy
{
  readonly store = inject(DataMaskingStore);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private dialog = inject(MatDialog);
  readonly may = inject(DfMayOpenService);
  private cdr = inject(ChangeDetectorRef);

  @ViewChild('modeGroup') modeGroup?: MatButtonToggleGroup;

  readonly more = DM_MORE;
  readonly modes: MaskingMode[] = ['off', 'preview', 'on'];
  paywall = false;
  tab: DmTab = 'columns';
  private subs: Subscription[] = [];

  ngOnInit(): void {
    this.subs.push(
      this.route.data.subscribe(d => {
        this.paywall = d?.['data'] === 'paywall';
        if (this.paywall) return;
        if (!this.store.overview) this.store.load();
        this.store.watchValues();
        this.store.loadRuleChanges();
        // Pick up scans that finish while the page is open.
        this.store.startWatching();
      }),
      this.store.changed$.subscribe(() => this.cdr.markForCheck()),
      this.route.queryParamMap.subscribe(q => {
        this.tab = DM_MORE.find(t => t === q.get('tab')) ?? 'columns';
        this.consumeTarget(
          q.get('filter'),
          q.get('service'),
          q.getAll('column'),
          { caller: q.get('caller'), table: q.get('table') }
        );
      })
    );
  }

  /** Somebody came for the columns: the page begins there once they are drawn. */
  private goesToColumns = false;
  ngAfterViewChecked(): void {
    if (!this.goesToColumns || this.waiting || this.store.loadFailed) return;
    const columns = document.getElementById('dm-personal');
    if (!columns) return;
    this.goesToColumns = false;
    columns.scrollIntoView();
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    this.store.stopWatching();
  }

  /**
   * Lowering the mode from On (to Preview or Off) is the super admin's call
   * once one is designated; raising it is always allowed.
   */
  get lowerLocked(): boolean {
    return this.store.mode === 'on' && !this.store.canLower;
  }

  /** The server refuses On until a scan has found columns. */
  get onNeedsScan(): boolean {
    return (
      this.store.mode !== 'on' &&
      !(this.store.scanned && this.store.foundColumns)
    );
  }

  /**
   * Off and Preview lock while On when this admin cannot lower the mode;
   * On waits for the first scan that finds columns.
   */
  modeDisabled(m: MaskingMode): boolean {
    if (m === this.store.mode) return false;
    return m === 'on' ? this.onNeedsScan : this.lowerLocked;
  }

  /** Only Columns needs the tables; the other tabs read their own. */
  get waiting(): boolean {
    return this.tab === 'columns' ? this.store.loading : !this.store.overview;
  }

  onNext(step: StatusNext): void {
    if (step === 'review') this.showToCheck();
    else if (step === 'scan') this.store.scan();
    else
      this.router.navigate([
        '/',
        ROUTES.API_CONNECTIONS,
        ROUTES.API_TYPES,
        ROUTES.DATABASE,
        ROUTES.CREATE,
      ]);
  }

  /**
   * ?service=<name> opens Columns on that database, ?filter=review|masked|
   * clear|all on that filter (links from an API, a Compliance check),
   * ?filter=real|check on exactly the columns that somebody gets so,
   * ?column=<api.table.column> on that one with its row open. Applied
   * once, then dropped from the URL so later tab switches never re-impose it.
   */
  private consumeTarget(
    f: string | null,
    service: string | null,
    columns: string[],
    { caller, table }: { caller: string | null; table: string | null }
  ): void {
    const filter = COLUMN_FILTERS.find(x => x === f) ?? null;
    const state = f === 'check' ? f : f === 'real' ? f : null;
    if (!filter && !service && !state && !columns.length) return;
    this.goesToColumns = true;
    if (columns.length) this.store.showExactly(columns);
    else if (state) this.store.showState(state, { service, caller, table });
    else if (this.store.loading || !this.store.overview) {
      // Read by the Columns tab when its first view is built.
      this.store.filter = filter;
      this.store.focusService = service;
    } else {
      this.store.showColumns(filter, null, service);
    }
    this.store.scope = service;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        filter: null,
        service: null,
        column: null,
        caller: null,
        table: null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  setTab(tab: DmTab): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: tab === 'columns' ? null : tab },
      queryParamsHandling: 'merge',
    });
  }

  /** The columns that go out as stored and that nobody has decided about. */
  showToCheck(): void {
    // Nobody can say who gets what: all that wait for a decision.
    if (!this.store.values) return this.showColumns('review');
    this.store.showState('check', { service: this.store.scope });
    this.setTab('columns');
    document.getElementById('dm-personal')?.scrollIntoView();
  }

  /** The list of columns on that filter. */
  showColumns(filter: ColumnFilter): void {
    this.store.showColumns(filter);
    this.setTab('columns');
    document.getElementById('dm-personal')?.scrollIntoView();
  }

  requestMode(mode: MaskingMode): void {
    // The toggle shows the mode in force, never the one asked for: put it
    // back now, and let the store move it once the change is real.
    this.syncMode();
    if (mode === this.store.mode || this.store.modeSaving) return;
    if (this.modeDisabled(mode)) return;
    const data = this.confirmFor(mode);
    if (!data) {
      this.store.setMode(mode);
      return;
    }
    this.dialog
      .open(DfDmConfirmDialogComponent, { ...DF_DIALOG.small, data })
      .afterClosed()
      .subscribe(ok => {
        if (ok) {
          this.store.setMode(mode);
        }
        this.syncMode();
      });
  }

  private columnsMemo = {
    version: -1,
    structure: -1,
    list: [] as MaskedColumn[],
  };

  /** Every column, as one list that only changes with its content. */
  get allColumns(): MaskedColumn[] {
    const { version, structure } = this.store;
    const memo = this.columnsMemo;
    if (memo.version !== version || memo.structure !== structure) {
      this.columnsMemo = { version, structure, list: this.store.allColumns() };
    }
    return this.columnsMemo.list;
  }

  private scopedMemo: { list?: MaskedColumn[]; scope?: string | null } = {};
  private scoped: MaskedColumn[] = [];
  /** Those of the API that a link asked for, or all. */
  get scopedColumns(): MaskedColumn[] {
    const { scope } = this.store;
    const list = this.allColumns;
    const memo = this.scopedMemo;
    if (memo.list !== list || memo.scope !== scope) {
      this.scopedMemo = { list, scope };
      this.scoped = scope ? list.filter(c => c.service === scope) : list;
    }
    return this.scoped;
  }

  get scopeLabel(): string {
    const { scope, services } = this.store;
    return services.find(s => s.service === scope)?.label || (scope ?? '');
  }

  showWhole(): void {
    this.store.scope = null;
    this.store.showColumns(null);
  }

  readonly names = columnNames;
  readonly ago = relTime;

  /** A confirm where the mode changes what others get. */
  private confirmFor(mode: MaskingMode): DmConfirmData | null {
    const s = this.store;
    const t = (k: string, p?: Record<string, unknown>) => s.t(k, p);
    if (s.mode !== 'on' && mode !== 'on') return null;
    const key = {
      on: 'confirmOn',
      preview: 'confirmPreview',
      off: 'confirmOff',
    }[mode];
    return {
      title: t(`mode.${key}.title`),
      message: t(`mode.${key}.message`, {
        what: s.plural('columns', s.maskedTotal),
      }),
      confirm: t(`mode.${key}.confirm`),
      cancel: t('cancel'),
      danger: mode !== 'on',
    };
  }

  /**
   * mat-button-toggle selects the clicked toggle itself, after our (change)
   * handler runs, so reset both now and once its click handling is done.
   */
  private syncMode(): void {
    const reset = () => {
      const group = this.modeGroup;
      if (!group) return;
      group.value = this.store.mode;
      group._buttonToggles?.forEach(
        b => (b.checked = b.value === this.store.mode)
      );
      this.cdr.markForCheck();
    };
    reset();
    setTimeout(reset);
  }
}
