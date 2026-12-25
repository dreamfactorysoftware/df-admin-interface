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
        gap: 8px;
        padding-top: 12px;
        border-top: 1px solid var(--df-border);
      }
      textarea {
        flex: 1;
        box-sizing: border-box;
        min-width: 0;
        height: var(--df-field-height);
        max-height: 128px;
        padding: 9px 12px;
        border: 1px solid var(--df-border-strong);
        border-radius: var(--df-radius-sm);
        background: var(--df-field);
        color: inherit;
        font: inherit;
        line-height: 20px;
        resize: none;
      }
      textarea:focus {
        border-color: var(--df-text);
        outline: 1px solid var(--df-text);
        outline-offset: -2px;
      }
      textarea::placeholder {
        color: var(--df-text-2);
      }
      button {
        margin-bottom: 3px;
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
