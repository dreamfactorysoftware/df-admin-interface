import { DatePipe, NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Door, callerDoor } from '../shell/doors';
import { DfSentenceComponent } from './df-sentence.component';
import type { RuleBook } from './rule-book';
import { madeOf } from './rule-calls';
import { aboutOf, namesOf } from './rule-text';
import type { Api, Rule, Verb } from './rules.types';
import { Slot, Word, sayOf } from './say';
import {
  Mark,
  coveredColumns,
  firstReal,
  markOf,
  sentenceOf,
  timeText,
  withoutReason,
} from './sentence';

const METHODS: Record<Verb, string> = {
  read: 'GET',
  create: 'POST',
  change: 'PATCH',
  delete: 'DELETE',
};

/** Read by the head of the table, which stands below it. */
const HEIGHT = '--df-opened-height';

/** What was pressed in the table. */
export interface Cell {
  /** Whom it is about, by id: role:4, key:12. */
  who: string;
  api: Api;
  table: string | null;
}

/**
 * A pressed cell, large: the whole sentence, what it is made of, and the
 * buttons of the page, which go inside as content. It takes nothing away and
 * saves nothing itself.
 *
 *   <df-cell-open [book]="book" [cell]="cell" (closed)="close()">
 *     <button ...>Cover them</button>
 *   </df-cell-open>
 */
@Component({
  selector: 'df-cell-open',
  standalone: true,
  imports: [
    DatePipe,
    DfSentenceComponent,
    NgFor,
    NgIf,
    RouterLink,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-cell-open.component.html',
  styleUrls: ['./df-cell-open.component.scss'],
})
export class DfCellOpenComponent implements OnChanges, OnInit, OnDestroy {
  private host: HTMLElement = inject(ElementRef).nativeElement;
  private transloco = inject(TranslocoService);

  @Input({ required: true }) book!: RuleBook;
  @Input({ required: true }) cell!: Cell;
  /** The book is a draft: nothing in it was tried. */
  @Input() draft = false;
  /** Slots of the sentence the page can open. */
  @Input() press: Slot[] = [];
  @Output() pressed = new EventEmitter<Slot>();
  @Output() closed = new EventEmitter<void>();

  rule: Rule | null = null;
  words: Word[] = [];
  mark: Mark | null = null;
  /** What it is made from; the role in it leads to its page. */
  made: Word[] = [];
  role: Door | null = null;
  notes: string[] = [];

  private scroller: HTMLElement | null = null;
  private size?: ResizeObserver;

  ngOnInit(): void {
    this.scroller = this.host.closest<HTMLElement>('.shell-content');
    if (typeof ResizeObserver === 'undefined') return;
    this.size = new ResizeObserver(() => this.keepBelow());
    this.size.observe(this.host);
  }

  private keepBelow(): void {
    const stays = getComputedStyle(this.host).position === 'sticky';
    this.scroller?.style.setProperty(
      HEIGHT,
      stays ? `${this.host.offsetHeight}px` : '0px'
    );
  }

  ngOnDestroy(): void {
    this.size?.disconnect();
    this.scroller?.style.removeProperty(HEIGHT);
  }

  /** Where it does not stay in sight by itself, it is brought there. Where it
   *  does, the pressed cell must not end up behind it. */
  private show(): void {
    setTimeout(() => {
      if (getComputedStyle(this.host).position === 'sticky') {
        this.keepBelow();
        this.scroller
          ?.querySelector('.w.at')
          ?.scrollIntoView({ block: 'nearest' });
        return;
      }
      const top = this.scroller?.getBoundingClientRect().top ?? 0;
      if (this.host.getBoundingClientRect().top < top) {
        this.host.scrollIntoView?.({ block: 'start' });
      }
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['cell']) this.show();
    const { book, cell } = this;
    const say = sayOf(this.transloco);
    const { api, who, table } = cell;
    const rule = book.rule(who, api, table);
    const group = book.group(who);
    this.rule = rule;
    this.words = [];
    this.notes = [];
    this.made = [];
    this.role = null;
    if (!rule || !group) return;
    const role = group.seats.find(seat => seat.who === rule.who)?.role;
    const { callers } = group;
    const { values, proof, calls7 } = rule;
    this.words = sentenceOf(
      firstReal(rule),
      {
        ...aboutOf(book, rule, api),
        who: namesOf(callers, group.name, say),
        many: callers.length || 1,
        inApi: table === null && api.kind === 'tables',
      },
      say
    );
    this.mark = markOf(rule, say);
    const code = (text: string): Word[] => [{ text, slot: 'code' }];
    this.made = say(
      rule.verbs.length ? 'rules.cell.from' : 'rules.cell.fromNothing',
      {
        role: [{ text: role?.name ?? '', slot: 'role' }],
        verbs: code(rule.verbs.map(verb => METHODS[verb]).join(', ')),
        path: code(table === null ? api.name : `${api.name}/_table/${table}`),
      }
    );
    // One that is only drafted has no page.
    if (role && !this.draft) this.role = callerDoor(`role:${role.id}`);
    if (withoutReason(rule).length) {
      this.notes.push(say.text('rules.cell.noReason'));
    }
    const n = calls7 ? madeOf(calls7) : 0;
    if (calls7 && (n || rule.verbs.length)) {
      this.notes.push(
        n
          ? say.text(
              table ? 'rules.cell.callsTable' : 'rules.cell.calls',
              { n: n.toLocaleString('en-US') },
              n
            )
          : say.text('rules.cell.callsNone')
      );
    }
    const covered = coveredColumns(book, rule, api);
    if (covered) {
      this.notes.push(say.text('rules.cell.covered', { n: covered }, covered));
    }
    // Counted apart from its calls: no row came of these.
    if (calls7?.refused) {
      this.notes.push(
        say.text(
          'rules.cell.refused',
          { n: calls7.refused.toLocaleString('en-US') },
          calls7.refused
        )
      );
    }
    if (this.draft) this.notes.push(say.text('rules.cell.draft'));
    else if (!proof) this.notes.push(say.text('rules.cell.said'));
    else {
      const key = {
        'as-said': 'triedAt',
        broken: 'broken',
        'not-refused': 'notRefused',
      }[proof.result];
      this.notes.push(
        say.text(`rules.cell.${key}`, { at: timeText(proof.at) })
      );
    }
    this.yes = values?.yes ?? [];
  }

  yes: NonNullable<Rule['values']>['yes'] = [];

  byPlace = (index: number) => index;

  @HostListener('document:keydown.escape', ['$event'])
  escape(event: Event): void {
    // A dialog or menu above it goes first.
    if (event.defaultPrevented) return;
    if (document.querySelector('.cdk-overlay-container .cdk-overlay-pane')) {
      return;
    }
    this.closed.emit();
  }
}
