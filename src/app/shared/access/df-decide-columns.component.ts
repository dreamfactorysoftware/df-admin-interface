import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoPipe, provideTranslocoScope } from '@ngneat/transloco';
import { Observable, catchError, concat, of, toArray } from 'rxjs';
import { classesByTier } from 'src/app/adf-data-masking/data-masking.catalog';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import type { MaskedColumn } from 'src/app/adf-data-masking/data-masking.types';
import {
  HEALTH,
  healthTables,
  kindFor,
  openBecause,
  uncheckedWhy,
} from 'src/app/adf-data-masking/column-state';
import { normalizeError } from '../utilities/app-error';
import { silent } from '../utilities/http-contexts';
import {
  DfForEverybodyService,
  type Decided,
} from './df-for-everybody.service';
import { ColumnRef, columnId } from './real-values';

type Answer = 'personal' | 'not';

interface Row {
  ref: ColumnRef;
  id: string;
  known: MaskedColumn | undefined;
  why: ReturnType<typeof openBecause>;
  answer: Answer | undefined;
}

/**
 * Columns nobody has decided about, each with "Personal" and "Not personal",
 * and the ticked ones together. A decision counts for everybody; the row stays
 * with its answer until the list is closed.
 */
@Component({
  selector: 'df-decide-columns',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    MatButtonModule,
    MatCheckboxModule,
    MatMenuModule,
    TranslocoPipe,
  ],
  providers: [provideTranslocoScope('dataMasking')],
  template: `
    <p *ngIf="open().length > 1" class="all">
      <mat-checkbox
        color="primary"
        data-testid="decide-all"
        [checked]="ticked().size === open().length"
        [indeterminate]="!!ticked().size && ticked().size < open().length"
        (change)="tickAll($event.checked)"
        >{{
          'dataMasking.columns.pickAll' | transloco: { n: open().length }
        }}</mat-checkbox
      >
      <ng-container
        *ngIf="ticked().size"
        [ngTemplateOutlet]="buttons"
        [ngTemplateOutletContext]="{ $implicit: tickedRows() }"></ng-container>
    </p>
    <ul class="df-list" data-testid="decide-columns">
      <li
        *ngFor="let row of rows(); trackBy: trackRow"
        [attr.data-testid]="'decide-' + row.id">
        <mat-checkbox
          *ngIf="open().length > 1 && !row.answer"
          color="primary"
          [checked]="ticked().has(row.id)"
          [aria-label]="row.ref.table + '.' + row.ref.column"
          (change)="tick(row.id)"></mat-checkbox>
        <span class="name">
          <span class="df-name">{{ row.ref.table }}.{{ row.ref.column }}</span>
          <small *ngFor="let why of row.why; trackBy: trackIndex">{{
            why.text ?? ('dataMasking.' + why.key | transloco: why.params)
          }}</small>
        </span>
        <ng-container
          *ngIf="!row.answer; else answered"
          [ngTemplateOutlet]="buttons"
          [ngTemplateOutletContext]="{ $implicit: [row] }"></ng-container>
        <ng-template #answered>
          <span class="said" role="status">{{
            (row.answer === 'personal'
              ? 'dataMasking.columns.keep'
              : 'dataMasking.notSensitive'
            ) | transloco
          }}</span>
          <button
            type="button"
            class="act"
            [disabled]="saving()"
            (click)="undo(row)">
            {{ 'giveAccess.columns.undo' | transloco }}
          </button>
        </ng-template>
      </li>
    </ul>
    <p *ngIf="wrong() as text" role="alert" class="wrong">
      {{ text | transloco }}<i class="df-square no" aria-hidden="true"></i>
    </p>

    <ng-template #buttons let-rows>
      <span class="acts">
        <button
          *ngIf="kindKnown(rows); else ask"
          type="button"
          class="act"
          data-testid="decide-personal"
          [disabled]="saving()"
          (click)="personal(rows)">
          {{ 'dataMasking.columns.keep' | transloco }}
        </button>
        <ng-template #ask>
          <button
            type="button"
            class="act"
            data-testid="decide-personal"
            [disabled]="saving()"
            [matMenuTriggerFor]="kinds"
            [matMenuTriggerData]="{ rows }">
            {{ 'dataMasking.columns.keep' | transloco }}
          </button>
        </ng-template>
        <button
          type="button"
          class="act"
          data-testid="decide-not"
          [disabled]="saving()"
          (click)="notPersonal(rows)">
          {{ 'dataMasking.notSensitive' | transloco }}
        </button>
      </span>
    </ng-template>
    <!-- Nothing tells the kind of these, and the mask goes by it. -->
    <mat-menu #kinds="matMenu">
      <ng-template matMenuContent let-rows="rows">
        <ng-container *ngFor="let group of groups; trackBy: trackIndex">
          <button
            *ngFor="let kind of group.classes; trackBy: trackKind"
            mat-menu-item
            type="button"
            (click)="personal(rows, kind.id)">
            {{ 'dataMasking.classes.' + kind.id | transloco }}
          </button>
        </ng-container>
      </ng-template>
    </mat-menu>
  `,
  styleUrls: ['./df-decide-columns.component.scss'],
})
export class DfDecideColumnsComponent implements OnChanges {
  @Input({ required: true }) columns: ColumnRef[] = [];
  /** Saved; who gets what is read again by itself. */
  @Output() decided = new EventEmitter<ColumnRef[]>();

  private api = inject(DfDataMaskingApiService);
  private destroyRef = inject(DestroyRef);
  private everybody = inject(DfForEverybodyService);

  readonly groups = classesByTier();
  private readonly refs = signal<ColumnRef[]>([]);
  private readonly known = signal<ReadonlyMap<string, MaskedColumn>>(new Map());
  private readonly answers = signal<ReadonlyMap<string, Answer>>(new Map());
  readonly ticked = signal<ReadonlySet<string>>(new Set());
  readonly saving = signal(false);
  readonly wrong = signal('');

  readonly rows = computed((): Row[] =>
    this.refs().map(ref => {
      const id = columnId(ref);
      const known = this.known().get(id);
      return {
        ref,
        id,
        known,
        why: known ? openBecause(known) : [],
        answer: this.answers().get(id),
      };
    })
  );
  readonly open = computed(() => this.rows().filter(({ answer }) => !answer));
  readonly tickedRows = computed(() =>
    this.open().filter(({ id }) => this.ticked().has(id))
  );

  constructor() {
    this.api
      .columns(undefined, silent())
      .pipe(
        catchError(() => of([])),
        takeUntilDestroyed()
      )
      .subscribe(all => this.known.set(new Map(all.map(c => [c.id, c]))));
  }

  ngOnChanges({ columns }: SimpleChanges): void {
    if (!columns) return;
    // A decided one is not in the new list any more; its row stays.
    const answered = this.refs().filter(ref =>
      this.answers().has(columnId(ref))
    );
    const old = this.refs().map(columnId);
    const now = new Map(
      [...answered, ...this.columns].map(ref => [columnId(ref), ref])
    );
    this.refs.set([
      ...old.flatMap(id => now.get(id) ?? []),
      ...[...now].filter(([id]) => !old.includes(id)).map(([, ref]) => ref),
    ]);
  }

  tick(id: string): void {
    const all = new Set(this.ticked());
    if (!all.delete(id)) all.add(id);
    this.ticked.set(all);
  }

  tickAll(on: boolean): void {
    this.ticked.set(new Set(on ? this.open().map(({ id }) => id) : []));
  }

  kindKnown = (rows: Row[]): boolean => rows.every(row => !!this.kindOf(row));

  /** A column beside health data is taken for that, but never a key. */
  private kindOf({ known }: Row): string | null {
    if (!known) return null;
    const kind = kindFor(known);
    if (kind || uncheckedWhy(known) === 'key') return kind;
    return this.health().has(`${known.service}.${known.table}`) ? HEALTH : null;
  }
  private readonly health = computed(() =>
    healthTables([...this.known().values()])
  );

  /** `kind`: for those of which nothing tells it. */
  personal(rows: Row[], kind?: string): void {
    const kinds = new Map<string, Row[]>();
    for (const row of rows) {
      const of = this.kindOf(row) ?? kind;
      if (of) kinds.set(of, [...(kinds.get(of) ?? []), row]);
    }
    const decided = [...kinds].flatMap(([cls, some]) =>
      some.map(({ ref }) => ({ ...ref, class: cls }))
    );
    this.named(decided, () =>
      this.save(
        rows,
        'personal',
        concat(
          ...[...kinds].map(([cls, some]) =>
            this.api.decideMany(
              some.map(({ id }) => id),
              cls
            )
          )
        )
      )
    );
  }

  notPersonal(rows: Row[]): void {
    this.named(
      rows.map(({ ref }) => ({ ...ref, class: null })),
      () =>
        this.save(
          rows,
          'not',
          this.api.decideMany(
            rows.map(({ id }) => id),
            null
          )
        )
    );
  }

  private named(decided: Decided[], save: () => void): void {
    if (this.saving() || this.asking) return;
    this.asking = true;
    this.everybody
      .may(decided)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(yes => {
        this.asking = false;
        if (yes) save();
      });
  }
  /** Who would get more is being looked up, or read by somebody. */
  private asking = false;

  undo(row: Row): void {
    this.save([row], undefined, this.api.undecide(row.id));
  }

  private save(
    rows: Row[],
    answer: Answer | undefined,
    request: Observable<unknown>
  ): void {
    if (this.saving() || !rows.length) return;
    this.saving.set(true);
    this.wrong.set('');
    request.pipe(toArray(), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        this.ticked.set(new Set());
        this.answers.update(answers => {
          const all = new Map(answers);
          for (const { id } of rows) {
            if (answer) all.set(id, answer);
            else all.delete(id);
          }
          return all;
        });
        this.decided.emit(rows.map(({ ref }) => ref));
      },
      error: error => {
        this.saving.set(false);
        this.wrong.set(normalizeError(error).message);
      },
    });
  }

  trackRow = (_: number, { id }: Row): string => id;
  trackKind = (_: number, { id }: { id: string }): string => id;
  trackIndex = (index: number): number => index;
}
