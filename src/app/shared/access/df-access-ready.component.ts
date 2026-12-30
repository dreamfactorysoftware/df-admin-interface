import { Clipboard } from '@angular/cdk/clipboard';
import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  EMPTY,
  Subject,
  catchError,
  exhaustMap,
  filter,
  firstValueFrom,
  startWith,
  switchMap,
  takeWhile,
  timer,
} from 'rxjs';
import type { CallFilter } from '../calls/calls.types';
import { consoleMark, knowsTests } from '../calls/console-mark';
import { DfCallsComponent, Named } from '../calls/df-calls.component';
import { DfCallsService } from '../calls/df-calls.service';
import { API_KEY_HEADER } from '../constants/http-headers';
import { BASE_URL, URLS } from '../constants/urls';
import { noteOwnCall } from '../live/own-calls';
import { ROUTES } from '../types/routes';
import { silent } from '../utilities/http-contexts';
import { isLocalAddress, shareOrigin } from '../utilities/local-address';
import { systemWrites$ } from '../utilities/system-writes';
import { Caller, GiveAccessData, GiveAccessResult } from './access.types';
import {
  answerLines,
  limitLines,
  MaskedPlace,
  maskedNames,
  valueLines,
} from './answers';
import { CopyText, DfCopyTextsComponent } from './df-copy-texts.component';
import { DfCallersService } from './df-callers.service';
import { DfStatusCodesService } from './df-status-codes.service';
import type { NamedFile } from './df-openapi-files.component';
import {
  DfPersonalColumnsService,
  GivenColumns,
  maskedOf,
  placesOf,
} from './df-personal-columns.service';
import type { AccessRow } from './access-rule';
import { DfCallerValuesComponent } from './df-caller-values.component';
import { ValuesChanged, Who, columnsFor } from './real-values';
import {
  FirstCall,
  NO_CALL,
  afterOwnCall,
  ofThisKey,
  readCall,
} from './first-call';
import {
  AccessLevel,
  PARTS,
  Part,
  curlFor,
  grantRows,
  partLevelKey,
} from './give-access.logic';
import { readMaskingNotice } from 'src/app/adf-data-explorer/masking-notice';
import { Answer, RecordTable, cameReal } from './one-record';
import { curlWrite, fetchFor } from './sample-code';
import { DfWriteSampleService } from './df-write-sample.service';
import { jsonText } from '../live/live-data';
import { SAMPLE_NAME } from '../sample/sample-name';
import { DfServerAddressService } from './df-server-address.service';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';

export type Period = 'minute' | 'hour' | 'day';

export interface McpServer {
  id: number;
  name: string;
  label: string;
  /** The server lets a client in with an API key. */
  takesKeys: boolean;
}

/** What the form made, for the hand-over. */
export interface MadeAccess extends GiveAccessData, GiveAccessResult {
  /** What the key could do before; absent for a new key. */
  before?: { read: string[]; write: string[] };
  /** A deleted key may have had the same id, and calls of its own. */
  madeAt?: Date;
  level: AccessLevel;
  hasTables: boolean;
  tables: string[];
  /** Those of `tables` that are only read. */
  readOnly: string[];
  everyTable: boolean;
  /** What else of the API it may use. */
  parts: Record<Part, AccessLevel>;
  /** A GET the key can make, below /api/v2. */
  call: string | null;
  /** "members.ssn": personal columns whose values the key gets as they are. */
  exposed: string[];
  /** Tables it was not given, those with personal data first. */
  refused?: string[];
  /** The tables with personal data that were given, where the server can mask
   *  a single key. */
  personal?: RecordTable[];
  /** Everything that its role allows by now. */
  rows: AccessRow[];
  agent: boolean;
  server?: McpServer;
  limit: { rate: number; period: Period } | null;
}

interface RecordAnswer {
  table: RecordTable;
  answer: Answer;
}

/** What the server answers to a write without a record. */
const NO_RECORD = 400;
/** How often to look for the first call where the server lists calls. */
const POLL_MS = 3000;

/** One call of the test: `closed` reads a table the key was not given, `write`
 *  must be refused and `mayWrite` let in. Both are sent without a record. */
interface Check {
  does: 'read' | 'write' | 'mayWrite' | 'closed';
  /** Null for an API without tables. */
  table: string | null;
  status: number;
  /** What came back. */
  body?: unknown;
  /** Its personal columns that came as they are stored. */
  real?: string[];
}

interface TestResult {
  checks: Check[];
  at: Date;
}

interface Line {
  /** See `.df-square` in _base.scss. */
  light: 'ok' | 'warn' | 'open' | 'idle';
  /** Below `giveAccess`. */
  key: string;
  params?: Record<string, unknown>;
}

/** A line about one call, with the answer to read below it. */
interface CheckLine extends Line {
  /** Empty for an answer without a body. */
  json: string;
  covered: boolean;
}

/** A call that has to be refused is well when it was. */
function lineOf({ does, table, status }: Check): Line {
  const params = { table, status };
  const light = lightOf(status);
  if (does === 'mayWrite') {
    // The role is asked first. Only then the server misses the record.
    const allowed = light === 'ok' || status === NO_RECORD;
    return allowed
      ? { light: 'ok', key: 'test.check.mayWrite.ok', params }
      : {
          light,
          key: `test.check.write.${light === 'open' ? 'refused' : 'other'}`,
          params,
        };
  }
  const says = light === 'ok' ? 'ok' : light === 'open' ? 'refused' : 'other';
  if (does === 'read') {
    return {
      light,
      key: `test.check.${table ? 'read' : 'call'}.${says}`,
      params,
    };
  }
  return light === 'open'
    ? { light: 'ok', key: `test.check.${does}.refused`, params }
    : { light: 'warn', key: `test.check.${does}.let`, params };
}

function worst(lights: Array<Line['light']>): Line['light'] {
  return (
    (['open', 'warn', 'ok'] as const).find(l => lights.includes(l)) ?? 'ok'
  );
}

function lightOf(status: number): 'ok' | 'warn' | 'open' {
  if (status < 400) return 'ok';
  return status === 401 || status === 403 ? 'open' : 'warn';
}

/** "14:02", in the reader's own time. */
function timeOf(at: Date): string {
  return at.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

/**
 * The second face of "Give access": the key with a working call, a text to
 * hand over, and a line that waits for the first call to arrive.
 */
@Component({
  selector: 'df-access-ready',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-access-ready.component.html',
  styleUrls: ['./df-access-ready.component.scss'],
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatSelectModule,
    RouterLink,
    TranslocoPipe,
    DfCallerValuesComponent,
    DfCallsComponent,
    DfCopyTextsComponent,
  ],
})
export class DfAccessReadyComponent implements OnInit {
  @Input({ required: true }) made!: MadeAccess;
  @Output() done = new EventEmitter<void>();

  private http = inject(HttpClient);
  private paid = inject(DfPaidReadsService);
  private callers = inject(DfCallersService);
  private columns = inject(DfPersonalColumnsService);
  private calls = inject(DfCallsService);
  private clipboard = inject(Clipboard);
  private transloco = inject(TranslocoService);
  private router = inject(Router);
  private codes = inject(DfStatusCodesService);
  private server = inject(DfServerAddressService);
  private records = inject(DfWriteSampleService);
  private record: { table: string; body: string } | null = null;
  private ref = inject(MatDialogRef);
  private destroyRef = inject(DestroyRef);

  readonly maskingLink = `/${ROUTES.API_SECURITY}/${ROUTES.DATA_MASKING}`;
  /** Whose values these are. */
  who: Who = { key: 0 };
  /** What to run or hand over; empty for an agent that cannot use a key. */
  texts: CopyText[] = [];
  /** "Schema (read), Stored procedures (run)"; empty without any. */
  also = '';

  readonly copied = signal<'key' | 'failed' | null>(null);
  readonly testing = signal(false);
  readonly test = signal<TestResult | 'noAnswer' | null>(null);
  /** What the test reads; null for an API without tables. */
  readonly table = signal<string | null>(null);
  readonly limitState = signal<'saving' | 'set' | 'failed' | null>(null);
  readonly first = signal<FirstCall>(NO_CALL);
  /** Calls are reported here, so waiting for one makes sense. */
  readonly watching = signal(false);
  /** The key was used, and the server lists its calls. */
  readonly arrived = signal(false);
  readonly callsVersion = signal(0);
  readonly named: Named[] = ['key'];
  /** Tests from here have their own line. */
  callFilter: CallFilter = {};
  /** By the settings that the server confirmed. */
  readonly exposed = signal<string[]>([]);
  /** What the server says of all it can read, which can be more than was
   *  ticked here: a key that names the same record comes masked as well. */
  private given?: GivenColumns;
  readonly lacks = signal<'reading' | 'failed' | null>('reading');
  readonly again = new Subject<true>();
  /** What it may use, as a file for whoever builds with it. */
  files: NamedFile[] = [];
  /** What the key really got, by table. */
  readonly got = signal<ReadonlyMap<string, RecordAnswer>>(new Map());
  private listed = signal(false);
  /** The table of the last test, which the command reads as well. */
  private sampled: string | null = null;
  /** Nobody to send it to yet, so calling it from here comes first. */
  private get alone(): boolean {
    return (
      this.made.serviceName.startsWith(SAMPLE_NAME) ||
      (this.server.localPage && !this.server.address())
    );
  }
  /** Somebody asked about one table, so no other one is tried. */
  private tableByHand = false;
  private newest = 0;

  private get personal(): RecordTable[] {
    return this.made.personal ?? [];
  }

  ngOnInit(): void {
    const [, shown] = /\/_table\/([^?]+)/.exec(this.made.call ?? '') ?? [];
    this.table.set(shown ? decodeURIComponent(shown) : null);
    this.who = { key: this.made.keyId };
    this.exposed.set(this.made.exposed);
    this.files = this.made.agent
      ? []
      : [
          {
            service: this.made.serviceName,
            label: this.made.serviceLabel || this.made.serviceName,
            withTables: this.made.hasTables,
            key: { name: this.made.keyName, rows: this.made.rows },
            who: this.who,
          },
        ];
    this.write();
    // Whether others can reach it decides what comes first.
    this.server
      .load()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.write());
    this.readGiven();
    this.readRecord();
    this.setLimit();
    // Whoever hands it over knows by then that it works. A call to something
    // that is no table may do more than read.
    if (this.table()) {
      this.paid
        .waiting([this.made.serviceName])
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(waiting => !waiting.length && this.sendTest());
    }
    // Calls of a key that was in use before say nothing about this change.
    if (this.made.before) return;
    this.callers
      .watch(this.made.keyId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: caller => this.note(caller),
        error: () => this.watching.set(this.listed()),
      });
    this.watchCalls();
  }

  private readGiven(): void {
    this.again
      .pipe(
        startWith(true),
        switchMap(() => {
          this.lacks.set('reading');
          // What was kept from before does not know this key.
          return this.columns.given(this.who, this.made.rows, true).pipe(
            catchError(() => {
              this.lacks.set('failed');
              return EMPTY;
            })
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(given => {
        this.given = given.get(this.made.serviceName);
        this.lacks.set(null);
        this.write();
      });
  }

  /** What was ticked by its name alone is in no scan, so it is not in the
   *  answer of the server. */
  private valueLists(): [MaskedPlace[], string[]] {
    const masked = maskedOf(this.given?.masked);
    const known = masked.map(({ place }) => place);
    const real = placesOf(this.given?.real);
    const exposed = this.exposed();
    return [
      [
        ...masked,
        ...maskedNames(this.personal).filter(
          ({ place }) => ![...exposed, ...known, ...real].includes(place)
        ),
      ],
      [...real, ...exposed.filter(p => ![...known, ...real].includes(p))],
    ];
  }

  /** The list of calls has the call itself, sooner than the usage report. */
  private watchCalls(): void {
    const { keyId, madeAt } = this.made;
    this.callFilter = {
      appId: keyId,
      console: false,
      ...(madeAt && { since: madeAt }),
    };
    timer(0, POLL_MS)
      .pipe(
        filter(() => !document.hidden),
        exhaustMap(() =>
          this.calls
            .calls({ ...this.callFilter, limit: 1 })
            .pipe(catchError(() => EMPTY))
        ),
        takeWhile(page => !!page),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(page => {
        this.listed.set(true);
        this.watching.set(true);
        const id = page?.rows[0]?.id ?? 0;
        if (id <= this.newest) return;
        this.newest = id;
        this.callsVersion.update(version => version + 1);
        if (this.arrived()) return;
        this.arrived.set(true);
        systemWrites$.next(URLS.ACCESS_USAGE);
      });
  }

  /** A link was followed here, not in another tab. */
  leave(event: MouseEvent): void {
    const link = (event.target as HTMLElement).closest('a[href]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey) return;
    this.done.emit();
  }

  /** The role exists only now, and a limit belongs to one role. */
  setLimit(): void {
    const { limit, keyName, roleId } = this.made;
    if (!limit || this.limitState() === 'saving') return;
    this.limitState.set('saving');
    this.http
      .post(
        URLS.LIMITS,
        {
          resource: [
            {
              name: `${keyName}, ${limit.rate} a ${limit.period}`,
              type: 'instance.role',
              role_id: roleId,
              rate: limit.rate,
              period: limit.period,
              is_active: true,
            },
          ],
        },
        { context: silent() }
      )
      .subscribe({
        next: () => this.limitState.set('set'),
        error: () => this.limitState.set('failed'),
      });
  }

  chooseTable(table: string): void {
    this.tableByHand = true;
    this.table.set(table);
    this.test.set(null);
  }

  private pathOf(table: string): string {
    return `${encodeURIComponent(this.made.serviceName)}/_table/${encodeURIComponent(table)}`;
  }

  /** One call with the new key alone, as an app would make it. */
  private async ask(
    path: string,
    method = 'GET',
    table = ''
  ): Promise<Pick<Check, 'status' | 'body' | 'real'>> {
    const { keyId, apiKey, before } = this.made;
    // Not through HttpClient, which would add the session of this person.
    const answer = await fetch(`${BASE_URL}/${path}`, {
      method,
      headers: {
        ...(await firstValueFrom(consoleMark())),
        [API_KEY_HEADER]: apiKey,
        ...(method !== 'GET' && { 'Content-Type': 'application/json' }),
      },
      // No record, so it writes nothing.
      ...(method !== 'GET' && { body: '{"resource":[]}' }),
      credentials: 'omit',
      cache: 'no-store',
    });
    const { status } = answer;
    const personal = this.personal.find(({ name }) => name === table);
    const body = await answer.json().catch(() => null);
    let real: string[] = [];
    if (personal && answer.ok) {
      const { fields = [], partial } = readMaskingNotice(answer.headers) ?? {};
      const row = body?.resource?.[0] ?? null;
      const of = (row: Answer['row']) => ({
        status,
        row,
        masked: fields,
        partial,
      });
      this.got.update(got =>
        new Map(got).set(table, { table: personal, answer: of(row) })
      );
      const rows: Answer['row'][] = body?.resource ?? [];
      real = [...new Set(rows.flatMap(row => cameReal(of(row), personal)))];
    }
    noteOwnCall(keyId, status, method === 'GET' && !before);
    this.first.update(first => afterOwnCall(first, status, knowsTests()));
    return { status, body, real };
  }

  /** What the key may do, and what must be refused: "can only read" is a
   *  promise, so the server is asked. */
  async sendTest(): Promise<void> {
    if (this.testing() || !this.made.call) return;
    this.testing.set(true);
    if (
      this.table() &&
      !(await firstValueFrom(this.paid.ask([this.made.serviceName])))
    ) {
      return this.testing.set(false);
    }
    const checks: Check[] = [];
    try {
      for (const { does, table } of this.plan()) {
        const path = table ? this.pathOf(table) : this.made.call;
        checks.push({
          does,
          table,
          ...(does === 'write' || does === 'mayWrite'
            ? await this.ask(path, 'POST')
            : await this.ask(
                table ? `${path}?limit=5` : path,
                'GET',
                table ?? ''
              )),
        });
      }
      this.test.set({ checks, at: new Date() });
      this.sampled = this.table();
      this.write();
    } catch {
      this.test.set('noAnswer');
    }
    this.testing.set(false);
  }

  private isRefused(table: string): boolean {
    return !!this.made.refused?.includes(table);
  }

  private readonly plan = computed((): Array<Omit<Check, 'status'>> => {
    const table = this.table();
    if (!table) return [{ does: 'read', table }];
    if (this.isRefused(table)) return [{ does: 'closed', table }];
    const locked = this.lockedTable();
    const [closed] = this.made.refused ?? [];
    const writes = this.changes(table)
      ? table
      : !this.tableByHand && this.made.tables.find(name => this.changes(name));
    return [
      // The most that it may do comes first.
      ...(writes ? [{ does: 'mayWrite' as const, table: writes }] : []),
      { does: 'read', table },
      ...(locked ? [{ does: 'write' as const, table }] : []),
      ...(closed ? [{ does: 'closed' as const, table: closed }] : []),
    ];
  });

  private changes(table: string): boolean {
    const { level, readOnly } = this.made;
    return level !== 'read' && !readOnly.includes(table);
  }

  /** The table of the test, when the key may read and not change it. */
  private lockedTable(): string | undefined {
    const { before } = this.made;
    const table = this.table();
    // What else a key could do before is not this form's promise.
    if (before || !table) return undefined;
    return this.changes(table) ? undefined : table;
  }

  private note(caller: Caller): void {
    // Without a count, the test call hides the first real one.
    this.watching.set(
      this.listed() ||
        (!!caller.usageKnown && (caller.calls !== null || !this.first().own))
    );
    // While the test call runs it cannot be told from the first real one.
    if (this.testing()) return;
    const before = this.first().arrivedAt;
    this.first.update(first =>
      readCall(first, ofThisKey(caller, this.made.madeAt), new Date())
    );
    if (!before && this.first().arrivedAt) {
      systemWrites$.next(URLS.ACCESS_USAGE);
    }
  }

  /** The answer of the server; what came before says nothing any more. */
  noteValues({ now }: ValuesChanged): void {
    const { keyId, serviceName } = this.made;
    this.exposed.set([
      ...new Set(
        this.personal.flatMap(({ name, columns, unscanned }) => {
          const gets = columnsFor(
            now,
            { key: keyId },
            serviceName,
            name,
            columns.map(c => ({ name: c.name, byName: unscanned }))
          );
          return columns
            .map(c => c.name)
            .filter(column => gets.get(column) !== 'masked')
            .map(column => `${name}.${column}`);
        })
      ),
    ]);
    this.got.set(new Map());
    this.again.next(true);
  }

  /** What the key gets of the personal columns: by the answer where there is
   *  one, else by the settings. */
  readonly valuesLine = computed<Line | null>(() => {
    const { keyName: name } = this.made;
    const personal = this.personal.flatMap(({ columns }) => columns);
    const exposed = this.exposed();
    // What was decided since counts, not what was asked for before.
    const real = this.personal.flatMap(({ name: table, columns }) => {
      const got = this.got().get(table);
      return got?.answer.row
        ? cameReal(got.answer, got.table)
            .filter(column => columns.some(c => c.name === column))
            .map(column => `${table}.${column}`)
        : [];
    });
    const names = exposed.length ? exposed : real;
    if (names.length) {
      return {
        light: 'open',
        key: names.length > 1 ? 'exposedMany' : 'exposedOne',
        params: { count: names.length, first: names[0], name },
      };
    }
    return personal.length
      ? { light: 'ok', key: 'values.set', params: { name } }
      : null;
  });

  copyKey(): void {
    this.copied.set(this.clipboard.copy(this.made.apiKey) ? 'key' : 'failed');
  }

  openMcp(): void {
    const { server, serviceName, roleId } = this.made;
    // The page behind hears about the new key before it is left.
    this.ref
      .afterClosed()
      .subscribe(() =>
        this.router.navigate(
          ['/', ROUTES.AI, ROUTES.AI_MCP, server?.id ?? ROUTES.CREATE],
          server ? {} : { queryParams: { service: serviceName, role: roleId } }
        )
      );
    this.done.emit();
  }

  readonly live = computed<Line>(() => {
    const { arrivedAt, status, refusedAt } = this.first();
    const name = this.made.keyName;
    // Where single calls are listed, the count adds nothing: it can hold calls
    // from before.
    if (this.listed())
      return { light: 'warn', key: 'waiting', params: { name } };
    if (arrivedAt) {
      return {
        light: status === null ? 'ok' : lightOf(status),
        key: status === null ? 'arrived' : 'arrivedStatus',
        params: {
          name,
          api: this.made.serviceLabel || this.made.serviceName,
          status,
          time: timeOf(arrivedAt),
        },
      };
    }
    return refusedAt
      ? { light: 'open', key: 'refused', params: { time: timeOf(refusedAt) } }
      : { light: 'warn', key: 'waiting', params: { name } };
  });

  /** Said beside the button: what it sends, or that it was sent. */
  readonly testLine = computed<Line>(() => {
    const test = this.test();
    if (this.testing()) return { light: 'warn', key: 'test.sending' };
    if (test === 'noAnswer') return { light: 'open', key: 'test.noAnswer' };
    if (test) {
      return {
        light: worst(test.checks.map(check => lineOf(check).light)),
        key: 'test.done',
        params: { time: timeOf(test.at) },
      };
    }
    const plan = this.plan();
    const named = (what: Check['does']) =>
      plan.find(({ does }) => does === what)?.table;
    const reads = named('read');
    const closed = named('closed');
    if (!reads && !closed) return { light: 'idle', key: 'test.none' };
    return {
      light: 'idle',
      key: `test.sends.${plan.map(({ does }) => does).join('_')}`,
      params: { table: reads ?? closed, closed, write: named('mayWrite') },
    };
  });

  /** Personal values in the answers are covered until somebody asks. */
  readonly uncovered = signal(false);

  /** One line for each call of the test. */
  readonly checkLines = computed<CheckLine[]>(() => {
    const test = this.test();
    if (!test || test === 'noAnswer' || this.testing()) return [];
    const open =
      this.uncovered() || this.made.serviceName.startsWith(SAMPLE_NAME);
    return test.checks.map(check => {
      const real = open ? [] : (check.real ?? []);
      return {
        ...lineOf(check),
        json: jsonText(check.body, new Set(real)),
        covered: real.length > 0,
      };
    });
  });

  trackByName = (_: number, name: string) => name;
  trackByIndex = (index: number) => index;

  get refused(): string[] {
    return this.made.refused ?? [];
  }

  /** For the example that adds a record: a table it may add to. */
  private readRecord(): void {
    const table = this.made.tables.find(name => this.changes(name));
    if (!table || this.made.agent) return;
    this.records
      .body(this.made.serviceName, table)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(body => {
        this.record = body ? { table, body } : null;
        this.write();
      });
  }

  private addText(origin: string): CopyText[] {
    if (!this.record) return [];
    const { table, body } = this.record;
    const url = `${origin}${BASE_URL}/${this.pathOf(table)}`;
    const text = curlWrite(url, this.made.apiKey, body);
    return [{ id: 'write', text, changes: table }];
  }

  private write(): void {
    const { made } = this;
    const origin = shareOrigin();
    const key = made.apiKey;
    const mcpUrl = made.server && `${origin}/mcp/${made.server.name}`;
    const curl = made.call
      ? curlFor(`${origin}${BASE_URL}/${made.call}`, API_KEY_HEADER, key)
      : '';
    const client =
      made.agent && made.server?.takesKeys
        ? `claude mcp add --transport http ${made.server.name} ${mcpUrl} \\\n` +
          `  --header "${API_KEY_HEADER}: ${key}"`
        : '';

    const translate = (key: string, params?: Record<string, unknown>) =>
      this.transloco.translate<string>(key, params);
    const t = (name: string, params?: Record<string, unknown>) =>
      translate(`giveAccess.developer.${name}`, params);
    // For a key that has only a part of the API, this one lists no calls.
    const whole =
      !made.before && grantRows(made).some(row => row.component === '*');
    const service = encodeURIComponent(made.serviceName);
    const { read = [], write = [] } = made.before ?? {};
    const newlyChanged = made.tables.filter(
      name => made.level !== 'read' && !made.readOnly.includes(name)
    );
    // All that the key can do, not only what is new.
    const changed = made.before
      ? [...new Set([...write, ...newlyChanged])]
      : made.tables.filter(name => !made.readOnly.includes(name));
    const onlyRead = made.before
      ? [...new Set([...read, ...made.tables])].filter(
          name => !changed.includes(name)
        )
      : made.readOnly;
    const mixed = onlyRead.length > 0;
    const level = made.before && made.level === 'read' ? 'change' : made.level;
    const tables =
      made.everyTable && !mixed ? t('everyTable') : changed.join(', ');
    const readOnly =
      made.everyTable && mixed ? t('everyTable') : onlyRead.join(', ');
    this.also = PARTS.filter(part => made.parts[part] !== 'none')
      .map(
        part =>
          `${this.transloco.translate(`giveAccess.part.${part}`)} (${this.transloco
            .translate(partLevelKey(part, made.parts[part]))
            .toLowerCase()})`
      )
      .join(', ');
    const developer = [
      `${made.keyName}: ${made.serviceLabel || made.serviceName}`,
      '',
      ...(made.server?.takesKeys && made.agent
        ? [`${t('mcp')}: ${mcpUrl}`]
        : []),
      `${t('baseUrl')}: ${origin}${BASE_URL}/${service}`,
      ...(isLocalAddress(new URL(origin).hostname)
        ? [t('local', { origin })]
        : []),
      `${t('header')}: ${API_KEY_HEADER}: ${key}`,
      ...(readOnly ? [`${t('tables.read')}: ${readOnly}`] : []),
      ...(tables
        ? [`${t(`tables.${level}`)}: ${tables}`]
        : made.hasTables
          ? []
          : [t(`access.${made.level}`)]),
      ...(this.also ? [`${t('also')}: ${this.also}`] : []),
      ...valueLines(...this.valueLists(), translate),
      ...limitLines(made.limit && [made.limit], translate),
      ...(whole
        ? [`${t('docs')}: ${origin}${BASE_URL}/api_docs/${service}`]
        : []),
      ...answerLines(!!made.limit, translate, this.codes.active()),
      ...(curl ? ['', curl] : []),
      ...(client ? ['', client] : []),
    ].join('\n');
    // The message keeps a call that is answered; here it is the one tested.
    const path = this.sampled
      ? `${this.pathOf(this.sampled)}?limit=5`
      : made.call;
    const url = path && `${origin}${BASE_URL}/${path}`;
    const about = this.sampled ?? undefined;
    const others: CopyText = { id: 'developer', text: developer };
    const own: CopyText[] = url
      ? [
          { id: 'curl', text: curlFor(url, API_KEY_HEADER, key), about },
          ...this.addText(origin),
          { id: 'javascript', text: fetchFor(url, key), url, about },
        ]
      : [];
    const texts: CopyText[] = made.agent
      ? [{ id: 'client', text: client }]
      : this.alone
        ? [...own, others]
        : [others, ...own];
    this.texts =
      made.agent && !client
        ? []
        : [
            ...texts.filter(({ text }) => text),
            ...(made.agent
              ? [{ id: 'developer' as const, text: developer }]
              : []),
          ];
  }
}
