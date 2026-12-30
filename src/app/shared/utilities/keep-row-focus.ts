/**
 * Call right before the rows of a list change. The focus stays with the row it
 * is in, wherever that goes; its button is known by its name. When it goes
 * with its row, the focus moves to the button now in its place, else to the
 * last one, else to the first visible `fallback`.
 */
export function keepRowFocus(
  buttons: string,
  fallback: string,
  root: ParentNode = document
): void {
  const all = () => Array.from(root.querySelectorAll<HTMLElement>(buttons));
  const focused = document.activeElement as HTMLElement;
  const index = all().indexOf(focused);
  if (index < 0) return;
  const nameOf = (button: Element) => button.getAttribute('aria-label');
  const known = nameOf(focused);
  // A name that others have as well says nothing about the row.
  const name = all().filter(b => nameOf(b) === known).length === 1 && known;
  setTimeout(() => {
    const { activeElement } = document;
    if (activeElement !== document.body && activeElement !== focused) return;
    const left = all();
    const same = name && left.find(button => nameOf(button) === name);
    if (same) {
      same.focus();
      return;
    }
    if (activeElement === focused) return;
    const next = left[Math.min(index, left.length - 1)];
    const targets = next
      ? [next]
      : Array.from(root.querySelectorAll<HTMLElement>(fallback));
    // A hidden element does not take the focus.
    targets.some(target => {
      target.focus();
      return document.activeElement === target;
    });
  });
}
