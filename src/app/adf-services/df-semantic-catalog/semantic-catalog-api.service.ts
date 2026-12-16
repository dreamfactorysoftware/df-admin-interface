import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { parseMcpConfig } from 'src/app/adf-mcp/mcp-effective';
import { silent, toastOff } from 'src/app/shared/utilities/http-contexts';
import {
  AiConnectionRow,
  SemanticDefinition,
  SemanticDraftReport,
  SemanticDraftRequest,
  SemanticEntry,
  SemanticExportDoc,
  SemanticImportReport,
  SemanticKind,
  SemanticPreviewBlock,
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
}

/** A schema object as _schema lists it; the API name is the alias when set. */
interface SchemaName {
  name: string;
  alias?: string | null;
}

const apiName = (o: SchemaName) => o.alias || o.name;

/**
 * /api/v2/system/semantic (df-semantic) plus the service's own _schema for
 * the table and column pickers (the same endpoints the Schema screens'
 * resolvers read). Catalog calls are toast-off: every failure is shown
 * inline next to what caused it, using the server's 400 message.
 */
@Injectable({ providedIn: 'root' })
export class SemanticCatalogApiService {
  private readonly base = `${BASE_URL}/system/semantic`;

  /** Database names of aliased tables, per service: _schema/{table} needs them. */
  private tableNames: Record<string, Map<string, string>> = {};

  constructor(private http: HttpClient) {}

  private svc(service: string) {
    return `${this.base}/${encodeURIComponent(service)}`;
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
   * Whether an active MCP service that exposes this database has the semantic
   * catalog switched on (off by default); null when that is unknown. No
   * `fields`: the list only fills `config` when every field is asked for.
   */
  servedOverMcp(service: string): Observable<boolean | null> {
    return this.http
      .get<{
        resource: Array<{
          isActive?: boolean;
          config?: Record<string, unknown> | null;
        }>;
      }>(`${BASE_URL}/system/service`, {
        params: { filter: 'type=mcp' },
        context: silent(),
      })
      .pipe(
        map(res =>
          (res?.resource ?? []).some(s => {
            const cfg = parseMcpConfig(s.config);
            const names = cfg.exposedServices.map(n => n.toLowerCase());
            // An empty list with scoping turned off serves every database.
            const unscoped =
              !names.length &&
              (cfg.rest['scopeTools'] ?? cfg.rest['scope_tools']) === false;
            return (
              s.isActive !== false &&
              cfg.semanticCatalog &&
              (unscoped || names.includes(service.toLowerCase()))
            );
          })
        ),
        catchError(() => of(null))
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
        field?: SchemaName[];
        related?: SchemaName[];
      }>(
        `${BASE_URL}/${encodeURIComponent(service)}/_schema/${encodeURIComponent(dbName)}`,
        { context: silent() }
      )
      .pipe(
        map(res => ({
          fields: (res?.field ?? []).map(apiName),
          related: (res?.related ?? []).map(apiName),
        })),
        catchError(() => of(null))
      );
  }
}
