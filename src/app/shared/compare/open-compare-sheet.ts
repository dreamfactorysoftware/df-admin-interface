import { MatDialog } from '@angular/material/dialog';
import { DF_FULL } from '../constants/dialog';
import { dialogOpener } from '../utilities/dialog-opener';
import type { CompareSheetData } from './df-compare-sheet.component';

/** The page for a meeting; its code loads with the first opening. */
export async function openCompareSheet(
  dialog: MatDialog,
  data: CompareSheetData,
  restoreFocus = dialogOpener()
): Promise<void> {
  const { DfCompareSheetComponent } =
    await import('./df-compare-sheet.component');
  dialog.open(DfCompareSheetComponent, {
    data,
    ...DF_FULL,
    panelClass: ['df-sheet', 'compare-full'],
    // Its heading comes with the texts, after the page has opened.
    autoFocus: 'dialog',
    restoreFocus,
  });
}
