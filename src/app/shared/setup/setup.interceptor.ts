import { HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { BehaviorSubject, Subject, defer, finalize, tap } from 'rxjs';
import { URLS } from '../constants/urls';
import { systemWrites$ } from '../utilities/system-writes';

/** Settings that are being saved right now. */
export const savesUnderWay$ = new BehaviorSubject(0);

/** Every answer about the use of keys, whoever asked for it. */
export const keyUsage$ = new Subject<unknown>();

const isSetting = (url: string) =>
  /^\/api\/v2\/system\/(?!custom)|^\/_internal\/alerts/.test(url);

/** Sends what somebody could save, to see what it would do. */
const onlyAsks = (url: string) => url.endsWith('/callers/preview');

/** Tells of every successful write, so nothing on screen stays out of date. */
export const setupInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method === 'GET') {
    const usage =
      req.url === URLS.ACCESS_USAGE && req.params.get('subject') === 'app';
    return usage
      ? next(req).pipe(
          tap(
            event => event instanceof HttpResponse && keyUsage$.next(event.body)
          )
        )
      : next(req);
  }
  if (onlyAsks(req.url)) return next(req);
  const told$ = next(req).pipe(
    tap(event => {
      if (event instanceof HttpResponse) systemWrites$.next(req.url);
    })
  );
  if (!isSetting(req.url)) return told$;
  const count = (by: number) => savesUnderWay$.next(savesUnderWay$.value + by);
  return defer(() => {
    count(1);
    return told$.pipe(finalize(() => count(-1)));
  });
};
