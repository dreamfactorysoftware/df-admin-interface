import { HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';
import { DfSetupService } from './df-setup.service';

/** Keeps the setup lights live: a successful write re-reads what it changed. */
export const setupInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method === 'GET') return next(req);
  const setup = inject(DfSetupService);
  return next(req).pipe(
    tap(event => {
      if (event instanceof HttpResponse) setup.noteWrite(req.url);
    })
  );
};
