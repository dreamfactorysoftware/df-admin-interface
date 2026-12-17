import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  distinctUntilChanged,
  filter,
  map,
  of,
  race,
  shareReplay,
  startWith,
  switchMap,
  take,
  timer,
} from 'rxjs';
import { SESSION_TOKEN_HEADER } from 'src/app/shared/constants/http-headers';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { Environment } from 'src/app/shared/types/system';
import { silent } from 'src/app/shared/utilities/http-contexts';

/**
 * Whether the signed-in user can open the semantic catalog on this server.
 * - checking: not known yet (or signed out). Entry points stay hidden.
 * - available: system/semantic answered this user.
 * - unsupported: df-semantic is not installed.
 * - forbidden: it is installed and refuses this user.
 * - unknown: the check failed for another reason (network, 5xx).
 */
export type SemanticAvailability =
  | 'checking'
  | 'available'
  | 'unsupported'
  | 'forbidden'
  | 'unknown';

export const SEMANTIC_PROBE_URL = `${BASE_URL}/system/semantic`;

const DF_SEMANTIC_PACKAGE = 'dreamfactory/df-semantic';
/** How long to wait for the environment payload before probing anyway. */
const ENVIRONMENT_WAIT_MS = 4000;

@Injectable({ providedIn: 'root' })
export class SemanticAvailabilityService {
  private http = inject(HttpClient);
  private userData = inject(DfUserDataService);
  private systemConfig = inject(DfSystemConfigDataService);

  /**
   * One check per signed-in user, shared by every consumer and replayed to
   * late subscribers. Every user is asked for, not only sysadmins: a role can
   * be given system/semantic.
   */
  readonly state$: Observable<SemanticAvailability> =
    this.userData.userData$.pipe(
      distinctUntilChanged((a, b) => a?.id === b?.id),
      switchMap(
        (user): Observable<SemanticAvailability> =>
          user
            ? this.check(user.sessionToken).pipe(
                startWith<SemanticAvailability>('checking')
              )
            : of('checking')
      ),
      distinctUntilChanged(),
      shareReplay({ bufferSize: 1, refCount: false })
    );

  readonly available$: Observable<boolean> = this.state$.pipe(
    map(state => state === 'available'),
    distinctUntilChanged()
  );

  /**
   * `token` goes on the request by hand: at login the user is published before
   * the session cookie is written, so the token interceptor has nothing to
   * attach yet (DfUserDataService does the same for its role lookup).
   */
  private check(token?: string): Observable<SemanticAvailability> {
    return this.environmentWhenLoaded().pipe(
      switchMap((environment): Observable<SemanticAvailability> => {
        // Only sysadmins are told the packages; without the list, ask.
        const packages = environment.platform?.packages;
        if (
          packages?.length &&
          !packages.some(pkg => pkg.name === DF_SEMANTIC_PACKAGE)
        ) {
          return of('unsupported');
        }
        return this.http
          .get<{ resource?: unknown }>(SEMANTIC_PROBE_URL, {
            context: silent(),
            headers: token ? { [SESSION_TOKEN_HEADER]: token } : {},
          })
          .pipe(
            map(
              (response): SemanticAvailability =>
                Array.isArray(response?.resource) ? 'available' : 'unknown'
            ),
            catchError(err => of(availabilityFromStatus(err?.status)))
          );
      })
    );
  }

  /** The environment with its platform block, or whatever is there after a
   *  short wait, so a failed environment load cannot hang the check. */
  private environmentWhenLoaded(): Observable<Environment> {
    return race(
      this.systemConfig.environment$.pipe(
        filter(environment => !!environment.platform),
        take(1)
      ),
      timer(ENVIRONMENT_WAIT_MS).pipe(map(() => this.systemConfig.environment))
    );
  }
}

function availabilityFromStatus(status?: number): SemanticAvailability {
  if (status === 404) return 'unsupported';
  return status === 401 || status === 403 ? 'forbidden' : 'unknown';
}
