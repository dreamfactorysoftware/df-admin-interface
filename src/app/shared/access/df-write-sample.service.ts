import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, shareReplay } from 'rxjs';
import { BASE_URL } from '../constants/urls';
import { silent } from '../utilities/http-contexts';
import { SampleField, sampleRecord } from './sample-record';

/** Writes the record of an example that adds one to a table. */
@Injectable({ providedIn: 'root' })
export class DfWriteSampleService {
  private http = inject(HttpClient);
  private read = new Map<string, Observable<string | null>>();

  /** The body to send; null where the columns cannot be read, and then there
   *  is no example. */
  body(service: string, table: string): Observable<string | null> {
    const path = `${encodeURIComponent(service)}/_schema/${encodeURIComponent(table)}`;
    let body$ = this.read.get(path);
    if (!body$) {
      body$ = this.http
        .get<{ field?: SampleField[] }>(`${BASE_URL}/${path}`, {
          context: silent(),
        })
        .pipe(
          map(({ field }) =>
            field?.length
              ? JSON.stringify({ resource: [sampleRecord(field)] })
              : null
          ),
          catchError(() => {
            this.read.delete(path);
            return of(null);
          }),
          shareReplay(1)
        );
      this.read.set(path, body$);
    }
    return body$;
  }
}
