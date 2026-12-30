const FOCUSABLE =
  'input, select, textarea, button, a[href], [tabindex]:not([tabindex="-1"])';

/** Moves to the first field that still needs an answer and shows it. */
export function focusFirstInvalid(root: ParentNode): void {
  const invalid = Array.from(
    root.querySelectorAll<HTMLElement>('.ng-invalid, [aria-invalid="true"]')
  );
  // A group can be invalid although the first control in it is fine, so the
  // fields that are wrong themselves go first.
  const groups = invalid.filter(el => el.querySelector('.ng-valid'));
  const fields = invalid.filter(el => !groups.includes(el));
  for (const el of [...fields, ...groups]) {
    // Groups and form fields carry the class too; the field itself is inside.
    if (invalid.some(other => other !== el && el.contains(other))) continue;
    const inside = el.matches(FOCUSABLE)
      ? [el]
      : Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE));
    const field = inside.find(
      f => !f.matches(':disabled') && f.getClientRects().length
    );
    if (!field) continue;
    field.focus({ preventScroll: true });
    field.scrollIntoView?.({ block: 'center' });
    return;
  }
}

/**
 * One listener for every form of the app: a submit that leaves fields invalid
 * moves to the first of them. It waits until the form has marked its fields
 * and opened the section around them (see DfDisclosureComponent).
 */
export function focusInvalidOnSubmit(doc: Document): void {
  doc.addEventListener('submit', event => {
    const form = event.target as HTMLFormElement;
    setTimeout(() => focusFirstInvalid(form));
  });
  // Leaving a field may put a message under it and push the buttons down
  // between press and release, so that the click is lost. The field keeps the
  // focus until the click has arrived.
  doc.addEventListener('mousedown', event => {
    const button = (event.target as HTMLElement).closest('button');
    if (
      button?.closest('.df-actions') ||
      (button?.form && button.type === 'submit')
    ) {
      event.preventDefault();
    }
  });
}
