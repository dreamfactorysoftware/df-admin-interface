import { Clipboard } from '@angular/cdk/clipboard';
import { HttpClient } from '@angular/common/http';
import { DatePipe, NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { URLS } from 'src/app/shared/constants/urls';
import { CallerColumnsService } from 'src/app/shared/rules/caller-columns.service';
import { columnsDoor, reasonDoor } from 'src/app/shared/shell/doors';
import { ROUTES } from 'src/app/shared/types/routes';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { silent } from 'src/app/shared/utilities/http-contexts';
import type { Question } from './save-draft';

interface OpenQuestion {
  id: number;
  service: string;
  state: string;
  answerBy: string;
  contact?: { id: number; name: string } | null;
  mailedAt?: string | null;
  items: Array<{ item?: number; id?: number; columns: unknown[] }>;
}

const DECISION = `${URLS.SYSTEM}/data_decision`;

/** The question about columns that nobody has decided about: to copy, and the
 *  answer when it came another way. */
@Component({
  selector: 'df-live-question',
  standalone: true,
  imports: [DatePipe, NgFor, NgIf, MatButtonModule, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      *ngIf="question() as open; else nobody"
      data-testid="live-question">
      <h2>{{ 'draft.question.title' | transloco: { who: name() } }}</h2>
      <p *ngIf="!answered()" class="small">
        {{
          'draft.question.text'
            | transloco
              : {
                  who,
                  columns: columns.join(', '),
                  day: open.answerBy | date: 'EEEE, MMM d',
                }
        }}
      </p>
      <p *ngIf="open.mailedAt || made?.mailed" class="small quiet">
        {{ 'draft.question.mailed' | transloco: { who: name() } }}
      </p>
      <button
        *ngIf="!answered()"
        mat-stroked-button
        type="button"
        data-testid="live-question-copy"
        [attr.aria-disabled]="busy() || null"
        (click)="copy(open)">
        {{ (copied() ? 'draft.copied' : 'draft.question.copy') | transloco }}
      </button>
      <ng-container *ngIf="!answered(); else kept">
        <p class="small">
          {{ 'draft.question.said' | transloco: { who: name() } }}
        </p>
        <div class="actions">
          <button
            *ngFor="let answer of answers"
            mat-stroked-button
            type="button"
            [attr.aria-disabled]="busy() || null"
            (click)="record(open, answer)">
            {{ 'draft.question.answer.' + answer | transloco }}
          </button>
        </div>
      </ng-container>
      <ng-template #kept>
        <p class="small" role="status">
          {{ 'draft.question.kept' | transloco: { who: name() } }}
        </p>
      </ng-template>
      <p *ngIf="error() as text" class="wrong" role="alert">
        {{ text | transloco }}
      </p>
    </section>
    <ng-template #nobody>
      <section *ngIf="looked()">
        <h2>{{ 'draft.question.nobody' | transloco }}</h2>
        <p class="small">
          {{
            'draft.question.nobodyText.' +
              (columns.length === 1 ? 'one' : 'other')
              | transloco: { columns: columns.join(', ') }
          }}
        </p>
        <div class="actions">
          <a
            *ngIf="mine.there()"
            mat-stroked-button
            data-testid="live-decide"
            [routerLink]="decide.path"
            [queryParams]="decide.query"
            >{{ 'rules.columns.decide' | transloco: { who } }}</a
          >
          <a
            class="act"
            data-testid="live-ask"
            [routerLink]="ask.path"
            [queryParams]="ask.query"
            >{{ 'rules.columns.ask' | transloco }}</a
          >
        </div>
      </section>
    </ng-template>
  `,
  styleUrls: ['./draft.scss'],
  styles: [
    `
      section {
        display: grid;
        justify-items: start;
        gap: var(--df-gap-control);
      }
      p {
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfLiveQuestionComponent implements OnInit {
  private http = inject(HttpClient);
  private clipboard = inject(Clipboard);
  private transloco = inject(TranslocoService);
  private server = inject(DfServerAddressService);

  @Input({ required: true }) api!: string;
  @Input() table: string | null = null;
  /** `key:12` */
  @Input({ required: true }) caller!: string;
  @Input({ required: true }) who!: string;
  @Input({ required: true }) columns: string[] = [];
  /** Just asked, with its link. */
  @Input() made: Question | null = null;
  @Input() asked = '';
  @Output() readonly kept = new EventEmitter<void>();

  /** Whether one caller can get another answer than the others. */
  readonly mine = inject(CallerColumnsService);
  get decide() {
    return columnsDoor({
      caller: this.caller,
      api: this.api,
      table: this.table,
    });
  }
  get ask() {
    return reasonDoor({ api: this.api, table: this.table });
  }

  readonly answers = ['not_personal', 'covered'] as const;
  readonly question = signal<OpenQuestion | null>(null);
  readonly looked = signal(false);
  readonly busy = signal(false);
  readonly copied = signal(false);
  readonly answered = signal(false);
  readonly error = signal('');
  readonly name = computed(() => this.question()?.contact?.name || this.asked);

  ngOnInit(): void {
    this.http
      .get<{ questions?: OpenQuestion[] }>(DECISION, {
        params: { state: 'open', service: this.api },
        context: silent(),
      })
      .subscribe({
        next: ({ questions = [] }) => {
          this.question.set(
            questions.find(({ id }) => id === this.made?.id) ??
              questions[0] ??
              null
          );
          this.looked.set(true);
        },
        // A server without questions: nothing to say here.
        error: () => undefined,
      });
  }

  /** The link was told once; later it is a new one. */
  copy(open: OpenQuestion): void {
    if (this.made?.id === open.id) {
      this.copyText(open, this.made.token);
      return;
    }
    this.busy.set(true);
    this.http
      .post<{
        link?: { token: string };
        token?: string;
      }>(`${DECISION}/question/${open.id}/link`, {}, { context: silent() })
      .subscribe({
        next: ({ link, token }) => {
          this.busy.set(false);
          this.copyText(open, link?.token ?? token ?? '');
        },
        error: error => this.fail(error),
      });
  }

  private copyText(open: OpenQuestion, token: string): void {
    const text = this.transloco.translate('draft.question.mail', {
      who: this.who,
      columns: this.columns.join(', '),
      link: `${this.server.origin()}${window.location.pathname}#/${ROUTES.ASK}/${token}`,
      day: open.answerBy,
    });
    this.copied.set(this.clipboard.copy(text));
    setTimeout(() => this.copied.set(false), 4_000);
  }

  record(open: OpenQuestion, answer: (typeof this.answers)[number]): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.http
      .post(
        `${DECISION}/question/${open.id}/record`,
        {
          answers: open.items.map((one, i) => ({
            item: one.item ?? one.id ?? i + 1,
            answer,
          })),
          saidBy: open.contact?.id,
          saidOn: new Date().toLocaleDateString('en-CA'),
          how: 'phone',
        },
        { context: silent() }
      )
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.answered.set(true);
          this.kept.emit();
        },
        error: error => this.fail(error),
      });
  }

  private fail(error: unknown): void {
    this.busy.set(false);
    this.error.set(normalizeError(error).message);
  }
}
