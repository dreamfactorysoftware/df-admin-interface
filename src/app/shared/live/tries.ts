import { HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, map, of } from 'rxjs';
import { readMaskingNotice } from 'src/app/adf-data-explorer/masking-notice';
import { askAs, askToChange } from './ask-as';
import { Answer, readRows } from './live-data';
import { noteOwnCall } from './own-calls';
import { BASE_URL } from '../constants/urls';

/** One table, asked for with nothing but the key. */
export interface Tried {
  api: string;
  table: string;
  /** What the rules say should come. */
  allowed: boolean;
  /** 0: no answer at all. */
  status: number;
  answer: Pick<Answer, 'columns' | 'rows'> | null;
  /** Its rows are those of whoever calls, and a key alone is nobody. */
  needsPerson?: boolean;
}

/** So many tables are read, and shown. */
export const MOST_TRIED = 3;
/** So many are asked for that should refuse; that reads nothing. */
export const MOST_REFUSED = 5;

export const addressOf = (api: string, table: string): string =>
  `${BASE_URL}/${encodeURIComponent(api)}/_table/${encodeURIComponent(table)}`;

export const isRefused = (status: number): boolean =>
  status === 401 || status === 403;
/** It came out as the rules say. */
export const asSaid = ({ allowed, status, needsPerson }: Tried): boolean =>
  allowed ? status === 200 || !!needsPerson : isRefused(status);

/** The server says it in the text only. */
const forSomebody = ({ status, error }: HttpErrorResponse): boolean =>
  status === 403 &&
  !!(
    error as { error?: { message?: string } } | null
  )?.error?.message?.includes?.(' depends on who is signed in.');

/** One row of a table with the key. A GET, never anything else. */
export function tryTable(
  key: { id: number; value: string },
  api: string,
  table: string,
  allowed: boolean
): Observable<Tried> {
  const tried = { api, table, allowed };
  return askAs(`${addressOf(api, table)}?limit=1`, key.value).pipe(
    map(response => {
      noteOwnCall(key.id, response.status);
      const { resource } = (response.body ?? {}) as {
        resource?: Record<string, unknown>[];
      };
      return {
        ...tried,
        status: response.status,
        answer: Array.isArray(resource)
          ? readRows(resource, readMaskingNotice(response.headers))
          : null,
      };
    }),
    catchError((error: HttpErrorResponse) => {
      noteOwnCall(key.id, error.status);
      return of({
        ...tried,
        status: error.status,
        answer: null,
        ...(allowed && forSomebody(error) && { needsPerson: true }),
      });
    })
  );
}

/** A table that the key reads and may not change: asked to change it. */
export interface TriedChange {
  api: string;
  table: string;
  /** 0: no answer at all. */
  status: number;
}

/** Only for a table whose rule does not allow it: the server refuses that
 *  before it asks the database. There is no record in the call, so nothing
 *  could change even if it was let in. */
export function tryChange(
  key: { id: number; value: string },
  api: string,
  table: string
): Observable<TriedChange> {
  return askToChange(addressOf(api, table), key.value).pipe(
    map(status => {
      noteOwnCall(key.id, status);
      return { api, table, status };
    })
  );
}
