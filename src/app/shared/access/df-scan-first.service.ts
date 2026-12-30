import { Injectable, Injector, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import {
  MonoTypeOperatorFunction,
  Observable,
  catchError,
  defer,
  forkJoin,
  map,
  of,
  switchMap,
  throwError,
} from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { DF_DIALOG } from '../constants/dialog';
import { DfPaidReadsService } from '../live/paid-reads.service';
import { normalizeError } from '../utilities/app-error';
import { silent } from '../utilities/http-contexts';

const SAYS = /^Scan your databases before /;

/** The server covers nothing before a database was scanned once. */
export function needsScan(error: unknown): boolean {
  const { status, message } = normalizeError(error);
  return status === 409 && SAYS.test(message);
}

/** Offers the scan that is missing where somebody met it, and goes on with
 *  what they were doing. */
@Injectable({ providedIn: 'root' })
export class DfScanFirstService {
  private injector = inject(Injector);

  /** Does it once more after the scan. Fails as before when nobody wants one. */
  offer<T>(apis: readonly string[]): MonoTypeOperatorFunction<T> {
    return source =>
      source.pipe(
        catchError((error: unknown) =>
          needsScan(error)
            ? this.ask(apis).pipe(
                switchMap(done => (done ? source : throwError(() => error)))
              )
            : throwError(() => error)
        )
      );
  }

  /** True once these were scanned. Without a name: those that never were. */
  ask(apis: readonly string[]): Observable<boolean> {
    return forkJoin([
      apis.length ? of(apis) : this.unscanned(),
      defer(() => import('./df-scan-first-dialog.component')),
    ]).pipe(
      switchMap(([names, { DfScanFirstDialogComponent }]) =>
        names.length
          ? this.injector
              .get(MatDialog)
              .open<unknown, readonly string[], boolean>(
                DfScanFirstDialogComponent,
                { ...DF_DIALOG.small, data: [...new Set(names)] }
              )
              .afterClosed()
          : of(false)
      ),
      map(done => !!done)
    );
  }

  /** One scan is enough, so what costs money is left out where it can be. */
  private unscanned(): Observable<string[]> {
    return this.injector
      .get(DfDataMaskingApiService)
      .tables(silent())
      .pipe(
        map(all => all.filter(one => !one.scannedAt).map(one => one.service)),
        switchMap(names =>
          this.injector
            .get(DfPaidReadsService)
            .waiting(names)
            .pipe(
              map(paid => {
                const free = names.filter(
                  name => !paid.some(one => one.name === name)
                );
                return free.length ? free : names;
              })
            )
        ),
        catchError(() => of([]))
      );
  }
}
