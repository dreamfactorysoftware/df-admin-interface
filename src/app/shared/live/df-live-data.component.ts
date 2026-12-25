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
  ViewChild,
  inject,
} from '@angular/core';
import {
  NgFor,
  NgIf,
  NgSwitch,
  NgSwitchCase,
  NgTemplateOutlet,
} from '@angular/common';
import {
  HttpClient,
  HttpErrorResponse,
  HttpHeaders,
  HttpResponse,
} from '@angular/common/http';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@ngneat/transloco';
import {
  Observable,
  Subscription,
  catchError,
  defaultIfEmpty,
  from,
  map,
  of,
  switchMap,
  take,
  timeout,
} from 'rxjs';
import { DfMaskedValueComponent } from 'src/app/adf-data-masking/df-masked-value/df-masked-value.component';
import {
  MASKED_FIELDS_HEADER,
  readMaskingNotice,
} from 'src/app/adf-data-explorer/masking-notice';
import { canCall } from '../access/access-rule';
import { Caller } from '../access/access.types';
import { DfAllowTableService } from 'src/app/shared/access/df-allow-table.service';
import {
  ScannedColumn,
  looksPersonal,
  personalByScan,
} from 'src/app/shared/access/personal-data';
import {
  rememberShown,
  wasShown,
} from 'src/app/adf-data-explorer/shown-values';
import { SAMPLE_NAME } from 'src/app/shared/sample/sample-data';
import { DfCallersService } from '../access/df-callers.service';
import { DfErrorDetailComponent } from '../components/df-error-detail/df-error-detail.component';
import { API_KEY_HEADER } from '../constants/http-headers';
import { BASE_URL } from '../constants/urls';
import { ROUTES } from '../types/routes';
import { AppError, headlineOf, normalizeError } from '../utilities/app-error';
import { VERBATIM_KEYS, silent } from '../utilities/http-contexts';
import {
  Answer,
  Viewer,
  curlFor,
  openingOrder,
  readRows,
  requestPath,
} from './live-data';
import { noteOwnCall } from './own-calls';

interface TableRow {
  name: string;
  /** The viewer gets nothing from it. */
  blocked: boolean;
}

interface KeyTab {
  caller: Caller;
  reads: boolean;
}

/** Keys beside each other; with more of them, a few and a menu. */
const MAX_TABS = 5;
const TABS_WITH_MENU = 3;
const FILTER_FROM = 12;
/** Empty tables skipped while looking for one with rows to open on. */
const MAX_SKIPS = 3;
const SLOW_MS = 3000;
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
    NgFor,
    NgIf,
    NgSwitch,
    NgSwitchCase,
    NgTemplateOutlet,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    RouterLink,
    TranslocoDirective,
    DfErrorDetailComponent,
    DfMaskedValueComponent,
  ],
})
export class DfLiveDataComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) serviceName = '';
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
  private cdr = inject(ChangeDetectorRef);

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
  slow = false;
  copied = false;
  query = '';

  /** What the template draws; see `refresh()`. */
  shown: TableRow[] = [];
  rows: TableRow[] = [];
  tabs: KeyTab[] = [];
  more: KeyTab[] = [];
  request = '';
  /** Columns whose personal values stay covered until someone asks. */
  covered = new Set<string>();
  hasPersonal = false;
  uncovered = false;
  /** Undefined until the scan has answered; null when there is none. */
  private scan?: Map<string, string[]> | null;

  private answers = new Map<string, Answer>();
  private reading = new Map<string, Subscription>();
  private lists = new Subscription();
  private wanted: number | null = null;
  private callersRead = false;
  /** Until someone picks a table, the box may move on to a better one. */
  private tableByHand = false;
  private skips = 0;
  private slowTimer?: ReturnType<typeof setTimeout>;
  private copiedTimer?: ReturnType<typeof setTimeout>;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['keyId']) {
      this.wanted = this.keyId;
    }
    if (changes['serviceName']) {
      this.viewer = 'you';
      this.table = '';
      this.query = '';
      this.tableByHand = false;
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
    if (changes['serviceName'] || changes['version']) {
      this.load(!!changes['version'] && !changes['version'].firstChange);
    } else if (changes['keyId'] && this.tables) {
      // The key can be newer than the list.
      this.loadCallers(!this.caller(this.wanted));
    }
  }

  ngOnDestroy(): void {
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
        .get<{ resource?: Array<string | { name?: string }> }>(
          `${BASE_URL}/${encodeURIComponent(this.serviceName)}/_table`,
          {
            params: {
              fields: 'name',
              // The server remembers the list; a new table needs a new look.
              ...(fromDatabase ? { refresh: true } : {}),
            },
            context: silent(),
          }
        )
        .subscribe({
          next: res => {
            this.tables = (res?.resource ?? [])
              .map(t => (typeof t === 'string' ? t : t?.name))
              .filter((name): name is string => !!name);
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
          this.scan = res && personalByScan(res.resource ?? []);
          this.refresh();
        })
    );
  }

  /** For this table, until the session ends; the data explorer knows too. */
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
    this.hasPersonal = personal.length > 0;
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
        setTimeout(() => this.revealViewer());
      }
      this.wanted = null;
    }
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
    const order = openingOrder(this.tables ?? []);
    this.table = order.find(t => this.reads(t)) ?? (this.table || order[0]);
  }

  pickViewer(viewer: Viewer): void {
    this.viewer = viewer;
    // Someone chose; a key that arrives late no longer takes over.
    this.wanted = null;
    this.settleTable();
    this.look();
  }

  /** The table someone chose to look at, if they did. */
  get picked(): string | undefined {
    return this.tableByHand ? this.table : undefined;
  }

  pickTable(table: string): void {
    this.table = table;
    this.tableByHand = true;
    this.look();
  }

  readAgain(): void {
    this.answers.delete(this.view);
    // Asked for by hand, the server answers, also where the answer is known.
    this.look(true);
  }

  /** One more table for the key on screen. Its role may serve other keys. */
  allowTable(caller: Caller): void {
    const { table } = this;
    this.accessService
      .allowRead(caller, this.serviceName, table)
      .subscribe(done => {
        if (!done) return;
        [...this.answers.keys()]
          .filter(view => view.endsWith(`/${table}`))
          .forEach(view => this.answers.delete(view));
        this.loadCallers(true);
        this.changed.emit();
      });
  }

  private get view(): string {
    return `${this.viewer}/${this.table}`;
  }

  /** Shows the view from memory, or asks the server once. */
  private look(ask = false): void {
    this.copied = false;
    this.answer = this.answers.get(this.view) ?? null;
    this.stopTime();
    if (!this.answer) {
      this.watchTime();
      this.read(this.viewer, this.table, ask);
    }
    this.refresh();
  }

  private read(viewer: Viewer, table: string, ask = false): void {
    const view = this.view;
    if (this.reading.has(view)) {
      return;
    }
    if (!ask && typeof viewer === 'number' && !this.allowed(viewer, table)) {
      // The answer is known, and asking would be recorded as the key's refusal.
      const refused: Answer = {
        state: 'refused',
        status: 0,
        ms: 0,
        columns: [],
        rows: [],
      };
      this.answers.set(view, refused);
      this.show(refused);
      return;
    }
    const started = performance.now();
    const url = `${BASE_URL}/${requestPath(this.serviceName, table)}`;
    const response$ =
      viewer === 'you'
        ? this.http.get<unknown>(url, {
            observe: 'response',
            context: silent().set(VERBATIM_KEYS, true),
          })
        : this.fetchAs(url, this.caller(viewer)?.apiKey);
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
      const next = openingOrder(this.tables ?? []).find(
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

  /**
   * The call with nothing but the key. HttpClient would add the session of the
   * admin to it, and the answer would be the admin's.
   */
  private fetchAs(
    url: string,
    apiKey?: string
  ): Observable<HttpResponse<unknown>> {
    return from(
      fetch(url, {
        headers: {
          Accept: 'application/json',
          ...(apiKey ? { [API_KEY_HEADER]: apiKey } : {}),
        },
        credentials: 'omit',
      })
    ).pipe(
      switchMap(res =>
        from(res.text()).pipe(
          map(text => {
            const body = parse(text);
            const { status, statusText } = res;
            if (!res.ok) {
              throw new HttpErrorResponse({
                status,
                statusText,
                error: body,
                url,
              });
            }
            const masked = res.headers.get(MASKED_FIELDS_HEADER);
            return new HttpResponse({
              status,
              body,
              headers: new HttpHeaders(
                masked ? { [MASKED_FIELDS_HEADER]: masked } : {}
              ),
            });
          })
        )
      ),
      catchError((error: unknown) => {
        throw error instanceof HttpErrorResponse
          ? error
          : new HttpErrorResponse({ status: 0, error, url });
      })
    );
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
          ...readRows(records, readMaskingNotice(res.headers)),
        };
      }
    }
    const error = normalizeError(res, { method: 'GET' });
    const status =
      error.status || (res instanceof HttpResponse ? res.status : 0);
    const refused =
      status === 401 || status === 403 || (viewer === 'none' && status === 400);
    return {
      ...none,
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
          t => this.answers.get(`none/${t}`)?.state === 'refused'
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
    this.rows = (this.tables ?? []).map(name => ({
      name,
      blocked: !this.reads(name),
    }));
    this.filter(this.query);
    const tabs = this.callers.map(caller => ({
      caller,
      reads: !!this.table && this.reads(this.table, caller.keyId),
    }));
    this.tabs = tabs.slice(
      0,
      tabs.length > MAX_TABS ? TABS_WITH_MENU : MAX_TABS
    );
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

  get light(): string {
    const state = this.answer?.state;
    return !state
      ? 'idle'
      : state === 'rows' || state === 'empty'
        ? 'ok'
        : 'bad';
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

  get limited(): boolean {
    return typeof this.viewer === 'number' && this.answer?.status === 429;
  }

  copy(): void {
    const url = `${window.location.origin}${BASE_URL}/${this.request}`;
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

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
