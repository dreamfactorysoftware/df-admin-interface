import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, shareReplay, throwError } from 'rxjs';
import { BASE_URL, URLS } from '../../constants/urls';
import { silent } from '../../utilities/http-contexts';

export interface ApiRecord {
  id: number;
  name: string;
  label: string;
  type: string;
  isActive: boolean;
  createdById: number | null;
}

const FRESH_MS = 60_000;

/** The tables among the paths of an API: `_table/claims/*` is claims. */
export function tablesIn(paths: string[]): string[] {
  const names = paths
    .map(path => /^_table\/([^*]+?)\/?\*?$/.exec(path)?.[1])
    .filter((name): name is string => !!name);
  return [...new Set(names)];
}

/** The APIs and the paths below each, read once a minute at most. */
@Injectable({ providedIn: 'root' })
export class DfApiLookupService {
  private http = inject(HttpClient);
  private cache = new Map<string, { at: number; value$: Observable<any> }>();

  apis(): Observable<ApiRecord[]> {
    return this.once('', () =>
      this.http
        .get<{ resource?: ApiRecord[] }>(URLS.SYSTEM_SERVICE, {
          params: {
            fields: 'id,name,label,type,is_active,created_by_id',
            sort: 'name',
            limit: 0,
          },
          context: silent(),
        })
        .pipe(map(res => res?.resource ?? []))
    );
  }

  /** What a role can name below an API. Fails when the API does not say. */
  paths(name: string): Observable<string[]> {
    return this.once(name, () =>
      this.http
        .get<{
          resource?: string[];
        }>(`${BASE_URL}/${encodeURIComponent(name)}`, {
          params: { as_access_list: true },
          context: silent(),
        })
        .pipe(map(res => res?.resource ?? []))
    );
  }

  private once<T>(key: string, read: () => Observable<T>): Observable<T> {
    const found = this.cache.get(key);
    if (found && Date.now() - found.at < FRESH_MS) return found.value$;
    const value$ = read().pipe(
      catchError(error => {
        this.cache.delete(key);
        return throwError(() => error);
      }),
      shareReplay(1)
    );
    this.cache.set(key, { at: Date.now(), value$ });
    return value$;
  }
}
