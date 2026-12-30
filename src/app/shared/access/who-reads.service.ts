import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, map, startWith, switchMap } from 'rxjs';
import {
  personalColumns,
  tableReaders,
  type PersonalColumn,
  type ReaderSources,
  type TableReaders,
} from 'src/app/adf-data-explorer/table-readers';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { DfRealValuesService } from './df-real-values.service';

export interface WhoReads extends TableReaders {
  service: string;
  table: string;
  /** Its columns with personal data, as the last scan or their names say. */
  personal: PersonalColumn[];
}

/** Every way to a table, for one table after the other: keys, AI agents with
 *  the key they use, AI signed in as an administrator, people and
 *  administrators, each with what they get. */
export type AskWhoReads = (
  service: string,
  table: string,
  personal?: PersonalColumn[]
) => WhoReads;

/**
 * "Who can read this table?", the one place to ask. The answer itself is
 * worked out by `tableReaders`; this brings what it needs.
 *
 *   whoReads.of('claims', 'members').subscribe(({ keys, agents }) => ...)
 *   readerIn(found, 'key', 4)   // null: it does not read it
 */
@Injectable({ providedIn: 'root' })
export class DfWhoReadsService {
  private readers = inject(TableReadersService);
  private values = inject(DfRealValuesService);

  /** `columns`: those of the table, for one that no scan has seen. */
  of(
    service: string,
    table: string,
    columns: string[] = []
  ): Observable<WhoReads> {
    return forkJoin([
      this.readers.sources(),
      this.readers.personal(service),
    ]).pipe(
      map(([sources, scan]) =>
        whoReadsIn(sources)(
          service,
          table,
          personalColumns(scan, table, columns)
        )
      )
    );
  }

  /** The same, again after every change of what somebody gets. */
  live(service: string, table: string): Observable<WhoReads> {
    return this.values.changes$.pipe(
      startWith(null),
      switchMap(() => this.of(service, table))
    );
  }

  /** For many tables at once; what their columns hold is not in it. */
  all(): Observable<AskWhoReads> {
    return this.readers.sources().pipe(map(whoReadsIn));
  }
}

export const whoReadsIn =
  (sources: ReaderSources): AskWhoReads =>
  (service, table, personal = []) => ({
    ...tableReaders(sources, service, table, personal),
    service,
    table,
    personal,
  });
