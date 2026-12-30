import { Injectable, Injector, inject } from '@angular/core';
import {
  Observable,
  catchError,
  combineLatest,
  from,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';
import { TranslocoService } from '@ngneat/transloco';
import { rulesDoor } from '../doors';
import { PaletteEntry } from './palette-index';
import {
  AskedPlace,
  AskedTable,
  columnSentence,
  columnsAsked,
  readersSentence,
  tablesAsked,
} from './table-question';

/** A column like `id` is in every table. */
const MOST_COLUMNS = 3;

/** Answers in the search itself: who can read a table, and
 *  how one of its columns arrives for them. */
@Injectable({ providedIn: 'root' })
export class PaletteAnswersService {
  private injector = inject(Injector);
  private transloco = inject(TranslocoService);

  /** One entry per table of that name; empty when nobody asked. */
  to(text: string, tables: AskedTable[]): Observable<PaletteEntry[]> {
    const named = tablesAsked(text, tables);
    const asked: AskedPlace[] = named.length
      ? named
      : columnsAsked(text, tables).slice(0, MOST_COLUMNS);
    if (!asked.length) return of([]);
    const entries = (say: (table: AskedPlace) => string) =>
      asked.map(
        (table): PaletteEntry => ({
          id: ['answer', table.service, table.table, table.column ?? []]
            .flat()
            .join('.'),
          kind: 'answer',
          label: say(table),
          type: this.transloco.translate('commandPalette.answer.all'),
          // Everybody by name, and what each of them gets.
          ...rulesDoor({ api: table.service, table: table.table }),
        })
      );
    const words = (key: string) =>
      entries(({ table }) =>
        this.transloco.translate(`commandPalette.answer.${key}`, { table })
      );
    // Read when somebody asks; the search itself is on every page.
    return from(
      Promise.all([
        import('src/app/shared/access/who-reads.service'),
        import('src/app/shared/access/df-real-values.service'),
      ])
    ).pipe(
      switchMap(([{ DfWhoReadsService }, { DfRealValuesService }]) =>
        combineLatest([
          this.injector.get(DfWhoReadsService).all(),
          named.length
            ? of(null)
            : this.injector.get(DfRealValuesService).read(),
        ])
      ),
      map(([whoReads, values]) =>
        entries(place =>
          values?.present && place.column
            ? columnSentence(values, place)
            : readersSentence(whoReads(place.service, place.table), place)
        )
      ),
      startWith(words('looking')),
      catchError(() => of(words('failed')))
    );
  }
}
