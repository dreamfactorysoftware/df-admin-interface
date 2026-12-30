import { DF_DIALOG } from '../constants/dialog';
import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Observable, from, switchMap } from 'rxjs';
import { dialogOpener } from '../utilities/dialog-opener';
import type { GiveAccessData, GiveAccessResult } from './access.types';

/** Opens Give access from every page. Its form is loaded when it is needed. */
@Injectable({ providedIn: 'root' })
export class DfGiveAccessDialog {
  private dialog = inject(MatDialog);

  /** Emits once, on close: what was made, or undefined. */
  open(data: GiveAccessData): Observable<GiveAccessResult | undefined> {
    const restoreFocus = dialogOpener();
    return from(import('./df-give-access.component')).pipe(
      switchMap(({ DfGiveAccessComponent }) =>
        this.dialog
          .open<unknown, GiveAccessData, GiveAccessResult>(
            DfGiveAccessComponent,
            {
              data,
              ...DF_DIALOG.middle,
              // Closing goes through the component, so the result is not lost.
              disableClose: true,
              restoreFocus,
            }
          )
          .afterClosed()
      )
    );
  }
}
