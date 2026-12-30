import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, switchMap } from 'rxjs';
import { stopIn } from '../../adf-apps/key-control/key-state';
import type { AiAgent } from '../access/ai-agents';
import { DfUserDataService } from '../services/df-user-data.service';
import type { LoggedChange, Page } from './calls.types';
import { DfCallsService } from './df-calls.service';
import { inText } from './when';

/** Whoever stops a server is asked for its keys right after. */
const TOGETHER_MS = 30_000;

const switches = (page: Page<LoggedChange> | null) =>
  (page?.rows ?? []).filter(({ changes }) =>
    changes.some(({ field }) => field === 'is_active')
  );

/** Who stopped an agent, when, and which keys went with it: for every place
 *  that says so. */
@Injectable({ providedIn: 'root' })
export class DfLastStopService {
  private calls = inject(DfCallsService);
  private user = inject(DfUserDataService);

  /** "today 17:10 by you, with 1 key"; empty when nobody knows. */
  words({ kind, recordId }: Pick<AiAgent, 'kind' | 'recordId'>) {
    if (kind === 'record') return of('');
    return this.of(kind === 'server' ? 'mcp' : 'key', recordId).pipe(
      switchMap(stop =>
        stop
          ? (kind === 'server'
              ? this.keysWith(stop)
              : of(new Set<number>())
            ).pipe(map(keys => this.say(stop, keys.size)))
          : of('')
      )
    );
  }

  /** Keys whose last stop was in the moment the server was stopped. */
  keysOf(serverId: number): Observable<Set<number>> {
    return this.of('mcp', serverId).pipe(
      switchMap(stop => (stop ? this.keysWith(stop) : of(new Set<number>())))
    );
  }

  /** Null when it runs, and when nobody knows. */
  private of(
    type: 'mcp' | 'key',
    recordId: number
  ): Observable<LoggedChange | null> {
    return this.calls.changes({ type, recordId, limit: 50 }).pipe(
      map(page => stopIn(page?.rows ?? [])),
      catchError(() => of(null))
    );
  }

  private keysWith(stop: LoggedChange): Observable<Set<number>> {
    const near = ({ at, actorId }: LoggedChange) =>
      actorId === stop.actorId &&
      Math.abs(at.getTime() - stop.at.getTime()) <= TOGETHER_MS;
    return this.calls
      .changes({
        type: 'key',
        since: new Date(stop.at.getTime() - TOGETHER_MS),
        limit: 200,
      })
      .pipe(
        map(page => {
          // Newest first: only the last switch of a key counts.
          const last = new Map<number, LoggedChange>();
          for (const change of switches(page)) {
            const id = Number(change.recordId);
            if (!last.has(id)) last.set(id, change);
          }
          return new Set(
            [...last]
              .filter(([, change]) => near(change) && stopIn([change]))
              .map(([id]) => id)
          );
        }),
        catchError(() => of(new Set<number>()))
      );
  }

  private say({ at, actor, actorId }: LoggedChange, keys: number): string {
    const by =
      actorId !== null && actorId === this.user.userData?.id ? 'you' : actor;
    return [
      `${inText(at)}${by ? ` by ${by}` : ''}`,
      ...(keys ? [`with ${keys} ${keys === 1 ? 'key' : 'keys'}`] : []),
    ].join(', ');
  }
}
