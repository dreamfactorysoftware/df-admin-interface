import { HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { tap } from 'rxjs';
import { systemWrites$ } from '../utilities/system-writes';

/** Tells of every successful write, so nothing on screen stays out of date. */
export const setupInterceptor: HttpInterceptorFn = (req, next) =>
  req.method === 'GET'
    ? next(req)
    : next(req).pipe(
        tap(event => {
          if (event instanceof HttpResponse) systemWrites$.next(req.url);
        })
      );
