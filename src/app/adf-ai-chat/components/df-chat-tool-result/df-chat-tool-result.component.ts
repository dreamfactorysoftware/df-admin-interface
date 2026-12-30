import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ChatMessage } from '../../types/chat';

@Component({
  selector: 'df-chat-tool-result',
  standalone: true,
  // OnPush is safe: `message` is only ever replaced (fresh API objects),
  // never mutated in place, and `expanded` only changes from this
  // component's own click handler (which marks it dirty under OnPush).
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  template: `
    <button
      type="button"
      class="df-fold"
      [attr.aria-expanded]="expanded"
      (click)="expanded = !expanded">
      <span class="df-name">{{ message.tool_name || 'tool' }}</span>
      <span *ngIf="message.is_error"
        >failed<i class="df-square no" aria-hidden="true"></i
      ></span>
      <span *ngIf="message.latency_ms" class="time"
        >{{ message.latency_ms }} ms</span
      >
    </button>
    <pre *ngIf="expanded" class="df-code">{{ pretty }}</pre>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      button {
        display: inline-flex;
        align-items: center;
        gap: var(--df-gap-control);
        color: var(--df-text-2);
        font: var(--df-type-small);
      }
      .time {
        font-variant-numeric: tabular-nums;
      }
      pre {
        max-height: var(--df-scroll);
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class DfChatToolResultComponent implements OnInit {
  @Input({ required: true }) message!: ChatMessage;
  expanded = false;

  /** Memo for pretty: tool-result payloads can be KB-sized (query result
   *  sets); JSON parse + pretty-print per CD cycle while expanded is a CD
   *  storm during the chat poll. Keyed on message.content. */
  private prettyCache: { content: string; text: string } | null = null;

  ngOnInit(): void {
    this.expanded = !!this.message.is_error;
  }

  get pretty(): string {
    const content = this.message.content ?? '';
    if (this.prettyCache?.content !== content) {
      this.prettyCache = { content, text: this.computePretty(content) };
    }
    return this.prettyCache.text;
  }

  private computePretty(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) {
      return '(empty)';
    }
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return JSON.stringify(JSON.parse(trimmed), null, 2);
      } catch {
        return raw;
      }
    }
    return raw;
  }
}
