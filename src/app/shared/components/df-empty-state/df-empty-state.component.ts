import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';

/**
 * An empty list or view: one plain line and the one action that fills it.
 * Callers pass translated text. [emptyStateSnippet] takes an optional block
 * below the action, such as a sample call.
 */
@Component({
  selector: 'df-empty-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, MatButtonModule],
  templateUrl: './df-empty-state.component.html',
  styleUrls: ['./df-empty-state.component.scss'],
})
export class DfEmptyStateComponent {
  @Input({ required: true }) title = '';
  /** Only for what the title and the button cannot say. */
  @Input() description?: string;
  @Input() actionLabel?: string;
  @Input() secondaryLabel?: string;

  @Output() action = new EventEmitter<void>();
  @Output() secondaryAction = new EventEmitter<void>();
}
