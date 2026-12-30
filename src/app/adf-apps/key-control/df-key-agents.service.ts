import { Injectable, Injector, inject } from '@angular/core';
import {
  Observable,
  catchError,
  forkJoin,
  from,
  map,
  of,
  switchMap,
  take,
} from 'rxjs';
import type { AiAgent } from 'src/app/shared/access/ai-agents';
import { DfAiAgentsService } from 'src/app/shared/access/df-ai-agents.service';
import { DfLastStopService } from 'src/app/shared/calls/df-last-stop.service';

/** An AI agent that is stopped, seen from a key it lets in. */
export interface StoppedAgent {
  id: number;
  name: string;
  /** Its name in addresses. */
  server: string;
  path: string;
  /** One press stopped it and the key, so one press starts both. */
  together: boolean;
}

/** The stopped agents behind a key, and starting them again. */
@Injectable({ providedIn: 'root' })
export class DfKeyAgentsService {
  private injector = inject(Injector);
  private agents = inject(DfAiAgentsService);
  private lastStop = inject(DfLastStopService);

  stopped(keyId: number): Observable<StoppedAgent[]> {
    return this.agents.all().pipe(
      take(1),
      switchMap(agents => {
        const down = (agents ?? []).filter(
          ({ kind, active, keyIds }) =>
            kind === 'server' && !active && keyIds.includes(keyId)
        );
        return down.length
          ? forkJoin(down.map(agent => this.withStop(agent, keyId)))
          : of([]);
      }),
      catchError(() => of([]))
    );
  }

  /** The names of those that run and come in with the key: they get nothing
   *  either while it is stopped. */
  running(keyId: number): Observable<string[]> {
    return this.agents.all().pipe(
      take(1),
      map(agents =>
        (agents ?? [])
          .filter(
            ({ kind, active, keyIds }) =>
              kind === 'server' && active && keyIds.includes(keyId)
          )
          .map(({ name }) => name)
      ),
      catchError(() => of([]))
    );
  }

  private withStop(
    { recordId, name, server, path }: AiAgent,
    keyId: number
  ): Observable<StoppedAgent> {
    return this.lastStop.keysOf(recordId).pipe(
      map(keys => ({
        id: recordId,
        name,
        server: server ?? name,
        path,
        together: keys.has(keyId),
      }))
    );
  }

  /** Emits those that are still stopped. */
  start(agents: StoppedAgent[]): Observable<StoppedAgent[]> {
    if (!agents.length) return of([]);
    return from(import('src/app/adf-mcp/mcp-agent-api.service')).pipe(
      switchMap(({ McpAgentApiService }) => {
        const api = this.injector.get(McpAgentApiService);
        return forkJoin(
          agents.map(agent =>
            api.setActive(agent.id, agent.server, true).pipe(
              map(() => null),
              catchError(() => of(agent))
            )
          )
        );
      }),
      map(left => left.filter((agent): agent is StoppedAgent => !!agent)),
      catchError(() => of(agents))
    );
  }
}
