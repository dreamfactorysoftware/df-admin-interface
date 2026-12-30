import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
} from '@angular/core';
import { TranslocoPipe } from '@ngneat/transloco';
import type { AllowChoice } from './df-allow-table.service';
import { allowRecord, allowWord } from './allow-columns';
import type { Picks } from './column-picks';
import type { Values } from './real-values';
import { DfValuesChoiceComponent } from './df-values-choice.component';
import { DfGivenRecordComponent } from '../rehearsal/df-given-record.component';
import { firstNames } from './sharing';

/** How personal data goes out once a key may use one more table. */
@Component({
  selector: 'df-allow-values',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    TranslocoPipe,
    DfValuesChoiceComponent,
    DfGivenRecordComponent,
  ],
  template: `
    <df-values-choice
      [value]="values"
      [locked]="choice.masked && !choice.canGrant"
      (valueChange)="setAll($event)"></df-values-choice>
    <ng-container *ngIf="choice.single as single; else inWords">
      <p *ngIf="scans" data-testid="allow-scan">
        {{ 'giveAccess.values.scanFirst' | transloco }}
      </p>
      <df-given-record
        *ngIf="record as found"
        [service]="single.service"
        [table]="single.table"
        [columns]="found.columns"
        [real]="found.real"
        [fixed]="found.fixed"
        [notes]="found.notes"
        [name]="name"
        [closed]="true"
        [unscanned]="choice.needsScan"
        [picks]="true"
        [locked]="choice.masked && !choice.canGrant"
        (pick)="setPick(single.table + '.' + $event.row.name, $event.values)"
        data-testid="allow-values"></df-given-record>
    </ng-container>
    <ng-template #inWords>
      <p data-testid="allow-values">
        {{ 'giveAccess.values.' + key | transloco: { columns } }}
      </p>
    </ng-template>
    <p *ngIf="others as names" data-testid="allow-others">
      {{ 'giveAccess.columns.others' | transloco: { names } }}
    </p>
    <p *ngIf="also as line">
      {{ 'giveAccess.values.' + line | transloco: { name, tables } }}
    </p>
  `,
  styles: [
    `
      :host {
        display: grid;
        gap: var(--df-gap-control);
        grid-template-columns: minmax(0, 1fr);
      }
      p {
        margin: 0;
      }
    `,
  ],
})
export class DfAllowValuesComponent implements OnChanges {
  @Input({ required: true }) choice!: AllowChoice;
  @Input() name = '';
  @Input() values: Values = 'masked';
  @Input() picks: Picks = new Map();
  @Output() valuesChange = new EventEmitter<Values>();
  @Output() picksChange = new EventEmitter<Picks>();

  record: ReturnType<typeof allowRecord> | null = null;
  scans = false;

  ngOnChanges(): void {
    const { choice, values, picks } = this;
    this.scans =
      choice.needsScan && allowWord(choice, values, picks) !== 'real';
    this.record = choice.single
      ? allowRecord(choice.single, values, picks)
      : null;
  }

  setAll(values: Values): void {
    this.valuesChange.emit(values);
    this.picksChange.emit(new Map());
  }

  setPick(id: string, values: Values): void {
    this.picksChange.emit(new Map(this.picks).set(id, values));
  }

  get columns(): string {
    return firstNames(this.choice.columns);
  }

  get tables(): string {
    return firstNames(this.choice.alsoMasked);
  }

  /** Whose values would change too. */
  get others(): string {
    const { masked, others, single } = this.choice;
    if (single) {
      const now = masked ? 'masked' : 'real';
      return allowWord(this.choice, this.values, this.picks) === now
        ? ''
        : firstNames(others);
    }
    return (this.values === 'masked') === masked ? '' : firstNames(others);
  }

  get key(): string {
    if (this.values === 'real') return 'goReal';
    return this.choice.needsScan ? 'goScan' : 'goMasked';
  }

  get also(): string {
    const { alsoMasked, masked } = this.choice;
    if (this.values === 'real') return masked ? 'alsoReal' : '';
    return alsoMasked.length ? 'also' : '';
  }
}
