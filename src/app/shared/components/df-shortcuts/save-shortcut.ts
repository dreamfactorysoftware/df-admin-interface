/** Forms that send something instead of saving it. */
const NOT_SAVING = 'df-try-it, df-aa-try';
const PRIMARY = 'button.mat-mdc-unelevated-button';

export type SaveResult = 'saved' | 'unchanged' | 'none';

/**
 * Presses the save button of the form in view: the one being typed in, else
 * the first one that changed. An open dialog covers the page, so only its own
 * form counts then.
 */
export function saveFormInView(doc: Document = document): SaveResult {
  const dialogs = doc.querySelectorAll('mat-dialog-container');
  const dialog = dialogs[dialogs.length - 1];
  const scope = dialog ?? doc.querySelector('main');
  if (!scope) return 'none';

  const buttons = Array.from(
    scope.querySelectorAll<HTMLButtonElement>(
      `.df-actions ${PRIMARY}, form ${PRIMARY}[type="submit"]`
    )
  ).filter(
    button =>
      isVisible(button) &&
      !button.closest(NOT_SAVING) &&
      // Outside a form a dialog's button answers a question.
      (!dialog || button.closest('form'))
  );
  if (!buttons.length) return 'none';

  const changed = buttons.filter(button => {
    const form = button.closest('form');
    return !form || form.classList.contains('ng-dirty');
  });
  const button =
    changed.find(
      each => each.closest('form')?.contains(doc.activeElement) ?? false
    ) ?? changed[0];
  if (!button) return 'unchanged';
  button.click();
  return 'saved';
}

function isVisible(element: HTMLElement): boolean {
  return element.checkVisibility?.() ?? true;
}
