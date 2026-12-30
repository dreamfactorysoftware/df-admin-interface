import { NgClass, NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogRef } from '@angular/material/dialog';
import { Params, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  EMPTY,
  Observable,
  Subscription,
  catchError,
  exhaustMap,
  filter,
  forkJoin,
  map,
  of,
  switchMap,
  take,
  timer,
} from 'rxjs';
import type { Caller } from '../access/access.types';
import {
  AllowChoice,
  DfAllowTableService,
} from '../access/df-allow-table.service';
import { AiAgent, agentOf } from '../access/ai-agents';
import { allowWord } from '../access/allow-columns';
import type { Picks } from '../access/column-picks';
import { DfAiAgentsService } from '../access/df-ai-agents.service';
import { DfAllowValuesComponent } from '../access/df-allow-values.component';
import type { Values } from '../access/real-values';
import type { Way } from '../access/what-arrives';
import { DfCallersService } from '../access/df-callers.service';
import { DfSkeletonComponent } from '../components/df-skeleton/df-skeleton.component';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { normalizeError } from '../utilities/app-error';
import { activityParams } from './activity-params';
import {
  CallGroup,
  Now,
  askedFor,
  callerName,
  codeWords,
  ending,
  groupCalls,
  groupId,
  groupReason,
  actionWords,
  isKept,
  isLookUp,
  isStranger,
  isMade,
  joinBursts,
  knownSince,
  againWords,
  byAgent,
  needsLook,
  noneSince,
  nowFor,
  pathOf,
  personBeside,
  personalAsked,
  personalIn,
  personalWords,
  reasonOf,
  recordedSince,
  refusedByRole,
  turnedDown,
  within,
} from './call-words';
import type { Call, CallFilter, NoRows, Page, Used } from './calls.types';
import { DfAddressFactsService } from './df-address-facts.service';
import { DfCallContextService } from './df-call-context.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { DfCallsService } from './df-calls.service';
import { DfFoundNothingComponent } from './df-found-nothing.component';
import { DfCallLogComponent } from './df-call-log.component';
import { DfNoCallsComponent } from './df-no-calls.component';
import { DfAgentSwitchComponent } from './df-agent-switch.component';
import { Leaving, and, leavingWords } from './leaving';
import { inText, shortTime, zoneText } from './when';
import { Door, columnsDoor } from '../shell/doors';

export { activityParams };

/** What a page says itself, so that the lines leave it out. */
export type Named = 'key' | 'api';

interface Line {
  /** Said above the first line that is older than the record. */
  before?: string;
  id: string;
  group: CallGroup;
  who: string;
  what: string;
  /** Beside `what`, where that is a tool: the key it came with. */
  of: string;
  path: string;
  ending: string;
  when: string;
  /** One quiet fact beside the ending. */
  note: string;
  look: boolean;
}

/** One call inside an opened line. */
interface Detail {
  call: Call;
  at: string;
  path: string;
  asked: string;
  via: string;
}

/** The opened line. */
interface Opened {
  id: string;
  reason: string;
  /** The call whose lines in the log are looked up; null for one that went as
   *  it should. */
  log: number | null;
  /** Covered columns that kept records away, and where one sees what this
   *  caller gets of them. */
  noRows: NoRows | null;
  columns: Door | null;
  /** The agent's tool that made it. */
  agent: string;
  /** Who was signed in beside the key. */
  person: string;
  /** What is known of the addresses. */
  addresses: string[];
  details: Detail[];
  /** Calls that are in the line and not drawn yet. */
  more: number;
  showPath: boolean;
  /** Which personal columns went out, or else were asked for. */
  personal: string;
  /** Null while it is looked up whether anything can be decided here. */
  decision: Decision | null;
  /** Null where the page names the key, or it is gone. */
  keyLink: unknown[] | null;
  roleLink: unknown[] | null;
}

interface Decision {
  /** `none`: nothing to decide, `text` says why where that is not plain. */
  kind: 'allow' | 'role' | 'none';
  text: string[];
  kept: string;
  /** How the personal data of the table can go out; null = no choice. */
  choice: AllowChoice | null;
  /** The name of the key that gets it. */
  name: string;
  /** Something would be changed that holds personal data. */
  write?: boolean;
}

interface Waiting {
  id: string;
  /** Takes the change of the role back. */
  undo: () => Observable<unknown>;
  name: string;
  /** What the next call got. */
  text: string;
  ok: boolean | null;
}

const ALLOW = {
  masked: 'Allow, covered',
  real: 'Allow, real values',
  mixed: 'Allow',
};

const GROUPED = 200;
const SINGLE = 50;
const DETAILS = 10;
/** From here on the server writes a line about the time a call took. */
const LONG_MS = 5000;
/** One choice for every page that has a list. */
const TESTS_SHOWN = 'callsTestsShown';
/** Whether this browser shows tests in lists of calls. */
export const testsShown = (): boolean =>
  // Lists of tool calls wrote it as a word before.
  ['1', 'true'].includes(localStorage.getItem(TESTS_SHOWN) ?? '');
export const chooseTests = (show: boolean): void =>
  localStorage.setItem(TESTS_SHOWN, show ? '1' : '0');
const MOST_ADDRESSES = 3;
const POLL_MS = 3000;
/** After this somebody has gone home; the list can be read again by hand. */
const WAIT_MS = 15 * 60_000;
const USED_MS = 30 * 86_400_000;

const WRITING: Record<string, string> = {
  POST: 'add rows to',
  PUT: 'change every row of',
  PATCH: 'change every row of',
  DELETE: 'delete every row of',
};

/**
 * The calls the server wrote down, newest first; a line opens in place and a
 * refused call to a table can be allowed or kept refused there.
 *
 * Inputs
 * - `filter`  what to ask the server for (see CallFilter); pass a new object
 *             to read again.
 * - `only`    a test the server cannot do; it reads on until enough pass.
 * - `max`     so many lines and a link to Activity; 0 = all, with "Older".
 * - `named`   what the page names already: 'key', 'api'.
 * - `single`  starts in the order of time instead of equal ones together;
 *             calls that came in one go are one line there, too.
 * - `open`    the first line comes opened.
 * - `version` raise it to read again.
 *
 * Outputs
 * - `available`  false: this server keeps no such log and nothing is drawn, so
 *                the page shows what it can say without. True once it is read.
 * - `changed`    a role was changed here; read keys and roles again.
 */
@Component({
  selector: 'df-calls',
  standalone: true,
  imports: [
    NgClass,
    NgFor,
    NgIf,
    DfAgentSwitchComponent,
    NgTemplateOutlet,
    MatButtonModule,
    RouterLink,
    TranslocoPipe,
    DfAllowValuesComponent,
    DfCallLogComponent,
    DfFoundNothingComponent,
    DfNoCallsComponent,
    DfSkeletonComponent,
  ],
  templateUrl: './df-calls.component.html',
  styleUrls: ['./calls-list.scss', './df-calls.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfCallsComponent implements OnInit, OnChanges, OnDestroy {
  @Input() filter: CallFilter = {};
  @Input() only?: (call: Call) => boolean;
  @Input() max = 0;
  @Input() named: Named[] = [];
  @Input() single = false;
  @Input() open = false;
  @Input() version = 0;
  // Later: a missing log is known at once, while the page is being drawn.
  @Output() available = new EventEmitter<boolean>(true);
  @Output() changed = new EventEmitter<void>();
  /** Somebody chose to keep a call refused, or took that back. */
  @Output() kept = new EventEmitter<void>();
  /** Whether there is a line, each time the list is drawn. */
  @Output() filled = new EventEmitter<boolean>(true);

  private calls = inject(DfCallsService);
  private user = inject(DfUserDataService);
  private context = inject(DfCallContextService);
  private callers = inject(DfCallersService);
  private access = inject(DfAllowTableService);
  private snackbar = inject(DfSnackbarService);
  private agentList = inject(DfAiAgentsService);
  private cdr = inject(ChangeDetectorRef);
  private addressFacts = inject(DfAddressFactsService);
  /** A link would lead away from what the dialog shows. */
  private inDialog = !!inject(MatDialogRef, { optional: true });
  private transloco = inject(TranslocoService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  state: 'loading' | 'ready' | 'failed' | 'gone' = 'loading';
  /** Single calls instead of groups; the switch changes it. */
  singly = false;
  /** Some lines stand for more than one call, or would. */
  canGroup = false;
  lines: Line[] = [];
  opened: Opened | null = null;
  waiting: Waiting | null = null;
  none = '';
  /** What an empty list looks for instead; null = nothing. */
  nearestTo: CallFilter | null = null;
  /** The tests below an empty short list; null where tests are in it. */
  testsOf: CallFilter | null = null;
  testsShown = testsShown();
  /** What the numbers and the list cover. */
  note = '';
  older = false;
  reading = false;
  busy = false;
  /** How a yes lets personal data out. */
  values: Values = 'masked';
  picks: Picks = new Map();
  allLink: Params | null = null;
  olderFailed = false;

  private started = false;
  private rows: Call[] = [];
  /** `only` turned some down. */
  private leftOut = false;
  private page: Page<Call> = { rows: [], before: null };
  private keys = new Map<number, Caller>();
  private used: Used[] = [];
  private exists = new Map<string, boolean | null>();
  private reads = new Subscription();
  private poll = new Subscription();
  private opening = new Subscription();
  private agents: AiAgent[] = [];
  /** The line where a yes was taken back: no new one in the same place. */
  private undone: string | null = null;
  private agentsRead?: Subscription;

  ngOnInit(): void {
    this.started = true;
    this.singly = this.single;
    this.load();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.started) return;
    if (changes['single']) this.singly = this.single;
    if (changes['filter'] || changes['only'] || changes['version']) {
      this.load(!changes['filter'] && !changes['only']);
    } else if (this.state === 'ready') {
      this.draw();
    }
  }

  ngOnDestroy(): void {
    this.reads.unsubscribe();
    this.poll.unsubscribe();
    this.opening.unsubscribe();
    this.agentsRead?.unsubscribe();
  }

  /** `quietly`: the list stays on screen until the new one is there. */
  load(quietly = false): void {
    this.reads.unsubscribe();
    this.reads = new Subscription();
    this.olderFailed = false;
    this.reading = false;
    if (!quietly) {
      this.state = 'loading';
      this.close();
      this.stopWaiting();
    }
    this.cdr.markForCheck();
    this.reads.add(
      this.read().subscribe({
        next: page => {
          if (!page) {
            this.state = 'gone';
            this.available.emit(false);
          } else {
            this.page = page;
            this.rows = page.rows;
            this.state = 'ready';
            this.draw();
            this.compare();
            if (this.filter.agents) this.readAgents();
            this.available.emit(true);
            if (this.open && !this.opened && this.lines[0]) {
              this.toggle(this.lines[0]);
            }
          }
          this.cdr.markForCheck();
        },
        error: () => {
          // Nobody asked for this read, and what is on screen is still true.
          if (quietly && this.state === 'ready') return;
          this.state = 'failed';
          this.cdr.markForCheck();
        },
      })
    );
  }

  readOlder(): void {
    if (this.reading) return;
    this.reading = true;
    this.olderFailed = false;
    this.reads.add(
      this.read(this.page.before ?? undefined).subscribe({
        next: page => {
          this.reading = false;
          if (page) {
            this.page = { ...this.page, before: page.before };
            this.rows = [...this.rows, ...page.rows];
            this.draw();
            this.compare();
          } else {
            this.olderFailed = true;
          }
          this.cdr.markForCheck();
        },
        error: () => {
          this.reading = false;
          this.olderFailed = true;
          this.cdr.markForCheck();
        },
      })
    );
  }

  private read(before?: number): Observable<Page<Call> | null> {
    const { filter: asked, only: test } = this;
    if (before === undefined) this.leftOut = false;
    const only =
      test &&
      ((call: Call) => {
        const fits = test(call);
        this.leftOut ||= !fits;
        return fits;
      });
    const want = asked.limit ?? (this.single && !this.max ? SINGLE : GROUPED);
    return this.calls.collect(
      paging => this.calls.calls({ ...asked, ...paging }),
      want,
      { before, only }
    );
  }

  showTests(show: boolean): void {
    this.testsShown = show;
    chooseTests(show);
  }

  setSingly(singly: boolean): void {
    this.singly = singly;
    this.close();
    this.draw();
  }

  // ---- comparing with today -------------------------------------------------

  /** What the lines need to know about refused calls, and only then. */
  private compare(): void {
    const refused = this.rows.filter(refusedByRole);
    const known = this.rows.some(
      call => call.outcome === 'refused' && call.appId !== null
    );
    if (!known) return;
    const services = [...new Set(refused.map(call => call.service))];
    this.reads.add(
      forkJoin({
        keys: this.allKeys(),
        kept: this.context.loadKept(),
        used: refused.length
          ? this.calls
              .used({
                appId: this.filter.appId,
                service: services.length === 1 ? services[0] : undefined,
                since: new Date(Date.now() - USED_MS),
              })
              .pipe(catchError(() => of(null)))
          : of(null),
      }).subscribe(({ keys, used }) => {
        this.keys = keys;
        this.used = used ?? [];
        this.draw();
        this.checkTables();
      })
    );
  }

  private allKeys(fresh = false): Observable<Map<number, Caller>> {
    return this.callers.all(fresh).pipe(
      take(1),
      map(all => new Map(all.map(caller => [caller.keyId, caller]))),
      catchError(() => of(new Map<number, Caller>()))
    );
  }

  /** Whether the tables that a key keeps asking for exist. */
  private checkTables(): void {
    const wanted = new Map<string, Call>();
    for (const group of groupCalls(this.rows)) {
      const { last } = group;
      const id = tableId(last);
      if (
        !this.exists.has(id) &&
        // Asked as if it did, to see whether the answer matters.
        needsLook(group, { ...this.factsOf(last), exists: true })
      ) {
        wanted.set(id, turnedDown(last) ?? last);
      }
    }
    if (!wanted.size) return;
    this.reads.add(
      forkJoin(
        [...wanted.values()].map(call =>
          this.context
            .exists(call.service, call.table as string)
            .pipe(map(exists => this.exists.set(tableId(call), exists)))
        )
      ).subscribe(() => this.draw())
    );
  }

  private nowOf(call: Call): Now {
    return nowFor(call, this.callerOf(call));
  }

  /** The key of a call, as it is now. */
  private callerOf({ appId, keyDeleted }: Call): Caller | undefined {
    return appId === null || keyDeleted ? undefined : this.keys.get(appId);
  }

  private factsOf(call: Call) {
    return {
      now: this.nowOf(call),
      kept: this.context.kept().some(kept => isKept(kept, call)),
      used: this.used,
      exists: this.exists.get(tableId(call)) ?? null,
      today: new Date(),
    };
  }

  // ---- drawing --------------------------------------------------------------

  private draw(): void {
    const now = new Date();
    const groups = groupCalls(this.rows);
    const grouped = groups.length < this.rows.length;
    // A short list on another page leads to Activity, where the switch is.
    this.canGroup = grouped && !this.max && !this.filter.slow;
    const looks = new Map(
      groups.map(group => [
        group.id,
        needsLook(group, this.factsOf(group.last)),
      ])
    );
    const { slow } = this.filter;
    // Neighbours by length did not come in one go.
    const all = slow
      ? this.rows.map(call => ({ id: `${call.id}`, calls: [call], last: call }))
      : this.singly
        ? joinBursts(this.rows)
        : groups;
    const shown = this.max ? all.slice(0, this.max) : all;
    // Of single calls only the newest of a kind carries the light.
    const lit = new Set<string>();
    this.lines = shown.map((group): Line => {
      const { last } = group;
      const kind = groupId(last);
      const look = lit.has(kind) ? null : (looks.get(kind) ?? null);
      lit.add(kind);
      const burst = this.singly && group.calls.length > 1;
      const tool = this.filter.agents ? last.tool : null;
      return {
        id: group.id,
        group,
        who: this.whoOf(group),
        what: tool?.name ?? actionWords(last),
        of: tool ? callerName(last) : '',
        path: `${last.verb} ${pathOf(last, !!tool || !this.named.includes('api'))}`,
        ending: ending(group, burst ? within(group.calls) : ''),
        when: shortTime(last.at, now, this.singly),
        note: [
          slow && last.durationMs !== null ? lasted(last.durationMs) : '',
          // Where only agents are listed they are the caller.
          last.console || this.filter.agents ? '' : byAgent(last),
          // Where the line does not begin with the person.
          this.beginsWithPerson(last) ? '' : this.personNote(last),
          last.noRows?.filter?.length
            ? this.transloco.translate('foundNothing.note')
            : '',
          ...(look
            ? [
                look === 'before'
                  ? 'got answers there too'
                  : againWords(last.at, now),
              ]
            : [this.noteOf(last), personalWords(group.calls)]),
        ]
          .filter(Boolean)
          .join(', '),
        look: !!look,
      };
    });
    const known = recordedSince(this.page);
    const older =
      !slow && known && this.lines.find(l => l.group.last.at < known);
    if (older) {
      older.before = `Before ${inText(known, now)} only some calls were recorded.`;
    }
    if (this.opened && !this.lines.some(line => line.id === this.opened?.id)) {
      this.close();
    }
    this.older = !this.max && this.page.before !== null;
    this.allLink =
      this.max &&
      (all.length > this.max ||
        this.page.before !== null ||
        (grouped && this.max > 1))
        ? activityParams(this.filter)
        : null;
    if (this.opened) {
      this.showDetails(Math.max(DETAILS, this.opened.details.length));
    }
    this.none =
      this.page.before !== null
        ? 'None among the calls read so far'
        : noneSince(
            this.filter,
            this.page,
            now,
            this.leftOut || !!this.filter.traceId || !!this.filter.personal
          );
    this.nearestTo =
      this.inDialog || (this.only && this.leftOut) || this.page.before !== null
        ? null
        : this.filter;
    this.testsOf =
      this.max && this.nearestTo?.console === false
        ? { ...this.filter, console: true, lookup: false }
        : null;
    this.filled.emit(!!this.lines.length);
    const oldest = this.rows[this.rows.length - 1];
    this.note = [
      !this.singly && grouped && this.page.before !== null && oldest
        ? `Counted since ${inText(oldest.at, now)}.`
        : '',
      // A page about one key says it above, next to its numbers.
      // One that was looked up by its number is there.
      this.rows.length &&
      !older &&
      !this.filter.traceId &&
      !(this.max && this.named.includes('key'))
        ? knownSince(this.filter, this.page, now)
        : '',
      // Alone on its page the list says it below everything else.
      this.rows.length && this.max > 1 ? zoneText() : '',
      this.rows.length && !this.max && !this.inDialog && anyCaller(this.filter)
        ? 'Of calls without a known key, one a minute per address is noted.'
        : '',
    ]
      .filter(Boolean)
      .join(' ');
    this.cdr.markForCheck();
  }

  /** The first word of a line is what tells it from the others: the agent
   *  where only agents are listed, the address where one key is. */
  private whoOf({ last, calls }: CallGroup): string {
    if (this.named.includes('key')) return '';
    if (this.filter.agents) {
      const agent = agentOf(this.agents, last)?.name ?? last.agent;
      if (agent ?? last.tool) return agent ?? last.tool?.server ?? '';
    }
    if (this.beginsWithPerson(last)) {
      return personBeside(last, this.user.userData?.id);
    }
    if (this.filter.appId) {
      const from = new Set(calls.map(({ clientIp }) => clientIp));
      return from.size > 1
        ? `${from.size} addresses`
        : (last.clientIp ?? 'No address');
    }
    return callerName(last, this.user.userData?.id);
  }

  /** In a list of one key its name says nothing; the person does, and more than
   *  an address. */
  private beginsWithPerson(call: Call): boolean {
    return (
      !!this.filter.appId &&
      !this.filter.agents &&
      !this.named.includes('key') &&
      !!personBeside(call)
    );
  }

  private personNote(call: Call): string {
    const name = personBeside(call, this.user.userData?.id);
    return name && this.transloco.translate('callPerson.note', { name });
  }

  private noteOf(call: Call): string {
    if (call.console) {
      if (isLookUp(call)) return 'read by a page';
      if (isMade(call)) return 'made here';
      // A list of tests says so above them.
      return this.filter.console ? '' : 'test';
    }
    if (call.byTool) return 'made by the tool';
    if (call.outcome !== 'refused') return '';
    if (isStranger(call)) return 'noted once a minute at most';
    if (call.reason === 'old_key') return 'old key';
    if (call.table && this.exists.get(tableId(call)) === false) {
      return 'no such table';
    }
    const now = this.nowOf(call);
    // Only what was off at the time was the reason.
    if (now === 'stopped') {
      return call.reason === 'key_off' ? 'key is stopped' : 'stopped since';
    }
    if (now === 'roleOff') {
      return call.reason === 'role_off' ? 'role is off' : 'role off since';
    }
    if (now === 'allowed') return 'allowed since';
    return this.context.kept().some(kept => isKept(kept, call))
      ? 'kept refused'
      : '';
  }

  // ---- an opened line -------------------------------------------------------

  toggle(line: Line): void {
    this.undone = null;
    if (this.opened?.id === line.id) {
      this.close();
      return;
    }
    this.opening.unsubscribe();
    this.opening = new Subscription();
    const { last, calls } = line.group;
    this.opened = {
      id: line.id,
      reason: '',
      log:
        last.outcome === 'failed' || (last.durationMs ?? 0) >= LONG_MS
          ? last.id
          : null,
      noRows: last.noRows ?? null,
      columns: null,
      agent: this.agentWords(last),
      person: personBeside(last, this.user.userData?.id),
      addresses: [],
      details: [],
      more: 0,
      showPath: calls.some(call => call.resource !== last.resource),
      personal: '',
      decision: null,
      keyLink: null,
      roleLink: null,
    };
    this.showDetails(DETAILS);
    this.readAgents();
    // The first call of a new key is news by itself; whose address it came from
    // is for later.
    if (this.max !== 1) {
      this.opening.add(
        this.addressFacts
          .of(
            // The log would answer for the one that has the number now.
            last.keyDeleted && this.keys.has(last.appId ?? 0)
              ? null
              : last.appId,
            [
              ...new Set(
                calls
                  .map(({ clientIp }) => clientIp)
                  .filter((ip): ip is string => !!ip)
              ),
            ].slice(0, MOST_ADDRESSES)
          )
          .subscribe(addresses => {
            if (this.opened) this.opened.addresses = addresses;
            this.cdr.markForCheck();
          })
      );
    }
    this.opening.add(
      // Kept for a few seconds; a role may have been edited in between.
      forkJoin({
        keys: this.allKeys(),
        kept: this.context.loadKept(),
        personal: last.table ? this.context.personal() : of(null),
      }).subscribe(({ keys, personal }) => {
        this.keys = keys;
        const said = given(calls);
        const known = personal?.get(last.service)?.get(last.table ?? '') ?? [];
        const columns = new Set(
          calls.flatMap(call => personalAsked(call, known))
        );
        if (this.opened && said !== null) {
          this.opened.personal = said;
        } else if (this.opened && last.verb === 'GET' && columns.size) {
          this.opened.personal = `Asked for personal data: ${[...columns].join(', ')}.${
            // A server that never writes it down has no such field.
            last.outcome === 'ok' && last.realFields === null
              ? ' Whether it was covered is not known.'
              : ''
          }`;
        }
        this.draw();
        this.decide(line.group);
      })
    );
    this.cdr.markForCheck();
  }

  showDetails(most: number): void {
    const { opened } = this;
    const group = this.lines.find(line => line.id === opened?.id)?.group;
    if (!opened || !group) return;
    const now = new Date();
    opened.reason = this.reasonFor(group);
    opened.more = Math.max(0, group.calls.length - most);
    opened.details = group.calls.slice(0, most).map(call => ({
      call,
      at: shortTime(call.at, now, true),
      path: `${call.verb} ${pathOf(call)}`,
      asked: askedFor(call),
      // The line above names the one of the last call.
      via:
        call.tool && this.agentWords(call) !== opened.agent
          ? [call.tool.name, call.tool.server, call.tool.client]
              .filter(Boolean)
              .join(', ')
          : '',
    }));
    this.cdr.markForCheck();
  }

  private reasonFor(group: CallGroup): string {
    return [groupReason(group, this.nowOf(group.last)), codeWords(group.last)]
      .filter(Boolean)
      .join(' ');
  }

  close(): void {
    this.opening.unsubscribe();
    this.opened = null;
  }

  /** What can be done about a line, and what it would mean. */
  private decide(group: CallGroup): void {
    const { last } = group;
    const opened = this.opened;
    if (!opened) return;
    const caller = this.callerOf(last);
    const now = this.nowOf(last);
    opened.reason = this.reasonFor(group);
    opened.keyLink =
      caller && !last.builtIn && !this.named.includes('key')
        ? ['/api-connections/api-keys', caller.keyId]
        : null;
    opened.columns =
      caller && opened.noRows && last.table && !last.builtIn && !this.inDialog
        ? columnsDoor({
            caller: `key:${caller.keyId}`,
            api: last.service,
            table: last.table,
          })
        : null;
    const roleId = now === 'unknown' ? last.roleId : (caller?.roleId ?? null);
    opened.roleLink =
      roleId !== null && last.outcome === 'refused'
        ? ['/api-connections/role-based-access', roleId]
        : null;
    const settle = (decision: Partial<Decision>) => {
      this.values = decision.choice?.start ?? 'masked';
      this.picks = new Map();
      opened.decision = {
        kind: 'none',
        text: [],
        kept: '',
        choice: null,
        name: caller?.name ?? '',
        ...decision,
      };
      this.cdr.markForCheck();
    };
    if (this.undone === group.id) {
      settle({
        text: [`Undone. ${caller?.name ?? 'The key'} is refused here again.`],
      });
      return;
    }
    if (last.outcome === 'ok' || last.outcome === 'limited' || !last.table) {
      settle({});
      return;
    }
    const at = turnedDown(last) ?? last;
    const { service } = at;
    const table = at.table as string;
    this.opening.add(
      this.context.exists(service, table).subscribe(exists => {
        this.exists.set(tableId(last), exists);
        if (exists === false) {
          settle({ text: [`${service} has no table ${table}.`] });
          this.draw();
          return;
        }
        if (
          last.outcome !== 'refused' ||
          last.reason !== 'not_allowed' ||
          now !== 'refused' ||
          !caller?.roleId
        ) {
          settle({});
          return;
        }
        const chosen = this.context.kept().find(k => isKept(k, last));
        const others = [...this.keys.values()]
          .filter(
            other =>
              other.roleId === caller.roleId && other.keyId !== caller.keyId
          )
          .map(({ name }) => name);
        const text = [
          ...(exists === null
            ? [`Whether ${service} has a table ${table} could not be checked.`]
            : []),
          ...(others.length
            ? [`${others.join(', ')} would get it too: same role.`]
            : []),
        ];
        const kept = chosen
          ? `Kept refused${chosen.by ? ` by ${chosen.by}` : ''}, ${inText(
              new Date(chosen.at)
            )}.`
          : '';
        if (!/^_table\//.test(at.resource ?? '')) {
          settle({ kind: 'role', text: [], kept });
          return;
        }
        this.opening.add(
          this.context
            .leaving(service, table, { key: caller.keyId })
            .pipe(
              switchMap(found =>
                this.access
                  .choice(caller, service, table, found)
                  .pipe(map(choice => ({ found, choice })))
              )
            )
            .subscribe(({ found, choice }) => {
              const { clear, masked, unsure } = found;
              const write =
                at.verb !== 'GET' &&
                !!(clear.length || masked.length || unsure.length);
              // To change personal data is a matter of the role, not of one
              // press beside a refused call.
              settle({
                kind: write ? 'role' : 'allow',
                text: [
                  ...meaning(at, caller.name, found, write || !!choice),
                  ...text,
                ],
                kept,
                choice: write ? null : choice,
                write,
              });
            })
        );
      })
    );
  }

  // ---- deciding -------------------------------------------------------------

  /** Read when a line is opened, and again after every change. */
  private readAgents(): void {
    this.agentsRead ??= this.agentList.live$.subscribe(agents => {
      this.agents = agents ?? [];
      if (this.filter.agents && this.state === 'ready') this.draw();
      const { opened } = this;
      const line = this.lines.find(({ id }) => id === opened?.id);
      if (opened && line) opened.agent = this.agentWords(line.group.last);
      this.cdr.markForCheck();
    });
  }

  private agentWords(call: Call): string {
    if (call.console) return testWords(call, this.user.userData?.id);
    return agentWords(call, agentOf(this.agents, call));
  }

  /** Null where none is known. */
  agentIn({ group: { last } }: Line): AiAgent | null {
    if (last.console) return null;
    return agentOf(this.agents, last) ?? null;
  }

  /** Says how the personal data goes out. */
  allowWords(choice: AllowChoice | null): string {
    if (!choice) return 'Allow';
    const word = allowWord(choice, this.values, this.picks);
    return ALLOW[word];
  }

  allow(line: Line): void {
    const { last } = line.group;
    const caller = this.callerOf(last);
    const at = turnedDown(last);
    if (!caller?.roleId || !at?.table || this.busy) return;
    this.busy = true;
    const choice = this.opened?.decision?.choice;
    const { values, picks } = this;
    const chosen = choice ? { values, picks, choice } : undefined;
    this.access
      .allow(caller.roleId, at.service, at.table, at.verb, chosen)
      .subscribe({
        next: undo => {
          // The choice from before no longer describes anything.
          if (this.context.kept().some(kept => isKept(kept, last))) {
            this.context
              .keep(last, false)
              .subscribe({ error: () => undefined });
          }
          this.waitFor(line, undo);
          this.roleChanged(line);
        },
        error: (error: unknown) => this.failed(error),
      });
  }

  /** Back to the role as it was before `allow`. */
  takeBack(line: Line): void {
    const { waiting } = this;
    if (!waiting || this.busy) return;
    this.busy = true;
    waiting.undo().subscribe({
      next: () => {
        this.stopWaiting();
        this.undone = line.id;
        this.roleChanged(line);
      },
      error: (error: unknown) => this.failed(error),
    });
  }

  roleChanged(line: Line): void {
    this.allKeys(true).subscribe(keys => {
      this.busy = false;
      this.keys = keys;
      this.draw();
      this.decide(line.group);
      this.focusLine();
      this.changed.emit();
    });
  }

  private failed(error: unknown): void {
    this.busy = false;
    this.snackbar.openSnackBar(normalizeError(error).message, 'error');
    this.cdr.markForCheck();
  }

  /** The button that was pressed is gone; the keyboard stays at its line. */
  private focusLine(): void {
    this.cdr.detectChanges();
    this.host.nativeElement
      .querySelector<HTMLElement>('.line[aria-expanded="true"]')
      ?.focus();
  }

  keep(line: Line, keep: boolean): void {
    if (this.busy) return;
    this.busy = true;
    this.context.keep(line.group.last, keep).subscribe({
      next: () => {
        this.busy = false;
        this.draw();
        this.decide(line.group);
        this.focusLine();
        this.kept.emit();
      },
      error: (error: unknown) => this.failed(error),
    });
  }

  /** Looks out for the key's next call to the same table. */
  private waitFor(line: Line, undo: Waiting['undo']): void {
    const { last } = line.group;
    this.stopWaiting();
    const waiting: Waiting = {
      id: line.id,
      undo,
      name: callerName(last),
      text: '',
      ok: null,
    };
    this.waiting = waiting;
    const seen = Math.max(...this.rows.map(call => call.id));
    // Refused calls up to the first look may be from before the change.
    let before: number | null = null;
    const until = Date.now() + WAIT_MS;
    this.poll = timer(0, POLL_MS)
      .pipe(
        filter(() => !document.hidden),
        exhaustMap(() =>
          this.calls
            .calls({
              appId: last.appId ?? undefined,
              service: last.service,
              table: last.table ?? undefined,
              verb: last.verb,
              limit: 20,
            })
            .pipe(catchError(() => EMPTY))
        )
      )
      .subscribe(page => {
        const fresh = (page?.rows ?? []).filter(
          call => call.id > seen && !call.console
        );
        const first = before === null;
        before ??= page?.rows[0]?.id ?? seen;
        const next =
          fresh.find(call => call.outcome !== 'refused') ??
          (first
            ? undefined
            : fresh.find(call => call.id > (before as number)));
        if (next) {
          const at = shortTime(next.at, new Date(), true);
          waiting.ok = next.outcome === 'ok';
          waiting.text = `${at}: ${ending({
            id: '',
            calls: [next],
            last: next,
          })}. ${given([next]) || reasonOf(next)}`.trim();
          this.poll.unsubscribe();
        } else if (Date.now() > until) {
          waiting.text = `${waiting.name} has not tried again in 15 minutes.`;
          this.poll.unsubscribe();
        }
        this.cdr.markForCheck();
      });
  }

  private stopWaiting(): void {
    this.poll.unsubscribe();
    this.waiting = null;
  }

  trackLine = (_: number, line: Line): string => line.id;
  trackDetail = (_: number, detail: Detail): number => detail.call.id;
  trackIndex = (i: number): number => i;
}

/** "Tried on these pages by you, with get_table_data of data_agent." With a key
 *  alone nobody knows whose hand it was. */
function testWords({ tool, user, userId }: Call, me?: number): string {
  if (!tool) return '';
  const who = me && userId === me ? 'you' : user;
  return `Tried on these pages${who ? ` by ${who}` : ''}, with ${tool.name} of ${tool.server}.`;
}

/** "By an AI agent, with get_table_data of data_agent in Claude Desktop." */
function agentWords(
  { tool, agent, byAgent: named, caller }: Call,
  known?: AiAgent
): string {
  if (!tool) {
    const name = agent ?? known?.name;
    return name ? `By the AI agent ${name}.` : '';
  }
  const who = named ? `the AI agent ${named}` : 'an AI agent';
  return `By ${who}, with ${tool.name} of ${tool.server}${
    tool.client && tool.client !== caller ? ` in ${tool.client}` : ''
  }.`;
}

/** Which personal columns went out, and how. Null where nobody looked. */
export function given(calls: Call[]): string | null {
  const answered = calls.filter(({ outcome }) => outcome === 'ok');
  const known = answered.flatMap(call => personalIn(call) ?? []);
  if (!known.length) return null;
  const words = (what: string, way: Way) => {
    const some = known.filter(one => one[way].length);
    if (!some.length) return '';
    const names = [...new Set(some.flatMap(one => one[way]))];
    const part =
      some.length < known.length ? ` in ${some.length} of ${calls.length}` : '';
    return `${what}${part}: ${names.join(', ')}.`;
  };
  const unknown = answered.length - known.length;
  return [
    words('Real values given', 'stored'),
    words('Covered', 'covered'),
    words('Not given', 'nothing'),
    unknown > 0 &&
      `Personal data not recorded for ${unknown} of ${calls.length}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** What a yes would open, in sentences. */
function meaning(
  call: Call,
  name: string,
  found: Leaving,
  chosen: boolean
): string[] {
  const table = call.table as string;
  if (call.verb === 'GET') return chosen ? [] : [leavingWords(found, table)];
  return [
    `If you allow this, ${name} can ${WRITING[call.verb]} ${table}.`,
    // The answer to a write can hold the whole row.
    ...(found.clear.length && !chosen
      ? [`Answers can hold those rows, with ${and(found.clear)} as stored.`]
      : []),
  ];
}

/** Calls that carried no known key can be among them. */
const anyCaller = (asked: CallFilter) =>
  !asked.appId &&
  !asked.userId &&
  !asked.roleId &&
  !asked.traceId &&
  !asked.agents &&
  !asked.console;

/** "5.1 s" */
const lasted = (ms: number): string =>
  `${(ms / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} s`;

const tableId = (call: Call): string => {
  const { service, table } = turnedDown(call) ?? call;
  return `${service}/${table ?? ''}`.toLowerCase();
};
