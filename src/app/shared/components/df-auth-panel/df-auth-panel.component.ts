import { ChangeDetectionStrategy, Component } from '@angular/core';
import { NgFor } from '@angular/common';
import { DfLogoComponent } from '../df-logo/df-logo.component';

/**
 * The left half of the signed-out pages: the logo and a patch panel whose
 * ports link up once as the page opens. Decorative, so hidden from assistive
 * technology.
 */
@Component({
  selector: 'df-auth-panel',
  standalone: true,
  imports: [NgFor, DfLogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <df-logo></df-logo>
    <div class="rack" aria-hidden="true">
      <div class="unit" *ngFor="let unit of units">
        <span
          class="jack"
          *ngFor="let jack of unit"
          [class.live]="jack.live"
          [style.--at.ms]="jack.at"
          [style.--rate.s]="jack.rate">
          <b><i class="lk"></i><i class="ac"></i></b>
          <svg viewBox="0 0 28 22"><path [attr.d]="jackPath" /></svg>
        </span>
      </div>
    </div>
  `,
  styleUrls: ['./df-auth-panel.component.scss'],
})
export class DfAuthPanelComponent {
  /** An RJ45 socket seen from the front. */
  readonly jackPath = 'M1 1h26v15h-5v3h-4v2h-8v-2h-4v-3h-5z';
  readonly units = Array.from({ length: 6 }, (_, row) =>
    Array.from({ length: 8 }, (_, col) => {
      const n = row * 8 + col;
      return {
        live: n % 7 !== 3 && n % 11 !== 6,
        at: 180 + col * 55 + row * 90,
        rate: 1.1 + ((n * 37) % 17) / 10,
      };
    })
  );
}
