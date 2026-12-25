import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslocoPipe } from '@ngneat/transloco';

/**
 * The description a service type's schema gives a field, on request. A button,
 * so it opens from the keyboard and on touch as well as on hover.
 */
@Component({
  selector: 'df-field-info',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule, MatTooltipModule, TranslocoPipe],
  template: `
    <button
      mat-icon-button
      type="button"
      #tip="matTooltip"
      [matTooltip]="plain"
      [attr.aria-label]="'fieldInfo' | transloco: { label: label }"
      (click)="tip.show(); $event.stopPropagation()">
      <mat-icon svgIcon="info_outline"></mat-icon>
    </button>
  `,
  styles: [
    `
      button {
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfFieldInfoComponent {
  /** Some descriptions carry markup; a tooltip shows plain text. */
  @Input({ required: true }) set text(text: string) {
    this.plain =
      new DOMParser().parseFromString(text, 'text/html').body.textContent ?? '';
  }
  plain = '';
  @Input({ required: true }) label = '';
}
