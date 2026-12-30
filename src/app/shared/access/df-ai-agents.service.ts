import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import { BASE_URL, URLS } from '../constants/urls';
import { DfUserDataService } from '../services/df-user-data.service';
import { silent } from '../utilities/http-contexts';
import { Kept } from '../state/kept';
import { reaches } from './access-rule';
import type { Caller } from './access.types';
import {
  AiAgent,
  ServerConfig,
  aiAgents,
  offeredBy,
  opensFor,
} from './ai-agents';
import { DfCallersService } from './df-callers.service';

export const AGENT_RECORDS_URL = `${BASE_URL}/agents/agents`;
const KEEP_MS = 30_000;

/** An MCP server, as every page that names it has it. */
export interface McpServer {
  id: number;
  name: string;
  label?: string | null;
  isActive?: boolean;
  config?: ServerConfig;
}
interface RecordRow {
  id: number;
  name: string;
  roleId: number | null;
  isActive?: boolean;
}

/** Every AI agent of this instance. */
@Injectable({ providedIn: 'root' })
export class DfAiAgentsService {
  private http = inject(HttpClient);
  private callers = inject(DfCallersService);
  private kept = new Kept(() => this.read(), KEEP_MS, 'agents');
  private keptServers = new Kept(() => this.readServers(), KEEP_MS, 'servers');

  /** Again after every change made in this window. */
  readonly live$: Observable<AiAgent[] | null> = this.kept.live$;
  readonly servers$: Observable<McpServer[] | null> = this.keptServers.live$;

  constructor() {
    inject(DfUserDataService).userData$.subscribe(() => {
      this.kept.forget();
      this.keptServers.forget();
    });
  }

  /** Null when the servers or the keys could not be read. */
  all(): Observable<AiAgent[] | null> {
    return this.kept.get();
  }

  private readServers(): Observable<McpServer[]> {
    return this.http
      .get<{ resource?: McpServer[] }>(URLS.SYSTEM_SERVICE, {
        params: { filter: 'type=mcp', limit: 0 },
        context: silent(),
      })
      .pipe(map(res => res.resource ?? []));
  }

  private read(): Observable<AiAgent[] | null> {
    return forkJoin([
      this.keptServers.get(),
      this.callers.all(),
      // Not there without that package.
      this.http
        .get<{ resource?: RecordRow[] }>(AGENT_RECORDS_URL, {
          params: { fields: 'id,name,role_id,is_active' },
          context: silent(),
        })
        .pipe(
          map(res => res.resource ?? []),
          catchError(() => of([] as RecordRow[]))
        ),
    ]).pipe(
      map(([servers, callers, records]) =>
        aiAgents(
          servers.map(({ id, name, label, isActive, config }) => ({
            id,
            name,
            label,
            active: isActive !== false,
            exposed: offeredBy(config),
          })),
          callers.map(caller => ({
            id: caller.keyId,
            name: caller.name,
            description: caller.description,
            roleId: caller.roleId,
            active: caller.active,
            createdAt: caller.createdAt,
            servers: servers
              .filter(server => letsIn(server, caller))
              .map(({ id }) => id),
          })),
          records.map(({ id, name, roleId, isActive }) => ({
            id,
            name,
            roleId,
            active: isActive !== false,
          }))
        )
      ),
      catchError(() => of(null))
    );
  }
}

const letsIn = ({ name, config }: McpServer, { rows }: Caller): boolean =>
  [name, ...opensFor(config)].some(service => reaches(rows, service));
