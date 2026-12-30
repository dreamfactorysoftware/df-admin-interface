import { Component, EventEmitter, Input, Output } from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@ngneat/transloco';

export type AlertType = 'success' | 'error' | 'warning' | 'info';

/** The mark behind a message; see `.df-square` in _base.scss. What went well or
 *  only informs is a plain sentence. */
export const ALERT_TONE: Partial<Record<AlertType, string>> = {
  error: 'no',
  warning: 'un',
};

/** A message in the page, next to what it is about. Its buttons stand behind
 *  the sentence, the details of an error below it. */
@Component({
  selector: 'df-alert',
  templateUrl: './df-alert.component.html',
  styleUrls: ['./df-alert.component.scss'],
  standalone: true,
  imports: [NgIf, MatButtonModule, MatIconModule, TranslocoPipe],
})
export class DfAlertComponent {
  @Input() alertType: AlertType = 'success';
  @Input() showAlert = false;
  @Input() dismissible = true;
  @Output() alertClosed = new EventEmitter<void>();

  get tone(): string | undefined {
    return ALERT_TONE[this.alertType];
  }

  /** Only problems interrupt a screen reader. */
  get role(): string {
    return this.alertType === 'error' || this.alertType === 'warning'
      ? 'alert'
      : 'status';
  }

  dismissAlert(): void {
    this.alertClosed.emit();
  }
}
