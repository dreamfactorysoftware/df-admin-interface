import { DF_DIALOG } from '../constants/dialog';
import { Injectable, Injector, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import {
  Observable,
  catchError,
  from,
  map,
  of,
  switchMap,
  take,
  timeout,
} from 'rxjs';
import { DfRehearsalService } from '../rehearsal/df-rehearsal.service';
import { concernsSomebody } from '../rehearsal/rehearsal.logic';
import { dialogOpener } from '../utilities/dialog-opener';
import { DfRealValuesService } from './df-real-values.service';
import type { ValuesRequest } from './real-values';
import type { ValuesDialogData } from './df-values-dialog.component';
import { callerRequest } from './values-request';

/** Longer than this nobody waits for a question that may not come. */
const LOOK_MS = 1_500;

/** Shows what a change does before it is saved, wherever it is asked for.
 *  Loaded when somebody does. */
@Injectable({ providedIn: 'root' })
export class DfValuesDialog {
  private injector = inject(Injector);
  private values = inject(DfRealValuesService);

  /** Emits what to send, or undefined when nobody agreed. */
  open(data: ValuesDialogData): Observable<ValuesRequest | undefined> {
    const restoreFocus = dialogOpener();
    return this.unnoticed(data).pipe(
      switchMap(request =>
        request
          ? of(request)
          : from(import('./df-values-dialog.component')).pipe(
              switchMap(({ DfValuesDialogComponent }) =>
                this.injector
                  .get(MatDialog)
                  .open<unknown, ValuesDialogData, ValuesRequest>(
                    DfValuesDialogComponent,
                    {
                      data,
                      ...DF_DIALOG.large,
                      restoreFocus,
                    }
                  )
                  .afterClosed()
              )
            )
      )
    );
  }

  /** Masking that no program would notice needs no question: it can be undone
   *  where it was asked for. Null: somebody has to look first. */
  private unnoticed(data: ValuesDialogData): Observable<ValuesRequest | null> {
    if (!('caller' in data) || data.to !== 'masked') return of(null);
    const { kind, id } = data.caller;
    return this.values.read().pipe(
      take(1),
      switchMap(values => {
        const caller = values?.byColumn
          ? values.callers.find(c => c.kind === kind && c.id === id)
          : null;
        const callers =
          caller &&
          callerRequest(
            caller,
            { general: 'masked', whole: true, picks: new Map(), links: null },
            new Map()
          );
        if (!callers) return of(null);
        return this.injector
          .get(DfRehearsalService)
          .rehearse({ callers }, true)
          .pipe(
            map(answer =>
              answer && answer.allowed !== false && !concernsSomebody(answer)
                ? {
                    ...callers,
                    ...(answer.version && { version: answer.version }),
                  }
                : null
            )
          );
      }),
      timeout(LOOK_MS),
      catchError(() => of(null))
    );
  }
}
