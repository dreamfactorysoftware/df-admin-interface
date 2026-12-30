import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { TranslocoService } from '@ngneat/transloco';
import { map, switchMap, throwError } from 'rxjs';
import { BASE_URL, URLS } from '../constants/urls';
import { DfPaidReadsService } from '../live/paid-reads.service';
import type { AppError } from '../utilities/app-error';
import { BY_ITSELF, ERROR_HANDLING } from '../utilities/http-contexts';

const OF_A_DATABASE = new RegExp(
  `^${BASE_URL}/(?!system/)([^/?]+)/_(?:schema|table)(?:[/?]|$)`
);
/** The list of what a role can name holds the tables. */
const ACCESS_LIST = new RegExp(
  `^${BASE_URL}/(?!system[?])([^/?]+)\\?(?:.*&)?as_access_list=`
);
const WITH_COLUMNS = new RegExp(
  `^${BASE_URL}/api_docs/([^/?]+)\\?(?:.*&)?expand_schema=`
);
/** The events of an API name its tables; a list of APIs alone does not. */
const EVENTS: string = URLS.SYSTEM_EVENT;
/** The code of a read that nobody has said yes to. */
export const NOT_ASKED = 'paid_not_asked';
const SCAN = `${URLS.SYSTEM}/data_masking/scan`;

/** The API whose database answers this, `all` of them, or null for none. */
export function asksDatabase(
  method: string,
  url: string,
  body?: unknown
): string | 'all' | null {
  if (method === 'POST' && url.split('?')[0] === SCAN) {
    return (body as { service?: string } | null)?.service ?? 'all';
  }
  if (method !== 'GET') return null;
  const [path, query = ''] = url.split('?');
  if (path === EVENTS) {
    const asked = new URLSearchParams(query);
    return asked.has('services_only') ? null : asked.get('service') || 'all';
  }
  const [, name] =
    [OF_A_DATABASE, WITH_COLUMNS, ACCESS_LIST]
      .map(kind => kind.exec(url))
      .find(Boolean) ?? [];
  return name ? decodeURIComponent(name) : null;
}

/**
 * No page reads a database that sends a bill for each use before a person has
 * said that the cost is known. A read in the background does not ask: it fails,
 * and the page goes on without it.
 *
 * Belongs first, so that nothing shows as loading while the question is open.
 */
export const paidReadsInterceptor: HttpInterceptorFn = (req, next) => {
  const service = asksDatabase(req.method, req.urlWithParams, req.body);
  if (!service) return next(req);
  const paid = inject(DfPaidReadsService);
  const transloco = inject(TranslocoService);
  const names = service === 'all' ? undefined : [service];
  const silent = req.context.get(ERROR_HANDLING) === 'silent';
  const quiet = silent || req.context.get(BY_ITSELF);
  const may$ = quiet
    ? paid.waiting(names).pipe(map(waiting => !waiting.length))
    : paid.ask(names);
  return may$.pipe(
    switchMap(may => {
      if (may) return next(req);
      if (silent) {
        return throwError(
          () => new HttpErrorResponse({ status: 0, url: req.url })
        );
      }
      const error: AppError = {
        __appError: true,
        kind: 'client',
        code: NOT_ASKED,
        status: 0,
        message:
          service === 'all'
            ? 'charged.heldAll'
            : transloco.translate('charged.held', { api: service }),
        fields: [],
        url: req.url,
        method: req.method,
        timestamp: new Date().toISOString(),
        raw: null,
      };
      return throwError(() => error);
    })
  );
};
