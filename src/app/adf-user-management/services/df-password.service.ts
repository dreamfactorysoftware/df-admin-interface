import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { toastOff } from '../../shared/utilities/http-contexts';
import {
  UpdatePasswordRequest,
  UpdatePasswordResponse,
  ForgetPasswordRequest,
  ResetFormData,
  SecurityQuestion,
} from '../../shared/types/user-management';
import { GenericSuccessResponse } from '../../shared/types/generic-http';
import {
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  tap,
  throwError,
} from 'rxjs';
import { URLS } from '../../shared/constants/urls';
import {
  HTTP_OPTION_LOGIN_FALSE,
  HTTP_OPTION_RESET_TRUE,
  SHOW_LOADING_HEADER,
} from '../../shared/constants/http-headers';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';

/**
 * Result of asking both password endpoints to start a reset. `isAdmin` says
 * which endpoint holds the account when it has a security question; with no
 * question there is nothing to tell the caller (either an email went out or
 * the address is unknown, and the server deliberately answers the same).
 */
export interface PasswordResetRequestResult {
  securityQuestion: string | null;
  isAdmin: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class DfPasswordService {
  constructor(
    private http: HttpClient,
    private userDataService: DfUserDataService
  ) {}
  /**
   * Set a new password with an emailed confirmation code. Admin and user
   * accounts live behind different endpoints, and the reset link no longer
   * says which one it is, so a 401 ("not authorized to reset this account")
   * from the first endpoint is retried on the other. Any other error (a
   * wrong or expired code, a short password) is final.
   */
  resetPassword(data: ResetFormData, isAdmin = false) {
    return this.postWithFallback<GenericSuccessResponse>(
      data,
      isAdmin,
      HTTP_OPTION_LOGIN_FALSE
    );
  }

  updatePassword(data: UpdatePasswordRequest) {
    let isSysAdmin = false;
    // const url = this.userDataService.userData?.isSysAdmin
    //   ? URLS.ADMIN_PASSWORD
    //   : URLS.USER_PASSWORD;
    this.userDataService.userData$.subscribe(userData => {
      isSysAdmin = !!userData?.isSysAdmin;
    });
    const url = isSysAdmin ? URLS.ADMIN_PASSWORD : URLS.USER_PASSWORD;
    return this.http
      .post<UpdatePasswordResponse>(url, data, {
        headers: SHOW_LOADING_HEADER,
        params: {
          login: true,
          reset: false,
        },
      })
      .pipe(
        tap({
          next: data => {
            // DF blacklists the old token on a password change; keep the old
            // cookie only if no replacement came back (the error interceptor
            // then recovers on the next request).
            if (data.sessionToken) {
              this.userDataService.token = data.sessionToken;
            }
          },
        })
      );
  }

  /**
   * Start a reset on both endpoints. Since df-user 0.17.3 / df-system 0.6.7
   * each endpoint answers `{success: true, security_question: null}` for any
   * address it does not own, so asking both leaks nothing and sends one
   * email: the endpoint that owns the account sends it. Older servers reject
   * an unknown address instead, which is why one failure is tolerated.
   */
  requestPasswordReset(
    data: ForgetPasswordRequest
  ): Observable<PasswordResetRequestResult> {
    // The page shows its own alert, and one endpoint failing is normal on
    // older servers, so the interceptor must not toast these.
    const options = {
      ...HTTP_OPTION_RESET_TRUE,
      context: toastOff(),
    };
    const ask = (url: string) =>
      this.http
        .post<SecurityQuestion | GenericSuccessResponse>(url, data, options)
        .pipe(
          map(res => ({ ok: true as const, res })),
          catchError((err: unknown) => of({ ok: false as const, err }))
        );
    return forkJoin([ask(URLS.USER_PASSWORD), ask(URLS.ADMIN_PASSWORD)]).pipe(
      map(([user, admin]) => {
        if (!user.ok && !admin.ok) {
          throw user.err;
        }
        const question = (r: typeof user) =>
          r.ok && 'securityQuestion' in r.res && r.res.securityQuestion
            ? r.res.securityQuestion
            : null;
        const adminQuestion = question(admin);
        return {
          securityQuestion: question(user) ?? adminQuestion,
          isAdmin: !question(user) && !!adminQuestion,
        };
      })
    );
  }

  /** Answer the security question and set a new password. */
  resetPasswordWithSecurityAnswer(data: ResetFormData, isAdmin = false) {
    return this.postWithFallback<GenericSuccessResponse>(
      data,
      isAdmin,
      HTTP_OPTION_LOGIN_FALSE
    );
  }

  private postWithFallback<T>(
    data: unknown,
    isAdmin: boolean,
    options: typeof HTTP_OPTION_LOGIN_FALSE
  ): Observable<T> {
    const [first, second] = isAdmin
      ? [URLS.ADMIN_PASSWORD, URLS.USER_PASSWORD]
      : [URLS.USER_PASSWORD, URLS.ADMIN_PASSWORD];
    return this.http.post<T>(first, data, options).pipe(
      catchError((err: unknown) => {
        // The app's error interceptor rethrows a normalized AppError, not
        // the HttpErrorResponse; both carry the HTTP status.
        if ((err as { status?: unknown } | null)?.status === 401) {
          return this.http
            .post<T>(second, data, options)
            .pipe(catchError(() => throwError(() => err)));
        }
        return throwError(() => err);
      })
    );
  }
}
