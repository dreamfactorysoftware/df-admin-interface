import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  HostListener,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
} from '@angular/core';
import { NgClass, NgFor, NgIf } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoModule } from '@ngneat/transloco';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, takeUntil } from 'rxjs/operators';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { DfGiveAccessDialog } from 'src/app/shared/access/df-give-access-dialog';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { snakeToCamelString } from 'src/app/shared/utilities/case';
import { DfRowDetailComponent } from './df-row-detail.component';
import { DfSchemaInfoComponent } from './df-schema-info.component';
import { DfTableReadersComponent } from './df-table-readers.component';
import {
  isAdminCaller,
  stateLink,
  stateOf,
  toCheckOf,
} from 'src/app/shared/access/values-state';
import { MaskingNote, MaskingNotice, maskingNoteFor } from './masking-notice';
import {
  DataExplorerService,
  DatabaseService,
  FieldInfo,
  TableSchemaResponse,
} from './services/data-explorer.service';
import { ROUTES } from 'src/app/shared/types/routes';
import {
  EndpointDraft,
  endpointPath,
} from 'src/app/shared/shell/endpoint-draft';
import { whoReadsIn } from 'src/app/shared/access/who-reads.service';
import { TableReadersService } from './services/table-readers.service';
import {
  ChosenRelation,
  RelatedColumn,
  Relation,
  chosenOf,
  columnsToChoose,
  relatedParams,
  relatedValue,
  relationsOf,
} from './related-columns';
import { rememberShown, wasShown } from './shown-values';
import {
  KeyRecord,
  PersonalColumn,
  PersonalScan,
  ReaderSources,
  TableReaders,
  listingKeys,
  personalColumns,
} from './table-readers';

interface FilterOp {
  value: string;
  /** A sign, or a `dataExplorer.op.*` key. */
  label: string;
}

interface ColumnFilter {
  op: string;
  value: string;
}

type Row = Record<string, any>;

/** All the template needs to know about a column, worked out once. */
interface Column {
  name: string;
  /** The class a column's cells carry, as a safe CSS name. */
  css: string;
  primaryKey: boolean;
  /** Table a foreign key points at, or ''. */
  refTable: string;
  masked: boolean;
  personal: boolean;
  /** Nobody has decided whether it is. */
  waits: boolean;
  /** Personal data the server sends as stored, not drawn until asked for. */
  hidden: boolean;
  operators: FilterOp[];
  /** Compared as text, so its operators are words. */
  text: boolean;
  /** From a related table: neither sorted nor filtered by. */
  related: boolean;
}

interface GridRow {
  data: Row;
  /** Text per column of `allColumns`; null for a database NULL. */
  text: Record<string, string | null>;
}

const NULL_OPS: FilterOp[] = [
  { value: 'is_null', label: 'null' },
  { value: 'is_not_null', label: 'notNull' },
];
const EQUAL_OPS: FilterOp[] = [
  { value: 'eq', label: '=' },
  { value: 'neq', label: '≠' },
];
const TEXT_OPS: FilterOp[] = [
  { value: 'contains', label: 'contains' },
  ...EQUAL_OPS,
  { value: 'starts', label: 'starts' },
  { value: 'ends', label: 'ends' },
  ...NULL_OPS,
];
const ORDERED_OPS: FilterOp[] = [
  ...EQUAL_OPS,
  { value: 'gt', label: '>' },
  { value: 'lt', label: '<' },
  { value: 'gte', label: '≥' },
  { value: 'lte', label: '≤' },
  ...NULL_OPS,
];
const BOOLEAN_OPS: FilterOp[] = [EQUAL_OPS[0], ...NULL_OPS];

const SQL_OPS: Record<string, string> = {
  eq: '=',
  neq: '!=',
  gt: '>',
  lt: '<',
  gte: '>=',
  lte: '<=',
};

/** So many related tables are named before "more". */
const RELATIONS = 8;

/** Longer than this, and rows appear with what the names give away. */
const SCAN_MS = 2_000;

const NUMERIC_TYPE = /int|float|double|decimal|numeric|real|serial|money/i;
const DATE_TYPE = /date|time/i;
const BOOLEAN_TYPE = /bool|bit/i;

@Component({
  selector: 'df-data-grid',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-data-grid.component.html',
  styleUrls: ['./df-data-grid.component.scss'],
  imports: [
    NgClass,
    NgFor,
    NgIf,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatIconModule,
    MatMenuModule,
    TranslocoModule,
    DfErrorDetailComponent,
    DfRowDetailComponent,
    DfSchemaInfoComponent,
    DfSkeletonComponent,
    DfTableReadersComponent,
  ],
})
export class DfDataGridComponent implements OnChanges, OnDestroy {
  @Input() serviceName = '';
  @Input() tableName = '';
  @Input() initialFilter: string | undefined;
  /** The page opens with who can read the table. */
  @Input() askReaders = false;
  /** The open database; "Give access" needs more than its name. */
  @Input() database: DatabaseService | null = null;
  @Output() tableNavigated = new EventEmitter<{
    tableName: string;
    filter?: string;
  }>();
  @Output() filterCleared = new EventEmitter<void>();
  @Output() backClicked = new EventEmitter<void>();

  allColumns: string[] = [];
  /** The visible columns. */
  columns: Column[] = [];
  hiddenColumns = new Set<string>();
  /** The rows of this page that match the quick search. */
  rows: GridRow[] = [];
  private pageRows: GridRow[] = [];

  totalRecords = 0;
  pageSize = 50;
  pageSizeOptions = [25, 50, 100, 250, 500];
  pageIndex = 0;
  currentOffset = 0;
  loading = false;
  initialLoading = false;
  error: AppError | null = null;
  sort: { column: string; direction: 'asc' | 'desc' } | null = null;
  currentSort: string | undefined;

  columnFilters: Record<string, ColumnFilter> = {};
  activeFilterCount = 0;

  /**
   * Data Masking's headers on the last response (masked values, ignored
   * filters/sorts); null when there were none, which is always the case
   * without the commercial df-masking package.
   */
  maskingNotice: MaskingNotice | null = null;
  /** The one-line note those headers call for, or null. */
  maskingNote: MaskingNote | null = null;
  /** Masked top-level columns the header named, lower-cased (both cases). */
  private maskedColumns = new Set<string>();
  private filterSubject$ = new Subject<void>();

  columnWidths: Record<string, number> = {};
  private resizeRafId = 0;

  showSchemaPanel = false;
  // On by default: the call behind the view is the point of the page.
  showApiCall = true;
  copied: 'url' | 'curl' | null = null;
  /** The tables that can be read along, and those that are. */
  relations: Relation[] = [];
  chosen: ChosenRelation[] = [];
  allRelations = false;
  /** Related tables that the chosen key does not read. */
  unread = '';
  selectedRow: Row | null = null;
  cachedSchema: TableSchemaResponse | null = null;
  schemaError: AppError | null = null;
  private fields = new Map<string, FieldInfo>();

  /** Set by following a foreign key. */
  navigationFilter: string | null = null;
  quickSearchTerm = '';

  private dataRequest?: Subscription;
  /** Schema and keys of the open table. */
  private tableRequests = new Subscription();
  private destroy$ = new Subject<void>();

  constructor(
    private dataExplorerService: DataExplorerService,
    private tableReaders: TableReadersService,
    private accessDialog: DfGiveAccessDialog,
    private cdr: ChangeDetectorRef,
    private ngZone: NgZone,
    private address: DfServerAddressService,
    private router: Router
  ) {
    this.filterSubject$
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => this.goToPage(0));
    this.dataExplorerService
      .hasApiBuilder()
      .pipe(takeUntil(this.destroy$))
      .subscribe(there => {
        this.canBuild = there;
        this.cdr.markForCheck();
      });
    this.address
      .load()
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.cdr.markForCheck());
  }

  ngOnChanges(changes: SimpleChanges): void {
    const filter = changes['initialFilter'];
    if (changes['tableName'] || changes['serviceName'] || this.initialFilter) {
      this.resetAndLoad();
    } else if (filter && !filter.firstChange) {
      this.navigationFilter = null;
      this.goToPage(0);
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.dataRequest?.unsubscribe();
    this.tableRequests.unsubscribe();
    this.sourcesRequest?.unsubscribe();
    cancelAnimationFrame(this.resizeRafId);
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.totalRecords / this.pageSize));
  }

  resetAndLoad(): void {
    this.tableRequests.unsubscribe();
    this.tableRequests = new Subscription();
    this.readers = null;
    this.listing = [];
    this.personal = [];
    this.shown = wasShown(this.serviceName, this.tableName);
    this.allColumns = [];
    this.columns = [];
    this.hiddenColumns = new Set<string>();
    this.pageRows = [];
    this.rows = [];
    this.totalRecords = 0;
    this.pageIndex = 0;
    this.currentOffset = 0;
    this.sort = null;
    this.currentSort = undefined;
    this.columnFilters = {};
    this.activeFilterCount = 0;
    this.quickSearchTerm = '';
    this.selectedRow = null;
    this.cachedSchema = null;
    this.schemaError = null;
    this.fields.clear();
    this.relations = [];
    this.chosen = [];
    this.allRelations = false;
    this.unread = '';
    this.askedRelated = [];
    this.columnWidths = {};
    this.navigationFilter = this.initialFilter || null;
    this.maskingNotice = null;
    this.maskingNote = null;
    this.maskedColumns.clear();
    this.initialLoading = true;
    this.loadData();
    this.loadSchemaForTable();
    this.loadPersonal();
    this.loadReaders();
    this.showReaders ||= this.askReaders;
  }

  private loadSchemaForTable(): void {
    if (!this.serviceName || !this.tableName) return;
    this.tableRequests.add(
      this.dataExplorerService
        .getTableSchema(this.serviceName, this.tableName)
        .subscribe({
          next: schema => {
            this.cachedSchema = schema;
            this.fields = new Map(
              (schema.field ?? []).map(f => [f.name.toLowerCase(), f])
            );
            this.relations = relationsOf(schema.related);
            this.updateColumns();
            this.cdr.markForCheck();
          },
          // The rows show without it; the schema panel says what went wrong.
          error: err => {
            this.schemaError = normalizeError(err);
            this.cdr.markForCheck();
          },
        })
    );
  }

  loadData(): void {
    if (!this.serviceName || !this.tableName) return;

    // The answer to an older question must not land on this one.
    this.dataRequest?.unsubscribe();
    this.loading = true;
    this.error = null;
    const related = this.chosen
      .filter(one => chosenOf(one).length)
      .map(one => ({ relation: one.relation.name, columns: chosenOf(one) }));

    this.dataRequest = this.dataExplorerService
      .getTableData(this.serviceName, this.tableName, this.callParams())
      .subscribe({
        next: res => {
          const records: Row[] = res.resource || [];
          this.askedRelated = related;
          this.pageRows = records.map(data => ({
            data,
            text: Object.fromEntries([
              ...Object.entries(data).map(([k, v]) => [k, this.cellText(v)]),
              ...related.flatMap(({ relation, columns }) =>
                columns.map(({ name }) => [
                  `${relation}.${name}`,
                  this.cellText(relatedValue(data[relation], name)),
                ])
              ),
            ]),
          }));
          this.totalRecords = res.meta?.count ?? records.length;
          this.maskingNotice = res.masking ?? null;
          this.maskingNote = maskingNoteFor(this.maskingNotice);
          this.maskedColumns = new Set(
            (this.maskingNotice?.fields ?? []).flatMap(f => [
              f.toLowerCase(),
              snakeToCamelString(f).toLowerCase(),
            ])
          );
          this.selectedRow = null;
          this.loading = false;
          this.initialLoading = false;
          this.updateColumns();
          this.applyQuickSearch();
          this.cdr.markForCheck();
        },
        error: err => {
          this.maskingNotice = null;
          this.maskingNote = null;
          this.maskedColumns.clear();
          this.pageRows = [];
          this.rows = [];
          this.error = normalizeError(err);
          this.loading = false;
          this.initialLoading = false;
          this.updateReaders();
          this.cdr.markForCheck();
        },
      });
  }

  /** Which related columns the rows on the page have. */
  private askedRelated: Array<{
    relation: string;
    columns: RelatedColumn[];
  }> = [];

  /** The columns of the rows; for an empty table, those of the schema. */
  private updateColumns(): void {
    if (this.pageRows.length) {
      const along = new Set(this.askedRelated.map(({ relation }) => relation));
      this.allColumns = Object.keys(this.pageRows[0].data).filter(
        name => !along.has(name)
      );
    } else if (!this.allColumns.length && !this.initialLoading) {
      this.allColumns = (this.cachedSchema?.field ?? []).map(f => f.name);
    }
    for (const name of this.allColumns) {
      this.columnWidths[name] ??= this.fitWidth(name);
    }
    this.personal = personalColumns(this.scan, this.tableName, this.allColumns);
    const personal = new Map(this.personal.map(c => [c.name.toLowerCase(), c]));
    this.columns = this.allColumns
      .filter(name => !this.hiddenColumns.has(name))
      .map(name => {
        const field = this.getFieldInfo(name);
        const operators = this.operatorsFor(field);
        const masked = this.isMaskedColumn(name);
        const isPersonal = personal.has(name.toLowerCase());
        return {
          name,
          css: name.replace(/[^a-z0-9_-]/gi, '-'),
          primaryKey: field?.isPrimaryKey ?? false,
          refTable: (field?.isForeignKey && field.refTable) || '',
          masked,
          personal: isPersonal,
          waits: !!personal.get(name.toLowerCase())?.waits,
          hidden: isPersonal && !masked && !this.shown,
          operators,
          text: operators === TEXT_OPS,
          related: false,
        };
      });
    for (const { relation, columns } of this.askedRelated) {
      for (const { name: column, personal: isPersonal, waits } of columns) {
        const name = `${relation}.${column}`;
        const masked = this.isMaskedColumn(name);
        this.columnWidths[name] ??= this.fitWidth(name);
        this.columns.push({
          name,
          css: name.replace(/[^a-z0-9_-]/gi, '-'),
          primaryKey: false,
          refTable: '',
          masked,
          personal: isPersonal,
          waits,
          hidden: isPersonal && !masked && !this.shown,
          operators: [],
          text: false,
          related: true,
        });
      }
    }
    this.hidden = new Set(
      this.columns
        .filter(c => c.hidden)
        // The panel of one record shows a related table as a whole.
        .flatMap(c => (c.related ? [c.name, c.name.split('.')[0]] : [c.name]))
    );
    this.canShow = this.columns.some(c => c.personal && !c.masked);
    this.updateReaders();
  }

  /** Columns whose values stay off the screen. */
  hidden = new Set<string>();
  /** There is personal data here that the server sends as stored. */
  canShow = false;

  /** Wide enough for what the column holds, within reason. */
  private fitWidth(name: string): number {
    const longest = this.pageRows
      .slice(0, 50)
      .reduce((n, r) => Math.max(n, r.text[name]?.length ?? 0), name.length);
    return Math.min(320, Math.max(170, longest * 8 + 28));
  }

  // --- Column visibility ---

  toggleColumn(col: string): void {
    if (this.hiddenColumns.has(col)) {
      this.hiddenColumns.delete(col);
    } else if (this.columns.length > 1) {
      this.hiddenColumns.add(col);
    }
    this.updateColumns();
    this.applyQuickSearch();
  }

  // --- Pagination ---

  onPageSizeChange(event: Event): void {
    this.pageSize = Number((event.target as HTMLSelectElement).value);
    this.goToPage(0);
  }

  goToPage(index: number): void {
    this.pageIndex = Math.min(Math.max(0, index), this.totalPages - 1);
    this.currentOffset = this.pageIndex * this.pageSize;
    this.loadData();
  }

  get isLastPage(): boolean {
    return this.currentOffset + this.pageSize >= this.totalRecords;
  }

  /** Ascending, descending, then the table's own order. */
  toggleSort(column: string): void {
    const direction = this.sort?.column === column ? this.sort.direction : null;
    this.sort =
      direction === 'desc'
        ? null
        : { column, direction: direction ? 'desc' : 'asc' };
    this.currentSort = this.sort
      ? `${column} ${this.sort.direction.toUpperCase()}`
      : undefined;
    this.goToPage(0);
  }

  @HostListener('keydown.escape')
  closePanels(): void {
    this.selectedRow = null;
    this.showSchemaPanel = false;
    this.showReaders = false;
  }

  private getFieldInfo(column: string): FieldInfo | undefined {
    return this.fields.get(column.toLowerCase());
  }

  // --- Column resize ---

  onResizeStart(event: MouseEvent, col: string): void {
    event.stopPropagation();
    event.preventDefault();

    const startX = event.pageX;
    const startWidth = this.columnWidths[col] || 150;

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMouseMove = (e: MouseEvent) => {
      cancelAnimationFrame(this.resizeRafId);
      this.resizeRafId = requestAnimationFrame(() => {
        const diff = e.pageX - startX;
        this.columnWidths[col] = Math.max(60, startWidth + diff);
        this.cdr.detectChanges();
      });
    };

    const onMouseUp = () => {
      cancelAnimationFrame(this.resizeRafId);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      this.cdr.detectChanges();
    };

    // Outside the zone: mousemove during a drag would otherwise trigger full
    // app CD per event on top of the rAF-throttled detectChanges below.
    this.ngZone.runOutsideAngular(() => {
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    });
  }

  // --- Filter operator logic ---

  /** DF types foreign keys as `reference` (and PKs as `id`), so the real
   *  column type counts too: a reference to an int column is numeric. */
  private typeOf(field?: FieldInfo): string {
    return `${field?.type ?? ''} ${field?.dbType ?? ''}`;
  }

  private operatorsFor(field?: FieldInfo): FilterOp[] {
    const type = this.typeOf(field);
    if (NUMERIC_TYPE.test(type) || DATE_TYPE.test(type)) return ORDERED_OPS;
    if (BOOLEAN_TYPE.test(type)) return BOOLEAN_OPS;
    return TEXT_OPS;
  }

  private defaultOp(col: string): string {
    return this.operatorsFor(this.getFieldInfo(col))[0].value;
  }

  isNullOp(op: string): boolean {
    return op === 'is_null' || op === 'is_not_null';
  }

  onFilterOpChange(col: string, event: Event): void {
    const op = (event.target as HTMLSelectElement).value;
    const existingValue = this.columnFilters[col]?.value || '';
    this.columnFilters[col] = { op, value: existingValue };

    if (this.isNullOp(op)) {
      // Null ops are complete filters — trigger immediately
      this.columnFilters[col] = { op, value: '' };
      this.updateActiveFilterCount();
      this.filterSubject$.next();
    } else if (existingValue) {
      // Op changed with existing value — re-filter
      this.updateActiveFilterCount();
      this.filterSubject$.next();
    } else {
      // Op changed but no value yet — keep entry so op persists
      this.updateActiveFilterCount();
    }
  }

  onFilterInput(col: string, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    // Clearing the value keeps the operator.
    const op = this.columnFilters[col]?.op || this.defaultOp(col);
    this.columnFilters[col] = { op, value };
    this.updateActiveFilterCount();
    this.filterSubject$.next();
  }

  clearAllFilters(): void {
    this.columnFilters = {};
    this.activeFilterCount = 0;
    if (this.navigationFilter) {
      this.filterCleared.emit();
    } else {
      this.goToPage(0);
    }
  }

  private combinedFilter(): string {
    return [this.navigationFilter, this.buildFilterString()]
      .filter(Boolean)
      .join(' AND ');
  }

  /**
   * "Conditions on masked columns match no rows: email · Sort ignored on
   * masked columns: ssn", from the note (`t` is the template's translate).
   */
  maskingNoteText(
    t: (key: string, params?: Record<string, unknown>) => string
  ): string {
    const note = this.maskingNote;
    if (!note) return '';
    const parts: string[] = [];
    if (note.filter) {
      parts.push(
        note.filter.length
          ? t('dataExplorer.maskingFilter', { cols: note.filter.join(', ') })
          : t('dataExplorer.maskingFilterAll')
      );
    }
    if (note.sort) {
      parts.push(t('dataExplorer.maskingSort', { cols: note.sort.join(', ') }));
    }
    const line = parts.join(' · ');
    return note.more
      ? `${line} ${t('dataExplorer.maskingMore', { count: note.more })}`
      : line;
  }

  private updateActiveFilterCount(): void {
    this.activeFilterCount = Object.keys(this.columnFilters).filter(k => {
      const f = this.columnFilters[k];
      return f.value || this.isNullOp(f.op);
    }).length;
  }

  buildFilterString(): string {
    const parts: string[] = [];
    for (const [col, filter] of Object.entries(this.columnFilters)) {
      const { op, value } = filter;
      // Skip entries that have no value and aren't null-type ops
      if (!value && !this.isNullOp(op)) continue;

      if (op === 'is_null') {
        parts.push(`(${col} IS NULL)`);
        continue;
      }
      if (op === 'is_not_null') {
        parts.push(`(${col} IS NOT NULL)`);
        continue;
      }
      if (!value) continue;

      if (op === 'contains') {
        const escaped = value.replace(/'/g, "''");
        parts.push(`(${col} like '%${escaped}%')`);
      } else if (op === 'starts') {
        const escaped = value.replace(/'/g, "''");
        parts.push(`(${col} like '${escaped}%')`);
      } else if (op === 'ends') {
        const escaped = value.replace(/'/g, "''");
        parts.push(`(${col} like '%${escaped}')`);
      } else {
        const sqlOp = SQL_OPS[op] || '=';
        const type = this.typeOf(this.getFieldInfo(col));
        if (NUMERIC_TYPE.test(type) && !isNaN(Number(value))) {
          parts.push(`(${col} ${sqlOp} ${value})`);
        } else {
          const escaped = value.replace(/'/g, "''");
          parts.push(`(${col} ${sqlOp} '${escaped}')`);
        }
      }
    }
    return parts.join(' AND ');
  }

  toggleRow(row: Row): void {
    this.selectedRow = this.selectedRow === row ? null : row;
    this.showReaders = false;
  }

  /** Up and down through the rows with the keyboard. */
  focusRow(event: Event, step: 'previous' | 'next'): void {
    const row = event.currentTarget as HTMLElement;
    const sibling =
      step === 'next' ? row.nextElementSibling : row.previousElementSibling;
    if (sibling && event.target === row) {
      event.preventDefault();
      (sibling as HTMLElement).focus();
    }
  }

  /** The column is named in X-DreamFactory-Masked-Fields (case-insensitive). */
  isMaskedColumn(col: string): boolean {
    return this.maskedColumns.has(col.toLowerCase());
  }

  followKey(event: Event, col: string, value: unknown): void {
    event.stopPropagation(); // the row opens on click
    const fi = this.getFieldInfo(col);
    if (!fi?.refTable || !fi?.refField) return;

    this.tableNavigated.emit({
      tableName: fi.refTable,
      filter: NUMERIC_TYPE.test(this.typeOf(fi))
        ? `(${fi.refField} = ${value})`
        : `(${fi.refField} = '${String(value).replace(/'/g, "''")}')`,
    });
  }

  // --- API URL builder ---

  /** What the page asks for: the same for its rows and for the address. */
  private callParams(): Record<string, string> {
    const filter = this.combinedFilter();
    return {
      limit: `${this.pageSize}`,
      ...(this.currentOffset && { offset: `${this.currentOffset}` }),
      include_count: 'true',
      ...(this.currentSort && { order: this.currentSort }),
      ...(filter && { filter }),
      ...relatedParams(this.chosen),
    };
  }

  /** The columns on the screen; empty where that is all of them. */
  private shownFields(): string[] {
    return this.hiddenColumns.size
      ? this.allColumns.filter(name => !this.hiddenColumns.has(name))
      : [];
  }

  buildApiUrl(): string {
    const base = `${this.address.origin()}/api/v2/${this.serviceName}/_table/${encodeURIComponent(this.tableName)}`;
    const fields = this.shownFields();
    return `${base}?${new URLSearchParams({
      ...(fields.length && { fields: fields.join(',') }),
      ...this.callParams(),
    })}`;
  }

  // --- Related tables ---

  /** So many are named before "more". */
  get shownRelations(): Relation[] {
    return this.allRelations
      ? this.relations
      : this.relations.slice(0, RELATIONS);
  }

  isChosen(relation: Relation): boolean {
    return this.chosen.some(one => one.relation.name === relation.name);
  }

  toggleRelation(relation: Relation): void {
    if (this.isChosen(relation)) {
      this.chosen = this.chosen.filter(
        one => one.relation.name !== relation.name
      );
      this.relatedChanged();
      return;
    }
    const one: ChosenRelation = { relation, columns: null, failed: false };
    this.chosen = [...this.chosen, one];
    const still = () => this.chosen.includes(one);
    this.tableRequests.add(
      this.dataExplorerService
        .getTableSchema(this.serviceName, relation.refTable)
        .subscribe({
          next: ({ field }) => {
            if (!still()) return;
            one.columns = columnsToChoose(
              field ?? [],
              this.scan,
              relation.refTable
            );
            this.relatedChanged();
          },
          error: () => {
            one.failed = true;
            this.cdr.markForCheck();
          },
        })
    );
  }

  toggleRelated(column: RelatedColumn): void {
    column.chosen = !column.chosen;
    this.relatedChanged();
  }

  private relatedChanged(): void {
    this.updateUnread();
    this.loadData();
    this.cdr.markForCheck();
  }

  /** A key needs each of the tables; without one of them it gets nothing. */
  private updateUnread(): void {
    const { sources, chosenKey } = this;
    const tables = this.chosen
      .filter(one => chosenOf(one).length)
      .map(({ relation }) => relation.refTable)
      .filter(
        table =>
          sources &&
          chosenKey &&
          !listingKeys(sources, this.serviceName, table).some(
            ({ id }) => id === chosenKey.id
          )
      );
    this.unread = [...new Set(tables)].join(', ');
  }

  /** The API builder is a part of its own that a server may not have. */
  canBuild = false;

  /** What is on the screen, as an endpoint with a path of its own. */
  saveAsEndpoint(): void {
    const { limit, order, filter } = this.callParams();
    const endpoint: EndpointDraft = {
      service: this.serviceName,
      table: this.tableName,
      fields: this.allColumns.filter(name => !this.hiddenColumns.has(name)),
      path: endpointPath(this.tableName),
      limit: Number(limit),
      ...(order && { order }),
      ...(filter && { filter }),
      related: this.chosen
        .filter(one => chosenOf(one).length)
        .map(one => ({
          name: one.relation.name,
          fields: chosenOf(one).map(({ name }) => name),
        })),
    };
    void this.router.navigate(
      [
        `/${ROUTES.API_CONNECTIONS}`,
        ROUTES.API_TYPES,
        ROUTES.API_BUILDER,
        ROUTES.CREATE,
      ],
      { state: { endpoint } }
    );
  }

  private copy(text: string, what: 'url' | 'curl'): void {
    navigator.clipboard.writeText(text).then(() => {
      this.copied = what;
      this.cdr.markForCheck();
      setTimeout(() => {
        this.copied = null;
        this.cdr.markForCheck();
      }, 2000);
    });
  }

  copyApiUrl(): void {
    this.copy(this.buildApiUrl(), 'url');
  }

  // --- Who can read it ---

  /** What decides who reads tables here; null until read. */
  private sources: ReaderSources | null = null;
  readers: TableReaders | null = null;
  personal: PersonalColumn[] = [];
  personalNames = '';
  /** Keys that get personal data unmasked. */
  inTheClear = 0;
  /** What keys get as stored because nobody has decided about it. */
  undecided = '';
  /** Exactly these columns, to be decided. */
  get checkLink(): { path: string; query: Record<string, string> } {
    const { path, query } = stateLink('check', this.serviceName);
    return { path, query: { ...query, table: this.tableName } };
  }
  /** Keys that may make the call on the page, for "Copy curl". */
  listing: KeyRecord[] = [];
  chosenKey: KeyRecord | null = null;
  showReaders = false;

  private scan: PersonalScan | null = null;
  /** The scan has answered, or took too long: rows may be drawn. */
  personalKnown = false;
  shown = false;

  loadReaders(fresh = false): void {
    this.sourcesRequest?.unsubscribe();
    this.sourcesRequest = this.tableReaders
      .sourcesWithUse(fresh)
      .subscribe(sources => {
        this.sources = sources;
        this.updateReaders();
        this.cdr.markForCheck();
      });
  }
  private sourcesRequest?: Subscription;

  private loadPersonal(): void {
    this.personalKnown = false;
    this.scan = null;
    const known = () => {
      this.personalKnown = true;
      this.updateColumns();
      this.updateReaders();
      this.applyQuickSearch();
      this.cdr.markForCheck();
    };
    const late = setTimeout(known, SCAN_MS);
    this.tableRequests.add(() => clearTimeout(late));
    this.tableRequests.add(
      this.tableReaders.personal(this.serviceName).subscribe(scan => {
        clearTimeout(late);
        this.scan = scan;
        known();
      })
    );
  }

  /** Without a scan and without columns nobody can say what is in here. */
  get columnsKnown(): boolean {
    return !!this.scan?.has(this.tableName) || this.allColumns.length > 0;
  }

  private updateReaders(): void {
    this.personalNames = this.personal
      .filter(c => !c.waits)
      .map(c => c.name)
      .join(', ');
    // Until the columns are known, nothing is said about personal data.
    const { sources } = this;
    if (!sources || !this.personalKnown) return;
    if (this.initialLoading && !this.scan?.has(this.tableName)) return;
    this.readers = whoReadsIn(sources)(
      this.serviceName,
      this.tableName,
      this.personal
    );
    this.inTheClear = (this.readers.keys ?? []).filter(
      ({ sight }) => sight === 'clear' || sight === 'partly'
    ).length;
    const open = (this.readers.keys ?? []).flatMap(({ id }) =>
      toCheckOf(
        sources.values,
        { key: id },
        this.serviceName,
        this.tableName,
        this.personal
      )
    );
    const listed = (sources.values?.callers ?? [])
      .filter(caller => !isAdminCaller(caller))
      .flatMap(c => stateOf(c, this.serviceName, this.tableName).check)
      .map(({ column }) => column);
    this.undecided = [...new Set([...listed, ...open])].join(', ');
    this.listing = listingKeys(sources, this.serviceName, this.tableName);
    this.chosenKey =
      this.listing.find(key => key.id === this.chosenKey?.id) ??
      this.listing[0] ??
      null;
    this.updateUnread();
  }

  toggleReaders(): void {
    this.showReaders = !this.showReaders;
    if (this.showReaders) {
      this.selectedRow = null;
      this.showSchemaPanel = false;
      this.loadReaders(true);
    }
  }

  toggleSchema(): void {
    this.showSchemaPanel = !this.showSchemaPanel;
    this.showReaders = false;
  }

  selectKey(event: Event): void {
    const id = Number((event.target as HTMLSelectElement).value);
    this.chosenKey = this.listing.find(key => key.id === id) ?? null;
    this.updateUnread();
  }

  giveAccess(): void {
    if (!this.database) return;
    const { id, name, label, type } = this.database;
    this.accessDialog
      .open({
        serviceId: id,
        serviceName: name,
        serviceLabel: label || name,
        serviceType: type,
        table: this.tableName,
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe(made => {
        if (made) this.loadReaders(true);
      });
  }

  /** On this page only, until it is left. */
  toggleValues(): void {
    this.shown = !this.shown;
    rememberShown(this.serviceName, this.tableName, this.shown);
    this.updateColumns();
    this.applyQuickSearch();
  }

  copyCurl(): void {
    if (!this.chosenKey) return;
    const cmd = `curl -H "X-DreamFactory-API-Key: ${this.chosenKey.apiKey}" "${this.buildApiUrl()}"`;
    this.copy(cmd, 'curl');
  }

  // --- Quick search (client-side) ---

  onQuickSearch(event: Event): void {
    this.quickSearchTerm = (event.target as HTMLInputElement).value;
    this.applyQuickSearch();
  }

  clearQuickSearch(): void {
    this.quickSearchTerm = '';
    this.applyQuickSearch();
  }

  private applyQuickSearch(): void {
    const term = this.quickSearchTerm.trim().toLowerCase();
    this.rows = term
      ? this.pageRows.filter(r =>
          this.columns.some(
            c => !c.hidden && r.text[c.name]?.toLowerCase().includes(term)
          )
        )
      : this.pageRows;
  }

  private cellText(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    const text =
      typeof value === 'object' ? JSON.stringify(value) : String(value);
    return text.length > 200 ? `${text.slice(0, 200)}…` : text;
  }

  trackByName = (_index: number, item: { name: string }): string => item.name;
  trackByValue = (_index: number, item: string | number): string | number =>
    item;
  trackByKey = (_index: number, key: KeyRecord): number => key.id;
  trackByRelation = (_index: number, one: ChosenRelation): string =>
    one.relation.name;
  trackByOp = (_index: number, op: FilterOp): string => op.value;
  trackByRow = (_index: number, row: GridRow): Row => row.data;
}
