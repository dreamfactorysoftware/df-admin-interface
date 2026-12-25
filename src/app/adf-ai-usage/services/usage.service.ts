import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map, shareReplay } from 'rxjs/operators';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { DefaultRatesRaw } from '../utils/cost';

export type TimeRange = '24h' | '7d' | '30d' | 'all';

/**
 * Filter state for the Gateway dashboard. Each key is multi-valued; an
 * empty array means "no filter on this dimension." The same shape is sent
 * to the backend (one query param per key, repeated for multi-values).
 */
export interface UsageFilters {
  provider: string[];
  service_id: number[];
  model: string[];
  user_id: number[];
  role_id: number[];
  app_id: number[];
  resource: string[];
  status: string[];
}

/** Factory — NOT a const — because returning a singleton would let callers
 *  mutate the shared empty arrays. */
export function createEmptyFilters(): UsageFilters {
  return {
    provider: [],
    service_id: [],
    model: [],
    user_id: [],
    role_id: [],
    app_id: [],
    resource: [],
    status: [],
  };
}

export interface UsageResponse {
  period: string;
  since: string;
  total_requests: number;
  total_input_tokens: number;
  total_output_tokens: number;
  total_cost_usd: number;
  errors: number;
  /** Streaming requests where the client disconnected before the model
   *  finished. Billed for tokens delivered, but tracked separately so an
   *  uptick (usually a network/timeout problem) doesn't hide inside the
   *  success rate. */
  partials?: number;
  avg_latency_ms: number;
  latency_p50_ms: number;
  latency_p95_ms: number;
  latency_p99_ms: number;
  by_service: GroupRowRaw[];
  by_user: GroupRowRaw[];
  by_role: GroupRowRaw[];
  by_app: GroupRowRaw[];
  by_provider: GroupRowRaw[];
  by_model: ModelRowRaw[];
  by_resource: ResourceRowRaw[];
  by_error_class: ErrorClassRowRaw[];
  series: SeriesRowRaw[];
  /** Stacked cost-over-time series broken out by model, user, app, provider.
   *  Each is top-N by cost plus a `__other__` bucket for the long tail.
   *  All four populate when there's data in the window. */
  series_by_model?: DimensionSeriesRowRaw[];
  series_by_user?: DimensionSeriesRowRaw[];
  series_by_app?: DimensionSeriesRowRaw[];
  series_by_provider?: DimensionSeriesRowRaw[];
  /** Top N most expensive single calls in the window — outliers an average
   *  hides. Each row carries full attribution for drill-down. */
  most_expensive_calls?: ExpensiveCallRowRaw[];
  filters: Partial<Record<keyof UsageFilters, (string | number)[]>>;
  /** Per-service month-to-date spend vs configured budget. Calendar-month
   *  bound, NOT bound to the dashboard's period filter. */
  budgets: BudgetRowRaw[];
  /** Fallback rates from the backend's UsageRates tables. Frontend reads
   *  from here so we don't have to maintain a duplicate hardcoded pricing
   *  table. Nested or flat, depending on the df-ai version. */
  default_rates: DefaultRatesRaw;
  /** Top-line totals for the immediately-preceding window of equal length.
   *  Only present when the request was made with compare=1. */
  previous?: PreviousSummaryRaw;
}

/** One point in a stacked cost-over-time series. `bucket` is the dimension
 *  value (model name, user_id, etc.) or the `__other__` sentinel for the
 *  long-tail aggregate. */
export interface DimensionSeriesRowRaw {
  date: string;
  bucket: string | number;
  requests: number | string;
  input_tokens: number | string;
  output_tokens: number | string;
  cost_usd: number | string;
}

/** A single high-cost row from `most_expensive_calls`. */
export interface ExpensiveCallRowRaw {
  id: number;
  service_id: number;
  user_id: number | null;
  role_id: number | null;
  app_id: number | null;
  provider: string;
  model: string;
  resource: string;
  input_tokens: number | string;
  output_tokens: number | string;
  cost_usd: number | string;
  latency_ms: number | string;
  status: string;
  created_at: string;
}

/** Sentinel used by the backend to identify the long-tail "Other" bucket
 *  in the multi-dim time series. UI renders it with a distinct gray. */
export const OTHER_BUCKET = '__other__';

export interface BudgetRowRaw {
  service_id: number;
  monthly_budget_usd: number | string;
  spent_month_usd: number | string;
  projected_month_end_usd: number | string;
  days_into_month: number;
  days_in_month: number;
  on_track: boolean;
}

interface PreviousSummaryRaw {
  since: string;
  until: string | null;
  total_requests: number;
  total_input_tokens: number;
  total_output_tokens: number;
  total_cost_usd: number;
  errors: number;
  avg_latency_ms: number;
  latency_p50_ms: number;
  latency_p95_ms: number;
  latency_p99_ms: number;
}

interface ErrorClassRowRaw {
  class: string;
  count: number | string;
}

interface GroupRowRaw {
  service_id?: number;
  user_id?: number | null;
  role_id?: number | null;
  app_id?: number | null;
  provider?: string;
  requests: number | string;
  input_tokens: number | string;
  output_tokens: number | string;
  cost_usd?: number | string;
  avg_latency?: number | string;
  errors?: number | string;
}

interface ModelRowRaw {
  model: string;
  provider: string;
  requests: number | string;
  input_tokens: number | string;
  output_tokens: number | string;
  cost_usd?: number | string;
  /** Effective per-1000-token rate the customer paid in this window — backend
   *  computes this from cost_usd / total_tokens. Lets the dashboard answer
   *  "is this premium model worth the rate" without doing the math client-side. */
  cost_per_1k_tokens?: number | string;
}

interface ResourceRowRaw {
  resource: string;
  requests: number | string;
}

interface SeriesRowRaw {
  date: string;
  requests: number | string;
  input_tokens: number | string;
  output_tokens: number | string;
  cost_usd?: number | string;
  errors: number | string;
}

interface ServiceLookupRow {
  id: number;
  name: string;
  label?: string;
  type: string;
}

interface RoleLookupRow {
  id: number;
  name: string;
}

interface UserLookupRow {
  id: number;
  name?: string;
  username?: string;
  email?: string;
}

interface AppLookupRow {
  id: number;
  name: string;
}

/** MCP audit-log aggregation. Distinct from ai_usage — MCP token cost is
 *  borne by the calling AI agent (Claude Desktop, Cursor, etc.), NOT by DF.
 *  The dashboard surfaces request volume / bytes / tool mix only. */
export interface McpUsageResponse {
  period: string;
  since: string;
  total_requests: number;
  total_bytes_in: number;
  total_bytes_out: number;
  errors: number;
  avg_duration_ms: number;
  by_service: McpGroupRowRaw[];
  by_user: McpGroupRowRaw[];
  by_role: McpGroupRowRaw[];
  by_app: McpGroupRowRaw[];
  by_client: McpClientRowRaw[];
  by_tool: McpToolRowRaw[];
  by_method: McpMethodRowRaw[];
  series: McpSeriesRowRaw[];
}

interface McpGroupRowRaw {
  service_id?: number;
  user_id?: number | null;
  role_id?: number | null;
  app_id?: number | null;
  requests: number | string;
  bytes_in: number | string;
  bytes_out: number | string;
}

interface McpClientRowRaw {
  client_id: string | null;
  client_name: string | null;
  requests: number | string;
  bytes_in: number | string;
  bytes_out: number | string;
}

interface McpToolRowRaw {
  tool_name: string;
  requests: number | string;
  bytes_in: number | string;
  bytes_out: number | string;
}

interface McpMethodRowRaw {
  method: string;
  requests: number | string;
}

interface McpSeriesRowRaw {
  date: string;
  requests: number | string;
  bytes_in: number | string;
  bytes_out: number | string;
  errors: number | string;
}

export interface UsageBundle {
  /** The usage request itself failed: `raw` is the zeroed fallback. */
  failed?: boolean;
  raw: UsageResponse;
  mcp: McpUsageResponse;
  services: Map<number, ServiceLookupRow>;
  users: Map<number, string>;
  roles: Map<number, string>;
  apps: Map<number, string>;
}

/** Zeroed AI usage: what the dashboard shows when there is no data. */
function emptyUsage(period: string): UsageResponse {
  return {
    period,
    since: new Date(Date.now() - 7 * 86400000).toISOString(),
    total_requests: 0,
    total_input_tokens: 0,
    total_output_tokens: 0,
    total_cost_usd: 0,
    errors: 0,
    avg_latency_ms: 0,
    latency_p50_ms: 0,
    latency_p95_ms: 0,
    latency_p99_ms: 0,
    partials: 0,
    by_service: [],
    by_user: [],
    by_role: [],
    by_app: [],
    by_provider: [],
    by_model: [],
    by_resource: [],
    by_error_class: [],
    series: [],
    series_by_model: [],
    series_by_user: [],
    series_by_app: [],
    series_by_provider: [],
    most_expensive_calls: [],
    filters: {},
    budgets: [],
    default_rates: {},
  };
}

/** Zeroed MCP usage, the MCP counterpart of emptyUsage(). */
function emptyMcpUsage(period: string): McpUsageResponse {
  return {
    period,
    since: new Date(Date.now() - 7 * 86400000).toISOString(),
    total_requests: 0,
    total_bytes_in: 0,
    total_bytes_out: 0,
    errors: 0,
    avg_duration_ms: 0,
    by_service: [],
    by_user: [],
    by_role: [],
    by_app: [],
    by_client: [],
    by_tool: [],
    by_method: [],
    series: [],
  };
}

/** True for a JSON object body; false for null, arrays and primitives. */
function isJsonObject(body: unknown): boolean {
  return typeof body === 'object' && body !== null && !Array.isArray(body);
}

@Injectable({ providedIn: 'root' })
export class UsageService {
  private http = inject(HttpClient);
  private servicesLookup$?: Observable<Map<number, ServiceLookupRow>>;
  private usersLookup$?: Observable<Map<number, string>>;
  private rolesLookup$?: Observable<Map<number, string>>;
  private appsLookup$?: Observable<Map<number, string>>;

  loadAll(
    range: TimeRange,
    filters: UsageFilters = createEmptyFilters()
  ): Observable<UsageBundle> {
    const period = range === 'all' ? '3650d' : range;

    let params = new HttpParams().set('period', period).set('compare', '1');
    (Object.keys(filters) as (keyof UsageFilters)[]).forEach(key => {
      const values = filters[key] as (string | number)[];
      values.forEach(v => {
        params = params.append(key, String(v));
      });
    });

    // Silent by design: every request in this bundle degrades to an empty
    // dataset ("#N" name fallbacks, zeroed usage plus `failed`); a toast per
    // failed analytics fetch would be noise. Intent is annotated per request.
    // A 200 without a usage object (Angular parses '' and 'null' to null)
    // gets the same zeroed shape, so consumers can read bundle.raw /
    // bundle.mcp directly. Objects pass through as-is; consumers already
    // default missing fields.
    return forkJoin({
      raw: this.http
        .get<UsageResponse>('/_internal/ai/usage', {
          params,
          context: silent(),
        })
        .pipe(
          map(body => (isJsonObject(body) ? body : emptyUsage(period))),
          catchError(() => of(null))
        ),
      mcp: this.http
        .get<McpUsageResponse>('/_internal/ai/mcp-usage', {
          params,
          context: silent(),
        })
        .pipe(
          map(body => (isJsonObject(body) ? body : emptyMcpUsage(period))),
          catchError(() => of(emptyMcpUsage(period)))
        ),
      services: this.getServicesLookup(),
      users: this.getUsersLookup(),
      roles: this.getRolesLookup(),
      apps: this.getAppsLookup(),
    }).pipe(
      map(b => ({
        ...b,
        failed: b.raw === null,
        raw: b.raw ?? emptyUsage(period),
      }))
    );
  }

  /**
   * One filtered usage window, used by the task estimator: 90d calibration
   * reads and the pre/post meter snapshots around a real run. Silent + null
   * on failure so callers degrade to "not enough metered history" instead
   * of toasting per analytics fetch.
   */
  loadWindow(
    period: string,
    filter: { app_id?: number; service_id?: number } = {}
  ): Observable<UsageResponse | null> {
    let params = new HttpParams().set('period', period);
    if (filter.app_id != null) {
      params = params.set('app_id', String(filter.app_id));
    }
    if (filter.service_id != null) {
      params = params.set('service_id', String(filter.service_id));
    }
    return this.http
      .get<UsageResponse>('/_internal/ai/usage', { params, context: silent() })
      .pipe(catchError(() => of(null)));
  }

  private getServicesLookup(): Observable<Map<number, ServiceLookupRow>> {
    this.servicesLookup$ ??= this.listServices().pipe(shareReplay(1));
    return this.servicesLookup$;
  }

  private getUsersLookup(): Observable<Map<number, string>> {
    this.usersLookup$ ??= this.listUsers().pipe(shareReplay(1));
    return this.usersLookup$;
  }

  private getRolesLookup(): Observable<Map<number, string>> {
    this.rolesLookup$ ??= this.listRoles().pipe(shareReplay(1));
    return this.rolesLookup$;
  }

  private getAppsLookup(): Observable<Map<number, string>> {
    this.appsLookup$ ??= this.listApps().pipe(shareReplay(1));
    return this.appsLookup$;
  }

  private listServices(): Observable<Map<number, ServiceLookupRow>> {
    return this.http
      .get<{ resource: ServiceLookupRow[] }>(`${BASE_URL}/system/service`, {
        params: {
          fields: 'id,name,label,type',
          filter:
            '(type = "ai_connection") or (type = "ai_chat") or (type = "mcp") or (type = "system_mcp")',
        },
        context: silent(),
      })
      .pipe(
        map(res => {
          const m = new Map<number, ServiceLookupRow>();
          (res.resource ?? []).forEach(s => m.set(s.id, s));
          return m;
        }),
        catchError(() => of(new Map<number, ServiceLookupRow>()))
      );
  }

  private listUsers(): Observable<Map<number, string>> {
    // MCP traffic is mostly admins (OAuth sign-in from Claude Desktop etc.),
    // and admins are not in /system/user. /system/admin needs root-admin and
    // is gated by df-compliance (500/403 for restricted admins), so fetch both
    // and treat a failed admin lookup as "no names" rather than an error.
    const toMap = (rows: UserLookupRow[] | undefined) => {
      const m = new Map<number, string>();
      (rows ?? []).forEach(u =>
        m.set(u.id, u.name || u.username || u.email || `user #${u.id}`)
      );
      return m;
    };
    const fetch = (path: 'user' | 'admin') =>
      this.http
        .get<{ resource: UserLookupRow[] }>(`${BASE_URL}/system/${path}`, {
          params: { fields: 'id,name,username,email' },
          context: silent(),
        })
        .pipe(
          map(res => toMap(res.resource)),
          catchError(() => of(new Map<number, string>()))
        );
    return forkJoin([fetch('user'), fetch('admin')]).pipe(
      map(([users, admins]) => new Map([...users, ...admins]))
    );
  }

  private listRoles(): Observable<Map<number, string>> {
    return this.http
      .get<{ resource: RoleLookupRow[] }>(`${BASE_URL}/system/role`, {
        params: { fields: 'id,name' },
        context: silent(),
      })
      .pipe(
        map(res => {
          const m = new Map<number, string>();
          (res.resource ?? []).forEach(r => m.set(r.id, r.name));
          return m;
        }),
        catchError(() => of(new Map<number, string>()))
      );
  }

  private listApps(): Observable<Map<number, string>> {
    return this.http
      .get<{ resource: AppLookupRow[] }>(`${BASE_URL}/system/app`, {
        params: { fields: 'id,name' },
        context: silent(),
      })
      .pipe(
        map(res => {
          const m = new Map<number, string>();
          (res.resource ?? []).forEach(a => m.set(a.id, a.name));
          return m;
        }),
        catchError(() => of(new Map<number, string>()))
      );
  }
}

/** Helpers used by the dashboard to render group rows. The backend may
 *  return numeric fields as strings (DB driver dependent) — coerce here. */
export function n(v: unknown): number {
  if (typeof v === 'number') {
    return v;
  }
  if (typeof v === 'string') {
    const x = Number(v);
    return Number.isFinite(x) ? x : 0;
  }
  return 0;
}
