import {
  ChangeDetectionStrategy,
  Component,
  Input,
  computed,
  signal,
} from '@angular/core';

/**
 * The maker's mark beside the name of a database that is being chosen. It says
 * nothing the name does not say, and keeps its room where there is none, so
 * that names below each other begin in one line.
 *
 *   <df-product-mark type="pgsql"></df-product-mark>
 */
@Component({
  selector: 'df-product-mark',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg aria-hidden="true" viewBox="0 0 280 240">
    <path [attr.d]="path()" />
  </svg>`,
  styles: [
    `
      :host {
        display: inline-block;
        flex: none;
        /* design: room for wide and for tall marks */
        width: 28px;
        /* design: as high as a word to press */
        height: 24px;
      }
      svg {
        display: block;
        fill: currentColor;
      }
    `,
  ],
})
export class DfProductMarkComponent {
  private readonly name = signal('');
  private readonly marks = signal<Record<string, string>>({});
  readonly path = computed(() => this.marks()[this.name()] ?? null);

  @Input({ required: true }) set type(name: string) {
    this.name.set(name);
  }

  constructor() {
    import('./product-marks').then(
      ({ PRODUCT_MARKS }) => this.marks.set(PRODUCT_MARKS),
      // The names are enough to choose by.
      () => undefined
    );
  }
}
