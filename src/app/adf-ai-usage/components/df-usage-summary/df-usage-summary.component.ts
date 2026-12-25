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
    <dl class="summary">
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
      :host {
        display: block;
      }
      /* Each cell draws its right and bottom hairline, so they follow every
         wrap. The strip clips the outer ones. */
      .summary {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(168px, 1fr));
        margin: 0;
        overflow: hidden;
        border: 1px solid var(--df-border);
        border-radius: var(--df-radius);
        background: var(--df-surface);
      }
      .summary__cell {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
        padding: 16px;
        box-shadow:
          1px 0 0 var(--df-border-2),
          0 1px 0 var(--df-border-2);
      }
      dt,
      .summary__note {
        color: var(--df-text-2);
        font-size: var(--df-font-size-xs);
      }
      dd {
        margin: 0;
      }
      .summary__value {
        font-size: var(--df-font-size-xl);
        line-height: 1.2;
        letter-spacing: var(--df-tracking-tight);
        overflow-wrap: anywhere;
      }
      .summary__cell--failed .summary__value {
        color: var(--df-danger);
      }
      .summary__trend {
        margin-top: auto;
        padding-top: 8px;
      }
      @media (max-width: 600px) {
        .summary {
          grid-template-columns: 1fr 1fr;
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
