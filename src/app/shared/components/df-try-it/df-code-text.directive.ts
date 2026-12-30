import { Directive, ElementRef, Input, OnChanges, inject } from '@angular/core';

const TOKEN =
  /("(?:\\.|[^"\\])*")(\s*:)?|('(?:\\.|[^'\\])*')|\b(true|false|null|None)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g;

/** Above this size colour costs more than it tells. */
const MAX_COLOURED = 300_000;

/**
 * Text for a black code panel, coloured by token:
 *   <pre class="df-code"><code [dfCodeText]="body"></code></pre>
 * It writes the nodes itself, because a response can hold tens of thousands of
 * tokens and a template loop over them blocks the page.
 */
@Directive({ selector: '[dfCodeText]', standalone: true })
export class DfCodeTextDirective implements OnChanges {
  @Input('dfCodeText') text: string | null = '';
  private readonly el: HTMLElement = inject(ElementRef).nativeElement;

  ngOnChanges(): void {
    const text = this.text ?? '';
    if (text.length > MAX_COLOURED) {
      this.el.textContent = text;
      return;
    }
    const out = document.createDocumentFragment();
    let last = 0;
    for (const m of text.matchAll(TOKEN)) {
      const start = m.index ?? 0;
      const token = m[2] === undefined ? m[0] : m[1];
      const colour = m[1]
        ? m[2] === undefined
          ? 'string'
          : 'key'
        : m[3]
          ? 'string'
          : m[4]
            ? 'literal'
            : 'number';
      if (start > last) {
        out.append(text.slice(last, start));
      }
      const span = document.createElement('span');
      span.style.color = `var(--df-json-${colour})`;
      span.textContent = token;
      out.append(span);
      last = start + token.length;
    }
    out.append(text.slice(last));
    this.el.replaceChildren(out);
  }
}
