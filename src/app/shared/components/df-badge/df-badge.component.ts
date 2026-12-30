import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { NgIf } from '@angular/common';

const LIGHTS: Partial<Record<BadgeVariant, string>> = {
  success: 'ok',
  warning: 'warn',
  danger: 'open',
};
const TONES: Partial<Record<BadgeVariant, string>> = {
  success: 'on',
  warning: 'un',
  danger: 'no',
};

/**
 * A state in a word, with its mark behind it like a full stop. success was
 * really tried, warning waits for somebody, danger is broken or refused; every
 * other variant is a plain word. Pass `[dot]="false"` for a label that is not a
 * state, and `connection` where a real connection answers or does not: only
 * there the two lamps stand.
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
  @Input() connection = false;

  get variantClass(): string {
    return `df-badge--${this.variant}`;
  }

  get tone(): string | undefined {
    return TONES[this.variant];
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
