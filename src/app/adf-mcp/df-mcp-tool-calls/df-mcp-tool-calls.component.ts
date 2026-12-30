/**
 * What agents did on this server, one tool call after the other, each with the
 * data calls it led to. Takes no room where the server keeps no such record.
 */
import { NgFor, NgIf, SlicePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Observable, Subscription, catchError, map, of, switchMap } from 'rxjs';
import { countText } from 'src/app/shared/calls/call-counts';
import {
  askedFor,
  ending,
  noneSince,
  personalWords,
  recordedSince,
} from 'src/app/shared/calls/call-words';
import type {
  Call,
  CallFilter,
  NoRows,
  Page,
  Outcome,
  ToolCall,
} from 'src/app/shared/calls/calls.types';
import {
  DfCallsComponent,
  chooseTests,
  testsShown,
} from 'src/app/shared/calls/df-calls.component';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { DfFoundNothingComponent } from 'src/app/shared/calls/df-found-nothing.component';
import { inText, shortTime, zoneText } from 'src/app/shared/calls/when';
import { factOf } from '../mcp-try';
import { isPreviewId, isTestId, ownToolCalls } from '../own-tool-calls';

type Ending = '' | 'refused' | 'failed';
/** A refusal by the role is kept as an error by some servers. */
const ASKED: Record<Exclude<Ending, ''>, Outcome[]> = {
  refused: ['refused', 'limited', 'failed'],
  failed: ['failed'],
};

interface DataCall {
  path: string;
  asked: string;
  ending: string;
  /** "3 columns masked", "as stored: ssn" */
  values: string;
  /** The covered columns because of which it gave no rows. */
  noRows: NoRows | null;
}

interface Row {
  id: number;
  tool: string;
  who: string;
  ending: string;
  when: string;
  /** What was refused or went wrong. */
  error: string;
  /** What was asked for, where no data call came of it. */
  asked: string;
  /** What the model read, where that is not what `error` says. */
  told: string;
  /** Names of the arguments, where the data calls do not say more. */
  args: string;
  calls: DataCall[];
  /** Answered, and nothing says from which data. */
  unknown: boolean;
  preview: boolean;
  /** Data calls drawn so far. */
  shown: number;
  /** Finds the data calls in the list of calls, with addresses, personal
   *  columns and reasons. Only those without an answer, where there are any:
   *  a refused one can be allowed there. Null: nothing to find. */
  filter: CallFilter | null;
  /** What opens them is called. */
  opens: 'Reason' | 'Details';
}

export interface ToolCounts {
  tools: number;
  calls: number;
  /** There are more of either than were counted. */
  moreTools: boolean;
  moreCalls: boolean;
}

const FIRST = 8;
const NEXT = 30;
/** As many tests as are looked for behind one page. */
const TESTS = 200;
/** Where the server says nothing itself, so that each has a reason. */
const WHY: Partial<Record<Outcome, string>> = {
  refused: 'The server did not record why it was refused.',
  limited: 'More calls than its limit allows.',
  failed: 'The server did not record what went wrong.',
};
const NO_ANSWER: Outcome[] = ['refused', 'limited', 'failed'];
/** One tool call can lead to dozens. */
const MOST_CALLS = 5;
const ENDINGS = {
  ok: 'Answered',
  refused: 'Refused',
  limited: 'Over the limit',
  failed: 'Failed',
};

/** What only newer servers write down. */
interface Refused {
  refusedService?: string | null;
  refusedTable?: string | null;
}
type LoggedTool = ToolCall & Refused & { arguments?: string[] | null };

@Component({
  selector: 'df-mcp-tool-calls',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    SlicePipe,
    MatButtonModule,
    DfCallsComponent,
    DfFoundNothingComponent,
  ],
  templateUrl: './df-mcp-tool-calls.component.html',
  styleUrls: [
    '../../shared/calls/calls-list.scss',
    './df-mcp-tool-calls.component.scss',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfMcpToolCallsComponent implements OnChanges, OnDestroy {
  readonly zone = zoneText();
  /** Only of this one; without it, of all. */
  @Input() server = '';
  /** Which of them, where the page around it has filters. */
  @Input() filter: CallFilter = {};
  /** The page has a headline for it. */
  @Input() bare = false;
  /** What an agent is called, where there can be several. */
  @Input() nameOf?: (call: ToolCall) => string;
  /** Raise it to read again. */
  @Input() version = 0;
  /** The page says already that nobody called. */
  @Input() quietWhenNone = false;
  /** How many tool calls there are, and how many calls to APIs they led to. */
  @Output() counted = new EventEmitter<ToolCounts>();
  state: 'loading' | 'ready' | 'failed' | 'gone' = 'loading';
  rows: Row[] = [];
  none = '';
  since = '';
  before: number | null = null;
  reading = false;
  olderFailed = false;
  opened: number | null = null;
  /** Only what was tried on these pages; that is nobody's use of the server. */
  @Input() tests = false;
  testCount = 0;
  private sums: ToolCounts | null = null;
  readonly ending = /\.?$/;
  /** At least so many; an older server does not count them. */
  testsMore = false;
  testsShown = testsShown();
  /** The tool call itself, when it came in through the REST API, is not one
   *  of its data calls. */
  readonly notItself = ({ service }: Pick<Call, 'service'>): boolean =>
    // Written down in small letters, whatever the server is called.
    service.toLowerCase() !== this.server.toLowerCase();

  /** Only those with this ending; the page around it can have its own choice. */
  only: Ending = '';
  readonly choices: Array<{ is: Ending; text: string }> = [
    { is: '', text: 'All' },
    { is: 'refused', text: 'Refused' },
    { is: 'failed', text: 'Failed' },
  ];

  private calls = inject(DfCallsService);
  private cdr = inject(ChangeDetectorRef);
  private asked = new Subscription();
  private counting = new Subscription();

  ngOnChanges({ server, version, filter }: SimpleChanges): void {
    if (server || version || filter) this.load();
  }

  ngOnDestroy(): void {
    this.asked.unsubscribe();
    this.counting.unsubscribe();
  }

  load(): void {
    this.asked.unsubscribe();
    this.reading = false;
    this.olderFailed = false;
    if (this.state !== 'ready') this.state = 'loading';
    this.cdr.markForCheck();
    this.asked = this.first().subscribe({
      next: ({ page, tests }) => {
        this.testCount = tests.count;
        this.testsMore = !!tests.count && tests.before !== null;
        this.state = page ? 'ready' : 'gone';
        if (page) {
          this.rows = [];
          this.add(page);
          this.count(page);
          this.none = this.only
            ? `No tool call ${this.only === 'refused' ? 'was refused' : 'failed'}${
                page.before === null ? '' : ' among the newest'
              }.`
            : noneSince({}, page).replace('calls', 'tool calls');
          // The date that the calls behind one of them give as well.
          const known = recordedSince(page);
          this.since = known
            ? `Data calls are recorded in full since ${inText(known)}.`
            : '';
        }
        this.cdr.markForCheck();
      },
      error: () => {
        this.state = 'failed';
        this.cdr.markForCheck();
      },
    });
  }

  choose(only: Ending): void {
    if (only === this.only) return;
    this.only = only;
    this.opened = null;
    this.load();
  }

  showTests(shown: boolean): void {
    this.testsShown = shown;
    chooseTests(shown);
  }

  readOlder(): void {
    if (this.reading || this.before === null) return;
    this.reading = true;
    this.olderFailed = false;
    const done = (page: Page<ToolCall> | null) => {
      this.reading = false;
      if (page) this.add(page);
      else this.olderFailed = true;
      this.cdr.markForCheck();
    };
    this.asked = this.read({ before: this.before, limit: NEXT }).subscribe({
      next: done,
      error: () => done(null),
    });
  }

  private read(paging: CallFilter): Observable<Page<ToolCall> | null> {
    const { since, until, appId, userId, roleId, traceId, clientIp, outcome } =
      this.filter;
    return this.calls.tools(this.server, {
      since,
      until,
      appId,
      userId,
      roleId,
      traceId,
      clientIp,
      outcome: this.only ? ASKED[this.only] : outcome,
      ...paging,
      console: this.tests,
    });
  }

  /** The first page and how many tests there are beside it. */
  private first(): Observable<{
    page: Page<ToolCall> | null;
    tests: Pick<Page<ToolCall>, 'before'> & { count: number };
  }> {
    const none = { count: 0, before: null };
    return this.read({
      limit: FIRST,
      ...(!this.tests && { counts: true }),
    }).pipe(
      switchMap(page => {
        if (!page || this.tests) return of({ page, tests: none });
        const { totals } = page;
        if (totals) {
          return of({
            page,
            tests: { count: totals.test?.all ?? 0, before: null },
          });
        }
        return this.calls
          .tools(this.server, { console: true, limit: TESTS })
          .pipe(
            catchError(() => of(null)),
            map(tried => ({
              page,
              tests: {
                count: tried?.rows.filter(isTest).length ?? 0,
                before: tried?.before ?? null,
              },
            }))
          );
      })
    );
  }

  private add(page: Page<ToolCall>): void {
    const { rows, before } = page;
    const now = new Date();
    const known = recordedSince(page);
    this.before = before;
    this.rows = [
      ...this.rows,
      ...rows
        // An older server sends both.
        .filter(call => isTest(call) === this.tests && this.fits(call))
        .map((call): Row => {
          const made = call.calls.filter(this.notItself);
          const bad = made.some(({ outcome }) => outcome !== 'ok');
          const told = call.error ?? '';
          const error =
            refusedOf(call) ||
            factOf(told) ||
            (mayNot(call) ? 'The role may not do this.' : told) ||
            // The data calls behind it say it, and have the reason.
            (bad ? '' : (WHY[call.outcome] ?? ''));
          // The data calls below it say it themselves.
          const asked =
            call.asked && !made.length
              ? askedFor({ query: call.asked, verb: 'GET' })
              : '';
          return {
            id: call.id,
            tool: call.tool,
            who: this.nameOf?.(call) ?? whoOf(call),
            ending: ENDINGS[endingOf(call)],
            preview: isPreviewId(call.traceId),
            when: shortTime(call.at, now, true),
            error,
            asked,
            args: call.outcome === 'ok' || asked ? '' : argumentsOf(call),
            told: told === error ? '' : told,
            calls: made.map(dataCall),
            shown: MOST_CALLS,
            // The foot speaks for those from before.
            unknown:
              call.outcome === 'ok' &&
              !made.length &&
              !(known && call.at < known),
            filter:
              call.traceId && made.length
                ? { traceId: call.traceId, ...(bad && { outcome: NO_ANSWER }) }
                : null,
            opens: bad ? 'Reason' : 'Details',
          };
        }),
    ];
  }

  /** Both numbers: beside each other, neither is taken for the other. */
  private count(page: Page<ToolCall>): void {
    this.sums = null;
    this.counting.unsubscribe();
    if (this.tests) return;
    const sum = ({ rows, before }: Page<ToolCall>) => {
      const own = rows.filter(call => !isTest(call) && this.fits(call));
      const all =
        this.only || this.filter.outcome || this.placed
          ? null
          : page.totals?.real;
      this.sums = {
        tools: all?.all ?? own.length,
        moreTools: !all && before !== null,
        calls: own.reduce(
          (n, { calls }) => n + calls.filter(this.notItself).length,
          0
        ),
        moreCalls: before !== null,
      };
      this.counted.emit(this.sums);
      this.cdr.markForCheck();
    };
    if (page.before === null) {
      sum(page);
      return;
    }
    this.counting = this.read({ limit: TESTS })
      .pipe(catchError(() => of(null)))
      .subscribe(more => sum(more ?? page));
  }

  /** "31 tool calls, 40 API calls" */
  get title(): string {
    if (this.only || !this.sums?.tools) return 'Tool calls';
    const { tools, calls, moreTools, moreCalls } = this.sums;
    const count = (n: number, more: boolean, what: string) =>
      `${countText(n, more)} ${what} ${n === 1 && !more ? 'call' : 'calls'}`;
    return `${count(tools, moreTools, 'tool')}, ${count(calls, moreCalls, 'API')}`;
  }

  private get placed(): boolean {
    return !!(this.filter.service || this.filter.table);
  }

  /** The server has no filter for the place. */
  private fits(call: ToolCall): boolean {
    const { calls } = call;
    if (this.only) {
      const refused = ['refused', 'limited'].includes(endingOf(call));
      if (refused !== (this.only === 'refused')) return false;
    }
    const { service, table } = this.filter;
    return (
      !(service || table) ||
      calls.some(
        call =>
          (!service || call.service === service) &&
          (!table || call.table === table)
      )
    );
  }

  /** The button goes away, so the keyboard goes on at the list. */
  showAll(row: Row, { target }: Event): void {
    row.shown = row.calls.length;
    (target as HTMLElement)
      .closest('.tool')
      ?.querySelector<HTMLElement>('.made')
      ?.focus();
  }

  readonly trackById = (_: number, { id }: Row): number => id;
  readonly trackByIndex = (i: number): number => i;
}

/** The table the role does not cover; it can be another than the one that was
 *  called, when related records were asked for. */
function refusedOf(call: LoggedTool): string {
  const made: Refused[] = [call, ...(call.calls as Refused[])];
  const at = made.find(m => m.refusedTable || m.refusedService);
  const what = [at?.refusedService, at?.refusedTable].filter(Boolean);
  return what.length ? `Not allowed for the role: ${what.join('/')}` : '';
}

const isTest = ({ console, traceId }: ToolCall): boolean =>
  console ?? (isTestId(traceId) || (!!traceId && ownToolCalls().has(traceId)));

/** The server says in words that the role was the reason. */
const mayNot = ({ outcome, error }: ToolCall): boolean =>
  outcome === 'failed' &&
  /^(Permission Error|Not allowed)\b/i.test(error ?? '');

const endingOf = (call: ToolCall): Outcome =>
  mayNot(call) ? 'refused' : call.outcome;

function argumentsOf({ arguments: names }: LoggedTool): string {
  return names?.length ? `Arguments: ${names.join(', ')}` : '';
}

/** "Claude, with Loan agent"; a client without a name goes by its key. */
function whoOf({ client, caller }: ToolCall): string {
  return client && caller && client !== caller
    ? `${client}, with ${caller}`
    : (client ?? caller ?? 'Unknown client');
}

function dataCall(made: ToolCall['calls'][number]): DataCall {
  const call = made as Call;
  const { verb, service, table } = made;
  return {
    path: `${verb} ${[service, table].filter(Boolean).join('/')}`,
    // Without a table it was a list of names or a description.
    asked: call.byTool ? 'made by the tool' : table ? askedFor(call) : '',
    ending: ending({ id: '', calls: [call], last: call }),
    values: personalWords([call]),
    noRows: made.noRows ?? null,
  };
}
