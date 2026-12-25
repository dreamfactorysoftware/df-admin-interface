import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ChatSession } from '../../types/chat';

/** A date-bucketed run of sessions for one sidebar group heading. */
interface SessionGroup {
  key: string;
  label: string;
  sessions: ChatSession[];
}

@Component({
  selector: 'df-chat-session-list',
  standalone: true,
  // OnPush is safe: the parent always reassigns `sessions` (never mutates
  // the array or its rows in place) and the other inputs are primitives.
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, MatButtonModule, MatIconModule],
  template: `
    <button
      mat-flat-button
      color="primary"
      type="button"
      (click)="newSession.emit()">
      New chat
    </button>

    <p *ngIf="loading">Loading…</p>
    <p *ngIf="!loading && sessions.length === 0">No chats yet.</p>

    <nav *ngIf="!loading && sessions.length > 0" aria-label="Chats">
      <ng-container *ngFor="let g of groups; trackBy: trackGroup">
        <h2>{{ g.label }}</h2>
        <ul>
          <li
            *ngFor="let s of g.sessions; trackBy: trackById"
            [class.active]="s.id === activeId">
            <button
              type="button"
              class="open"
              [attr.aria-current]="s.id === activeId ? 'true' : null"
              (click)="select.emit(s)">
              <span class="title">{{ titleFor(s) }}</span>
              <span class="meta">
                {{ relativeTime(s.updated_at)
                }}<ng-container *ngIf="tokenCount(s) as tok">
                  · {{ tok }} tokens</ng-container
                >
              </span>
            </button>
            <button
              mat-icon-button
              type="button"
              (click)="delete.emit(s)"
              [attr.aria-label]="'Delete ' + titleFor(s)">
              <mat-icon svgIcon="delete"></mat-icon>
            </button>
          </li>
        </ul>
      </ng-container>
    </nav>
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 12px;
        min-height: 0;
      }
      p {
        margin: 0;
        color: var(--df-text-2);
      }
      nav {
        flex: 1;
        align-self: stretch;
        min-height: 0;
        overflow-y: auto;
      }
      h2 {
        margin: 12px 0 4px;
        color: var(--df-text-2);
        font-size: var(--df-font-size-xs);
      }
      ul {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: flex;
        align-items: center;
        min-height: var(--df-row-height);
        border-top: 1px solid var(--df-border-2);
      }
      li:hover {
        background: var(--df-hover);
      }
      li.active {
        background: var(--df-accent-soft);
      }
      li > .mat-mdc-icon-button {
        flex: none;
        color: var(--df-text-2);
      }
      .open {
        flex: 1;
        display: flex;
        flex-direction: column;
        min-width: 0;
        padding: 6px 8px;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .title,
      .meta {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .meta {
        color: var(--df-text-2);
        font-size: var(--df-font-size-xs);
        font-variant-numeric: tabular-nums;
      }
    `,
  ],
})
export class DfChatSessionListComponent {
  @Input() sessions: ChatSession[] = [];
  @Input() activeId: number | null = null;
  @Input() loading = false;

  @Output() select = new EventEmitter<ChatSession>();
  @Output() newSession = new EventEmitter<void>();
  @Output() delete = new EventEmitter<ChatSession>();

  trackById(_: number, s: ChatSession): number {
    return s.id;
  }

  trackGroup(_: number, g: SessionGroup): string {
    return g.key;
  }

  /** Session title. The backend auto-titles from the first user message, so
   *  the title itself is the content preview; fall back to a stable label for
   *  never-used sessions. We never invent a snippet the list endpoint does
   *  not return. */
  titleFor(s: ChatSession): string {
    const t = (s.title ?? '').trim();
    return t || `Session ${s.id}`;
  }

  /** Combined token count for the row meta; empty string when there is none
   *  (so the chip is omitted rather than reading a fake "0"). */
  tokenCount(s: ChatSession): string {
    const total = (s.total_input_tokens ?? 0) + (s.total_output_tokens ?? 0);
    return total > 0 ? total.toLocaleString('en-US') : '';
  }

  /** Memo for group derivation: rebuilding the buckets per CD cycle (the
   *  chat poll ticks every second) is wasted work. Keyed on the sessions
   *  array reference — the parent always reassigns it on change — plus the
   *  calendar day so the Today/Yesterday split stays fresh past midnight. */
  private groupCache: {
    ref: ChatSession[];
    day: string;
    groups: SessionGroup[];
  } | null = null;

  get groups(): SessionGroup[] {
    const day = new Date().toDateString();
    if (this.groupCache?.ref === this.sessions && this.groupCache.day === day) {
      return this.groupCache.groups;
    }
    const groups = this.buildGroups(this.sessions);
    this.groupCache = { ref: this.sessions, day, groups };
    return groups;
  }

  private buildGroups(sessions: ChatSession[]): SessionGroup[] {
    const today: ChatSession[] = [];
    const yesterday: ChatSession[] = [];
    const earlier: ChatSession[] = [];

    const now = new Date();
    const startToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    ).getTime();
    const startYesterday = startToday - 86400000;

    for (const s of sessions) {
      const ts = this.timestamp(s.updated_at ?? s.created_at);
      if (ts >= startToday) {
        today.push(s);
      } else if (ts >= startYesterday) {
        yesterday.push(s);
      } else {
        earlier.push(s);
      }
    }

    const out: SessionGroup[] = [];
    if (today.length) {
      out.push({ key: 'today', label: 'Today', sessions: today });
    }
    if (yesterday.length) {
      out.push({ key: 'yesterday', label: 'Yesterday', sessions: yesterday });
    }
    if (earlier.length) {
      out.push({ key: 'earlier', label: 'Earlier', sessions: earlier });
    }
    return out;
  }

  private timestamp(iso?: string): number {
    if (!iso) {
      return 0;
    }
    const t = new Date(iso).getTime();
    return Number.isNaN(t) ? 0 : t;
  }

  /** Memo for relativeTime: runs per row per CD cycle; the wording only
   *  changes as time passes, so cache per ISO string and drop the whole
   *  cache when the minute rolls over. */
  private relCache = new Map<string, string>();
  private relCacheMinute = -1;

  relativeTime(iso?: string): string {
    if (!iso) {
      return '';
    }
    const minute = Math.floor(Date.now() / 60000);
    if (minute !== this.relCacheMinute) {
      this.relCacheMinute = minute;
      this.relCache.clear();
    }
    const hit = this.relCache.get(iso);
    if (hit !== undefined) {
      return hit;
    }
    const text = this.computeRelative(iso);
    this.relCache.set(iso, text);
    return text;
  }

  private computeRelative(iso: string): string {
    const then = new Date(iso).getTime();
    if (Number.isNaN(then)) {
      return '';
    }
    const diff = Date.now() - then;
    if (diff < 60000) {
      return 'just now';
    }
    const mins = Math.floor(diff / 60000);
    if (mins < 60) {
      return `${mins}m ago`;
    }
    const hours = Math.floor(mins / 60);
    if (hours < 24) {
      return `${hours}h ago`;
    }
    const days = Math.floor(hours / 24);
    if (days < 7) {
      return `${days}d ago`;
    }
    return new Date(then).toLocaleDateString();
  }
}
