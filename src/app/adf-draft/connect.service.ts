import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  EMPTY,
  Observable,
  catchError,
  map,
  of,
  shareReplay,
  switchMap,
  tap,
  throwError,
} from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import {
  ProblemId,
  connectionProblem,
  saidBy,
  trusting,
} from 'src/app/adf-services/df-service-details/connection-problem';
import type { ConnectionParts } from 'src/app/adf-services/df-service-details/connection-string';
import { toServiceName } from 'src/app/adf-services/df-service-details/service-config';
import { BASE_URL, URLS } from 'src/app/shared/constants/urls';
import { secretsIn } from 'src/app/shared/shell/line-text';
import { costsPerUse } from 'src/app/shared/rules/charged';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { Driver } from 'src/app/shared/types/service';
import { silent } from 'src/app/shared/utilities/http-contexts';

export interface DatabaseType {
  name: string;
  label: string;
  driver?: Driver;
}

export interface Connected {
  id: number;
  name: string;
  label: string;
  tables: string[];
}

/** What went wrong, and in which setting. `text`: what the server said, where
 *  the cause is not known. */
export interface NotConnected {
  id: ProblemId | null;
  text: string;
  /** Settings with which the certificate of the database is taken as it is. */
  trust?: Record<string, unknown> | null;
  /** Number of the call, for the log. */
  trace?: string;
}

/** What people come with most, in this order. */
const COMMON = [
  'pgsql',
  'mysql',
  'sqlsrv',
  'oracle',
  'mariadb',
  'snowflake',
  'mongodb',
  'sqlite',
];
const GROUPS = 'Database,Big Data';

/** Makes an API of a database that somebody pasted the connection of. One that
 *  does not answer is not kept. */
@Injectable({ providedIn: 'root' })
export class ConnectService {
  private http = inject(HttpClient);
  private masking = inject(DfDataMaskingApiService);

  /** The databases this server can connect to, the common ones first. */
  readonly types$: Observable<DatabaseType[]> = this.http
    .get<{
      resource?: Array<DatabaseType & { group: string }>;
    }>(URLS.SERVICE_TYPE, {
      params: { fields: 'name,label,group,driver' },
      context: silent(),
    })
    .pipe(
      map(({ resource = [] }) => {
        const rank = ({ name }: DatabaseType) =>
          COMMON.indexOf(name) + 1 || COMMON.length + 1;
        return resource
          .filter(({ group }) => GROUPS.split(',').includes(group))
          .map(({ name, label, driver }) => ({
            name,
            label,
            ...(driver && { driver }),
          }))
          .sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
      }),
      catchError(() => of([])),
      shareReplay(1)
    );

  connect(parts: ConnectionParts, type: string): Observable<Connected> {
    return this.freeName(parts).pipe(
      switchMap(({ name, label }) =>
        this.http
          .post<{ resource?: Array<{ id: number }> }>(
            `${URLS.SYSTEM_SERVICE}?fields=id`,
            {
              resource: [
                { name, label, type, isActive: true, config: parts.values },
              ],
            },
            { context: silent() }
          )
          .pipe(
            switchMap(({ resource }) => {
              const id = resource?.[0]?.id;
              return id
                ? this.tried(id, name, label).pipe(
                    tap(() => this.lookThrough(name, type))
                  )
                : throwError(() => new Error('errors.unknown'));
            })
          )
      ),
      catchError(error => throwError(() => this.problem(error, parts, type)))
    );
  }

  /** What is personal in it is looked for at once, so that the first draft can
   *  say what comes covered. Nobody waits for it, and a database that sends a
   *  bill for each use is left alone. */
  private lookThrough(name: string, type: string): void {
    if (costsPerUse({ type })) return;
    this.masking
      .overview(true)
      .pipe(
        switchMap(() => this.masking.scan(name)),
        // Without masking, or without the right to it, there is nothing to do.
        catchError(() => EMPTY)
      )
      .subscribe();
  }

  private tried(
    id: number,
    name: string,
    label: string
  ): Observable<Connected> {
    return this.http
      .get<{
        resource?: Array<{ name: string } | string>;
      }>(`${BASE_URL}/${name}/_table`, {
        params: { fields: 'name' },
        context: silent(),
      })
      .pipe(
        map(({ resource = [] }) => ({
          id,
          name,
          label,
          tables: resource.map(one =>
            typeof one === 'string' ? one : one.name
          ),
        })),
        catchError(error =>
          this.remove(id).pipe(
            catchError(() => of(null)),
            switchMap(() => throwError(() => error))
          )
        )
      );
  }

  remove(id: number): Observable<unknown> {
    return this.http.delete(`${URLS.SYSTEM_SERVICE}/${id}`, {
      context: silent(),
    });
  }

  private problem(
    error: unknown,
    { values }: ConnectionParts,
    type: string
  ): NotConnected {
    const said = normalizeError(error);
    const id = connectionProblem(said, values)?.id ?? null;
    return {
      id,
      text: saidBy(said, values['password']),
      ...(id === 'certificate' && { trust: trusting(type, values) }),
      ...(said.trace && { trace: said.trace }),
    };
  }

  /** Named after the database, else after its server. Everybody reads the name,
   *  so none is taken from a text with a password in it. */
  private freeName({
    values,
  }: ConnectionParts): Observable<{ name: string; label: string }> {
    const file = /([^/\\]+?)(?:\.\w+)?$/;
    const plain = (value: unknown): string => {
      const text = `${value ?? ''}`;
      return secretsIn(text).length ? '' : text;
    };
    const label =
      file.exec(plain(values['database']))?.[1] ||
      plain(values['serviceName'] ?? values['host']) ||
      'database';
    const stem = toServiceName(label).replace(/^[^a-z]+/, '') || 'database';
    return this.http
      .get<{ resource?: Array<{ name: string }> }>(URLS.SYSTEM_SERVICE, {
        params: { fields: 'name', limit: 0 },
        context: silent(),
      })
      .pipe(
        map(({ resource = [] }) => {
          const taken = new Set(resource.map(({ name }) => name.toLowerCase()));
          let name = stem;
          let n = 1;
          while (taken.has(name)) name = `${stem}_${++n}`;
          return { name, label: n > 1 ? `${label} ${n}` : label };
        })
      );
  }
}
