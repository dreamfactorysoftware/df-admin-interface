/**
 * For `restoreFocus` of a dialog opened from a menu: the button of the open
 * menu, because its item is gone by the time the dialog closes. Without a
 * menu it is true, which stands for whatever had the focus. Ask on the click.
 * The dialog takes an element too; only its type does not say so.
 */
export function dialogOpener(): boolean {
  return (document.querySelector<HTMLElement>(
    '[aria-haspopup="menu"][aria-expanded="true"]'
  ) ?? true) as boolean;
}
