import {
  HttpErrorResponse,
  HttpHeaders,
  HttpResponse,
} from '@angular/common/http';
import { Observable, catchError, from, map, of, switchMap } from 'rxjs';
import { MASKED_FIELDS_HEADER } from 'src/app/adf-data-explorer/masking-notice';
import { consoleMark } from '../calls/console-mark';
import { API_KEY_HEADER } from '../constants/http-headers';

/**
 * The call with nothing but the key, or with none. HttpClient would add the
 * session of the admin to it, and the answer would be the admin's.
 */
export function askAs(
  url: string,
  apiKey?: string
): Observable<HttpResponse<unknown>> {
  return consoleMark().pipe(
    switchMap(mark =>
      fetch(url, {
        headers: {
          Accept: 'application/json',
          ...mark,
          ...(apiKey ? { [API_KEY_HEADER]: apiKey } : {}),
        },
        credentials: 'omit',
      })
    ),
    switchMap(res =>
      from(res.text()).pipe(
        map(text => {
          const body = parse(text);
          const { status, statusText } = res;
          if (!res.ok) {
            throw new HttpErrorResponse({
              status,
              statusText,
              error: body,
              url,
            });
          }
          const masked = res.headers.get(MASKED_FIELDS_HEADER);
          return new HttpResponse({
            status,
            body,
            headers: new HttpHeaders(
              masked ? { [MASKED_FIELDS_HEADER]: masked } : {}
            ),
          });
        })
      )
    ),
    catchError((error: unknown) => {
      throw error instanceof HttpErrorResponse
        ? error
        : new HttpErrorResponse({ status: 0, error, url });
    })
  );
}

/** Whether a key may change a table: the call for it, without a record. Its
 *  status; 0 when no answer came. */
export function askToChange(url: string, apiKey: string): Observable<number> {
  return consoleMark().pipe(
    switchMap(mark =>
      fetch(url, {
        method: 'PATCH',
        body: '{"resource":[]}',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...mark,
          [API_KEY_HEADER]: apiKey,
        },
        credentials: 'omit',
      })
    ),
    map(({ status }) => status),
    catchError(() => of(0))
  );
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
