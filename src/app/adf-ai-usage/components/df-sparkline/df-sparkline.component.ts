import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
} from '@angular/core';

/** A trend line without axes. The number next to it carries the value. */
@Component({
  selector: 'df-sparkline',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf],
  template: `
    <svg
      *ngIf="path"
      aria-hidden="true"
      viewBox="0 0 100 24"
      preserveAspectRatio="none">
      <path [attr.d]="path" />
    </svg>
  `,
  styles: [
    `
      :host {
        display: block;
        height: 24px; /* design: a picture, not a control */
      }
      svg {
        display: block;
        width: 100%;
        height: 100%;
      }
      path {
        fill: none;
        stroke: var(--df-text);
        stroke-width: 1.25px;
        stroke-linejoin: round;
        vector-effect: non-scaling-stroke;
      }
    `,
  ],
})
export class DfSparklineComponent implements OnChanges {
  @Input({ required: true }) data: number[] = [];

  path = '';

  ngOnChanges(): void {
    const data = this.data ?? [];
    const max = Math.max(0, ...data);
    this.path =
      data.length > 1 && max > 0
        ? data
            .map((v, i) => {
              const x = (i / (data.length - 1)) * 100;
              const y = 23 - (v / max) * 22;
              return `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`;
            })
            .join('')
        : '';
  }
}
