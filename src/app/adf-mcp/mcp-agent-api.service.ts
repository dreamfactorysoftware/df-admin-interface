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
  forkJoin,
  from,
  map,
  of,
  switchMap,
  tap,
} from 'rxjs';
import { KeyRef } from 'src/app/adf-services/delete-question/keys-left.service';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import {
  ScannedColumn,
  personalByScan,
} from 'src/app/shared/access/personal-data';
import { DfRealValuesService } from 'src/app/shared/access/df-real-values.service';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { DfLastStopService } from 'src/app/shared/calls/df-last-stop.service';
import { consoleMark } from 'src/app/shared/calls/console-mark';
import { API_KEY_HEADER } from 'src/app/shared/constants/http-headers';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { noteOwnCall } from 'src/app/shared/live/own-calls';
import { silent, toastOff } from 'src/app/shared/utilities/http-contexts';
import { specsFor } from './mcp-access';
import { DfMcpAccessApiService } from './mcp-access-api.service';
import { TryAnswer, toAnswer } from './mcp-try';
import { McpTestsService } from './mcp-tests.service';
import { McpUsage, withoutTests } from './mcp-usage-view';
import { McpEditorStore } from './mcp-store';
import { TRACE_HEADER, isTestId, ownToolCall } from './own-tool-calls';

/** `together`: it was stopped with the server, so it starts with it. */
export type StoppedKey = KeyRef & { together: boolean };

/** Whoever a test call is made as. */
export interface TryCaller {
  keyId: number;
  apiKey: string;
}

@Injectable({ providedIn: 'root' })
export class McpAgentApiService {
  private http = inject(HttpClient);
  private callers = inject(DfCallersService);
  private calls = inject(DfCallsService);
  private lastStop = inject(DfLastStopService);
  private access = inject(DfMcpAccessApiService);
  private values = inject(DfRealValuesService);
  private tests = inject(McpTestsService);

  /** The calls of clients, without tests from these pages. */
  clientUsage(server: {
    id: number;
    name: string;
  }): Observable<McpUsage | null> {
    return forkJoin([this.usage(server.id), this.tests.read(server.name)]).pipe(
      map(([usage, calls]) => usage && withoutTests(usage, calls))
    );
  }

  /** The same for the calls that ended with an error. */
  clientErrors(server: {
    id: number;
    name: string;
  }): Observable<McpUsage | null> {
    return forkJoin([
      this.usage(server.id, { status: 'error' }),
      this.tests.read(server.name),
    ]).pipe(
      map(
        ([errors, calls]) =>
          errors &&
          withoutTests(
            errors,
            calls && calls.filter(({ outcome }) => outcome !== 'ok')
          )
      )
    );
  }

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

  /** Lets keys in on the saved server; nothing else in its config changes. */
  allowKeys(store: McpEditorStore): Observable<unknown> {
    const { id, name } = store.service;
    return this.http
      .patch(
        `${BASE_URL}/system/service/${id}`,
        { config: { allow_api_key_auth: true } },
        { context: toastOff() }
      )
      .pipe(
        switchMap(() => this.flush(name)),
        tap(() => store.keysAllowed())
      );
  }

  /** Turns tools on for the saved server; nothing else in it changes. */
  turnOnTools(store: McpEditorStore, tools: string[]): Observable<unknown> {
    const { id, name } = store.service;
    const off = [...store.savedCfg.disabledTools].filter(
      tool => !tools.includes(tool)
    );
    return this.http
      .patch(
        `${BASE_URL}/system/service/${id}`,
        { config: { disabled_tools: off } },
        { context: toastOff() }
      )
      .pipe(
        switchMap(() => this.flush(name)),
        tap(() => store.toolsTurnedOn(tools))
      );
  }

  /** When a test from these pages last worked on this server. */
  lastTest(server: string): Observable<Date | null> {
    return this.calls.tools(server, { limit: 50 }).pipe(
      map(
        page =>
          page?.rows.find(
            ({ traceId, outcome }) => outcome === 'ok' && isTestId(traceId)
          )?.at ?? null
      ),
      catchError(() => of(null))
    );
  }

  /** The next request reads the service afresh. */
  private flush(name: string): Observable<unknown> {
    return this.http
      .delete(`${BASE_URL}/system/cache/${encodeURIComponent(name)}`, {
        context: silent(),
      })
      .pipe(catchError(() => of(null)));
  }

  setActive(serviceId: number, name: string, on: boolean): Observable<unknown> {
    return this.http
      .patch(
        `${BASE_URL}/system/service/${serviceId}`,
        { is_active: on },
        { context: toastOff() }
      )
      .pipe(switchMap(res => this.flush(name).pipe(map(() => res))));
  }

  /** Stopped keys that this server lets in once they run again. */
  stoppedKeys(server: { id: number }): Observable<StoppedKey[]> {
    return forkJoin([
      this.callers.all(true),
      this.access.roles(),
      this.lastStop.keysOf(server.id),
    ]).pipe(
      map(([callers, roles, together]) => {
        const letIn = new Set(
          roles
            .filter(
              role =>
                role.isActive !== false &&
                specsFor(role.rows, [server.id])[server.id].level !== 'none'
            )
            .map(role => role.id)
        );
        return callers
          .filter(c => !c.active && c.roleId !== null && letIn.has(c.roleId))
          .map(({ keyId, name }) => ({
            id: keyId,
            name,
            together: together.has(keyId),
          }));
      }),
      catchError(() => of([]))
    );
  }

  /** Whether administrators are asked for a role when they sign in. */
  setRoleChoice(store: McpEditorStore, on: boolean): Observable<unknown> {
    const { id, name } = store.service;
    return this.http
      .patch(
        `${BASE_URL}/system/service/${id}`,
        { config: { sign_in_role_choice: on } },
        { context: toastOff() }
      )
      .pipe(
        switchMap(() => this.flush(name)),
        tap(() => store.roleChoiceSet(on))
      );
  }

  /** Emits the names of those that are still stopped. */
  startKeys(keys: KeyRef[]): Observable<string[]> {
    if (!keys.length) return of([]);
    return forkJoin(
      keys.map(({ id, name }) =>
        this.http
          .patch<{
            isActive?: boolean;
          }>(
            `${BASE_URL}/system/app/${id}`,
            { isActive: true },
            { params: { fields: 'id,is_active' }, context: silent() }
          )
          .pipe(
            map(saved => (saved?.isActive === true ? null : name)),
            catchError(() => of(name))
          )
      )
    ).pipe(
      map(names => names.filter((name): name is string => name !== null)),
      // Whoever asks next must not see the state from before.
      tap(() => this.callers.all(true).subscribe({ error: () => undefined }))
    );
  }

  /** One tools/call: as the signed-in administrator, or with a key alone. */
  call(
    server: string,
    tool: string,
    args: Record<string, unknown>,
    caller: TryCaller | null,
    preview = false
  ): Observable<TryAnswer> {
    return this.send(server, tool, args, caller, preview).pipe(
      switchMap(answer =>
        answer.masked || answer.state !== 'ok'
          ? of(answer)
          : // Where the server names them, no name means none. It does so for
            // a key, and not for somebody who is signed in.
            this.values.read().pipe(
              map(values => ({
                ...answer,
                masked:
                  values && ((values.toolsSay && caller) || !values.present)
                    ? []
                    : null,
              }))
            )
      )
    );
  }

  private send(
    server: string,
    tool: string,
    args: Record<string, unknown>,
    caller: TryCaller | null,
    preview: boolean
  ): Observable<TryAnswer> {
    const body = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: tool, arguments: args },
    };
    return consoleMark().pipe(
      switchMap(mark => {
        const started = performance.now();
        const mine = { ...mark, [TRACE_HEADER]: ownToolCall(preview) };
        const answer = (status: number, raw: string) =>
          toAnswer(status, raw, performance.now() - started);
        if (!caller) {
          return this.http
            .post(
              `${BASE_URL}/${encodeURIComponent(server)}/rpc`,
              JSON.stringify(body),
              {
                headers: { 'Content-Type': 'application/json', ...mine },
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
              ...mine,
              [API_KEY_HEADER]: caller.apiKey,
            },
            body: JSON.stringify(body),
          }).then(async res => {
            noteOwnCall(caller.keyId, res.status);
            return answer(res.status, await res.text());
          })
        ).pipe(catchError(() => of(answer(0, ''))));
      })
    );
  }
}
