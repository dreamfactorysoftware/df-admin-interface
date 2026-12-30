import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

/**
 * A value that is not shown. Black: it arrives covered. Hatched: it arrives as
 * it is stored, and the person looking does not see it. `word` is what stands
 * there for somebody who cannot see the bar.
 *
 *   <df-covered [chars]="8" word="covered"></df-covered>
 */
@Component({
  selector: 'df-covered',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<i
      [class.hatched]="kind === 'hidden'"
      [style.width.ch]="chars"
      aria-hidden="true"></i
    ><span class="cdk-visually-hidden">{{ word }}</span>`,
  styles: [
    `
      i {
        display: inline-block;
        max-width: 100%;
        height: 0.85em;
        vertical-align: -0.08em;
        background: var(--df-cover);
        /* design: in dark a covered value is seen by its edge */
        border: 1px solid var(--df-cover-edge);
      }
      .hatched {
        border-color: var(--df-border-strong);
        background: repeating-linear-gradient(
          135deg,
          transparent 0 4px,
          var(--df-hatch) 4px 5px
        );
      }
      @media print {
        i {
          print-color-adjust: exact;
        }
      }
    `,
  ],
})
export class DfCoveredComponent {
  @Input() kind: 'covered' | 'hidden' = 'covered';
  /** Wide enough to be seen, never as long as the value was. */
  @Input() chars = 8;
  @Input({ required: true }) word!: string;
}
