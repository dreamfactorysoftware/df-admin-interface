import { isConsoleRow } from '../../adf-mcp/mcp-usage-view';
import {
  UsageBarRow,
  formatBytes,
} from '../components/df-usage-bars/df-usage-bars.component';
import { SummaryCell } from '../components/df-usage-summary/df-usage-summary.component';
import {
  DimensionSeriesRowRaw,
  McpUsageResponse,
  UsageBundle,
  UsageFilters,
  UsageResponse,
  n,
} from '../services/usage.service';
import { DaySlots } from './calendar-date';
import { SeriesPoint, sumBySlot } from './chart-series';
import { formatUSD } from './cost';

/** What the breakdown can be grouped by. Each is also a page filter. */
export type Dimension =
  | 'model'
  | 'provider'
  | 'service'
  | 'app'
  | 'user'
  | 'role'
  | 'resource';

export const DIMENSIONS: {
  key: Dimension;
  label: string;
  filter: keyof UsageFilters;
}[] = [
  { key: 'model', label: 'Model', filter: 'model' },
  { key: 'provider', label: 'Provider', filter: 'provider' },
  { key: 'service', label: 'Connection', filter: 'service_id' },
  { key: 'app', label: 'App', filter: 'app_id' },
  { key: 'user', label: 'User', filter: 'user_id' },
  { key: 'role', label: 'Role', filter: 'role_id' },
  { key: 'resource', label: 'Endpoint', filter: 'resource' },
];

export type McpDimension =
  | 'client'
  | 'tool'
  | 'user'
  | 'service'
  | 'app'
  | 'method';

export const MCP_DIMENSIONS: {
  key: McpDimension;
  label: string;
  empty?: string;
}[] = [
  { key: 'client', label: 'Client' },
  {
    key: 'tool',
    label: 'Tool',
    empty: 'No tool was called. Clients only listed them.',
  },
  { key: 'user', label: 'User' },
  { key: 'service', label: 'Service' },
  { key: 'app', label: 'App' },
  { key: 'method', label: 'Method' },
];

/** The chart's measure: money, or the next best thing when nothing is priced. */
export type Measure = 'cost' | 'tokens' | 'requests';

export function measureOf(r: UsageResponse): Measure {
  if (n(r.total_cost_usd) > 0) {
    return 'cost';
  }
  return n(r.total_input_tokens) + n(r.total_output_tokens) > 0
    ? 'tokens'
    : 'requests';
}

const COUNT = new Intl.NumberFormat('en-US');

type Lookups = Pick<UsageBundle, 'services' | 'users' | 'roles' | 'apps'>;

function named(
  names: Map<number, string>,
  id: number,
  kind: string,
  none: string
): string {
  return id ? (names.get(id) ?? `${kind} #${id}`) : none;
}

export function serviceLabel(b: Lookups, id: number): string {
  const s = b.services.get(id);
  return s?.label || s?.name || `service #${id}`;
}
export const userLabel = (b: Lookups, id: number) =>
  named(b.users, id, 'user', 'Anonymous');
export const roleLabel = (b: Lookups, id: number) =>
  named(b.roles, id, 'role', 'No role');
export const appLabel = (b: Lookups, id: number) =>
  named(b.apps, id, 'app', 'No app');

/** Label of a member of a dimension by its key. */
export function memberLabel(
  b: Lookups,
  dim: Dimension | McpDimension,
  key: string
): string {
  switch (dim) {
    case 'service':
      return serviceLabel(b, +key);
    case 'user':
      return userLabel(b, +key);
    case 'role':
      return roleLabel(b, +key);
    case 'app':
      return appLabel(b, +key);
    default:
      return key;
  }
}

interface RawGroup {
  requests: number | string;
  input_tokens?: number | string;
  output_tokens?: number | string;
  cost_usd?: number | string;
  cost_per_1k_tokens?: number | string;
}

function row(key: string, label: string, r: RawGroup): UsageBarRow {
  return {
    key,
    label,
    requests: n(r.requests),
    input: n(r.input_tokens),
    output: n(r.output_tokens),
    costUsd: n(r.cost_usd),
    costPer1k: n(r.cost_per_1k_tokens),
    filterable: key !== '' && key !== '0',
  };
}

export function groupRows(b: UsageBundle): Record<Dimension, UsageBarRow[]> {
  const r = b.raw;
  const byId = (
    dim: Dimension,
    rows: RawGroup[] | undefined,
    id: (x: never) => number | null | undefined
  ) =>
    (rows ?? []).map(x => {
      const key = String(id(x as never) ?? 0);
      return row(key, memberLabel(b, dim, key), x);
    });
  return {
    model: (r.by_model ?? []).map(x =>
      row(x.model, `${x.model} (${x.provider})`, x)
    ),
    provider: (r.by_provider ?? []).map(x =>
      row(x.provider ?? '', x.provider ?? 'unknown', x)
    ),
    service: byId(
      'service',
      r.by_service,
      (x: { service_id?: number }) => x.service_id
    ),
    app: byId('app', r.by_app, (x: { app_id?: number | null }) => x.app_id),
    user: byId(
      'user',
      r.by_user,
      (x: { user_id?: number | null }) => x.user_id
    ),
    role: byId(
      'role',
      r.by_role,
      (x: { role_id?: number | null }) => x.role_id
    ),
    resource: (r.by_resource ?? []).map(x => row(x.resource, x.resource, x)),
  };
}

/** Points per member and day. Null where the server keeps no such series. */
export function dimensionPoints(
  r: UsageResponse,
  dim: Dimension,
  measure: Measure
): SeriesPoint[] | null {
  const rows: DimensionSeriesRowRaw[] | undefined = {
    model: r.series_by_model,
    provider: r.series_by_provider,
    user: r.series_by_user,
    app: r.series_by_app,
    service: undefined,
    role: undefined,
    resource: undefined,
  }[dim];
  return rows?.length
    ? rows.map(x => ({
        date: x.date,
        key: String(x.bucket),
        value: amount(x, measure),
      }))
    : null;
}

export function amount(x: RawGroup, measure: Measure): number {
  switch (measure) {
    case 'cost':
      return n(x.cost_usd);
    case 'tokens':
      return n(x.input_tokens) + n(x.output_tokens);
    default:
      return n(x.requests);
  }
}

function change(now: number, before: number | undefined, period: string) {
  if (!before) {
    return undefined;
  }
  const pct = ((now - before) / before) * 100;
  const size = Math.abs(pct);
  const text = size < 10 ? size.toFixed(1) : COUNT.format(Math.round(size));
  const sign = pct > 0 ? '+' : pct < 0 ? '−' : '';
  return `${sign}${text}% vs previous ${period}`;
}

function share(part: number): string {
  return part < 0.0005 ? '<0.1%' : `${(part * 100).toFixed(1)}%`;
}

function duration(ms: number): string {
  return ms < 1000 ? `${COUNT.format(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export function summaryCells(r: UsageResponse, slots: DaySlots): SummaryCell[] {
  const prev = r.previous;
  const period = r.period ?? '';
  const trend = (value: (b: UsageResponse['series'][number]) => number) =>
    sumBySlot(
      slots,
      (r.series ?? []).map(b => ({ date: b.date, value: value(b) }))
    );
  const requests = n(r.total_requests);
  const input = n(r.total_input_tokens);
  const output = n(r.total_output_tokens);
  const cost = n(r.total_cost_usd);
  const errors = n(r.errors);
  const partials = n(r.partials);

  return [
    {
      label: 'Estimated cost',
      value: formatUSD(cost),
      note:
        cost === 0 && input + output > 0
          ? 'No rates set for these models'
          : change(cost, prev?.total_cost_usd, period),
      trend: trend(b => n(b.cost_usd)),
    },
    {
      label: 'Requests',
      value: COUNT.format(requests),
      note: change(requests, prev?.total_requests, period),
      trend: trend(b => n(b.requests)),
    },
    {
      label: 'Input tokens',
      value: COUNT.format(input),
      note: change(input, prev?.total_input_tokens, period),
      trend: trend(b => n(b.input_tokens)),
    },
    {
      label: 'Output tokens',
      value: COUNT.format(output),
      note: change(output, prev?.total_output_tokens, period),
      trend: trend(b => n(b.output_tokens)),
    },
    {
      label: 'Failed',
      value: COUNT.format(errors),
      note:
        [
          errors && requests ? `${share(errors / requests)} of requests` : '',
          partials ? `${COUNT.format(partials)} cut off by the client` : '',
        ]
          .filter(Boolean)
          .join(', ') || undefined,
      trend: trend(b => n(b.errors)),
      failed: errors > 0,
    },
    {
      label: 'Median latency',
      value: duration(n(r.latency_p50_ms)),
      note: `95% under ${duration(n(r.latency_p95_ms))}, 99% under ${duration(n(r.latency_p99_ms))}`,
    },
  ];
}

/** What this console asked the MCP servers itself, to list and try tools. */
export function consoleTraffic(m: McpUsageResponse) {
  const rows = (m.by_client ?? []).filter(isConsoleRow);
  const sum = (value: (x: (typeof rows)[number]) => number | string) =>
    rows.reduce((all, x) => all + n(value(x)), 0);
  return {
    requests: sum(x => x.requests),
    bytes_in: sum(x => x.bytes_in),
    bytes_out: sum(x => x.bytes_out),
  };
}

export function mcpCells(m: McpUsageResponse): SummaryCell[] {
  const own = consoleTraffic(m);
  return [
    {
      label: 'Requests from clients',
      value: COUNT.format(Math.max(0, n(m.total_requests) - own.requests)),
      note: own.requests
        ? `${COUNT.format(own.requests)} more by this console`
        : undefined,
    },
    {
      label: 'Received',
      value: formatBytes(Math.max(0, n(m.total_bytes_in) - own.bytes_in)),
    },
    {
      label: 'Sent',
      value: formatBytes(Math.max(0, n(m.total_bytes_out) - own.bytes_out)),
    },
    {
      label: 'Average latency',
      value: duration(n(m.avg_duration_ms)),
      note: own.requests ? 'With this console' : undefined,
    },
  ];
}

export function mcpRows(b: UsageBundle): Record<McpDimension, UsageBarRow[]> {
  const m = b.mcp;
  const own = consoleTraffic(m);
  const row = (
    key: string,
    label: string,
    x: {
      requests: number | string;
      bytes_in?: number | string;
      bytes_out?: number | string;
    }
  ): UsageBarRow => ({
    key,
    label,
    requests: n(x.requests),
    input: n(x.bytes_in),
    output: n(x.bytes_out),
  });
  const id = (dim: McpDimension, value: number | null | undefined) => {
    const key = String(value ?? 0);
    return [key, memberLabel(b, dim, key)] as const;
  };
  return {
    client: [
      ...(m.by_client ?? [])
        .filter(x => !isConsoleRow(x))
        .map(x =>
          row(
            x.client_id ?? x.client_name ?? '',
            x.client_name || x.client_id || '',
            x
          )
        ),
      ...(own.requests ? [row('console', 'This console', own)] : []),
    ],
    tool: (m.by_tool ?? []).map(x => row(x.tool_name, x.tool_name, x)),
    user: (m.by_user ?? []).map(x => row(...id('user', x.user_id), x)),
    service: (m.by_service ?? []).map(x =>
      row(...id('service', x.service_id), x)
    ),
    app: (m.by_app ?? []).map(x => row(...id('app', x.app_id), x)),
    method: (m.by_method ?? []).map(x => row(x.method, x.method, x)),
  };
}

/** Failure causes as the server classifies them, and where to look. */
const CAUSES: Record<string, [label: string, check: string]> = {
  timeout: ['Timeout', 'The provider did not answer'],
  rate_limit: ['Rate limited', 'The provider quota is used up'],
  auth: ['Rejected API key', 'Check the key on the connection'],
  model_not_found: ['Unknown model', 'Check the model name on the connection'],
  context_overflow: ['Context too long', 'The prompt exceeds the model limit'],
  connectivity: ['Provider unreachable', 'Check the base URL and the network'],
  provider_5xx: ['Provider error (5xx)', 'The fault is at the provider'],
  provider_4xx: ['Refused request (4xx)', 'The provider rejected the request'],
  other: ['Other', ''],
  unknown: ['No error message', ''],
};

export interface FailureRow {
  key: string;
  label: string;
  check: string;
  count: number;
}

export function failureRows(r: UsageResponse): FailureRow[] {
  return (r.by_error_class ?? []).map(x => {
    const [label, check] = CAUSES[x.class] ?? [x.class, ''];
    return { key: x.class, label, check, count: n(x.count) };
  });
}
