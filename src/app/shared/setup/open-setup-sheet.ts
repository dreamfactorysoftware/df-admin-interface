import { MatDialog, MatDialogRef } from '@angular/material/dialog';

/** The goals at the right edge; its code loads with the first opening. */
export async function openSetupSheet(
  dialog: MatDialog
): Promise<MatDialogRef<unknown>> {
  const { DfSetupSheetComponent } = await import('./df-setup-sheet.component');
  return dialog.open(DfSetupSheetComponent, {
    position: { top: '0', right: '0' },
    width: '420px',
    maxWidth: '100vw',
    height: '100vh',
    panelClass: 'df-sheet',
    autoFocus: 'first-heading',
  });
}
