import {
  ChangeDetectionStrategy,
  Component,
  Input,
  inject,
  signal,
} from '@angular/core';
import { Clipboard } from '@angular/cdk/clipboard';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';

/** A text for somebody else, to read before it is copied and sent. */
@Component({
  selector: 'df-request-text',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, MatButtonModule, TranslocoPipe],
  template: `
    <blockquote [attr.data-testid]="testId + '-text'">{{ text }}</blockquote>
    <button
      mat-stroked-button
      type="button"
      [attr.data-testid]="testId + '-copy'"
      (click)="copy()">
      {{ (copied() ? 'giveAccess.copied' : 'copyText') | transloco }}
    </button>
    <span *ngIf="copied() === false" role="alert">{{
      'giveAccess.texts.failed' | transloco
    }}</span>
  `,
  styles: [
    `
      :host {
        display: grid;
        justify-items: start;
        gap: var(--df-gap-item);
      }
      /* What is sent stands between two lines, like every answer shown. */
      blockquote {
        box-sizing: border-box;
        width: 100%;
        max-width: var(--df-measure);
        margin: 0;
        padding: var(--df-inset) 0;
        border-top: 1px solid var(--df-text);
        border-bottom: 1px solid var(--df-border);
        overflow-wrap: anywhere;
        white-space: pre-line;
      }
    `,
  ],
})
export class DfRequestTextComponent {
  @Input({ required: true }) set text(text: string) {
    if (text !== this.is) this.copied.set(null);
    this.is = text;
  }
  get text(): string {
    return this.is;
  }
  @Input() testId = 'request';
  readonly copied = signal<boolean | null>(null);
  private is = '';
  private clipboard = inject(Clipboard);

  copy(): void {
    this.copied.set(this.clipboard.copy(this.text));
  }
}
