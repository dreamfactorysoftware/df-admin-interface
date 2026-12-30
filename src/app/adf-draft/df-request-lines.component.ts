import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfMarkComponent } from 'src/app/shared/rules/df-mark.component';
import { VERBS } from 'src/app/shared/rules/rules.types';
import { sayOf } from 'src/app/shared/rules/say';
import {
  Door,
  callsDoor,
  everythingDoor,
  rulesDoor,
  signOnDoor,
} from 'src/app/shared/shell/doors';
import { ROUTES } from 'src/app/shared/types/routes';
import { DraftStore } from './draft.store';
import { answersOf } from './line/answer-question';
import type { Ask, ReadLine } from './line/read-text';

interface Answer {
  line: ReadLine;
  title: string;
  text: string;
  /** Not true yet: a draft. */
  open: boolean;
  door: Door | null;
  /** Key of what the door is called. */
  doorName: string;
}

/** Several lines that were pasted: what each means here, with one thing to do
 *  about it. */
@Component({
  selector: 'df-request-lines',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    RouterLink,
    MatButtonModule,
    TranslocoPipe,
    DfMarkComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="df-title df-headline" tabindex="-1" data-testid="request-lines">
      {{ title() }}
    </h1>
    <div *ngIf="rules().length > 1" class="actions all">
      <button
        mat-flat-button
        color="primary"
        type="button"
        data-testid="request-all"
        (click)="chosen.emit(rules())">
        {{ 'draft.lines.all' | transloco: { n: rules().length } }}
      </button>
    </div>
    <ol class="df-list">
      <li *ngFor="let one of answers(); trackBy: byIndex">
        <p class="words">
          <span *ngFor="let word of one.line.words; trackBy: byIndex"
            ><b
              [class.plain]="word.as === 'filler'"
              [class.lost]="word.as === 'unknown'"
              >{{ word.text }}</b
            ><em *ngIf="word.as !== 'filler'">{{
              'draft.took.' + word.as | transloco
            }}</em></span
          >
          <span *ngIf="!one.line.words.length"
            ><b>{{ 'draft.lines.connection' | transloco }}</b></span
          >
        </p>
        <div>
          <p class="means">
            {{ one.title
            }}<df-mark
              *ngIf="one.open"
              tone="un"
              [word]="'draft.grid.draft' | transloco"></df-mark>
          </p>
          <p *ngIf="one.text" class="small quiet">{{ one.text }}</p>
        </div>
        <button
          *ngIf="!one.door; else door"
          mat-stroked-button
          type="button"
          (click)="open(one.line)">
          {{ one.doorName | transloco }}
        </button>
        <ng-template #door>
          <a
            mat-stroked-button
            [routerLink]="one.door!.path"
            [queryParams]="one.door!.query"
            >{{ one.doorName | transloco }}</a
          >
        </ng-template>
      </li>
    </ol>
  `,
  styleUrls: [
    './draft.scss',
    './words.scss',
    './df-request-lines.component.scss',
  ],
})
export class DfRequestLinesComponent {
  private store = inject(DraftStore);
  private transloco = inject(TranslocoService);
  private read = signal<readonly ReadLine[]>([]);

  @Input({ required: true }) set lines(lines: readonly ReadLine[]) {
    this.read.set(lines);
  }
  /** The rules of one line, or of all of them. */
  @Output() chosen = new EventEmitter<readonly ReadLine[]>();
  /** A connection, or a line to be filled in by hand. */
  @Output() opened = new EventEmitter<ReadLine>();

  readonly rules = computed(() =>
    this.read().filter(({ kind }) => kind === 'rule')
  );

  readonly title = computed(() => {
    const lost = this.read().filter(({ kind }) => kind === 'unknown').length;
    const say = sayOf(this.transloco);
    const n = this.read().length - lost;
    const answers = say.text('draft.lines.answers', { n }, n);
    return lost
      ? say.text('draft.lines.lost', { answers, n: lost }, lost)
      : answers;
  });

  readonly answers = computed(() => this.read().map(line => this.answer(line)));

  private answer(line: ReadLine): Answer {
    const say = sayOf(this.transloco);
    const nothing = { line, text: '', open: false, door: null };
    switch (line.kind) {
      case 'rule':
        return {
          ...nothing,
          title: line.asks.map(ask => this.sentence(ask)).join('. '),
          text: [
            ...line.asks.flatMap(({ rows }) =>
              rows
                .filter(({ open }) => !open)
                .map(({ text }) => say.text('draft.lines.rows', { text }))
            ),
            ...(line.unknown.length
              ? [
                  say.text('draft.lines.words', {
                    words: line.unknown.join(', '),
                  }),
                ]
              : []),
          ].join(' '),
          open: true,
          doorName: 'draft.lines.open',
        };
      case 'group':
        return {
          ...nothing,
          title: say.text('draft.lines.group', { name: line.group ?? '' }),
          text: say.text('draft.lines.groupText'),
          door: signOnDoor(),
          doorName: 'draft.lines.signOn',
        };
      case 'network':
        return {
          ...nothing,
          title: say.text('draft.lines.network', {
            host: line.network?.host ?? '',
          }),
          open: true,
          doorName: 'draft.lines.networkOpen',
        };
      case 'refused':
        return { ...nothing, ...this.refusal(line) };
      case 'web':
        return {
          ...nothing,
          title: say.text('draft.lines.web', { address: line.web ?? '' }),
          text: say.text('draft.lines.webText'),
          open: true,
          door: { path: `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.CORS}` },
          doorName: 'draft.lines.cors',
        };
      case 'connection':
        return {
          ...nothing,
          title: say.text('draft.lines.database', {
            host: `${line.connection?.values['host'] ?? ''}`,
          }),
          open: true,
          doorName: 'draft.first.connect',
        };
      case 'question':
        return { ...nothing, ...this.answered(line) };
      default:
        return {
          ...nothing,
          title: say.text('draft.lines.unknown', {
            words: line.unknown.join(' '),
          }),
          doorName: 'draft.first.byHand',
        };
    }
  }

  /** From the rules as they are; the answer itself is that of the line. */
  private answered(
    line: ReadLine
  ): Pick<Answer, 'title' | 'door' | 'doorName'> {
    const say = sayOf(this.transloco);
    const book = this.store.rules.book();
    const [first] =
      book && line.about
        ? answersOf(line.about, { book, say, full: false })
        : [];
    const [place] = line.about?.places ?? [];
    return {
      title: first?.label ?? say.text('draft.lines.question'),
      door: first?.path
        ? { path: first.path, query: first.query }
        : rulesDoor({ api: place?.apis[0], table: place?.table }),
      doorName: 'draft.line.toRule',
    };
  }

  private sentence({ who, verbs, places, like }: Ask): string {
    const say = sayOf(this.transloco);
    if (like && !places.length) {
      return say.text('draft.lines.like', {
        who: who.name,
        like: this.store.roleOf(like)?.caller?.name ?? '',
      });
    }
    const what = say.list(
      places.map(
        ({ table, apis }) => table ?? this.store.api(apis[0])?.label ?? ''
      )
    );
    return say.text('rules.subject', {
      who: who.name,
      main: say.text(
        `rules.does.${VERBS.filter(verb => verbs.includes(verb)).join('_')}`,
        { what },
        1
      ),
    });
  }

  /** Why somebody is refused, from the rules as they are. */
  private refusal(line: ReadLine): Pick<Answer, 'title' | 'door' | 'doorName'> {
    const say = sayOf(this.transloco);
    const name = line.words.find(
      ({ as }) => as === 'caller' || as === 'role'
    )?.text;
    const table = line.words.find(({ as }) => as === 'table');
    const who = this.store
      .names()
      .callers.find(
        one => one.name.toLowerCase() === (name ?? '').toLowerCase()
      );
    const found = who && this.store.roleOf(who.id);
    const allowed =
      who && table
        ? table.apis?.some(api => {
            const known = this.store.api(api);
            return (
              known &&
              this.store.rules.rule(who.id, known, table.text)?.verbs.length
            );
          })
        : null;
    const title =
      !who || allowed === null
        ? say.text('draft.lines.refused', { who: name ?? '' })
        : allowed
          ? say.text('draft.lines.allowed', {
              who: who.name,
              table: table?.text ?? '',
            })
          : say.text('draft.lines.notIncluded', {
              role: found?.role.name ?? '',
              table: table?.text ?? '',
            });
    const [kind, id] = (who?.id ?? '').split(':');
    return {
      title,
      door:
        kind === 'key'
          ? callsDoor({
              key: id,
              outcome: 'refused',
              ...(table && { table: table.text }),
            })
          : everythingDoor(name),
      doorName: 'draft.lines.calls',
    };
  }

  open(line: ReadLine): void {
    if (line.kind === 'rule') this.chosen.emit([line]);
    else this.opened.emit(line);
  }

  byIndex = (index: number) => index;
}
