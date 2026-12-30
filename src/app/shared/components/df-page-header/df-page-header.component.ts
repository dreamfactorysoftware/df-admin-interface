import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

/**
 * The bar under the page title: page actions and tabs. The shell renders the
 * title itself, so `title` only names this group for assistive technology.
 *
 * Slots: [pageHeaderActions] (primary button first), [pageHeaderTabs].
 */
@Component({
  selector: 'df-page-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-page-header.component.html',
  styleUrls: ['./df-page-header.component.scss'],
})
export class DfPageHeaderComponent {
  @Input() title = '';
}
