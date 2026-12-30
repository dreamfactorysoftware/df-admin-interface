import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  computed,
  inject,
  signal,
} from '@angular/core';
import { TranslocoPipe } from '@ngneat/transloco';
import { answerRows } from './answers';
import { DfCodesLinkComponent } from './df-codes-link.component';
import { DfStatusCodesService } from './df-status-codes.service';

/** What the server answers to a call that does not work, a row for each. */
@Component({
  selector: 'df-answer-codes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, TranslocoPipe, DfCodesLinkComponent],
  template: `
    <dl>
      <ng-container *ngFor="let row of rows(); trackBy: trackByCode">
        <dt>{{ row[0] }}</dt>
        <dd>{{ 'giveAccess.codes.' + row[1] | transloco }}</dd>
      </ng-container>
    </dl>
    <p *ngIf="codes.active() === 'classic'">
      {{ 'giveAccess.codes.differ' | transloco }}
      <df-codes-link></df-codes-link>
    </p>
  `,
  styles: [
    `
      :host {
        display: block;
        color: var(--df-text-2);
      }
      dl {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        gap: var(--df-gap-word) var(--df-gap-item);
        margin: 0;
      }
      dt {
        font-family: var(--df-font-mono);
      }
      dd,
      p {
        margin: 0;
      }
      p {
        margin-top: var(--df-gap-control);
      }
    `,
  ],
})
export class DfAnswerCodesComponent {
  readonly codes = inject(DfStatusCodesService);
  /** The key has a rate limit. */
  @Input() set limited(limited: boolean) {
    this.limit.set(limited);
  }
  private limit = signal(false);
  readonly rows = computed(() => answerRows(this.limit(), this.codes.active()));

  trackByCode = (_: number, [status]: [number, string]): number => status;
}
