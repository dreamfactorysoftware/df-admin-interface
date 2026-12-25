import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import {
  Observable,
  catchError,
  filter,
  map,
  of,
  switchMap,
  tap,
  timeout,
} from 'rxjs';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { API_KEY_HEADER } from 'src/app/shared/constants/http-headers';
import { APP_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { environment } from '../../../../environments/environment';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { noteOwnCall } from 'src/app/shared/live/own-calls';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';
import {
  DfStopKeyDialogComponent,
  StopKeyData,
} from './df-stop-key-dialog.component';

/** Answers any key that is let in. */
const ANY_CALL = 'api_docs';
/** The question comes up at once; the calls it names may not take long. */
const FACTS_MS = 1500;

/** Stops and starts keys, and checks what a key gets. */
@Injectable({ providedIn: 'root' })
export class DfKeyControlService {
  private apps = inject(APP_SERVICE_TOKEN);
  private callers = inject(DfCallersService);
  private dialog = inject(MatDialog);

  /** Asks first. Emits once the server has stopped the key, and nothing when
   *  the answer was no. */
  stop(key: { id: number; name: string; apiKey: string }): Observable<void> {
    const restoreFocus = dialogOpener();
    return this.callers.all().pipe(
      map(callers => callers.find(({ keyId }) => keyId === key.id)),
      timeout({ first: FACTS_MS, with: () => of(undefined) }),
      catchError(() => of(undefined)),
      switchMap(caller =>
        this.dialog
          .open<DfStopKeyDialogComponent, StopKeyData, true>(
            DfStopKeyDialogComponent,
            {
              data: {
                name: key.name,
                caller,
                ownKey: key.apiKey === environment.dfAdminApiKey,
              },
              width: '440px',
              restoreFocus,
            }
          )
          .afterClosed()
      ),
      filter(Boolean),
      switchMap(() => this.set(key.id, false))
    );
  }

  start(key: { id: number }): Observable<void> {
    return this.set(key.id, true);
  }

  private set(id: number, active: boolean): Observable<void> {
    return this.apps
      .patch(
        id,
        { isActive: active },
        { snackbarSuccess: active ? 'apps.stop.started' : 'apps.stop.stopped' }
      )
      .pipe(
        // Whoever asks next must not see the state from before.
        tap(() => this.callers.all(true).subscribe({ error: () => undefined })),
        map(() => undefined)
      );
  }

  /** One call with the key alone, as an app makes it: the HTTP status, or null
   *  when no answer came. */
  async call(
    key: { id: number; apiKey: string },
    path: string | null
  ): Promise<number | null> {
    try {
      // Not through HttpClient, which would add the session of this person.
      const { status } = await fetch(`${BASE_URL}/${path ?? ANY_CALL}`, {
        headers: { [API_KEY_HEADER]: key.apiKey },
        credentials: 'omit',
        cache: 'no-store',
      });
      noteOwnCall(key.id, status);
      return status;
    } catch {
      return null;
    }
  }
}
