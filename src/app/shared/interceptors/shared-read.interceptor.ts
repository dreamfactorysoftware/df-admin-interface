import {
  HttpEvent,
  HttpInterceptorFn,
  HttpResponse,
} from '@angular/common/http';
import { Observable, ReplaySubject, share, tap } from 'rxjs';
import { SESSION_TOKEN_HEADER } from '../constants/http-headers';
import { SHARED_READ } from '../utilities/http-contexts';

/** The masking and baseline settings: the sidebar and a page that opens ask for
 *  them in the same moment. */
const SHARED =
  /^\/api\/v2\/system\/(data_masking(\/table)?|security_baseline)$/;

/** The names of the tables: several parts of a page start with them. */
const LISTS = /^\/api\/v2\/[^/]+\/_table\?as_list=true$/;

/** Rows two parts of one page show, so that a look at it is one read. */
const KEPT_MS = 30_000;

const underWay = new Map<string, Observable<HttpEvent<unknown>>>();

const pathOf = (url: string): string => url.split('?')[0];

/**
 * Whoever asks while the same read is under way gets its answer. Nothing is
 * kept after that, but for lists of tables and reads marked with SHARED_READ,
 * and a write ends the sharing: who asks from then on gets what the server says after it.
 *
 * Belongs after all that handle errors, so that every caller keeps its own.
 */
export const sharedReadInterceptor: HttpInterceptorFn = (req, next) => {
  // A new look at the database can find what a kept list does not have.
  if (/[?&]refresh=/.test(req.urlWithParams)) {
    const same = ` ${pathOf(req.urlWithParams)}?`;
    [...underWay.keys()]
      .filter(key => key.includes(same))
      .forEach(key => underWay.delete(key));
  }
  if (req.method !== 'GET') {
    underWay.clear();
    return next(req).pipe(
      tap({
        next: event => event instanceof HttpResponse && underWay.clear(),
        error: () => underWay.clear(),
      })
    );
  }
  const shared = req.context.get(SHARED_READ) || LISTS.test(req.urlWithParams);
  if (!shared && !SHARED.test(req.urlWithParams)) return next(req);
  const who = req.headers.get(SESSION_TOKEN_HEADER) ?? '';
  const key = `${who} ${req.urlWithParams}`;
  const known = shared === 'again' ? undefined : underWay.get(key);
  if (known) return known;
  const forget = () => {
    if (underWay.get(key) === read) underWay.delete(key);
  };
  const read: Observable<HttpEvent<unknown>> = next(req).pipe(
    tap({
      error: forget,
      complete: () => (shared ? setTimeout(forget, KEPT_MS) : forget()),
      unsubscribe: forget,
    }),
    share({
      connector: () => new ReplaySubject<HttpEvent<unknown>>(),
      resetOnComplete: false,
    })
  );
  underWay.set(key, read);
  return read;
};
