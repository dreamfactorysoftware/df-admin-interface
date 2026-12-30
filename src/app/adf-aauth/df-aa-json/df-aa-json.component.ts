import { DfCopyComponent } from 'src/app/shared/components/df-copy/df-copy.component';
import {
  ChangeDetectionStrategy,
  Component,
  HostBinding,
  Input,
  OnChanges,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { JsonToken, prettyBody, prettyJson, tokenizeJson } from '../jwt-view';

/**
 * Small read-only code viewer: pretty JSON coloured by token kind (spans,
 * no innerHTML), or plain text when the value is not JSON. Long lines scroll
 * sideways (the block is a focusable region, so keys scroll it too); `wrap`
 * breaks them instead, for opaque values such as decoded JWT claims.
 */
@Component({
  selector: 'df-aa-json',
  standalone: true,
  imports: [NgFor, NgIf, DfCopyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="code">
      <pre
        tabindex="0"
        role="region"
        [attr.aria-label]="
          label || null
        "><code><ng-container *ngIf="json; else plain"><span *ngFor="let t of tokens; trackBy: trackToken" [class]="'j-' + t.kind">{{ t.text }}</span></ng-container><ng-template #plain>{{ text }}</ng-template></code></pre>
      <df-copy
        class="copy"
        [text]="text"
        [name]="label"
        [testId]="testId"></df-copy>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .code {
        background: var(--df-code-bg);
        color: var(--df-code-text);
        position: relative;
      }
      pre {
        font: var(--df-type-code);
        margin: 0;
        max-height: var(--df-scroll);
        overflow: auto;
        padding: var(--df-inset) var(--df-gap-item);
        /* Code keeps its lines (no breaks inside a value); it scrolls. */
        white-space: pre;
      }
      :host(.wrap) pre {
        overflow-wrap: anywhere;
        white-space: pre-wrap;
      }
      .copy {
        /* The word in the colour of the code, on the ground of the panel. */
        --df-text: var(--df-code-text);
        background: var(--df-code-bg);
        padding-left: var(--df-gap-item);
        position: absolute;
        right: var(--df-gap-item);
        top: var(--df-gap-control);
      }
      .j-key {
        color: var(--df-json-key);
      }
      .j-string {
        color: var(--df-json-string);
      }
      .j-number {
        color: var(--df-json-number);
      }
      .j-literal {
        color: var(--df-json-literal);
      }
      .j-punct {
        color: var(--df-json-punct);
      }
    `,
  ],
})
export class DfAaJsonComponent implements OnChanges {
  /** A value to pretty-print, or a raw string body (JSON if it parses). */
  @Input() value: unknown;
  /** Names the scrollable block for screen readers. */
  @Input() label = '';
  @Input() testId = 'aa-json-copy';
  /** Break long lines instead of scrolling them. */
  @HostBinding('class.wrap') @Input() wrap = false;

  json = false;
  text = '';
  tokens: JsonToken[] = [];
  /** Same body as last time (polling re-sends it): keep the spans. */
  private last: { value: unknown } | null = null;

  ngOnChanges(): void {
    if (this.last && this.last.value === this.value) return;
    this.last = { value: this.value };
    if (typeof this.value === 'string' || this.value == null) {
      const p = prettyBody(this.value as string | null);
      this.json = p.json;
      this.text = p.text;
    } else {
      this.json = true;
      this.text = prettyJson(this.value);
    }
    this.tokens = this.json ? tokenizeJson(this.text) : [];
  }

  trackToken = (i: number) => i;
}
