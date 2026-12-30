import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';

/** What it means to connect without a known certificate, and the button that
 *  does it for this one connection. */
@Component({
  selector: 'df-certificate-trust',
  standalone: true,
  imports: [NgIf, MatButtonModule, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p data-testid="trust-means">
      {{
        (possible ? 'services.trust.means' : 'services.trust.none') | transloco
      }}
    </p>
    <button
      *ngIf="possible"
      mat-stroked-button
      type="button"
      data-testid="trust-certificate"
      [attr.aria-disabled]="busy || null"
      (click)="busy || trust.emit()">
      {{ 'services.trust.button' | transloco }}
    </button>
  `,
  styles: [
    `
      :host {
        display: grid;
        justify-items: start;
        gap: var(--df-gap-control);
        max-width: var(--df-measure);
      }
      p {
        margin: 0;
      }
    `,
  ],
})
export class DfCertificateTrustComponent {
  /** This type of database has a setting for it. */
  @Input() possible = false;
  @Input() busy = false;
  @Output() trust = new EventEmitter<void>();
}
