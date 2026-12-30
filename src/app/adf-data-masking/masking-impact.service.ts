import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, timeout } from 'rxjs';
import {
  DfRealValuesService,
  RealValues,
} from '../shared/access/df-real-values.service';
import { silent } from '../shared/utilities/http-contexts';
import { DfDataMaskingApiService } from './data-masking-api.service';
import { MaskingImpact, maskingImpact } from './masking-impact';
import {
  AccessSettings,
  MaskedColumn,
  MaskingOverview,
  ServiceTables,
} from './data-masking.types';

const WAIT_MS = 30_000;

export interface MaskingFacts {
  overview: MaskingOverview;
  services: ServiceTables[];
  /** Every column of every scanned table. */
  all: MaskedColumn[];
  /** The settings themselves; null when they could not be read. */
  access: AccessSettings | null;
  values: RealValues | null;
  impact: MaskingImpact;
}

/** Where personal data is and who reads it, for pages about the instance. */
@Injectable({ providedIn: 'root' })
export class DfMaskingImpactService {
  private api = inject(DfDataMaskingApiService);
  private values = inject(DfRealValuesService);

  /** Fails when the columns cannot be read. */
  load(): Observable<MaskingFacts> {
    return forkJoin({
      overview: this.api.overview(true),
      services: this.api.tables(silent()),
      all: this.api.columns(undefined, silent()),
      access: this.api.access(true).pipe(catchError(() => of(null))),
      values: this.values.read(),
    }).pipe(
      timeout(WAIT_MS),
      map(facts => ({
        ...facts,
        impact: maskingImpact(facts.all, facts.services, facts.values),
      }))
    );
  }
}
