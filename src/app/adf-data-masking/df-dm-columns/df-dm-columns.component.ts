import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DoCheck,
  ElementRef,
  Injector,
  OnDestroy,
  OnInit,
  QueryList,
  ViewChild,
  ViewChildren,
  inject,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe } from '@ngneat/transloco';
import { Observable, Subscription, filter, switchMap } from 'rxjs';
import { DfEmptyStateComponent } from 'src/app/shared/components/df-empty-state/df-empty-state.component';
import { ROUTES } from 'src/app/shared/types/routes';
import { saveRawAsFile } from 'src/app/shared/utilities/file';
import { DfClassPickerComponent } from '../df-class-picker/df-class-picker.component';
import { DfEvidenceLedgerComponent } from '../df-evidence-ledger/df-evidence-ledger.component';
import { DfMaskedValueComponent } from '../df-masked-value/df-masked-value.component';
import { ColumnFilter, DataMaskingStore } from '../data-masking.store';
import { CLASSES, MaskFormat } from '../data-masking.catalog';
import {
  ColumnGroup,
  decidedKey,
  groupOf,
  HEALTH,
  healthTables,
  isLikely,
  kindFor,
  openBecause,
  reasonMissing,
  restWords,
  twinOf,
  toCheckAmong,
  uncheckedWhy,
  undecided,
} from '../column-state';
import {
  ColumnFormat,
  CoverageService,
  MaskedColumn,
  ServiceTables,
} from '../data-masking.types';
import { relTime } from '../dm-time';
import { DfCompareLinkService } from '../compare-link.service';
import { columnsCsv } from './columns-csv';
import { DfRealValuesService } from 'src/app/shared/access/df-real-values.service';
import { jsonText } from '../mask-format';
import {
  DfForEverybodyService,
  type Decided as DecidedColumn,
} from 'src/app/shared/access/df-for-everybody.service';
import { rulesDoor } from 'src/app/shared/shell/doors';
import { DfRehearsalSinceComponent } from 'src/app/shared/rehearsal/df-rehearsal-since.component';
import type { Watched } from 'src/app/shared/rehearsal/rehearsal.types';
import { chosenWords } from 'src/app/shared/rehearsal/record-rows';
import { DfValuesDialog } from 'src/app/shared/access/df-values-dialog';
import type { ValuesDialogData } from 'src/app/shared/access/df-values-dialog.component';
import { firstNames } from 'src/app/shared/access/sharing';
import { DfDecisionsService } from 'src/app/shared/decisions/df-decisions.service';
import { isOpened, realOf } from 'src/app/shared/decisions/decisions.logic';
import {
  Previous,
  RealValues,
  ValuesCaller,
  ValuesChanged,
  columnId,
  inRow,
} from 'src/app/shared/access/real-values';
import { normalizeError } from 'src/app/shared/utilities/app-error';

/** `masked`: personal for sure or probably. `review`: reaches somebody and
 *  waits for a decision. `later`: waits too, and nobody gets it yet. */
type Shown = ColumnGroup | 'later' | 'all';
const FILTERS: Shown[] = ['masked', 'review', 'later', 'none', 'clear', 'all'];
/** Links name what is open more closely than the list groups it. */
const GROUP: Record<ColumnFilter, Shown> = {
  review: 'review',
  suggested: 'review',
  notChecked: 'later',
  unchecked: 'none',
  masked: 'masked',
  clear: 'clear',
  all: 'all',
};
const FILE = 'personal-data.csv';
/** Rows drawn at once; the rest on request. */
export const PAGE_ROWS = 100;
const SEARCH_DEBOUNCE_MS = 150;

/** As many tables a sentence names before it only counts them. */
const SAME_NAMED = 12;

/** What those who may read a column get of it now. */
interface Now {
  key:
    | 'real'
    | 'realAdmins'
    | 'realAll'
    | 'masked'
    | 'maskedNow'
    | 'none'
    | 'open';
  /** Who gets it as it is stored: apps first, then administrators. */
  who: string[];
  names: string;
  total: number;
  /** Those of them that are no administrators. */
  apps: number;
}

const NOBODY: Now = { key: 'none', who: [], names: '', total: 0, apps: 0 };
/** Nobody has decided, so nothing masks it. */
const OPEN: Now = { ...NOBODY, key: 'open' };
/** Somebody said it is not personal, so nothing masks it. */
const ALL: Now = { ...NOBODY, key: 'realAll' };
/** So many names fit into a cell. */
const MOST_READERS = 2;

/** The strictest kinds first, and what has no kind before them. */
const strictness = ({ class: cls }: MaskedColumn): number =>
  CLASSES.findIndex(({ id }) => id === cls);

/** What the scan found first, then what something hints at, then keys and
 *  columns without values. */
const urgency = (c: MaskedColumn): number =>
  c.verdict === 'review' ? 0 : c.suggestions?.length ? 1 : 2;

function nowByColumn({
  callers,
  newKeys,
  newKeysColumns = [],
}: RealValues): Map<string, Now> {
  const by = new Map<string, Now>();
  const later = new Map(newKeysColumns.map(c => [columnId(c), c.values]));
  const admins = ['admins', 'agent_as_admin'];
  // Where administrators get it, an AI signed in as one goes without saying.
  const [admin, ai] = admins.map(
    kind => callers.find(c => c.kind === kind)?.name ?? ''
  );
  const ordered = [...callers].sort(
    (a, b) => admins.indexOf(a.kind) - admins.indexOf(b.kind)
  );
  const listed = new Set(
    callers.flatMap(({ reads }) =>
      reads.flatMap(({ service, table, columns }) =>
        columns.map(({ name: column }) => columnId({ service, table, column }))
      )
    )
  );
  for (const { kind, active, name: who, reads, waiting = [] } of ordered) {
    if (!active) continue;
    // One that nobody decided about is listed only where it is held; whoever
    // else reads it gets it as it is stored.
    const own = new Set(
      reads.flatMap(({ service, table, columns }) =>
        columns.map(({ name: column }) => columnId({ service, table, column }))
      )
    );
    const open = waiting
      .filter(c => listed.has(columnId(c)) && !own.has(columnId(c)))
      .map(({ service, table, column }) => ({
        service,
        table,
        columns: [{ name: column, gets: 'real' }],
      }));
    for (const { service, table, columns } of [...reads, ...open]) {
      for (const { name, gets } of columns) {
        if (gets === 'refused') continue;
        const id = columnId({ service, table, column: name });
        const now = by.get(id) ?? NOBODY;
        const real = gets === 'real' ? [...now.who, who] : now.who;
        const total = now.total + 1;
        const forAdmins = real.every(one => one === admin || one === ai);
        by.set(id, {
          key: real.length
            ? real.length === total && total > MOST_READERS
              ? 'realAll'
              : forAdmins && now.apps + +!admins.includes(kind)
                ? 'realAdmins'
                : 'real'
            : // The next key would get it as it is.
              (later.get(id) ?? newKeys) === 'real'
              ? 'maskedNow'
              : 'masked',
          who: real,
          names: firstNames(
            real.includes(admin) ? real.filter(one => one !== ai) : real,
            MOST_READERS
          ),
          total,
          apps: now.apps + +!admins.includes(kind),
        });
      }
    }
  }
  return by;
}

/** Columns that the same answer fits, once one of them was decided. */
interface Together {
  /** The column that was decided. */
  id: string;
  /** Text key of the sentence. */
  why: 'same' | 'linked' | 'dates';
  others: MaskedColumn[];
  decided: Decided;
}

/** What a decision was: a kind (null: not personal), or a format. */
type Decided =
  | { cls: string | null; was: string | null }
  | { format: MaskFormat };

/** What each filter lists; the number on it is the length of that list. Every
 *  column is in exactly one of them, so they add up to `all`. */
function listsOf(
  columns: MaskedColumn[],
  values: RealValues | null | undefined
): Record<Shown, MaskedColumn[]> {
  const { now, later } = toCheckAmong(columns, values);
  const of = (group: ColumnGroup) => columns.filter(c => groupOf(c) === group);
  return {
    masked: of('masked'),
    review: now,
    later,
    none: of('none'),
    clear: of('clear'),
    all: columns,
  };
}

/** A search shorter than this finds names only: "id" is part of many words. */
const KIND_FROM = 3;

/**
 * What is personal: one list of columns over all databases. Change detection
 * is OnPush: ngDoCheck compares the store state the view reads (references
 * and counters) and marks the view only when one moved. The grid is one tab
 * stop (roving tabindex): arrows move inside, Tab moves on.
 */
@Component({
  selector: 'df-dm-columns',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    NgIf,
    NgFor,
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatIconModule,
    MatMenuModule,
    MatSelectModule,
    TranslocoPipe,
    DfEmptyStateComponent,
    DfClassPickerComponent,
    DfEvidenceLedgerComponent,
    DfMaskedValueComponent,
    DfRehearsalSinceComponent,
  ],
  templateUrl: './df-dm-columns.component.html',
  styleUrls: ['./df-dm-columns.component.scss'],
})
export class DfDmColumnsComponent implements OnInit, DoCheck, OnDestroy {
  readonly store = inject(DataMaskingStore);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);
  /** Where one caller can get something else than the others. */
  readonly rules = rulesDoor();
  private live = inject(LiveAnnouncer);
  private realValues = inject(DfRealValuesService);
  private valuesDialog = inject(DfValuesDialog);
  private injector = inject(Injector);
  private decisions = inject(DfDecisionsService);

  @ViewChildren('rowEl') rowEls!: QueryList<ElementRef<HTMLElement>>;
  @ViewChild('toolbar') toolbar?: ElementRef<HTMLElement>;
  @ViewChild('reasonEl') reasonEl?: ElementRef<HTMLInputElement>;

  filter: Shown = 'review';
  search = '';
  /** One database, by name; null: all of them. */
  service: string | null = null;

  /** Column ids listed; a decision never removes one. */
  private visible: string[] = [];
  rows: MaskedColumn[] = [];
  shownRows: MaskedColumn[] = [];
  /** How many of `rows` are drawn. */
  shown = PAGE_ROWS;
  expanded = new Set<string>();
  together: Together | null = null;
  /** The column whose reason is being asked for or changed. */
  asking: string | null = null;
  reason = '';
  reasonSaving = false;
  /** Columns to decide together; they may lie in several tables. */
  picked = new Set<string>();
  /** The filter a search set aside; it comes back when the search ends, unless
   *  a link brought it. */
  private beforeSearch: Shown | null = null;
  private fromLink = false;
  /** Matches of the search that a filter keeps out of the list. */
  hidden = 0;
  /** The grid row that holds the grid's one tab stop. */
  activeRow = 0;
  /** Listed are databases; a wide name of one never hides a table. */
  labels = new Map<string, string>();

  private lastVersion = -1;
  /** The version of the columns this list was made from. */
  private listedAt = -1;
  private lastValues: RealValues | null | undefined;
  private lastStructure = -1;
  private seen: unknown[] = [];
  private sub?: Subscription;
  private searchTimer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.sub = this.store.viewReset$.subscribe(() => {
      this.reset();
      this.cdr.markForCheck();
    });
    if (!this.store.loading) this.reset();
  }

  ngDoCheck(): void {
    const s = this.store;
    if (s.structure !== this.lastStructure) {
      if (!s.loading) this.list(false);
    } else if (s.version !== this.lastVersion) {
      this.lastVersion = s.version;
      this.refreshRows();
    }
    if (s.values !== this.lastValues) {
      // Who gets what decides what is to check. Only once a column of this
      // list was decided does no row move under the hand, and the numbers
      // alone follow.
      if ((!this.lastValues || s.version === this.listedAt) && !s.loading) {
        // The filter is chosen once.
        if (this.lastValues) this.moves = false;
        this.list(false);
      } else this.recount();
      this.lastValues = s.values;
    }
    const now = [
      s.version,
      s.structure,
      s.services,
      s.overview,
      s.idFilter,
      s.settling,
      s.loading,
      s.columnsPending.size,
      s.columnsFailed.size,
      s.tableCounts,
      s.values,
      this.rows,
      this.shownRows,
      this.filter,
      this.service,
      this.activeRow,
      this.search,
      this.together,
      this.asking,
      this.reasonSaving,
      this.picked,
      this.decisions.decided(),
    ];
    if (now.some((v, i) => v !== this.seen[i])) {
      this.seen = now;
      this.cdr.markForCheck();
    }
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    clearTimeout(this.searchTimer);
  }

  // ----------------------------------------------------------- view state

  /** What a link asked for, or the first filter that lists something. */
  reset(): void {
    const { filter, idFilter, focusService } = this.store;
    this.store.filter = null;
    this.store.focusService = null;
    this.beforeSearch = null;
    this.fromLink = !!(filter || idFilter);
    const known = [...this.store.services, ...this.store.uncovered];
    if (
      idFilter ||
      (this.scoped && !this.store.scope) ||
      known.some(s => s.service === focusService)
    ) {
      this.service = focusService;
    }
    this.scoped = !!this.store.scope;
    this.moves = !idFilter;
    if (idFilter) {
      this.filter = 'all';
      if (idFilter.opened) this.expanded = new Set(idFilter.ids);
    } else if (filter) {
      this.filter = GROUP[filter];
    } else if (this.q) {
      this.filter = 'all';
    } else {
      this.filter = this.opening();
    }
    this.list();
  }

  /** Nobody pressed a filter yet, so an empty one gives way. */
  private moves = false;

  /** Known only once the columns and who gets them are there: nothing is left
   *  under "To check", or only in the other half of it. */
  private giveWay(lists: Record<Shown, MaskedColumn[]>): void {
    const { store, filter } = this;
    if (
      !this.moves ||
      this.q ||
      !lists.all.length ||
      store.columnsPending.size ||
      !store.values ||
      lists[filter].length
    ) {
      return;
    }
    const other = { review: 'later', later: 'review' }[filter as 'review'] as
      | Shown
      | undefined;
    if (!other) return;
    const next = this.fromLink ? other : lists.masked.length ? 'masked' : other;
    if (lists[next].length) this.filter = next;
  }

  /** The list shows one API, because a link asked for it. */
  private scoped = false;

  private opening(): Shown {
    const { counts, services } = this.store;
    const tables = services
      .filter(s => s.service === this.service)
      .flatMap(s => s.tables);
    const has = (v: 'review' | 'masked') =>
      this.service ? tables.some(t => t.columns[v] > 0) : counts[v] > 0;
    if (has('review')) return 'review';
    return has('masked') || !this.service ? 'masked' : 'all';
  }

  setFilter(f: Shown, show = false): void {
    this.moves = false;
    this.beforeSearch = null;
    this.fromLink = false;
    this.filter = f;
    this.list();
    if (show) this.toolbar?.nativeElement.scrollIntoView?.({ block: 'start' });
  }

  setService(service: string | null): void {
    // What goes out as it is was asked for one API: now for this one.
    const again = !!this.store.idFilter?.unmasked && !!this.service;
    this.service = service;
    if (service !== this.store.scope) this.store.scope = null;
    if (again) this.store.showState('real', { service });
    else this.list();
  }

  /** Typing: list again once the keystrokes pause. */
  searchChanged(): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.onSearch();
      this.cdr.markForCheck();
    }, SEARCH_DEBOUNCE_MS);
  }

  /** What the list was last searched for. */
  private searched = '';

  onSearch(): void {
    clearTimeout(this.searchTimer);
    // A search looks everywhere; a filter picked after it narrows it.
    if (this.q && this.q !== this.searched) {
      if (!this.searched && this.filter !== 'all') {
        this.beforeSearch = this.fromLink ? null : this.filter;
        this.filter = 'all';
      }
    } else if (!this.q && this.beforeSearch) {
      this.filter = this.beforeSearch;
      this.beforeSearch = null;
    }
    this.searched = this.q;
    this.list();
  }

  clearSearch(): void {
    this.search = '';
    this.onSearch();
  }

  /** Everything the search finds, whatever kept some of it out. */
  showHidden(): void {
    this.store.idFilter = null;
    this.service = null;
    this.setFilter('all');
  }

  clearIdFilter(): void {
    this.store.idFilter = null;
    this.list();
  }

  private get q(): string {
    return this.search.trim().toLowerCase();
  }

  /** List anew. `opened`: from the first row on. */
  private list(opened = true): void {
    this.lastStructure = this.store.structure;
    this.lastVersion = this.listedAt = this.store.version;
    this.labels = new Map(this.store.services.map(s => [s.service, s.label]));
    const { ids, unmasked } = this.store.idFilter ?? {};
    const all = this.store.allColumns();
    const lists = listsOf(
      all.filter(
        c =>
          (!ids || ids.has(c.id)) &&
          (!unmasked || c.verdict !== 'clear') &&
          this.inScope(c)
      ),
      this.store.values
    );
    this.giveWay(lists);
    const listed = [...lists[this.filter]];
    if (ids || this.filter === 'masked') {
      // A link can name likely ones too: the sure ones first.
      listed.sort(
        (a, b) => +isLikely(a) - +isLikely(b) || strictness(a) - strictness(b)
      );
    } else if (this.filter === 'review' || this.filter === 'later') {
      listed.sort((a, b) => urgency(a) - urgency(b));
    }
    this.visible = listed.map(c => c.id);
    this.hidden = this.q
      ? all.filter(c => this.matches(c)).length - listed.length
      : 0;
    if (opened) {
      this.shown = PAGE_ROWS;
      this.activeRow = 0;
      this.decided = null;
      if (!this.picked.size) this.askReason(null);
    }
    this.refreshRows();
  }

  /** Of the database and the search. */
  private inScope(c: MaskedColumn): boolean {
    return (!this.service || c.service === this.service) && this.matches(c);
  }

  /** By name, or by what is in it in everyday words. */
  private matches(c: MaskedColumn): boolean {
    const { q } = this;
    return (
      !q ||
      [c.column, c.table, c.service, this.labels.get(c.service) ?? ''].some(
        name => name.toLowerCase().includes(q)
      ) ||
      (q.length >= KIND_FROM && this.kindWords(c).includes(` ${q}`))
    );
  }

  private words = new Map<string, string>();

  /** " social security number ssn national id": how people call its kind. */
  private kindWords(c: MaskedColumn): string {
    const kind = isLikely(c) ? kindFor(c) : c.verdict !== 'clear' && c.class;
    if (!kind) return '';
    let words = this.words.get(kind);
    if (words === undefined) {
      const key = `kindWords.${kind}`;
      const said = this.store.t(key);
      words =
        ` ${this.store.t(`classes.${kind}`)} ${said.endsWith(key) ? '' : said}`.toLowerCase();
      this.words.set(kind, words);
    }
    return words;
  }

  private refreshRows(): void {
    const byId = new Map(this.store.allColumns().map(c => [c.id, c]));
    this.rows = this.visible
      .map(id => byId.get(id))
      .filter((c): c is MaskedColumn => !!c);
    this.shownRows = this.rows.slice(0, this.shown);
    if (this.activeRow >= this.rows.length) this.activeRow = 0;
    // An offer or a question ends when its column is decided differently.
    this.offer(byId);
    const asked = this.asking && byId.get(this.asking);
    if (asked && (asked.source !== 'admin' || asked.verdict !== 'clear')) {
      this.askReason(null);
    }
    this.recount();
  }

  more(): void {
    this.shown += PAGE_ROWS;
    this.shownRows = this.rows.slice(0, this.shown);
  }

  // -------------------------------------------------------------- derived

  get scanProgress(): number {
    return this.store.scanProgress ?? 0;
  }

  /** Scan button / first-run label: with a percentage once the server has one. */
  get scanningLabel(): string {
    const p = this.store.scanProgress;
    return p === null
      ? this.store.t('columns.scanningNoProgress')
      : this.store.t('columns.scanning', { progress: p });
  }

  scan(service?: string): void {
    if (!this.store.scanning) this.store.scan(service);
  }

  /**
   * The server lists no SQL database it could scan (a brand-new instance):
   * the first step is adding one, not scanning.
   */
  get noDatabases(): boolean {
    const c = this.store.overview?.coverage;
    return !!c && c.covered.length === 0 && !this.store.services.length;
  }

  /** The last (first) scan could not read these databases. */
  get firstScanFailures(): string {
    const scan = this.store.overview?.scan;
    if (scan?.lastStatus !== 'failed' || !scan.failed?.length) return '';
    return this.store.nameList(scan.failed.map(f => f.label || f.service));
  }

  addDatabase(): void {
    this.router.navigate([
      '/',
      ROUTES.API_CONNECTIONS,
      ROUTES.API_TYPES,
      ROUTES.DATABASE,
      ROUTES.CREATE,
    ]);
  }

  // ------------------------------------------------------------------- now

  valuesDone: Previous | null = null;
  valuesWatched: Watched | null = null;
  /** The value exactly as a program gets it. */
  readonly jsonOf = jsonText;
  valuesWrong = '';
  private nowMemo: { of?: RealValues | null; by: Map<string, Now> } = {
    by: new Map(),
  };

  /** How many of those who may read a personal column get it as it is. */
  nowOf(c: MaskedColumn): Now | null {
    const { values } = this.store;
    const open = groupOf(c) === 'review';
    if ((c.verdict === 'clear' && !open) || !values?.byCaller) return null;
    if (this.nowMemo.of !== values) {
      this.nowMemo = { of: values, by: nowByColumn(values) };
    }
    return (
      this.nowMemo.by.get(c.id) ??
      (c.verdict !== 'clear' ? NOBODY : c.source === 'admin' ? ALL : OPEN)
    );
  }

  /** One column, for everybody who reads it or for some of them. */
  setForAll(c: MaskedColumn, to?: 'masked'): void {
    const { service, table, column } = c;
    const note = this.kinBefore(c);
    this.ask(
      {
        column: { service, table, column },
        ...(to && { to }),
        ...(note && { note }),
      },
      c
    );
  }

  /** Its own step: the keys that are made from now on, for this column where
   *  the server can do that, or for all of them. */
  maskNewKeys(): void {
    const { maskedLast: c } = this;
    if (c && this.store.values?.columnNewKeys) {
      const { service, table, column } = c;
      this.send(
        this.realValues.set([], {
          newKeysColumns: [{ service, table, column, values: 'masked' }],
        }),
        true
      );
      return;
    }
    this.ask({ defaults: 'newKeys', to: 'masked' });
  }

  private ask(asked: ValuesDialogData, about: MaskedColumn | null = null) {
    this.send(
      this.valuesDialog.open(asked).pipe(
        filter(Boolean),
        switchMap(({ changes = [], ...more }) => {
          const masked = more.column?.values === 'masked';
          this.maskedLast = masked ? about : null;
          return this.realValues.set(changes, more);
        })
      ),
      true
    );
  }

  undoValues(): void {
    if (this.valuesDone) {
      this.send(this.realValues.takeBack(this.valuesDone), false);
    }
  }

  /** The column that was just masked for everybody. */
  private maskedLast: MaskedColumn | null = null;
  /** The last change was taken back. */
  valuesUndone = false;

  /** Keys that are made later would still get it as it is stored. */
  get offersNewKeys(): boolean {
    const { maskedLast } = this;
    const { values } = this.store;
    return (
      !!this.valuesDone &&
      !!maskedLast &&
      !!values?.canSet &&
      values.newKeys === 'real' &&
      !values.newKeysColumns?.some(
        c => columnId(c) === maskedLast.id && c.values === 'masked'
      )
    );
  }

  /** Columns with another kind of number that can be the same one, with what
   *  is said of it: the tax number of a person can be the social security
   *  number. */
  private kinOf(c: MaskedColumn): { columns: MaskedColumn[]; note: string } {
    const group =
      c.verdict === 'masked' && c.class
        ? this.store.overview?.classGroups?.find(({ classes }) =>
            classes.includes(c.class ?? '')
          )
        : null;
    return {
      columns: group
        ? this.store
            .allColumns()
            .filter(
              other =>
                other.verdict === 'masked' &&
                other.class !== c.class &&
                group.classes.includes(other.class ?? '')
            )
        : [],
      note: group?.note ?? '',
    };
  }

  /** Its number goes out as stored while the other one is covered: stays with
   *  the row until somebody covers it too, or says that it is meant. */
  kinHint(c: MaskedColumn): string {
    const { columns, note } = this.kinOf(c);
    if (!columns.length || !this.readersNotMeant(c).length) return '';
    const covered = columns.find(
      other => !this.readersReal(other).length && this.isCovered(other)
    );
    return covered
      ? this.store.t('columns.kin', {
          note,
          column: `${covered.table}.${covered.column}`,
        })
      : '';
  }

  /** The same before a mask is saved: who still gets the other number. */
  private kinBefore(c: MaskedColumn): string {
    const { columns, note } = this.kinOf(c);
    const other = columns.find(one => this.readersReal(one).length);
    return other
      ? this.store.t('columns.kinStays', {
          note,
          column: `${other.table}.${other.column}`,
          names: this.namesOf(this.readersReal(other)),
        })
      : '';
  }

  private isCovered = (c: MaskedColumn): boolean =>
    ['masked', 'maskedNow', 'realAdmins'].includes(this.nowOf(c)?.key ?? '');

  // --------------------------------------------------------- on purpose

  /** Keys, people and agents that get it as it is stored and of whom nobody
   *  said that they should. */
  meantFor(c: MaskedColumn): ValuesCaller[] {
    return this.store.idFilter?.unmasked ? this.readersNotMeant(c) : [];
  }

  private readersReal = (c: MaskedColumn): ValuesCaller[] =>
    (this.store.values?.callers ?? []).filter(
      caller =>
        caller.active &&
        !['admins', 'agent_as_admin'].includes(caller.kind) &&
        realOf(caller).includes(c.id)
    );

  private readersNotMeant = (c: MaskedColumn): ValuesCaller[] =>
    this.readersReal(c).filter(
      caller => !isOpened(this.decisions.decided(), caller, c.id)
    );

  namesOf = (callers: ValuesCaller[]): string =>
    inRow(callers.map(({ name }) => name));

  /** It stays as it is, and nobody is asked again. */
  onPurpose(c: MaskedColumn): void {
    this.readersNotMeant(c).forEach(caller =>
      this.decisions.noteOpened(caller, [c.id])
    );
  }

  private send(change: Observable<ValuesChanged>, offerUndo: boolean): void {
    change.subscribe({
      next: ({ previous, watched }) => {
        this.valuesWrong = '';
        this.valuesDone = offerUndo ? previous : null;
        this.valuesUndone = !offerUndo;
        this.valuesWatched = watched ?? null;
        this.cdr.markForCheck();
      },
      error: error => {
        this.valuesWrong = normalizeError(error).message;
        this.valuesUndone = false;
        this.cdr.markForCheck();
      },
    });
  }

  /** Who gets what of the table of a column, on the page of its API. */
  compare({ service, table, column }: MaskedColumn): void {
    this.injector.get(DfCompareLinkService).open(service, table, column);
  }

  /** Asked for by name are columns, not databases. */
  private inService = (s: { service: string }) =>
    !this.store.idFilter && (!this.service || s.service === this.service);

  /** Never scanned: shown with a Scan action. */
  get pendingServices(): ServiceTables[] {
    return this.store.unscannedServices.filter(this.inService);
  }

  /** The last scan could not read them: shown with Retry. */
  get failedServices(): ServiceTables[] {
    return this.store.failedServices.filter(this.inService);
  }

  /** Databases that cannot be masked. */
  get uncovered(): CoverageService[] {
    return this.store.uncovered.filter(this.inService);
  }

  /** What was asked for has no list, for a reason that is said above it. */
  get explained(): boolean {
    return (
      !!this.service &&
      this.pendingServices.length +
        this.failedServices.length +
        this.uncovered.length >
        0
    );
  }

  /** A group shows while it has columns (or the filter is open). */
  filters: Shown[] = FILTERS;
  private counted: Record<Shown, number> = {
    masked: 0,
    review: 0,
    later: 0,
    none: 0,
    clear: 0,
    all: 0,
  };

  /** Each filter counts what it would list. */
  private recount(): void {
    const lists = listsOf(
      this.store.allColumns().filter(c => this.inScope(c)),
      this.store.values
    );
    for (const f of FILTERS) this.counted[f] = lists[f].length;
    this.filters = FILTERS.filter(
      f => f === 'masked' || this.counted[f] > 0 || this.filter === f
    );
  }

  /** What is to check goes by who gets what: no number before that is read. */
  counts(f: Shown): boolean {
    return this.store.values !== undefined || (f !== 'review' && f !== 'later');
  }

  count(f: Shown): number {
    return this.counted[f];
  }

  readonly reasonMissing = reasonMissing;
  readonly isLikely = isLikely;

  /** The words of its group, where no kind stands for it. */
  openState(c: MaskedColumn): 'review' | 'none' | null {
    const group = groupOf(c);
    if (group === 'none') return 'none';
    return group === 'review' && c.verdict === 'clear' ? 'review' : null;
  }

  /** What the scan went by, unless the kind in the same row says it. */
  otherReason({ source, verdict, class: kind, why }: MaskedColumn): string {
    return source !== 'admin' && verdict === 'masked' && why?.code !== kind
      ? (why?.text ?? '')
      : '';
  }

  /** Why a person has to decide: what hints at it, or why nobody can tell. */
  reasonsFor(c: MaskedColumn): string[] {
    return openBecause(c).map(
      ({ text, key, params }) => text ?? this.store.t(`${key}`, params)
    );
  }

  /** Its form was chosen for this column alone, and counts for every key. */
  chosenForm(c: MaskedColumn): string {
    if (c.formatFrom !== 'column') return '';
    const { key, params } = chosenWords({
      by: c.formatBy ?? null,
      at: c.formatAt ?? null,
    });
    return this.store.t(`columns.${key}`, params);
  }

  /** Names of these databases, for a sentence. */
  named(services: Set<string>): string {
    return this.store.nameList(
      [...services].map(id => this.labels.get(id) ?? id)
    );
  }

  /** The queue is empty; what nobody checked is still open. */
  get reviewedWords(): string {
    if (this.counted.later) {
      return this.store.t('empty.nothingNow', { n: this.counted.later });
    }
    return (
      this.store.t('columns.allReviewed') +
      restWords(
        this.store.t.bind(this.store),
        this.store.unchecked,
        this.store.notChecked
      )
    );
  }

  /** The numbers in a free text are covered, the names are not found. */
  namesStay = ({ verdict, class: kind, format }: MaskedColumn): boolean =>
    verdict === 'masked' && kind === 'free_text_pii' && format === 'span';

  /** What was decided, by whom, and that no reason was given. */
  decidedTip(c: MaskedColumn): string {
    const when = relTime(c.decidedAt);
    const by = this.store.t(decidedKey(c), { name: c.decidedBy, when });
    return c.reason
      ? `${by}. ${c.reason}`
      : c.verdict === 'clear'
        ? this.store.t('decided.without', { text: by })
        : by;
  }

  // -------------------------------------------------------------- actions

  /**
   * Decide a column. From a row button, focus moves to the row first: the
   * button disappears with the decision, and keyboard review (j/k/m/n)
   * continues from the row.
   */
  decide(c: MaskedColumn, cls: string | null, row?: HTMLElement): void {
    if (row) {
      const i = this.rows.findIndex(r => r.id === c.id);
      if (i >= 0) this.activeRow = i;
      row.focus();
    }
    this.forEverybody([{ ...c, class: cls }], () => {
      this.decided = { id: c.id, as: { cls, was: c.class } };
      this.store.decide(c, cls);
      this.askReason(cls || !this.store.canReason ? null : c.id);
    });
  }

  /** Whoever gets more with a decision is named before it is saved. */
  private forEverybody(columns: DecidedColumn[], save: () => void): void {
    if (!this.store.overview?.features?.includes('caller_decides')) {
      save();
      return;
    }
    this.injector
      .get(DfForEverybodyService)
      .may(columns)
      .subscribe(yes => {
        if (!yes) return;
        save();
        this.cdr.markForCheck();
      });
  }

  /** How a column comes masked, and the same for what belongs to it. */
  setFormat(c: MaskedColumn, format: MaskFormat): void {
    if (format === c.format) return;
    this.decided = { id: c.id, as: { format } };
    this.store.setFormat([c], format);
  }

  /** As every column of its kind. */
  resetFormat(c: MaskedColumn): void {
    this.decided = null;
    this.store.setFormat([c], null);
  }

  /** The last decision here, for as long as others may follow it. */
  private decided: { id: string; as: Decided } | null = null;

  /** The answer of the server names the columns that belong to it, so this is
   *  looked at again with every change. */
  private offer(byId: Map<string, MaskedColumn>): void {
    const c = this.decided && byId.get(this.decided.id);
    const before = this.together;
    this.together = c && this.decided ? this.after(c, this.decided.as) : null;
    if (this.together && !before) {
      this.live.announce(this.togetherWords(this.together));
    }
  }

  private after(c: MaskedColumn, as: Decided): Together | null {
    if ('format' in as) {
      return c.format === as.format ? this.sameFormat(c, as.format) : null;
    }
    return c.source === 'admin' && c.class === as.cls
      ? this.sameKind(c, as.cls, as.was)
      : null;
  }

  /**
   * Columns that hold the same: linked keys, else the same name in the same
   * database where nobody decided yet. "Not personal" does not reach for
   * those the scan found to be another kind of personal data.
   */
  private sameKind(
    c: MaskedColumn,
    cls: string | null,
    was: string | null
  ): Together | null {
    const linked = new Set(c.linked?.map(({ id }) => id));
    const others = (this.store.columns.get(c.service) ?? []).filter(
      o =>
        o.id !== c.id &&
        (linked.has(o.id) || (o.column === c.column && o.source !== 'admin')) &&
        (cls
          ? o.verdict !== 'masked' || o.class !== cls
          : linked.has(o.id)
            ? o.verdict !== 'clear' || o.source !== 'admin'
            : o.verdict === 'clear' || o.class === was)
    );
    return others.length
      ? {
          id: c.id,
          why: linked.size ? 'linked' : 'same',
          others,
          decided: { cls, was },
        }
      : null;
  }

  /** Keys that would no longer fit together, or the other dates. */
  private sameFormat(c: MaskedColumn, format: MaskFormat): Together | null {
    const from = (list: MaskedColumn['linked']) => {
      const ids = new Set(list?.map(({ id }) => id));
      return (this.store.columns.get(c.service) ?? []).filter(
        o =>
          ids.has(o.id) &&
          o.verdict !== 'clear' &&
          o.format !== format &&
          !!o.formats?.some(f => f.format === format)
      );
    };
    const linked = from(c.linked);
    const others = linked.length ? linked : from(c.dates);
    return others.length
      ? {
          id: c.id,
          why: linked.length ? 'linked' : 'dates',
          others,
          decided: { format },
        }
      : null;
  }

  /** Names the columns: the button next to it changes all of them. */
  togetherWords({ why, others, decided }: Together): string {
    const names = [
      ...new Set(others.map(o => (why === 'dates' ? o.column : o.table))),
    ];
    const words = this.store.t(`columns.together.${why}`, {
      column: others[0].column,
      names:
        names.length > SAME_NAMED
          ? this.store.t('list.more', {
              a: names.slice(0, SAME_NAMED).join(', '),
              count: names.length - SAME_NAMED,
            })
          : names.join(', '),
    });
    return 'cls' in decided &&
      !decided.cls &&
      others.some(o => o.verdict !== 'clear')
      ? `${words} ${this.store.t('columns.samePersonal')}`
      : words;
  }

  decideTogether(): void {
    const { together } = this;
    this.together = this.decided = null;
    if (!together) return;
    const { id, others, decided } = together;
    const at = this.rows.findIndex(r => r.id === id);
    if ('format' in decided) {
      this.store.setFormat(others, decided.format);
    } else {
      // A reason still being typed counts for all of them.
      const typed = this.asking === id ? this.reason.trim() : '';
      if (typed) this.saveReason(this.rows[at]);
      const reason = typed || this.rows[at]?.reason;
      const { cls } = decided;
      this.forEverybody(
        others.map(c => ({ ...c, class: cls })),
        () => this.store.decideAll(others, cls, reason)
      );
    }
    // The button goes away with the line it stands in.
    this.focusRow(at);
  }

  // --------------------------------------------------------------- reason

  /** Opens the reason line under a column, or closes it. */
  private askReason(id: string | null, reason = ''): void {
    this.asking = id;
    this.reason = reason;
    this.reasonSaving = false;
  }

  editReason(c: MaskedColumn): void {
    this.askReason(c.id, c.reason ?? '');
    this.cdr.detectChanges();
    this.reasonEl?.nativeElement.focus();
  }

  /** Saved, or left as it is with Escape: back to the row. */
  closeReason(c: MaskedColumn): void {
    this.askReason(null);
    this.focusRow(this.rows.findIndex(r => r.id === c.id));
  }

  saveReason(c: MaskedColumn): void {
    const reason = this.reason.trim();
    if (this.reasonSaving) return;
    if (reason === (c.reason ?? '')) {
      this.closeReason(c);
      return;
    }
    this.reasonSaving = true;
    this.store.setReason(c, reason).subscribe(saved => {
      if (this.asking !== c.id) return;
      this.reasonSaving = false;
      if (saved) {
        this.closeReason(c);
        this.live.announce(
          this.store.t(reason ? 'reason.saved' : 'reason.removed')
        );
      }
      this.cdr.markForCheck();
    });
  }

  // ------------------------------------------------------------- several

  /** Nobody has decided it yet. */
  readonly canPick = (c: MaskedColumn): boolean =>
    groupOf(c) === 'review' || undecided(c);

  /** Columns listed that can be ticked. */
  get open(): MaskedColumn[] {
    return this.rows.filter(this.canPick);
  }

  get pickedColumns(): MaskedColumn[] {
    return this.picked.size
      ? this.store
          .allColumns()
          .filter(c => this.picked.has(c.id) && this.canPick(c))
      : [];
  }

  /** "3 columns in 2 tables". */
  pickedWords(cols: MaskedColumn[]): string {
    const tables = new Set(cols.map(c => `${c.service}\u0000${c.table}`));
    return this.store.t('columns.picked', {
      columns: this.store.plural('columns', cols.length),
      tables: this.store.plural('tables', tables.size),
    });
  }

  needsReason(cols: MaskedColumn[]): boolean {
    return cols.some(
      c =>
        !!twinOf({ ...c, verdict: 'clear', source: 'admin', reason: null }) ||
        (this.store.asksReason && c.reasonNeeded)
    );
  }

  togglePick(c: MaskedColumn): void {
    if (!this.picked.size) this.askReason(null);
    this.picked = new Set(this.picked);
    if (!this.picked.delete(c.id)) this.picked.add(c.id);
  }

  /** Every open column of the list. */
  askAll(): void {
    this.askReason(null);
    this.picked = new Set([...this.picked, ...this.open.map(c => c.id)]);
    this.cdr.detectChanges();
    this.reasonEl?.nativeElement.focus();
  }

  /** Left as they are: back to the rows. */
  keepAll(): void {
    this.picked = new Set();
    this.focusRow(0);
  }

  clearAll(): void {
    const cols = this.pickedColumns;
    const reason = this.reason.trim();
    this.forEverybody(
      cols.map(c => ({ ...c, class: null })),
      () => {
        this.picked = new Set();
        this.store.decideAll(cols, null, reason);
        this.focusRow(0);
      }
    );
  }

  /** Personal, each as what it was taken for; `kind` for the others. */
  keepPicked(kind?: string): void {
    const kinds = new Map<string, MaskedColumn[]>();
    for (const c of this.pickedColumns) {
      const cls = this.kindOf(c) ?? kind;
      if (cls) kinds.set(cls, [...(kinds.get(cls) ?? []), c]);
    }
    this.forEverybody(
      [...kinds].flatMap(([cls, cols]) =>
        cols.map(c => ({ ...c, class: cls }))
      ),
      () => {
        this.picked = new Set();
        kinds.forEach((cols, cls) => this.store.decideAll(cols, cls));
        this.focusRow(0);
      }
    );
  }

  readonly kindsKnown = (cols: MaskedColumn[]): boolean =>
    cols.every(c => !!this.kindOf(c));

  private healthIn?: { of: string; tables: Set<string> };
  /** What one press on "Personal" says. A column beside health data is taken
   *  for that, but never a key; null: the kind is asked for. */
  private kindOf(c: MaskedColumn): string | null {
    const kind = kindFor(c);
    if (kind || uncheckedWhy(c) === 'key') return kind;
    const of = `${this.store.version}:${this.store.structure}`;
    if (this.healthIn?.of !== of) {
      this.healthIn = { of, tables: healthTables(this.store.allColumns()) };
    }
    return this.healthIn.tables.has(`${c.service}.${c.table}`) ? HEALTH : null;
  }

  undecide(c: MaskedColumn): void {
    this.decided = null;
    this.askReason(null);
    this.store.undecide(c);
  }

  /**
   * Keep masked confirms the detected class. A review column without one
   * has nothing to keep (and null would mean not sensitive), so the button
   * is hidden and the class chip is the way to decide.
   */
  canKeep(c: MaskedColumn): boolean {
    return c.verdict === 'review' && !!c.class;
  }

  keep(c: MaskedColumn, row?: HTMLElement): void {
    if (this.canKeep(c)) this.decide(c, c.class, row);
  }

  /** The kind of the columns whose records it names. */
  keepAlike(c: MaskedColumn, row: HTMLElement, picker: DfClassPickerComponent) {
    const cls = this.kindOf(c);
    if (cls) this.decide(c, cls, row);
    else picker.ask();
  }

  toggle(c: MaskedColumn): void {
    if (this.expanded.has(c.id)) this.expanded.delete(c.id);
    else this.expanded.add(c.id);
  }

  /** Everything the list shows, as a file for a spreadsheet. */
  export(): void {
    saveRawAsFile(
      columnsCsv(this.rows, this.store.t.bind(this.store)),
      FILE,
      'csv'
    );
    this.store.toast('toast.exported', {
      file: FILE,
      columns: this.store.plural('columns', this.rows.length),
    });
  }

  // ------------------------------------------------------------ keyboard

  private focusRow(i: number): void {
    const target = Math.max(0, Math.min(i, this.shownRows.length - 1));
    this.activeRow = target;
    this.rowEls?.toArray()[target]?.nativeElement.focus();
  }

  /** j/k (arrows, Home/End) move, m keeps masked, n marks not personal, x ticks, enter expands. */
  onRowKey(e: KeyboardEvent, c: MaskedColumn, i: number): void {
    if (e.target !== e.currentTarget) return;
    switch (e.key) {
      case 'j':
      case 'ArrowDown':
        this.focusRow(i + 1);
        break;
      case 'k':
      case 'ArrowUp':
        this.focusRow(i - 1);
        break;
      case 'Home':
        this.focusRow(0);
        break;
      case 'End':
        this.focusRow(this.rows.length - 1);
        break;
      case 'm':
        this.keep(c);
        break;
      case 'n':
        if (this.canPick(c)) this.decide(c, null);
        break;
      case 'x':
        if (this.canPick(c)) this.togglePick(c);
        break;
      case 'Enter':
        this.toggle(c);
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  trackService = (_: number, s: { service: string }) => s.service;
  trackWhy = (_: number, text: string) => text;
  trackRow = (_: number, c: MaskedColumn) => c.id;
  trackFormat = (_: number, f: ColumnFormat) => f.format;
}
