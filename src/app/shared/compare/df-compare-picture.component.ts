import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
} from '@angular/core';
import {
  NgFor,
  NgIf,
  NgSwitch,
  NgSwitchCase,
  NgSwitchDefault,
} from '@angular/common';
import { TranslocoDirective } from '@ngneat/transloco';
import { Line, Picture, widthsOf } from './compare.logic';

/**
 * One record, a line for each caller: what is there for one and missing for
 * the next stands under each other. A solid bar is what a caller does not get;
 * hatching is a stored value that is not shown.
 */
@Component({
  selector: 'df-compare-picture',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    NgSwitch,
    NgSwitchCase,
    NgSwitchDefault,
    TranslocoDirective,
  ],
  templateUrl: './df-compare-picture.component.html',
  styleUrls: ['./df-compare-picture.component.scss'],
})
export class DfComparePictureComponent implements OnChanges {
  @Input({ required: true }) picture!: Picture;
  @Input() table = '';
  /** Personal values are drawn as they are. */
  @Input() shown = false;
  /** Name of the person, for readers who are not "you". */
  @Input() person = '';

  widths: string[] = [];
  /** Something is hatched, so it is said what that is. */
  covers = false;

  ngOnChanges(): void {
    const widths = widthsOf(this.picture, this.shown);
    const sum = widths.reduce((a, b) => a + b, 0) || 1;
    this.covers = this.picture.lines.some(({ cells }) =>
      cells.some(c => c.kind === 'stored' || (c.personal && !this.shown))
    );
    this.widths = widths.map(width => `${((width / sum) * 100).toFixed(2)}%`);
  }

  /** What a mask leaves of the rows and the columns. */
  maskedKey = ({ atLeast, masked, someRows }: Line): string => {
    const columns = atLeast ? 'some' : masked === 1 ? 'one' : 'many';
    const rows =
      someRows === undefined ? 'columns' : someRows ? 'someRows' : 'allRows';
    return `maskedIn.${rows}.${columns}`;
  };
  gets = ({ outcome }: Line): boolean =>
    ['stored', 'everything', 'masked'].includes(outcome);

  trackLine = (_: number, line: Line): string => line.id;
  trackIndex = (index: number): number => index;
}
