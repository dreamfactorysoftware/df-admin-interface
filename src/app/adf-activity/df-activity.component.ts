import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import {
  Observable,
  Subject,
  Subscription,
  catchError,
  debounceTime,
  forkJoin,
  map,
  of,
  switchMap,
  take,
  tap,
  timeout,
} from 'rxjs';
import { originWords } from 'src/app/shared/calls/press-words';
import { DfCallersService } from '../shared/access/df-callers.service';
import {
  Counted,
  countOf,
  countText,
  withTests,
} from '../shared/calls/call-counts';
import { isLookUp, touchesPersonal } from '../shared/calls/call-words';
import {
  Call,
  CallFilter,
  ChangeFilter,
  LoggedChange,
  Outcome,
  Page,
  PersonalIn,
} from '../shared/calls/calls.types';
import {
  KINDS,
  changeLines,
  changeTitle,
  changedBy,
} from '../shared/calls/change-words';
import { hasTools } from '../shared/access/access-words';
import { DfRealValuesService } from '../shared/access/df-real-values.service';
import { DfApiLookupService } from '../shared/components/df-scope-map/api-lookup.service';
import { DfCallCountsService } from '../shared/calls/df-call-counts.service';
import { DfCallContextService } from '../shared/calls/df-call-context.service';
import { DfCallsComponent } from '../shared/calls/df-calls.component';
import { DfCallsService } from '../shared/calls/df-calls.service';
import { inText, keptText, zoneText } from '../shared/calls/when';
import { DfChangesComponent } from '../shared/calls/df-changes.component';
import { DfDisclosureComponent } from '../shared/components/df-disclosure/df-disclosure.component';
import { URLS } from '../shared/constants/urls';
import { sayOf } from '../shared/rules/say';
import { DfNewsService } from '../shared/news/df-news.service';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { DfSkeletonComponent } from '../shared/components/df-skeleton/df-skeleton.component';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { saveRawAsFile } from '../shared/utilities/file';
import { silent } from '../shared/utilities/http-contexts';
import {
  Period,
  Total,
  callRows,
  periodStart,
  shortTime,
  toCsv,
  totals,
  utc,
} from './activity.logic';
import { TitleFacts, titleOf } from './activity-title';
import type { ToolCounts } from '../adf-mcp/df-mcp-tool-calls/df-mcp-tool-calls.component';
import { DfAgentDoingsComponent } from './df-agent-doings.component';
import { DfCallProofComponent } from './df-call-proof.component';
import { isNewKey, keyOfPage } from './new-key';
import { DfActivityTotalsComponent } from './df-activity-totals.component';

type View = 'calls' | 'changes';

interface Person {
  id: number;
  name: string;
  email: string;
}

const PERIODS: Array<[Period, string]> = [
  [1, '24 hours'],
  [7, '7 days'],
  [30, '30 days'],
  [90, '90 days'],
];
const PERSONAL: Array<[PersonalIn, string]> = [
  ['any', 'Personal data given'],
  ['real', 'Real values given'],
  ['masked', 'Covered values given'],
  ['none', 'No personal data given'],
  ['not_known', 'Personal data not known'],
];
const OUTCOMES: Array<[Outcome, string]> = [
  ['ok', 'Answered'],
  ['refused', 'Refused'],
  ['limited', 'Over the limit'],
  ['failed', 'Failed'],
];
/** 50 answers of the server at its most. */
const MOST_ROWS = 10_000;
const MOST_PAGES = 50;

/** So long the list waits for the keys. */
const KEYS_MS = 3000;

/** In place of a person: whatever an AI client did, for whom ever. */
const BY_AI = 'ai';

/** Calls and changes: what happened on this instance, and who did it. */
@UntilDestroy()
@Component({
  selector: 'df-activity',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    RouterLink,
    TranslocoPipe,
    DfActivityTotalsComponent,
    DfCallProofComponent,
    DfAgentDoingsComponent,
    DfCallsComponent,
    DfChangesComponent,
    DfDisclosureComponent,
    DfSkeletonComponent,
  ],
  templateUrl: './df-activity.component.html',
  styleUrls: ['./df-activity.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfActivityComponent implements OnInit {
  private http = inject(HttpClient);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private transloco = inject(TranslocoService);
  private say = sayOf(this.transloco);
  private calls = inject(DfCallsService);
  private callCounts = inject(DfCallCountsService);
  private lookup = inject(DfApiLookupService);
  private values = inject(DfRealValuesService);
  private callers = inject(DfCallersService);
  private context = inject(DfCallContextService);
  private news = inject(DfNewsService);
  private snackbar = inject(DfSnackbarService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  readonly periods = PERIODS;
  readonly outcomes = OUTCOMES;

  readonly view = signal<View>('calls');
  readonly params = signal<Params>({});
  /** The address of the page before; only known while this one is opened. */
  private readonly cameFrom = `${
    this.router.getCurrentNavigation()?.previousNavigation?.finalUrl ?? ''
  }`;
  /** It is looked up whether a key was just made, and nothing is read yet. */
  readonly settling = signal(false);
  readonly version = signal(0);
  /** Whether the server keeps each log; undefined until it answered. */
  readonly logged = signal<Partial<Record<View, boolean>>>({});

  readonly keys = signal<
    Array<{ id: number; name: string; createdAt?: Date | null }>
  >([]);
  readonly people = signal<Person[]>([]);
  readonly severalAdmins = signal(false);
  readonly apis = signal<Array<{ name: string; label: string }>>([]);
  readonly tables = signal<string[]>([]);
  /** Null when it could not be read, undefined until then. */
  readonly personal = signal<
    Map<string, Map<string, string[]>> | null | undefined
  >(undefined);
  readonly counted = signal<Counted | null>(null);
  /** The numbers of the list as the server counts them; null on an older one. */
  readonly tallies = signal<Page<Call>['counts'] | null>(null);
  /** Answers with personal data as it is stored, admins included. */
  readonly realCount = signal('');
  /** Personal data that administrators read on these pages, while the list
   *  leaves that out. */
  readonly adminReads = signal(0);
  readonly saving = signal(false);
  /** On a phone one line says what is filtered, and the controls wait. */
  readonly filtersOpen = signal(false);
  /** The list has lines; undefined until it was read. */
  readonly filled = signal<boolean | undefined>(undefined);
  readonly totalsBy = signal<'key' | 'api'>('key');

  readonly days = signal<Period>(7);
  /** A link asks for the time since a moment, instead of a period. */
  readonly from = signal<{ at: Date; until?: Date; words: string } | null>(
    null
  );
  readonly asked = signal<Outcome[]>([]);
  /** What was tried from these pages, which is in no other list or number. */
  readonly tests = signal(false);
  /** What pages read for admins, instead of the calls. */
  readonly pages = signal(false);
  /** Only through an MCP server or with the key of an agent. */
  readonly agents = signal(false);
  readonly onlyPersonal = signal(false);
  /** Only answers with personal data as it is in the database. */
  readonly onlyReal = signal(false);
  /** What a server that knows it is asked for. */
  readonly personalIn = signal<PersonalIn | ''>('');
  /** From when on it is known; undefined where the server cannot filter by it,
   *  or has not answered yet. */
  readonly fieldsSince = signal<Date | null | undefined>(undefined);
  /** Only calls of a second or more, the longest first. */
  readonly slow = signal(false);
  /** Whether the server can do that; undefined until it answered. */
  readonly knowsSlow = signal<boolean | undefined>(undefined);
  readonly kept = signal('');
  readonly zone = zoneText();
  readonly kindsOfPersonal = PERSONAL;
  /** What only a link can ask for. */
  readonly column = signal('');
  readonly admins = signal<boolean | undefined>(undefined);
  /** Whether the server writes that down; undefined until a call told. */
  readonly notesReal = signal<boolean | undefined>(undefined);
  /** An older server does not tell what a page read for itself. */
  private readonly mixed = signal(false);
  readonly key = signal<number | null>(null);
  readonly person = signal<number | null>(null);
  readonly api = signal('');
  readonly table = signal('');
  readonly number = signal('');
  /** Where calls came from; only a link asks for it. */
  readonly address = signal('');
  readonly find = signal('');
  readonly type = signal('');
  readonly by = signal('');

  readonly callFilter = signal<CallFilter>({});
  readonly changeFilter = signal<ChangeFilter>({});
  readonly callTest = signal<((call: Call) => boolean) | undefined>(undefined);
  readonly changeTest = signal<((change: LoggedChange) => boolean) | undefined>(
    undefined
  );

  /** One of the fields is set, not only an outcome. */
  readonly fieldSet = computed(
    () =>
      !!(
        this.onlyPersonal() ||
        this.onlyReal() ||
        (this.personalIn() && this.personalIn() !== 'real') ||
        this.column() ||
        this.admins() !== undefined ||
        this.slow() ||
        this.agents() ||
        this.key() !== null ||
        this.person() !== null ||
        this.api() ||
        this.table() ||
        this.number() ||
        this.address() ||
        this.callFilter().roleId ||
        this.callFilter().verb
      )
  );
  readonly filtered = computed(() =>
    this.view() === 'calls'
      ? // The bar beside it leads back from one of its own kinds.
        this.fieldSet()
      : !!(this.find() || this.type() || this.by())
  );

  /** Tests are all there is: their list opened by itself in place of an empty
   *  one, once, so that the way to the empty one stays. */
  readonly onlyTests = computed(
    () =>
      this.tests() &&
      !!this.testCount() &&
      this.testCount() !== '0' &&
      this.counts()?.all === '0'
  );
  private ledToTests = false;
  /** The key somebody had just made and came from; the page began with it. */
  private newKey: number | null = null;

  private leadToTests(): void {
    if (this.ledToTests || this.view() !== 'calls') return;
    const asksNothing = Object.entries(this.params()).every(
      ([name, value]) =>
        name === 'view' ||
        name === 'days' ||
        (name === 'key' && +value === this.newKey) ||
        !value
    );
    if (
      !asksNothing ||
      this.counts()?.all !== '0' ||
      ['', '0'].includes(this.testCount())
    ) {
      return;
    }
    this.ledToTests = true;
    this.go({ tests: 1 });
  }

  // ─── Totals ───────────────────────────────────────────────────────────

  /** Who called, without tests. Those that ended as the list asks for. */
  private totalsOf(by: 'key' | 'api'): Total[] {
    if (this.tests() || this.pages()) return [];
    const asked = this.asked();
    return totals(this.counted()?.rows ?? [], by).filter(
      total => !asked.length || asked.some(outcome => total[outcome])
    );
  }
  readonly totalRows = computed(() =>
    this.totalsOf(this.totalsBy()).map(total => ({
      total,
      name:
        total.service === null
          ? total.name
          : (this.apis().find(a => a.name === total.service)?.label ??
            total.name),
      last: shortTime(total.lastAt),
      opens:
        total.service !== null ||
        total.userId !== null ||
        // The list would open with the calls of the key that has it now.
        (total.appId !== null &&
          !(
            total.keyDeleted && this.keys().some(({ id }) => id === total.appId)
          )),
    }))
  );
  /** How many calls each filter shows, whichever is chosen. Null where that is
   *  not known. */
  readonly counts = computed(() => {
    const tallies = this.tallies() ?? this.addedUp();
    if (!tallies) return null;
    const of = (kind: Outcome | 'all') => {
      const { sampled, sampledCalls, calls, tests } = tallies[kind];
      // Newer servers say it at the lines that stand for more than one.
      return countText(calls - tests, sampledCalls === undefined && sampled);
    };
    return {
      all: of('all'),
      ok: of('ok'),
      refused: of('refused'),
      limited: of('limited'),
      failed: of('failed'),
    };
  });
  /** The same from an older server, which counts tests only in the list. */
  private readonly addedUp = computed((): Page<Call>['counts'] | null => {
    const counted = this.counted();
    if (!counted) return null;
    const real = countOf(counted.rows);
    const all = countOf(withTests(counted.rows));
    const sampled = counted.atLeast || counted.tests === 'atLeast';
    const of = (kind: Outcome | 'calls') => ({
      calls: all[kind],
      tests: all[kind] - real[kind],
      sampled,
    });
    return {
      all: of('calls'),
      ok: of('ok'),
      refused: of('refused'),
      limited: of('limited'),
      failed: of('failed'),
    };
  });
  /** Empty where it is not known. */
  readonly testCount = computed(() => {
    const tallies = this.tallies();
    const counted = this.counted();
    if (!tallies && !counted?.tests) return '';
    return countText(
      (tallies ?? this.addedUp())?.all.tests ?? 0,
      !tallies && counted?.tests === 'atLeast'
    );
  });
  /** "143 answered and 9 refused", as far as they were asked for. */
  private endings(number: (outcome: Outcome) => string | undefined): string {
    const asked = this.asked();
    return OUTCOMES.filter(([outcome]) => asked.includes(outcome))
      .map(([outcome, word]) => {
        const n = number(outcome);
        return n ? `${n} ${word.toLowerCase()}` : `${word} calls`;
      })
      .join(' and ');
  }
  readonly totalsNote = computed(() => {
    const keys = this.totalsOf('key').length;
    const counted = this.counted();
    if (!keys || !counted) return null;
    const sums = countOf(counted.rows);
    const text = (n: number) => countText(n, counted.atLeast);
    const calls = this.asked().length
      ? this.endings(outcome => text(sums[outcome]))
      : `${text(sums.calls)} ${sums.calls === 1 ? 'call' : 'calls'}`;
    // The headline counts those as well there.
    const without =
      this.personalIn() === 'real' ? ' without tests and page reads' : '';
    return `${calls}${without}, ${keys} ${keys === 1 ? 'caller' : 'callers'}`;
  });

  // What a link asks for stays in the list, also when it is gone by now.
  readonly keyChoices = computed(() => {
    const id = this.key();
    const all = [
      ...this.keys(),
      ...(id === 0 || this.fieldsSince() !== undefined
        ? [{ id: 0, name: 'No key' }]
        : []),
    ];
    return id === null || all.some(k => k.id === id)
      ? all
      : [...all, { id, name: `Key #${id}` }];
  });
  readonly personChoices = computed(() => {
    const id = this.person();
    const all = this.people().map(p => ({ id: p.id, name: this.nameOf(p) }));
    return id === null || all.some(p => p.id === id)
      ? all
      : [...all, { id, name: `Person #${id}` }];
  });
  readonly apiChoices = computed(() => {
    const name = this.api();
    const all = this.apis();
    return !name || all.some(a => a.name === name)
      ? all
      : [...all, { name, label: name }];
  });
  readonly authorChoices = computed(() => {
    const by = this.by();
    const all = [
      ...this.people().map((p): [string, string] => [
        p.email || `#${p.id}`,
        this.nameOf(p),
      ]),
      [BY_AI, 'AI clients'] as [string, string],
    ];
    return !by || all.some(([ref]) => ref === by)
      ? all
      : [...all, [by, by.replace(/^api:/, 'Key ')] as [string, string]];
  });

  /** `?try=key:12`: a real call with this key instead of the list. */
  readonly proves = signal<{ key: number; api: string; table: string } | null>(
    null
  );
  readonly changesCounted = signal<{ n: number; more: boolean } | null>(null);
  /** "Since Dec 21, 31 calls by Lending portal.", with what can be chosen. */
  readonly title = computed(() =>
    titleOf(
      {
        view: this.view(),
        from: this.from(),
        since:
          this.view() === 'changes'
            ? this.changeFilter().since
            : periodStart(this.days()),
        who: this.whoText(),
        api:
          this.apiChoices().find(({ name }) => name === this.api())?.label ??
          '',
        table: this.table(),
        number: this.view() === 'calls' ? this.number() : '',
        ...this.whatCounts(),
      },
      this.say
    )
  );

  private whoText(): string {
    if (this.view() === 'changes') {
      const by = this.by();
      return this.inSentence(
        this.authorChoices().find(([ref]) => ref === by && !!by)?.[1] ?? ''
      );
    }
    const key = this.key();
    const person = this.person();
    return (
      [
        key !== null && this.keyChoices().find(({ id }) => id === key)?.name,
        person !== null &&
          this.inSentence(
            this.personChoices().find(({ id }) => id === person)?.name ?? ''
          ),
        this.agents() && this.say.text('stop.title.agents'),
        this.address(),
      ]
        .filter(Boolean)
        .join(', ') || ''
    );
  }
  private inSentence = (name: string) => (name === 'You' ? 'you' : name);

  /** Tool calls of agents; a call to a tool is not one to an API. */
  readonly tools = signal<ToolCounts | null>(null);

  /** What is counted, and the number the filters show. */
  private whatCounts(): Pick<TitleFacts, 'what' | 'count' | 'tools'> {
    if (this.view() === 'changes') {
      const counted = this.changesCounted();
      return {
        what: ['changes'],
        count: counted && countText(counted.n, counted.more),
      };
    }
    if (this.slow()) {
      // Which of them are answered or tests, their bar says.
      const plain = !this.asked().length && !this.tests() && !this.pages();
      return {
        what: ['slow'],
        count: plain ? (this.counts()?.all ?? null) : null,
      };
    }
    if (this.pages()) return { what: ['pages'], count: null };
    if (this.tests()) {
      return {
        what: ['tests'],
        count: this.asked().length ? null : this.testCount() || null,
      };
    }
    const asked = this.asked();
    if (this.personalIn() === 'real' && !asked.length) {
      return { what: ['real'], count: this.realCount() || null };
    }
    const counts = this.counts();
    // The list leaves out what the numbers do not know of.
    const counted = !this.onlyPersonal() && !this.onlyReal();
    const tools = this.tools();
    return {
      ...(this.agents() &&
        !asked.length &&
        counts &&
        tools?.tools && {
          tools: {
            n: tools.tools,
            text: countText(tools.tools, tools.moreTools),
          },
        }),
      what: asked.length ? asked : ['calls'],
      count:
        !counts || !counted || asked.length > 1
          ? null
          : counts[asked[0] ?? 'all'],
    };
  }

  private looking?: ReturnType<typeof setTimeout>;
  private gone = inject(DestroyRef).onDestroy(() => clearTimeout(this.looking));

  /** A word of the headline leads to where it is chosen. */
  choose(slot: string): void {
    this.filtersOpen.set(true);
    const at =
      slot === 'who'
        ? this.view() === 'calls'
          ? '[data-testid="calls-key"]'
          : '[data-testid="changes-by"]'
        : slot === 'what'
          ? this.view() === 'calls'
            ? '[data-testid="calls-api"]'
            : '[data-testid="changes-type"]'
          : '.period button[aria-pressed="true"], .period button';
    // Pressed while the page is still being read: wait for the choice.
    const look = (left: number): void => {
      const found = this.host.nativeElement.querySelector<HTMLElement>(at);
      if (!found && left) this.looking = setTimeout(() => look(left - 1), 50);
      found?.focus();
      // A list opens at once; the periods stand there already.
      if (found?.matches('mat-select')) found.click();
    };
    clearTimeout(this.looking);
    this.looking = setTimeout(() => look(200));
  }

  /** "Only answers with the column ssn, without administrators." */
  readonly linkNote = computed(() => {
    const column = this.column();
    const admins = this.admins();
    const what = [
      this.address() && `calls from ${this.address()}`,
      column && `answers with the column ${column}`,
      admins !== undefined &&
        (admins
          ? column
            ? 'to administrators'
            : 'calls by administrators'
          : column
            ? 'without those to administrators'
            : 'calls by others than administrators'),
    ].filter(Boolean);
    return what.length ? `Only ${what.join(', ')}.` : '';
  });
  /** One date for what is known of personal fields, where that is later. */
  readonly personalNote = computed(() => {
    const since = this.fieldsSince();
    const from = this.callFilter().since;
    return since && this.personalIn() && (!from || since > from)
      ? `How personal data went out is recorded since ${inText(since)}.`
      : '';
  });

  readonly kinds = Object.entries(KINDS).map(
    ([type, { many }]): [string, string] => [
      type,
      many[0].toUpperCase() + many.slice(1),
    ]
  );

  private typed$ = new Subject<Params>();
  private summaryRead = new Subscription();
  private realRead = new Subscription();
  private tablesOf = '';
  /** The address filters by what only a newer server knows. */
  readonly asksFields = computed(() =>
    ['personal', 'column', 'admins', 'slow'].some(name => this.params()[name])
  );
  /** It is known whether this one does. */
  readonly probed = signal(false);
  private asking = false;
  private listsRead = false;
  private peopleRead = false;
  private readonly peopleKnown = signal(false);
  /** Without the number of the person the list would be empty for a moment. */
  readonly waits = computed(
    () => this.view() === 'changes' && !!this.by() && !this.peopleKnown()
  );
  private readonly me = inject(DfUserDataService).userData?.id;
  private personalRead = false;

  ngOnInit(): void {
    this.typed$
      .pipe(debounceTime(400), untilDestroyed(this))
      .subscribe(change => this.go(change));
    this.beginWithNewKey().subscribe(() =>
      this.route.queryParams
        .pipe(untilDestroyed(this))
        .subscribe(q => this.read(q))
    );
  }

  /** Whoever comes from a key that was just made looks for its calls, not for
   *  those of everybody. "Show all" and the word on top lead to all of them. */
  private beginWithNewKey(): Observable<unknown> {
    const asks = Object.keys(this.route.snapshot.queryParams).length > 0;
    const id = asks ? null : keyOfPage(this.cameFrom);
    if (id === null) return of(null);
    this.settling.set(true);
    return this.callers.all().pipe(
      take(1),
      timeout(KEYS_MS),
      catchError(() => of([])),
      switchMap(all => {
        const made = all.find(({ keyId }) => keyId === id);
        if (!made || !isNewKey(made)) return of(null);
        this.newKey = id;
        return this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { key: id },
          replaceUrl: true,
        });
      }),
      tap(() => this.settling.set(false)),
      untilDestroyed(this)
    );
  }

  private read(q: Params): void {
    const id = (name: string) => {
      const value = Number(q[name]);
      return Number.isInteger(value) && value > 0 ? value : null;
    };
    const text = (name: string) => String(q[name] ?? '').trim();
    this.params.set(q);
    this.view.set(q['view'] === 'changes' ? 'changes' : 'calls');
    this.changesCounted.set(null);
    const [, tries] = /^key:(\d+)$/.exec(text('try')) ?? [];
    this.proves.set(
      tries
        ? { key: Number(tries), api: text('api'), table: text('table') }
        : null
    );
    this.snackbar.setPageLabel(
      this.router.url,
      this.transloco.translate(`shell.menu.${this.view()}`)
    );
    // 0 was today.
    const asked = text('days') === '0' ? '1' : text('days');
    const days = PERIODS.find(([d]) => `${d}` === asked);
    this.days.set(days?.[0] ?? 7);
    const from = new Date(text('since'));
    const until = new Date(text('until'));
    this.from.set(
      from.getTime() < Date.now()
        ? until > from
          ? {
              at: from,
              until,
              words: `${shortTime(from)} to ${inText(until)}`,
            }
          : { at: from, words: `Since ${inText(from)}` }
        : null
    );
    // A link may ask for several, or in the way of the page before.
    const outcomes = (
      text('outcome') || (text('show') === 'refused' ? 'refused' : '')
    )
      .split(',')
      .filter((o): o is Outcome => OUTCOMES.some(([known]) => known === o));
    this.tests.set(text('tests') === '1');
    this.pages.set(!this.tests() && text('pages') === '1');
    this.asked.set(this.pages() ? [] : outcomes);
    this.agents.set(text('agents') === '1');
    const personal = text('personal') === '1' ? 'any' : text('personal');
    const known = PERSONAL.find(([value]) => value === personal)?.[0] ?? '';
    const filters = this.fieldsSince() !== undefined;
    this.personalIn.set(filters ? known : '');
    this.onlyPersonal.set(!filters && personal === 'any');
    this.onlyReal.set(!filters && personal === 'real');
    this.column.set(text('column'));
    // An older server would give every call.
    this.slow.set(!!this.knowsSlow() && text('slow') === '1');
    this.admins.set(
      ['0', '1'].includes(text('admins')) ? text('admins') === '1' : undefined
    );
    this.key.set(text('key') === '0' ? 0 : id('key'));
    this.person.set(id('person'));
    this.api.set(text('api'));
    this.table.set(text('table'));
    this.number.set(text('number'));
    this.address.set(text('address'));
    this.find.set(text('q'));
    this.type.set(text('type'));
    this.by.set(text('by'));
    this.apply(this.asked(), id('role'), text('method'));
  }

  /** One request for one set of filters: `since` moves only when asked. */
  private apply(
    outcomes: Outcome[],
    roleId: number | null,
    verb: string
  ): void {
    const asked = this.from()?.at ?? periodStart(this.days());
    // Calls from before belong to a deleted key that had this number.
    const made = this.keys().find(({ id }) => id === this.key())?.createdAt;
    const since = made && made > asked && !this.from()?.until ? made : asked;
    // A number names one request, whenever it was.
    const number = this.number();
    this.tools.set(null);
    this.callFilter.set({
      appId: this.key() ?? undefined,
      userId: this.person() ?? undefined,
      roleId: roleId ?? undefined,
      service: this.api() || undefined,
      table: this.table() || undefined,
      verb: verb || undefined,
      outcome: outcomes.length ? outcomes : undefined,
      traceId: number || undefined,
      clientIp: this.address() || undefined,
      since: number ? undefined : since,
      until: number ? undefined : this.from()?.until,
      // A test is no call. Who saw real values: whoever it was, and wherever.
      ...(!number &&
        (this.tests() || this.pages()
          ? { console: true, lookup: this.pages() }
          : this.personalIn() !== 'real' &&
            !this.onlyReal() && { console: false })),
      agents: this.agents() || undefined,
      personal: this.personalIn() || (this.onlyReal() ? 'real' : undefined),
      column: this.column() || undefined,
      admins: this.admins(),
      // One call that is asked for by its number is shown however long it took.
      slow: (!number && this.slow()) || undefined,
    });
    const by = this.by();
    // A link names a person by address; the server wants the number.
    if (by) this.readPeople();
    const person = this.people().find(p => p.email === by || `#${p.id}` === by);
    this.changeFilter.set({
      type: this.type() || undefined,
      actorId: person?.id,
      since: asked,
    });
    const words = this.find().toLowerCase();
    const byAi = by === BY_AI;
    const wanted = by && !person && !byAi ? by.toLowerCase() : '';
    this.changeTest.set(
      words || wanted || byAi
        ? change =>
            `${change.name} ${change.actor ?? ''} ${change.client ?? ''}`
              .toLowerCase()
              .includes(words) &&
            (!byAi || change.origin === 'ai_client') &&
            (!wanted ||
              (change.actor ?? '').toLowerCase() === wanted ||
              `api:${change.via}`.toLowerCase() === wanted)
        : undefined
    );
    if (this.asksFields()) this.askForReal();
    if (this.onlyPersonal()) this.readPersonal();
    this.setCallTest();
    this.readTables();
    if (this.logged().calls) this.readSummary();
  }

  /** What the server cannot filter: which tables hold personal data, known
   *  from a scan, and, on an older one, what a page read for itself. */
  private setCallTest(): void {
    const personal = this.onlyPersonal() ? this.personal() : null;
    const mixed = this.mixed() && !this.number();
    const real = this.onlyReal();
    const address = this.address().toLowerCase();
    this.callTest.set(
      personal || mixed || real || address
        ? call =>
            (!address || call.clientIp?.toLowerCase() === address) &&
            (!mixed || isLookUp(call) === this.pages()) &&
            (!real || !!call.realFields?.length) &&
            (!personal ||
              touchesPersonal(call, personal.get(call.service) ?? new Map()))
        : undefined
    );
  }

  private nameOf(person: Person): string {
    return person.id === this.me ? 'You' : nameOf(person);
  }

  onLog(view: View, there: boolean): void {
    if (this.logged()[view] === there) return;
    this.logged.update(logged => ({ ...logged, [view]: there }));
    if (!there) return;
    this.readLists();
    if (view === 'calls') {
      this.readSummary();
      this.askForReal();
    }
  }

  /** What the filters offer. A list that cannot be read stays empty. */
  private readLists(): void {
    if (this.listsRead) return;
    this.listsRead = true;
    this.callers
      .all()
      .pipe(
        take(1),
        catchError(() => of([])),
        untilDestroyed(this)
      )
      .subscribe(all => {
        this.keys.set(
          all.map(({ keyId, name, createdAt }) => ({
            id: keyId,
            name,
            createdAt,
          }))
        );
        const made = this.keys().find(({ id }) => id === this.key())?.createdAt;
        const { since } = this.callFilter();
        if (made && since && made > since) this.read(this.params());
      });
    this.readPeople();
    this.news
      .apiNames()
      .pipe(
        catchError(() => of([])),
        untilDestroyed(this)
      )
      .subscribe(apis => this.apis.set(apis));
    this.readPersonal();
  }

  private readPeople(): void {
    if (this.peopleRead) return;
    this.peopleRead = true;
    const people = (url: string) =>
      this.http
        .get<{ resource?: Person[] }>(url, {
          params: { fields: 'id,name,email', limit: 500, sort: 'name' },
          context: silent(),
        })
        .pipe(
          map(res => res?.resource ?? []),
          catchError(() => of([] as Person[]))
        );
    forkJoin([people(URLS.SYSTEM_ADMIN), people(URLS.SYSTEM_USER)])
      .pipe(untilDestroyed(this))
      .subscribe(([admins, users]) => {
        this.severalAdmins.set(admins.length > 1);
        const all = new Map([...admins, ...users].map(p => [p.id, p]));
        this.people.set(
          [...all.values()].sort(
            (a, b) =>
              +(b.id === this.me) - +(a.id === this.me) ||
              nameOf(a).localeCompare(nameOf(b))
          )
        );
        this.peopleKnown.set(true);
        if (this.by()) this.read(this.params());
      });
  }

  private readPersonal(): void {
    if (this.personalRead) return;
    this.personalRead = true;
    this.context
      .personal()
      .pipe(untilDestroyed(this))
      .subscribe(personal => {
        this.personal.set(personal);
        this.setCallTest();
      });
  }

  /** Any call tells what the server notes about them. */
  private askForReal(): void {
    if (this.asking) return;
    this.asking = true;
    this.calls
      .calls({ limit: 1 })
      .pipe(
        catchError(() => of(null)),
        untilDestroyed(this)
      )
      .subscribe(page => {
        this.knowsSlow.set(!!page?.views?.includes('log'));
        if (page?.fieldsSince !== undefined) {
          this.fieldsSince.set(page.fieldsSince);
        }
        if (
          this.asksFields() &&
          (this.fieldsSince() !== undefined || this.knowsSlow())
        ) {
          this.read(this.params());
        } else if (page?.fieldsSince !== undefined) {
          this.readReal();
        }
        this.probed.set(true);
        if (page) this.kept.set(keptText(page));
        const call = page?.rows[0];
        if (!call) return;
        this.notesReal.set(call.realFields !== undefined);
        this.mixed.set(call.lookup === undefined);
        if (this.mixed()) this.setCallTest();
      });
  }

  private readTables(): void {
    const api = this.api();
    if (api === this.tablesOf) return;
    this.tablesOf = api;
    this.tables.set([]);
    if (!api) return;
    this.context
      .tables(api)
      .pipe(untilDestroyed(this))
      .subscribe(tables => {
        if (api === this.api()) this.tables.set(tables ?? []);
      });
  }

  /** How many there are of each outcome; null on an older server. */
  private count(filter: CallFilter, asked: CallFilter) {
    return this.calls
      .calls({
        ...filter,
        outcome: undefined,
        console: undefined,
        ...asked,
        counts: true,
        limit: 1,
      })
      .pipe(
        map(page => page?.counts ?? null),
        catchError(() => of(null))
      );
  }

  private readReal(): void {
    this.realRead.unsubscribe();
    this.realCount.set('');
    this.adminReads.set(0);
    const filter = this.callFilter();
    const known = this.fieldsSince() !== undefined && this.logged().calls;
    if (!known || filter.traceId || filter.clientIp) return;
    const count = (asked: CallFilter) =>
      this.count(filter, asked).pipe(map(counts => counts?.all.calls ?? null));
    this.realRead = forkJoin([
      count({ personal: 'real', lookup: undefined }),
      // The list says what it leaves out.
      filter.console === false && !filter.personal && !filter.outcome
        ? count({ personal: 'any', lookup: true, console: true })
        : of(0),
    ])
      .pipe(untilDestroyed(this))
      .subscribe(([real, byAdmins]) => {
        this.realCount.set(real === null ? '' : countText(real));
        this.adminReads.set(byAdmins ?? 0);
      });
  }

  /** The numbers beside the list. For what the server cannot count there is
   *  no number rather than a wrong one. */
  private readSummary(): void {
    this.summaryRead.unsubscribe();
    this.readReal();
    this.counted.set(null);
    this.tallies.set(null);
    const filter = this.callFilter();
    if (
      filter.traceId ||
      filter.clientIp ||
      this.onlyPersonal() ||
      this.onlyReal()
    ) {
      return;
    }
    // Older servers would count without it.
    if (
      this.fieldsSince() === undefined &&
      (filter.personal || filter.column || filter.admins !== undefined)
    ) {
      return;
    }
    const tallied = this.count(filter, {
      ...(filter.personal === 'real' && { personal: undefined }),
      lookup: false,
    });
    this.summaryRead = tallied
      .pipe(
        tap(tallies => {
          this.tallies.set(tallies);
          this.leadToTests();
        }),
        // Added up per key they are not told apart by how long they took.
        switchMap(tallies =>
          filter.slow
            ? of(null)
            : this.callCounts.read(filter, { tests: !tallies })
        ),
        catchError(() => of(null)),
        untilDestroyed(this)
      )
      .subscribe(counted => {
        this.counted.set(counted);
        this.leadToTests();
      });
  }

  /** Filters live in the address: they survive a reload and can be sent on. */
  go(change: Params): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: change,
      queryParamsHandling: 'merge',
      replaceUrl: !('view' in change),
    });
  }

  /** How personal data went out, or how long it took. */
  setAnswer(answer: string): void {
    const slow = answer === 'slow';
    this.go({
      slow: slow ? 1 : null,
      personal: slow ? null : answer || null,
    });
  }

  /** One of the kinds in the bar, and none of the others. */
  show(kind: Params): void {
    this.go({
      outcome: null,
      tests: null,
      pages: null,
      show: null,
      ...(this.personalIn() === 'real' && { personal: null }),
      ...kind,
    });
  }

  typed(change: Params): void {
    this.typed$.next(change);
  }

  trackPlace = (i: number): number => i;

  /** Another API has other tables. */
  setApi(api: string): void {
    this.go({ api: api || null, table: null });
  }

  open(total: Total, outcome: Outcome | null): void {
    this.go({
      ...(total.service === null
        ? { key: total.appId, person: total.userId }
        : { api: total.service, table: null }),
      outcome,
      tests: null,
      pages: null,
      show: null,
    });
  }

  clear(): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        view: this.view() === 'calls' ? null : this.view(),
        days: this.params()['days'] ?? null,
      },
      replaceUrl: true,
    });
  }

  refresh(): void {
    this.news.forget();
    this.read(this.params());
    this.version.update(n => n + 1);
  }

  /** A role was changed in the list, which reads itself again. */
  refreshNumbers(): void {
    this.news.forget();
    if (this.logged().calls) this.readSummary();
  }

  /** Everything that is filtered, not only what is on screen. */
  exportCalls(): void {
    const only = this.callTest();
    const filter = this.callFilter();
    this.save(
      'calls',
      this.calls.collect(
        paging => this.calls.calls({ ...filter, ...paging }),
        MOST_ROWS,
        { only, pages: MOST_PAGES }
      ),
      callRows
    );
  }

  exportChanges(): void {
    const only = this.changeTest();
    const filter = this.changeFilter();
    const roles = new Map<number, string>();
    const quiet = <T>(read: Observable<T[]>) =>
      read.pipe(
        take(1),
        catchError(() => of([]))
      );
    forkJoin([
      quiet(this.callers.all()),
      quiet(this.lookup.apis()),
      this.values.read().pipe(take(1)),
    ]).subscribe(([all, apis, values]) => {
      const servers = apis
        .filter(({ type }) => hasTools(type))
        .map(({ name }) => name);
      for (const { roleId, roleName } of all) {
        if (roleId && roleName) roles.set(roleId, roleName);
      }
      this.save(
        'changes',
        this.calls
          .collect(
            paging =>
              this.calls.changes({
                ...filter,
                ...paging,
                older: paging.before === undefined || undefined,
              }),
            MOST_ROWS,
            { only, pages: MOST_PAGES }
          )
          .pipe(
            map(
              page =>
                page && {
                  ...page,
                  rows: [
                    ...page.rows,
                    ...(page.before === null
                      ? (page.older?.rows.filter(only ?? (() => true)) ?? [])
                      : []),
                  ],
                }
            )
          ),
        rows => [
          ['Time (UTC)', 'Who', 'From', 'Change', 'Name', 'Details', 'Undone'],
          ...rows.map(change => [
            utc(change.at),
            changedBy(change) ?? 'Not recorded',
            originWords(change.origin),
            changeTitle(change),
            change.name,
            changeLines(
              change,
              {
                role: id => roles.get(id) ?? null,
                byCaller: !!values?.byCaller,
                hasTools: api => servers.includes(api),
              },
              true
            ).join('; '),
            change.undone ? utc(change.undone.at) : '',
          ]),
        ]
      );
    });
  }

  private save<T>(
    name: string,
    rows$: Observable<{ rows: T[]; before: number | null } | null>,
    toRows: (rows: T[]) => Array<Array<string | number | null>>
  ): void {
    if (this.saving()) return;
    this.saving.set(true);
    rows$.pipe(untilDestroyed(this)).subscribe({
      next: page => {
        this.saving.set(false);
        if (!page) return;
        const day = new Date().toISOString().slice(0, 10);
        saveRawAsFile(toCsv(toRows(page.rows)), `${name}-${day}.csv`, 'csv');
        if (page.before !== null) {
          this.snackbar.openSnackBar(
            `The file holds the newest ${page.rows.length.toLocaleString('en-US')}. Choose a shorter period or fewer keys for the rest.`,
            'warning'
          );
        }
      },
      error: () => {
        this.saving.set(false);
        this.snackbar.openSnackBar('The file could not be made.', 'error');
      },
    });
  }

  trackFirst = (_: number, e: [unknown, string]): unknown => e[0];
  trackId = (_: number, e: { id: number | string }): number | string => e.id;
  trackName = (_: number, e: { name: string }): string => e.name;
  trackText = (_: number, text: string): string => text;
  trackTotal = (_: number, row: { total: Total }): string => row.total.id;
}

function nameOf({ name, email, id }: Person): string {
  return name || email || `#${id}`;
}
