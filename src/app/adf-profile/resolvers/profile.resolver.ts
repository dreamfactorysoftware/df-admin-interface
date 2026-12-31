import { ResolveFn } from '@angular/router';
import { DfProfileService } from '../services/df-profile.service';
import { inject } from '@angular/core';
import { catchError, of, throwError } from 'rxjs';
import { DfSnackbarService } from '../../shared/services/df-snackbar.service';
import { UserProfile } from '../../shared/types/user';
import { AppError } from '../../shared/utilities/app-error';

/** Null where this person has a password here and no profile: an administrator
 *  with a role, on a server before df-system answered them. */
export const profileResolver: ResolveFn<UserProfile | null> = () => {
  const snackbar = inject(DfSnackbarService);
  return inject(DfProfileService)
    .getProfile()
    .pipe(
      catchError((err: AppError) => {
        if ([401, 403].includes(err.status)) return of(null);
        snackbar.openError(err);
        return throwError(() => err);
      })
    );
};
