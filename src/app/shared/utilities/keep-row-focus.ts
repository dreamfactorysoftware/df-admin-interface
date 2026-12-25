/**
 * Call right before the rows of a list change. When the focused one of
 * `buttons` goes with its row, the focus moves to the button now in its place,
 * else to the last one, else to the first
 * visible `fallback`.
 */
export function keepRowFocus(
  buttons: string,
  fallback: string,
  root: ParentNode = document
): void {
  const all = () => Array.from(root.querySelectorAll<HTMLElement>(buttons));
  const index = all().indexOf(document.activeElement as HTMLElement);
  if (index < 0) return;
  setTimeout(() => {
    if (document.activeElement !== document.body) return;
    const left = all();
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
