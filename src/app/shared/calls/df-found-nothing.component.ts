import { NgFor } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { TranslocoPipe } from '@ngneat/transloco';
import type { NoRows } from './calls.types';
import { Because, becauseOf } from './found-nothing';

/**
 * Says why a call found nothing where a covered column is the reason: which
 * column, never a value. Nothing is drawn where nothing is known.
 *
 *   <df-found-nothing [of]="call.noRows"></df-found-nothing>
 */
@Component({
  selector: 'df-found-nothing',
  standalone: true,
  imports: [NgFor, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p
    *ngFor="let one of lines; trackBy: byIndex"
    [attr.data-testid]="'found-nothing-' + one.key">
    {{ 'foundNothing.' + one.key | transloco: one.fill }}
  </p>`,
  styles: [
    `
      :host {
        display: grid;
        gap: var(--df-gap-control);
      }
      :host:empty {
        display: none;
      }
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfFoundNothingComponent {
  lines: Because[] = [];

  @Input({ required: true }) set of(found: NoRows | null | undefined) {
    this.lines = becauseOf(found);
  }

  byIndex = (index: number) => index;
}
