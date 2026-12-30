import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  map,
  of,
  shareReplay,
  switchMap,
  tap,
  throwError,
  timeout,
} from 'rxjs';
import {
  DATA_MASKING_URL,
  DfDataMaskingApiService,
} from 'src/app/adf-data-masking/data-masking-api.service';
import { readMaskingNotice } from 'src/app/adf-data-explorer/masking-notice';
import type { Row } from '../access/one-record';
import { BASE_URL } from '../constants/urls';
import { SAMPLE_NAME } from '../sample/sample-name';
import { parseDfDate } from '../utilities/access-usage';
import { VERBATIM_KEYS, silent } from '../utilities/http-contexts';
import { Sample, fullestOf } from './record-rows';
import type {
  CallsSince,
  Rehearsal,
  RehearsalRequest,
} from './rehearsal.types';

const REHEARSAL_URL = `${DATA_MASKING_URL}/rehearsal`;
const WAIT_MS = 20_000;
/** Long enough to choose something in the dialog first. */
const JUST_MS = 30_000;
/** So many records are looked at for one that shows the fields. */
const RECORDS = 5;

/** Says what a change would do to the programs that call the API, and
 *  afterwards how their calls ended. Nothing is stored by asking. */
@Injectable({ providedIn: 'root' })
export class DfRehearsalService {
  private http = inject(HttpClient);
  private masking = inject(DfDataMaskingApiService);
  private samples = new Map<string, Observable<Answered | null>>();
  /** A question, asked or under way, whose answer is given once more. */
  private just: Asked | null = null;
  /** How far the clock of the server is ahead of the one here. */
  private ahead = 0;

  /** Null on a server that cannot rehearse; fails when it did not work.
   *  `first`: whoever asks the same next, in the dialog, gets this answer. */
  rehearse(
    request: RehearsalRequest,
    first = false
  ): Observable<Rehearsal | null> {
    return this.masking.overview().pipe(
      // Masking is not installed, so nobody can say.
      catchError(() => of(null)),
      switchMap(overview => {
        if (!overview?.features?.includes('rehearsal')) return of(null);
        const { callers: asked, ...rest } = request;
        const { changes, column, links, newKeys, newKeysColumns } = asked ?? {};
        const callers = {
          ...(changes && { changes }),
          ...(column && { column }),
          ...(links && { links }),
          ...(newKeys && { newKeys }),
          ...(newKeysColumns && { newKeysColumns }),
        };
        const body = {
          ...rest,
          ...(Object.keys(callers).length && { callers }),
        };
        const id = JSON.stringify(body);
        const { just } = this;
        this.just = null;
        if (just?.id === id && Date.now() < just.until) return just.answer$;
        const asked$ = this.http.post<Rehearsal>(REHEARSAL_URL, body, {
          context: silent(),
        });
        if (!first) return asked$;
        // Goes on when the dialog opens before it has answered.
        const mine: Asked = {
          id,
          answer$: asked$.pipe(
            tap(() => (mine.until = Date.now() + JUST_MS)),
            shareReplay(1)
          ),
          until: Date.now() + WAIT_MS,
        };
        this.just = mine;
        return mine.answer$;
      }),
      timeout(WAIT_MS),
      tap(answer => {
        const at = parseDfDate(answer?.callsUntil);
        if (at) this.ahead = at.getTime() - Date.now();
      })
    );
  }

  /** The time by the clock of the server, as far as it is known. */
  now(): string {
    return new Date(Date.now() + this.ahead).toISOString();
  }

  /** How the calls of these callers ended since then. */
  since(at: string, callers: string[]): Observable<CallsSince[]> {
    return this.http
      .get<{ callers?: CallsSince[] }>(REHEARSAL_URL, {
        params: { since: at, callers: callers.join() },
        context: silent(),
      })
      .pipe(
        timeout(WAIT_MS),
        map(reply => reply.callers ?? [])
      );
  }

  /** One record of a table as this admin gets it, with a value in the fields
   *  asked for where there is one. Null: none could be read. */
  sample(
    service: string,
    table: string,
    fields: string[]
  ): Observable<Sample | null> {
    const id = JSON.stringify([service, table]);
    let read = this.samples.get(id);
    if (!read) {
      read = this.http
        .get<{ resource?: Row[] }>(
          `${BASE_URL}/${encodeURIComponent(service)}/_table/${encodeURIComponent(table)}`,
          {
            params: { limit: RECORDS },
            context: silent().set(VERBATIM_KEYS, true),
            observe: 'response',
          }
        )
        .pipe(
          timeout(WAIT_MS),
          map(res => {
            const notice = readMaskingNotice(res.headers);
            return {
              rows: res.body?.resource ?? [],
              masked: notice?.fields ?? [],
              // Which fields came masked is not said, so none is shown.
              unsure: !!notice?.partial,
            };
          }),
          catchError(error => {
            this.samples.delete(id);
            return throwError(() => error);
          }),
          shareReplay(1)
        );
      this.samples.set(id, read);
      setTimeout(() => this.samples.delete(id), KEEP_MS);
    }
    return read.pipe(
      map(found => {
        const row =
          found && !found.unsure ? fullestOf(found.rows, fields) : null;
        return row && found
          ? {
              row,
              masked: found.masked,
              madeUp: service.startsWith(SAMPLE_NAME),
            }
          : null;
      }),
      catchError(() => of(null))
    );
  }
}

const KEEP_MS = 60_000;
interface Asked {
  id: string;
  answer$: Observable<Rehearsal>;
  until: number;
}
interface Answered {
  rows: Row[];
  masked: string[];
  unsure: boolean;
}
