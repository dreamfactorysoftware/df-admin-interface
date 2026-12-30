import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import {
  BehaviorSubject,
  Observable,
  catchError,
  of,
  retry,
  tap,
  throwError,
} from 'rxjs';
import { URLS } from '../constants/urls';
import {
  SESSION_TOKEN_HEADER,
  SHOW_LOADING_HEADER,
} from '../constants/http-headers';
import { normalizeError } from '../utilities/app-error';
import { silent } from '../utilities/http-contexts';
import { trialLockFromError } from '../utilities/trial';
import { Environment, System } from 'src/app/shared/types/system';

@Injectable({
  providedIn: 'root',
})
export class DfSystemConfigDataService {
  private environmentSubject = new BehaviorSubject<Environment>({
    authentication: {
      allowOpenRegistration: false,
      openRegEmailServiceId: 0,
      allowForeverSessions: false,
      loginAttribute: 'email',
      adldap: [],
      oauth: [],
      saml: [],
    },
    server: {
      host: '',
      machine: '',
      release: '',
      serverOs: '',
      version: '',
    },
  });
  environment$: Observable<Environment> =
    this.environmentSubject.asObservable();

  private systemSubject = new BehaviorSubject<System>({ resource: [] });
  system$: Observable<System> = this.systemSubject.asObservable();

  constructor(private http: HttpClient) {}

  get environment(): Environment {
    return this.environmentSubject.value;
  }

  private set environment(data: Environment) {
    this.environmentSubject.next(data);
  }

  get system(): System {
    return this.systemSubject.value;
  }

  private set system(data: System) {
    this.systemSubject.next(data);
  }

  fetchEnvironmentData(context?: HttpContext) {
    return this.http
      .get<Environment>(URLS.ENVIRONMENT, {
        headers: SHOW_LOADING_HEADER,
        context,
      })
      .pipe(
        tap(environment => (this.environment = environment)),
        // One retry for transient failures, but a locked trial (402/403 with
        // context.reason) is deterministic: retrying only repeats the lock.
        retry({
          count: 1,
          delay: err =>
            trialLockFromError(err) ? throwError(() => err) : of(0),
        }),
        catchError(err => throwError(() => normalizeError(err)))
      );
  }

  // showLoading false: a background lookup that must not flash the spinner.
  // sessionToken: for a caller that runs while a session is being set, before
  // its token is in the cookie the interceptor reads (the role lookup in
  // DfUserDataService passes it for the same reason).
  fetchSystemData(showLoading = true, sessionToken?: string) {
    return this.http
      .get<System>(URLS.SYSTEM, {
        headers: {
          ...(showLoading ? SHOW_LOADING_HEADER : {}),
          ...(sessionToken ? { [SESSION_TOKEN_HEADER]: sessionToken } : {}),
        },
        // Deliberate graceful degradation: consumers handle missing system
        // data; same silence semantics the legacy header used to carry.
        context: silent(),
      })
      .pipe(
        tap(system => {
          this.system = system;
        })
      );
  }
}
