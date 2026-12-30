import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { stopIn, whoStopped } from 'src/app/adf-apps/key-control/key-state';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { LoggedChange } from 'src/app/shared/calls/calls.types';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';

/** More than these are counted, not named. */
const MOST = 5;
const CHANGES_READ = 50;

export interface StoppedKey {
  id: number;
  name: string;
  /** Null when nobody wrote down who stopped it. */
  by: { key: string; name?: string; at: Date; note: string } | null;
}

export interface StoppedKeys {
  keys: StoppedKey[];
  more: number;
}

/**
 * The change that stopped a key, out of its changes, newest first. `settled`
 * when it was replaced since, or made without ever being on. Null when the
 * changes do not say.
 */
export function stopStill(
  changes: LoggedChange[]
): LoggedChange | 'settled' | null {
  for (const change of changes) {
    const has = (field: string) =>
      change.changes.some(entry => entry.field === field);
    if (change.action === 'created') return 'settled';
    if (has('is_active')) return stopIn([change]);
    if (has('api_key')) return 'settled';
  }
  return null;
}

/** Keys that somebody stopped and has not dealt with since. */
@Injectable({ providedIn: 'root' })
export class DfStoppedKeysService {
  private callers = inject(DfCallersService);
  private log = inject(DfCallsService);
  private user = inject(DfUserDataService);

  read(): Observable<StoppedKeys> {
    return this.callers.all().pipe(
      switchMap(callers => {
        const off = callers.filter(({ active }) => !active);
        if (!off.length) return of([]);
        return forkJoin(
          off.map(({ keyId, name }) =>
            this.log
              .changes({ type: 'key', recordId: keyId, limit: CHANGES_READ })
              .pipe(
                catchError(() => of(null)),
                map((page): StoppedKey | null => {
                  const stop = page && stopStill(page.rows);
                  if (stop === 'settled') return null;
                  return {
                    id: keyId,
                    name,
                    by: stop && storyOf(stop, this.user.userData?.id),
                  };
                })
              )
          )
        );
      }),
      map(found => {
        const keys = found
          .filter((key): key is StoppedKey => !!key)
          .sort(
            (a, b) => (b.by?.at.getTime() ?? 0) - (a.by?.at.getTime() ?? 0)
          );
        return {
          keys: keys.slice(0, MOST),
          more: Math.max(0, keys.length - MOST),
        };
      }),
      catchError(() => of({ keys: [], more: 0 }))
    );
  }
}

function storyOf(change: LoggedChange, me?: number): StoppedKey['by'] {
  const { key, params } = whoStopped(change, me);
  return {
    key,
    name: params?.['name'] as string | undefined,
    at: change.at,
    note: change.note ?? '',
  };
}
