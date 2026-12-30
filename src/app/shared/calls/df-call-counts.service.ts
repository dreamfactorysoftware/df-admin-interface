import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';
import {
  Counted,
  CountedPerApi,
  ENDINGS,
  fits,
  usedByTest,
} from './call-counts';
import { isLookUp } from './call-words';
import type { CallFilter } from './calls.types';
import { DfCallsService } from './df-calls.service';

const DAY_MS = 86_400_000;
/** Tests are read one by one. */
const MOST_TESTS = 1000;

/** The start of "7 days", the same on every page. */
export const daysAgo = (days: number, now = Date.now()): Date =>
  new Date(now - days * DAY_MS);

/**
 * How many calls there were, for every page that says a number. The same
 * filter gives the list in Activity, so a number opens what it counts.
 */
@Injectable({ providedIn: 'root' })
export class DfCallCountsService {
  private calls = inject(DfCallsService);

  /** The calls of every API since `since`, or since it was made. What an older
   *  API with the same name got is not counted. */
  perApi(since: Date): Observable<CountedPerApi | null> {
    return forkJoin([
      this.read({ since }),
      this.calls.apisMadeAfter(since),
    ]).pipe(
      switchMap(([counted, madeAt]) => {
        if (!counted) return of(null);
        const older = [...madeAt].filter(([name, at]) =>
          counted.rows.some(
            row =>
              row.service === name &&
              // Tests alone have no first call.
              ENDINGS.some(ending => row[ending]) &&
              !(row.firstAt && row.firstAt >= at)
          )
        );
        const rest = counted.rows.filter(
          row => !older.some(([name]) => name === row.service)
        );
        const again = older.map(([service, since]) =>
          this.read({ service, since }).pipe(map(own => own?.rows ?? []))
        );
        return (again.length ? forkJoin(again) : of([])).pipe(
          map(own => ({
            ...counted,
            madeAt: new Map(older),
            rows: [...rest, ...own.flat()],
          }))
        );
      })
    );
  }

  /** Null where the server keeps no log of calls; only then may a page use the
   *  older statistics. Fails when the log did not answer. Tests can come in a
   *  second answer. */
  read(
    {
      appId,
      userId,
      roleId,
      service,
      table,
      verb,
      agents,
      personal,
      column,
      admins,
      since,
      until,
    }: CallFilter,
    { tests = false } = {}
  ): Observable<Counted | null> {
    const filter = {
      appId,
      userId,
      roleId,
      service,
      table,
      verb,
      agents,
      personal,
      column,
      admins,
      since,
      until,
    };
    return this.calls.summary(filter).pipe(
      switchMap(summary => {
        if (!summary) return of(null);
        const { rows: all, truncated, ...recorded } = summary;
        // Its sum of tests holds what signed-in people did as well. Tests are
        // counted from the list that they open.
        const rows = all
          .filter(row => fits(row, filter))
          .map(row => ({ ...row, tests: 0, tried: row.tests ?? 0 }));
        const counted: Counted = {
          rows,
          atLeast: truncated,
          tests: null,
          recorded,
        };
        if (!tests) return of(counted);
        return this.calls
          .collect(
            paging =>
              this.calls.calls({
                ...filter,
                ...paging,
                console: true,
                lookup: false,
              }),
            MOST_TESTS,
            { only: call => !isLookUp(call) && fits(call, filter) }
          )
          .pipe(
            map(
              (page): Counted =>
                page
                  ? {
                      ...counted,
                      rows: [...rows, ...page.rows.map(usedByTest)],
                      tests: page.before === null ? 'all' : 'atLeast',
                    }
                  : counted
            ),
            // The calls are known, whatever became of the tests.
            catchError(() => of(counted)),
            startWith(counted)
          );
      })
    );
  }
}
