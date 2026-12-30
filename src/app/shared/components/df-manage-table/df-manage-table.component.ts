import { NO_TESTS } from '../../calls/activity-params';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  AfterViewInit,
  Component,
  ElementRef,
  inject,
  Input,
  OnInit,
  QueryList,
  ViewChild,
  ViewChildren,
} from '@angular/core';
import {
  MatPaginator,
  MatPaginatorModule,
  PageEvent,
} from '@angular/material/paginator';
import { MatSort, MatSortModule } from '@angular/material/sort';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  debounceTime,
  distinctUntilChanged,
  Observable,
  Subscription,
} from 'rxjs';
import { ROUTES } from 'src/app/shared/types/routes';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { DfConfirmDialogComponent } from '../df-confirm-dialog/df-confirm-dialog.component';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import {
  AsyncPipe,
  NgFor,
  NgIf,
  NgSwitch,
  NgSwitchCase,
  NgSwitchDefault,
  NgTemplateOutlet,
} from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { UntilDestroy } from '@ngneat/until-destroy';
import { Actions, AdditonalAction, Column } from 'src/app/shared/types/table';
import { DfThemeService } from 'src/app/shared/services/df-theme.service';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import {
  GenericListResponse,
  RequestOptions,
} from 'src/app/shared/types/generic-http';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';
import { paginatorWords } from 'src/app/shared/utilities/paginator-words';
import { keepRowFocus } from 'src/app/shared/utilities/keep-row-focus';
import { DfAlertComponent } from '../df-alert/df-alert.component';
import { DfEmptyStateComponent } from '../df-empty-state/df-empty-state.component';
import { DfErrorDetailComponent } from '../df-error-detail/df-error-detail.component';
import { DfBadgeComponent } from '../df-badge/df-badge.component';
import { DfAccessUsageCellComponent } from '../df-access-usage-cell/df-access-usage-cell.component';
import { DfOnlyTheseComponent } from './df-only-these.component';
import { MatSelectModule } from '@angular/material/select';
import { DfAccessUsageService } from 'src/app/shared/services/df-access-usage.service';
import { AccessUsageSubject } from 'src/app/shared/types/access-usage';
import {
  ACCESS_USAGE_COLUMN,
  AccessUsageTableState,
  withAccessUsageColumn,
} from './access-usage-table-state';

/** A number of calls and the API whose calls in Activity it counts. */
export interface CallsCell {
  api: string;
  /** The API is younger than the period; its calls begin there. */
  since?: string;
  /** Empty where it was only tried from these pages. */
  text: string;
}

// Re-export: subclasses consume these through the DfManageTableModules
// array, so they must be exported from this module (NG3004).
export { DfAlertComponent };
export { DfEmptyStateComponent };
export { DfErrorDetailComponent };
export { DfBadgeComponent };
export { DfAccessUsageCellComponent };
export { DfOnlyTheseComponent };

/** For requests whose progress and failure the table shows itself. */
export const IN_PLACE = {
  showSpinner: false,
  errorHandling: 'toast-off',
} as const;

export type TableState = 'loading' | 'loaded' | 'empty' | 'error';

export const DfManageTableModules = [
  NgIf,
  NgSwitch,
  NgSwitchCase,
  NgSwitchDefault,
  NgTemplateOutlet,
  MatButtonModule,
  MatIconModule,
  MatTableModule,
  NgFor,
  MatMenuModule,
  ReactiveFormsModule,
  TranslocoPipe,
  AsyncPipe,
  MatDialogModule,
  MatPaginatorModule,
  MatFormFieldModule,
  MatInputModule,
  MatSortModule,
  MatProgressBarModule,
  DfAlertComponent,
  DfEmptyStateComponent,
  DfErrorDetailComponent,
  DfBadgeComponent,
  DfAccessUsageCellComponent,
  DfOnlyTheseComponent,
  MatSelectModule,
  RouterLink,
];

interface RowState {
  /** A translation key. */
  word: 'active' | 'doesNotAnswer' | 'inactive';
  /** Its mark; what is only switched on or off has none. */
  tone?: 'no';
}
const STATES: Record<RowState['word'], RowState> = {
  active: { word: 'active' },
  doesNotAnswer: { word: 'doesNotAnswer', tone: 'no' },
  inactive: { word: 'inactive' },
};
/** What people typed or programs need: l, I and 0 have to be told apart. */
const NAMES = new Set([
  'name',
  'service',
  'role',
  'component',
  'path',
  'alias',
  'field',
  'apiKey',
]);
/** What is broken first, when the health column is sorted. */
const HEALTH_ORDER = ['danger', 'warning', 'neutral', 'success'];

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-manage-table',
  template: '',
})
export abstract class DfManageTableComponent<T>
  implements OnInit, AfterViewInit
{
  @Input() tableData?: Array<T>;
  dataSource = new MatTableDataSource<T>();
  /** Counts that arrive later fill in a row; its open menu stays open. */
  trackRow = (_index: number, row: T): unknown =>
    (row as { id?: unknown }).id ?? row;
  tableLength = 0;
  pageSizes = [10, 50, 100];
  allowCreate = true;
  /** The page has a main button of its own, such as Save. */
  protected quietCreate = false;
  allowFilter = true;
  /** The rows are all here and the server cannot search them: what is typed
   *  is looked for in the texts of the columns. */
  protected searchHere = false;
  /** Keys for an empty list: one line on what this is, and the create button. */
  @Input() emptyStateMessage?: string;
  @Input() emptyStateActionLabel?: string;
  currentFilter = new FormControl('');
  /** Offers "Refresh schema", which reads the database again. */
  schema = false;
  /** Failed fetches render distinctly from "no data" (error panel + Retry). */
  tableState: TableState = 'loaded';
  tableError: AppError | null = null;
  /** The other columns a phone shows; by default the one after the name. */
  protected compactColumns: string[] = [];
  private lastRead:
    | (() => Observable<Partial<GenericListResponse<any>>>)
    | null = null;
  private reading?: Subscription;

  abstract columns: Array<Column<T>>;

  @ViewChild(MatSort) sort: MatSort;
  @ViewChild(MatPaginator) paginator: MatPaginator;
  _activatedRoute = this.activatedRoute;
  _translateService = this.translateService;

  actions: Actions<T> = {
    default: {
      label: 'view',
      function: row => this.viewRow(row),
    },
    additional: [
      {
        label: 'delete',
        function: row => this.confirmDelete(row),
      },
    ],
  };
  cacheService: any;

  constructor(
    protected router: Router,
    private activatedRoute: ActivatedRoute,
    private liveAnnouncer: LiveAnnouncer,
    private translateService: TranslocoService,
    public dialog: MatDialog
  ) {
    paginatorWords();
  }
  themeService = inject(DfThemeService);
  private host: HTMLElement = inject(ElementRef).nativeElement;
  currentPageSize$ = this.themeService.currentTableRowNum$;
  /** The rows that a link with a number asked for; null: all. */
  private only: ReadonlySet<string> | null = null;
  @ViewChild(DfOnlyTheseComponent) private onlyThese?: DfOnlyTheseComponent;

  private showRows(): void {
    const { only } = this;
    const usage = this.accessUsage;
    const id = (row: T) => (row as { id?: number }).id;
    const text = this.searchHere
      ? (this.currentFilter.value ?? '').trim().toLowerCase()
      : '';
    this.dataSource.filterPredicate = row =>
      (!only || only.has(`${id(row)}`)) &&
      (!usage || usage.matches(id(row))) &&
      (!text ||
        this.columns.some(column =>
          this.cellText(column, row).toLowerCase().includes(text)
        ));
    // Without a text the predicate is not asked.
    this.dataSource.filter = [
      only ? 'only' : '',
      usage?.filterActive ? `${usage.filter.value}` : '',
      text,
    ].join('');
  }

  showOnly(ids: ReadonlySet<string> | null): void {
    this.only = ids;
    this.showRows();
  }

  ngOnInit(): void {
    this.dataSource.sortingDataAccessor = this.sortValue;
    if (!this.tableData) {
      this.activatedRoute.data.subscribe(({ data }) => {
        if (data && data['__error']) {
          // List resolver failed but completed navigation (emptyListWithError);
          // render the in-table error state instead of a blank shell.
          this.tableError = data['__error'];
          this.tableState = 'error';
          this.dataSource.data = [];
          this.tableLength = 0;
          return;
        }
        if (data && data.resource) {
          this.dataSource.data = this.mapDataToTable(data.resource);
          this.dataSource.paginator = this.paginator;
          this.tableLength = this.dataSource.data.length;
        }
        this.tableError = null;
        this.tableState = this.dataSource.data.length ? 'loaded' : 'empty';
      });
    } else {
      this.allowFilter = false;
      this.dataSource.data = this.mapDataToTable(this.tableData);
      this.tableLength = this.dataSource.data.length;
      this.tableState = this.dataSource.data.length ? 'loaded' : 'empty';
    }
    this.currentFilter.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged())
      .subscribe(() => {
        // The paginator pages over all matches, so ask for every one of them
        // and start on the first page.
        this.paginator?.firstPage();
        if (this.searchHere) this.showRows();
        else this.refreshTable();
      });
  }

  ngAfterViewInit(): void {
    this.dataSource.sort = this.sort;
    this.dataSource.paginator = this.paginator;
  }

  /** Ids, hashes and counts: tabular figures. */
  private static readonly NUMERIC_COLUMNS = new Set([
    'id',
    'apiKey',
    'maxAge',
    'rate',
    'counter',
  ]);
  isNumericColumn(columnDef: string): boolean {
    return (
      DfManageTableComponent.NUMERIC_COLUMNS.has(columnDef) ||
      columnDef.endsWith('Id')
    );
  }

  isNameColumn(columnDef: string): boolean {
    return NAMES.has(columnDef);
  }

  /** One that is switched on and does not answer is not in order. */
  rowState(column: Column<T>, row: T): RowState {
    if (!this.isCellActive(column.cell?.(row))) return STATES.inactive;
    return (row as { probe?: string }).probe === 'failed'
      ? STATES.doesNotAnswer
      : STATES.active;
  }

  isCellActive(cellValue: unknown): boolean {
    if (typeof cellValue === 'boolean') {
      return cellValue;
    }
    if (typeof cellValue === 'string') {
      return cellValue.toLowerCase() === 'true';
    }
    return !!cellValue;
  }

  // Memoized on the columns array: mat-table compares its column definitions
  // again whenever it receives a new array.
  private layout?: {
    columns: Array<Column<T>>;
    /** Without the state, and with it behind the name. */
    ids: string[];
    withState: string[];
    title?: Column<T>;
    active?: Column<T>;
    compact: Set<string>;
  };
  private getLayout() {
    if (this.layout?.columns !== this.columns) {
      const columns = this.columns;
      const ids = columns.map(c => c.columnDef).filter(id => id !== 'active');
      const title =
        columns.find(c => c.columnDef === 'name') ??
        columns.find(c => c.columnDef !== 'active');
      const next = ids[ids.indexOf(title?.columnDef ?? '') + 1];
      const chosen = this.compactColumns.filter(id => ids.includes(id));
      this.layout = {
        columns,
        ids,
        withState: title
          ? ids.flatMap(id => (id === title.columnDef ? [id, 'active'] : [id]))
          : ['active', ...ids],
        title,
        active: columns.find(c => c.columnDef === 'active'),
        compact: new Set([
          title?.columnDef ?? '',
          'actions',
          ...(chosen.length ? chosen : [next]),
        ]),
      };
    }
    return this.layout as NonNullable<typeof this.layout>;
  }

  @ViewChildren(MatMenuTrigger) private menus?: QueryList<MatMenuTrigger>;
  private shownColumns: string[] = [];

  /** A list whose rows are all switched on has no need to say so in each of
   *  them, and a health column says it already. */
  protected showsState: () => boolean = () => {
    const { active, ids } = this.getLayout();
    return (
      !!active &&
      !ids.includes('health') &&
      this.dataSource.data.some(
        row => this.rowState(active, row) !== STATES.active
      )
    );
  };

  /** A new column draws every row again and would close an open menu, so it
   *  waits until that is closed. */
  get displayedColumns() {
    if (!this.menus?.some(({ menuOpen }) => menuOpen)) {
      const { ids, withState } = this.getLayout();
      this.shownColumns = this.showsState() ? withState : ids;
    }
    return this.shownColumns;
  }

  private sorted?: { from: unknown; n?: number; actions: AdditonalAction<T>[] };
  /** The actions of a row; what cannot be undone is the last. */
  get menuActions(): AdditonalAction<T>[] {
    const from = this.actions.additional;
    if (this.sorted?.from !== from || this.sorted?.n !== from?.length) {
      const last = ({ label }: AdditonalAction<T>) =>
        Number(label === 'delete');
      this.sorted = {
        from,
        n: from?.length,
        actions: [...(from ?? [])].sort((a, b) => last(a) - last(b)),
      };
    }
    return this.sorted!.actions;
  }
  /** The column that names the row and links to it. */
  get titleColumn() {
    return this.getLayout().title;
  }
  get activeColumn() {
    return this.getLayout().active;
  }
  /** Columns there is no room for on a phone. */
  isWide(columnDef: string): boolean {
    return !this.getLayout().compact.has(columnDef);
  }

  /** The text of a cell; '' when there is nothing to show. */
  cellText(column: Column<T>, row: T): string {
    return String(column.cell?.(row) ?? '');
  }

  /** How often an API was called: the cell of a `calls` column. */
  callsOf(row: T): CallsCell | null {
    return null;
  }

  readonly noTests = NO_TESTS;

  /** From when on calls are known, where the column promises more. */
  callsNote = '';

  /** What the row is called, for its dialogs and accessible names. */
  rowName(row: T): string {
    return this.titleColumn ? this.cellText(this.titleColumn, row) : '';
  }

  /** Where the row leads, relative to this list. Null when nowhere. */
  protected rowLink(row: T): unknown[] | null {
    const id = (row as { id?: unknown }).id;
    return id == null ? null : [id];
  }

  private links = new WeakMap<object, unknown[] | null>();
  /** rowLink(), kept per row so the binding does not change on every check. */
  linkOf(row: T): unknown[] | null {
    const key = row as object;
    let link = this.links.get(key);
    if (link === undefined) {
      this.links.set(key, (link = this.rowLink(row)));
    }
    return link;
  }

  /** The row's own value where it has one, else the text shown. */
  private sortValue = (row: T, columnDef: string): string | number => {
    if (columnDef === 'health') {
      const { health, active } = row as {
        health?: { level: string };
        active?: boolean;
      };
      return active === false ? -1 : HEALTH_ORDER.indexOf(health?.level ?? '');
    }
    const value =
      (row as Record<string, unknown>)[columnDef] ??
      this.columns.find(c => c.columnDef === columnDef)?.cell?.(row);
    if (typeof value === 'number') return value;
    return typeof value === 'boolean'
      ? Number(value)
      : String(value ?? '').toLowerCase();
  };

  isActionDisabled(action: AdditonalAction<T>, row: T): boolean {
    if (!action.disabled) {
      return false;
    }
    return typeof action.disabled === 'function'
      ? action.disabled(row)
      : action.disabled;
  }

  callDefaultAction(row: T) {
    if (
      this.actions.default &&
      (!this.actions.default.disabled ||
        (this.actions.default.disabled && !this.actions.default.disabled(row)))
    ) {
      this.actions.default.function(row);
    }
  }

  abstract mapDataToTable(data: Array<any>): Array<T>;

  abstract refreshTable(
    limit?: number,
    offset?: number,
    filter?: string,
    refresh?: true
  ): void;

  abstract filterQuery(value: string): string;

  /** What the search box asks for; a reload after a change keeps it. */
  protected searchFilter(): string | undefined {
    const text = this.currentFilter.value;
    return text ? this.filterQuery(text) : undefined;
  }

  /** Reads a list from a system resource; see read(). */
  protected fetchTable(
    service: DfBaseCrudService,
    options: Partial<RequestOptions> = {}
  ): void {
    this.read(() =>
      service.getAll<GenericListResponse<any>>({ ...IN_PLACE, ...options })
    );
  }

  /**
   * The one way rows arrive after the first load: loading, then loaded, empty
   * or error. The table shows both itself, so pass IN_PLACE to the request.
   */
  protected read(
    source: () => Observable<Partial<GenericListResponse<any>>>
  ): void {
    this.lastRead = source;
    this.tableState = 'loading';
    this.tableError = null;
    this.reading?.unsubscribe();
    this.reading = source().subscribe({
      next: data => {
        // A list without a create button has its actions above the table.
        keepRowFocus(
          '.df-row-actions button',
          this.allowCreate
            ? '[data-testid="manage-table-create"]'
            : '.top-action-bar button',
          this.host
        );
        this.dataSource.data = this.mapDataToTable(data.resource ?? []);
        this.tableLength = this.dataSource.data.length;
        this.tableState = this.tableLength ? 'loaded' : 'empty';
      },
      error: err => {
        this.tableError = normalizeError(err);
        this.tableState = 'error';
      },
    });
  }

  retry(): void {
    this.lastRead ? this.read(this.lastRead) : this.refreshTable();
  }

  /** Nothing to list, as opposed to nothing found. */
  get isEmpty(): boolean {
    return this.tableState === 'empty' && !this.currentFilter.value;
  }

  /**
   * Opt-in access-usage join (GET system/access_usage). Stays null for tables
   * that never call enableAccessUsage().
   */
  accessUsage: AccessUsageTableState | null = null;

  /**
   * Adds a "Last used"-style column plus a client-side filter on it,
   * joined by row id. Call from a subclass constructor (injection context).
   * Nothing changes until the endpoint answers: on 404/403/any error the
   * column and filter stay hidden and the table renders exactly as before.
   * The filter runs over the rows currently loaded in the data source.
   */
  protected enableAccessUsage(
    subject: AccessUsageSubject,
    options: { header: string; before?: string }
  ): void {
    const state = new AccessUsageTableState(options.header);
    this.accessUsage = state;
    const rowId = (row: T) => (row as { id?: number }).id;
    const plain = this.sortValue;
    this.sortValue = (row, columnDef) =>
      columnDef === ACCESS_USAGE_COLUMN
        ? state.sortValue(rowId(row))
        : plain(row, columnDef);
    state.filter.valueChanges.subscribe(() => this.showRows());
    inject(DfAccessUsageService)
      .load(subject)
      .subscribe(result => {
        state.apply(result);
        if (result.available) {
          this.columns = withAccessUsageColumn(
            this.columns,
            options.header,
            options.before
          );
        }
      });
  }

  clearFilter(): void {
    this.onlyThese?.showAll();
    if (this.accessUsage?.filterActive) {
      this.accessUsage.filter.setValue('any');
    }
    // Only touch the search box when it holds text (or on tables without the
    // usage filter), so clearing just the usage filter doesn't refetch.
    if (this.currentFilter.value || !this.accessUsage) {
      this.currentFilter.setValue('');
    }
  }

  /** Key of one line on what a delete breaks, with {{name}}. */
  protected deleteNote(_row: T): string | undefined {
    return undefined;
  }

  /** The dialog says `note` with `params`; else the line for every row. */
  confirmDelete(
    row: T,
    note = this.deleteNote(row),
    params?: Record<string, unknown>
  ): void {
    const dialogRef = this.dialog.open(DfConfirmDialogComponent, {
      data: {
        title: 'confirmDeleteItem',
        message: note ?? 'confirmDelete',
        item: this.rowName(row),
        params,
      },
      restoreFocus: dialogOpener(),
    });
    dialogRef.afterClosed().subscribe(result => {
      if (result) {
        this.deleteRow(row);
      }
    });
  }

  deleteRow(row: T): void {
    //intentionally left blank
  }

  changePage(event: PageEvent): void {
    this.themeService.setCurrentTableRowNum(event.pageSize);
  }

  createRow(): void {
    this.router.navigate([ROUTES.CREATE], { relativeTo: this._activatedRoute });
  }

  viewRow(row: T): void {
    const link = this.linkOf(row);
    if (link) {
      this.router.navigate(link, { relativeTo: this._activatedRoute });
    }
  }

  announceSortChange(sortState: any) {
    if (sortState.direction) {
      this.liveAnnouncer.announce(
        this.translateService.translate(
          `${sortState.direction === 'asc' ? 'sortAsc' : 'sortDesc'}`
        )
      );
    } else {
      this.liveAnnouncer.announce(
        this.translateService.translate('sortCleared')
      );
    }
  }

  // Cached per header: returning a new selectTranslate observable each CD
  // cycle made the async pipe unsubscribe/resubscribe every tick, and each
  // re-emission scheduled another CD pass (subscription-in-getter pattern).
  private sortDescriptions = new Map<string, Observable<string>>();
  sortDescription(header: string) {
    let description$ = this.sortDescriptions.get(header);
    if (!description$) {
      description$ = this.translateService.selectTranslate('sortDescription', {
        header,
      });
      this.sortDescriptions.set(header, description$);
    }
    return description$;
  }

  isClickable(row: T) {
    return (
      this.actions.default &&
      ((this.actions.default.disabled && !this.actions.default.disabled(row)) ||
        !this.actions.default.disabled)
    );
  }

  refreshSchema() {
    this.refreshTable(undefined, undefined, undefined, true);
  }
}
