/**
 * What the pages of an MCP server ask besides its settings: who called, which
 * tables stand behind it, whether they hold personal data, and a call to a
 * tool as a client would make it.
 */
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  defer,
  forkJoin,
  from,
  map,
  of,
  switchMap,
} from 'rxjs';
import {
  ScannedColumn,
  personalByScan,
} from 'src/app/shared/access/personal-data';
import { API_KEY_HEADER } from 'src/app/shared/constants/http-headers';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { noteOwnCall } from 'src/app/shared/live/own-calls';
import { silent, toastOff } from 'src/app/shared/utilities/http-contexts';
import { TryAnswer, toAnswer } from './mcp-try';
import { McpUsage } from './mcp-usage-view';

/** Whoever a test call is made as. */
export interface TryCaller {
  keyId: number;
  apiKey: string;
}

@Injectable({ providedIn: 'root' })
export class McpAgentApiService {
  private http = inject(HttpClient);

  /** Null when the report cannot be read: that is not the same as no calls. */
  usage(
    serviceId: number,
    filters: Record<string, string | number> = {}
  ): Observable<McpUsage | null> {
    return this.http
      .get<McpUsage>('/_internal/ai/mcp-usage', {
        params: { service_id: serviceId, period: '30d', ...filters },
        context: silent(),
      })
      .pipe(catchError(() => of(null)));
  }

  /** API name -> its tables, or null where they could not be listed. */
  tables(apis: string[]): Observable<Map<string, string[] | null>> {
    if (!apis.length) return of(new Map());
    return forkJoin(
      apis.map(api =>
        this.http
          .get<{
            resource?: unknown;
          }>(`${BASE_URL}/${encodeURIComponent(api)}/_table`, {
            params: { as_list: 'true' },
            context: silent(),
          })
          .pipe(
            map((res): [string, string[] | null] => [
              api,
              Array.isArray(res?.resource)
                ? res.resource.filter((t): t is string => typeof t === 'string')
                : null,
            ]),
            catchError(() => of<[string, string[] | null]>([api, null]))
          )
      )
    ).pipe(map(pairs => new Map(pairs)));
  }

  /** API name -> table -> its columns with personal data. Only what a scan
   *  found; an API that is missing here was never looked at. */
  personal(apis: string[]): Observable<Map<string, Map<string, string[]>>> {
    if (!apis.length) return of(new Map());
    return forkJoin(
      apis.map(api =>
        this.http
          .get<{
            resource?: ScannedColumn[];
          }>(`${BASE_URL}/system/data_masking/column`, {
            params: { service: api },
            context: silent(),
          })
          .pipe(
            map(res => personalByScan(res?.resource ?? [])),
            catchError(() => of(null))
          )
      )
    ).pipe(
      map(
        found =>
          new Map(
            apis
              .map((api, i) => [api, found[i]] as const)
              .filter(
                (pair): pair is [string, Map<string, string[]>] =>
                  !!pair[1]?.size
              )
          )
      )
    );
  }

  /** Whether callers get personal data masked; null when that is not known. */
  maskingOn(): Observable<boolean | null> {
    return this.http
      .get<{ mode?: string }>(`${BASE_URL}/system/data_masking`, {
        context: silent(),
      })
      .pipe(
        map(res => (res?.mode ? res.mode === 'on' : null)),
        catchError(() => of(null))
      );
  }

  setActive(serviceId: number, name: string, on: boolean): Observable<unknown> {
    return this.http
      .patch(
        `${BASE_URL}/system/service/${serviceId}`,
        { is_active: on },
        { context: toastOff() }
      )
      .pipe(
        switchMap(res =>
          // The next request reads the service afresh.
          this.http
            .delete(`${BASE_URL}/system/cache/${encodeURIComponent(name)}`, {
              context: silent(),
            })
            .pipe(
              catchError(() => of(null)),
              map(() => res)
            )
        )
      );
  }

  /** One tools/call: as the signed-in administrator, or with a key alone. */
  call(
    server: string,
    tool: string,
    args: Record<string, unknown>,
    caller: TryCaller | null
  ): Observable<TryAnswer> {
    const body = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: tool, arguments: args },
    };
    return defer(() => {
      const started = performance.now();
      const answer = (status: number, raw: string) =>
        toAnswer(status, raw, performance.now() - started);
      if (!caller) {
        return this.http
          .post(
            `${BASE_URL}/${encodeURIComponent(server)}/rpc`,
            JSON.stringify(body),
            {
              headers: { 'Content-Type': 'application/json' },
              observe: 'response',
              // The answer is shown as the client reads it.
              responseType: 'text',
              context: silent(),
            }
          )
          .pipe(
            map(res => answer(res.status, res.body ?? '')),
            catchError((err: HttpErrorResponse) =>
              of(
                answer(
                  err.status ?? 0,
                  typeof err.error === 'string' ? err.error : ''
                )
              )
            )
          );
      }
      // Not through HttpClient, which would add the session of this person.
      return from(
        fetch(`/mcp/${encodeURIComponent(server)}`, {
          method: 'POST',
          credentials: 'omit',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            [API_KEY_HEADER]: caller.apiKey,
          },
          body: JSON.stringify(body),
        }).then(async res => {
          noteOwnCall(caller.keyId, res.status);
          return answer(res.status, await res.text());
        })
      ).pipe(catchError(() => of(answer(0, ''))));
    });
  }
}
