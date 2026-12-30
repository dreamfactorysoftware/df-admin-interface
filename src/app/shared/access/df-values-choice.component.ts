import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { TranslocoPipe } from '@ngneat/transloco';
import type { Values } from './real-values';

let count = 0;

/** Masked or real values: the same switch for every caller, everywhere. */
@Component({
  selector: 'df-values-choice',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, TranslocoPipe],
  template: `
    <div class="df-segments" role="group" [attr.aria-label]="label">
      <button
        type="button"
        data-testid="values-masked"
        [attr.aria-pressed]="value === 'masked'"
        (click)="choose('masked')">
        {{ 'giveAccess.values.masked' | transloco }}
      </button>
      <button
        type="button"
        data-testid="values-real"
        [attr.aria-pressed]="value === 'real'"
        [attr.aria-disabled]="locked || null"
        [attr.aria-describedby]="locked ? id : null"
        (click)="choose('real')">
        {{ 'giveAccess.values.real' | transloco }}
      </button>
    </div>
    <span *ngIf="locked" [id]="id" class="locked">{{
      'giveAccess.values.locked' | transloco
    }}</span>
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-control) var(--df-gap-item);
      }
      .locked {
        color: var(--df-text-2);
        font: var(--df-type-note);
      }
      [aria-disabled='true'] {
        opacity: 0.5;
        cursor: default;
      }
    `,
  ],
})
export class DfValuesChoiceComponent {
  @Input() value: Values | null = 'masked';
  /** This person may not give real values. */
  @Input() locked = false;
  /** Whose values these are, for people who cannot see the row. */
  @Input() label = '';
  @Output() valueChange = new EventEmitter<Values>();

  readonly id = `values-locked-${++count}`;

  choose(value: Values): void {
    if (value === this.value || (value === 'real' && this.locked)) return;
    this.valueChange.emit(value);
  }
}
