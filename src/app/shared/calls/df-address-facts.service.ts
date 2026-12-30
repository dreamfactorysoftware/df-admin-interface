import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { URLS } from '../constants/urls';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { parseDfDate } from '../utilities/access-usage';
import { isPrivate } from '../utilities/local-address';
import { silent } from '../utilities/http-contexts';

interface AddressRow {
  address: string | null;
  /** Null where there were only tests from these pages. */
  firstAt: string | null;
}
interface AddressReply {
  resource?: AddressRow[];
  meta?: {
    /** An older server answers with calls and does not send this. */
    recorded?: boolean;
    since?: string | null;
    truncated?: boolean;
    withoutAddress?: { calls: number; lastAt: string | null };
  };
}

/** What is known of an address that a key was used from. Empty where that is
 *  nothing. */
export function addressFacts(
  address: string,
  reply: AddressReply | null,
  mine: string | undefined,
  now = new Date()
): string[] {
  const facts: string[] = [];
  const { resource = [], meta } = reply ?? {};
  const used = resource.filter(row => row.address && row.firstAt);
  const own = used.find(row => row.address === address);
  if (own && meta?.recorded !== undefined && !meta.truncated) {
    const unnamed = meta.withoutAddress;
    if (used.length === 1) {
      facts.push(
        unnamed?.calls
          ? 'the only known address of this key'
          : 'the only address of this key'
      );
    }
    const today = new Date(now).setHours(0, 0, 0, 0);
    const known = Math.max(
      parseDfDate(meta.since)?.getTime() ?? Infinity,
      parseDfDate(unnamed?.lastAt)?.getTime() ?? 0
    );
    const first = parseDfDate(own.firstAt)?.getTime() ?? 0;
    // Only a log that is older than today can tell that.
    if (known < today && first >= today) facts.push('first seen today');
  }
  if (mine && address === mine) {
    facts.push(
      isPrivate(address)
        ? 'yours as well, so probably a proxy that does not tell callers apart'
        : 'same as yours now'
    );
  }
  return facts;
}

/** "192.0.2.7: the only address of this key, same as yours now." */
@Injectable({ providedIn: 'root' })
export class DfAddressFactsService {
  private http = inject(HttpClient);
  private config = inject(DfSystemConfigDataService);

  of(appId: number | null, addresses: string[]): Observable<string[]> {
    if (!addresses.length) return of([]);
    const mine = this.config.environment?.client?.ipAddress;
    const read: Observable<AddressReply | null> =
      appId === null
        ? of(null)
        : this.http
            .get<AddressReply>(`${URLS.SYSTEM}/request_log`, {
              params: { view: 'addresses', app_id: appId, limit: 200 },
              context: silent(),
            })
            .pipe(catchError(() => of(null)));
    return read.pipe(
      map(reply =>
        addresses.flatMap(address => {
          const facts = addressFacts(address, reply, mine);
          return facts.length ? [`${address}: ${facts.join(', ')}.`] : [];
        })
      )
    );
  }
}
