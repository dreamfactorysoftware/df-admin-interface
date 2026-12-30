import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  switchMap,
  take,
  throwError,
} from 'rxjs';
import {
  maskingNoteFor,
  readMaskingNotice,
} from 'src/app/adf-data-explorer/masking-notice';
import { reaches } from 'src/app/shared/access/access-rule';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { parseMcpConfig } from 'src/app/adf-mcp/mcp-effective';
import {
  VERBATIM_KEYS,
  silent,
  toastOff,
} from 'src/app/shared/utilities/http-contexts';
import {
  AiConnectionRow,
  PlannedTools,
  SemanticDefinition,
  SemanticDraftReport,
  SemanticDraftRequest,
  SemanticEntry,
  SemanticExportDoc,
  SemanticImportReport,
  SemanticKind,
  SemanticMcpServer,
  SemanticOverviewRow,
  SemanticPreviewBlock,
  SemanticRequest,
  SemanticRunResult,
  SemanticRunTarget,
  SemanticSeedReport,
  SemanticValidateResult,
} from './semantic-catalog';

export interface AiConnectionsResult {
  rows: AiConnectionRow[];
  error: 'forbidden' | 'failed' | null;
}

export interface SchemaTableInfo {
  fields: string[];
  related: string[];
  /** DreamFactory type of each column (DbSimpleTypes), where it has one. */
  types?: Record<string, string>;
  /** What the schema says about a column, where it says anything. */
  descriptions?: Record<string, string>;
}

/** A schema object as _schema lists it; the API name is the alias when set. */
interface SchemaName {
  name: string;
  alias?: string | null;
}

const ROLES_ASKED = 5;

const apiName = (o: SchemaName) => o.alias || o.name;

/**
 * /api/v2/system/semantic (df-semantic) plus the service's own _schema for
 * the table and column pickers (the same endpoints the Schema screens'
 * resolvers read). Catalog calls are toast-off: every failure is shown
 * inline next to what caused it, using the server's 400 message.
 */
/** More different values than this are no list of codes. */
const MOST_VALUES = 12;

export interface ColumnValues {
  values: Array<{ value: string; count: number }>;
  more: boolean;
}

@Injectable({ providedIn: 'root' })
export class SemanticCatalogApiService {
  private readonly base = `${BASE_URL}/system/semantic`;

  /** Database names of aliased tables, per service: _schema/{table} needs them. */
  private tableNames: Record<string, Map<string, string>> = {};

  private readonly callers = inject(DfCallersService);

  constructor(private http: HttpClient) {}

  private svc(service: string) {
    return `${this.base}/${encodeURIComponent(service)}`;
  }

  /** Every database the caller may open, with its entry counts (zero included). */
  overview(): Observable<SemanticOverviewRow[]> {
    return this.http
      .get<{ resource: SemanticOverviewRow[] }>(this.base, {
        params: { all: 'true' },
        context: toastOff(),
      })
      .pipe(map(res => res?.resource ?? []));
  }

  list(service: string): Observable<SemanticEntry[]> {
    return this.http
      .get<{ resource: SemanticEntry[] }>(this.svc(service), {
        context: toastOff(),
      })
      .pipe(map(res => res?.resource ?? []));
  }

  create(
    service: string,
    entry: {
      kind: SemanticKind;
      name: string;
      description?: string;
      definition: SemanticDefinition;
    }
  ): Observable<SemanticEntry> {
    return this.http
      .post<{ resource: SemanticEntry[] }>(this.svc(service), entry, {
        context: toastOff(),
      })
      .pipe(map(res => res.resource[0]));
  }

  update(
    service: string,
    id: number,
    patch: {
      name?: string;
      description?: string;
      definition?: SemanticDefinition;
    }
  ): Observable<SemanticEntry> {
    return this.http.patch<SemanticEntry>(`${this.svc(service)}/${id}`, patch, {
      context: toastOff(),
    });
  }

  approve(service: string, id: number): Observable<SemanticEntry> {
    return this.http.post<SemanticEntry>(
      `${this.svc(service)}/${id}/approve`,
      {},
      { context: toastOff() }
    );
  }

  unapprove(service: string, id: number): Observable<SemanticEntry> {
    return this.http.post<SemanticEntry>(
      `${this.svc(service)}/${id}/unapprove`,
      {},
      { context: toastOff() }
    );
  }

  remove(service: string, id: number): Observable<{ id: number }> {
    return this.http.delete<{ id: number }>(`${this.svc(service)}/${id}`, {
      context: toastOff(),
    });
  }

  validate(service: string): Observable<SemanticValidateResult> {
    return this.http.post<SemanticValidateResult>(
      `${this.svc(service)}/_validate`,
      {},
      { context: toastOff() }
    );
  }

  preview(service: string): Observable<SemanticPreviewBlock | null> {
    return this.http
      .get<{
        semantics: SemanticPreviewBlock | null;
      }>(`${this.svc(service)}/_preview`, { context: toastOff() })
      .pipe(map(res => res?.semantics ?? null));
  }

  /** Draft terms from descriptions, labels and database comments (_seed). */
  seed(service: string): Observable<SemanticSeedReport> {
    return this.http.post<SemanticSeedReport>(
      `${this.svc(service)}/_seed`,
      {},
      { context: toastOff() }
    );
  }

  /** What seed() would add right now, without adding it. */
  seedDryRun(service: string): Observable<SemanticSeedReport> {
    return this.http.post<SemanticSeedReport>(
      `${this.svc(service)}/_seed`,
      {},
      { params: { dry_run: 'true' }, context: toastOff() }
    );
  }

  /** Ask the LLM behind a df-ai AI Connection for entries (_draft). */
  draft(
    service: string,
    body: SemanticDraftRequest
  ): Observable<SemanticDraftReport> {
    return this.http.post<SemanticDraftReport>(
      `${this.svc(service)}/_draft`,
      body,
      { context: toastOff() }
    );
  }

  export(service: string): Observable<SemanticExportDoc> {
    return this.http.get<SemanticExportDoc>(`${this.svc(service)}/_export`, {
      context: toastOff(),
    });
  }

  import(
    service: string,
    doc: SemanticExportDoc,
    approve: boolean
  ): Observable<SemanticImportReport> {
    return this.http.post<SemanticImportReport>(
      `${this.svc(service)}/_import`,
      doc,
      { params: { approve: approve ? 'true' : 'false' }, context: toastOff() }
    );
  }

  /**
   * AI Connection services an admin can draft with. A failure is reported,
   * not turned into "none exist": `forbidden` on 401/403, else `failed`.
   */
  aiConnections(): Observable<AiConnectionsResult> {
    return this.http
      .get<{ resource: AiConnectionRow[] }>(`${BASE_URL}/system/service`, {
        params: { filter: 'type=ai_connection', fields: 'id,name,label' },
        context: silent(),
      })
      .pipe(
        map(res => ({ rows: res?.resource ?? [], error: null })),
        catchError(err =>
          of({
            rows: [],
            error:
              err?.status === 403 || err?.status === 401
                ? ('forbidden' as const)
                : ('failed' as const),
          })
        )
      );
  }

  /**
   * The MCP services and their catalog switch; null when this user cannot list
   * services. No `fields`: the list only fills `config` when every field is
   * asked for.
   */
  mcpServers(): Observable<SemanticMcpServer[] | null> {
    return this.http
      .get<{
        resource: Array<{
          id: number;
          name: string;
          label?: string | null;
          isActive?: boolean;
          config?: Record<string, unknown> | null;
        }>;
      }>(`${BASE_URL}/system/service`, {
        params: { filter: 'type=mcp' },
        context: silent(),
      })
      .pipe(
        map(res =>
          (res?.resource ?? []).map(s => {
            const cfg = parseMcpConfig(s.config);
            const names = cfg.exposedServices.map(n => n.toLowerCase());
            // An empty list with scoping turned off serves every database.
            const unscoped =
              !names.length &&
              (cfg.rest['scopeTools'] ?? cfg.rest['scope_tools']) === false;
            return {
              id: s.id,
              name: s.name,
              label: s.label || s.name,
              isActive: s.isActive !== false,
              semanticCatalog: cfg.semanticCatalog,
              semanticTools: cfg.semanticTools,
              hasLookup: ![...cfg.disabledTools].some(tool =>
                tool.endsWith('get_semantics')
              ),
              exposes: unscoped ? null : names,
            };
          })
        ),
        catchError(() => of(null))
      );
  }

  /**
   * How many tools an agent has on this server now and once these entries are
   * approved. Asked for a few roles that read the database, as one of them may
   * get nothing new. Null where nothing changes, or where the server cannot
   * say it beforehand.
   */
  plannedTools(
    server: SemanticMcpServer,
    service: string,
    ids: number[]
  ): Observable<PlannedTools | null> {
    const ask = (role: number): Observable<PlannedTools | null> =>
      this.http
        .get<{
          count?: number;
          planned?: { count: number; added: unknown[] };
        }>('/_internal/ai/mcp-catalog', {
          params: {
            service: server.name,
            role_id: String(role),
            semantic_catalog: 'true',
            approve: ids.join(','),
          },
          context: silent(),
        })
        .pipe(
          map(({ count, planned }) =>
            planned?.added?.length && typeof count === 'number'
              ? { server: server.label, from: count, to: planned.count }
              : null
          ),
          catchError(() => of(null))
        );
    return this.rolesReading(service).pipe(
      switchMap(some => (some.length ? forkJoin(some.map(ask)) : of([]))),
      map(all => all.find(one => one) ?? null),
      catchError(() => of(null))
    );
  }

  /** A few of the roles whose keys read the database. */
  private rolesReading(service: string): Observable<number[]> {
    return this.callers.all().pipe(
      take(1),
      map(callers => {
        const roles = callers
          .filter(
            ({ active, roleActive, rows }) =>
              active && roleActive && reaches(rows, service)
          )
          .flatMap(({ roleId }) => (roleId === null ? [] : [roleId]));
        return [...new Set(roles)].slice(0, ROLES_ASKED);
      })
    );
  }

  /** The tool that hands the catalog out there. Null where no role reads the
   *  database, or where the catalog is no tool of its own. */
  catalogTool(
    server: SemanticMcpServer,
    service: string
  ): Observable<string | null> {
    return this.rolesReading(service).pipe(
      switchMap(([role]) =>
        role === undefined
          ? of(null)
          : this.http
              .get<{ tools?: Array<{ name: string }> }>(
                '/_internal/ai/mcp-catalog',
                {
                  params: { service: server.name, role_id: String(role) },
                  context: silent(),
                }
              )
              .pipe(
                map(
                  ({ tools }) =>
                    tools?.find(({ name }) => name.endsWith('get_semantics'))
                      ?.name ?? null
                )
              )
      ),
      catchError(() => of(null))
    );
  }

  /** Turn one MCP service's catalog switch; nothing else in its config changes. */
  setSemanticCatalog(serverId: number, on: boolean): Observable<unknown> {
    return this.http.patch(
      `${BASE_URL}/system/service/${serverId}`,
      { config: { semantic_catalog: on } },
      { context: toastOff() }
    );
  }

  /**
   * The different values of a column with their number of rows, the most first.
   * Null when they could not be read; `more` when there are too many to list.
   */
  values(
    service: string,
    table: string,
    field: string
  ): Observable<ColumnValues | null> {
    return this.http
      .get<{ resource?: Array<Record<string, unknown>> }>(
        `${BASE_URL}/${encodeURIComponent(service)}/_table/${encodeURIComponent(table)}`,
        {
          params: {
            fields: `${field},COUNT(${field})`,
            group: field,
            limit: MOST_VALUES + 1,
          },
          // Columns keep the names they have in the database.
          context: silent().set(VERBATIM_KEYS, true),
        }
      )
      .pipe(
        map(res => {
          const rows = res?.resource ?? [];
          return {
            more: rows.length > MOST_VALUES,
            values: rows
              .filter(row => row[field] !== null && row[field] !== undefined)
              .map(row => ({
                value: String(row[field]),
                count: Number(
                  Object.entries(row).find(([name]) => name !== field)?.[1] ?? 0
                ),
              }))
              .sort((a, b) => b.count - a.count),
          };
        }),
        catchError(() => of(null))
      );
  }

  /** Lets roles read what the catalog is sent with, and nothing else. */
  allowSpec(service: string, roleIds: number[]): Observable<unknown> {
    return this.http
      .get<{
        resource?: Array<{ id: number; name: string }>;
      }>(`${BASE_URL}/system/service`, {
        params: { fields: 'id,name', limit: '1000' },
        context: toastOff(),
      })
      .pipe(
        switchMap(res => {
          const id = res?.resource?.find(
            ({ name }) => name.toLowerCase() === service.toLowerCase()
          )?.id;
          if (!id) return throwError(() => new Error(service));
          return forkJoin(
            roleIds.map(role =>
              this.http.patch(
                `${BASE_URL}/system/role/${role}`,
                {
                  role_service_access_by_role_id: [
                    {
                      service_id: id,
                      component: '_spec',
                      verb_mask: 1,
                      requestor_mask: 1,
                      filters: [],
                      filter_op: 'AND',
                    },
                  ],
                },
                { context: toastOff() }
              )
            )
          );
        })
      );
  }

  /** The REST request behind an entry, with its params filled in. */
  request(
    service: string,
    target: SemanticRunTarget,
    params: Record<string, unknown> = {},
    limit?: number
  ): Observable<SemanticRequest> {
    return this.http.post<SemanticRequest>(
      `${this.svc(service)}/_request`,
      { ...target, params, ...(limit ? { limit } : {}) },
      {
        context: toastOff(),
        // It only reads, so a role with read access to the catalog may send it.
        headers: { 'X-HTTP-Method': 'GET' },
      }
    );
  }

  /** Run a built request as the signed-in user. Row keys stay column names. */
  run(req: SemanticRequest): Observable<SemanticRunResult> {
    return this.http
      .get<{
        resource?: Array<Record<string, unknown>>;
        meta?: { count?: number };
      }>(`${BASE_URL}/${req.path}`, {
        params: req.query,
        context: toastOff().set(VERBATIM_KEYS, true),
        observe: 'response',
      })
      .pipe(
        map(({ body, headers }) => ({
          rows: body?.resource ?? [],
          count: body?.meta?.count ?? null,
          masking: maskingNoteFor(readMaskingNotice(headers)),
        }))
      );
  }

  /**
   * Table names for the pickers (the alias when one is set, as the catalog
   * expects), or null when they could not be loaded (the pickers then take
   * typed names).
   */
  tables(service: string): Observable<string[] | null> {
    return this.http
      .get<{
        resource: SchemaName[];
      }>(`${BASE_URL}/${encodeURIComponent(service)}/_schema`, {
        params: { fields: 'name,alias' },
        context: silent(),
      })
      .pipe(
        map(res => {
          const tables = res?.resource ?? [];
          this.tableNames[service] = new Map(
            tables.filter(t => t.alias).map(t => [t.alias as string, t.name])
          );
          return tables.map(apiName).sort();
        }),
        catchError(() => of(null))
      );
  }

  /** A table's column and relationship names; null on failure. */
  table(service: string, table: string): Observable<SchemaTableInfo | null> {
    const dbName = this.tableNames[service]?.get(table) ?? table;
    return this.http
      .get<{
        field?: Array<
          SchemaName & {
            type?: string | null;
            description?: string | null;
            comment?: string | null;
          }
        >;
        related?: SchemaName[];
      }>(
        `${BASE_URL}/${encodeURIComponent(service)}/_schema/${encodeURIComponent(dbName)}`,
        { context: silent() }
      )
      .pipe(
        map(res => {
          const typed = (res?.field ?? []).filter(f => f.type);
          const described = (res?.field ?? []).flatMap(f => {
            const text = f.description?.trim() || f.comment?.trim();
            return text ? [[apiName(f), text]] : [];
          });
          return {
            fields: (res?.field ?? []).map(apiName),
            related: (res?.related ?? []).map(apiName),
            ...(typed.length && {
              types: Object.fromEntries(
                typed.map(f => [apiName(f), f.type as string])
              ),
            }),
            ...(described.length && {
              descriptions: Object.fromEntries(described),
            }),
          };
        }),
        catchError(() => of(null))
      );
  }
}
