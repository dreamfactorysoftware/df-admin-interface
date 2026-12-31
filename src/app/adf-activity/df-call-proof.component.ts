import { Clipboard } from '@angular/cdk/clipboard';
import { NgFor, NgIf } from '@angular/common';
import {
  HttpClient,
  HttpErrorResponse,
  HttpResponse,
} from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Input,
  OnChanges,
  SimpleChanges,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  Subscription,
  catchError,
  map,
  of,
  take,
  timeout,
} from 'rxjs';
import { readMaskingNotice } from '../adf-data-explorer/masking-notice';
import { costsPerUse } from 'src/app/shared/rules/charged';
import type { Caller } from '../shared/access/access.types';
import { VERB, canCall, reaches } from '../shared/access/access-rule';
import { unseenText } from '../shared/access/access-words';
import { DfCallersService } from '../shared/access/df-callers.service';
import { DfServerAddressService } from '../shared/access/df-server-address.service';
import {
  ScannedColumn,
  looksPersonal,
  personalByScan,
} from '../shared/access/personal-data';
import { BASE_URL } from '../shared/constants/urls';
import { askAs } from '../shared/live/ask-as';
import {
  Viewer,
  WRONG_KEY,
  curlFor,
  openingOrder,
} from '../shared/live/live-data';
import { noteOwnCall } from '../shared/live/own-calls';
import { DfPaidReadsService } from '../shared/live/paid-reads.service';
import { DfCoveredComponent } from '../shared/rules/df-covered.component';
import { DfMarkComponent } from '../shared/rules/df-mark.component';
import type { Sent } from '../shared/access/answers';
import { DfStatusMeaningComponent } from '../shared/access/df-status-meaning.component';
import { isSensitive } from '../shared/live/places';
import { DfRulesService } from '../shared/rules/df-rules.service';
import type { Api } from '../shared/rules/rules.types';
import { sayOf } from '../shared/rules/say';
import type { Tone } from '../shared/rules/sentence';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { whoIs } from '../shared/shell/who';
import { ROUTES } from '../shared/types/routes';
import { VERBATIM_KEYS, silent } from '../shared/utilities/http-contexts';
import {
  Target,
  Tried,
  asExpected,
  bodyLines,
  fetchFor,
  forbiddenFor,
  mayRead,
  outcomeOf,
  pathOf,
} from './call-proof';

const SCAN_MS = 5000;
/** Tables that are named one by one. */
const NAMED = 4;
const TIME = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/**
 * What a key really gets: the call, made with it, with no key, with a wrong one
 * and as the person looking. Only GET, so nothing is changed. A database that
 * costs money per use is asked only after somebody said that this is known.
 */
@Component({
  selector: 'df-call-proof',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatCheckboxModule,
    RouterLink,
    TranslocoPipe,
    DfCoveredComponent,
    DfMarkComponent,
    DfStatusMeaningComponent,
  ],
  templateUrl: './df-call-proof.component.html',
  styleUrls: ['./df-call-proof.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfCallProofComponent implements OnChanges {
  /** Number of the key. */
  @Input({ required: true }) keyId!: number;
  @Input() api = '';
  @Input() table = '';
  /** A page of its own: the answer is the headline, and it asks by itself. On
   *  the page of a key it does so while nobody else has called with it. */
  @Input() page = false;
  /** Raise it when the key or its role changed. */
  @Input() version = 0;

  @ViewChild('title') private title?: ElementRef<HTMLElement>;

  private http = inject(HttpClient);
  private callers = inject(DfCallersService);
  private rules = inject(DfRulesService);
  private server = inject(DfServerAddressService);
  private paid = inject(DfPaidReadsService);
  private users = inject(DfUserDataService);
  private clipboard = inject(Clipboard);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);
  private say = sayOf(this.transloco);
  private t = (key: string, fill?: Record<string, string | number>) =>
    this.say.text(`stop.proof.${key}`, fill);
  readonly corsPath = `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.CORS}`;

  readonly ready = signal(false);
  readonly failed = signal(false);
  readonly caller = signal<Caller | null>(null);
  readonly viewer = signal<Viewer>('none');
  readonly tries = signal<Tried[]>([]);
  readonly busy = signal(false);
  readonly knows = signal(false);
  readonly copied = signal('');
  readonly shown = signal(false);
  private wanted = signal<Target | null>(null);
  private asked = signal<Target | null>(null);
  private personal = signal<ReadonlyMap<string, Map<string, string[]> | null>>(
    new Map()
  );
  private reading = new Subscription();
  private asking = new Subscription();
  private began = false;

  private databases = computed<readonly Api[]>(() =>
    this.rules.apis().filter(({ kind, on }) => kind === 'tables' && on)
  );
  /** Every table there is; those of paid databases only as far as a role names
   *  them, since nobody asked for the list. */
  private all = computed<Target[]>(() =>
    this.databases().flatMap(api => {
      const list = this.rules.tables(api);
      const names =
        list.state === 'ready' ? [...list.names] : this.namedIn(api.name);
      return openingOrder(names, new Set(), api.name).map(table => ({
        api: api.name,
        table,
      }));
    })
  );
  private readable = computed(() => {
    const caller = this.caller();
    return caller ? this.all().filter(one => mayRead(caller, one)) : [];
  });
  /** What can be chosen: what it reads, and the one that was asked for. */
  readonly choices = computed(() => {
    const wanted = this.wanted();
    const readable = this.readable();
    return wanted &&
      !readable.some(one => this.keyOf(one) === this.keyOf(wanted))
      ? [...readable, wanted]
      : readable;
  });
  readonly target = computed(() => this.wanted() ?? this.readable()[0] ?? null);
  /** Whether a list that can hold a table of this key is still read. */
  readonly listing = computed(() => {
    const rows = this.caller()?.rows ?? [];
    return (
      this.rules.state() === 'loading' ||
      this.databases().some(
        api =>
          reaches(rows, api.name) && this.rules.tables(api).state === 'reading'
      )
    );
  });
  /** A paid database it reaches, whose tables nobody has asked for. */
  readonly unread = computed(
    () =>
      this.databases().find(
        api =>
          reaches(this.caller()?.rows ?? [], api.name) &&
          this.isPaid(api.name) &&
          this.rules.tables(api).state === 'unread'
      ) ?? null
  );
  /** It may read more than is known here: its role or the APIs could not be
   *  read, or an API it reads is not in the list or does not say what it has.
   *  Only whoever sees every API knows what a role for all of them reads. */
  readonly notKnown = computed(() => {
    const caller = this.caller();
    if (!caller) return false;
    if (caller.accessKnown === false) return true;
    const reads = caller.rows.filter(
      ({ verbMask, requestorMask }) => verbMask & VERB.GET && requestorMask & 1
    );
    return (
      !!reads.length &&
      (this.rules.state() === 'failed' ||
        !!unseenText(reads) ||
        // No API can have this name, so only rows for every API answer.
        (whoIs(this.users.userData) !== 'admin' &&
          canCall(reads, '\u0000', 'GET', '_table/a')) ||
        this.databases().some(
          api =>
            reaches(reads, api.name) &&
            this.rules.tables(api).state === 'failed'
        ))
    );
  });
  /** All that this key has to be refused, but what can cost money. */
  readonly refusals = computed(() => {
    const caller = this.caller();
    const here = this.target();
    const book = this.rules.book();
    const sensitive = ({ api: name, table }: Target) => {
      const api = this.rules.apis().find(one => one.name === name);
      return !!book && !!api && isSensitive(book, { api, table });
    };
    return caller && here
      ? forbiddenFor(
          caller,
          here,
          this.all().filter(({ api }) => !this.isPaid(api)),
          sensitive
        )
      : [];
  });
  /** What stands in the list above them. */
  readonly allowed = computed(() => {
    const refused = new Set(this.refusals().map(this.keyOf));
    return this.choices().filter(one => !refused.has(this.keyOf(one)));
  });
  /** The next one: those that were tried come last. */
  readonly forbidden = computed(() => {
    const tried = new Set(this.tries().map(this.keyOf));
    const all = this.refusals();
    return all.find(one => !tried.has(this.keyOf(one))) ?? all[0] ?? null;
  });
  readonly isForbidden = computed(() => {
    const caller = this.caller();
    const here = this.target();
    return !!caller && !!here && !!this.asked() && !mayRead(caller, here);
  });
  readonly costs = computed(() => {
    const here = this.target();
    return !!here && this.isPaid(here.api);
  });
  readonly path = computed(() => {
    const here = this.target();
    return here ? pathOf(here) : '';
  });
  readonly viewers = computed(() => {
    const caller = this.caller();
    return caller
      ? [caller.keyId, 'you' as const, 'none' as const, 'wrong' as const].map(
          viewer => ({
            viewer,
            id: typeof viewer === 'number' ? 'key' : viewer,
            name: this.nameFor(viewer),
          })
        )
      : [];
  });
  /** The newest answer to what is on screen. */
  readonly last = computed(
    () =>
      this.tries().find(
        one => one.viewer === this.viewer() && one.path === this.path()
      ) ?? null
  );
  /** Personal, and it came as it is stored. */
  readonly hidden = computed<ReadonlySet<string>>(() => {
    const last = this.last();
    if (!last || last.outcome !== 'rows' || this.shown()) return new Set();
    const scan = this.personal().get(last.api);
    const found = scan?.get(last.table)?.map(name => name.toLowerCase());
    const covered = new Set(last.covered);
    const rows = (last.body as { resource: object[] }).resource;
    return new Set(
      [...new Set(rows.flatMap(row => Object.keys(row ?? {})))]
        .filter(name =>
          // Until the scan has answered nothing is shown that could be one.
          scan === undefined
            ? true
            : found
              ? found.includes(name.toLowerCase())
              : looksPersonal(name)
        )
        .map(name => name.toLowerCase())
        .filter(name => !covered.has(name))
    );
  });
  readonly lines = computed(() => {
    const last = this.last();
    return last
      ? bodyLines(last.body, new Set(last.covered), this.hidden())
      : [];
  });
  readonly headline = computed(() => {
    const name = this.caller()?.name ?? '';
    const here = this.target();
    const last = this.last();
    const fill = { name, table: here?.table ?? '' };
    if (!here) {
      return {
        text:
          this.listing() || this.unread()
            ? name
            : this.t(this.notKnown() ? 'head.notKnown' : 'head.nothing', fill),
      };
    }
    if (!last) return { text: this.t('head.ask', fill) };
    const who =
      typeof last.viewer === 'number' ? 'key' : (last.viewer as string);
    return {
      text: this.say.text(
        `stop.proof.head.${who}.${last.outcome}`,
        { ...fill, n: last.rows },
        last.outcome === 'rows' ? last.rows : undefined
      ),
    };
  });
  readonly mark = computed(() => {
    const last = this.last();
    return last && this.markOf(last);
  });
  /** "Tried at 14:09:52, as its role says. Its role Portal reads loans." */
  readonly lead = computed(() => {
    const last = this.last();
    const mark = this.mark();
    const at = last && this.timeOf(last);
    const role = this.caller()?.roleName;
    const tables = this.readable();
    const reads =
      tables.length > NAMED
        ? this.say.text(
            'stop.proof.tables',
            { n: tables.length },
            tables.length
          )
        : this.say.list(tables.map(one => this.nameOf(one)));
    return [
      at
        ? mark
          ? this.t('triedSo', { at, how: mark.word })
          : this.t('triedAt', { at })
        : '',
      // Those that are known here may not be all of them.
      role && tables.length && !this.notKnown()
        ? this.t('allows', { role, reads })
        : '',
    ]
      .filter(Boolean)
      .join(' ');
  });
  /** What one can send on, once both sides were tried with the key. */
  readonly summary = computed(() => {
    const caller = this.caller();
    const own = this.tries().filter(({ viewer }) => viewer === caller?.keyId);
    const got = own.find(({ outcome }) => outcome === 'rows');
    const refused = [
      ...new Set(
        own
          .filter(({ outcome, expected }) => outcome === 'refused' && expected)
          .map(one => this.nameOf(one))
      ),
    ];
    if (!caller || !got || !refused.length) return '';
    return [
      this.t('sentence', {
        name: caller.name,
        table: got.table,
        other: this.say.list(refused.reverse()),
      }),
      got.covered.length
        ? this.t('cameCovered', { columns: this.say.list(got.covered) })
        : '',
    ]
      .filter(Boolean)
      .join(' ');
  });

  constructor() {
    // A list that nobody has read is read, but not where that can cost money.
    effect(
      () => {
        if (!this.caller()) return;
        for (const api of this.databases()) {
          const { state } = this.rules.tables(api);
          if (
            state === 'unread' &&
            !costsPerUse(api) &&
            !this.lists.has(api.id)
          ) {
            this.lists.add(api.id);
            untracked(() => this.rules.readTables(api));
          }
        }
      },
      { allowSignalWrites: true }
    );
    // The page asks by itself, once, and never where it can cost money.
    effect(
      () => {
        // One database that does not answer holds up none of the others.
        const here = this.ready() ? this.target() : null;
        const asks = this.page || !!this.caller()?.neverUsed;
        if (!here || !asks || this.began || this.costs()) return;
        untracked(() => this.run());
      },
      { allowSignalWrites: true }
    );
    this.destroyRef.onDestroy(() => {
      this.reading.unsubscribe();
      this.asking.unsubscribe();
    });
  }
  private lists = new Set<number>();

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['keyId'] || changes['version']) {
      const first = !!changes['keyId'];
      if (first) {
        this.ready.set(false);
        this.began = false;
        this.tries.set([]);
        this.server
          .load()
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({ error: () => undefined });
      }
      this.read(!changes['version']?.firstChange && !first);
    }
    if (changes['api'] || changes['table']) {
      this.wanted.set(
        this.api && this.table ? { api: this.api, table: this.table } : null
      );
    }
  }

  read(fresh = false): void {
    this.failed.set(false);
    this.reading.unsubscribe();
    this.reading = this.callers
      .all(fresh)
      .pipe(take(1))
      .subscribe({
        next: all => {
          const caller = all.find(({ keyId }) => keyId === this.keyId) ?? null;
          const before = this.caller();
          this.caller.set(caller);
          if (before?.keyId !== this.keyId) this.viewer.set(this.keyId);
          this.ready.set(true);
        },
        error: () => this.failed.set(!this.ready()),
      });
  }

  /** Tables that the role of this key names, where no list is known. */
  private namedIn(service: string): string[] {
    return [
      ...new Set(
        (this.caller()?.rows ?? [])
          .filter(({ service: name }) => name === service)
          .flatMap(({ component }) => {
            const [, table] = /^_table\/([^/*{]+)/.exec(component ?? '') ?? [];
            return table ? [table] : [];
          })
      ),
    ];
  }

  private isPaid(service: string): boolean {
    if (this.paid.isAgreed(service)) return false;
    const api = this.rules.apis().find(({ name }) => name === service);
    // Not known: then it could.
    return !api || costsPerUse(api);
  }

  // ---- what is asked ------------------------------------------------------

  pick(place: string): void {
    const found = [...this.choices(), ...this.refusals()].find(
      one => this.keyOf(one) === place
    );
    if (!found) return;
    this.wanted.set(found);
    this.shown.set(false);
    this.knows.set(false);
    this.askAgainFor();
  }

  choose(viewer: Viewer): void {
    this.viewer.set(viewer);
    this.shown.set(false);
    this.askAgainFor();
  }

  /** After the first try a choice is a question, too. */
  private askAgainFor(): void {
    if (this.tries().length && !this.last() && !this.costs()) this.run();
  }

  /** Asks first whether the cost is known. */
  readTables(api: Api): void {
    this.rules.readTables(api, true);
  }

  press(): void {
    const here = this.target();
    if (!here || this.busy()) return;
    if (this.costs()) {
      if (!this.knows()) return;
      this.paid.agree(here.api);
      this.knows.set(false);
    }
    this.run();
  }

  tryForbidden(): void {
    const caller = this.caller();
    const to = this.forbidden();
    if (!caller || !to || this.busy()) return;
    this.asked.set(this.target());
    this.wanted.set(to);
    this.viewer.set(caller.keyId);
    this.shown.set(false);
    this.run();
  }

  back(): void {
    const caller = this.caller();
    this.wanted.set(this.asked());
    this.asked.set(null);
    if (caller) this.viewer.set(caller.keyId);
    this.shown.set(false);
  }

  private run(): void {
    const here = this.target();
    const caller = this.caller();
    if (!here || !caller) return;
    const viewer = this.viewer();
    const path = pathOf(here);
    // Somebody pressed first: the page does not ask as well.
    this.began = true;
    // Another list that comes later does not change what is on screen.
    this.wanted.set(here);
    const started = performance.now();
    this.busy.set(true);
    this.readPersonal(here.api);
    this.asking.unsubscribe();
    this.asking = this.answerTo(
      `${BASE_URL}/${path}`,
      viewer,
      caller
    ).subscribe(({ status, body, covered }) => {
      const { outcome, rows } = outcomeOf(status, body, viewer);
      const at = new Date();
      this.busy.set(false);
      this.tries.update(before => [
        {
          ...here,
          id: before.length + 1,
          at,
          viewer,
          path,
          status,
          ms: Math.round(performance.now() - started),
          outcome,
          rows,
          covered,
          expected: asExpected(outcome, viewer, mayRead(caller, here)),
          body,
        },
        ...before,
      ]);
      if (typeof viewer === 'number') {
        noteOwnCall(viewer, status, caller.neverUsed);
      }
      if (this.page && document.activeElement === document.body) {
        this.title?.nativeElement.focus({ preventScroll: true });
      }
    });
  }

  private answerTo(
    url: string,
    viewer: Viewer,
    { apiKey }: Caller
  ): Observable<{ status: number; body: unknown; covered: string[] }> {
    const asked$: Observable<HttpResponse<unknown>> =
      viewer === 'you'
        ? this.http.get<unknown>(url, {
            observe: 'response',
            context: silent().set(VERBATIM_KEYS, true),
          })
        : askAs(
            url,
            viewer === 'wrong'
              ? WRONG_KEY
              : viewer === 'none'
                ? undefined
                : apiKey
          );
    return asked$.pipe(
      map(res => ({
        status: res.status,
        body: res.body,
        covered: (readMaskingNotice(res.headers)?.fields ?? []).map(name =>
          name.toLowerCase()
        ),
      })),
      catchError((error: HttpErrorResponse) =>
        of({
          status: error.status ?? 0,
          body: error.status ? error.error : null,
          covered: [],
        })
      )
    );
  }

  /** What the last scan marked as personal; else the names have to do. */
  private readPersonal(service: string): void {
    if (this.personal().has(service)) return;
    this.http
      .get<{ resource?: ScannedColumn[] }>(
        `${BASE_URL}/system/data_masking/column`,
        { params: { service }, context: silent() }
      )
      .pipe(
        timeout(SCAN_MS),
        map(res => personalByScan(res?.resource ?? [])),
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(found =>
        this.personal.update(all => new Map(all).set(service, found))
      );
  }

  // ---- in words -----------------------------------------------------------

  keyOf = ({ api, table }: Target): string => `${api}/${table}`;
  labelOf = ({ api }: Target): string =>
    this.rules.apis().find(({ name }) => name === api)?.label ?? api;
  nameOf = (one: Target): string =>
    new Set([...this.choices(), ...this.refusals()].map(({ api }) => api))
      .size > 1
      ? this.t('tableIn', { table: one.table, api: this.labelOf(one) })
      : one.table;
  nameFor = (viewer: Viewer): string =>
    typeof viewer === 'number'
      ? (this.caller()?.name ?? `${viewer}`)
      : this.t(`viewer.${viewer}`);
  /** What the call was sent with; nothing to say of a session. */
  sentOf = ({ viewer }: Tried): Sent | null =>
    viewer === 'you'
      ? null
      : typeof viewer === 'number'
        ? this.caller()?.active === false
          ? 'off'
          : 'key'
        : viewer;
  timeOf = ({ at }: Tried): string => TIME.format(at);
  answerOf = ({ status, outcome, rows }: Tried): string =>
    status
      ? `${status}, ${this.say.text(
          `stop.proof.got.${outcome}`,
          { n: rows },
          outcome === 'rows' ? rows : undefined
        )}`
      : this.t('noAnswer');
  markOf({
    expected,
    outcome,
    viewer,
  }: Tried): { tone: Tone; word: string } | null {
    if (expected === null) return null;
    return expected
      ? {
          tone: 'on',
          word: this.t(typeof viewer === 'number' ? 'asSaid' : 'asItShould'),
        }
      : {
          tone: 'no',
          word: this.t(
            outcome === 'failed'
              ? 'broken'
              : outcome === 'refused' || typeof viewer === 'number'
                ? 'notAsSaid'
                : 'open'
          ),
        };
  }

  copy(form: 'curl' | 'fetch'): void {
    const caller = this.caller();
    if (!caller) return;
    const url = `${this.server.origin()}${BASE_URL}/${this.path()}`;
    this.copyText(
      form === 'curl'
        ? curlFor(url, this.viewer(), caller.apiKey)
        : fetchFor(url, caller.apiKey)
    );
  }

  copyText(text: string): void {
    const done = this.clipboard.copy(text);
    this.copied.set(this.say.text(done ? 'stop.copied' : 'stop.notCopied'));
  }

  byPlace = (_: number, one: Target) => this.keyOf(one);
  byViewer = (_: number, { id }: { id: string }) => id;
  byPlaceIn = (i: number) => i;
  byId = (_: number, { id }: Tried) => id;
}
