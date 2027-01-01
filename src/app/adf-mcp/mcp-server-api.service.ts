/**
 * df-mcp-server admin endpoints the editor reads (ported from the
 * feat/mcp-exposure df-mcp-api.service). All calls are silent and resolve
 * to null on failure — the editor falls back to its client-side simulation.
 *
 * `/_internal` responses are NOT camel-cased by the case interceptor (it
 * only rewrites /api), so their shapes stay snake_case.
 */
import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { BASE_URL, URLS } from 'src/app/shared/constants/urls';
import { VERBATIM_KEYS, silent } from 'src/app/shared/utilities/http-contexts';
import {
  McpHealth,
  McpToolSchema,
  ServerCatalog,
  serverCatalogFromToolsList,
} from './mcp-effective';
import {
  McpEditorStore,
  McpPreviewIdentity,
  McpServiceType,
} from './mcp-store';

/** A tool the way an agent gets it. */
export interface McpToolDetails {
  name: string;
  description: string;
  /** These three only from servers that send them. */
  inputSchema?: McpToolSchema;
  bytes?: number;
  tokens?: number;
}

/** What a client is told when it connects, in its parts. */
export interface ServerInstructions {
  /** From the settings of the server. */
  facts: string;
  /** The sentence about instructions inside data, sent or not. */
  notice: string;
  own: string;
  /** DreamFactory's text, sent or not. */
  guide: string;
  /** All of it, as a client gets it. */
  sent: string;
}

/** What the semantic catalog holds for some APIs. */
export interface ApprovedMeanings {
  total: number;
  /** Whether a new server for them passes it on, unless told otherwise. */
  preset: boolean;
}

@Injectable({ providedIn: 'root' })
export class McpServerApiService {
  constructor(private http: HttpClient) {}

  health(): Observable<McpHealth | null> {
    return this.http
      .get<McpHealth>('/_internal/ai/mcp-health', { context: silent() })
      .pipe(catchError(() => of(null)));
  }

  /** What the server says about each tool, with the changes on screen. Empty
   *  where it does not say. */
  toolDetails(store: McpEditorStore): Observable<McpToolDetails[]> {
    return this.http
      .get<{
        tools?: McpToolDetails[];
        facade_tools?: McpToolDetails[];
      }>('/_internal/ai/mcp-catalog', {
        params: { ...asOnScreen(store), details: 'true' },
        context: silent(),
      })
      .pipe(
        map(res => [...(res?.tools ?? []), ...(res?.facade_tools ?? [])]),
        catchError(() => of([]))
      );
  }

  /** The size of the list with the changes on screen, as it is after Save.
   *  Null where the server does not say. */
  draftCatalog(store: McpEditorStore): Observable<ServerCatalog | null> {
    return this.http
      .get<{
        count?: number;
        bytes?: number;
        lazy?: string;
      }>('/_internal/ai/mcp-catalog', {
        params: asOnScreen(store),
        context: silent(),
      })
      .pipe(
        map(({ count, bytes, lazy }) =>
          count !== undefined && bytes !== undefined && lazy === 'direct'
            ? { count, bytes, lazy: false }
            : null
        ),
        catchError(() => of(null))
      );
  }

  /** What a client is told when it connects, with the changes on screen. Null
   *  where the server does not say. */
  instructions(store: McpEditorStore): Observable<ServerInstructions | null> {
    return this.http
      .post<{
        instructions?: ServerInstructions;
      }>('/_internal/ai/mcp-catalog', instructionsAsked(store), {
        context: silent(),
      })
      .pipe(
        map(res => res?.instructions ?? null),
        catchError(() => of(null))
      );
  }

  /** Whether a System API server can be set to prepare changes only. */
  knowsDraftsOnly(): Observable<boolean> {
    return this.knows('system_mcp', 'drafts_only');
  }

  /** Whether servers of this type have a setting, by its name in the API. */
  knows(type: McpServiceType, setting: string): Observable<boolean> {
    return this.http
      .get<{
        configSchema?: Array<{ name: string }>;
      }>(`${URLS.SERVICE_TYPE}/${type}`, { context: silent() })
      .pipe(
        map(found => !!found?.configSchema?.some(f => f.name === setting)),
        catchError(() => of(false))
      );
  }

  /** Null from a server that does not count them. */
  approvedMeanings(apis: string[]): Observable<ApprovedMeanings | null> {
    return this.http
      .get<{
        approved_meanings?: {
          total: number;
          new_servers?: { semantic_catalog?: boolean };
        };
      }>('/_internal/ai/mcp-catalog', {
        params: { exposed_services: apis.join(','), administrator: 'true' },
        context: silent(),
      })
      .pipe(
        map(({ approved_meanings: found }) =>
          found
            ? {
                total: found.total,
                preset: !!found.new_servers?.semantic_catalog,
              }
            : null
        ),
        catchError(() => of(null))
      );
  }

  /**
   * The saved server's catalog as the admin (its own tools/list over
   * JSON-RPC — mcp-catalog has no admin view) or as a role / app key
   * (mcp-catalog, data-plane `mcp` services only).
   */
  catalog(
    serviceName: string,
    identity: McpPreviewIdentity
  ): Observable<ServerCatalog | null> {
    if (identity.roleId == null && identity.appId == null) {
      return this.http
        .post<any>(
          `${BASE_URL}/${serviceName}/rpc`,
          { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
          // The names of the arguments are the server's own.
          { context: silent().set(VERBATIM_KEYS, true) }
        )
        .pipe(
          map(res => serverCatalogFromToolsList(res?.result?.tools ?? [])),
          catchError(() => of(null))
        );
    }
    const params: Record<string, string> = { service: serviceName };
    if (identity.appId != null) params['app_id'] = String(identity.appId);
    else params['role_id'] = String(identity.roleId);
    return this.http
      .get<any>('/_internal/ai/mcp-catalog', { params, context: silent() })
      .pipe(
        map(res =>
          typeof res?.count === 'number' && typeof res?.bytes === 'number'
            ? { count: res.count, bytes: res.bytes, lazy: res.lazy === 'lazy' }
            : null
        ),
        catchError(() => of(null))
      );
  }
}

const flag = (on: boolean) => (on ? 'true' : 'false');

/** What decides the list of tools, as it stands on screen. */
function toolSettings({
  cfg,
  isSystemMcp,
  draftsOnly,
}: McpEditorStore): Record<string, string> {
  const disabled_tools = [...cfg.disabledTools].join(',');
  if (isSystemMcp) {
    return {
      disabled_tools,
      ...(draftsOnly === null ? {} : { drafts_only: flag(draftsOnly) }),
    };
  }
  return {
    exposed_services: cfg.exposedServices.join(','),
    allow_writes: flag(cfg.allowWrites),
    disabled_tools,
    semantic_catalog: flag(cfg.semanticCatalog),
    semantic_tools: flag(cfg.semanticTools),
    compact_results: flag(cfg.compactResults),
    ...(cfg.toolStyle ? { tool_style: cfg.toolStyle } : {}),
  };
}

function asOnScreen(store: McpEditorStore): Record<string, string> {
  const service = store.service.name;
  if (store.isSystemMcp) return { service, ...toolSettings(store) };
  return {
    administrator: 'true',
    ...(store.dirty() ? toolSettings(store) : { service }),
  };
}

/** Two of these are equal when the answer is. */
export function instructionsAsked(
  store: McpEditorStore
): Record<string, string> {
  const { service, cfg, instructions } = store;
  return {
    service: service.name,
    only: 'instructions',
    ...toolSettings(store),
    ...(store.isSystemMcp ? {} : { lazy_mode: cfg.lazyMode }),
    ...(instructions && {
      instructions: instructions.own,
      standard_instructions: flag(instructions.standard),
      data_notice: flag(instructions.notice),
    }),
  };
}
