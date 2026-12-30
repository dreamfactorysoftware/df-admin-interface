import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfLinkFrameComponent } from '../adf-key-link/df-link-frame.component';
import { inText } from '../shared/calls/when';
import { DfCoveredComponent } from '../shared/rules/df-covered.component';
import { DfMarkComponent } from '../shared/rules/df-mark.component';
import { sayOf } from '../shared/rules/say';
import { kindName, listed } from '../shared/rules/sentence';
import { parseDfDate } from '../shared/utilities/access-usage';
import {
  Item,
  Look,
  NoQuestion,
  OpenQuestion,
  PARTS,
  Option,
  Written,
  choicesOf,
  dayOf,
  lookOf,
  openQuestion,
  restOf,
  sendAnswers,
  todayOf,
} from './question';

const MOST_CALLERS = 3;
const MOST_YEARS = 2;

/** Without an example a word stands there. */
const TODAY = ['real', 'covered', 'part', 'held', 'undecided'];
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const longDay = (date: Date, weekday = false): string =>
  date.toLocaleDateString('en-US', {
    ...(weekday && { weekday: 'long' }),
    month: 'long',
    day: 'numeric',
    ...(!weekday && { year: 'numeric' }),
  });
const isoDay = (date: Date): string =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(n => `${n}`.padStart(2, '0'))
    .join('-');
const inDays = (days: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return isoDay(date);
};

/**
 * A question that somebody answers by a link, without an account and mostly
 * without having seen DreamFactory before: who asks, what for, how the values
 * look now and after the answer. All examples are made up. Nothing is asked of
 * the server before a press, as mail programs open links too.
 */
@Component({
  selector: 'df-ask-page',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    MatButtonModule,
    TranslocoPipe,
    DfCoveredComponent,
    DfLinkFrameComponent,
    DfMarkComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-ask-page.component.html',
  styleUrls: ['../adf-key-link/link-page.scss', './df-ask-page.component.scss'],
})
export class DfAskPageComponent {
  private transloco = inject(TranslocoService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  private token = '';
  readonly busy = signal(false);
  readonly wrong = signal<NoQuestion | null>(null);
  readonly question = signal<OpenQuestion | null>(null);
  readonly written = signal<Written | null>(null);
  readonly chosen = signal<Record<number, string>>({});
  readonly whys = signal<Record<number, string>>({});
  readonly until = signal('');
  /** Send was pressed: what is missing is said where it is missing. */
  readonly pressed = signal(false);
  readonly least = inDays(1);
  readonly latest = inDays(MOST_YEARS * 365);

  /** Another try can help. */
  readonly again = computed(
    () =>
      !!this.token &&
      (!this.wrong() || ['wait', 'lost', 'server'].includes(this.wrong()!.why))
  );
  readonly wrongText = computed(() => {
    const wrong = this.wrong();
    if (!wrong) return '';
    const at = parseDfDate(wrong.at);
    const known = !!wrong.by && !!at;
    return this.t(
      `wrong.${wrong.why === 'answered' && !known ? 'answeredBefore' : wrong.why}`,
      {
        by: wrong.by ?? this.t('somebody'),
        at: at ? inText(at) : '',
        seconds: wrong.seconds,
      }
    );
  });

  readonly headline = computed(() => {
    const question = this.question();
    if (!question) return '';
    const { items, api } = question;
    const say = sayOf(this.transloco);
    const about = items.filter(({ caller }) => caller);
    if (!about.length) {
      const columns = items.flatMap(one => one.columns);
      return columns.length === 1
        ? this.t('headline.column', { column: columns[0].column, api })
        : this.t('headline.columns', { n: columns.length, api });
    }
    const callers = [...new Set(about.map(({ caller }) => caller as string))];
    const kinds = listed(
      [...new Set(about.flatMap(({ kind }) => kind ?? []))].map(kind =>
        kindName(kind, say)
      ),
      say
    );
    const wanted = about.every(({ ask }) => !ask || ask === 'real');
    const have = about.every(({ today }) => today === 'real');
    return this.t(`headline.${wanted ? (have ? 'goOn' : 'real') : 'some'}`, {
      who: listed(callers, say),
      kinds,
      api,
    });
  });
  /** Who asks and what for; what happens without an answer. */
  readonly asked = computed(() => {
    const question = this.question();
    if (!question) return '';
    const { asked_by, asked_at, what_for, items } = question;
    const at = parseDfDate(asked_at);
    const params = {
      by: asked_by ?? this.t('somebody'),
      at: at ? inText(at) : '',
      why: what_for ?? '',
      day: longDay(dayOf(question.answer_by), true),
    };
    const covered = items.every(({ today }) => today === 'covered');
    return [
      this.t(what_for ? 'askedFor' : 'asked', params),
      this.t(covered ? 'silenceNo' : 'silence', params),
    ].join(' ');
  });

  readonly rows = computed(() => {
    const question = this.question();
    const say = sayOf(this.transloco);
    return (question?.items ?? []).map((item, i) => {
      const today = todayOf(item);
      const only = item.columns.length === 1 ? item.columns[0] : null;
      return {
        item,
        n: item.item,
        name: item.kind
          ? capital(kindName(item.kind, say))
          : (only?.column ?? ''),
        where: item.kind
          ? item.columns.map(({ table, column }) => `${table}.${column}`)
          : item.columns.map(({ table }) => table),
        who: this.whoText(item),
        today: today ? lookOf(today.example, i) : null,
        todayText: today ? '' : this.todayText(item),
        choices: item.kind ? choicesOf(item) : this.kindsFirst(item),
        others: item.kind ? [] : this.kindsRest(item),
        i,
      };
    });
  });
  readonly anyReal = computed(() =>
    Object.values(this.chosen()).includes('real')
  );
  /** Everything about a caller has an answer, and real values a reason. */
  readonly missing = computed(() =>
    this.rows().filter(({ item }) => this.lacks(item))
  );
  readonly nothingChosen = computed(() => !Object.keys(this.chosen()).length);

  constructor() {
    const meta = document.createElement('meta');
    meta.name = 'referrer';
    meta.content = 'no-referrer';
    document.head.append(meta);
    inject(DestroyRef).onDestroy(() => meta.remove());
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed())
      .subscribe(params => {
        this.token = params.get('token') ?? '';
        this.question.set(null);
        this.written.set(null);
        this.chosen.set({});
        this.whys.set({});
        this.pressed.set(false);
        this.wrong.set(this.token ? null : { why: 'none' });
      });
  }

  async open(): Promise<void> {
    if (this.busy() || !this.token) return;
    this.busy.set(true);
    const { token } = this;
    const answer = await openQuestion(token);
    this.busy.set(false);
    if (token !== this.token) return;
    if ('why' in answer) {
      this.question.set(null);
      this.wrong.set(answer);
    } else {
      this.wrong.set(null);
      this.chosen.set({});
      this.pressed.set(false);
      this.until.set(answer.asked_again?.slice(0, 10) ?? '');
      this.question.set(answer);
    }
    this.toHeadline();
  }

  choose(item: number, answer: string): void {
    this.chosen.update(chosen => {
      const { [item]: before, ...rest } = chosen;
      return before === answer || !answer ? rest : { ...rest, [item]: answer };
    });
  }

  write(item: number, why: string): void {
    this.whys.update(whys => ({ ...whys, [item]: why }));
  }

  /** What an item still needs: an answer, a reason. */
  lacks({ item, caller }: Item): '' | 'answer' | 'why' {
    const chosen = this.chosen()[item];
    if (!chosen) return caller ? 'answer' : '';
    return chosen === 'real' && !this.whys()[item]?.trim() ? 'why' : '';
  }

  /** How it comes after the answer; without one it stays as it is. */
  after(item: Item, row: number): { look: Look | null; text: string } {
    const chosen = this.chosen()[item.item];
    const option = chosen
      ? item.answers.find(({ answer }) => answer === chosen)
      : todayOf(item);
    if (chosen === 'not_personal') {
      return { look: null, text: this.t('today.stored') };
    }
    return option
      ? { look: lookOf(option.example, row), text: '' }
      : { look: null, text: this.todayText(item) };
  }

  private todayText = ({ today }: Item): string =>
    this.t(`today.${TODAY.includes(today) ? today : 'part'}`);

  async send(): Promise<void> {
    this.pressed.set(true);
    if (this.busy()) return;
    // Without any answer the first question is where to begin.
    const [first] = this.nothingChosen() ? this.rows() : this.missing();
    if (first) {
      this.host.nativeElement
        .querySelector<HTMLElement>(
          this.lacks(first.item) === 'why'
            ? `#why-${first.n}`
            : `#answer-${first.n} button`
        )
        ?.focus();
      return;
    }
    this.busy.set(true);
    const answers = Object.entries(this.chosen()).map(([item, answer]) => ({
      item: Number(item),
      answer,
      ...(answer === 'real' && {
        why: this.whys()[Number(item)].trim(),
        ...(this.until() && { until: this.until() }),
      }),
    }));
    const done = await sendAnswers(this.token, answers);
    this.busy.set(false);
    if ('why' in done) {
      const by = done.by ?? this.question()?.asked_by;
      this.wrong.set({ ...done, by });
      // The question is over, or another one by now.
      if (!['wait', 'lost', 'server', 'answers'].includes(done.why)) {
        this.question.set(null);
        this.toHeadline();
      }
      return;
    }
    this.wrong.set(null);
    this.written.set(done);
    this.toHeadline();
  }

  readonly done = computed(() => {
    const written = this.written();
    if (!written) return null;
    const { items } = written;
    const waits = items.some(({ applied }) => applied === false);
    const live = items.some(({ applied }) => applied !== false);
    return {
      title: this.t(
        `done.${waits || written.waits_for ? (live ? 'some' : 'waits') : 'live'}`
      ),
      lines: this.rows().flatMap(({ item, name }) => {
        const chosen = this.chosen()[item.item];
        if (!chosen) return [];
        const mine = items.find(one => one.item === item.item);
        return {
          name,
          said: this.optionText(item, chosen),
          why: chosen === 'real' ? this.whys()[item.item] : '',
          waits: (mine?.applied ?? written.applied) === false,
        };
      }),
      again:
        this.anyReal() && (written.asked_again ?? this.until())
          ? this.t('done.again', {
              day: longDay(dayOf(written.asked_again ?? this.until())),
            })
          : '',
    };
  });

  /** The word on a button. */
  optionText(item: Item, answer: string): string {
    const { kind, today } = item;
    const say = sayOf(this.transloco);
    if (answer === 'real') {
      return this.t('option.real', { kind: kindName(kind ?? '', say) });
    }
    if (answer === 'covered') {
      const rest = restOf(item);
      if (rest === 'year' || rest === 'last4') return this.t(`option.${rest}`);
      return this.t(today === 'covered' ? 'option.keep' : 'option.cover');
    }
    if (answer === 'not_personal') return this.t('option.notPersonal');
    if (answer === 'format:redact') return this.t('option.cover');
    const [what, name] = answer.split(':');
    if (what === 'kind') return capital(kindName(name, say));
    return PARTS.includes(name)
      ? this.t(`option.${name}`)
      : this.t('option.other', { name: name.replace(/_/g, ' ') });
  }

  private kindsFirst({ suggested, answers }: Item): Option[] {
    return answers.filter(
      ({ answer }) =>
        answer === 'not_personal' || answer === `kind:${suggested}`
    );
  }
  private kindsRest({ suggested, answers }: Item): Option[] {
    return answers.filter(
      ({ answer }) =>
        answer.startsWith('kind:') && answer !== `kind:${suggested}`
    );
  }

  /** Everybody the answer holds for, and how often they call. */
  private whoText({ caller, callers, more_callers, calls_7_days }: Item) {
    if (!caller) return '';
    const more =
      (more_callers ?? 0) + Math.max(0, callers.length - MOST_CALLERS);
    const names = callers.slice(0, MOST_CALLERS);
    const everybody = new Intl.ListFormat('en').format([
      ...names,
      ...(more ? [this.t('more', { n: more })] : []),
    ]);
    const others = callers.length + more > 1 || callers[0] !== caller;
    return [
      others && callers.length ? this.t('holdsFor', { names: everybody }) : '',
      typeof calls_7_days === 'number'
        ? this.t(
            `calls.${calls_7_days ? (calls_7_days === 1 ? 'one' : 'other') : 'none'}`,
            { who: caller, n: calls_7_days.toLocaleString('en-US') }
          )
        : '',
    ]
      .filter(Boolean)
      .join(' ');
  }
  /** Once for each caller, below the table. */
  readonly callers = computed(() => [
    ...new Set(
      this.rows()
        .map(({ who }) => who)
        .filter(Boolean)
    ),
  ]);

  private t = (key: string, params?: Record<string, unknown>): string =>
    this.transloco.translate(`deciders.ask.${key}`, params);

  private toHeadline(): void {
    setTimeout(() =>
      this.host.nativeElement.querySelector<HTMLElement>('h1')?.focus()
    );
  }

  byNumber = (_: number, { n }: { n: number }): number => n;
  byIndex = (index: number): number => index;
}
