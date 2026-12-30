import { HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { finalize, tap } from 'rxjs';
import {
  ASK,
  CONSOLE_HEADER,
  askWith,
  keepMark,
  markFor,
} from '../calls/console-mark';
import { BASE_URL } from '../constants/urls';
import { SESSION_TOKEN_HEADER } from '../constants/http-headers';

/**
 * Lets a request that goes out anyway bring the mark of a test. The request
 * itself is not marked by it.
 *
 * Belongs last: after the one that adds the session, and after the one that
 * shares answers, as a shared one says nothing about this request.
 */
export const consoleMarkInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(`${BASE_URL}/`)) return next(req);
  const token = req.headers.get(SESSION_TOKEN_HEADER);
  markFor(token);
  const through = req.headers.has(CONSOLE_HEADER) ? null : askWith();
  if (!token || !through) return next(req);
  return next(req.clone({ setHeaders: { [CONSOLE_HEADER]: ASK } })).pipe(
    tap(event => {
      if (event instanceof HttpResponse) {
        keepMark(token, name => event.headers.get(name));
      }
    }),
    finalize(through)
  );
};
