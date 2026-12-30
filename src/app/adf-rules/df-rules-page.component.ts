import { AsyncPipe, NgComponentOutlet, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import {
  ActivatedRoute,
  NavigationSkipped,
  Router,
  RouterLink,
} from '@angular/router';
import { Clipboard } from '@angular/cdk/clipboard';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  catchError,
  concat,
  defer,
  filter,
  map,
  of,
  shareReplay,
  switchMap,
  take,
  timer,
  toArray,
} from 'rxjs';
import { injectCheckedApis } from '../adf-home/df-home-health/checked-apis';
import { DfApiHealthService } from '../adf-home/df-home-health/df-api-health.service';
import { DfDataMaskingApiService } from '../adf-data-masking/data-masking-api.service';
import { baselineToShow } from '../adf-compliance/baseline-choice';
import { DfComplianceApiService } from '../adf-compliance/compliance-api.service';
import { highOpen } from '../adf-compliance/compliance-words';
import { DfStoppedKeysService } from '../adf-home/df-home-health/df-stopped-keys.service';
import {
  notCheckedText,
  overText,
  serverText,
  wrongParts,
} from '../adf-home/df-home-health/health-words';
import { newsTime } from '../adf-home/news-time';
import { ROUTES } from '../shared/types/routes';
import { DfUndoToastService } from '../shared/components/df-undo-toast/df-undo-toast.component';
import { countText } from '../shared/calls/call-counts';
import { DfCallsService } from '../shared/calls/df-calls.service';
import { madeBy } from '../shared/calls/press-words';
import { DfNewsService } from '../shared/news/df-news.service';
import {
  Cell,
  DfCellOpenComponent,
} from '../shared/rules/df-cell-open.component';
import { DfMarkComponent } from '../shared/rules/df-mark.component';
import {
  ApiNote,
  DfRuleTableComponent,
  DraftColumn,
} from '../shared/rules/df-rule-table.component';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { layoutOf } from '../shared/rules/rule-rows';
import type { Api } from '../shared/rules/rules.types';
import { sayOf } from '../shared/rules/say';
import { listed } from '../shared/rules/sentence';
import { DFStorageService } from '../shared/services/df-storage.service';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { DfEmptyServerService } from '../shared/shell/df-empty-server.service';
import {
  changesDoor,
  draftDoor,
  healthDoor,
  rulesDoor,
  showDoor,
  stopDoor,
} from '../shared/shell/doors';
import { DfMayOpenService } from '../shared/shell/may-open.service';
import { parseDfDate } from '../shared/utilities/access-usage';
import { normalizeError } from '../shared/utilities/app-error';
import { DfCellActionsComponent } from './df-cell-actions.component';
import { KeptDrafts } from '../adf-draft/kept-drafts';
import { DRAFT, draftColumn } from './draft-column';
import { DfDailyTriesComponent } from './df-daily-tries.component';
import { DfRulesFilterComponent, Only } from './df-rules-filter.component';
import { DfRulesNewsComponent } from './df-rules-news.component';
import { DfTablePageComponent } from './df-table-page.component';
import { DfQuestionsService } from './questions.service';
import { Down, callersOf, foundText, headlineOf } from './situation';
import { Waiting, askedText, othersOf, waitingOf } from './waiting';

/** The table is drawn and has its own numbers before the check begins. */
const CHECK_AFTER_MS = 1500;
/** The page opens without what waits when that takes longer than this. */
const WAIT_MS = 600;
const FIRST_LOOK_DAYS = 7;
const MOST_CHANGES = 200;
const DAY = 86_400_000;

/**
 * The first page: does everything hold, what is broken, what waits for me,
 * what waits for others, and below it who gets what. The address says what is
 * open: `?find=`, `?only=personal`, `?caller=`, `?api=`, `?table=`; an API
 * with a table is the page of that table.
 */
@Component({
  selector: 'df-rules-page',
  standalone: true,
  imports: [
    AsyncPipe,
    NgComponentOutlet,
    NgIf,
    MatButtonModule,
    RouterLink,
    TranslocoPipe,
    DfCellActionsComponent,
    DfCellOpenComponent,
    DfDailyTriesComponent,
    DfMarkComponent,
    DfRuleTableComponent,
    DfRulesFilterComponent,
    DfRulesNewsComponent,
    DfTablePageComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-rules-page.component.html',
  styleUrls: ['./df-rules-page.component.scss'],
})
export class DfRulesPageComponent implements OnInit {
  readonly rules = inject(DfRulesService);
  readonly health = inject(DfApiHealthService);
  private may = inject(DfMayOpenService);
  private newsService = inject(DfNewsService);
  private calls = inject(DfCallsService);
  private checks = inject(DfComplianceApiService);
  private questions = inject(DfQuestionsService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private transloco = inject(TranslocoService);
  private undo = inject(DfUndoToastService);
  private snackbar = inject(DfSnackbarService);
  private clipboard = inject(Clipboard);
  private user = inject(DfUserDataService);
  private destroyRef = inject(DestroyRef);

  private query = toSignal(this.route.queryParamMap);
  readonly cell = signal<Cell | null>(null);
  /** The address asks for the columns of a cell; opened once. */
  readonly listed = signal(false);
  private columns = signal<string | null>(null);
  @ViewChild(DfRuleTableComponent) table?: DfRuleTableComponent;

  readonly full = computed(() => this.may.who() === 'admin');
  private say = computed(() => sayOf(this.transloco));
  private t = (key: string, params?: Record<string, unknown>): string =>
    this.transloco.translate(key, params);
  private when = (at: Date): string =>
    newsTime(at, new Date(), this.transloco.getActiveLang());
  private day = (at: string): string => {
    const date = parseDfDate(at);
    return date ? this.when(date) : '';
  };

  private asked = (name: string): string | null =>
    this.query()?.get(name) ?? null;

  // ---- what the address asks for ----

  /** Its own page: a table of one API. */
  readonly tablePlace = computed(() => {
    const [api, table] = [this.asked('api'), this.asked('table')];
    return api && table ? { api, table } : null;
  });
  readonly only = computed<Only>(() => {
    const only = this.asked('only');
    return only === 'personal' || only === 'broken' ? only : null;
  });
  readonly find = computed(() => this.asked('find')?.trim() ?? '');
  /** A table by its name alone, or a word that is one. */
  readonly found = computed(() => {
    const name = (this.asked('table') ?? this.find()).toLowerCase();
    if (!name) return null;
    const api = this.rules
      .apis()
      .find(one =>
        this.rules.tables(one).names.some(table => table.toLowerCase() === name)
      );
    const table =
      api &&
      this.rules.tables(api).names.find(one => one.toLowerCase() === name);
    return api && table ? { api: api.name, table } : null;
  });
  private matching = computed(() => {
    const text = this.find().toLowerCase();
    const book = this.rules.book();
    if (!text || !book || this.found()) return null;
    const has = (one: string) => one.toLowerCase().includes(text);
    const callers = book.groups
      .filter(
        group =>
          group.callers.some(({ name }) => has(name)) ||
          group.seats.some(({ role }) => has(role.name))
      )
      .map(({ id }) => id);
    const apis = new Set(
      book.apis
        .filter(({ name, label }) => has(name) || has(label))
        .map(({ name }) => name)
    );
    const tables = book.apis.some(api => book.tables(api).names.some(has));
    return { callers, apis, tables, has };
  });
  readonly callers = computed(() => {
    const caller = this.asked('caller');
    if (caller) return [caller];
    const found = this.matching();
    return found && !found.apis.size && !found.tables ? found.callers : null;
  });
  readonly apis = computed(() => {
    const name = this.asked('api');
    if (name) return (api: Api) => api.name === name;
    const found = this.matching();
    if (found?.apis.size) return (api: Api) => found.apis.has(api.name);
    return null;
  });
  private downNames = computed(
    () => new Set(this.down().map(({ api }) => api.name))
  );
  /** What does not answer is broken too, whoever tried it. */
  readonly tableOnly = computed(() =>
    this.only() === 'personal' ? 'personal' : null
  );
  readonly tables = computed(() => {
    const [book, found] = [this.rules.book(), this.matching()];
    if (this.only() === 'broken' && book) {
      const down = this.downNames();
      return (api: Api, table: string) =>
        down.has(api.name) ||
        book.seats.some(({ who }) => {
          const result = book.rule(who, api, table)?.proof?.result;
          return !!result && result !== 'as-said';
        });
    }
    return found?.tables && !found.apis.size
      ? (_: Api, table: string) => found.has(table)
      : null;
  });
  readonly narrowed = computed(
    () =>
      !!this.find() ||
      !!this.asked('caller') ||
      !!this.asked('api') ||
      !!this.asked('table')
  );
  /** A few lines need no filter. */
  readonly filters = computed(() => {
    const book = this.rules.book();
    return (
      !!book &&
      (this.narrowed() || !!this.only() || layoutOf(book) === 'counts')
    );
  });
  readonly personal = computed(() => !!this.rules.book()?.facts.values);
  /** Lists of tables that were not read, while a name is looked for in them. */
  readonly unread = computed(() => {
    if (!this.find() || this.found()) return [];
    return this.rules
      .apis()
      .filter(
        api =>
          api.kind === 'tables' &&
          !api.charged &&
          this.rules.tables(api).state === 'unread'
      );
  });
  readonly foundLine = computed(() => {
    const [book, at] = [this.rules.book(), this.found()];
    const api = at && book?.api(at.api);
    return book && api ? foundText(book, api, at.table, this.say()) : null;
  });

  // ---- how it is ----

  private checked = injectCheckedApis();
  private links = this.checked.links;
  private rows = this.checked.rows;
  readonly down = computed<Down[]>(() => {
    const check = this.health.check();
    if (!check?.at) return [];
    const since = this.health.failingSince();
    return check.failed.flatMap(({ id, error }) => {
      const api = this.rules.apis().find(one => one.id === id);
      return api
        ? {
            api,
            error: error ? this.t(error) : '',
            since: since[api.name] ? this.when(since[api.name]) : '',
          }
        : [];
    });
  });
  readonly checking = computed(() => {
    const check = this.health.check();
    return !!check && !check.at;
  });
  readonly headline = computed(() => {
    const book = this.rules.book();
    if (!book) return null;
    const check = this.health.check();
    const time = (at: string) => this.day(at);
    return headlineOf(
      {
        book,
        check:
          check?.at || !this.full()
            ? {
                down: this.down(),
                parts: wrongParts(check?.parts ?? [], this.t, time),
                answered: check?.answered ?? 0,
                skipped: check ? notCheckedText(check, this.t) : '',
                time: check?.at ? this.when(check.at) : '',
              }
            : null,
        now: this.everything(),
      },
      this.say()
    );
  });
  /** The server itself; its page says the rest. */
  readonly server = computed(() =>
    this.full() ? serverText(this.health.server(), this.t, this.day) : null
  );
  readonly healthDoor = healthDoor();
  /** What was wrong in the check before and is well now. */
  readonly over = computed(() => {
    const check = this.health.check();
    return check?.at ? overText(check, this.t) : '';
  });

  // ---- what waits ----

  private isAdmin = this.may.who() === 'admin';
  private last$ = this.newsService.lastVisit().pipe(
    catchError(() => of(null)),
    take(1),
    shareReplay(1)
  );
  private news = toSignal(
    this.isAdmin
      ? this.last$.pipe(
          switchMap(last => this.newsService.since(last)),
          map(({ items }) => ({ items, failed: false })),
          catchError(() => of({ items: [], failed: true }))
        )
      : of({ items: [], failed: false })
  );
  readonly newsFailed = computed(() => !!this.news()?.failed);
  /** The lines the page of changes has for this time. */
  private changes = toSignal(
    this.isAdmin
      ? this.last$.pipe(
          switchMap(last => {
            const since = last ?? new Date(Date.now() - FIRST_LOOK_DAYS * DAY);
            return this.calls.presses({ since, limit: MOST_CHANGES }).pipe(
              switchMap(page =>
                page
                  ? of(madeBy(page, this.user.userData?.id))
                  : // Without a log of changes: what other records tell.
                    this.newsService.changes(since).pipe(
                      map(({ rows }) => ({
                        n: rows.reduce((sum, { count }) => sum + count, 0),
                        more: false,
                        who: [
                          ...new Set(rows.flatMap(({ by }) => by?.name ?? [])),
                        ],
                      }))
                    )
              ),
              map(made => ({ ...made, since, visit: !!last }))
            );
          }),
          catchError(() => of(null))
        )
      : of(null)
  );
  private stopped = toSignal(
    this.isAdmin ? inject(DfStoppedKeysService).read() : of(null)
  );
  private decisions = toSignal(this.isAdmin ? this.questions.live$ : of(null));
  /** The baseline its own page opens, with its open checks of the highest
   *  level. */
  private baseline = toSignal(
    this.isAdmin
      ? inject(DfDataMaskingApiService)
          .baselines()
          .pipe(
            switchMap(list => {
              const one = baselineToShow(list);
              return one?.score?.fail
                ? this.checks.get(one.id, true).pipe(
                    map(({ controls }) => ({
                      name: one.name,
                      n: highOpen(controls),
                      followed: !!one.chosen || one.adopted,
                    }))
                  )
                : of(null);
            }),
            catchError(() => of(null))
          )
      : of(null)
  );
  /** Without what the headline says already. */
  readonly waiting = computed(() => {
    const lead = this.foundLine() ? undefined : this.headline()?.lead;
    return this.everything().filter(({ id }) => id !== lead?.id);
  });
  private everything = computed<Waiting[]>(() => {
    const book = this.rules.book();
    if (!book || !this.full()) return [];
    return waitingOf(
      {
        book,
        decisions: this.decisions() ?? null,
        news: (this.news()?.items ?? []).filter(
          item => !this.newsService.isTicked(item)
        ),
        stopped: this.stopped()?.keys ?? [],
        // Without one that is followed, only where there is personal data.
        baseline:
          this.baseline()?.followed || book.admins() ? this.baseline() : null,
        when: this.when,
      },
      this.say()
    );
  });
  /** Known, so that "nothing" may be said. */
  readonly known = computed(
    () => !!this.news() && !this.newsFailed() && this.stopped() !== undefined
  );
  readonly nothing = computed(
    () => this.full() && this.known() && !this.everything().length
  );
  readonly others = computed(() =>
    othersOf(this.decisions() ?? null, this.day, this.say())
  );
  readonly mails = computed(() => this.decisions()?.meta.mail === 'ready');
  /** What changed since the last visit, one's own as well: "since your last
   *  visit" is what somebody looks for after an hour away, too. */
  readonly changed = computed(() => {
    const made = this.changes();
    if (!made?.n) return null;
    const { n, more, who, since, visit } = made;
    const say = this.say();
    const names = who.map(name =>
      name === 'You' ? say.text('rules.others.you') : name
    );
    const count = countText(n, more);
    return {
      lead: visit
        ? say.text('rules.others.sinceVisit', { since: this.when(since) })
        : say.text('rules.others.inWeek'),
      text: say.text(
        `rules.others.${names.length ? 'changesBy' : 'changes'}`,
        { n: count, who: listed(names, say) },
        n
      ),
      door: changesDoor({ since: since.toISOString() }),
    };
  });

  readonly notes = computed(() => {
    const notes = new Map<string, ApiNote>();
    const [book, links] = [this.rules.book(), this.links()];
    if (!book) return notes;
    const say = this.say();
    const down = new Map(this.down().map(one => [one.api.name, one]));
    for (const api of book.apis) {
      const bad = down.get(api.name);
      const link = links?.(api.name);
      const right = askedText(
        api.name,
        this.decisions() ?? null,
        this.day,
        say
      );
      notes.set(api.name, {
        ...(link && {
          door: { path: link, text: this.t('rules.wait.open') },
        }),
        ...(right && { right }),
        ...(bad && {
          mark: { tone: 'no' as const, word: say.text('rules.page.doesNot') },
          wrong: true,
          left: [
            bad.error.replace(/\.$/, ''),
            bad.since && say.text('rules.page.since', { when: bad.since }),
          ]
            .filter(Boolean)
            .join(', '),
          short: bad.since
            ? say.text('rules.page.since', { when: bad.since })
            : '',
          ...(!callersOf(book, api).length && {
            right: say.text('rules.table.noneCalls'),
          }),
        }),
      });
    }
    return notes;
  });

  // ---- the page itself ----

  private empty = inject(DfEmptyServerService).empty;
  /** The first page of a server that holds nothing yet. It stays when a
   *  database is connected on it, until somebody presses Rules. */
  readonly starting = signal(false);
  readonly start$ = defer(() =>
    import('../adf-draft/df-first-page.component').then(
      m => m.DfFirstPageComponent
    )
  ).pipe(shareReplay(1));
  private waited = toSignal(timer(WAIT_MS).pipe(map(() => true)));
  /** Held back a moment, so that what waits does not push the table down. */
  readonly ready = computed(
    () =>
      !!this.rules.book() &&
      (this.empty() !== null || !this.full() || !!this.waited()) &&
      (!!this.news() || !!this.waited())
  );
  readonly addCaller = draftDoor();
  /** What somebody drafted and left: it waits beside what is in force. */
  private left = inject(KeptDrafts).other('*');
  private leftDoor = this.left && {
    path: this.addCaller.path,
    query: this.router.parseUrl(`/?${this.left.address}`).queryParams,
  };
  readonly draft = computed<DraftColumn | null>(() => {
    const book = this.rules.book();
    const column =
      book && this.left ? draftColumn(this.left.draft, book, this.say()) : null;
    return column && this.leftDoor && { ...column, door: this.leftDoor };
  });

  /** A cell opens in place; one of a draft opens the draft. */
  open(cell: Cell): void {
    if (cell.who === DRAFT && this.leftDoor) {
      const { path, query } = this.leftDoor;
      void this.router.navigate([path], { queryParams: query });
      return;
    }
    this.listed.set(false);
    this.cell.set(cell);
  }
  private agentsPath = `/${ROUTES.AI}/${ROUTES.AI_MCP}`;
  readonly agents = computed(() =>
    this.may.mayOpen(this.agentsPath) ? this.agentsPath : null
  );
  /** To the page that asks what must stop, where there is a key. */
  readonly stopKey = computed(() => {
    const door = stopDoor();
    return this.rules
      .book()
      ?.seats.some(({ callers }) => callers.some(({ works }) => works)) &&
      this.may.mayOpen(door.path)
      ? door
      : null;
  });
  readonly addData = draftDoor({ kind: 'api' });
  readonly show = computed(() =>
    showDoor({
      caller: this.asked('caller'),
      api: this.asked('api') ?? this.found()?.api,
      table: this.found()?.table,
    })
  );
  readonly busy = signal('');
  readonly wrong = signal('');
  readonly reminded = signal('');

  constructor() {
    this.rules.countAgain();
    inject(DFStorageService).setIsFirstUser();
    // The search asks for a check with an address.
    this.route.queryParamMap
      .pipe(
        filter(query => query.has('check')),
        takeUntilDestroyed()
      )
      .subscribe(() => {
        this.checkWhenKnown(0);
        this.go({ check: null }, true);
      });
    effect(() => this.empty() && this.starting.set(true), {
      allowSignalWrites: true,
    });
    this.router.events
      .pipe(
        filter(event => event instanceof NavigationSkipped),
        takeUntilDestroyed()
      )
      .subscribe(() => this.starting.set(!!this.empty()));
    // An address that asks for something else has another cell open.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe(query => {
      this.cell.set(null);
      this.columns.set(query.get('columns'));
    });
    effect(
      () => {
        const [table, book] = [this.columns(), this.rules.book()];
        const [caller, name] = [this.asked('caller'), this.asked('api')];
        const api = book && name ? book.api(name) : null;
        const who = api && caller && book?.rule(caller, api, table)?.who;
        if (!table || !who) return;
        this.columns.set(null);
        this.listed.set(true);
        this.cell.set({ who, api, table });
      },
      { allowSignalWrites: true }
    );
    // On a large server the lists come with the API that was asked for.
    effect(
      () => {
        const book = this.rules.book();
        const name = this.asked('api');
        const api = name && book?.api(name);
        if (api && !api.charged && this.rules.tables(api).state === 'unread') {
          this.rules.readTables(api);
        }
      },
      { allowSignalWrites: true }
    );
  }

  /** The server asks a database only when it is told to. That is right after
   *  a failure, and where somebody pressed although it can cost money. */
  readTables(api: Api): void {
    this.rules.readTables(
      api,
      !!api.charged || this.rules.tables(api).state === 'failed'
    );
  }

  ngOnInit(): void {
    this.checkWhenKnown(CHECK_AFTER_MS);
  }

  /** The list of APIs may come later than the page. */
  private checkWhenKnown(after: number): void {
    timer(after, 300)
      .pipe(
        filter(() => this.rows().length > 0),
        take(1),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() =>
        after ? this.health.refresh(this.rows()) : this.check()
      );
  }

  check(): void {
    if (!this.checking()) this.health.start(this.rows());
  }

  go(query: Record<string, string | null>, replaceUrl = false): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: query,
      queryParamsHandling: 'merge',
      replaceUrl,
    });
  }

  clear(): void {
    const { path } = rulesDoor();
    void this.router.navigate([path]);
  }

  readUnread(): void {
    this.unread().forEach(api => this.rules.readTables(api));
  }

  close(): void {
    this.cell.set(null);
    this.table?.focusStop();
  }

  /** The line goes until something newer of it happens. */
  done({ news }: Waiting): void {
    if (!news) return;
    const back = this.newsService.tick(news);
    this.undo.open(
      this.t('home.ticked'),
      this.t('giveAccess.columns.undo'),
      back
    );
  }

  apply({ id, apply }: Waiting): void {
    if (!apply) return;
    this.busy.set(id);
    this.wrong.set('');
    this.questions
      .apply(apply)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set('');
          this.snackbar.openSnackBar(this.t('rules.wait.applied'), 'success');
        },
        error: error => {
          this.busy.set('');
          this.wrong.set(normalizeError(error).message);
        },
      });
  }

  /** By mail where one goes out, else as links to pass on. */
  remind(ids: number[]): void {
    if (this.busy()) return;
    this.busy.set('remind');
    this.wrong.set('');
    this.reminded.set('');
    const mails = this.mails();
    concat(
      ...ids.map(id =>
        mails ? this.questions.remind(id) : this.questions.link(id)
      )
    )
      .pipe(toArray(), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: answers => {
          this.busy.set('');
          const sent = mails
            ? answers.every(answer => (answer as { mailed?: boolean }).mailed)
            : this.clipboard.copy(answers.join('\n'));
          if (sent) {
            this.reminded.set(
              this.t(`rules.others.${mails ? 'reminded' : 'copied'}`)
            );
          } else {
            this.wrong.set(
              this.t(`rules.others.${mails ? 'notSent' : 'notCopied'}`)
            );
          }
        },
        error: error => {
          this.busy.set('');
          this.wrong.set(normalizeError(error).message);
        },
      });
  }
}
