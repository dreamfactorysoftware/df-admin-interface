import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import {
  EMPTY,
  Observable,
  catchError,
  finalize,
  map,
  of,
  throwError,
} from 'rxjs';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { URLS } from '../../shared/constants/urls';
import {
  HTTP_OPTION_LOGIN_FALSE,
  SHOW_LOADING_HEADER,
} from '../../shared/constants/http-headers';
import { ROUTES } from '../../shared/types/routes';
import { DfUserDataService } from '../../shared/services/df-user-data.service';
import { GenericSuccessResponse } from 'src/app/shared/types/generic-http';
import {
  LoginCredentials,
  RegisterDetails,
} from '../../shared/types/user-management';
import { UserSession } from 'src/app/shared/types/user';
@Injectable({
  providedIn: 'root',
})
export class DfAuthService {
  constructor(
    private http: HttpClient,
    private router: Router,
    private userDataService: DfUserDataService
  ) {}

  register(data: RegisterDetails) {
    return this.http.post<GenericSuccessResponse>(
      URLS.REGISTER,
      data,
      HTTP_OPTION_LOGIN_FALSE
    );
  }

  login(credentials: LoginCredentials) {
    return this.http
      .post<UserSession>(URLS.USER_SESSION, credentials, {
        headers: SHOW_LOADING_HEADER,
      })
      .pipe(
        map(userData => {
          this.userDataService.userData = userData;
          return userData;
        }),
        catchError(userErr => {
          return this.http
            .post<UserSession>(URLS.ADMIN_SESSION, credentials, {})
            .pipe(
              map(userData => {
                this.userDataService.userData = userData;
                return userData;
              }),
              catchError(adminErr => {
                // Both sessions failed. Rethrow whichever error carries a
                // real server envelope so a reason like "user disabled" is
                // not masked by the admin retry's generic "bad password".
                const userAppErr = normalizeError(userErr);
                const adminAppErr = normalizeError(adminErr);
                const fallbacks = [
                  'errors.network',
                  'errors.http4xx',
                  'errors.http5xx',
                  'errors.unknown',
                ];
                const hasEnvelope = (e: AppError) =>
                  !fallbacks.includes(e.message);
                return throwError(() =>
                  hasEnvelope(userAppErr) || !hasEnvelope(adminAppErr)
                    ? userAppErr
                    : adminAppErr
                );
              })
            );
        })
      );
  }

  checkSession() {
    if (this.userDataService.token) {
      return this.loginWithToken().pipe(
        map(() => true),
        catchError(err => {
          const { status } = normalizeError(err);
          // The server did not answer; that says nothing about the session.
          if (status === 0 || status >= 500) return throwError(() => err);
          this.userDataService.clearToken();
          return of(false);
        })
      );
    }
    return of(false);
  }

  loginWithToken(jwt?: string) {
    return this.http
      .get<UserSession>(URLS.USER_SESSION, {
        headers: {
          ...SHOW_LOADING_HEADER,
          Authorization: jwt ? `Bearer ${jwt}` : '',
        },
      })
      .pipe(
        map(userData => {
          this.userDataService.userData = userData;
          return userData;
        })
      );
  }

  oauthLogin(oauthToken: string, code: string, state: string) {
    return this.http
      .post<UserSession>(URLS.USER_SESSION, {
        headers: SHOW_LOADING_HEADER,
        params: {
          oauth_callback: true,
          oauth_token: oauthToken,
          code,
          state,
        },
      })
      .pipe(
        map(userData => {
          this.userDataService.userData = userData;
          return userData;
        })
      );
  }

  logout(redirectTo: any[] = [ROUTES.AUTH, ROUTES.LOGIN]) {
    this.userDataService.signingOut = true;
    const session$: Observable<unknown> = this.userDataService.token
      ? this.http.delete(
          this.userDataService.userData?.isSysAdmin
            ? URLS.ADMIN_SESSION
            : URLS.USER_SESSION
        )
      : of(null);
    session$
      .pipe(
        // A session that has ended already needs no ending.
        catchError(err => {
          const { status } = normalizeError(err);
          return status >= 400 && status < 500 ? of(null) : EMPTY;
        }),
        finalize(() => (this.userDataService.signingOut = false))
      )
      .subscribe(() => {
        sessionStorage.clear();
        this.userDataService.clearToken();
        this.router.navigate(redirectTo);
      });
  }
}
