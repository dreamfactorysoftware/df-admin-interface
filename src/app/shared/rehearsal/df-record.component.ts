import { Clipboard } from '@angular/cdk/clipboard';
import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Injector,
  Input,
  OnChanges,
  Output,
  inject,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import {
  TranslocoPipe,
  TranslocoService,
  provideTranslocoScope,
} from '@ngneat/transloco';
import { Observable, finalize } from 'rxjs';
import type { MaskFormat } from 'src/app/adf-data-masking/data-masking.catalog';
import { DfForEverybodyService } from '../access/df-for-everybody.service';
import {
  Decisions,
  DfPersonalColumnsService,
} from '../access/df-personal-columns.service';
import type { Decided, RecordColumn } from '../access/one-record';
import type { Values } from '../access/real-values';
import { DfPresentationService } from '../services/df-presentation.service';
import { normalizeError } from '../utilities/app-error';
import type { Choice, RecordRow } from './record-rows';
import { Said, isShared } from './rehearsal.logic';

/** What somebody chose for a field; a form counts for everybody. */
export interface Picked {
  row: RecordRow;
  values: Values;
  format?: MaskFormat;
}

/** Text stays text: for access that is new there is nothing to notice. */
const AS_BEFORE = ['redact', 'token', 'last4', 'initial', 'span'].map(
  format => `gets.${format}`
);

const VARIES: MaskFormat[] = ['number', 'token', 'last4', 'initial', 'span'];

/**
 * One answer of an API, now and then, field by field. The value that will come
 * is also where another one is chosen: the list has the exact values.
 */
@Component({
  selector: 'df-record',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    TranslocoPipe,
  ],
  providers: [provideTranslocoScope('rehearsal')],
  templateUrl: './df-record.component.html',
  styleUrls: ['./df-record.component.scss'],
})
export class DfRecordComponent implements OnChanges {
  @Input({ required: true }) rows: RecordRow[] = [];
  /** "GET claims/_table/claims" */
  @Input() path = '';
  /** Below `rehearsal.head`: how the two values are called. */
  @Input() head: 'change' | 'give' | 'closed' = 'change';
  /** Who gets it. */
  @Input() name = '';
  /** Fields that come as they are. */
  @Input() rest: string[] = [];
  /** A value can be chosen for this one alone. */
  @Input() picks = false;
  /** The form of a value can be chosen, for everybody. */
  @Input() forms = false;
  /** This person may not give real values. */
  @Input() locked = false;
  /** Field id -> who else gets it masked, and so in the same form. */
  @Input() alsoMasked: ReadonlyMap<string, string> = new Map();
  /** What this server can do with a column; null offers nothing. */
  @Input() decide: Decisions | null = null;
  /** Name of the API and of the table, for a question to somebody else. */
  @Input() api = '';
  @Input() table = '';
  /** Only the first line, until somebody opens it. */
  @Input() folded = false;
  /** Somebody opened it; until then its record need not be read. */
  @Output() unfolded = new EventEmitter<void>();
  @Output() pick = new EventEmitter<Picked>();
  /** It is to match the other keys of its record again. */
  @Output() mend = new EventEmitter<RecordRow>();
  /** Saved: a column is personal or not from now on. */
  @Output() decided = new EventEmitter<Decided>();

  private personal = inject(DfPersonalColumnsService);
  private injector = inject(Injector);
  private clipboard = inject(Clipboard);
  private transloco = inject(TranslocoService);
  private cdr = inject(ChangeDetectorRef);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private destroyRef = inject(DestroyRef);
  private presentation = inject(DfPresentationService);

  readonly words = toSignal(
    this.transloco.selectTranslate('head.change.now', {}, 'rehearsal')
  );
  shown = false;
  /** Null until somebody opened or closed it. */
  private opened: boolean | null = null;
  /** Rows that were cleared here, with their place. */
  private cleared: Array<{ at: number; row: RecordRow }> = [];
  lines: RecordRow[] = [];
  covers = false;
  /** Some value of now can be seen; bars and "no access" say nothing new. */
  before = true;
  changing = 0;
  /** The values that come differ from record to record. */
  example = false;
  asking: { id: string; what: 'clear' | 'ask' } | null = null;
  saving = '';
  copied: 'yes' | 'failed' | null = null;
  wrong = '';

  ngOnChanges(): void {
    const lines = [...this.rows];
    for (const { at, row } of [...this.cleared].reverse()) {
      if (!lines.some(({ id }) => id === row.id)) lines.splice(at, 0, row);
    }
    this.lines = lines;
    this.covers = this.rows.some(({ now }) => now.covered);
    this.before =
      !!this.path ||
      this.rows.some(({ now }) => now.json !== undefined && !now.covered);
    this.changing = this.rows.filter(({ changes }) => changes).length;
    this.example = this.rows.some(
      ({ masked, format }) => masked && !!format && VARIES.includes(format)
    );
    if (this.presentation.on) this.shown = false;
  }

  get open(): boolean {
    return this.opened ?? !this.folded;
  }

  toggle(): void {
    this.opened = !this.open;
    if (this.opened) this.unfolded.emit();
  }

  says({ says, same, column }: RecordRow): Said | null {
    const shared =
      says?.key === 'gets.redact' && isShared(column?.class ?? null);
    const known =
      this.head !== 'change' &&
      !same &&
      !shared &&
      AS_BEFORE.includes(says?.key ?? '');
    return known ? null : says;
  }

  /** Another form that a program can go on reading. */
  better = ({ use, fixed }: RecordRow): Choice | null =>
    this.forms && !fixed ? use : null;

  isCleared({ id }: RecordRow): boolean {
    return (
      this.cleared.some(entry => entry.row.id === id) &&
      !this.rows.some(row => row.id === id)
    );
  }

  /** Asked only where nobody has decided. */
  canClear = ({ column }: RecordRow): boolean =>
    !!this.decide && !!column?.id && !!column.unsure;

  hasMenu(row: RecordRow): boolean {
    return (
      !row.fixed &&
      (this.picks ||
        (this.forms && row.choices.length > 1) ||
        this.canClear(row))
    );
  }

  choose(row: RecordRow, { format }: Choice): void {
    this.pick.emit({ row, values: 'masked', format });
  }

  start(row: RecordRow, what: 'clear' | 'ask'): void {
    this.asking = { id: row.id, what };
    this.wrong = '';
    this.copied = null;
    this.focus('.form input, .form button');
  }

  leave(): void {
    const id = this.asking?.id ?? '';
    this.asking = null;
    this.wrong = '';
    this.focus(`[data-column="${CSS.escape(id)}"]`);
  }

  /** For somebody who knows the data and has no access here. */
  question({ name: column, column: about }: RecordRow): string {
    return this.transloco.translate(
      `giveAccess.columns.question${about?.why ? 'Why' : ''}`,
      {
        column,
        table: this.table,
        api: this.api,
        why: about?.why,
        name:
          this.name || this.transloco.translate('giveAccess.columns.thisKey'),
      }
    );
  }

  copy(row: RecordRow): void {
    this.copied = this.clipboard.copy(this.question(row)) ? 'yes' : 'failed';
  }

  reasonIn(): string {
    return (
      this.host.nativeElement.querySelector<HTMLInputElement>('.form input')
        ?.value ?? ''
    );
  }

  clear(row: RecordRow, reason: string): void {
    const { column } = row;
    if (!column?.id) return;
    const { id, name } = column;
    const service = id.slice(0, -`.${this.table}.${name}`.length);
    this.injector
      .get(DfForEverybodyService)
      .mayClear([{ service, table: this.table, column: name }])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(yes => {
        if (!yes) return;
        const at = this.lines.indexOf(row);
        this.write(row, this.personal.notPersonal(id, reason.trim()), () => {
          this.cleared = [...this.cleared, { at, row }];
          this.tell(column, at, false);
        });
      });
  }

  takeBack(row: RecordRow): void {
    const { column } = row;
    if (!column?.id) return;
    this.write(
      row,
      this.personal.personalAgain(column.id, column.decidedAs),
      () => {
        const at = this.cleared.find(c => c.row.id === row.id)?.at ?? 0;
        this.cleared = this.cleared.filter(c => c.row.id !== row.id);
        this.tell(column, at, true);
      }
    );
  }

  private tell(column: RecordColumn, at: number, personal: boolean): void {
    this.decided.emit({ table: this.table, column, at, personal });
  }

  private write(
    { id }: RecordRow,
    sent: Observable<unknown>,
    done: () => void
  ): void {
    if (this.saving) return;
    this.saving = id;
    this.wrong = '';
    sent
      .pipe(
        finalize(() => {
          this.saving = '';
          this.cdr.markForCheck();
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: () => {
          this.asking = null;
          done();
          this.focus(`[data-column="${CSS.escape(id)}"]`);
        },
        error: (error: unknown) => (this.wrong = normalizeError(error).message),
      });
  }

  private focus(selector: string): void {
    setTimeout(() =>
      this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus()
    );
  }

  trackRow = (_: number, { id }: RecordRow): string => id;
  trackChoice = (_: number, { format }: Choice): string => format;
  trackSaid = (_: number, { key }: Said): string => key;
}
