/**
 * Shared state for the Data Masking page. The shell provides one instance;
 * every tab injects it. Writes are optimistic: the UI moves first, the
 * server confirms, and a failure rolls back with a single error toast.
 */
import { Injectable, Injector, OnDestroy, inject } from '@angular/core';
import { TranslocoService } from '@ngneat/transloco';
import {
  EMPTY,
  Observable,
  Subject,
  Subscription,
  catchError,
  concatMap,
  defer,
  exhaustMap,
  filter,
  finalize,
  forkJoin,
  from,
  fromEvent,
  interval,
  map,
  merge,
  mergeMap,
  of,
  retry,
  switchMap,
  takeWhile,
  tap,
  timeout,
  timer,
  toArray,
} from 'rxjs';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { isAppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { toastOff } from 'src/app/shared/utilities/http-contexts';
import { DfDataMaskingApiService } from './data-masking-api.service';
import { MaskFormat, baselineDef, classDef } from './data-masking.catalog';
import {
  AccessPatch,
  AccessSettings,
  ActivityEvent,
  ActivityKind,
  BuiltInRules,
  CoverageService,
  DetectionRule,
  MaskSetting,
  MaskedColumn,
  MaskingMode,
  MaskingOverview,
  ScanFailure,
  ScanOutcome,
  ServiceTables,
  StripMark,
  TableSummary,
  Verdict,
} from './data-masking.types';
import {
  ColumnGroup,
  columnState,
  decidedBy,
  groupCounts,
  restWords,
  toCheckAmong,
  undecided,
} from './column-state';
import {
  DfRealValuesService,
  RealValues,
  columnId,
  stateOf,
  stateOfAll,
} from 'src/app/shared/access/df-real-values.service';
import { firstNames } from 'src/app/shared/access/sharing';
import { columnCount } from 'src/app/shared/record/column-count';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { pressId } from 'src/app/shared/interceptors/change-id.interceptor';
import { DfUndoToastService } from 'src/app/shared/components/df-undo-toast/df-undo-toast.component';

export type ColumnFilter =
  | 'suggested'
  | 'review'
  | 'masked'
  | 'notChecked'
  | 'unchecked'
  | 'clear'
  | 'all';

/** Tab slices that load on their own and can fail on their own. */
export type DmSlice = 'access' | 'masks' | 'rules' | 'activity';

/** A column-id filter set from elsewhere (a rule's Matches count). */
export interface IdFilter {
  label: string;
  ids: Set<string>;
  /** They were asked for by name, so their rows are open. */
  opened?: boolean;
  /** They go out as stored: somebody can say that this is meant. */
  unmasked?: boolean;
}

/** Whose columns, and where. */
interface StateTarget {
  service?: string | null;
  caller?: string | null;
  table?: string | null;
}

/** HTTP status of a failed request (AppError or raw), if any. */
export function errorStatus(e: unknown): number | undefined {
  return isAppError(e) ? e.status : (e as { status?: number })?.status;
}

/** What a scan changed; all lists empty means nothing new. */
export interface ScanResult {
  at: string | null;
  /** Columns with personal data that had none before. */
  found: MaskedColumn[];
  /** Columns with personal data that are no longer there. */
  gone: MaskedColumn[];
  /** Columns that no longer count as personal data. */
  cleared: MaskedColumn[];
  /** Columns with personal data now. */
  total: number;
  /** Every database could be read. */
  complete: boolean;
}

/** Rules somebody added that the last scan did not know. */
export interface RuleChange {
  at: string;
  /** Looks at values, so it finds nothing before the next scan. */
  waits: boolean;
  /** The baseline that brought them, by name. */
  baseline: string | null;
}

/** The first thing that a press wrote. */
const oldest = ({ id, entries }: ActivityEvent): number =>
  Math.min(id, ...(entries ?? []).map(e => e.id));

const ADDED = /^(Added a |Applied the .*\([1-9])/;
const DELETED = /^Deleted a /;

export const tableKey = (service: string, table: string) =>
  `${service}\u0000${table}`;

/** Activity rows per page (the server's default). */
export const ACTIVITY_PAGE = 200;
/** So many back somebody may have undone everything already. */
const LAST_CHANGES = 10;
/** How often an open page checks for scans it did not start. */
const WATCH_MS = 30_000;
/** How long one read may take before the page says so and offers Retry. */
export const READ_TIMEOUT_MS = 15_000;
/** The page opens after this, with the databases that did not answer named. */
export const COLUMNS_WAIT_MS = 4_000;
/** Poll retries before a running scan is given up on. */
const POLL_RETRIES = 4;
/** After a scan a new value rule waited for: when to look once more. */
const RECHECK_MS = 1500;
/** Columns the server takes in one decision. */
const DECIDE_MANY = 500;

export function stripMark(c: MaskedColumn): StripMark {
  if (c.verdict === 'review') return 'review';
  if (c.verdict === 'clear' || !c.tier) return 'clear';
  return c.tier;
}

export function summarize(
  name: string,
  cols: MaskedColumn[],
  rows?: number | null
): TableSummary {
  const columns = { masked: 0, review: 0, clear: 0 };
  for (const c of cols) columns[c.verdict]++;
  return {
    name,
    rows,
    columns,
    strip: cols.map(c => ({
      column: c.column,
      mark: stripMark(c),
      tier: c.tier,
    })),
  };
}

/**
 * The evidence line a rule writes on the columns it matches (the scanner's
 * Rules::describe): "Custom rule P", "Custom value rule P", or
 * "Baseline rule P (hipaa)". A value rule's line carries its count, see
 * isRuleLine.
 */
export function ruleEvidence(rule: DetectionRule): string {
  const kind = rule.match === 'value' ? 'value rule' : 'rule';
  const source = rule.source ?? 'admin';
  return source.startsWith('baseline:')
    ? `Baseline ${kind} ${rule.pattern} (${source.slice('baseline:'.length)})`
    : `Custom ${kind} ${rule.pattern}`;
}

const VALUE_COUNT = /^\d+ of \d+ values match$/;

/**
 * Is `text` the line `rule` wrote? Scans write a value rule's line with
 * its count ("Custom value rule P: 9 of 12 values match", Rules::apply),
 * which is checked exactly, so the rule `a` never claims the line of the
 * rule `a: b` (as RuleHandler::countMatches does).
 */
export function isRuleLine(text: string, rule: DetectionRule): boolean {
  const own = ruleEvidence(rule);
  if (text === own) return true;
  return (
    rule.match === 'value' &&
    text.startsWith(`${own}: `) &&
    VALUE_COUNT.test(text.slice(own.length + 2))
  );
}

/** What deleting a rule leaves behind. */
export interface RuleFootprint {
  /** Columns the rule masked (masked because of it, not decided by an admin). */
  masked: MaskedColumn[];
  /** Of those, the ones nothing else would flag: safe to unmask. */
  ruleOnly: MaskedColumn[];
}

export function ruleFootprint(
  rule: DetectionRule,
  columns: MaskedColumn[]
): RuleFootprint {
  const masked: MaskedColumn[] = [];
  const ruleOnly: MaskedColumn[] = [];
  for (const c of columns) {
    if (c.source !== 'detected' || c.verdict !== 'masked') continue;
    const lines = c.evidence?.lines ?? [];
    // "Also matches: …" lines score 0: a stricter class masked the column.
    const line = lines.find(l => l.points > 0 && isRuleLine(l.text, rule));
    if (!line) continue;
    const others = lines
      .filter(l => l !== line)
      .reduce((sum, l) => sum + l.points, 0);
    if (others >= c.evidence.thresholdMask) continue; // masked anyway
    masked.push(c);
    if (others < c.evidence.thresholdReview) ruleOnly.push(c);
  }
  return { masked, ruleOnly };
}

interface AccessWrite {
  patch: AccessPatch;
  onError?: () => void;
  toast: string;
}

@Injectable()
export class DataMaskingStore implements OnDestroy {
  private api = inject(DfDataMaskingApiService);
  private snackbar = inject(DfSnackbarService);
  private undoToast = inject(DfUndoToastService);
  private transloco = inject(TranslocoService);
  private realValues = inject(DfRealValuesService);
  private injector = inject(Injector);
  private paid = inject(DfPaidReadsService);

  overview: MaskingOverview | null = null;
  services: ServiceTables[] = [];
  /** Columns by service name. */
  columns = new Map<string, MaskedColumn[]>();
  access: AccessSettings | null = null;
  masks: MaskSetting[] | null = null;
  rules: DetectionRule[] | null = null;
  builtin: BuiltInRules | null = null;
  /** Activity for the current filter, newest first; null until loaded. */
  activity: ActivityEvent[] | null = null;
  /** Older activity exists for the current filter. */
  activityHasMore = false;
  activityLoadingOlder = false;

  /** The table list and its columns are on their way. */
  loading = true;
  /** Databases whose columns are still being read, or could not be read. */
  readonly columnsPending = new Set<string>();
  readonly columnsFailed = new Set<string>();
  loadFailed = false;
  /** The server's reason when the page could not load (e.g. not set up). */
  loadError: string | null = null;
  /** The page could not load because this admin may not open it. */
  noAccess = false;
  /** Slices whose last load failed; their tab shows a retry state. */
  readonly failed = new Set<DmSlice>();
  /** A mode PATCH is in flight; the toggle waits for it. */
  modeSaving = false;

  /** Columns-tab view state, kept here so other tabs can steer it. */
  filter: ColumnFilter | null = null;
  idFilter: IdFilter | null = null;
  /** Database the Columns tab opens on next, by service name. */
  focusService: string | null = null;
  /** Emits whenever a tab should re-snapshot its view (filter jump). */
  readonly viewReset$ = new Subject<void>();
  /** Bumped on every column change so views can memoize cheaply. */
  version = 0;
  /**
   * Bumped when the service/table list is replaced (a scan finished in the
   * background): views rebuild their lists but keep filter and selection.
   */
  structure = 0;

  /**
   * First run: tables each covered database lists, by service, once the
   * probe answered (only asked before the first scan). A database that
   * could not be asked is left out, so it never counts as empty.
   */
  tableCounts: Map<string, number> | null = null;

  private poll?: Subscription;
  private watch?: Subscription;
  /**
   * Write sequence per target (column id, 'masks'). A response only lands
   * if it belongs to the latest write for its target, so a slow failure
   * can never roll back over a newer success.
   */
  private seq = new Map<string, number>();
  /**
   * Bumped by every mode change. An overview requested before the latest
   * change keeps the mode on screen, so a slow poll never puts an old mode
   * back.
   */
  private modeEpoch = 0;

  private nextSeq(key: string): number {
    const n = (this.seq.get(key) ?? 0) + 1;
    this.seq.set(key, n);
    return n;
  }

  private isLatest(key: string, n: number): boolean {
    return this.seq.get(key) === n;
  }

  t(key: string, params?: Record<string, unknown>): string {
    return this.transloco.translate(`dataMasking.${key}`, params);
  }

  /** "1 column" / "3 columns" from plural.<key>.one|other. */
  plural(key: string, count: number): string {
    return this.t(`plural.${key}.${count === 1 ? 'one' : 'other'}`, { count });
  }

  /** "hr", "hr and crm", "hr and 2 more". */
  nameList(names: string[]): string {
    if (names.length <= 1) return names[0] ?? '';
    if (names.length === 2) {
      return this.t('list.two', { a: names[0], b: names[1] });
    }
    return this.t('list.more', { a: names[0], count: names.length - 1 });
  }

  get mode(): MaskingMode {
    return this.overview?.mode ?? 'off';
  }

  get counts() {
    return this.overview?.counts ?? { masked: 0, review: 0, clear: 0 };
  }

  /**
   * Columns masked when masking is on: decided masked plus those still to
   * review (they fail closed). The counts on screen stay disjoint; only the
   * turn-on confirm uses this total.
   */
  get maskedTotal(): number {
    const c = this.counts;
    return c.masked + c.review;
  }

  /** Every column the last scan classified. */
  get totalColumns(): number {
    const c = this.counts;
    return c.masked + c.review + c.clear;
  }

  /**
   * Something has been classified. /table lists every covered service, a
   * never-scanned one with `tables: []`, so a service row alone proves
   * nothing: it takes a finished scan, a service with a scan time, or at
   * least one classified table.
   */
  get scanned(): boolean {
    return (
      !!this.overview?.scan.finishedAt ||
      this.services.some(s => s.tables.length > 0 || !!s.scannedAt)
    );
  }

  /**
   * A scan has found at least one column. A finished scan of empty
   * databases does not count: there is nothing to preview, and the server
   * refuses On until a scan finds columns (decision 21c).
   */
  get foundColumns(): boolean {
    return this.totalColumns > 0 || (this.overview?.scan.columns ?? 0) > 0;
  }

  /** Database services Data Masking cannot mask (non-SQL connectors). */
  get uncovered(): CoverageService[] {
    return this.overview?.coverage?.uncovered ?? [];
  }

  /**
   * Covered services that have never been scanned (added since). A scanned
   * database with no tables has a scan time and nothing to show; it is not
   * "not scanned yet". One the last scan could not read is listed under
   * "Couldn't scan" instead.
   */
  get unscannedServices(): ServiceTables[] {
    return this.services.filter(
      s => !s.tables.length && !s.scannedAt && !this.scanErrorOf(s)
    );
  }

  /** Covered services the last scan could not read. */
  get failedServices(): ServiceTables[] {
    return this.services.filter(s => !!this.scanErrorOf(s));
  }

  /** Why a service could not be scanned: /table's scan_error, else the overview's list. */
  scanErrorOf(s: ServiceTables): string | null {
    if (s.scanError) return s.scanError;
    if (s.scanError === null) return null;
    const f = this.overview?.scan.failed?.find(x => x.service === s.service);
    return f ? f.reason || this.t('columns.scanFailed') : null;
  }

  /**
   * Scanned, and no covered database holds a table: there is nothing to
   * mask until a database with tables is added.
   */
  get noTables(): boolean {
    if (!this.services.length) return false;
    if (this.unscannedServices.length || this.failedServices.length) {
      return false;
    }
    return this.services.every(s => !s.tables.length);
  }

  /**
   * Before the first scan: every covered database answered the table probe
   * and none lists a table (a default install's built-in `db`), so a scan
   * would find nothing.
   */
  get nothingToScan(): boolean {
    const covered = this.overview?.coverage?.covered ?? [];
    const counts = this.tableCounts;
    if (!covered.length || !counts) return false;
    return covered.every(c => counts.get(c.service) === 0);
  }

  /** Scan progress 0-100, or null while the server can't say yet. */
  get scanProgress(): number | null {
    const p = this.overview?.scan.progress;
    return typeof p === 'number' ? p : null;
  }

  /**
   * Nothing has been classified yet: masking has nothing to act on, so
   * Preview and On wait for the first scan to finish.
   */
  get unscanned(): boolean {
    return !this.scanned && (this.overview?.scan.columns ?? 0) === 0;
  }

  /**
   * The server could not read its scan history: whether (and when) anything
   * was scanned is unknown, so the screen must not look never-scanned or
   * offer the first scan.
   */
  get scanUnknown(): boolean {
    return (
      !!this.overview?.scan.unknown || this.services.some(s => !!s.scanUnknown)
    );
  }

  /**
   * The first-run view: never scanned, or the first scan just finished and
   * its results are still loading (so the page never flashes an empty
   * filter between the last poll and the first table list).
   */
  get firstRun(): boolean {
    return !this.scanned || this.settling || this.noneRead;
  }

  /** A scan is on record, but not of any database there is now. */
  private get noneRead(): boolean {
    return (
      !!this.services.length &&
      this.services.every(
        s => !s.tables.length && !s.scannedAt && !this.scanErrorOf(s)
      ) &&
      !this.totalColumns
    );
  }

  /** The first scan finished and its tables/columns are loading. */
  settling = false;

  get scanning(): boolean {
    return this.overview?.scan.status === 'running';
  }

  /** Values are set caller by caller; older servers have one mode for all. */
  get byCaller(): boolean {
    return !!this.overview?.features?.includes('callers');
  }

  /** Can the signed-in admin lower the mode (On to Preview or Off)? */
  get canLower(): boolean {
    return !!this.overview?.you.canGrant;
  }

  load(): void {
    this.loading = true;
    this.loadFailed = false;
    this.loadError = null;
    const epoch = this.modeEpoch;
    // The mode shows as soon as it is known: the table list may be slower.
    const overview$ = this.api.overview(false, toastOff()).pipe(
      timeout(READ_TIMEOUT_MS),
      tap(overview => {
        this.applyOverview(overview, epoch);
        if (overview.scan.status === 'running') this.startPolling(false);
      })
    );
    const tables$ = this.api.tables(toastOff()).pipe(timeout(READ_TIMEOUT_MS));
    forkJoin({ overview: overview$, services: tables$ }).subscribe({
      next: ({ services }) => {
        this.setServices(services);
        this.loadLastChange();
        const open = () => {
          if (!this.loading) return;
          this.loading = false;
          this.viewReset$.next();
        };
        const wait = timer(COLUMNS_WAIT_MS).subscribe(open);
        this.loadColumns().subscribe(() => {
          wait.unsubscribe();
          open();
        });
        if (this.unscanned || this.noneRead) this.probeTables();
      },
      error: e => {
        this.loading = false;
        this.loadFailed = true;
        const err = isAppError(e) ? e : normalizeError(e);
        // "Not set up yet: run …" is worth showing in place; generic
        // failures keep the plain message.
        this.loadError = err.status === 503 ? err.message : null;
        this.noAccess = err.status === 403;
      },
    });
  }

  private setServices(services: ServiceTables[]): void {
    this.services = services;
    this.structure++;
  }

  private loadColumns(): Observable<void> {
    if (!this.services.length) return of(undefined);
    return forkJoin(this.services.map(s => this.readColumns(s.service))).pipe(
      map(() => {
        this.version++;
      })
    );
  }

  /**
   * One database's columns. A read that fails or takes too long leaves what
   * was there and is named on the page, so one slow database never holds the
   * others back.
   */
  private readColumns(service: string): Observable<unknown> {
    this.columnsPending.add(service);
    return this.api.columns(service).pipe(
      timeout(READ_TIMEOUT_MS),
      tap(cols => {
        this.columns.set(service, cols);
        this.columnsFailed.delete(service);
        // It arrives after the page opened: list its tables now.
        if (!this.loading) this.structure++;
      }),
      catchError(() => {
        this.columnsFailed.add(service);
        return of([]);
      }),
      finalize(() => this.columnsPending.delete(service))
    );
  }

  retryColumns(): void {
    for (const service of [...this.columnsFailed]) {
      this.columnsFailed.delete(service);
      this.readColumns(service).subscribe(() => this.version++);
    }
  }

  // -------------------------------------------------------------- values

  /** Who gets real values: undefined until it was read, null when that
   *  failed. Read again after every change. */
  values: RealValues | null | undefined;
  private valuesSub?: Subscription;

  watchValues(): void {
    this.valuesSub ??= this.realValues.live$.subscribe(values => {
      this.values = values;
      this.changed$.next();
    });
  }

  /** Counts of the three groups of columns; null while some are not read. */
  get groups(): Record<ColumnGroup, number> | null {
    return this.unchecked === null ? null : groupCounts(this.allColumns());
  }

  /** The page shows this one API, because a link asked for it. */
  scope: string | null = null;

  /** Something arrived that no event of the page brings along. */
  readonly changed$ = new Subject<void>();

  /** Columns not checked, or null while some columns are not read. */
  get unchecked(): number | null {
    const read = this.services.every(
      s => !s.tables.length || this.columns.has(s.service)
    );
    return !this.loading && read ? this.uncheckedCount : null;
  }

  /** The same of the ones the scan could not look at. */
  get notChecked(): number | null {
    return this.unchecked === null ? null : this.clearCounts().notChecked;
  }

  private clearMemo = {
    version: -1,
    structure: -1,
    unchecked: 0,
    notChecked: 0,
    cleared: 0,
  };

  /** Columns without an answer: nobody said they are not personal. */
  get uncheckedCount(): number {
    return this.clearCounts().unchecked;
  }

  /** Of these, the ones the scan could not look at. */
  get notCheckedCount(): number {
    return this.clearCounts().notChecked;
  }

  /** Columns found, or decided, to be not personal. */
  get clearedCount(): number {
    return this.clearCounts().cleared;
  }

  private clearCounts() {
    const { version, structure } = this;
    const memo = this.clearMemo;
    if (memo.version !== version || memo.structure !== structure) {
      const clear = this.allColumns().filter(c => c.verdict === 'clear');
      const unchecked = clear.filter(undecided).length;
      this.clearMemo = {
        version,
        structure,
        unchecked,
        notChecked: clear.filter(c => columnState(c) === 'notChecked').length,
        cleared: clear.length - unchecked,
      };
    }
    return this.clearMemo;
  }

  /** "0 columns in 1 database", of what the last scan read. */
  get scannedWords(): string {
    const read = this.services.filter(s => s.tables.length || s.scannedAt);
    return this.t('inDatabases', {
      columns: this.plural('columns', this.totalColumns),
      databases: this.plural('databases', read.length),
    });
  }

  /**
   * First run only: ask each covered database how many tables it lists, so
   * an instance whose only database is empty is sent to add one instead of
   * scanning nothing. A database that cannot answer is assumed worth a scan.
   */
  private probeTables(): void {
    const covered = this.overview?.coverage?.covered ?? [];
    // A real instance with many databases is never "nothing to scan".
    if (!covered.length || covered.length > 5) return;
    forkJoin(
      covered.map(c =>
        this.api.tableCount(c.service).pipe(
          map(n => [c.service, n] as const),
          catchError(() => of(null))
        )
      )
    ).subscribe(rows => {
      const counts = new Map<string, number>();
      rows.forEach(r => r && counts.set(r[0], r[1]));
      this.tableCounts = counts;
    });
  }

  private tableIndex: {
    version: number;
    lists: MaskedColumn[][];
    map: Map<string, MaskedColumn[]>;
  } = { version: -1, lists: [], map: new Map() };

  /** Every loaded column, in rail order. */
  allColumns(): MaskedColumn[] {
    return this.services.flatMap(s => this.columns.get(s.service) ?? []);
  }

  /**
   * A table's columns, from an index rebuilt once per column change (or
   * when a service's column list is replaced).
   */
  tableColumns(service: string, table: string): MaskedColumn[] {
    const lists = [...this.columns.values()];
    const idx = this.tableIndex;
    const fresh =
      idx.version === this.version &&
      idx.lists.length === lists.length &&
      idx.lists.every((l, i) => l === lists[i]);
    if (!fresh) {
      const map = new Map<string, MaskedColumn[]>();
      for (const [svc, cols] of this.columns) {
        for (const c of cols) {
          const k = tableKey(svc, c.table);
          const list = map.get(k);
          if (list) list.push(c);
          else map.set(k, [c]);
        }
      }
      this.tableIndex = { version: this.version, lists, map };
    }
    return this.tableIndex.map.get(tableKey(service, table)) ?? [];
  }

  private summaryIndex: {
    services: ServiceTables[] | null;
    version: number;
    map: Map<string, TableSummary>;
  } = { services: null, version: -1, map: new Map() };

  /** A table's rail summary (counts and strip). */
  summaryOf(service: string, table: string): TableSummary | undefined {
    const idx = this.summaryIndex;
    if (idx.services !== this.services || idx.version !== this.version) {
      const m = new Map<string, TableSummary>();
      for (const s of this.services) {
        for (const t of s.tables) m.set(tableKey(s.service, t.name), t);
      }
      this.summaryIndex = {
        services: this.services,
        version: this.version,
        map: m,
      };
    }
    return this.summaryIndex.map.get(tableKey(service, table));
  }

  /**
   * Take an overview response. One requested before the latest mode change
   * (or while one is saving) keeps the mode on screen: it is older news.
   */
  private applyOverview(o: MaskingOverview, epoch: number): void {
    const stale = epoch !== this.modeEpoch || this.modeSaving;
    this.overview =
      stale && this.overview ? { ...o, mode: this.overview.mode } : o;
  }

  // ---------------------------------------------------------------- mode

  setMode(mode: MaskingMode): void {
    if (!this.overview || this.modeSaving || mode === this.overview.mode) {
      return;
    }
    const prev = this.overview.mode;
    this.undoToast.close();
    this.modeEpoch++;
    this.overview = { ...this.overview, mode };
    this.modeSaving = true;
    this.api
      .setMode(mode)
      .pipe(finalize(() => (this.modeSaving = false)))
      .subscribe({
        next: o => {
          this.overview = { ...this.overview!, ...o };
          this.toast(
            prev === 'on' && mode === 'preview'
              ? 'toast.mode.paused'
              : `toast.mode.${mode}`
          );
          this.invalidateActivity();
        },
        error: e => {
          this.overview = { ...this.overview!, mode: prev };
          this.fail(e);
        },
      });
  }

  // ---------------------------------------------------------------- scan

  /** Mode before the running scan started: the first scan may move it. */
  private modeAtScan: MaskingMode | null = null;
  /** finished_at before the running scan: tells an old backend's failure. */
  private finishedBefore: string | null = null;

  private costQuestion?: Subscription;

  /** Scan every covered service, or just `service`. Where a read costs money
   *  a person is asked first, and nothing runs before the yes. */
  scan(service?: string): void {
    if (!this.overview || this.scanning) return;
    this.costQuestion?.unsubscribe();
    this.costQuestion = this.paid
      .ask(service ? [service] : undefined)
      .subscribe({
        next: may => may && this.startScan(service),
        error: e => this.fail(e),
      });
  }

  private startScan(service?: string): void {
    if (!this.overview || this.scanning) return;
    this.modeAtScan = this.overview.mode;
    this.finishedBefore = this.overview.scan.finishedAt ?? null;
    this.overview = {
      ...this.overview,
      scan: { ...this.overview.scan, status: 'running', progress: 0 },
    };
    const epoch = this.modeEpoch;
    this.api.scan(service).subscribe({
      next: o => {
        this.applyOverview(o, epoch);
        this.startPolling(true);
      },
      error: e => {
        this.overview = {
          ...this.overview!,
          scan: { ...this.overview!.scan, status: 'idle' },
        };
        this.fail(e);
      },
    });
  }

  /**
   * Poll the overview while a scan runs. exhaustMap never stacks requests
   * behind a slow backend, a failed poll is retried with backoff (one proxy
   * blip must not abandon the scan), and takeWhile(…, true) lets exactly
   * one finished response through, so the finish work runs once. `own`
   * scans (started here) announce how they ended; one found running in
   * the background just refreshes the page.
   */
  private startPolling(own: boolean): void {
    this.poll?.unsubscribe();
    this.scanResult = null;
    this.beforeScan =
      this.unchecked !== null && this.totalColumns
        ? this.allColumns().map(c => ({ ...c }))
        : null;
    if (!own) {
      this.modeAtScan = this.overview?.mode ?? null;
      this.finishedBefore = this.overview?.scan.finishedAt ?? null;
    }
    let finished = false;
    this.poll = timer(800, 800)
      .pipe(
        exhaustMap(() => {
          const epoch = this.modeEpoch;
          // defer: every retry is a fresh request.
          return defer(() => this.api.overview(true)).pipe(
            retry({ count: POLL_RETRIES, delay: (_e, i) => timer(1000 * i) }),
            map(o => ({ o, epoch }))
          );
        }),
        takeWhile(({ o }) => o.scan.status === 'running', true)
      )
      .subscribe({
        next: ({ o, epoch }) => {
          this.applyOverview(o, epoch);
          if (o.scan.status !== 'running') finished = true;
        },
        complete: () => {
          this.poll = undefined;
          if (finished) this.finishScan(own);
        },
        error: e => {
          this.poll = undefined;
          // Polling lost the scan after its retries: stop showing it as
          // running so Scan now is usable again, and say so once.
          if (this.overview) {
            this.overview = {
              ...this.overview,
              scan: { ...this.overview.scan, status: 'idle' },
            };
          }
          this.fail(e);
        },
      });
  }

  /** How the scan that just finished went. */
  private outcome(): ScanOutcome {
    const scan = this.overview?.scan;
    if (scan?.lastStatus) return scan.lastStatus;
    // A backend without last_status: a failed scan leaves finished_at alone.
    return scan?.finishedAt && scan.finishedAt !== this.finishedBefore
      ? 'done'
      : 'failed';
  }

  /** What the last scan that ran while the page was open changed. */
  scanResult: ScanResult | null = null;
  private beforeScan: MaskedColumn[] | null = null;

  private compareScan(complete: boolean): void {
    const before = this.beforeScan;
    this.beforeScan = null;
    if (!before || this.columnsFailed.size || this.unchecked === null) return;
    const now = this.allColumns();
    const personal = (c: MaskedColumn) => c.verdict !== 'clear';
    const had = new Set(before.filter(personal).map(c => c.id));
    const there = new Map(now.map(c => [c.id, c]));
    this.scanResult = {
      at: this.overview?.scan.finishedAt ?? null,
      found: now.filter(
        c => personal(c) && !had.has(c.id) && c.source !== 'admin'
      ),
      gone: before.filter(c => personal(c) && !there.has(c.id)),
      // What a person cleared meanwhile is not the scan's doing.
      cleared: now.filter(
        c => had.has(c.id) && !personal(c) && c.source !== 'admin'
      ),
      total: now.filter(personal).length,
      complete,
    };
  }

  /** Rules added since the last scan, if anybody added some. */
  private ruleChange: RuleChange | null = null;

  loadRuleChanges(): void {
    this.api
      .activity({ kinds: ['rule', 'baseline'], limit: 50 }, true)
      .subscribe({
        next: ({ events }) => {
          const deleted = new Set<string>();
          // Newest first: a rule deleted since it was added is no news.
          const e = events.find(x => {
            if (DELETED.test(x.text)) deleted.add(x.target ?? '');
            const gone = x.kind === 'rule' && deleted.has(x.target ?? '');
            return ADDED.test(x.text) && !gone;
          });
          const id = e?.kind === 'baseline' ? (e.target ?? '') : '';
          this.ruleChange = e
            ? {
                at: e.at,
                waits: e.match === 'value',
                baseline: id ? (baselineDef(id)?.name ?? id) : null,
              }
            : null;
        },
        error: () => undefined,
      });
  }

  get rulesNewer(): RuleChange | null {
    const change = this.ruleChange;
    if (!change || this.scanning || this.loading) return null;
    const at = Date.parse(change.at);
    return this.services.some(
      s => s.tables.length && s.scannedAt && Date.parse(s.scannedAt) < at
    )
      ? change
      : null;
  }

  private finishScan(own: boolean): void {
    if (this.recheckAfterScan) {
      this.recheckAfterScan = false;
      this.recheckSoon();
    }
    // The server switches Off to Preview after the first scan ever; the
    // last poll already carried the new mode, so say why it moved.
    const toPreview =
      !this.byCaller &&
      this.modeAtScan === 'off' &&
      this.overview?.mode === 'preview';
    const outcome = this.outcome();
    const failed: ScanFailure[] = this.overview?.scan.failed ?? [];
    this.modeAtScan = null;
    const first = !this.services.some(s => s.tables.length || s.scannedAt);
    this.settling = first && outcome !== 'failed';
    this.api.tables().subscribe({
      next: services => {
        this.setServices(services);
        this.rereadRules();
        this.loadColumns().subscribe(() => {
          this.settling = false;
          if (outcome !== 'failed') this.compareScan(outcome === 'done');
          this.invalidateActivity();
          // The first results pick the opening filter; later ones keep the
          // admin's place (filter, table) and only refresh the lists.
          if (first) this.viewReset$.next();
          if (own || outcome !== 'done')
            this.announce(outcome, failed, toPreview);
        });
      },
      error: () => (this.settling = false),
    });
  }

  /** What the last scan found, as one sentence. */
  get foundWords(): string {
    const { groups } = this;
    const likely = groups
      ? toCheckAmong(this.allColumns(), this.values).now.length
      : this.counts.review;
    const count = columnCount(this.counts.masked, likely);
    // Each column is in one of these numbers only.
    const unjudged = groups && groups.review - likely;
    const rest = restWords(
      this.t.bind(this),
      groups && groups.none + (unjudged ?? 0),
      unjudged
    );
    return count
      ? `${this.transloco.translate(count.key, count.params)}${rest}.`
      : this.t('found.none', { scanned: this.scannedWords, rest });
  }

  private announce(
    outcome: ScanOutcome,
    failed: ScanFailure[],
    toPreview: boolean
  ): void {
    const label = this.nameList(failed.map(f => f.label || f.service));
    if (outcome === 'done') {
      this.toast(toPreview ? 'toast.scanDonePreview' : 'toast.scanDone', {
        found: this.foundWords,
      });
    } else if (outcome === 'partial') {
      this.warn('toast.scanPartial', { label });
    } else {
      this.warn(label ? 'toast.scanFailed' : 'toast.scanFailedNoReason', {
        label,
      });
    }
  }

  /**
   * Keep an open page current: every 30 s while it is visible, and when the
   * window regains focus, re-read the overview. A scan started elsewhere
   * (a new database, the CLI) is followed to its end; results that changed
   * since (finished_at or the covered databases) reload the lists in place.
   */
  startWatching(): void {
    if (this.watch || typeof window === 'undefined') return;
    const visible = () =>
      typeof document === 'undefined' || document.visibilityState !== 'hidden';
    this.watch = merge(
      interval(WATCH_MS),
      fromEvent(window, 'focus'),
      fromEvent(document, 'visibilitychange')
    )
      .pipe(
        filter(
          () =>
            visible() &&
            !this.loading &&
            !!this.overview &&
            !this.poll &&
            !this.scanning
        ),
        exhaustMap(() => {
          const epoch = this.modeEpoch;
          return this.api.overview(true).pipe(
            map(o => ({ o, epoch })),
            catchError(() => EMPTY)
          );
        })
      )
      .subscribe(({ o, epoch }) => this.onWatched(o, epoch));
  }

  stopWatching(): void {
    this.watch?.unsubscribe();
    this.watch = undefined;
  }

  private onWatched(o: MaskingOverview, epoch: number): void {
    const prev = this.overview;
    if (!prev || this.poll) return;
    const covered = (x: MaskingOverview | null) =>
      (x?.coverage?.covered ?? []).map(c => c.service).join('\u0000');
    const changed =
      (o.scan.finishedAt ?? null) !== (prev.scan.finishedAt ?? null) ||
      covered(o) !== covered(prev);
    // Counts move with optimistic decisions; keep ours while any is saving.
    const keepCounts = this.confirmed.size > 0;
    this.applyOverview(keepCounts ? { ...o, counts: prev.counts } : o, epoch);
    if (o.scan.status === 'running') {
      this.startPolling(false);
    } else if (changed) {
      this.refreshTables();
    }
  }

  /**
   * Reload the table list, columns and rule counts in place (no filter
   * reset): a scan finished between two looks.
   */
  private refreshTables(): void {
    this.api.tables().subscribe({
      next: services => {
        this.setServices(services);
        this.rereadRules();
        this.loadColumns().subscribe(() => this.invalidateActivity());
      },
      error: () => undefined,
    });
  }

  // ------------------------------------------------------------ decisions

  /**
   * Record an admin decision: a class id masks the column with that class,
   * null marks it not sensitive.
   */
  decide(
    col: MaskedColumn,
    cls: string | null,
    offerUndo = true,
    reason?: string
  ): void {
    const { service, id } = col;
    const press = pressId();
    this.undoToast.close();
    // Roll back to what the server last confirmed, not to whatever an
    // earlier optimistic write left on screen.
    const before = this.confirmed.get(id) ?? this.findColumn(service, id);
    if (!before) return;
    const shown = this.findColumn(service, id) ?? before;
    if (!this.confirmed.has(id)) {
      // Every write so far is older than this baseline.
      this.confirmed.set(id, { ...before });
      this.confirmedSeq.set(id, this.seq.get(id) ?? 0);
    }
    const n = this.nextSeq(id);
    const verdict: Verdict = cls ? 'masked' : 'clear';
    const def = classDef(cls);
    this.patchColumn(service, id, {
      verdict,
      class: cls,
      tier: def?.tier ?? null,
      source: 'admin',
      decidedBy: null,
      decidedAt: new Date().toISOString(),
      madeBy: null,
      reason: reason ?? null,
    });
    const was = offerUndo && this.canRestore(shown, cls) ? shown : null;
    this.write(id, cls, reason).subscribe({
      next: saved => {
        if (!this.isLatest(id, n)) {
          // A newer write is in flight; it owns the screen. Remember this
          // one as confirmed (unless a newer one already confirmed) in case
          // the newer one fails.
          if (this.confirmed.has(id) && n > (this.confirmedSeq.get(id) ?? 0)) {
            this.confirmed.set(id, { ...before, ...saved });
            this.confirmedSeq.set(id, n);
          }
          return;
        }
        this.confirmed.delete(id);
        this.confirmedSeq.delete(id);
        // A reason saved before this answer came is not in it.
        const given = this.canReason && this.findColumn(service, id)?.reason;
        this.patchColumn(
          service,
          id,
          !cls && given && !saved.reason ? { ...saved, reason: given } : saved
        );
        this.invalidateActivity();
        if (was) this.offerUndo(press, [was], cls);
      },
      error: e => {
        if (!this.isLatest(id, n)) return;
        const back = this.confirmed.get(id) ?? before;
        this.confirmed.delete(id);
        this.confirmedSeq.delete(id);
        this.patchColumn(service, id, back);
        this.fail(e);
      },
    });
  }

  /** Only a server that keeps reasons is sent one. */
  private write(
    id: string,
    cls: string | null,
    reason?: string | null
  ): Observable<MaskedColumn> {
    return reason && !cls && this.canReason
      ? this.api.decide(id, cls, reason)
      : this.api.decide(id, cls);
  }

  /** The server keeps why a column was marked not sensitive. */
  get canReason(): boolean {
    return !!this.overview?.features?.includes('reason');
  }

  /** The server tells where the compliance check asks for a reason. */
  get asksReason(): boolean {
    return !!this.overview?.features?.includes('reason_needed');
  }

  /** Say why a column is not sensitive; '' removes it. True once saved. */
  setReason(col: MaskedColumn, reason: string): Observable<boolean> {
    const { service, id } = col;
    return this.api.decide(id, null, reason).pipe(
      tap(saved => {
        const now = this.findColumn(service, id);
        // Decided differently since: the reason went with that decision.
        if (now?.source === 'admin' && now.verdict === 'clear') {
          const { decidedBy, decidedAt, madeBy } = saved;
          this.patchColumn(service, id, {
            reason: saved.reason ?? null,
            decidedBy,
            decidedAt,
            madeBy: madeBy ?? null,
          });
        }
        this.invalidateActivity();
      }),
      map(() => true),
      catchError(e => {
        this.fail(e);
        return of(false);
      })
    );
  }

  /** The server can forget a decision, so a column is undecided again. */
  get canUndecide(): boolean {
    return !!this.overview?.features?.includes('undecide');
  }

  /**
   * Undo is offered only where it leads back. Without `canUndecide` a column
   * nobody had decided can only get its class again.
   */
  private canRestore(was: MaskedColumn, to: string | null): boolean {
    if (was.source === 'admin') {
      return was.class !== to && (was.verdict === 'clear' || !!was.class);
    }
    if (this.canUndecide) return true;
    if (!was.class || was.verdict === 'clear') return false;
    return !to || (was.verdict === 'masked' && was.class !== to);
  }

  private offerUndo(
    press: string,
    was: MaskedColumn[],
    to: string | null,
    partly?: string
  ): void {
    this.undoToast.open(
      partly ?? this.decidedWords(was, to),
      this.t('undo'),
      this.undoPress(press, () => this.restore(was, to)),
      !!partly
    );
  }

  /** Undo of what `press` wrote: as the history does it, or `otherwise` where
   *  that is not possible. */
  private undoPress(press: string, otherwise: () => void): () => void {
    return () =>
      this.injector
        .get(DfCallsService)
        .takeBack(press, ['masking'], () => of(false))
        .subscribe({
          next: done => {
            if (done === false) {
              otherwise();
              return;
            }
            this.toast('toast.undone');
            this.refreshOverview();
            this.refreshTables();
            this.invalidateActivity();
          },
          error: e => {
            if (errorStatus(e) === 409) this.warn('activity.changedSince');
            else this.fail(e);
          },
        });
  }

  /** Every column as it was, unless somebody decided again since. */
  private restore(was: MaskedColumn[], to: string | null): void {
    const mine = was.filter(c => {
      const now = this.findColumn(c.service, c.id);
      return now?.source === 'admin' && now.class === to;
    });
    if (!mine.length) return;
    this.writeAll(mine, c =>
      c.source !== 'admin' && this.canUndecide
        ? this.api.undecide(c.id)
        : this.write(c.id, c.class, c.reason)
    ).subscribe(errors => {
      this.invalidateActivity();
      const failed = errors.filter(e => e !== null);
      if (!failed.length) {
        this.toast('toast.undone');
        return;
      }
      if (failed.length === errors.length) {
        this.fail(failed[0]);
      } else {
        this.warn('toast.someSaved', {
          done: errors.length - failed.length,
          total: errors.length,
        });
      }
    });
  }

  /** "member_id marked not sensitive in 4 tables". */
  private decidedWords(cols: MaskedColumn[], to: string | null): string {
    const many = cols.length > 1;
    const mixed = cols.some(c => c.column !== cols[0].column);
    const key =
      (to ? 'classSet' : 'notSensitive') +
      (mixed ? 'Mixed' : many ? 'Many' : '');
    return this.t(`toast.${key}`, {
      columns: this.plural('columns', cols.length),
      column: cols[0].column,
      cls: to ? this.t(`classes.${to}`) : '',
      tables: this.plural('tables', cols.length),
    });
  }

  /** The server can mask a single column in another way than its kind. */
  get canFormat(): boolean {
    return !!this.overview?.features?.includes('column_formats');
  }

  /** How these columns come masked; null: as their kind does. */
  setFormat(cols: MaskedColumn[], format: MaskFormat | null): void {
    if (!cols.length) return;
    // Taken now: by the time of the answer something else may be pressed.
    const press = pressId();
    this.undoToast.close();
    const was = cols.map(c => ({ ...c }));
    const written = (list: MaskedColumn[], to: typeof this.formatOf) =>
      this.writeAll(list, c =>
        this.api.setFormat(c.id, to(c), decidedBy(c, to(c)))
      );
    written(cols, () => format).subscribe(results => {
      const errors = results.filter(e => e !== null);
      this.invalidateActivity();
      if (errors.length) this.fail(errors[0]);
      const saved = was.filter((_, i) => results[i] === null);
      if (!saved.length) return;
      this.undoToast.open(
        this.t('toast.formatSet', {
          columns: [...new Set(saved.map(c => c.column))].join(', '),
          format: this.t(
            `formats.${this.findColumn(saved[0].service, saved[0].id)?.format}`
          ),
        }),
        this.t('undo'),
        this.undoPress(press, () =>
          written(saved, this.formatOf)
            .pipe(
              switchMap(undone => {
                const open = saved.filter(c => decidedBy(c, format));
                return open.length && this.canUndecide
                  ? this.writeAll(open, c => this.api.undecide(c.id)).pipe(
                      map(more => [...undone, ...more])
                    )
                  : of(undone);
              })
            )
            .subscribe(undone => {
              this.invalidateActivity();
              const failed = undone.find(e => e !== null);
              if (failed) this.fail(failed);
              else this.toast('toast.undone');
            })
        )
      );
    });
  }

  private readonly formatOf = (c: MaskedColumn): MaskFormat | null =>
    c.ownFormat ?? null;

  /** Take a decision back; the column is what the scan said it was. */
  undecide(col: MaskedColumn): void {
    const press = pressId();
    this.undoToast.close();
    const was = this.findColumn(col.service, col.id) ?? col;
    this.writeAll([was], c => this.api.undecide(c.id)).subscribe(([error]) => {
      if (error) {
        this.fail(error);
        return;
      }
      this.invalidateActivity();
      this.undoToast.open(
        this.t('toast.undecided', { column: was.column }),
        this.t('undo'),
        this.undoPress(press, () => {
          const now = this.findColumn(was.service, was.id);
          if (now && now.source !== 'admin') {
            this.decide(now, was.class, false, was.reason ?? undefined);
          }
        })
      );
    });
  }

  /** One decision for several columns: they change as the server confirms. */
  decideAll(
    cols: MaskedColumn[],
    cls: string | null,
    reason?: string | null
  ): void {
    if (!cols.length) return;
    // Taken now: by the time of the answer something else may be pressed.
    const press = pressId();
    this.undoToast.close();
    const was = cols.map(c => ({ ...c }));
    const written = this.overview?.features?.includes('decide_many')
      ? this.writeTogether(cols, cls, reason)
      : this.writeAll(cols, c => this.write(c.id, cls, reason));
    written.subscribe(results => {
      const errors = results.filter(e => e !== null);
      this.invalidateActivity();
      if (errors.length === results.length) {
        this.fail(errors[0]);
      } else if (errors.length) {
        const some = {
          done: results.length - errors.length,
          total: results.length,
        };
        const saved = was.filter((_, i) => results[i] === null);
        if (saved.every(c => this.canRestore(c, cls))) {
          this.offerUndo(press, saved, cls, this.t('toast.someSaved', some));
        } else {
          this.warn('toast.someSaved', some);
        }
      } else if (was.every(c => this.canRestore(c, cls))) {
        this.offerUndo(press, was, cls);
      } else {
        this.snackbar.openSnackBar(this.decidedWords(was, cls), 'success');
      }
    });
  }

  /** One call per 500; the answers as `writeAll` gives them. */
  private writeTogether(
    cols: MaskedColumn[],
    cls: string | null,
    reason?: string | null
  ): Observable<unknown[]> {
    const parts: MaskedColumn[][] = [];
    for (let i = 0; i < cols.length; i += DECIDE_MANY) {
      parts.push(cols.slice(i, i + DECIDE_MANY));
    }
    return from(parts).pipe(
      concatMap(part => {
        const seq = new Map(part.map(c => [c.id, this.nextSeq(c.id)]));
        return this.api
          .decideMany(
            part.map(c => c.id),
            cls,
            (!cls && this.canReason && reason) || undefined
          )
          .pipe(
            tap(saved =>
              saved
                .filter(c => this.isLatest(c.id, seq.get(c.id) ?? 0))
                .forEach(c => this.patchColumn(c.service, c.id, c))
            ),
            map(() => part.map((): unknown => null)),
            catchError(e => of(part.map((): unknown => e ?? true)))
          );
      }),
      toArray(),
      map(all => all.flat())
    );
  }

  /** Per column, in their order: null when it was saved, else its error. */
  private writeAll(
    cols: MaskedColumn[],
    write: (c: MaskedColumn) => Observable<MaskedColumn>
  ): Observable<unknown[]> {
    return from(cols).pipe(
      mergeMap((c, i) => {
        const n = this.nextSeq(c.id);
        return write(c).pipe(
          tap(saved => {
            if (this.isLatest(c.id, n)) {
              this.patchColumn(c.service, c.id, saved);
            }
          }),
          map((): unknown => null),
          catchError(e => of(e ?? true)),
          map(error => ({ i, error }))
        );
      }, 4),
      toArray(),
      map(all => all.sort((a, b) => a.i - b.i).map(r => r.error))
    );
  }

  /** Last server-confirmed state of columns with writes in flight. */
  private confirmed = new Map<string, MaskedColumn>();
  /** The newest write each confirmed state already includes. */
  private confirmedSeq = new Map<string, number>();

  private findColumn(service: string, id: string): MaskedColumn | undefined {
    return this.columns.get(service)?.find(c => c.id === id);
  }

  private patchColumn(
    service: string,
    id: string,
    patch: Partial<MaskedColumn>
  ): void {
    const list = this.columns.get(service);
    if (!list) return;
    const i = list.findIndex(c => c.id === id);
    if (i < 0) return;
    const prev = list[i];
    const next: MaskedColumn = { ...prev, ...patch };
    list[i] = next;
    this.version++;
    // Keep the rail summaries and header counts in step.
    const svc = this.services.find(s => s.service === service);
    const idx = svc?.tables.findIndex(t => t.name === next.table) ?? -1;
    if (svc && idx >= 0) {
      svc.tables[idx] = summarize(
        next.table,
        this.tableColumns(service, next.table),
        svc.tables[idx].rows
      );
    }
    if (this.overview && prev.verdict !== next.verdict) {
      const counts = { ...this.overview.counts };
      counts[prev.verdict]--;
      counts[next.verdict]++;
      this.overview = { ...this.overview, counts };
    }
  }

  // --------------------------------------------------------------- access

  /**
   * (Re)load access. The tab calls this every time it opens; a write in
   * flight owns the screen, so a read that lands meanwhile is dropped.
   */
  loadAccess(quiet = false, then?: () => void): void {
    this.failed.delete('access');
    this.api.access(quiet).subscribe({
      next: a => {
        if (this.accessBusy || this.accessQueue.length) return;
        this.access = a;
        this.accessConfirmed = a;
        then?.();
      },
      error: () => {
        if (!this.access) this.failed.add('access');
      },
    });
  }

  /** Access as the server last confirmed it (with its version). */
  private accessConfirmed: AccessSettings | null = null;
  private accessQueue: AccessWrite[] = [];
  private accessBusy = false;

  /**
   * Auto-save one access change. Writes go out one at a time, each with
   * the version of the last answer, so a change made elsewhere since the
   * page read access is refused (409) instead of being overwritten. A
   * failure restores the last confirmed settings, drops the writes queued
   * behind it (they were built on the refused state) and calls their
   * `onError` so the view can drop local choices; a 409 also re-reads.
   */
  updateAccess(
    patch: AccessPatch,
    optimistic: AccessSettings,
    onError?: () => void,
    toast = 'toast.access'
  ): void {
    this.access = optimistic;
    this.accessQueue.push({ patch, onError, toast });
    this.drainAccess();
  }

  private drainAccess(): void {
    if (this.accessBusy) return;
    const write = this.accessQueue.shift();
    if (!write) return;
    this.accessBusy = true;
    const version = this.accessConfirmed?.version;
    const body: AccessPatch = version
      ? { ...write.patch, version }
      : write.patch;
    this.api.updateAccess(body).subscribe({
      next: a => {
        this.accessBusy = false;
        this.accessConfirmed = a;
        if (!this.accessQueue.length) {
          this.access = a;
          this.invalidateActivity();
          this.refreshOverview();
          this.toast(write.toast);
        }
        this.drainAccess();
      },
      error: e => {
        this.accessBusy = false;
        const dropped = [write, ...this.accessQueue];
        this.accessQueue = [];
        this.access = this.accessConfirmed;
        dropped.forEach(w => w.onError?.());
        if (errorStatus(e) === 409) {
          // Changed elsewhere (another admin, the CLI, a grant that ended):
          // the page re-reads, so say that rather than "reload".
          this.warn('toast.accessStale');
          this.loadAccess(true);
        } else {
          this.fail(e);
        }
      },
    });
  }

  private refreshOverview(): void {
    const epoch = this.modeEpoch;
    this.api.overview().subscribe({
      next: o => this.applyOverview(o, epoch),
      error: () => undefined,
    });
  }

  /** Baselines being tracked, for the grant limit they set (quiet). */
  trackedBaselines: string[] | null = null;

  loadTrackedBaselines(): void {
    this.api.baselines().subscribe({
      next: list =>
        (this.trackedBaselines = list.filter(b => b.adopted).map(b => b.id)),
      error: () => undefined,
    });
  }

  // ---------------------------------------------------------------- masks

  loadMasks(): void {
    this.failed.delete('masks');
    this.api.masks().subscribe({
      next: m => {
        this.masks = m;
        this.masksConfirmed = m;
      },
      error: () => {
        if (!this.masks) this.failed.add('masks');
      },
    });
  }

  private masksConfirmed: MaskSetting[] | null = null;

  setMask(cls: string, format: MaskFormat): void {
    if (!this.masks) return;
    const n = this.nextSeq('masks');
    this.masks = this.masks.map(m => (m.class === cls ? { ...m, format } : m));
    this.api.setMask(cls, format).subscribe({
      next: masks => {
        if (masks.length) this.masksConfirmed = masks;
        if (!this.isLatest('masks', n)) return;
        if (masks.length) this.masks = masks;
        this.invalidateActivity();
        // Column examples follow the class format.
        this.loadColumns().subscribe();
        this.toast('toast.mask');
      },
      error: e => {
        if (!this.isLatest('masks', n)) return;
        this.masks = this.masksConfirmed;
        this.fail(e);
      },
    });
  }

  // ---------------------------------------------------------------- rules

  loadRules(): void {
    this.failed.delete('rules');
    this.api.rules().subscribe({
      next: r => (this.rules = r),
      error: () => {
        if (!this.rules) this.failed.add('rules');
      },
    });
    if (!this.builtin) {
      this.api.builtInRules().subscribe({
        next: b => (this.builtin = b),
        error: e => {
          if (!this.failed.has('rules')) this.fail(e);
        },
      });
    }
  }

  /**
   * Save a custom rule. Returns the request so the dialog can stay open
   * (and keep what was typed) until the server accepts it; a refused rule
   * is the caller's to explain inline. Not being allowed to change
   * settings (403) is no fault of the rule: it gets the error toast, like
   * every other write.
   */
  addRule(
    rule: Pick<DetectionRule, 'match' | 'pattern' | 'class'>
  ): Observable<DetectionRule> {
    return this.api.addRule(rule).pipe(
      tap({
        next: ({ scanStarted, ...saved }) => {
          this.rulesEpoch++;
          // A re-read that landed first may already list it.
          const others = (this.rules ?? []).filter(r => r.id !== saved.id);
          this.rules = [...others, saved];
          this.invalidateActivity();
          if (scanStarted) {
            this.toast('toast.ruleAddedScanning');
            this.recheckAfterScan = true;
            this.followRuleScan();
          } else {
            this.toast(
              saved.match === 'value' ? 'toast.ruleWaits' : 'toast.ruleAdded',
              { columns: this.plural('columns', saved.matches) }
            );
            this.reloadAfterRule();
            this.loadRuleChanges();
          }
        },
        error: e => {
          if (errorStatus(e) === 403) this.fail(e);
        },
      })
    );
  }

  /**
   * A value rule applies at a scan, and the server started one: follow it
   * like a background scan (quietly unless it fails). Its finish re-reads
   * the rules, so their counts include it. A scan already being followed
   * takes the rule along.
   */
  private followRuleScan(): void {
    if (this.poll || !this.overview) return;
    if (!this.scanning) {
      this.overview = {
        ...this.overview,
        scan: { ...this.overview.scan, status: 'running', progress: 0 },
      };
    }
    this.startPolling(false);
  }

  /** Bumped by every rule add and delete, so an older re-read never lands. */
  private rulesEpoch = 0;
  /** Rules whose DELETE is on its way: a re-read served first lists them. */
  private deletingRules = new Set<number>();

  /** Re-read the rules quietly: a finished scan moves their counts. */
  private rereadRules(): void {
    if (!this.rules) return; // never opened: the tab loads fresh
    const epoch = this.rulesEpoch;
    this.api.rules(true).subscribe({
      next: r => {
        if (epoch !== this.rulesEpoch) return;
        this.rules = r.filter(x => !this.deletingRules.has(x.id));
      },
      error: () => undefined,
    });
  }

  /**
   * A value rule added while a scan ran is applied by the follow-up scan
   * the server starts as that one ends (ScanRunner), which a poll can miss
   * by milliseconds. So once the scan a rule waited for has finished, look
   * once more shortly after: a running scan is followed, a newer finish
   * re-reads the lists (and the rule counts).
   */
  private recheckAfterScan = false;
  private recheck?: Subscription;

  private recheckSoon(): void {
    this.recheck?.unsubscribe();
    this.recheck = timer(RECHECK_MS)
      .pipe(
        exhaustMap(() => {
          const epoch = this.modeEpoch;
          return this.api.overview(true).pipe(
            map(o => ({ o, epoch })),
            catchError(() => EMPTY)
          );
        })
      )
      .subscribe(({ o, epoch }) => this.onWatched(o, epoch));
  }

  /** What deleting `rule` leaves masked, from the loaded columns. */
  footprint(rule: DetectionRule): RuleFootprint {
    return ruleFootprint(rule, this.allColumns());
  }

  /**
   * Delete a rule. Its columns stay masked (automatic changes never clear
   * masking); `unmask` lists the ones to mark not sensitive with it. A
   * failure puts back only this rule, never the whole list.
   */
  deleteRule(rule: DetectionRule, unmask: MaskedColumn[] = []): void {
    const kept = this.footprint(rule).masked.length;
    this.rulesEpoch++;
    this.deletingRules.add(rule.id);
    this.rules = (this.rules ?? []).filter(r => r.id !== rule.id);
    this.api.deleteRule(rule.id).subscribe({
      next: () => {
        this.deletingRules.delete(rule.id);
        this.invalidateActivity();
        this.loadRuleChanges();
        if (!unmask.length) {
          this.toast(kept ? 'toast.ruleDeletedKept' : 'toast.ruleDeleted', {
            columns: this.plural('columns', kept),
          });
          this.reloadAfterRule();
          return;
        }
        from(unmask)
          .pipe(
            mergeMap(
              c =>
                this.api.decide(c.id, null).pipe(
                  tap(saved => this.patchColumn(c.service, c.id, saved)),
                  map((): unknown => null),
                  catchError(e => of(e ?? true))
                ),
              4
            ),
            toArray()
          )
          .subscribe(results => {
            const failures = results.filter(r => r !== null);
            const done = results.length - failures.length;
            const forbidden = failures.find(e => errorStatus(e) === 403);
            if (!failures.length) {
              const words = {
                columns: this.plural('columns', done),
              };
              if (this.canUndecide) {
                this.undoToast.open(
                  this.t('toast.ruleDeletedUnmasked', words),
                  this.t('maskAgain'),
                  () => this.restore(unmask, null)
                );
              } else {
                this.toast('toast.ruleDeletedUnmasked', words);
              }
            } else if (forbidden) {
              // Not allowed to mark columns not sensitive: the server says
              // why; the reload shows which columns stayed masked.
              this.fail(forbidden);
            } else {
              this.warn('toast.ruleUnmaskPartial', {
                done,
                total: results.length,
              });
            }
            this.reloadAfterRule();
          });
      },
      error: e => {
        this.deletingRules.delete(rule.id);
        if (!(this.rules ?? []).some(r => r.id === rule.id)) {
          this.rules = [...(this.rules ?? []), rule].sort(
            (a, b) => a.id - b.id
          );
        }
        this.fail(e);
      },
    });
  }

  /** Rules change verdicts and counts, so re-read them. */
  private reloadAfterRule(): void {
    const epoch = this.modeEpoch;
    forkJoin({
      overview: this.api.overview(),
      services: this.api.tables(),
    }).subscribe({
      next: ({ overview, services }) => {
        this.applyOverview(overview, epoch);
        this.setServices(services);
        this.loadColumns().subscribe();
      },
      error: () => undefined,
    });
  }

  // ------------------------------------------------------------- activity

  /** The kinds the Activity list shows ('' = every kind), null = never opened. */
  private activityKey: string | null = null;
  private activityKinds: ActivityKind[] | null = null;
  /** Pages already loaded per filter, so switching chips back is instant. */
  private activityCache = new Map<
    string,
    { events: ActivityEvent[]; hasMore: boolean }
  >();
  private activitySub?: Subscription;

  /**
   * Show activity of these kinds (all when null). The server filters and
   * pages, so a quiet kind is never hidden behind a busy one.
   */
  showActivity(kinds: ActivityKind[] | null): void {
    const key = kinds?.join(',') ?? '';
    if (key === this.activityKey && this.activity) return;
    this.activityKey = key;
    this.activityKinds = kinds;
    const cached = this.activityCache.get(key);
    this.activity = cached?.events ?? null;
    this.activityHasMore = cached?.hasMore ?? false;
    this.loadActivity();
  }

  /** Loads (or refreshes) the first page. The old list stays up meanwhile. */
  loadActivity(): void {
    if (this.activityKey === null) {
      this.activityKey = '';
      this.activityKinds = null;
    }
    const key = this.activityKey;
    this.failed.delete('activity');
    this.activitySub?.unsubscribe();
    this.activitySub = this.api
      .activity({
        kinds: this.activityKinds,
        limit: ACTIVITY_PAGE,
        ...(this.groupsActivity && { grouped: true }),
      })
      .subscribe({
        next: page => {
          // Older pages already loaded stay below the fresh first page.
          const cur = key === this.activityKey ? this.activity : null;
          const last = page.events[page.events.length - 1];
          const merged =
            cur && last && cur.length > page.events.length
              ? {
                  events: [
                    ...page.events,
                    ...cur.filter(e => oldest(e) < oldest(last)),
                  ],
                  hasMore: this.activityHasMore,
                }
              : page;
          this.activityCache.set(key, merged);
          if (key !== this.activityKey) return;
          this.activity = merged.events;
          this.activityHasMore = merged.hasMore;
        },
        error: e => {
          if (key !== this.activityKey) return;
          if (this.activity) this.fail(e);
          else this.failed.add('activity');
        },
      });
  }

  private undoing = false;

  /** The server knows what one press wrote, and takes it back as one. */
  get groupsActivity(): boolean {
    return !!this.overview?.features?.includes('activity_actions');
  }

  /** Takes a change back, unless something newer touched it. */
  undoActivity({ id }: ActivityEvent, reason = ''): void {
    if (this.undoing) return;
    this.undoing = true;
    this.realValues
      .undoLogged(this.api.undoActivity(id, this.groupsActivity, reason))
      .pipe(finalize(() => (this.undoing = false)))
      .subscribe({
        next: () => {
          if (this.lastChange) this.toast('activity.undoneNow');
          this.lastChange = null;
          this.refreshOverview();
          this.refreshTables();
        },
        error: e => {
          this.lastChange = null;
          if (errorStatus(e) === 409) this.warn('activity.changedSince');
          else this.fail(e);
          this.invalidateActivity();
        },
      });
  }

  /** What somebody changed last today and can still take back: whoever left
   *  the page and comes back finds the Undo again. */
  lastChange: ActivityEvent | null = null;

  loadLastChange(): void {
    this.api
      .activity(
        {
          kinds: ['access', 'decision'],
          limit: LAST_CHANGES,
          ...(this.groupsActivity && { grouped: true }),
        },
        true
      )
      .subscribe({
        next: ({ events }) => {
          const today = new Date().toDateString();
          this.lastChange =
            events.find(
              e =>
                !e.undoes &&
                !e.undone &&
                !!e.undo?.possible &&
                (!e.undo.needsSuperAdmin || !!this.overview?.you.canGrant) &&
                new Date(e.at).toDateString() === today
            ) ?? null;
        },
        error: () => undefined,
      });
  }

  /** Append the next older page. */
  loadOlderActivity(): void {
    const list = this.activity;
    const key = this.activityKey;
    if (!list?.length || key === null || this.activityLoadingOlder) return;
    this.activityLoadingOlder = true;
    this.api
      .activity({
        kinds: this.activityKinds,
        limit: ACTIVITY_PAGE,
        ...(this.groupsActivity && { grouped: true }),
        before: oldest(list[list.length - 1]),
      })
      .pipe(finalize(() => (this.activityLoadingOlder = false)))
      .subscribe({
        next: page => {
          if (key !== this.activityKey) return;
          const seen = new Set(list.map(e => e.id));
          this.activity = [
            ...list,
            ...page.events.filter(e => !seen.has(e.id)),
          ];
          this.activityHasMore = page.hasMore;
          this.activityCache.set(key, {
            events: this.activity,
            hasMore: page.hasMore,
          });
        },
        error: e => this.fail(e),
      });
  }

  /**
   * Something happened that Activity would list. If the list was opened,
   * refresh the current filter in place (other filters reload when picked);
   * otherwise the tab loads fresh when opened.
   */
  invalidateActivity(): void {
    // The change made here has an Undo of its own, beside what it changed.
    this.lastChange = null;
    if (this.activityKey === null) return;
    this.activityCache.clear();
    this.loadActivity();
  }

  // ---------------------------------------------------------- navigation

  /** Steer the Columns tab (header counts, a rule's Matches, a link). */
  showColumns(
    filter: ColumnFilter | null,
    idFilter: IdFilter | null = null,
    service: string | null = null
  ): void {
    this.filter = filter;
    this.idFilter = idFilter;
    this.focusService = service;
    // The list opens on these once it is there.
    if (!this.loading) this.viewReset$.next();
  }

  /** Exactly the columns that somebody was sent to, with their rows open. */
  showExactly(ids: string[]): void {
    const names = ids.map(id => id.slice(id.lastIndexOf('.') + 1));
    const label = firstNames([...new Set(names)]);
    this.showColumns(null, { label, ids: new Set(ids), opened: true });
  }

  /**
   * Exactly the columns that a state speaks of: `real`, known to be personal
   * and stored values go out, for as long as that is so; `check`, nobody has
   * decided and stored values go out. Those stay listed while they are
   * decided one by one. `caller` is "key:4"; without it, of everybody but the
   * administrators.
   */
  showState(
    state: 'real' | 'check',
    { service, caller, table }: StateTarget = {}
  ): void {
    this.stateSub?.unsubscribe();
    this.stateShown = { state, service, caller, table };
    let shown: IdFilter | null = null;
    this.stateSub = this.realValues.live$.subscribe(values => {
      // Somebody chose other columns meanwhile, or decides about these.
      if (shown && (this.idFilter !== shown || state === 'check')) {
        this.stateSub?.unsubscribe();
        return;
      }
      if (!values) return;
      const one = values.callers.find(
        c => !!caller && `${c.kind}:${c.id}` === caller
      );
      const at = service ?? undefined;
      const found = one ? stateOf(one, at) : stateOfAll(values, at);
      const ids = new Set(
        found[state].filter(c => !table || c.table === table).map(columnId)
      );
      if (
        shown &&
        ids.size === shown.ids.size &&
        [...ids].every(id => shown?.ids.has(id))
      )
        return;
      const words =
        state === 'real'
          ? this.transloco.translate('valuesState.real')
          : this.t('filters.review');
      shown = ids.size
        ? {
            label: [one?.name, words].filter(Boolean).join(': '),
            ids,
            unmasked: state === 'real',
          }
        : null;
      this.showColumns(
        shown ? null : state === 'real' ? 'masked' : 'review',
        shown,
        service
      );
      if (!shown) this.stateSub?.unsubscribe();
    });
  }
  private stateSub?: Subscription;
  /** What `showState` was asked for last. */
  stateShown: ({ state: 'real' | 'check' } & StateTarget) | null = null;

  // -------------------------------------------------------------- helpers

  toast(key: string, params?: Record<string, unknown>): void {
    this.snackbar.openSnackBar(this.t(key, params), 'success');
  }

  warn(key: string, params?: Record<string, unknown>): void {
    this.snackbar.openSnackBar(this.t(key, params), 'warning');
  }

  fail(e: unknown): void {
    this.snackbar.openError(isAppError(e) ? e : normalizeError(e));
  }

  ngOnDestroy(): void {
    this.costQuestion?.unsubscribe();
    this.poll?.unsubscribe();
    this.recheck?.unsubscribe();
    this.stopWatching();
    this.activitySub?.unsubscribe();
    this.valuesSub?.unsubscribe();
    this.stateSub?.unsubscribe();
    this.undoToast.close();
  }
}
