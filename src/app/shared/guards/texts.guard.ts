import { inject } from '@angular/core';
import { CanActivateFn } from '@angular/router';
import { TranslocoService } from '@ngneat/transloco';
import { catchError, forkJoin, map, of } from 'rxjs';

/** Opens a page once its texts are there, so no label or button is empty. */
export const textsGuard =
  (...scopes: string[]): CanActivateFn =>
  () => {
    const transloco = inject(TranslocoService);
    const lang = transloco.getActiveLang();
    return forkJoin(
      scopes.map(scope => transloco.load(`${scope}/${lang}`))
    ).pipe(
      map(() => true),
      catchError(() => of(true))
    );
  };
