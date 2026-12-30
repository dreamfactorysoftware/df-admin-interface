import { NgFor, NgIf } from '@angular/common';
import { Clipboard } from '@angular/cdk/clipboard';
import { Component, Input, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import { NOT_ASKED } from '../../interceptors/paid-reads.interceptor';
import {
  AppError,
  formatForSupport,
  rawErrorBody,
} from '../../utilities/app-error';

/**
 * The technical side of an AppError: status, request, field errors, the body
 * as received and a copy button. Collapsed by default; the host shows the
 * readable message.
 */
@Component({
  selector: 'df-error-detail',
  templateUrl: './df-error-detail.component.html',
  styleUrls: ['./df-error-detail.component.scss'],
  standalone: true,
  imports: [NgIf, NgFor, MatButtonModule, TranslocoPipe],
})
export class DfErrorDetailComponent {
  readonly notAsked = NOT_ASKED;
  @Input({ required: true }) error: AppError;
  @Input() expanded = false;

  copied = false;
  private clipboard = inject(Clipboard);

  get rawBody(): string {
    return rawErrorBody(this.error);
  }

  /** What was opened by a press is seen, also near the foot of the page. */
  intoView({ target }: Event): void {
    const details = target as HTMLDetailsElement;
    if (this.expanded || !details.open) return;
    details.scrollIntoView?.({ block: 'nearest' });
  }

  copyForSupport(): void {
    // Works on plain http too, where the browser's own clipboard API is missing.
    this.copied = this.clipboard.copy(formatForSupport(this.error));
    setTimeout(() => (this.copied = false), 2000);
  }
}
