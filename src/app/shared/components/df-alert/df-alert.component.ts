import { Component, EventEmitter, Input, Output } from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@ngneat/transloco';

export type AlertType = 'success' | 'error' | 'warning' | 'info';

/** The state light for each kind of message; see `.port` in _base.scss. */
export const ALERT_LIGHT: Record<AlertType, string> = {
  success: 'ok',
  error: 'open',
  warning: 'warn',
  info: 'idle',
};

/** A message in the page, next to what it is about. */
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

  get light(): string {
    return ALERT_LIGHT[this.alertType] ?? 'idle';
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
