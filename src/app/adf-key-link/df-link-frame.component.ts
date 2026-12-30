import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { DfLogoComponent } from '../shared/components/df-logo/df-logo.component';

/** Around a page that somebody without an account opens by a link: the name of
 *  the product, who the page is for, and nothing to go to. */
@Component({
  selector: 'df-link-frame',
  standalone: true,
  imports: [DfLogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <df-logo></df-logo>
      <span class="df-name">{{ name }}</span>
    </header>
    <main id="main" tabindex="-1"><ng-content></ng-content></main>
  `,
  styleUrls: ['./df-link-frame.component.scss'],
})
export class DfLinkFrameComponent {
  /** For whom the page is; empty while that is not known. */
  @Input() name = '';
}
