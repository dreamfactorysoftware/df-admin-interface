import { NgFor, NgIf } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { DfSparklineComponent } from '../df-sparkline/df-sparkline.component';

export interface SummaryCell {
  label: string;
  value: string;
  /** One line under the value: a change, a tail latency, a reason. */
  note?: string;
  trend?: number[];
  /** Something failed: the value takes the danger colour. */
  failed?: boolean;
}

/** The headline numbers, one strip. `df-usage-strip` is the same strip where
 *  it is not the page summary. */
@Component({
  selector: 'df-usage-summary, df-usage-strip',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, DfSparklineComponent],
  template: `
    <dl class="summary" [class.summary--many]="cells.length > 4">
      <div
        *ngFor="let c of cells; trackBy: trackCell"
        class="summary__cell"
        [class.summary__cell--failed]="c.failed">
        <dt>{{ c.label }}</dt>
        <dd class="summary__value">{{ c.value }}</dd>
        <dd *ngIf="c.note" class="summary__note">{{ c.note }}</dd>
        <dd *ngIf="c.trend" class="summary__trend">
          <df-sparkline [data]="c.trend"></df-sparkline>
        </dd>
      </div>
    </dl>
  `,
  styles: [
    `
      @use '../../../../styles/screens' as *;
      :host {
        display: block;
      }
      /* Figures side by side. The space between them parts them. */
      .summary {
        display: grid;
        grid-auto-columns: minmax(0, 1fr);
        grid-auto-flow: column;
        gap: var(--df-gap-block) var(--df-gap-item);
        margin: 0;
      }
      .summary__cell {
        display: flex;
        flex-direction: column;
        gap: var(--df-gap-word);
        min-width: 0;
      }
      dt,
      .summary__note {
        color: var(--df-text-2);
        font: var(--df-type-small);
      }
      dd {
        margin: 0;
      }
      .summary__value {
        font: var(--df-type-section);
        letter-spacing: var(--df-tracking-section);
        overflow-wrap: anywhere;
      }
      .summary__cell--failed .summary__value {
        color: var(--df-danger);
      }
      .summary__trend {
        margin-top: auto;
        padding-top: var(--df-gap-control);
      }
      @include narrow {
        .summary--many {
          grid-template-columns: repeat(3, minmax(0, 1fr));
          grid-auto-flow: row;
        }
      }
      @include phone {
        .summary {
          grid-template-columns: repeat(2, minmax(0, 1fr));
          grid-auto-flow: row;
        }
      }
    `,
  ],
})
export class DfUsageSummaryComponent {
  @Input({ required: true }) cells: SummaryCell[] = [];

  trackCell(_: number, c: SummaryCell): string {
    return c.label;
  }
}
