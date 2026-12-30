/** What only stands here until there is something to read. */
const PLACES = 'body, h1, [role="status"][tabindex="-1"]';

/** Moves the focus here as soon as the view stands, unless somebody has it on
 *  something else by then. */
export function focusFrom(element: HTMLElement): void {
  // Before any timer that looks for a place for a focus that got lost.
  queueMicrotask(() => {
    const now = element.ownerDocument.activeElement;
    if (!now || now.matches(PLACES)) element.focus();
  });
}
