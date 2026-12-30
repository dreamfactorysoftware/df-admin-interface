import { Injectable, inject } from '@angular/core';
import { Observable, distinctUntilChanged, map } from 'rxjs';
import type { AiAgent } from '../access/ai-agents';
import type { Caller } from '../access/access.types';
import { DfAiAgentsService, McpServer } from '../access/df-ai-agents.service';
import { DfCallersService } from '../access/df-callers.service';
import { DfRealValuesService } from '../access/df-real-values.service';
import type { RealValues } from '../access/real-values';

/**
 * What keys, servers, agents and masking are like right now, for every page and
 * header that says something about one of them. Each list is read once, and
 * again after every change made in this window, also in a dialog on top of the
 * page. Null: it could not be read. For what is not a list here, `changesOf()`
 * tells when to read again.
 */
@Injectable({ providedIn: 'root' })
export class DfStateService {
  /** With their role, their limits and what they did. */
  readonly keys$: Observable<Caller[] | null> = inject(DfCallersService).live$;
  private agents = inject(DfAiAgentsService);
  readonly agents$: Observable<AiAgent[] | null> = this.agents.live$;
  readonly servers$: Observable<McpServer[] | null> = this.agents.servers$;
  readonly values$: Observable<RealValues | null> =
    inject(DfRealValuesService).live$;

  /** Null also when there is no such key. */
  key(id: number): Observable<Caller | null> {
    return this.keys$.pipe(
      map(keys => keys?.find(({ keyId }) => keyId === id) ?? null)
    );
  }

  server(id: number): Observable<McpServer | null> {
    return this.servers$.pipe(
      map(servers => servers?.find(server => server.id === id) ?? null)
    );
  }

  /** Whether a server takes calls; null while that is not known. */
  serverOn(id: number): Observable<boolean | null> {
    return this.server(id).pipe(
      map(server => server && server.isActive !== false),
      distinctUntilChanged()
    );
  }
}
