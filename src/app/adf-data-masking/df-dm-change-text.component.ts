import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  inject,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import type { ActivityEvent } from './data-masking.types';
import { fixedTime } from './dm-time';

/** A decision comes with its reason behind a colon. */
const NO_REASON = /^Marked (\d+ columns? )?not personal$/;

/** What one press changed, in the same words in the history, above the page
 *  and in the report. The name of the column stands in it once. */
@Component({
  selector: 'df-dm-change-text',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, TranslocoPipe],
  template: `{{
      more
        ? ('dataMasking.activity.andMore' + (more === 1 ? 'One' : '')
          | transloco: { text, count: more })
        : text
    }}
    <span *ngIf="target" class="target df-name">{{ change.target }}</span>
    <span *ngIf="undone as by" class="target" data-testid="dm-undone"
      >{{ 'dataMasking.activity.undone' | transloco: by
      }}<ng-container *ngIf="by.note">
        {{ 'dataMasking.activity.why' | transloco: by }}</ng-container
      ></span
    >`,
  styles: [
    `
      .target {
        color: var(--df-text-2);
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfDmChangeTextComponent {
  private transloco = inject(TranslocoService);

  @Input({ required: true }) change!: Pick<
    ActivityEvent,
    'text' | 'target' | 'count' | 'saysAll' | 'undone'
  >;
  /** Says below it who took it back, and when. */
  @Input() tellsUndone = false;

  /** An entry tells what happened then, so "now" is not in it. A decision
   *  without a reason says so. */
  get text(): string {
    const text = this.change.text.replace(/ now (?=gets? |masked )/g, ' ');
    return NO_REASON.test(text)
      ? this.transloco.translate('dataMasking.decided.without', { text })
      : text;
  }

  get undone(): { name: string; when: string; note: string } | null {
    const { undone } = this.change;
    return this.tellsUndone && undone
      ? {
          name: undone.actor,
          when: fixedTime(undone.at),
          note: undone.note ?? '',
        }
      : null;
  }

  get more(): number {
    const { count = 1, saysAll } = this.change;
    return saysAll ? 0 : Math.max(count - 1, 0);
  }

  get target(): boolean {
    const { target, text } = this.change;
    return !!target && !text.includes(target);
  }
}
