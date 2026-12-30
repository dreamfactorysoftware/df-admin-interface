import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';

@Component({
  selector: 'df-chat-input',
  standalone: true,
  imports: [FormsModule, MatButtonModule],
  template: `
    <form (submit)="onSubmit($event)">
      <!-- Stays enabled while a reply is on its way, so it keeps the focus. -->
      <textarea
        #textarea
        class="df-input"
        [(ngModel)]="value"
        name="message"
        rows="1"
        aria-label="Message"
        [placeholder]="placeholder"
        [disabled]="disabled"
        (input)="autoGrow()"
        (keydown)="onKeydown($event)"></textarea>
      <button
        mat-flat-button
        color="primary"
        type="submit"
        [disabled]="!canSend">
        Send
      </button>
    </form>
  `,
  styles: [
    `
      form {
        display: flex;
        align-items: flex-end;
        gap: var(--df-gap-control);
        padding-top: var(--df-gap-control);
        border-top: 1px solid var(--df-border);
      }
      textarea {
        flex: 1;
        min-width: 0;
        height: var(--df-control);
        max-height: 128px; /* design: six lines, then it scrolls */
        resize: none;
      }
    `,
  ],
})
export class DfChatInputComponent {
  @Input() busy = false;
  @Input() disabled = false;
  @Input() placeholder = 'Ask about your data';
  @Output() send = new EventEmitter<string>();

  @ViewChild('textarea') textarea!: ElementRef<HTMLTextAreaElement>;

  value = '';

  get canSend(): boolean {
    return !this.busy && !this.disabled && this.value.trim().length > 0;
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    if (!this.canSend) {
      return;
    }
    const text = this.value.trim();
    this.value = '';
    this.send.emit(text);
    setTimeout(() => this.autoGrow());
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.onSubmit(event);
    }
  }

  autoGrow(): void {
    const el = this.textarea?.nativeElement;
    if (!el) {
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }
}
