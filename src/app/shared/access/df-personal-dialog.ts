import { DF_DIALOG } from '../constants/dialog';
import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Observable, catchError, from, map, of, switchMap, take } from 'rxjs';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { normalizeError } from '../utilities/app-error';
import { dialogOpener } from '../utilities/dialog-opener';
import type { AccessRow } from './access-rule';
import { DfRealValuesService } from './df-real-values.service';
import { DfValuesDialog } from './df-values-dialog';
import { ValuesCaller, ValuesRequest, Who, callerOf } from './real-values';

export interface PersonalDialogData {
  who: Who;
  /** The key or the role that people clicked on. */
  name: string;
  /** What the role allows, also when that is not saved yet. */
  rows: AccessRow[];
  /** Asks for the records with this key. */
  apiKey?: string;
  /** Opens on this table. */
  service?: string;
  table?: string;
  /** The rows are not saved yet, so the server cannot tell their effect. */
  draft?: boolean;
}

/** Opens the list of columns from every place that says "masked" or "real
 *  values". Loaded when somebody asks for it. */
@Injectable({ providedIn: 'root' })
export class DfPersonalDialog {
  private dialog = inject(MatDialog);
  private realValues = inject(DfRealValuesService);
  private snackbar = inject(DfSnackbarService);
  private valuesDialog = inject(DfValuesDialog);

  /** Emits on close whether anything was changed. */
  open(data: PersonalDialogData): Observable<boolean> {
    if (data.draft) return this.list(data);
    return this.realValues.read().pipe(
      take(1),
      switchMap(values => {
        const own = values?.byColumn && callerOf(values, data.who);
        return own && !own.fixed && own.reads.length
          ? this.effect(own)
          : this.list(data);
      })
    );
  }

  /** Columns and their effect in one: the server knows both. */
  private effect({ kind, id, name }: ValuesCaller): Observable<boolean> {
    return this.valuesDialog.open({ caller: { kind, id, name } }).pipe(
      switchMap(request => (request ? this.save(request) : of(null))),
      map(done => !!done),
      catchError(error => {
        this.snackbar.openSnackBar(normalizeError(error).message, 'error');
        return of(false);
      })
    );
  }

  private save({ changes = [], ...more }: ValuesRequest) {
    return this.realValues.set(changes, more);
  }

  private list(data: PersonalDialogData): Observable<boolean> {
    const restoreFocus = dialogOpener();
    return from(import('./df-personal-dialog.component')).pipe(
      switchMap(({ DfPersonalDialogComponent }) => {
        const ref = this.dialog.open(DfPersonalDialogComponent, {
          data,
          ...DF_DIALOG.large,
          restoreFocus,
        });
        const { componentInstance } = ref;
        return ref.afterClosed().pipe(map(() => componentInstance.changed));
      })
    );
  }
}
