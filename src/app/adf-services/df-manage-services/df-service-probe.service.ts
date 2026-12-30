import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { costsPerUse } from 'src/app/shared/rules/charged';
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { catchError, map, Observable, of, shareReplay, startWith } from 'rxjs';
import type { McpHealth } from 'src/app/adf-mcp/mcp-effective';
import { McpServerApiService } from 'src/app/adf-mcp/mcp-server-api.service';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { BY_ITSELF, toastOff } from 'src/app/shared/utilities/http-contexts';
import { healthCheckEndpoints } from 'src/app/adf-api-docs/constants/health-check-endpoints';
import { NOT_ASKED } from 'src/app/shared/interceptors/paid-reads.interceptor';

/** `unsupported` is an honest "not checked", never folded into a pass. */
export type ProbeState = 'checking' | 'ok' | 'failed' | 'unsupported';

export interface ProbeResult {
  state: ProbeState;
  /** Only on 'failed'; carries status, request and the raw body for details. */
  error?: AppError | null;
}

/**
 * Asks a service whether it can actually answer.
 *
 * DF never re-checks a connection after the service is created - df-core's
 * ServiceHealthChecker runs on static::created and persists nothing - so
 * credentials that rot later are invisible until a request fails. This makes
 * that request: the same endpoint the API Docs page checks (/_schema for a
 * database, / for file storage, from healthCheckEndpoints), keyed by the
 * route's service group.
 *
 * Results are kept for a minute per service name, so paging back and forth over
 * a list does not re-open connections and a light still says how things are
 * now; refresh() asks again at once.
 */
const FRESH_MS = 60_000;

@Injectable({ providedIn: 'root' })
export class DfServiceProbeService {
  private cache = new Map<
    string,
    { at: number; result$: Observable<ProbeResult> }
  >();

  constructor(private http: HttpClient) {}

  private servers = inject(McpServerApiService);
  private paid = inject(DfPaidReadsService);
  private daemons: {
    at: number;
    health$: Observable<McpHealth | null>;
  } | null = null;

  /** MCP servers of one type share a process, which says whether it runs. */
  private probeServer(type: string): Observable<ProbeResult> {
    if (!this.daemons || Date.now() - this.daemons.at >= FRESH_MS) {
      this.daemons = {
        at: Date.now(),
        health$: this.servers.health().pipe(shareReplay(1)),
      };
    }
    return this.daemons.health$.pipe(
      map((health): ProbeResult => {
        const status = health?.checks?.find(
          ({ id }) => id === `daemon.${type}`
        )?.status;
        return {
          state:
            status === 'ok'
              ? 'ok'
              : status === 'error'
                ? 'failed'
                : 'unsupported',
        };
      }),
      startWith({ state: 'checking' as const })
    );
  }

  /** The probe endpoint for a route group, or undefined when the type has no
   * defined way to be checked (scripting, remote, auth, most utilities). */
  endpointFor(group?: string | null): string | undefined {
    return group ? healthCheckEndpoints[group] : undefined;
  }

  /**
   * Emits 'checking' immediately, then the verdict. Types with no mapped
   * endpoint resolve straight to 'unsupported' without a request.
   */
  probe(
    serviceName: string,
    group?: string | null,
    type = ''
  ): Observable<ProbeResult> {
    if (group === 'MCP') return this.probeServer(type);
    const endpoint = this.endpointFor(group);
    if (!serviceName || !endpoint) {
      return of({ state: 'unsupported' as const });
    }
    // Asking such a database can cost money: only after somebody agreed.
    if (costsPerUse({ type }) && !this.paid.isAgreed(serviceName)) {
      return of({ state: 'unsupported' as const });
    }

    const key = `${serviceName}:${endpoint}`;
    const kept = this.cache.get(key);
    if (kept && Date.now() - kept.at < FRESH_MS) return kept.result$;
    const url = `${BASE_URL}/${serviceName}${endpoint}`;
    const result$: Observable<ProbeResult> = this.http
      // Left as JSON on purpose: DF returns the driver's own words in an
      // { error: { message } } envelope and normalizeError can only read
      // that out of a parsed body. Asking for text (as the API Docs probe
      // does) collapses every failure into the generic errors.http5xx.
      // toastOff so a dead connection reports in place instead of throwing
      // a global error toast on page load.
      .get(url, {
        context: toastOff().set(BY_ITSELF, true),
        // The server remembers the tables; only a fresh list asks the
        // database.
        params: group === 'Database' ? { refresh: 'true' } : {},
      })
      .pipe(
        map(() => ({ state: 'ok' as const })),
        catchError((raw: unknown) => {
          const error = normalizeError(raw, { url, method: 'GET' });
          return of(
            error.code === NOT_ASKED
              ? { state: 'unsupported' as const }
              : { state: 'failed' as const, error }
          );
        }),
        startWith({ state: 'checking' as const }),
        shareReplay(1)
      );
    this.cache.set(key, { at: Date.now(), result$ });
    return result$;
  }

  /** Drop cached verdicts so the next probe re-asks. */
  refresh(serviceName?: string): void {
    if (!serviceName) {
      this.cache.clear();
      this.daemons = null;
      return;
    }
    for (const key of Array.from(this.cache.keys())) {
      if (key.startsWith(`${serviceName}:`)) {
        this.cache.delete(key);
      }
    }
  }
}
