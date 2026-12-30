import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  Type,
  ViewChild,
  inject,
} from '@angular/core';
import {
  NgComponentOutlet,
  NgFor,
  NgIf,
  NgSwitch,
  NgSwitchCase,
  NgTemplateOutlet,
} from '@angular/common';
import {
  HttpClient,
  HttpErrorResponse,
  HttpResponse,
} from '@angular/common/http';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@ngneat/transloco';
import {
  Subscription,
  catchError,
  defaultIfEmpty,
  map,
  of,
  take,
  timeout,
} from 'rxjs';
import { takeFirstRows } from './first-rows';
import { DfArrivesComponent } from 'src/app/shared/access/df-arrives.component';
import { arrivedAs } from 'src/app/shared/access/what-arrives';
import { isLikely } from 'src/app/adf-data-masking/column-state';
import type { MaskedColumn } from 'src/app/adf-data-masking/data-masking.types';
import { readMaskingNotice } from 'src/app/adf-data-explorer/masking-notice';
import { canCall } from '../access/access-rule';
import { listed } from '../news/news.logic';
import type { Sent } from '../access/answers';
import { DfStatusMeaningComponent } from '../access/df-status-meaning.component';
import { Caller } from '../access/access.types';
import { DfAllowTableService } from 'src/app/shared/access/df-allow-table.service';
import {
  ScannedColumn,
  looksPersonal,
  personalByScan,
} from 'src/app/shared/access/personal-data';
import {
  forgetShown,
  rememberShown,
  wasShown,
} from 'src/app/adf-data-explorer/shown-values';
import { SAMPLE_NAME } from 'src/app/shared/sample/sample-name';
import { stateLink } from '../access/values-state';
import { DfServerAddressService } from '../access/df-server-address.service';
import { DfCallersService } from '../access/df-callers.service';
import { DfErrorDetailComponent } from '../components/df-error-detail/df-error-detail.component';
import { BASE_URL } from '../constants/urls';
import { ROUTES } from '../types/routes';
import { DfUserDataService } from '../services/df-user-data.service';
import { AppError, headlineOf, normalizeError } from '../utilities/app-error';
import { SHARED_READ, VERBATIM_KEYS, silent } from '../utilities/http-contexts';
import {
  Answer,
  Viewer,
  WRONG_KEY,
  curlFor,
  openingOrder,
  jsonOf,
  readRows,
  requestPath,
  tablesPath,
  ListedTable,
} from './live-data';
import { askAs } from './ask-as';
import { LastLook, keepLook, lastLook } from './last-look';
import { noteOwnCall } from './own-calls';

interface TableRow {
  name: string;
  /** The viewer gets nothing from it. */
  blocked: boolean;
}

interface KeyTab {
  caller: Caller;
  /** Its role lets it. */
  reads: boolean;
}

/** The table of the sample with people in it. */
const SAMPLE_TABLE = 'members';
/** Keys beside each other; the others are in a menu. */
const MAX_TABS = 3;
const FILTER_FROM = 12;
/** Empty tables skipped while looking for one with rows to open on. */
const MAX_SKIPS = 3;
const SLOW_MS = 3000;
/** Cells that do not say what is stored. */
/** After this the names of the columns decide what is covered. */
const SCAN_MS = 5000;
const CONNECTION_ERRORS = [
  'errors.dbUnreachable',
  'errors.dbCredentials',
  'errors.dbUnknown',
];
const BUSY_ERRORS = ['errors.unavailable', 'errors.timeout'];

/** The tables of a database API and real answers, as different callers get them. */
@Component({
  selector: 'df-live-data',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-live-data.component.html',
  styleUrls: ['./df-live-data.component.scss'],
  imports: [
    NgComponentOutlet,
    NgFor,
    NgIf,
    NgSwitch,
    NgSwitchCase,
    NgTemplateOutlet,
    MatButtonModule,
    MatMenuModule,
    RouterLink,
    TranslocoDirective,
    DfErrorDetailComponent,
    DfArrivesComponent,
    DfStatusMeaningComponent,
  ],
})
export class DfLiveDataComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) serviceName = '';
  /** What people call the API. */
  @Input() label = '';
  /** Opens on the comparison of this table; empty means of the first one. */
  @Input() compare: string | null = null;
  /** Raise it to read tables and callers again. */
  @Input() version = 0;
  /** Opens as this key. */
  @Input() keyId: number | null = null;
  /** "Give access" was pressed where a caller has none. */
  @Output() giveAccess = new EventEmitter<void>();
  /** A key was given one more table. */
  @Output() changed = new EventEmitter<void>();
  /** "Settings" was pressed. Without a listener it links to the API's page. */
  @Output() openSettings = new EventEmitter<void>();

  @ViewChild('who') private who?: ElementRef<HTMLElement>;
  @ViewChild('list') private list?: ElementRef<HTMLElement>;

  private http = inject(HttpClient);
  private callersService = inject(DfCallersService);
  private accessService = inject(DfAllowTableService);
  private clipboard = inject(Clipboard);
  private server = inject(DfServerAddressService);
  private cdr = inject(ChangeDetectorRef);
  private user = inject(DfUserDataService);

  readonly filterFrom = FILTER_FROM;
  readonly roleLink = ['/', ROUTES.API_CONNECTIONS, ROUTES.ROLE_BASED_ACCESS];
  readonly keyLink = ['/', ROUTES.API_CONNECTIONS, ROUTES.API_KEYS];

  createTableLink: string[] = [];

  /** Null while the list is read. */
  tables: string[] | null = null;
  tablesError: AppError | null = null;
  callers: Caller[] = [];
  callersFailed = false;
  settingsLink: unknown[] | null = null;

  viewer: Viewer = 'you';
  table = '';
  answer: Answer | null = null;
  /** Somebody pressed something that shows rows. Until then none are read. */
  asked = false;
  slow = false;
  copied = false;
  query = '';
  /** The records as text, not as a table. */
  json = '';
  hasJson = false;
  asJson = false;
  comparing = false;
  /** Its code loads when somebody compares. */
  comparison: Type<unknown> | null = null;
  comparisonInputs: Record<string, unknown> = {};

  /** What the template draws; see `refresh()`. */
  shown: TableRow[] = [];
  rows: TableRow[] = [];
  tabs: KeyTab[] = [];
  more: KeyTab[] = [];
  request = '';
  readonly arrivedAs = arrivedAs;
  /** Columns whose personal values stay covered until someone asks. */
  covered = new Set<string>();
  hasPersonal = false;
  /** Those known to be personal, by name, for the sentence about them. */
  personal = '';
  /** Those nobody has decided about. */
  toCheck: string[] = [];
  toCheckNames = '';
  checkLink: ReturnType<typeof stateLink> | null = null;
  uncovered = false;
  /** Undefined until the scan has answered; null when there is none. */
  private scan?: Map<string, string[]> | null;
  /** Table -> its columns that wait for a decision. */
  private waiting = new Map<string, Set<string>>();

  private answers = new Map<string, Answer>();
  private reading = new Map<string, Subscription>();
  private lists = new Subscription();
  private wanted: number | null = null;
  private callersRead = false;
  private views = new Set<string>();
  /** What this person looked at the last time, until it is shown. */
  private kept: LastLook = {};
  /** Until someone picks a table, the box may move on to a better one. */
  private tableByHand = false;
  private skips = 0;
  private slowTimer?: ReturnType<typeof setTimeout>;
  private copiedTimer?: ReturnType<typeof setTimeout>;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['keyId']) {
      this.wanted = this.keyId;
      if (this.keyId !== null) {
        this.comparing = false;
        this.asked = true;
      }
    }
    if (changes['serviceName']) {
      this.asked = this.keyId !== null || takeFirstRows(this.serviceName);
      this.kept = lastLook(this.userId, this.serviceName);
      this.viewer = 'you';
      this.table = this.kept.table ?? '';
      this.query = '';
      this.tableByHand = !!this.table;
      this.tables = null;
      this.callers = [];
      this.settingsLink = null;
      this.createTableLink = [
        '/',
        ROUTES.ADMIN_SETTINGS,
        ROUTES.SCHEMA,
        this.serviceName,
        ROUTES.CREATE,
      ];
    }
    if (changes['compare'] && this.compare !== null) {
      this.table = this.compare;
      this.tableByHand = !!this.compare;
      void this.openComparison();
    }
    // What others get of the sample is what it is there to show.
    const { table, viewer } = this.kept;
    if (
      changes['serviceName'] &&
      this.serviceName.startsWith(SAMPLE_NAME) &&
      !table &&
      viewer === undefined &&
      this.keyId === null &&
      this.compare === null
    ) {
      this.table = SAMPLE_TABLE;
      void this.openComparison();
    }
    if (changes['serviceName'] || changes['version']) {
      this.load(!!changes['version'] && !changes['version'].firstChange);
    } else if (changes['keyId'] && this.tables) {
      // The key can be newer than the list.
      this.loadCallers(!this.caller(this.wanted));
    }
  }

  ngOnDestroy(): void {
    forgetShown();
    this.forget();
    this.lists.unsubscribe();
    clearTimeout(this.copiedTimer);
  }

  // ---- what there is ------------------------------------------------------

  /** `again`: something changed on the server; nothing read before counts. */
  load(again = false, fromDatabase = false): void {
    this.forget();
    this.lists.unsubscribe();
    this.lists = new Subscription();
    this.answer = null;
    this.tablesError = null;
    this.skips = 0;
    if (fromDatabase) {
      this.tables = null;
    }
    this.callersRead = false;
    this.watchTime();
    this.lists.add(
      this.http
        .get<{ resource?: ListedTable[] }>(
          `${BASE_URL}/${tablesPath(this.serviceName)}`,
          {
            // The server remembers the list; a new table needs a new look.
            params: fromDatabase ? { refresh: true } : {},
            context: silent().set(SHARED_READ, !fromDatabase),
          }
        )
        .subscribe({
          next: res => {
            const listed = (res?.resource ?? [])
              .map(t => (typeof t === 'string' ? { name: t } : t))
              .filter(
                (t): t is { name: string; isView?: boolean } => !!t?.name
              );
            this.tables = listed.map(({ name }) => name);
            this.views = new Set(
              listed.filter(t => t.isView).map(({ name }) => name)
            );
            if (!this.tables.includes(this.table)) {
              this.table = '';
              this.tableByHand = false;
            }
            this.stopTime();
            this.open();
          },
          error: (error: unknown) => {
            this.stopTime();
            this.tables = null;
            this.tablesError = normalizeError(error, { method: 'GET' });
            this.findSettings();
            this.refresh();
          },
        })
    );
    this.loadCallers(again);
    this.loadScan();
    this.refresh();
  }

  /** What the last scan marked as personal; else the names have to do. */
  private loadScan(): void {
    this.scan = undefined;
    this.waiting = new Map();
    this.lists.add(
      this.http
        .get<{ resource?: ScannedColumn[] }>(
          `${BASE_URL}/system/data_masking/column`,
          { params: { service: this.serviceName }, context: silent() }
        )
        .pipe(
          timeout(SCAN_MS),
          catchError(() => of(null))
        )
        .subscribe(res => {
          const columns = res?.resource ?? [];
          this.scan = res && personalByScan(columns);
          this.waiting = new Map();
          for (const found of columns) {
            // As every page counts those to check.
            if (!isLikely(found as MaskedColumn)) continue;
            const { table, column } = found;
            const names = this.waiting.get(table) ?? new Set();
            this.waiting.set(table, names.add(column.toLowerCase()));
          }
          this.refresh();
        })
    );
  }

  /** For this table, until the page is left. */
  toggleValues(): void {
    rememberShown(this.serviceName, this.table, !this.uncovered);
    this.refresh();
  }

  private cover(): void {
    const { answer, table } = this;
    this.uncovered = wasShown(this.serviceName, table);
    const found = this.scan?.get(table);
    const names = new Set(found?.map(name => name.toLowerCase()));
    // Bars and empty cells hide nothing, and the sample is made up.
    const personal = (answer?.columns ?? []).filter(
      (name, i) =>
        !this.serviceName.startsWith(SAMPLE_NAME) &&
        // All of them, as long as the scan has not answered.
        (this.scan === undefined ||
          (found ? names.has(name.toLowerCase()) : looksPersonal(name))) &&
        answer?.rows.some(row => row[i].kind === 'text')
    );
    // While the scan is read everything is covered, whatever it is.
    this.hasPersonal = this.scan !== undefined && personal.length > 0;
    const waits = this.waiting.get(table);
    const open = (name: string) => !!waits?.has(name.toLowerCase());
    // What comes covered needs no decision for this caller.
    this.toCheck = (answer?.columns ?? []).filter(
      (name, i) =>
        open(name) &&
        answer?.rows.every(({ [i]: { kind } }) => kind !== 'masked')
    );
    this.toCheckNames = listed(personal.filter(open));
    this.personal = listed(personal.filter(name => !open(name)));
    const { path, query } = stateLink(
      'check',
      this.serviceName,
      typeof this.viewer === 'number'
        ? { kind: 'key', id: `${this.viewer}` }
        : { kind: 'admins', id: 'admins' }
    );
    this.checkLink = this.toCheck.length
      ? { path, query: { ...query, table } }
      : null;
    this.covered = new Set(this.uncovered ? [] : personal);
  }

  private loadCallers(fresh: boolean): void {
    this.callersRead = false;
    this.lists.add(
      this.callersService
        .forService(this.serviceName, fresh)
        .pipe(
          take(1),
          map(callers => callers as Caller[] | null),
          catchError(() => of(null)),
          defaultIfEmpty([] as Caller[])
        )
        .subscribe(callers => {
          const list = (callers ?? []).filter(c => !!c.apiKey);
          const missing =
            this.wanted !== null && !list.some(c => c.keyId === this.wanted);
          if (missing && !fresh && callers) {
            this.loadCallers(true);
            return;
          }
          this.callers = list;
          this.callersFailed = !callers;
          this.callersRead = true;
          if (typeof this.viewer === 'number' && !this.caller(this.viewer)) {
            this.viewer = 'you';
          }
          this.open();
        })
    );
  }

  private findSettings(): void {
    if (this.openSettings.observed || this.settingsLink) {
      return;
    }
    this.lists.add(
      this.http
        .get<{ resource?: { id: number }[] }>(`${BASE_URL}/system/service`, {
          params: { fields: 'id', filter: `name="${this.serviceName}"` },
          context: silent(),
        })
        .subscribe({
          next: res => {
            const id = res.resource?.[0]?.id;
            this.settingsLink = id
              ? [
                  '/',
                  ROUTES.API_CONNECTIONS,
                  ROUTES.API_TYPES,
                  ROUTES.DATABASE,
                  id,
                ]
              : null;
            this.cdr.markForCheck();
          },
          error: () => undefined,
        })
    );
  }

  // ---- what is looked at --------------------------------------------------

  /** Shows the wanted key or keeps the current view, once there is enough. */
  private open(): void {
    if (this.wanted !== null) {
      if (!this.tables || !this.callersRead) {
        this.refresh();
        return;
      }
      if (this.caller(this.wanted)) {
        this.viewer = this.wanted;
        // Its rows are asked for, not what it may not read.
        if (!this.reads(this.table)) this.tableByHand = false;
        setTimeout(() => this.revealViewer());
      }
      this.wanted = null;
      this.kept = {};
    }
    const { viewer } = this.kept;
    if (typeof viewer === 'number') {
      if (!this.callersRead) {
        this.refresh();
        return;
      }
      if (this.caller(viewer)?.active) {
        this.viewer = viewer;
        setTimeout(() => this.revealViewer());
      }
    }
    this.kept = {};
    if (this.tables?.length) {
      this.settleTable();
      this.look();
    } else {
      this.refresh();
    }
  }

  /** A table to look at that this viewer may read, unless one was picked. */
  private settleTable(): void {
    if (this.table && (this.tableByHand || this.reads(this.table))) {
      return;
    }
    const order = this.openingOrder();
    this.table = order.find(t => this.reads(t)) ?? (this.table || order[0]);
  }

  private openingOrder(): string[] {
    // The sample opens on the people that Home has shown of it.
    const about = this.serviceName.startsWith(SAMPLE_NAME)
      ? SAMPLE_TABLE
      : this.serviceName;
    return openingOrder(this.tables ?? [], this.views, about);
  }

  async openComparison(): Promise<void> {
    this.comparing = true;
    this.wanted = null;
    this.kept = {};
    // No table is struck out for a caller who is not on screen.
    this.viewer = 'you';
    this.asked = true;
    // Without a table that somebody picked, one with rows is looked for.
    if (this.tables?.length) this.look();
    this.refresh();
    const { DfComparePanelComponent } =
      await import('../compare/df-compare-panel.component');
    this.comparison = DfComparePanelComponent;
    this.cdr.markForCheck();
  }

  toggleJson(): void {
    this.asJson = !this.asJson;
    this.refresh();
  }

  /** The first press: the rows of the table on screen. */
  readRows(): void {
    this.asked = true;
    this.look();
  }

  pickViewer(viewer: Viewer): void {
    this.asked = true;
    this.comparing = false;
    this.viewer = viewer;
    // Someone chose; a key that arrives late no longer takes over.
    this.wanted = null;
    this.kept = {};
    this.settleTable();
    // Nobody comes back to look at a refusal.
    keepLook(this.userId, this.serviceName, {
      viewer: viewer === 'none' || viewer === 'wrong' ? 'you' : viewer,
    });
    this.look();
  }

  /** The table on screen. */
  get shownTable(): string | undefined {
    return this.table || undefined;
  }

  pickTable(table: string): void {
    this.asked = true;
    this.table = table;
    this.tableByHand = true;
    keepLook(this.userId, this.serviceName, { table });
    this.look();
  }

  readAgain(): void {
    this.answers.delete(this.view);
    this.look(true);
  }

  /** One more table for the key on screen. Its role may serve other keys. */
  allowTable(caller: Caller): void {
    const { table } = this;
    this.accessService
      .allowRead(caller, this.serviceName, table)
      .subscribe(done => {
        if (!done) return;
        // The choice of masked or real values holds for all tables of the key.
        [...this.answers.keys()]
          .filter(
            view =>
              view.endsWith(`/${table}`) || view.startsWith(`${this.viewer}/`)
          )
          .forEach(view => this.answers.delete(view));
        this.loadCallers(true);
        this.changed.emit();
      });
  }

  private get userId(): number | undefined {
    return this.user.userData?.id;
  }

  private get view(): string {
    return `${this.viewer}/${this.table}`;
  }

  /** Shows the view from memory, or asks the server once. */
  private look(again = false): void {
    this.copied = false;
    this.answer = this.answers.get(this.view) ?? null;
    this.stopTime();
    // The comparison reads the same rows by itself. Without a table of its own
    // it waits for one that has some.
    const readsItself =
      this.comparing && (this.tableByHand || this.table === SAMPLE_TABLE);
    if (this.asked && !this.answer && !readsItself) {
      this.watchTime();
      this.read(this.viewer, this.table, again);
    }
    this.refresh();
  }

  private read(viewer: Viewer, table: string, again: boolean): void {
    const view = this.view;
    if (this.reading.has(view)) {
      return;
    }
    const started = performance.now();
    const url = `${BASE_URL}/${requestPath(this.serviceName, table)}`;
    const response$ =
      viewer === 'you'
        ? this.http.get<unknown>(url, {
            observe: 'response',
            // The comparison shows the same rows.
            context: silent()
              .set(VERBATIM_KEYS, true)
              .set(SHARED_READ, again ? 'again' : true),
          })
        : askAs(
            url,
            viewer === 'wrong' ? WRONG_KEY : this.caller(viewer)?.apiKey
          );
    // Entered first: an answer can arrive before subscribe() returns.
    const sub = new Subscription();
    this.reading.set(view, sub);
    sub.add(
      response$
        .pipe(
          map(res => this.toAnswer(res, viewer)),
          catchError((error: unknown) => of(this.toAnswer(error, viewer)))
        )
        .subscribe(answer => {
          answer.ms = Math.round(performance.now() - started);
          this.reading.delete(view);
          this.answers.set(view, answer);
          if (typeof viewer === 'number') {
            noteOwnCall(viewer, answer.status, this.caller(viewer)?.neverUsed);
          }
          if (view === this.view) {
            this.show(answer);
          } else {
            this.refresh();
          }
        })
    );
  }

  private show(answer: Answer): void {
    if (
      answer.state === 'empty' &&
      !this.tableByHand &&
      this.skips < MAX_SKIPS
    ) {
      this.skips++;
      const next = this.openingOrder().find(
        t => this.reads(t) && !this.answers.has(`${this.viewer}/${t}`)
      );
      if (next) {
        this.table = next;
        this.look();
        return;
      }
    }
    this.stopTime();
    this.answer = answer;
    if (this.databaseFails) {
      this.findSettings();
    }
    this.refresh();
  }

  private toAnswer(res: unknown, viewer: Viewer): Answer {
    const none = { ms: 0, columns: [], rows: [] };
    if (res instanceof HttpResponse) {
      const records = (res.body as { resource?: unknown } | null)?.resource;
      if (Array.isArray(records)) {
        return {
          ...none,
          state: records.length ? 'rows' : 'empty',
          status: res.status,
          records,
          ...readRows(records, readMaskingNotice(res.headers)),
        };
      }
    }
    const error = normalizeError(res, { method: 'GET' });
    const status =
      error.status || (res instanceof HttpResponse ? res.status : 0);
    const refused =
      status === 401 ||
      status === 403 ||
      ((viewer === 'none' || viewer === 'wrong') && status === 400);
    return {
      ...none,
      body: res instanceof HttpErrorResponse ? res.error : undefined,
      state: refused && viewer !== 'you' ? 'refused' : 'failed',
      status,
      error,
    };
  }

  // ---- what may be read ---------------------------------------------------

  caller(viewer: Viewer | null): Caller | undefined {
    return typeof viewer === 'number'
      ? this.callers.find(c => c.keyId === viewer)
      : undefined;
  }

  get current(): Caller | undefined {
    return this.caller(this.viewer);
  }

  /** What the server answered, else what the role says. */
  private reads(table: string, viewer: Viewer = this.viewer): boolean {
    const answer = this.answers.get(`${viewer}/${table}`);
    if (answer && answer.state !== 'failed') {
      return answer.state !== 'refused';
    }
    const caller = this.caller(viewer);
    if (!caller) {
      // Without a key the answer is the same for every table.
      return (
        viewer === 'you' ||
        !(this.tables ?? []).some(
          t => this.answers.get(`${viewer}/${t}`)?.state === 'refused'
        )
      );
    }
    return this.allowed(caller.keyId, table);
  }

  private allowed(keyId: number, table: string): boolean {
    const caller = this.caller(keyId);
    return (
      !!caller?.active &&
      caller.roleActive &&
      canCall(caller.rows, this.serviceName, 'GET', `_table/${table}`)
    );
  }

  // ---- drawing ------------------------------------------------------------

  private refresh(): void {
    this.cover();
    const { answer } = this;
    this.hasJson =
      !!answer?.records || (!!answer?.body && typeof answer.body === 'object');
    this.json = this.asJson && answer ? jsonOf(answer, this.covered) : '';
    this.comparisonInputs = {
      service: this.serviceName,
      table: this.table,
      label: this.label,
      version: this.version,
    };
    this.rows = (this.tables ?? []).map(name => ({
      name,
      blocked: !this.reads(name),
    }));
    this.filter(this.query);
    const tabs = this.callers.map(caller => ({
      caller,
      reads: !!this.table && this.reads(this.table, caller.keyId),
    }));
    this.tabs = tabs.slice(0, MAX_TABS);
    const chosen = tabs.find(t => t.caller.keyId === this.viewer);
    if (chosen && !this.tabs.includes(chosen)) {
      this.tabs = [...this.tabs.slice(0, -1), chosen];
    }
    this.more = tabs.filter(t => !this.tabs.includes(t));
    this.request = requestPath(this.serviceName, this.table);
    this.cdr.markForCheck();
  }

  filter(query: string): void {
    this.query = query;
    const q = query.trim().toLowerCase();
    this.shown = q
      ? this.rows.filter(r => r.name.toLowerCase().includes(q))
      : this.rows;
  }

  /** The list is one stop for Tab; the arrows move inside it. */
  moveFocus(event: KeyboardEvent): void {
    const items = Array.from(
      this.list?.nativeElement.querySelectorAll<HTMLElement>('button') ?? []
    );
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = {
      ArrowDown: at + 1,
      ArrowUp: at - 1,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (to !== undefined && at >= 0) {
      event.preventDefault();
      items[to]?.focus();
    }
  }

  /** On a phone the row of keys is wider than the screen. */
  private revealViewer(): void {
    const row = this.who?.nativeElement;
    const tab = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && tab) {
      row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
    }
  }

  isTabStop(row: TableRow, index: number): boolean {
    return this.shown.some(r => r.name === this.table)
      ? row.name === this.table
      : index === 0;
  }

  /** The table was read, with rows or without. */
  get answered(): boolean {
    const state = this.answer?.state;
    return state === 'rows' || state === 'empty';
  }

  get headline(): string {
    const error = this.tablesError ?? this.answer?.error;
    return error ? headlineOf(error) : '';
  }

  /** The connection is at fault, so its settings are where to look. One table
   *  that fails while the list came through says nothing about them. */
  get databaseFails(): boolean {
    const error = this.tablesError ?? this.answer?.error;
    return (
      !!error &&
      (CONNECTION_ERRORS.includes(error.message) ||
        (error === this.tablesError &&
          error.kind === 'server' &&
          !BUSY_ERRORS.includes(error.message)))
    );
  }

  /** What the call was sent with, which the number in the answer is about. */
  get sent(): Sent {
    if (this.viewer === 'none' || this.viewer === 'wrong') return this.viewer;
    return this.current?.active === false ? 'off' : 'key';
  }

  /** Where the server has to refuse this key: a table with personal columns
   *  before all others. Null: it reads everything, or stands on one. */
  get forbidden(): string | null {
    if (typeof this.viewer !== 'number') return null;
    const blocked = this.rows.filter(row => row.blocked);
    if (blocked.some(({ name }) => name === this.table)) return null;
    return (
      blocked.find(({ name }) => this.scan?.get(name)?.length)?.name ??
      blocked[0]?.name ??
      null
    );
  }

  get limited(): boolean {
    return typeof this.viewer === 'number' && this.answer?.status === 429;
  }

  copy(): void {
    const url = `${this.server.origin()}${BASE_URL}/${this.request}`;
    this.copied = this.clipboard.copy(
      curlFor(url, this.viewer, this.current?.apiKey)
    );
    clearTimeout(this.copiedTimer);
    this.copiedTimer = setTimeout(() => {
      this.copied = false;
      this.cdr.markForCheck();
    }, 2000);
  }

  // ---- time ---------------------------------------------------------------

  private watchTime(): void {
    this.stopTime();
    this.slowTimer = setTimeout(() => {
      this.slow = true;
      this.cdr.markForCheck();
    }, SLOW_MS);
  }

  private stopTime(): void {
    clearTimeout(this.slowTimer);
    this.slow = false;
  }

  private forget(): void {
    this.stopTime();
    this.reading.forEach(sub => sub.unsubscribe());
    this.reading.clear();
    this.answers.clear();
  }

  trackByName = (_: number, row: TableRow) => row.name;
  trackByKey = (_: number, tab: KeyTab) => tab.caller.keyId;
  trackByIndex = (index: number) => index;
}
