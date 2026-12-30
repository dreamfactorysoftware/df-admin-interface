import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { URLS } from 'src/app/shared/constants/urls';
import { silent } from 'src/app/shared/utilities/http-contexts';

/** The most addresses a page lists. */
export const MOST_ADDRESSES = 20;

export interface AddressRow {
  address: string | null;
  firstAt: string | null;
  lastAt: string | null;
  calls: number;
  refused: number;
  tests?: number;
}

export interface AddressReply {
  resource?: AddressRow[];
  meta?: {
    recorded?: boolean;
    truncated?: boolean;
    /** Calls from before the server kept addresses. */
    withoutAddress?: { calls: number; lastAt: string | null };
  };
}

/** Where the calls with a key came from. */
@Injectable({ providedIn: 'root' })
export class DfKeyAddressesService {
  private http = inject(HttpClient);

  /** The last ones that called first. Null where the server does not keep
   *  addresses, or did not answer. */
  read(appId: number, since?: Date): Observable<AddressReply | null> {
    return this.http
      .get<AddressReply>(`${URLS.SYSTEM}/request_log`, {
        params: {
          view: 'addresses',
          app_id: appId,
          limit: MOST_ADDRESSES,
          ...(since && { since: `${since.toISOString().slice(0, 19)}Z` }),
        },
        context: silent(),
      })
      .pipe(
        // An older server answers with calls instead.
        map(reply => (reply?.meta?.recorded === undefined ? null : reply)),
        catchError(() => of(null))
      );
  }
}
