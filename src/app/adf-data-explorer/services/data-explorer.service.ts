import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map, shareReplay, switchMap } from 'rxjs/operators';
import { BASE_URL } from '../../shared/constants/urls';
import {
  VERBATIM_KEYS,
  silent,
  toastOff,
} from '../../shared/utilities/http-contexts';
import { MaskingNotice, readMaskingNotice } from '../masking-notice';

// toast-off on every request: the data explorer components render their own
// in-page error states (with Retry), so the interceptor must not also toast.

export interface DatabaseService {
  id: number;
  name: string;
  label: string;
  description: string;
  type: string;
  /** Human name of the service type, e.g. "MySQL" for type "mysql". */
  typeLabel?: string;
  isActive: boolean;
  /** Null for what the installation brought along. */
  createdById?: number | null;
}

export interface ServiceType {
  name: string;
  label?: string;
}

export interface TableInfo {
  name: string;
  label?: string;
  plural?: string;
}

export interface SchemaResponse {
  resource: TableInfo[];
}

export interface TableDataResponse {
  resource: any[];
  meta?: {
    count: number;
  };
  /**
   * From the response headers, not the body: what Data Masking (df-masking)
   * did to this response. Null when it sent no masking headers.
   */
  masking?: MaskingNotice | null;
}

export interface FieldInfo {
  name: string;
  label: string;
  type: string;
  dbType: string;
  length?: number;
  precision?: number;
  scale?: number;
  default?: any;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  refTable?: string;
  refField?: string;
  isUnique: boolean;
  isIndex: boolean;
  allowNull: boolean;
  isVirtual: boolean;
  isAggregate: boolean;
  autoIncrement: boolean;
}

export interface RelatedInfo {
  name: string;
  type: string;
  refTable: string;
  refField: string;
  field: string;
  junctionTable?: string;
  junctionField?: string;
  junctionRefField?: string;
  /** Another connection, where the related table is in one. */
  refServiceId?: number;
}

export interface TableSchemaResponse {
  name: string;
  label?: string;
  plural?: string;
  field: FieldInfo[];
  related?: RelatedInfo[];
}

const DB_GROUPS = ['Database', 'Big Data'];

@Injectable({ providedIn: 'root' })
export class DataExplorerService {
  private http = inject(HttpClient);

  getDatabaseServices(): Observable<DatabaseService[]> {
    // Step 1: service types in the Database and Big Data groups. The label
    // ("MySQL", "PostgreSQL") is what the selector shows under the service
    // name; the raw type name is only used to filter services.
    const typeRequests = DB_GROUPS.map(group =>
      this.http.get<{ resource: ServiceType[] }>(
        `${BASE_URL}/system/service_type`,
        {
          params: { fields: 'name,label', group },
          headers: { 'Cache-Control': 'no-cache, private' },
          context: toastOff(),
        }
      )
    );

    return forkJoin(typeRequests).pipe(
      map(responses => responses.flatMap(r => r.resource || [])),
      switchMap(types => {
        if (types.length === 0) {
          return of([]);
        }
        const labelByType = new Map(types.map(t => [t.name, t.label]));
        const typeFilter = `(type in ("${types.map(t => t.name).join('","')}"))`;
        // Step 2: every active database service. No client-side row cap: an
        // instance with hundreds of connections must list all of them, so
        // leave the page size to the server's max_records_returned.
        return this.http
          .get<{ resource: DatabaseService[] }>(`${BASE_URL}/system/service`, {
            params: {
              filter: typeFilter,
              fields: 'id,name,label,description,type,is_active,created_by_id',
              sort: 'name',
            },
            headers: { 'Cache-Control': 'no-cache, private' },
            context: toastOff(),
          })
          .pipe(
            map(res =>
              (res.resource || [])
                .filter(s => s.isActive !== false)
                .map(s => ({ ...s, typeLabel: labelByType.get(s.type) }))
            )
          );
      })
    );
  }

  /** Whether calls can be built here; a server can come without that part. */
  hasApiBuilder(): Observable<boolean> {
    return (this.builder ??= this.http
      .get<{ resource?: unknown[] }>(`${BASE_URL}/system/service`, {
        params: { filter: 'name=api_builder', fields: 'id' },
        context: silent(),
      })
      .pipe(
        map(({ resource }) => !!resource?.length),
        catchError(() => of(false)),
        shareReplay(1)
      ));
  }
  private builder?: Observable<boolean>;

  getSchema(serviceName: string): Observable<TableInfo[]> {
    return this.http
      .get<SchemaResponse>(`${BASE_URL}/${serviceName}/_schema`, {
        context: toastOff(),
      })
      .pipe(
        map(res =>
          (res.resource || []).sort((a, b) => a.name.localeCompare(b.name))
        )
      );
  }

  getTableSchema(
    serviceName: string,
    tableName: string
  ): Observable<TableSchemaResponse> {
    return this.http.get<TableSchemaResponse>(
      `${BASE_URL}/${serviceName}/_schema/${encodeURIComponent(tableName)}`,
      { params: { refresh: 'true' }, context: toastOff() }
    );
  }

  getTableData(
    serviceName: string,
    tableName: string,
    /** As the page writes them into the address. */
    params: Record<string, string>
  ): Observable<TableDataResponse> {
    return this.http
      .get<TableDataResponse>(
        `${BASE_URL}/${serviceName}/_table/${encodeURIComponent(tableName)}`,
        {
          params,
          // The grid shows the column names of the database.
          context: toastOff().set(VERBATIM_KEYS, true),
          observe: 'response',
        }
      )
      .pipe(
        map(res => ({
          ...(res.body ?? { resource: [] }),
          masking: readMaskingNotice(res.headers),
        }))
      );
  }
}
