import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  TranslocoDirective,
  TranslocoService,
  provideTranslocoScope,
} from '@ngneat/transloco';
import { Subscription, catchError, map, of, switchMap, tap } from 'rxjs';
import { DfCallsService } from '../shared/calls/df-calls.service';
import { paperTime } from '../shared/calls/when';
import { costsPerUse } from 'src/app/shared/rules/charged';
import { Line, forMeeting, fullest } from '../shared/compare/compare.logic';
import {
  Compared,
  CompareSubject,
  DfCompareService,
  accessIn,
} from '../shared/compare/df-compare.service';
import { layOut } from '../shared/compare/print-paper';
import { rankTables } from '../shared/compare/tables';
import { DfNewKeysRealComponent } from '../shared/access/df-new-keys-real.component';
import {
  Words,
  newKeysReal,
  readerGroups,
  stillOpen,
} from '../shared/compare/who-reads';
import { DfPaidReadsService } from '../shared/live/paid-reads.service';
import { DfCoveredComponent } from '../shared/rules/df-covered.component';
import { DfMarkComponent } from '../shared/rules/df-mark.component';
import { adminsGet, adminsSaid } from '../shared/access/values-state';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { sayOf } from '../shared/rules/say';
import { Tone, listed, timeText } from '../shared/rules/sentence';
import { SAMPLE_NAME } from '../shared/sample/sample-name';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { draftDoor, rulesDoor } from '../shared/shell/doors';
import { DfMayOpenService } from '../shared/shell/may-open.service';
import { REFUSED_DAYS, refusedOf } from './refused-calls';
import { ShowCell, gotOf, isAdminAi, nobodyGot, shownOf } from './show-picture';
import { isLeaving } from 'src/app/shared/utilities/route';

type State =
  /** Which table shows the most. */
  | 'choosing'
  | 'reading'
  | 'press'
  | 'costs'
  | 'pick'
  | 'nothing'
  | 'failed'
  | 'empty'
  | 'ready';

const MASKING = '/api-security/data-masking';
const AUDIT = '/api-security/compliance';
const NAME = 'person_name';
/** In a headline; the table below has them all. */
const MOST_KINDS = 2;
/** From so many on the others are counted. */
const MOST_NAMES = 5;

const isWords = (value: unknown): value is Words =>
  typeof value === 'object' && value !== null && 'key' in value;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * One record, asked for as everybody who may call: on the screen for the person
 * who wants to see that a rule holds, and as a sheet of paper for somebody who
 * has never seen DreamFactory. Every answer is a real one. Values of real
 * people stay covered until a press, and a database that costs money per use
 * is asked only after somebody said that this is known.
 */
@Component({
  selector: 'df-show-page',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    MatButtonModule,
    RouterLink,
    TranslocoDirective,
    DfCoveredComponent,
    DfMarkComponent,
    DfNewKeysRealComponent,
  ],
  providers: [provideTranslocoScope('compare')],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-show-page.component.html',
  styleUrls: ['./df-show-page.component.scss'],
})
export class DfShowPageComponent {
  readonly rules = inject(DfRulesService);
  private compare = inject(DfCompareService);
  private log = inject(DfCallsService);
  private paid = inject(DfPaidReadsService);
  private may = inject(DfMayOpenService);
  private transloco = inject(TranslocoService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private user = toSignal(inject(DfUserDataService).userData$);

  private query = toSignal(this.route.queryParamMap);
  private asked = (name: string) => this.query()?.get(name) ?? '';
  private words = toSignal(this.transloco.selectTranslation('compare'));

  readonly masking = MASKING;
  readonly audit = AUDIT;
  /** The checks come with masking. */
  readonly hasAudit = computed(
    () => !!this.rules.book()?.facts.values && this.may.mayOpen(AUDIT)
  );
  readonly back = rulesDoor();
  readonly addData = draftDoor({ kind: 'api' });
  readonly paper = computed(() => this.asked('view') === 'paper');
  readonly service = computed(() => this.asked('api'));
  readonly table = computed(() => this.asked('table'));

  readonly state = signal<State>('choosing');
  readonly busy = signal(false);
  readonly knows = signal(false);
  readonly subject = signal<CompareSubject | null>(null);
  readonly compared = signal<Compared | null>(null);
  readonly at = signal(0);
  readonly shown = signal(false);
  private reading = new Subscription();
  private takeAway: (() => void) | null = null;

  readonly databases = computed(() =>
    this.rules.apis().filter(({ kind, on }) => kind === 'tables' && on)
  );
  readonly api = computed(
    () => this.databases().find(({ name }) => name === this.service()) ?? null
  );
  readonly label = computed(() => this.api()?.label ?? this.service());
  readonly sample = computed(() => this.service().startsWith(SAMPLE_NAME));
  /** Those with personal data first. */
  readonly tables = computed(() => {
    const api = this.api();
    const names = api ? this.rules.tables(api).names : [];
    const subject = this.subject();
    const ranked = rankTables(
      subject?.values,
      this.service(),
      subject ? accessIn(subject) : []
    ).map(one => one.table);
    // A role can still name a table that is gone.
    const there = names.length
      ? ranked.filter(name => names.includes(name))
      : ranked;
    return [
      ...new Set([...(this.table() ? [this.table()] : []), ...there, ...names]),
    ];
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.reading.unsubscribe();
      this.afterPrint();
    });
    // The store knows which APIs cost money, so nothing is asked before it.
    const place = computed(() => `${this.service()}\n${this.table()}`);
    const known = computed(
      () => !!this.rules.book() || this.rules.state() === 'failed'
    );
    effect(
      () => {
        place();
        if (known()) untracked(() => this.start());
      },
      { allowSignalWrites: true }
    );
  }

  private start(): void {
    this.reading.unsubscribe();
    this.subject.set(null);
    this.compared.set(null);
    this.knows.set(false);
    this.at.set(0);
    this.shown.set(this.sample());
    const [api, service, table] = [this.api(), this.service(), this.table()];
    const costs = api
      ? costsPerUse(api) && !this.paid.isAgreed(service)
      : // Not known: then it could.
        !!service && this.rules.state() === 'failed';
    if (service && table && costs) return this.state.set('costs');
    if (service && table) {
      // Opening a page reads no row of real people.
      return this.pressed || this.sample()
        ? this.read()
        : this.state.set('press');
    }
    // The list of tables costs nothing where rows do not.
    if (api && !costs && this.rules.tables(api).state === 'unread') {
      this.rules.readTables(api);
    }
    this.state.set('choosing');
    this.reading = this.compare
      .suggest(service || undefined)
      .subscribe(best => {
        if (best) this.go({ api: best.service, table: best.table }, true);
        else this.state.set(this.databases().length ? 'pick' : 'nothing');
      });
  }

  /** Somebody asked for a record here: the next table is read at once. */
  private pressed = false;

  read(): void {
    this.pressed ||= !this.sample();
    this.state.set('reading');
    this.busy.set(true);
    this.reading = this.compare
      .read(this.service(), this.table())
      .pipe(
        tap(subject => {
          this.subject.set(subject);
          this.at.set(fullest(subject.records, subject.personal));
        }),
        switchMap(subject => this.compare.forMeeting(subject, this.at()))
      )
      .subscribe({
        next: compared => {
          this.busy.set(false);
          this.compared.set(compared);
          const { own, records } = this.subject() as CompareSubject;
          this.state.set(
            own?.status !== 200 ? 'failed' : records.length ? 'ready' : 'empty'
          );
        },
        error: () => {
          this.busy.set(false);
          this.state.set('failed');
        },
      });
  }

  /** `next`: another record. The picture stays until the new one is there. */
  again(next = false): void {
    const subject = this.subject();
    if (this.busy()) return;
    if (!subject || this.state() !== 'ready') return this.start();
    if (next) this.at.update(at => (at + 1) % subject.records.length);
    this.busy.set(true);
    this.reading.unsubscribe();
    this.reading = this.compare.forMeeting(subject, this.at()).subscribe({
      next: compared => {
        this.busy.set(false);
        this.compared.set(compared);
      },
      error: () => {
        this.busy.set(false);
        this.state.set('failed');
      },
    });
  }

  /** "Ask" was pressed before the box was ticked. */
  readonly knowAsked = signal(false);

  agree(know?: HTMLInputElement): void {
    if (!this.knows()) {
      this.knowAsked.set(true);
      know?.focus();
      return;
    }
    this.paid.agree(this.service());
    this.read();
  }

  /** Steps the page takes by itself replace the address. */
  go(query: Record<string, string | null>, replaceUrl = false): void {
    if (replaceUrl && isLeaving(this.router)) return;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: query,
      queryParamsHandling: 'merge',
      replaceUrl,
    });
  }

  // ---- the picture ----

  private picture = computed(() => {
    const compared = this.compared();
    return compared ? forMeeting(compared.picture) : null;
  });
  /** Kinds of personal data by the name of their field. A field that nobody has
   *  decided about is none: it stays covered here, and is listed as open. */
  private kinds = computed(() => {
    const found = new Map<string, string>();
    for (const one of this.subject()?.scan ?? []) {
      const kind = (one as { class?: string | null }).class;
      if (one.verdict !== 'clear' && one.verdict !== 'review' && kind) {
        found.set(one.column, kind);
      }
    }
    return found;
  });
  /** Lines of the caller the page was opened for. */
  private wanted = computed(() => {
    const who = this.asked('caller');
    const seat = who ? this.rules.book()?.seat(who) : null;
    const ids = [who, ...(seat?.callers.map(({ id }) => id) ?? [])];
    return ids.flatMap(id => {
      const [kind, n] = id.split(':');
      return kind === 'key' ? [`key-${n}`, `agent-${n}`] : [];
    });
  });
  /** The sheet has a receiver: what is worked out for keys nobody has made, and
   *  what is left to do here, is no matter of theirs. */
  readonly forSomebody = computed(
    () => this.paper() && !!this.forWhom().trim()
  );
  readonly model = computed(() => {
    const picture = this.picture();
    if (!picture) return null;
    const lines = this.forSomebody()
      ? picture.lines.filter(({ kind }) => kind !== 'newKey')
      : picture.lines;
    return shownOf(
      { ...picture, lines },
      this.kinds(),
      this.shown(),
      this.wanted()
    );
  });
  /** Bars that are in the picture, so that each has its word. */
  readonly looks = computed(() => {
    const cells = this.model()?.rows.flatMap(row => row.cells) ?? [];
    return (['covered', 'hidden'] as const).filter(look =>
      cells.some(cell => cell.look === look)
    );
  });
  readonly time = computed(() => {
    const at = this.compared()?.at;
    return at ? timeText(at.toISOString()) : '';
  });
  readonly notShown = computed(() => this.picture()?.more.join(', ') ?? '');
  readonly notShownReal = computed(
    () => this.picture()?.moreReal?.join(', ') ?? ''
  );
  readonly personal = computed(() => !!this.compared()?.picture.personal);
  readonly newKeysReal = computed(() => {
    const subject = this.subject();
    return !!subject && newKeysReal(subject);
  });
  /** A mail address breaks before its @ and nowhere else, if it has to. */
  partsOf = (text: string): string[] => text.split(/(?=@)/);
  readonly count = computed(() => this.subject()?.records.length ?? 0);

  /** Several share a column: "get", not "gets". */
  many = (line: Line): boolean => this.namesIn(line).length > 1;

  /** A caller is its key, whatever comes in with it: so an agent and the key
   *  that was made for it are one. */
  private namesIn(line: Line): string[] {
    const own = line.kind === 'agent' && line.via ? line.via : line.name;
    return [
      ...new Set([
        ...own.split(', '),
        ...(line.agents ?? []).flatMap(({ name, via }) =>
          (via ?? name).split(', ')
        ),
      ]),
    ];
  }

  /** Fewer than five are named, all of them. */
  private named(names: string[]): string {
    const say = sayOf(this.transloco);
    return names.length < MOST_NAMES ? say.list(names) : listed(names, say);
  }

  nameOf(line: Line): string {
    if (line.kind === 'you') {
      return this.paper()
        ? this.t('gets', { who: this.from() })
        : this.t('you');
    }
    if (line.kind === 'none') return this.t('none');
    if (line.kind === 'newKey') return this.t('newKey');
    return this.named(this.namesIn(line));
  }

  /** What stands small below a name: what kind of caller, asked when. */
  aboutOf(line: Line): string {
    const at = this.time();
    if (line.kind === 'you') {
      return this.t(line.agents?.length ? 'asAdminAi' : 'asAdmin');
    }
    if (line.kind === 'newKey') return this.t('workedOut');
    if (line.kind === 'none') return this.t('askedAt', { at });
    const kind = isAdminAi(line)
      ? 'adminAi'
      : line.kind === 'agent'
        ? 'agent'
        : line.agents?.length
          ? 'keyAndAgent'
          : 'key';
    return this.t(line.stopped ? 'stoppedAt' : `about.${kind}`, { at });
  }

  /** "Full name" for full_name; what it is where that is known. */
  labelOf(field: string): string {
    const kind = this.kinds().get(field);
    return kind
      ? capital(this.kindOf(kind))
      : capital(field.replace(/_/g, ' '));
  }
  /** Two fields of one kind need their names, also on paper. */
  readonly doubled = computed(() => {
    const kinds = this.model()?.rows.flatMap(({ kind }) => kind ?? []) ?? [];
    return new Set(kinds.filter((kind, i) => kinds.indexOf(kind) !== i));
  });
  private kindOf(kind: string): string {
    const key = `one.${kind}`;
    const text = this.t(key);
    return text.endsWith(key) ? kind.replace(/_/g, ' ') : text;
  }
  private kindList(kinds: string[], either: boolean): string {
    const say = sayOf(this.transloco);
    return listed(
      [...new Set(kinds)].map(kind => this.kindOf(kind)),
      say,
      either
    );
  }

  word = (cell: ShowCell): string => this.t(`cell.${cell.text}`);

  // ---- the headline ----

  /** Whose record it is: a name only where the people are made up. */
  private what = computed(() => {
    const { own } = this.subject() ?? {};
    const records = this.subject()?.records ?? [];
    const field = [...this.kinds()].find(([, kind]) => kind === NAME)?.[0];
    const name = field && records[this.at()]?.[field];
    return this.sample() && own && typeof name === 'string'
      ? name
      : this.t('record', { table: this.table() });
  });
  readonly headline = computed(() => {
    const [model, picture] = [this.model(), this.picture()];
    if (!this.words() || !model?.hero || !picture) return '';
    const { hero } = model;
    // This page asked, with the key of the caller, and not the caller itself.
    const who =
      hero.kind === 'none'
        ? this.t('somebody')
        : this.t(this.many(hero) ? 'askedWithSome' : 'askedWith', {
            who: this.nameOf(hero),
          });
    const { real, covered } = gotOf(hero, picture, this.kinds());
    const how =
      hero.outcome === 'nothing'
        ? 'nothing'
        : !['everything', 'masked'].includes(hero.outcome)
          ? 'noAnswer'
          : real.length
            ? 'real'
            : covered.length
              ? 'none'
              : 'all';
    return this.t(`${hero.kind === 'none' ? 'headline' : 'with'}.${how}`, {
      who,
      what: this.what(),
      kinds: this.kindList(
        (how === 'real' ? real : covered).slice(0, MOST_KINDS),
        how === 'none'
      ),
    });
  });
  /** Green: asked, and it got no real value. */
  readonly good = computed(() => {
    const [model, picture] = [this.model(), this.picture()];
    if (!model?.hero || !picture) return false;
    const { hero } = model;
    const { real, covered } = gotOf(hero, picture, this.kinds());
    return (
      hero.outcome === 'nothing' ||
      (hero.outcome === 'masked' && !real.length && !!covered.length)
    );
  });
  /** The record as the one of the headline gets it. */
  readonly big = computed(() => {
    const model = this.model();
    if (!model?.hero?.cells.length) return [];
    const at = model.columns.indexOf(model.hero);
    return at < 0
      ? []
      : model.rows.map(({ field, cells }) => ({ field, cell: cells[at] }));
  });
  readonly admins = computed(() => {
    const { values, service, table } = this.subject() ?? {};
    const got = values && adminsGet(values, service, table);
    return got
      ? {
          text: adminsSaid(
            values,
            (key, params) => this.transloco.translate(key, params),
            service,
            table
          ),
          /** An AI tool, or somebody, gets real values in their name. */
          real: got.who !== 'none',
        }
      : null;
  });
  readonly others = computed(() =>
    (this.model()?.others ?? []).map(line => ({
      name: this.nameOf(line),
      got: this.gotText(line),
    }))
  );
  /** Keys that read it and that nobody asked as. */
  readonly notAsked = computed(() => {
    const { readers } = this.subject() ?? {};
    const ids = new Set(this.compared()?.picture.lines.map(({ id }) => id));
    return this.named(
      (readers?.keys ?? [])
        .filter(({ id }) => !ids.has(`key-${id}`) && !ids.has(`agent-${id}`))
        .map(({ name }) => name)
    );
  });

  // ---- the sheet ----

  readonly forWhom = signal('');
  readonly from = computed(() => {
    const user = this.user();
    return user?.name || user?.email || '';
  });
  readonly day = computed(() =>
    (this.compared()?.at ?? new Date()).toLocaleDateString('en-US', {
      dateStyle: 'long',
    })
  );
  /** No key and no agent was asked, so nothing is said about them: null while
   *  there is one, else whether somebody without a key got nothing. */
  private onlyNoKey = computed(() => {
    const lines = this.picture()?.lines ?? [];
    return lines.some(({ kind }) => ['key', 'agent'].includes(kind))
      ? null
      : lines.some(
          ({ kind, outcome }) => kind === 'none' && outcome === 'nothing'
        );
  });
  readonly paperTitle = computed(() => {
    const picture = this.picture();
    if (!this.words() || !picture) return '';
    const onlyNoKey = this.onlyNoKey();
    if (onlyNoKey !== null) {
      return this.t(`paper.${onlyNoKey ? 'onlyNoKey' : 'plain'}`, {
        table: this.table(),
      });
    }
    const { covered, real } = nobodyGot(picture, this.kinds());
    const table = this.table();
    if (real.length) {
      const [first] = real;
      const names = [
        ...new Set(real.flatMap(({ line }) => this.namesIn(line))),
      ];
      // What all of them get; else the sentence is about the first one.
      const all = first.kinds.filter(kind =>
        real.every(({ kinds }) => kinds.includes(kind))
      );
      const [who, kinds] =
        names.length < MOST_NAMES && all.length
          ? [names, all]
          : [this.namesIn(first.line), first.kinds];
      const more = names.length - who.length;
      return this.t(
        `paper.${more ? 'someGot' : who.length > 1 ? 'theyGet' : 'got'}`,
        {
          who: this.named(who),
          n: more,
          kinds: this.kindList(kinds.slice(0, MOST_KINDS), false),
          table,
        }
      );
    }
    return covered.length
      ? this.t(this.sample() ? 'paper.nobodySample' : 'paper.nobody', {
          kinds: this.kindList(covered.slice(0, MOST_KINDS), true),
          table,
        })
      : this.t('paper.plain', { table });
  });
  readonly paperGood = computed(() => {
    const picture = this.picture();
    if (!picture) return false;
    if (this.onlyNoKey() !== null) return !!this.onlyNoKey();
    const { covered, real } = nobodyGot(picture, this.kinds());
    return !!covered.length && !real.length;
  });
  /** What came back, a sentence each. */
  private askedKeys = computed(() => [
    ...new Set(
      (this.compared()?.picture.lines ?? []).flatMap(
        ({ id }) => /^(?:key|agent)-(\d+)$/.exec(id)?.[1] ?? []
      )
    ),
  ]);
  /** What the log says these callers were refused before; read with the sheet,
   *  which is where it stands. */
  private refusedLog = toSignal(
    toObservable(
      computed(() => (this.paper() ? this.askedKeys().join() : ''))
    ).pipe(
      switchMap(keys => {
        if (!keys) return of(null);
        const since = new Date(Date.now() - REFUSED_DAYS * 86_400_000);
        return this.log.summary({ since }).pipe(
          map(found => refusedOf(found, keys.split(',').map(Number), since)),
          catchError(() => of(null))
        );
      })
    )
  );
  readonly refusedBefore = computed(() => {
    const { rows = [], since = null } = this.refusedLog() ?? {};
    const names = new Map(
      [...(this.subject()?.keys ?? []), this.subject()?.outside].flatMap(key =>
        key ? [[key.id, key.name] as const] : []
      )
    );
    return rows.map(({ keyId, name, calls, last }) => {
      const api = this.databases().find(({ name }) => name === last?.service);
      const place =
        last &&
        [
          last.table,
          last.table && last.service === this.service()
            ? ''
            : (api?.label ?? last.service),
        ]
          .filter(Boolean)
          .join(', ');
      return {
        text: this.t(`refusedBefore.${calls === 1 ? 'one' : 'many'}`, {
          who: names.get(keyId) ?? name,
          n: calls,
          when: since
            ? this.t('refusedBefore.since', { at: paperTime(since) })
            : this.t('refusedBefore.days', { n: REFUSED_DAYS }),
        }),
        last: last
          ? this.t('refusedBefore.last', { at: paperTime(last.at), place })
          : '',
      };
    });
  });
  readonly tries = computed(() =>
    (this.picture()?.lines ?? [])
      .filter(({ kind }) => ['key', 'agent', 'none'].includes(kind))
      .map(line => ({
        text: `${line.kind === 'none' ? this.t('somebody') : this.nameOf(line)} ${this.gotText(line)}`,
        tone: this.toneOf(line),
        how: this.t(
          `how.${line.outcome === 'nothing' ? 'refused' : ['everything', 'masked'].includes(line.outcome) ? 'answered' : 'noAnswer'}`,
          { at: this.time() }
        ),
      }))
  );
  /** Real values that arrived are a fact, and no proof of anything. */
  private toneOf(line: Line): Tone | null {
    const picture = this.picture();
    if (!picture || line.outcome === 'nothing') return 'on';
    if (!['everything', 'masked'].includes(line.outcome)) return 'no';
    return gotOf(line, picture, this.kinds()).real.length ? null : 'on';
  }
  private gotText(line: Line): string {
    const picture = this.picture();
    if (!picture) return '';
    if (line.outcome === 'nothing') return this.t('got.refused');
    if (!['everything', 'masked'].includes(line.outcome)) {
      return this.t('got.noAnswer');
    }
    const { real, covered } = gotOf(line, picture, this.kinds());
    const how = real.length
      ? covered.length
        ? 'both'
        : 'real'
      : covered.length
        ? 'none'
        : 'all';
    return this.t(`got.${how}`, {
      real: this.kindList(real, false),
      covered: this.kindList(covered, true),
    });
  }
  readonly groups = computed(() => {
    const subject = this.subject();
    if (!subject || !this.words()) return [];
    const { readers, scan, values } = subject;
    return readerGroups(readers, !!scan, values).map(({ sight, names }) => ({
      sight,
      names: names.map(this.say).join('; '),
    }));
  });
  readonly withoutRole = computed(() => {
    const { readers } = this.subject() ?? {};
    return readers?.keys?.length
      ? (readers.peopleWithoutRole ?? []).join(', ')
      : '';
  });
  readonly open = computed(() => {
    const [subject, compared] = [this.subject(), this.compared()];
    return subject && compared && this.words() && !this.forSomebody()
      ? stillOpen(subject, compared.picture).map(one => ({
          text: this.say(one),
          newKeys: one.key === 'newKeysReal',
        }))
      : [];
  });

  private say = ({ key, params }: Words): string =>
    this.transloco.translate(
      `compare.sheet.${key}`,
      Object.fromEntries(
        Object.entries(params ?? {}).map(([name, value]) => [
          name,
          Array.isArray(value)
            ? new Intl.ListFormat('en').format(value.map(this.say))
            : isWords(value)
              ? this.say(value)
              : value,
        ])
      )
    );

  print(): void {
    window.print();
  }

  @HostListener('window:beforeprint')
  beforePrint(): void {
    const paper = this.host.nativeElement.querySelector<HTMLElement>('.paper');
    if (!paper || this.takeAway) return;
    this.takeAway = layOut(paper, `${this.label()} ${this.table()}`);
  }

  @HostListener('window:afterprint')
  afterPrint(): void {
    this.takeAway?.();
    this.takeAway = null;
  }

  private t = (key: string, params?: Record<string, unknown>): string =>
    this.transloco.translate(`compare.view.${key}`, params);

  byIndex = (index: number): number => index;
}
