import { DF_DIALOG } from '../constants/dialog';
import { DOCUMENT, Location } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Router } from '@angular/router';
import {
  EMPTY,
  Observable,
  catchError,
  defer,
  finalize,
  from,
  map,
  of,
  shareReplay,
  switchMap,
  tap,
} from 'rxjs';
import type { DfSessionDialogComponent } from '../components/df-session-dialog/df-session-dialog.component';
import { URLS } from '../constants/urls';
import { ROUTES } from '../types/routes';
import { UserSession } from '../types/user';
import { isKeyLink } from '../utilities/key-link-page';
import { silent } from '../utilities/http-contexts';
import { DfUserDataService } from './df-user-data.service';

/** The user id inside a session token, when it can be read. */
export function sessionUserId(token: string): number | undefined {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)).user_id;
  } catch {
    return undefined;
  }
}

/**
 * Keeps the open page when its session ends: asks the same person for the
 * password on top of it, and gives every waiting request the new token.
 */
@Injectable({ providedIn: 'root' })
export class DfSessionService {
  private userData = inject(DfUserDataService);
  private http = inject(HttpClient);
  private dialog = inject(MatDialog);
  private router = inject(Router);
  private location = inject(Location);
  private window = inject(DOCUMENT).defaultView;
  private asking?: Observable<string | null>;
  private ref?: MatDialogRef<DfSessionDialogComponent, string>;

  /** A page is open for someone who has not chosen to leave it. The one that
   *  shows a key needs no session. */
  get active(): boolean {
    return (
      !isKeyLink(this.router.url) &&
      !!this.userData.userData &&
      !this.userData.signingOut &&
      !this.router.url.startsWith(`/${ROUTES.AUTH}`)
    );
  }

  /** The session is shared by all tabs, so look again when this one is used. */
  start(): void {
    this.window?.addEventListener('focus', () => this.check());
  }

  check(): void {
    const user = this.userData.userData;
    if (!user || !this.active) return;
    const token = this.userData.token;
    if (!token) {
      this.renew(null).subscribe();
    } else if (this.isSomeoneElse(token, user)) {
      this.startOver();
    } else {
      this.ref?.close(token);
    }
  }

  /**
   * A token to repeat a request with, or null when the person went to the
   * login page. `sent` is the token of the refused request; `sure` is false
   * when the refusal may come from the API behind it and not be about `sent`.
   */
  renew(sent: string | null, sure = true): Observable<string | null> {
    const user = this.userData.userData;
    const token = this.userData.token;
    if (user && token && token !== sent) {
      if (!this.isSomeoneElse(token, user)) return of(token);
      this.startOver();
      return EMPTY;
    }
    if (sent && token && !sure) {
      return this.http.get(URLS.USER_SESSION, { context: silent() }).pipe(
        map(() => sent),
        catchError(({ status }) =>
          status === 401 || status === 403 ? this.renew(sent) : of(sent)
        )
      );
    }
    this.asking ??= this.ask().pipe(
      finalize(() => (this.asking = this.ref = undefined)),
      shareReplay(1)
    );
    return this.asking;
  }

  /** Loads the app again, on Home, for the person who is logged in now. */
  startOver(): void {
    sessionStorage.clear();
    this.location.replaceState(`/${ROUTES.HOME}`);
    this.reload();
  }

  protected reload(): void {
    this.window?.location.reload();
  }

  private ask(): Observable<string | null> {
    return defer(() => {
      this.userData.dropToken();
      return from(
        import('../components/df-session-dialog/df-session-dialog.component')
      );
    }).pipe(
      switchMap(({ DfSessionDialogComponent }) => {
        this.ref = this.dialog.open(DfSessionDialogComponent, {
          ...DF_DIALOG.small,
          disableClose: true,
          closeOnNavigation: false,
        });
        return this.ref.afterClosed();
      }),
      map(token => token ?? null),
      catchError(() => of(null)),
      tap(token => {
        if (!token) this.toLogin();
      })
    );
  }

  private toLogin(): void {
    const returnUrl = this.router.url;
    this.userData.clearToken();
    void this.router.navigate([ROUTES.AUTH, ROUTES.LOGIN], {
      queryParams: returnUrl !== '/' ? { returnUrl } : undefined,
      state: { sessionEnded: true },
    });
  }

  private isSomeoneElse(token: string, user: UserSession): boolean {
    const id = sessionUserId(token);
    return id !== undefined && id !== user.id;
  }
}
