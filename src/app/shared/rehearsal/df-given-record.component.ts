import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { MaskFormat } from 'src/app/adf-data-masking/data-masking.catalog';
import type { Decisions } from '../access/df-personal-columns.service';
import type { Decided, RecordColumn } from '../access/one-record';
import { DfRecordComponent, Picked } from './df-record.component';
import { DfRehearsalService } from './df-rehearsal.service';
import { RecordRow, Sample, planned, rowOf, sideOf } from './record-rows';
import type { Said } from './rehearsal.logic';

/**
 * The personal columns of one table as somebody is about to get them, by a
 * real record. For access that is given: there is nothing to rehearse yet.
 */
@Component({
  selector: 'df-given-record',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, DfRecordComponent],
  template: `
    <df-record
      *ngIf="rows.length"
      [rows]="rows"
      [rest]="rest"
      [head]="closed ? 'closed' : 'give'"
      [name]="name"
      [picks]="picks"
      [forms]="forms"
      [locked]="locked"
      [alsoMasked]="alsoMasked"
      [decide]="decide"
      [api]="api"
      [table]="table"
      (pick)="pick.emit($event)"
      (mend)="mend.emit($event.name)"
      (decided)="decided.emit($event)"></df-record>
  `,
})
export class DfGivenRecordComponent implements OnChanges {
  @Input({ required: true }) service = '';
  @Input({ required: true }) table = '';
  @Input({ required: true }) columns: RecordColumn[] = [];
  /** Name of the API for people. */
  @Input() api = '';
  /** Who gets them; empty while nobody gave a name. */
  @Input() name = '';
  /** Those that go out as they are stored. */
  @Input() real: ReadonlySet<string> = new Set();
  /** Column -> the form somebody chose. */
  @Input() formats: ReadonlyMap<string, MaskFormat> = new Map();
  /** Column -> what to say beside it. */
  @Input() notes: ReadonlyMap<string, Said[]> = new Map();
  /** Column -> the keys of the same record that it no longer matches. */
  @Input() apart: ReadonlyMap<string, string> = new Map();
  /** Column -> columns with the same stand-in, by service, table and name. */
  @Input() same: ReadonlyMap<string, string[]> = new Map();
  /** Columns that nobody had expected. */
  @Input() fresh: ReadonlySet<string> = new Set();
  /** They only follow another column. */
  @Input() fixed: ReadonlySet<string> = new Set();
  @Input() picks = false;
  @Input() forms = false;
  @Input() locked = false;
  /** It cannot read the table today. */
  @Input() closed = false;
  /** How they come masked is known after a scan. */
  @Input() unscanned = false;
  @Input() alsoMasked: ReadonlyMap<string, string> = new Map();
  @Input() decide: Decisions | null = null;
  @Output() pick = new EventEmitter<Picked>();
  /** This key and the others of its record are to match again. */
  @Output() mend = new EventEmitter<string>();
  /** Saved: a column is personal or not from now on. */
  @Output() decided = new EventEmitter<Decided>();

  private rehearsal = inject(DfRehearsalService);
  private cdr = inject(ChangeDetectorRef);
  private destroyRef = inject(DestroyRef);
  private asked = '';
  private sample: Sample | null = null;

  rows: RecordRow[] = [];
  rest: string[] = [];

  ngOnChanges(): void {
    const { service, table, columns } = this;
    const id = `${service}.${table}`;
    if (!this.closed && columns.length && this.asked !== id) {
      this.asked = id;
      this.sample = null;
      this.rehearsal
        .sample(
          service,
          table,
          columns.map(({ name }) => name)
        )
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(sample => {
          if (this.asked !== id) return;
          this.sample = sample;
          this.draw();
          this.cdr.markForCheck();
        });
    }
    this.draw();
  }

  private draw(): void {
    const { service, table, sample } = this;
    this.rows = this.columns.map(column => {
      const values = this.real.has(column.name) ? 'real' : 'masked';
      const row = rowOf(
        {
          ...planned(
            { service, table, column: column.name },
            sideOf('real', column),
            sideOf(values, column, this.formats.get(column.name)),
            column.class ?? null
          ),
          sameIn: this.same.get(column.name) ?? [],
        },
        column,
        sample
      );
      return {
        ...row,
        ...(this.closed && { now: { word: 'noAccess' } }),
        ...(values === 'masked' &&
          this.unscanned && { then: { word: 'afterScan' }, says: null }),
        ...(this.closed && values === 'real' && { then: { word: 'asStored' } }),
        ...(column.got && {
          then: { word: column.got.way },
          says: null,
        }),
        notes: [
          ...row.notes,
          ...(column.got?.waits || column.got?.open
            ? [{ key: 'word.undecided' }]
            : []),
          ...(this.notes.get(column.name) ?? []),
        ],
        apart: this.apart.get(column.name),
        fresh: this.fresh.has(column.name),
        fixed: this.fixed.has(column.name),
      };
    });
    this.rows.sort((a, b) => Number(!!b.isDate) - Number(!!a.isDate));
    const named = new Set(this.columns.map(({ name }) => name.toLowerCase()));
    this.rest = Object.keys(sample?.row ?? {}).filter(
      name => !named.has(name.toLowerCase())
    );
  }
}
