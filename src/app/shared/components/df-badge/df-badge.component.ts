import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { NgIf } from '@angular/common';

const LIGHTS: Partial<Record<BadgeVariant, string>> = {
  success: 'ok',
  warning: 'warn',
  danger: 'open',
};

/**
 * A state in a word, with a state light in front of it. success, warning and
 * danger light up; every other variant is a plain word with the light off.
 * Pass `[dot]="false"` for a label that is not a state.
 */
@Component({
  selector: 'df-badge',
  templateUrl: './df-badge.component.html',
  styleUrls: ['./df-badge.component.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf],
})
export class DfBadgeComponent {
  @Input() variant: BadgeVariant = 'neutral';
  /** Translated text. */
  @Input() label = '';
  @Input() dot = true;

  get variantClass(): string {
    return `df-badge--${this.variant}`;
  }

  get light(): string {
    return LIGHTS[this.variant] ?? 'idle';
  }
}

export type BadgeVariant =
  | 'neutral'
  | 'success'
  | 'warning'
  | 'danger'
  | 'accent'
  | 'build'
  | 'data'
  | 'security'
  | 'system'
  | 'admin'
  | 'ai'
  | 'docs';
