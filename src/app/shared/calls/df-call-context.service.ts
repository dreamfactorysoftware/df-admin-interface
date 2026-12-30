import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import {
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  shareReplay,
  switchMap,
  tap,
} from 'rxjs';
import { DfRealValuesService, Who } from '../access/df-real-values.service';
import { personalByScan } from '../access/personal-data';
import { BASE_URL, URLS } from '../constants/urls';
import { DfUserDataService } from '../services/df-user-data.service';
import { silent } from '../utilities/http-contexts';
import { changesOf } from '../state/changes';
import { Kept, isKept, turnedDown } from './call-words';
import type { Call } from './calls.types';
import { Leaving, Scanned, leaving } from './leaving';

const FRESH_MS = 30_000;
const KEPT_NAME = 'ui_kept_refused';
const KEPT_URL = `${BASE_URL}/system/custom`;
const MASKING_URL = `${URLS.SYSTEM}/data_masking`;

type List<T> = { resource?: T[] };

/** What a call has to be compared with: tables, personal data, choices. */
@Injectable({ providedIn: 'root' })
export class DfCallContextService {
  private http = inject(HttpClient);
  private user = inject(DfUserDataService);
  private values = inject(DfRealValuesService);
  private cache = new Map<string, { at: number; read: Observable<unknown> }>();

  /** Refusals that somebody chose to keep; the choice counts for every admin. */
  readonly kept = signal<Kept[]>([]);

  constructor() {
    // Whoever changes the masking here wants to see it at once.
    changesOf('values').subscribe(() => this.cache.clear());
    this.user.userData$.subscribe(() => {
      this.cache.clear();
      this.kept.set([]);
    });
  }

  /** The tables of an API; null when it has none to list or did not answer. */
  tables(service: string, again = false): Observable<string[] | null> {
    const key = `tables-${service}`;
    if (again) this.cache.delete(key);
    return this.once(key, () =>
      this.get<List<string>>(
        `${BASE_URL}/${encodeURIComponent(service)}/_table`,
        // The server remembers the list; a new table needs a new look.
        { as_list: true, ...(again && { refresh: true }) }
      ).pipe(
        map(res =>
          Array.isArray(res?.resource)
            ? (res?.resource.filter(name => typeof name === 'string') ?? null)
            : null
        )
      )
    );
  }

  /** Whether an API has a table; null when that is not known. */
  exists(service: string, table: string): Observable<boolean | null> {
    const among = (names: string[] | null) =>
      names && names.some(name => name.toLowerCase() === table.toLowerCase());
    return this.tables(service).pipe(
      switchMap(names =>
        among(names) === false
          ? this.tables(service, true).pipe(map(among))
          : of(among(names))
      )
    );
  }

  /** API -> table -> columns that a scan marked as personal. Null where no
   *  scan can be read. */
  personal(): Observable<Map<string, Map<string, string[]>> | null> {
    return this.scan().pipe(
      map(columns => {
        if (!columns) return null;
        const byService = new Map<string, Scanned[]>();
        for (const column of columns) {
          const { service } = column;
          byService.set(service, [...(byService.get(service) ?? []), column]);
        }
        return new Map(
          [...byService].map(([service, own]) => [service, personalByScan(own)])
        );
      })
    );
  }

  /** What would go out once somebody may read a table. */
  leaving(service: string, table: string, who: Who): Observable<Leaving> {
    return forkJoin({
      scan: this.scan(service),
      values: this.values.read(),
    }).pipe(
      switchMap(({ scan, values }) =>
        (scan?.some(column => column.table === table)
          ? of(null)
          : this.columns(service, table)
        ).pipe(map(names => leaving(service, table, who, scan, values, names)))
      )
    );
  }

  loadKept(): Observable<Kept[]> {
    return this.once(
      'kept',
      () =>
        // The list, not the record: a missing record is a 404.
        this.readKept().pipe(
          map(saved => saved ?? []),
          catchError(() => of([] as Kept[])),
          tap(kept => this.kept.set(kept))
        )
      // A choice made since then is only in the signal.
    ).pipe(map(() => this.kept()));
  }

  /** Fails when the choice could not be saved. */
  keep(call: Call, keep: boolean): Observable<void> {
    // Read again first, so that nobody's choice is written over.
    return this.readKept().pipe(
      switchMap(saved => {
        const kept = (saved ?? []).filter(k => !isKept(k, call));
        const { appId, service, table, verb } = turnedDown(call) ?? call;
        if (keep && appId !== null && table) {
          const me = this.user.userData;
          kept.push({
            app: appId,
            service,
            table,
            verb,
            at: new Date().toISOString(),
            by: me?.name || me?.email || '',
          });
        }
        return this.http
          .request(saved ? 'PUT' : 'POST', KEPT_URL, {
            body: {
              resource: [{ name: KEPT_NAME, value: { version: 1, kept } }],
            },
            context: silent(),
          })
          .pipe(
            tap(() => this.kept.set(kept)),
            map(() => undefined)
          );
      })
    );
  }

  /** Null while there is no such record. */
  private readKept(): Observable<Kept[] | null> {
    return this.http
      .get<
        List<{ name: string; value?: { kept?: Kept[] } }>
      >(KEPT_URL, { context: silent() })
      .pipe(
        map(res => {
          const saved = res?.resource?.find(r => r.name === KEPT_NAME);
          if (!saved) return null;
          const kept = saved.value?.kept;
          return Array.isArray(kept) ? kept : [];
        })
      );
  }

  private scan(
    service?: string
  ): Observable<Array<Scanned & { service: string }> | null> {
    return this.once(`scan-${service ?? ''}`, () =>
      this.get<List<Scanned & { service: string }>>(
        `${MASKING_URL}/column`,
        service ? { service } : {}
      ).pipe(map(res => res && (res.resource ?? [])))
    );
  }

  private columns(service: string, table: string) {
    return this.get<List<{ field?: Array<{ name: string }> }>>(
      `${BASE_URL}/${encodeURIComponent(service)}/_schema`,
      { ids: table }
    ).pipe(
      map(res => res?.resource?.[0]?.field?.map(({ name }) => name) ?? null)
    );
  }

  /** Null when there is no answer, whatever the reason. */
  private get<T>(
    url: string,
    params: Record<string, string | boolean> = {}
  ): Observable<T | null> {
    return this.http
      .get<T>(url, { params, context: silent() })
      .pipe(catchError(() => of(null)));
  }

  private once<T>(key: string, read: () => Observable<T>): Observable<T> {
    const known = this.cache.get(key);
    if (known && Date.now() - known.at < FRESH_MS) {
      return known.read as Observable<T>;
    }
    const shared = read().pipe(shareReplay(1));
    this.cache.set(key, { at: Date.now(), read: shared });
    return shared;
  }
}
