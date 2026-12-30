import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { NgIf } from '@angular/common';
import type { Tone } from './sentence';

/**
 * The full stop of a sentence, with what it means: green "tried 06:00", orange
 * "broken", empty "no reason yet". The word is required, so that no mark stands
 * without one. `quiet` keeps it for screen readers where the same page says it
 * in a line of its own.
 *
 *   <df-mark tone="un" word="no reason yet"></df-mark>
 */
@Component({
  selector: 'df-mark',
  standalone: true,
  imports: [NgIf],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<i class="square df-square" [class]="tone" aria-hidden="true"></i
    ><span *ngIf="!quiet" class="word">&ngsp;{{ word }}</span
    ><span *ngIf="quiet" class="cdk-visually-hidden">&ngsp;{{ word }}</span>`,
  styles: [
    `
      :host {
        white-space: nowrap;
      }
      .word {
        font: var(--df-type-small);
        letter-spacing: 0;
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfMarkComponent {
  @Input({ required: true }) tone!: Tone;
  @Input({ required: true }) word!: string;
  @Input() quiet = false;
}
