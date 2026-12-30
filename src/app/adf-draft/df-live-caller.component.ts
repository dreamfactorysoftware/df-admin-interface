import { HttpClient } from '@angular/common/http';
import { Clipboard } from '@angular/cdk/clipboard';
import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  Input,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  takeUntilDestroyed,
  toObservable,
  toSignal,
} from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  EMPTY,
  Observable,
  catchError,
  filter,
  forkJoin,
  map,
  of,
  Subscription,
  switchMap,
  take,
  tap,
} from 'rxjs';
import {
  DfKeyTextService,
  KeyFacts,
} from 'src/app/adf-apps/df-key-panel/key-text.service';
import { DfChargedRowsComponent } from 'src/app/adf-services/df-api-hub/df-charged-rows.component';
import { DfCallerValuesComponent } from 'src/app/shared/access/df-caller-values.component';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfKeyFilesService } from 'src/app/shared/access/df-key-files.service';
import { DfPageAddressComponent } from 'src/app/shared/access/df-page-address.component';
import { DfServerAddressComponent } from 'src/app/shared/access/df-server-address.component';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { DfStatusMeaningComponent } from 'src/app/shared/access/df-status-meaning.component';
import { messageFrom } from 'src/app/shared/access/message-text';
import { fetchFor } from 'src/app/shared/access/sample-code';
import { curlFor } from 'src/app/shared/access/give-access.logic';
import { DfNamedComponent } from 'src/app/shared/components/df-named/df-named.component';
import { API_KEY_HEADER } from 'src/app/shared/constants/http-headers';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { DfKeyLinkListComponent } from 'src/app/shared/key-link/df-key-link-list.component';
import { DfKeyLinkComponent } from 'src/app/shared/key-link/df-key-link.component';
import { DfKeyLinksService } from 'src/app/shared/key-link/df-key-links.service';
import { DfTryForbiddenComponent } from 'src/app/shared/live/df-try-forbidden.component';
import type { Cell } from 'src/app/shared/live/live-data';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { Place, placesOf, writesOf } from 'src/app/shared/live/places';
import {
  MOST_REFUSED,
  MOST_TRIED,
  Tried,
  TriedChange,
  addressOf,
  asSaid,
  isRefused,
  tryChange,
  tryTable,
} from 'src/app/shared/live/tries';
import { withPersonRows } from 'src/app/shared/live/person-rows';
import { costsPerUse } from 'src/app/shared/rules/charged';
import { DfArrivesComponent } from 'src/app/shared/access/df-arrives.component';
import { Arrives, Got, arrivedAs } from 'src/app/shared/access/what-arrives';
import { DfMarkComponent } from 'src/app/shared/rules/df-mark.component';
import { DfRulesService } from 'src/app/shared/rules/df-rules.service';
import { DfSentenceComponent } from 'src/app/shared/rules/df-sentence.component';
import { Say, Word, sayOf } from 'src/app/shared/rules/say';
import { Mark, sentenceOf, timeText } from 'src/app/shared/rules/sentence';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { callerDoor, callsDoor } from 'src/app/shared/shell/doors';
import { ROUTES } from 'src/app/shared/types/routes';
import { maskSecretsIn } from 'src/app/shared/utilities/mask';
import { DfLiveQuestionComponent } from './df-live-question.component';
import { byName } from './draft-words';
import { knownNames } from './line/read-request';
import { LiveNotes, Notes } from './live-notes';

type Copied = 'message' | 'call' | 'key' | 'code';

/** Names of tables in one line. */
const NAMED = 3;

/** One caller that is live: its call, what the call answers, and what to send
 *  when somebody else uses it. */
@Component({
  selector: 'df-live-caller',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    TranslocoPipe,
    DfCallerValuesComponent,
    DfChargedRowsComponent,
    DfArrivesComponent,
    DfKeyLinkComponent,
    DfKeyLinkListComponent,
    DfLiveQuestionComponent,
    DfMarkComponent,
    DfNamedComponent,
    DfPageAddressComponent,
    DfSentenceComponent,
    DfServerAddressComponent,
    DfStatusMeaningComponent,
    DfTryForbiddenComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-live-caller.component.html',
  styleUrls: ['./draft.scss', './df-live-caller.component.scss'],
})
export class DfLiveCallerComponent implements OnInit {
  readonly rules = inject(DfRulesService);
  private http = inject(HttpClient);
  private injector = inject(Injector);
  private destroyRef = inject(DestroyRef);
  private clipboard = inject(Clipboard);
  private transloco = inject(TranslocoService);
  private keyFiles = inject(DfKeyFilesService);
  private text = inject(DfKeyTextService);
  private keys = inject(DfCallersService);
  private held = inject(LiveNotes);
  private paid = inject(DfPaidReadsService);
  readonly server = inject(DfServerAddressService);
  readonly links = inject(DfKeyLinksService);
  private environment = toSignal(
    inject(DfSystemConfigDataService).environment$,
    { requireSync: true }
  );
  private texts = toSignal(this.transloco.events$);

  @Input({ required: true }) set id(id: number) {
    this.keyId.set(id);
  }
  readonly keyId = signal(0);
  @Input({ required: true }) notes: Notes | null = null;
  /** The MCP server that was made for it, by its number. */
  @Input() set agent(id: number | null) {
    this.madeServer.set(id);
  }
  /** One of several: its sentence is a heading below that of the page. */
  @Input() several = false;

  /** What the message is made from. Null: it could not be read. */
  readonly facts = signal<KeyFacts | null | undefined>(undefined);
  private reading?: Subscription;

  readonly secret = signal('');
  readonly state = signal<'wait' | 'gone' | 'failed' | 'off' | 'ready'>('wait');
  readonly tried = signal<readonly Tried[]>([]);
  /** That a table it only reads cannot be changed with it. */
  readonly triedChange = signal<TriedChange | null>(null);
  readonly trying = signal(false);
  readonly at = signal('');
  readonly copied = signal<Copied | null>(null);

  readonly receiver = signal<{ name: string; email: string } | null>(null);
  /** A web page calls with it: where that page is, is asked for. */
  readonly web = signal(false);
  readonly parts = computed(() => this.environment().platform?.rules ?? {});

  readonly caller = computed(() => {
    const roles = this.rules.book()?.facts.sheet.roles ?? [];
    return (
      roles
        .flatMap(({ callers }) => callers)
        .find(({ id }) => id === `key:${this.keyId()}`) ?? null
    );
  });
  readonly who = computed(() => `key:${this.keyId()}`);
  readonly whose = computed(() => ({ key: this.keyId() }));

  /** What it reads and what it does not, by API. */
  private places = computed(() => {
    const book = this.rules.book();
    const { reads, not } = book
      ? placesOf(book, this.who())
      : { reads: [], not: [] };
    return { reads, not, costs: reads.filter(({ api }) => costsPerUse(api)) };
  });
  /** Where a change has to be refused, and where it would not be. */
  private writes = computed(() => {
    const book = this.rules.book();
    return book
      ? writesOf(book, this.who(), this.places().reads)
      : { may: [], refused: null };
  });
  /** Something can be read that costs nothing. */
  readonly triable = computed(() =>
    this.places().reads.some(
      ({ api }) => !costsPerUse(api) || this.paid.isAgreed(api.name)
    )
  );
  /** Reading these costs money, so nobody tried them. */
  readonly untried = computed(() =>
    this.places()
      .costs.filter(({ api }) => !this.paid.isAgreed(api.name))
      .slice(0, MOST_TRIED)
  );
  /** Also where its tables could not be listed. */
  readonly chargedApis = computed(() => {
    const book = this.rules.book();
    return (book?.apis ?? []).filter(
      api =>
        costsPerUse(api) &&
        !!book?.rule(this.who(), api)?.verbs.includes('read')
    );
  });

  /** The API that a web page would read. */
  readonly webApi = computed(() => this.places().reads[0]?.api.name ?? null);
  readonly paidFor = computed(() =>
    this.untried().length || !this.places().costs.length
      ? (this.chargedApis()[0]?.label ?? null)
      : null
  );
  readonly words = computed<Word[]>(() => {
    this.texts();
    const book = this.rules.book();
    const caller = this.caller();
    if (!book || !caller) return [];
    const say = sayOf(this.transloco);
    const rules = book.apis.flatMap(api => {
      const rule = book.rule(this.who(), api);
      return rule?.verbs.length || rule?.span?.other ? [{ api, rule }] : [];
    });
    if (!rules.length) {
      return say('draft.title.nothing', { who: caller.name });
    }
    return rules
      .map(({ api, rule: known }, i) => {
        const { rule, ...about } = byName(
          known,
          book.tables(api).names,
          table => book.rule(this.who(), api, table)?.verbs ?? []
        );
        // What is covered stands in the message below it, and its limits are
        // for all of it together.
        const { values, limit } = rule;
        return sentenceOf(
          {
            ...rule,
            values: values && { ...values, covered: [] },
            limit: i === rules.length - 1 ? limit : null,
          },
          {
            api,
            ...(!i && { who: caller.name }),
            ...about,
            inApi: rules.length > 1,
          },
          say
        );
      })
      .reduce((main, next) => say('rules.and', { main, next }));
  });

  readonly wrong = computed(() => this.tried().filter(one => !asSaid(one)));
  private wrongChange = computed(() => {
    const change = this.triedChange();
    return !!change && !isRefused(change.status);
  });
  /** The number that needs a word. */
  readonly refusedWith = computed(
    () =>
      [...this.tried(), this.triedChange()].find(
        one => one && isRefused(one.status)
      )?.status ?? 0
  );
  readonly mark = computed<Mark | null>(() => {
    this.texts();
    if (!this.tried().length || this.trying()) {
      return null;
    }
    const say = sayOf(this.transloco);
    return this.wrong().length || this.wrongChange()
      ? { tone: 'no', word: say.text('draft.live.wrong') }
      : { tone: 'on', word: say.text('draft.live.tried', { at: this.at() }) };
  });

  /** "Tried 14:31: 2 tables answer. A change to claims was refused. Refused:
   *  loans." Everything else about it is in `told`. */
  readonly result = computed(() => {
    this.texts();
    const tried = this.tried();
    const change = this.triedChange();
    if (!tried.length) return '';
    const say = sayOf(this.transloco);
    const answers = tried.filter(({ status }) => status === 200).length;
    const somebody = tried.filter(({ needsPerson }) => needsPerson);
    const refused = tried.filter(
      ({ status, needsPerson }) => isRefused(status) && !needsPerson
    );
    const others = tried.filter(
      ({ status, needsPerson }) =>
        status !== 200 && !isRefused(status) && !needsPerson
    );
    const may = this.writes().may;
    const parts = [
      ...(answers
        ? [say.text('draft.live.answer', { n: answers }, answers)]
        : []),
      ...others.map(({ table, status }) =>
        status
          ? say.text('draft.live.status', { table, status })
          : say.text('draft.live.silent', { table })
      ),
    ];
    return [
      `${say.text('draft.live.tried', { at: this.at() })}${parts.length ? `: ${parts.join(', ')}` : ''}.`,
      ...(change
        ? [
            say.text(
              `draft.live.change${isRefused(change.status) ? 'Refused' : change.status ? 'Answered' : 'Silent'}`,
              { table: change.table, status: change.status }
            ),
          ]
        : may.length
          ? [say.text('draft.live.mayChange', { names: this.few(say, may) })]
          : []),
      ...(somebody.length
        ? [
            say.text('draft.live.needsPerson', {
              names: this.few(say, somebody),
            }),
          ]
        : []),
      ...(refused.length
        ? [say.text('draft.live.refused', { names: this.few(say, refused) })]
        : []),
    ].join(' ');
  });
  /** Each table that was asked for, and with which answer. */
  readonly told = computed(() => {
    this.texts();
    const say = sayOf(this.transloco);
    const change = this.triedChange();
    const names = (of: readonly { table: string }[]) =>
      say.list(of.map(({ table }) => table));
    const answered = this.tried().filter(({ status }) => status === 200);
    const refused = this.tried().filter(({ status }) => isRefused(status));
    return [
      ...(answered.length
        ? [say.text('draft.live.toldRead', { names: names(answered) })]
        : []),
      ...(refused.length
        ? [
            say.text('draft.live.toldRefused', {
              names: names(refused),
              status: refused[0].status,
            }),
          ]
        : []),
      ...(change && isRefused(change.status)
        ? [
            say.text('draft.live.toldChange', {
              names: change.table,
              status: change.status,
            }),
          ]
        : []),
    ];
  });

  /** "salaries, areas, and 3 more" */
  private few(say: Say, of: readonly { table: string }[]): string {
    const names = of.map(({ table }) => table);
    const shown = names.length > NAMED ? names.slice(0, NAMED - 1) : names;
    const more = names.length - shown.length;
    return say.list([
      ...shown,
      ...(more ? [say.text('rules.more', { n: more })] : []),
    ]);
  }

  /** Tables that nobody has tried, by name, and why. What costs money has a
   *  line of its own. */
  readonly untold = computed(() => {
    this.texts();
    if (!this.tried().length) return '';
    const was = new Set(this.tried().map(one => `${one.api}.${one.table}`));
    const { reads, not } = this.places();
    const names = [...reads, ...not]
      .filter(
        ({ api, table }) =>
          !was.has(`${api.name}.${table}`) &&
          (!costsPerUse(api) || this.paid.isAgreed(api.name))
      )
      .map(({ table }) => table);
    if (!names.length) return '';
    const more = names.length - NAMED;
    return this.transloco.translate(
      more > 0 ? 'draft.live.leftMore' : 'draft.live.left',
      {
        names: names.slice(0, NAMED).join(', '),
        n: more,
        reads: MOST_TRIED,
        refuses: MOST_REFUSED,
      }
    );
  });

  /** The first call to make: what its answer below belongs to. */
  private url = computed(() => {
    const [table] = this.places().reads;
    if (table) return `${addressOf(table.api.name, table.table)}?limit=5`;
    const book = this.rules.book();
    const whole = book?.apis.find(
      api =>
        api.kind === 'whole' &&
        api.on &&
        book.rule(this.who(), api)?.verbs.includes('read')
    );
    return whole ? `${BASE_URL}/${encodeURIComponent(whole.name)}` : '';
  });
  readonly call = computed(() =>
    this.url()
      ? curlFor(
          `${this.server.origin()}${this.url()}`,
          API_KEY_HEADER,
          this.secret()
        )
      : ''
  );
  /** On the page the key in it is covered. */
  readonly callShown = computed(() =>
    maskSecretsIn(this.call(), [this.secret()])
  );

  /** The same for a script in a page, where anybody can read the key. */
  private code = computed(() =>
    this.url()
      ? fetchFor(`${this.server.origin()}${this.url()}`, this.secret())
      : ''
  );
  readonly codeShown = computed(() =>
    maskSecretsIn(this.code(), [this.secret()])
  );

  readonly rows = computed(() =>
    this.tried().filter(({ status, allowed }) => allowed && status === 200)
  );

  /** How each column of a table comes, by its name: what the rules say, held
   *  against what came. */
  private gotIn = computed(() => {
    const book = this.rules.book();
    return new Map(
      this.places().reads.map(({ api, table }) => {
        // The rules are kept for the role behind the key.
        const who = book?.rule(this.who(), api, table)?.who ?? this.who();
        return [
          `${api.name}.${table}`,
          new Map(
            (book?.facts.values?.columns?.(api.name, table) ?? []).flatMap(
              ({ column, gets }): Array<[string, Got]> => {
                const got = gets(who);
                return got ? [[column, got]] : [];
              }
            )
          ),
        ];
      })
    );
  });

  /** A cell of an answer, as every page shows it. */
  arrives({ api, table, answer }: Tried, at: number): Arrives {
    const cell = answer?.rows[0]?.[at];
    if (!cell) return { as: 'none' };
    if (cell.kind !== 'masked') {
      return arrivedAs(cell.kind === 'null' ? null : cell.text, false);
    }
    const name = answer?.columns[at] ?? '';
    const got = this.gotIn().get(`${api}.${table}`)?.get(name);
    // Held back, a column shows by its value which of the two arrives.
    return arrivedAs(
      cell.text,
      !got || got.way === 'stored' || got.waits || got.chosen ? true : got
    );
  }

  /** What arrives otherwise than it is stored, in words. */
  readonly legend = computed(() => {
    this.texts();
    const say = sayOf(this.transloco);
    const waiting = new Set(this.waiting());
    const said = [...this.gotIn().values()].flatMap(all => [...all]);
    const covered = new Map<string, string>();
    const nothing = new Set(
      said
        .filter(([, { way, waits }]) => way === 'nothing' && !waits)
        .map(([name]) => name)
    );
    for (const one of this.rows()) {
      one.answer?.columns.forEach((name, i) => {
        const comes = this.arrives(one, i);
        if (waiting.has(name)) return;
        if (comes.as === 'covered') covered.set(name, comes.example ?? '');
        else if (comes.as === 'part') covered.set(name, comes.text);
        else if (comes.as === 'nothing') nothing.add(name);
      });
    }
    // Covered in one table and left out in another one: both are said.
    const [first] = [...covered];
    const line = (key: string, names: readonly string[], fill = {}) =>
      names.length
        ? [
            say.text(
              `draft.live.${key}`,
              { names: say.list([...names]), ...fill },
              names.length
            ),
          ]
        : [];
    return [
      ...line('covered', [...covered.keys()], {
        column: first?.[0],
        example: first?.[1],
      }),
      ...line('nothing', [...nothing]),
      ...line('held', [...waiting]),
    ];
  });

  /** Columns that are held back until somebody decides. */
  readonly waiting = computed(() => [
    ...new Set(
      [...this.gotIn().values()].flatMap(all =>
        [...all].filter(([, { waits }]) => waits).map(([name]) => name)
      )
    ),
  ]);
  readonly waitingAt = computed(() => {
    const book = this.rules.book();
    return (
      this.places().reads.find(
        ({ api, table }) =>
          book?.rule(this.who(), api, table)?.values?.held.length
      ) ?? null
    );
  });

  /** Stays after the answer, to say that it was kept. */
  readonly question = signal<{
    api: string;
    table: string;
    columns: string[];
  } | null>(null);

  private madeServer = signal<number | null>(null);
  readonly agentServer = computed(() => {
    const id = this.madeServer();
    return id ? `/${ROUTES.AI}/${ROUTES.AI_MCP}/${id}` : null;
  });
  readonly seeCalls = computed(() => callsDoor({ try: this.who() }));
  readonly record = computed(() => callerDoor(this.who()));

  constructor() {
    // What is covered is read after who reads what.
    toObservable(this.waitingAt)
      .pipe(
        filter(Boolean),
        filter(() => !this.question()),
        takeUntilDestroyed()
      )
      .subscribe(({ api, table }) =>
        this.question.set({ api: api.name, table, columns: this.waiting() })
      );
  }

  ngOnInit(): void {
    const { receiver } = this.notes ?? {};
    if (receiver?.email || receiver?.name) {
      this.receiver.set({ name: receiver.name, email: receiver.email });
    }
    this.server.load().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    this.read(this.keyId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe();
  }

  private read(id: number): Observable<unknown> {
    const key$ = this.keys.all(true).pipe(
      take(1),
      map(all => all.find(({ keyId }) => keyId === id) ?? null)
    );
    // The rules are read again after the change; before that they do not know
    // the new key.
    const known$ = knownNames(this.rules, this.injector).pipe(
      switchMap(() =>
        toObservable(this.caller, { injector: this.injector }).pipe(
          filter(Boolean),
          take(1)
        )
      ),
      switchMap(() => knownNames(this.rules, this.injector))
    );
    return key$.pipe(
      switchMap(key => {
        if (!key) {
          this.state.set('gone');
          return EMPTY;
        }
        this.secret.set(key.apiKey);
        this.readText();
        return known$.pipe(
          switchMap(() => {
            this.state.set(key.active && key.roleActive ? 'ready' : 'off');
            // The press that made it live asked for this. Later on, reading
            // rows is a press of its own.
            return this.state() === 'ready' && this.held.isNew(id)
              ? this.tryIt()
              : EMPTY;
          })
        );
      }),
      catchError(() => {
        this.state.set('failed');
        return EMPTY;
      })
    );
  }

  /** A few tables it reads and a few it does not, as anybody with the key
   *  would. What costs money waits until somebody says so. */
  private tryIt(): Observable<unknown> {
    const { reads, not } = this.places();
    const free = ({ api }: Place) =>
      !costsPerUse(api) || this.paid.isAgreed(api.name);
    const key = { id: this.keyId(), value: this.secret() };
    const asks = [
      ...reads
        .filter(free)
        .slice(0, MOST_TRIED)
        .map(({ api, table }) => tryTable(key, api.name, table, true)),
      ...not
        .filter(free)
        .slice(0, MOST_REFUSED)
        .map(({ api, table }) => tryTable(key, api.name, table, false)),
    ];
    if (!asks.length) return of(null);
    this.trying.set(true);
    const { refused } = this.writes();
    return forkJoin({
      tried: forkJoin(asks).pipe(
        switchMap(tried =>
          withPersonRows(
            this.http,
            this.caller()?.role ?? 0,
            tried,
            name => this.rules.book()?.api(name)?.id
          )
        )
      ),
      change: refused
        ? tryChange(key, refused.api.name, refused.table)
        : of(null),
    }).pipe(
      tap(({ tried, change }) => {
        this.tried.set(tried);
        this.triedChange.set(change);
        this.at.set(timeText(new Date().toISOString()));
        this.trying.set(false);
      })
    );
  }

  tryAgain(paid = false): void {
    if (this.trying()) return;
    const names = this.untried().map(({ api }) => api.name);
    (paid ? this.paid.ask([...new Set(names)]) : of(true))
      .pipe(
        switchMap(may => (may ? this.tryIt() : EMPTY)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  /** What came before is not what comes now. */
  coveredNow(): void {
    this.readText();
    this.tried.set([]);
    this.triedChange.set(null);
  }

  /** Somebody said how the columns come. */
  decided(): void {
    this.readText();
    this.tryAgain();
  }

  // What is sent

  /** On the page as it is copied, and the same as on the page of the key. It is
   *  for everybody who builds with it: each of them gets a link of their own. */
  readonly message = computed(() => {
    this.texts();
    const facts = this.facts();
    return facts
      ? messageFrom(
          this.text.textOf(facts),
          { secret: facts.key.apiKey },
          this.server,
          (key, params) => this.transloco.translate(key, params)
        )
      : '';
  });

  /** A database that costs money for each call is not asked for its tables. */
  readText(): void {
    this.facts.set(undefined);
    this.reading?.unsubscribe();
    this.reading = this.text
      .read(
        this.keyId(),
        new Set(
          (this.rules.book()?.apis ?? [])
            .filter(costsPerUse)
            .map(({ name }) => name)
        )
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(facts => this.facts.set(facts));
  }

  copyMessage(): void {
    this.copy(this.message(), 'message');
  }

  copyCode(): void {
    this.copy(this.code(), 'code');
  }

  copyCall(): void {
    this.copy(this.call(), 'call');
  }

  copyKey(): void {
    this.copy(this.secret(), 'key');
  }

  private copy(text: string, what: Copied): void {
    if (!this.clipboard.copy(text)) return;
    this.copied.set(what);
    setTimeout(() => this.copied.set(null), 4_000);
  }

  saveFile(): void {
    this.keyFiles.save(this.keyId());
  }

  byIndex = (index: number) => index;
}
