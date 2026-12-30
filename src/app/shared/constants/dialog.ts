import { MatDialogConfig } from '@angular/material/dialog';

/** The three widths of a dialog. All of them stay the page edge away from the
 *  window, which main.ts sets once. */
export const DF_DIALOG = {
  /** A question, one or two fields. */
  small: { width: '480px' },
  /** A form. */
  middle: { width: '720px' },
  /** A table or a comparison. */
  large: { width: '960px' },
} as const satisfies Record<string, Pick<MatDialogConfig, 'width'>>;

/** A sheet at the right edge, beside the page it is about: trying a tool,
 *  looking through a list. On a phone it covers the window. */
export const DF_SHEET = {
  ...DF_DIALOG.middle,
  position: { top: '0', right: '0' },
  maxWidth: '100vw',
  height: '100vh',
  panelClass: 'df-sheet',
} as const satisfies MatDialogConfig;

/** A page of its own over the page: what is shown to others. */
export const DF_FULL = {
  width: '100vw',
  maxWidth: '100vw',
  height: '100vh',
} as const satisfies MatDialogConfig;
