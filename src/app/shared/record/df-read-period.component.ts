import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { Params, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { ReadPeriod, readPeriod } from './read-period';

/** How often somebody read personal data, and since when that is on record.
 *  With links, each number opens exactly its calls. */
@Component({
  selector: 'df-read-period',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, RouterLink, TranslocoPipe],
  template: `
    <ng-container *ngIf="said.known as known">
      <a
        *ngIf="knownLink as params; else knownText"
        routerLink="/activity"
        [queryParams]="params"
        [target]="target"
        >{{ known.key | transloco: known.params }}</a
      >
      <ng-template #knownText>{{
        known.key | transloco: known.params
      }}</ng-template>
    </ng-container>
    <ng-container *ngIf="said.notKnown as rest"
      >{{ ' ' }}
      <a
        *ngIf="notKnownLink as params; else restText"
        routerLink="/activity"
        [queryParams]="params"
        [target]="target"
        >{{ rest.key | transloco: rest.params }}</a
      >
      <ng-template #restText>{{
        rest.key | transloco: rest.params
      }}</ng-template>
    </ng-container>
  `,
  styles: [
    `
      a {
        color: inherit;
        text-underline-offset: 3px;
      }
    `,
  ],
})
export class DfReadPeriodComponent implements OnChanges {
  @Input({ required: true }) period!: ReadPeriod;
  /** The address of Activity with those calls. */
  @Input() knownLink: Params | null = null;
  @Input() notKnownLink: Params | null = null;
  /** `_blank` where leaving would lose what somebody chose. */
  @Input() target = '_self';

  said!: ReturnType<typeof readPeriod>;

  ngOnChanges(): void {
    this.said = readPeriod(this.period);
  }
}
