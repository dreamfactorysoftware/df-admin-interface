import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import {
  NgFor,
  NgSwitch,
  NgSwitchCase,
  NgSwitchDefault,
} from '@angular/common';
import { TranslocoPipe } from '@ngneat/transloco';

export type SkeletonVariant = 'line' | 'block' | 'table-row' | 'card';

/** Holds the place of content that is loading, in the shape it will have. */
@Component({
  selector: 'df-skeleton',
  templateUrl: './df-skeleton.component.html',
  styleUrls: ['./df-skeleton.component.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgSwitch, NgSwitchCase, NgSwitchDefault, TranslocoPipe],
})
export class DfSkeletonComponent {
  /** Which layout the placeholder echoes. */
  @Input() variant: SkeletonVariant = 'line';
  /** How many placeholder units to render. */
  @Input() set count(count: number) {
    this.items = Array.from(
      { length: Math.max(1, Math.floor(count)) },
      (_, i) => i
    );
  }

  items: number[] = [0];

  trackByIndex(index: number): number {
    return index;
  }
}
