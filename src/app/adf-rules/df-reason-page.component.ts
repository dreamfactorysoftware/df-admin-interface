import { DatePipe, NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { finalize } from 'rxjs';
import { DfCopyComponent } from '../shared/components/df-copy/df-copy.component';
import { DfUndoToastService } from '../shared/components/df-undo-toast/df-undo-toast.component';
import { DfRealValuesService } from '../shared/access/df-real-values.service';
import type { ValuesChange } from '../shared/access/real-values';
import { DfMarkComponent } from '../shared/rules/df-mark.component';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { namesOf } from '../shared/rules/rule-text';
import type { Column } from '../shared/rules/rules.types';
import { sayOf } from '../shared/rules/say';
import { kindName, withoutReason } from '../shared/rules/sentence';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { DfBackComponent } from '../shared/shell/df-back.component';
import {
  BackTo,
  DfPageNameService,
} from '../shared/shell/df-page-name.service';
import { decidersDoor, rulesDoor } from '../shared/shell/doors';
import { normalizeError } from '../shared/utilities/app-error';
import { AskedItem, DfQuestionsService, askAddress } from './questions.service';
import { callerFor, realOf, undecidedOf } from './values-of';

const DAY = 86_400_000;
const REVIEW = '/api-security/data-masking';
/** Asked again after so long unless somebody says otherwise. */
const MONTHS = 6;
const ANSWER_DAYS = 7;
const MOST_DAYS = 31;
/** What one question can hold. */
const MOST_COLUMNS = 50;
/** A kind of dates, of which the month is often enough. */
const DATES = new Set(['date_of_birth']);
const MONTH = 'year_month';

const isoDay = (date: Date): string =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(n => `${n}`.padStart(2, '0'))
    .join('-');
const inMonths = (n: number): string => {
  const date = new Date();
  date.setMonth(date.getMonth() + n);
  return isoDay(date);
};

/**
 * Why somebody gets real values: a sentence to finish for each kind. The
 * reason is never filled in for anybody. Whoever does not know it asks the
 * person who decides about the data; without a caller it is about columns that
 * nobody has decided about.
 */
@Component({
  selector: 'df-reason-page',
  standalone: true,
  imports: [
    DatePipe,
    NgFor,
    NgIf,
    NgTemplateOutlet,
    MatButtonModule,
    RouterLink,
    TranslocoPipe,
    DfBackComponent,
    DfCopyComponent,
    DfMarkComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-reason-page.component.html',
  styleUrls: ['./df-reason-page.component.scss'],
})
export class DfReasonPageComponent {
  readonly rules = inject(DfRulesService);
  private questions = inject(DfQuestionsService);
  private values = inject(DfRealValuesService);
  private transloco = inject(TranslocoService);
  private undo = inject(DfUndoToastService);
  private snackbar = inject(DfSnackbarService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  private query = toSignal(inject(ActivatedRoute).queryParamMap);
  private asked = (name: string) => this.query()?.get(name) ?? null;
  private say = computed(() => sayOf(this.transloco));

  readonly page = inject(DfPageNameService);
  /** Where nobody knows which page one came from. */
  readonly above: BackTo = { key: 'nav.home.header', ...rulesDoor() };
  readonly deciders = decidersDoor();
  readonly review = REVIEW;

  readonly api = computed(
    () => this.rules.book()?.api(this.asked('api') ?? '') ?? null
  );
  readonly rule = computed(() => {
    const [book, api, who] = [
      this.rules.book(),
      this.api(),
      this.asked('caller'),
    ];
    return book && api && who ? book.rule(who, api) : null;
  });
  readonly who = computed(() => {
    const rule = this.rule();
    if (!rule) return '';
    const role = this.rules.book()?.seat(rule.who)?.role.name ?? '';
    return namesOf(rule.callers, role, this.say());
  });
  readonly many = computed(() => (this.rule()?.callers.length ?? 0) > 1);
  private decisions = toSignal(this.questions.live$);
  /** This server keeps reasons. */
  readonly keeps = computed(() => !!this.decisions());
  readonly state = computed(() => {
    if (this.rules.state() === 'failed') return 'failed';
    if (!this.rules.book() || this.decisions() === undefined) return 'reading';
    if (!this.api()) return 'gone';
    if (!this.asked('caller')) return 'columns';
    if (!this.rule()) return 'gone';
    return 'reasons';
  });
  /** Kinds that nobody has given a reason for, the open one first. */
  readonly kinds = computed(() => {
    const rule = this.rule();
    // Nothing to write down where nothing is kept.
    if (!rule || !this.keeps()) return [];
    const missing = withoutReason(rule);
    const say = this.say();
    return missing.map(kind => ({ kind, name: kindName(kind, say) }));
  });
  readonly first = computed(() => this.kinds()[0] ?? null);
  readonly rest = computed(() => this.kinds().slice(1));

  // ---- the reason ----

  readonly texts = signal<Record<string, string>>({});
  readonly until = signal(inMonths(MONTHS));
  readonly least = isoDay(new Date(Date.now() + DAY));
  readonly busy = signal('');
  readonly wrong = signal('');

  text(kind: string): string {
    return this.texts()[kind]?.trim() ?? '';
  }

  /** The kind whose reason was still missing when yes was pressed. */
  readonly lacks = signal('');

  write(kind: string, text: string): void {
    this.lacks.set('');
    this.texts.update(texts => ({ ...texts, [kind]: text }));
  }

  yes(kind: string, field: HTMLInputElement): void {
    const [rule, api] = [this.rule(), this.api()];
    const why = this.text(kind);
    if (!rule || !api || this.busy()) return;
    if (!why) {
      this.lacks.set(kind);
      field.focus();
      return;
    }
    this.start(kind);
    this.questions
      .yes({
        who: rule.who,
        service: api.name,
        kind,
        why,
        until: this.until() || null,
      })
      .pipe(finalize(() => this.busy.set('')))
      .subscribe({
        next: () => {
          this.write(kind, '');
          this.snackbar.openSnackBar(
            this.t('rules.reason.kept', { kind: kindName(kind, this.say()) }),
            'success'
          );
        },
        error: error => this.failed(error),
      });
  }

  // ---- only the month ----

  /** Dates of the first kind that could come without their day. */
  readonly month = computed(() => {
    const kind = this.first()?.kind;
    if (!kind || !DATES.has(kind) || !this.canFormat()) return null;
    const caller = this.caller();
    const columns = this.columnsOf(kind);
    return caller && columns.length ? { caller, columns } : null;
  });
  private masked = toSignal(this.values.live$);
  private caller = computed(() => {
    const [rule, values] = [this.rule(), this.masked()];
    return rule && values ? callerFor(rule, values.callers) : null;
  });
  private canFormat = computed(
    () => !!this.masked()?.byColumn && !!this.masked()?.canSet && this.keeps()
  );

  onlyMonth(): void {
    const [month, api] = [this.month(), this.api()];
    if (!month || !api || this.busy()) return;
    this.start('month');
    const { kind, id } = month.caller;
    const change: ValuesChange = {
      kind,
      id,
      columns: month.columns.map(one => ({
        ...one,
        service: api.name,
        values: 'masked',
        format: MONTH,
      })),
    };
    this.values
      .set([change])
      .pipe(finalize(() => this.busy.set('')))
      .subscribe({
        next: ({ previous }) => {
          if (!previous) return;
          this.undo.open(
            this.t('rules.reason.monthDone', { who: this.who() }),
            this.t('giveAccess.columns.undo'),
            () =>
              this.values.takeBack(previous).subscribe({
                error: error => this.snackbar.openError(normalizeError(error)),
              })
          );
        },
        error: error => this.failed(error),
      });
  }

  // ---- asking ----

  /** Whoever was named to decide about this API. */
  readonly persons = computed(
    () =>
      this.decisions()?.deciders.find(
        ({ service }) => service === this.api()?.name
      )?.deciders ?? []
  );
  readonly person = signal<number | null>(null);
  readonly personName = computed(
    () =>
      this.persons().find(({ contactId }) => contactId === this.person())
        ?.name ?? ''
  );
  readonly asking = signal(false);
  readonly whatFor = signal('');
  readonly answerBy = signal(isoDay(new Date(Date.now() + ANSWER_DAYS * DAY)));
  readonly latest = isoDay(new Date(Date.now() + (MOST_DAYS - 1) * DAY));
  readonly mails = computed(() => this.decisions()?.meta.mail === 'ready');
  readonly link = signal('');
  readonly mailed = signal(false);
  /** A question about this that has no answer yet. */
  readonly pending = computed(() => {
    const [api, rule] = [this.api(), this.rule()];
    return (
      this.decisions()?.questions.find(
        ({ state, service, items }) =>
          state === 'open' &&
          service === api?.name &&
          items.some(({ who, kind }) =>
            rule ? who === rule.who : !who && !kind
          )
      ) ?? null
    );
  });

  /** Undecided columns of the API, or of the one table that was named. */
  readonly columns = computed(() => {
    const [book, api] = [this.rules.book(), this.api()];
    return book && api ? undecidedOf(book, api, this.asked('table')) : [];
  });
  readonly most = MOST_COLUMNS;

  /** What this caller gets of a kind as it is stored. */
  private columnsOf(kind: string): Column[] {
    const [book, api, rule] = [this.rules.book(), this.api(), this.rule()];
    return book && api && rule ? realOf(book, api, rule.who, kind) : [];
  }

  private items(): AskedItem[] {
    const rule = this.rule();
    if (!rule) {
      return [
        {
          who: null,
          kind: null,
          columns: this.columns().slice(0, MOST_COLUMNS),
        },
      ];
    }
    return this.kinds().map(({ kind }) => ({
      who: rule.who,
      kind,
      columns: this.columnsOf(kind).map(
        ({ table, column }) => `${table}.${column}`
      ),
      ask: 'real',
    }));
  }

  ask(): void {
    const [api, contactId] = [this.api(), this.person()];
    if (!api || !contactId || this.busy()) return;
    this.start('ask');
    this.questions
      .ask({
        service: api.name,
        contactId,
        ...(this.whatFor().trim() && { whatFor: this.whatFor().trim() }),
        ...(this.answerBy() && { answerBy: this.answerBy() }),
        send: this.mails(),
        items: this.items(),
      })
      .pipe(finalize(() => this.busy.set('')))
      .subscribe({
        next: ({ link, mailed }) => {
          this.link.set(askAddress(link.token));
          this.mailed.set(mailed);
          this.asking.set(false);
        },
        error: error => this.failed(error),
      });
  }

  constructor() {
    this.rules.countAgain();
    // On a large server the tables come with the API that is asked about.
    effect(
      () => {
        const api = this.api();
        if (api && !api.charged && this.rules.tables(api).state === 'unread') {
          this.rules.readTables(api);
        }
      },
      { allowSignalWrites: true }
    );
    effect(
      () => {
        const [first] = this.persons();
        if (first && this.person() === null) this.person.set(first.contactId);
      },
      { allowSignalWrites: true }
    );
    // Another place has other sentences.
    this.router.events
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.wrong.set(''));
  }

  private t = (key: string, params?: Record<string, unknown>): string =>
    this.transloco.translate(key, params);

  private start(what: string): void {
    this.busy.set(what);
    this.wrong.set('');
  }

  private failed(error: unknown): void {
    this.wrong.set(normalizeError(error).message);
  }

  byKind = (_: number, { kind }: { kind: string }) => kind;
}
