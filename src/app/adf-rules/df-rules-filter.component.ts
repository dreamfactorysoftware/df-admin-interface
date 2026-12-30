import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { TranslocoPipe } from '@ngneat/transloco';

export type Only = 'personal' | 'broken' | null;

/** The two questions a large table is asked most, beside all of it. Something
 *  else that narrows the table has a way back of its own. */
@Component({
  selector: 'df-rules-filter',
  standalone: true,
  imports: [NgFor, NgIf, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="df-segments"
      role="group"
      [attr.aria-label]="'rules.filter.label' | transloco">
      <button
        *ngFor="let one of offers"
        type="button"
        [attr.data-testid]="'rules-only-' + (one ?? 'all')"
        [attr.aria-pressed]="only === one"
        (click)="chosen.emit(one)">
        {{ 'rules.filter.' + (one ?? 'any') | transloco }}
      </button>
    </div>
    <button
      *ngIf="narrowed && !only"
      type="button"
      class="act"
      data-testid="rules-all"
      (click)="cleared.emit()">
      {{ 'rules.filter.all' | transloco }}
    </button>
  `,
  styles: [
    `
      :host {
        display: contents;
      }
    `,
  ],
})
export class DfRulesFilterComponent {
  @Input() only: Only = null;
  /** False where nothing is known about personal data. */
  @Input() personal = true;
  /** Something else than these two narrows the table. */
  @Input() narrowed = false;
  @Output() chosen = new EventEmitter<Only>();
  @Output() cleared = new EventEmitter<void>();

  get offers(): Only[] {
    return this.personal ? [null, 'personal', 'broken'] : [null, 'broken'];
  }
}
