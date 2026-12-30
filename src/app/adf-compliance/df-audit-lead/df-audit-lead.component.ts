import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  TranslocoPipe,
  TranslocoService,
  provideTranslocoScope,
} from '@ngneat/transloco';
import { DfQuestionsService } from 'src/app/adf-rules/questions.service';
import { dayOf } from 'src/app/adf-ask/question';
import type {
  ActivityEvent,
  MaskedColumn,
} from 'src/app/adf-data-masking/data-masking.types';
import { DfDmChangeTextComponent } from 'src/app/adf-data-masking/df-dm-change-text.component';
import { DfMarkComponent } from 'src/app/shared/rules/df-mark.component';
import { catchError, of } from 'rxjs';
import { agentsWithKeys } from 'src/app/shared/access/who-reads';
import { DfWhoReadsService } from 'src/app/shared/access/who-reads.service';
import { DfRulesService } from 'src/app/shared/rules/df-rules.service';
import { DfWithoutKeyService } from 'src/app/shared/rules/without-key.service';
import { sayOf } from 'src/app/shared/rules/say';
import { timeText } from 'src/app/shared/rules/sentence';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { saveRawAsFile } from 'src/app/shared/utilities/file';
import { BaselineControl } from '../compliance.types';
import { cell } from '../compliance-truth';
import { focusFrom } from '../focus-from';
import {
  AuditLine,
  Topic,
  auditOf,
  commonStart,
  recordedOf,
} from './audit-lines';

/** Checks of a baseline in whose references a line belongs, the best first. */
const CHECKS: Record<Topic, string[]> = {
  access: ['access.roles_restricted', 'access.ai', 'access.admins_all'],
  values: ['masking.mode', 'access.roles_restricted'],
  undecided: ['masking.undecided', 'masking.review'],
  record: ['platform.audit', 'platform.request_log_retention'],
  noKey: ['platform.open_registration', 'access.ai'],
};
const MOST_CHANGES = 3;

/** What the report below it is about. */
export interface AuditInputs {
  controls: BaselineControl[];
  /** Tables with personal data, by the name of their API. */
  personal: ReadonlyMap<string, readonly string[]>;
  service: string | null;
  at: string;
  /** Calls are written down since then. */
  since: string | null;
  /** Columns marked as not personal without a reason. */
  unexplained: MaskedColumn[];
  /** Likely health data that nobody has decided about. */
  health: MaskedColumn[];
}

/** Read on another day, so never "today". */
const moment = (date: Date): string =>
  date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== new Date().getFullYear() && {
      year: 'numeric',
    }),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
const longDay = (date: Date): string =>
  date.toLocaleDateString('en-US', { dateStyle: 'long' });

/**
 * The first sheet for an auditor, who has never seen DreamFactory: what holds,
 * how that is known, what changed and what is open. Tried and worked out are
 * never the same word. All of it comes from the rules.
 */
@Component({
  selector: 'df-audit-lead',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    TranslocoPipe,
    DfDmChangeTextComponent,
    DfMarkComponent,
  ],
  providers: [provideTranslocoScope('rules')],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-audit-lead.component.html',
  styleUrls: ['./df-audit-lead.component.scss'],
})
export class DfAuditLeadComponent {
  private rules = inject(DfRulesService);
  private questions = inject(DfQuestionsService);
  private transloco = inject(TranslocoService);
  private withoutKey = inject(DfWithoutKeyService);
  private decisions = toSignal(this.questions.live$);
  /** Null where that could not be read; the lines then name keys only. */
  private whoReads = toSignal(
    inject(DfWhoReadsService)
      .all()
      .pipe(catchError(() => of(null)))
  );
  private loaded = toSignal(this.transloco.selectTranslation('rules'));

  private inputs = signal<AuditInputs>({
    controls: [],
    personal: new Map(),
    service: null,
    at: '',
    since: null,
    unexplained: [],
    health: [],
  });

  /** Whoever opens the report reads on from its heading, and from the line in
   *  its place before that. Each takes the focus once at most. */
  @ViewChild('heading') set heading(at: ElementRef<HTMLElement> | undefined) {
    if (!at || at.nativeElement === this.begun) return;
    this.begun = at.nativeElement;
    focusFrom(this.begun);
  }
  private begun: HTMLElement | null = null;

  /** Name of the baseline. */
  @Input() baseline = '';
  @Input() by = '';
  /** The newest changes to who gets what; null: not read. */
  @Input() changes: ActivityEvent[] | null = null;
  @Input() set facts(facts: AuditInputs) {
    this.inputs.set(facts);
  }

  /** The day of the audit. The page keeps it: this sheet is made anew for
   *  another API. */
  @Input() forDay = '';
  @Output() forDayChange = new EventEmitter<string>();
  readonly busy = signal(0);
  readonly told = signal<{ id: number; text: string } | null>(null);

  readonly failed = computed(() => this.rules.state() === 'failed');
  readonly audit = computed(() => {
    const [book, loaded] = [this.rules.book(), this.loaded()];
    const { at, since, personal, service, controls, unexplained, health } =
      this.inputs();
    const whoReads = this.whoReads();
    if (!book || !loaded || !at || this.decisions() === undefined) return null;
    return auditOf(
      {
        book,
        decisions: this.decisions() ?? null,
        personal,
        ...(whoReads && {
          agents: (api, table, keys) =>
            table === null
              ? []
              : agentsWithKeys(whoReads(api, table), keys).map(
                  ({ name }) => name
                ),
        }),
        service,
        at,
        since,
        record: recordedOf(controls),
        unexplained,
        health,
        withoutKey: api => this.withoutKey.proofOf(book, api),
        canTry: this.withoutKey.canTry,
        when: then => {
          const date = typeof then === 'string' ? parseDfDate(then) : then;
          return date ? moment(date) : `${then}`;
        },
        day: then => {
          if (typeof then !== 'string') return longDay(then);
          const date =
            then.length > 10 ? (parseDfDate(then) ?? dayOf(then)) : dayOf(then);
          return longDay(date);
        },
      },
      sayOf(this.transloco)
    );
  });
  readonly asOf = computed(() => {
    const at = parseDfDate(this.inputs().at);
    return at ? `${longDay(at)}, ${timeText(at.toISOString())}` : '';
  });
  /** What was typed, as it stands on paper. */
  get forDayText(): string {
    return this.forDay ? longDay(dayOf(this.forDay)) : '';
  }
  setDay(day: string): void {
    this.forDay = day;
    this.forDayChange.emit(day);
  }
  get newest(): ActivityEvent[] {
    return (this.changes ?? []).slice(0, MOST_CHANGES);
  }

  // ---- references ----

  private refs = computed(() => {
    const { controls } = this.inputs();
    return new Map(
      (Object.keys(CHECKS) as Topic[]).map(topic => {
        const [ref = ''] = CHECKS[topic].flatMap(
          id => controls.find(control => control.id === id)?.refs ?? []
        );
        return [topic, ref];
      })
    );
  });
  readonly start = computed(() =>
    commonStart([...this.refs().values()].filter(Boolean))
  );
  refOf(topic: Topic | null): string {
    const ref = topic ? (this.refs().get(topic) ?? '') : '';
    const start = this.start();
    return start && ref.startsWith(start)
      ? ref.slice(start.length).trim()
      : ref;
  }

  remind({ question }: AuditLine): void {
    if (!question || this.busy()) return;
    this.busy.set(question.id);
    this.told.set(null);
    this.questions.remind(question.id).subscribe({
      next: answer => {
        this.busy.set(0);
        const { mailed } = answer as { mailed?: boolean };
        this.told.set({
          id: question.id,
          text: this.t(mailed === false ? 'noMail' : 'reminded', {
            who: question.who,
          }),
        });
      },
      error: error => {
        this.busy.set(0);
        this.told.set({
          id: question.id,
          text: normalizeError(error).message,
        });
      },
    });
  }

  readonly trying = signal(false);
  /** Asks every API without a key, which reads no row. */
  tryNow(): void {
    const book = this.rules.book();
    if (!book || this.trying()) return;
    const { service, personal } = this.inputs();
    this.trying.set(true);
    this.withoutKey
      .tryAll(
        book.apis.filter(({ name }) => !service || name === service),
        name => [...new Set(personal.get(name) ?? [])]
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.trying.set(false));
  }
  private destroyRef = inject(DestroyRef);

  /** The lines as a table for a spreadsheet. */
  save(name: string): void {
    const audit = this.audit();
    if (!audit) return;
    const row = (part: string) => (line: AuditLine) => [
      this.t(part),
      [line.text, line.quote && `“${line.quote}”`].filter(Boolean).join(' '),
      [line.known, line.more].filter(Boolean).join('; '),
      line.topic ? (this.refs().get(line.topic) ?? '') : '',
      this.asOf(),
      this.by,
    ];
    const rows = [
      ['part', 'what', 'known', 'reference', 'asOf', 'by'].map(key =>
        this.t(`table.${key}`)
      ),
      ...audit.holds.map(row('holds')),
      ...audit.open.map(row('openTitle')),
    ];
    saveRawAsFile(
      `${rows.map(cells => cells.map(cell).join(',')).join('\n')}\n`,
      name,
      'csv'
    );
  }

  whenOf(at: string): string {
    const date = parseDfDate(at);
    return date ? moment(date) : at;
  }

  private t = (key: string, params?: Record<string, unknown>): string =>
    this.transloco.translate(`compliance.audit.${key}`, params);

  byId = (_: number, { id }: { id: string | number }) => id;
}
