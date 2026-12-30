import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  Output,
  inject,
  signal,
} from '@angular/core';
import { Clipboard } from '@angular/cdk/clipboard';
import { TranslocoPipe } from '@ngneat/transloco';

/**
 * The word Copy, which says for a moment that it was done. `name` is what it
 * copies, for screen readers: "Copy key of Lending portal". Works on plain http
 * too, where the browser's own clipboard is missing.
 *
 *   <df-copy [text]="url" [name]="'address' | transloco"></df-copy>
 */
@Component({
  selector: 'df-copy',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoPipe],
  template: `<button
      type="button"
      class="act"
      [attr.aria-label]="name ? ('copyOf' | transloco: { name }) : null"
      [attr.data-testid]="testId"
      (click)="copy($event)">
      {{ said() || 'copy' | transloco }}</button
    ><span class="cdk-visually-hidden" role="status">{{
      said() ? (said() | transloco) : ''
    }}</span>`,
  styles: [':host { display: inline-flex; flex: none; }'],
})
export class DfCopyComponent implements OnDestroy {
  /** A function where the value is not to be read before it is asked for. */
  @Input({ required: true }) text: string | (() => string) = '';
  @Input() name = '';
  @Input() testId = 'copy';
  /** It lies in the clipboard: for a page that goes on from there. */
  @Output() done = new EventEmitter<void>();

  /** The key of what happened, until it may be pressed again. */
  readonly said = signal<'' | 'copied' | 'notCopied'>('');
  private clipboard = inject(Clipboard);
  private timer?: ReturnType<typeof setTimeout>;

  copy(event: Event): void {
    // The row around it may open a page.
    event.stopPropagation();
    const text = typeof this.text === 'function' ? this.text() : this.text;
    const copied = this.clipboard.copy(text);
    this.said.set(copied ? 'copied' : 'notCopied');
    if (copied) this.done.emit();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.said.set(''), 2000);
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }
}
