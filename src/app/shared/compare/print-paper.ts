const PRINTING = 'df-printing-paper';
const COPY = 'df-paper-copy';

/** A copy to print: fields as what was typed, without buttons. A line around a
 *  field marked `data-if-filled` is left out while nothing was. */
export function paperOf(part: HTMLElement): HTMLElement {
  const paper = part.cloneNode(true) as HTMLElement;
  const typed = Array.from(part.querySelectorAll('input'));
  Array.from(paper.querySelectorAll('input')).forEach((field, i) => {
    const { value, dataset } = typed[i];
    const around = field.closest('[data-if-filled]');
    if (!value.trim() && around) {
      around.remove();
      return;
    }
    const text = part.ownerDocument.createElement('span');
    text.textContent = ` ${dataset['print'] ?? value}`;
    field.replaceWith(text);
  });
  paper.querySelectorAll('button, .screen-only').forEach(one => one.remove());
  return paper;
}

/**
 * Prints one part of a page alone, black on white whatever the screen looks
 * like. The page lies in an element that scrolls, which paper would cut off, so
 * a copy below the body is printed.
 *
 * Returns what takes the copy away again.
 */
export function layOut(part: HTMLElement, name: string): () => void {
  const { ownerDocument: document } = part;
  const { body, head } = document;
  const copy = document.createElement('div');
  copy.className = COPY;
  copy.append(paperOf(part));
  const rules = document.createElement('style');
  rules.textContent = `
    @page { margin: 14mm; }
    @media screen { .${COPY} { display: none; } }
    @media print {
      html, body.${PRINTING} { height: auto; overflow: visible; background: none; }
      body.${PRINTING} > :not(.${COPY}) { display: none !important; }
      .${COPY} tr, .${COPY} li { break-inside: avoid; }
      .${COPY} h2 { break-after: avoid; }
    }`;
  const wasDark = body.classList.contains('dark-theme');
  const title = document.title;
  body.classList.remove('dark-theme');
  body.classList.add(PRINTING);
  body.append(copy);
  head.append(rules);
  document.title = name;
  return () => {
    copy.remove();
    rules.remove();
    body.classList.remove(PRINTING);
    if (wasDark) body.classList.add('dark-theme');
    document.title = title;
  };
}
