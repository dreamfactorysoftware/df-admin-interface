import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, timeout } from 'rxjs';
import { DfCallersService } from '../shared/access/df-callers.service';
import { silent } from '../shared/utilities/http-contexts';
import { DfDataMaskingApiService } from './data-masking-api.service';
import { MaskingImpact, MaskingPeople, maskingImpact } from './masking-impact';
import {
  MaskedColumn,
  MaskingOverview,
  ServiceTables,
} from './data-masking.types';

/** The most the server gives in one answer. */
export const PREVIEW_LINES = 1000;
const WAIT_MS = 15_000;

export interface MaskingFacts {
  overview: MaskingOverview;
  services: ServiceTables[];
  /** Every column of every scanned table. */
  all: MaskedColumn[];
  people: MaskingPeople;
  impact: MaskingImpact;
}

/** What masking does, or would do, to the keys of this instance. */
@Injectable({ providedIn: 'root' })
export class DfMaskingImpactService {
  private api = inject(DfDataMaskingApiService);
  private callers = inject(DfCallersService);

  /** Who reads: quiet, and never fails. */
  people(): Observable<MaskingPeople> {
    const optional = <T>(read: Observable<T>): Observable<T | null> =>
      read.pipe(
        timeout(WAIT_MS),
        catchError(() => of(null))
      );
    return forkJoin({
      keys: optional(this.callers.all()),
      access: optional(this.api.access(true)),
      log: optional(
        this.api
          .activity({ kinds: ['preview'], limit: PREVIEW_LINES }, true)
          .pipe(map(page => page.events))
      ),
    });
  }

  /** Fails when the columns cannot be read. */
  load(): Observable<MaskingFacts> {
    return forkJoin({
      overview: this.api.overview(true),
      services: this.api.tables(silent()),
      all: this.api.columns(undefined, silent()),
      people: this.people(),
    }).pipe(
      timeout(WAIT_MS * 2),
      map(facts => ({
        ...facts,
        impact: maskingImpact(
          facts.overview.mode,
          facts.all,
          facts.services,
          facts.people
        ),
      }))
    );
  }
}
