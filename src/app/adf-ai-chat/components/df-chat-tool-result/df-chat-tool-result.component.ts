import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { ChatMessage } from '../../types/chat';

@Component({
  selector: 'df-chat-tool-result',
  standalone: true,
  // OnPush is safe: `message` is only ever replaced (fresh API objects),
  // never mutated in place, and `expanded` only changes from this
  // component's own click handler (which marks it dirty under OnPush).
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, MatIconModule],
  template: `
    <button
      type="button"
      [attr.aria-expanded]="expanded"
      (click)="expanded = !expanded">
      <mat-icon svgIcon="chevron_right"></mat-icon>
      <code>{{ message.tool_name || 'tool' }}</code>
      <span *ngIf="message.is_error" class="failed">failed</span>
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
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        min-height: var(--df-control-height);
        padding: 0;
        border: 0;
        background: none;
        color: var(--df-text-2);
        font: inherit;
        font-size: var(--df-font-size-xs);
        text-align: left;
        cursor: pointer;
      }
      button:hover {
        color: var(--df-text);
      }
      mat-icon {
        flex: none;
        width: 16px;
        height: 16px;
        transition: transform var(--df-duration-fast) var(--df-ease-standard);
      }
      [aria-expanded='true'] mat-icon {
        transform: rotate(90deg);
      }
      .failed {
        color: var(--df-danger);
      }
      .time {
        margin-left: auto;
        font-variant-numeric: tabular-nums;
      }
      pre {
        max-height: 320px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      @media (prefers-reduced-motion: reduce) {
        mat-icon {
          transition: none;
        }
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
