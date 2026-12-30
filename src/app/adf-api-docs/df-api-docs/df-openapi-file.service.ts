import { HttpBackend, HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  forkJoin,
  from,
  map,
  mergeMap,
  of,
  retry,
  switchMap,
  throwError,
  timeout,
  toArray,
} from 'rxjs';
import { Caller } from 'src/app/shared/access/access.types';
import {
  DfPersonalColumnsService,
  Given,
  GivenColumn,
} from 'src/app/shared/access/df-personal-columns.service';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { Who } from 'src/app/shared/access/real-values';
import { consoleMark } from 'src/app/shared/calls/console-mark';
import { BASE_URL } from 'src/app/shared/constants/urls';
import {
  API_KEY_HEADER,
  SESSION_TOKEN_HEADER,
} from 'src/app/shared/constants/http-headers';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { ApiDocJson } from 'src/app/shared/types/files';
import { saveRawAsFile } from 'src/app/shared/utilities/file';
import { environment } from '../../../../environments/environment';
import {
  FileTable,
  absolutizeServers,
  encodePaths,
  specForKey,
  tableOf,
  toStandard,
} from './spec-for-key';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';

export interface OpenApiFile {
  service: string;
  /** Tables spelled out, which only a database has. */
  withTables: boolean;
  /** Only what this one may use. */
  key?: Pick<Caller, 'name' | 'rows'>;
  /** The same one, to know which columns it gets masked. */
  who?: Who;
}

/** Why there is no file, when only its columns are missing. */
export const NO_COLUMNS = 'giveAccess.texts.fileColumns';
const WAIT_MS = 30_000;
const AGAIN_MS = 1_000;
/** So many tables fit into one address. */
const AT_ONCE = 40;
/** A masked column that is not listed as masked in another way. */
const SOMEHOW = 'text';

interface SchemaReply {
  resource?: Array<{
    name: string;
    field?: Array<{ name: string; type?: string; allow_null?: boolean }>;
  }>;
}

/** The OpenAPI description of an API, to read and to save. */
@Injectable({ providedIn: 'root' })
export class DfOpenApiFileService {
  /** The names in the document stay as the server writes them. */
  private http = new HttpClient(inject(HttpBackend));
  private user = inject(DfUserDataService);
  private server = inject(DfServerAddressService);
  private paid = inject(DfPaidReadsService);
  private personal = inject(DfPersonalColumnsService);

  /** Nobody else can open the address in the file. */
  readonly onlyHere = this.server.onlyHere;

  read(service: string, withTables: boolean): Observable<ApiDocJson> {
    if (!withTables) return this.get<ApiDocJson>(`api_docs/${service}`);
    return this.paid
      .ask([service])
      .pipe(
        switchMap(may =>
          may
            ? this.get<ApiDocJson>(`api_docs/${service}?expand_schema=true`)
            : throwError(() => new Error('charged.heldAll'))
        )
      );
  }

  private get<T>(path: string): Observable<T> {
    return consoleMark().pipe(
      switchMap(mark =>
        this.http.get<T>(`${BASE_URL}/${path}`, {
          headers: new HttpHeaders({
            [API_KEY_HEADER]: environment.dfApiDocsApiKey,
            [SESSION_TOKEN_HEADER]: this.user.token || '',
            ...mark,
          }),
        })
      )
    );
  }

  nameOf({ service, withTables, key }: OpenApiFile): string {
    const what = key
      ? `-${key.name.replace(/[^\w.-]+/g, '-')}`
      : withTables
        ? '-tables'
        : '';
    return `${service}-openapi${what}.json`;
  }

  /** Emits the name of the file. `spec`: the document, when it is there. Fails
   *  when its columns could not be read, unless it goes without them. */
  save(
    file: OpenApiFile,
    spec?: ApiDocJson,
    withoutColumns = false
  ): Observable<string> {
    const { service, withTables, key } = file;
    // The address that others use is in the file, so it has to be known.
    return this.server.load().pipe(
      switchMap(() => (spec ? of(spec) : this.read(service, withTables))),
      map(toStandard),
      switchMap(all =>
        key ? this.forKey(all, file, key.rows, withoutColumns) : of(all)
      ),
      map(part => {
        const name = this.nameOf(file);
        // A client reads the file somewhere else, so it needs the whole
        // address.
        const content = absolutizeServers(
          encodePaths(part),
          this.server.origin()
        );
        saveRawAsFile(JSON.stringify(content, undefined, 2), name, 'json');
        return name;
      })
    );
  }

  private forKey(
    all: ApiDocJson,
    { service, withTables, who }: OpenApiFile,
    rows: Caller['rows'],
    withoutColumns: boolean
  ): Observable<ApiDocJson> {
    const part = specForKey(all, rows, service);
    const names = Object.keys(part.paths)
      .filter(path => path.startsWith('/_table/'))
      .flatMap(path => tableOf(path) ?? []);
    if (!withTables || !names.length || withoutColumns) return of(part);
    return forkJoin([
      this.tables(service, [...new Set(names)]),
      who ? this.personal.given(who, rows) : of<Given>(new Map()),
    ]).pipe(
      map(([tables, given]) =>
        specForKey(
          all,
          rows,
          service,
          asGiven(tables, given.get(service)?.masked ?? [])
        )
      ),
      catchError(() => throwError(() => new Error(NO_COLUMNS)))
    );
  }

  private tables(service: string, names: string[]): Observable<FileTable[]> {
    const parts = Array.from(
      { length: Math.ceil(names.length / AT_ONCE) },
      (_, i) => names.slice(i * AT_ONCE, (i + 1) * AT_ONCE)
    );
    return from(parts).pipe(
      mergeMap(
        ids =>
          this.get<SchemaReply>(
            `${service}/_schema?ids=${encodeURIComponent(ids.join())}`
          ).pipe(timeout(WAIT_MS), retry({ count: 1, delay: AGAIN_MS })),
        2
      ),
      mergeMap(({ resource }) => resource ?? []),
      map(({ name, field }) => ({
        name,
        columns: (field ?? []).map(({ name, type, allow_null }) => ({
          name,
          type: type ?? '',
          allowNull: !!allow_null,
        })),
      })),
      toArray()
    );
  }
}

/** The same tables, with how the one who gets the file sees each column. */
const asGiven = (tables: FileTable[], masked: GivenColumn[]): FileTable[] =>
  tables.map(table => ({
    ...table,
    columns: table.columns.map(column => {
      const found = masked.find(
        c => c.table === table.name && c.name === column.name
      );
      return found
        ? {
            ...column,
            masked: found.format ?? SOMEHOW,
            example: found.example,
            same: found.same,
          }
        : column;
    }),
  }));
