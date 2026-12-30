import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
  TestRequest,
} from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { DfAiUsageComponent } from './df-ai-usage.component';
import { Dimension } from './utils/usage-view';

type Reply = { body: unknown } | { status: number };

const USAGE_URL = '/_internal/ai/usage';
const MCP_URL = '/_internal/ai/mcp-usage';

/**
 * A row exactly as df-ai's UsageAggregator returns it for the "Other"
 * bucket of series_by_user / series_by_app (captured from a running stack):
 * the Eloquent model is cast with `(array)`, so the row is the model's
 * internals and has no `date`, `bucket` or `cost_usd` of its own.
 */
const MALFORMED_OTHER_ROW = {
  '\u0000*\u0000connection': 'mysql',
  '\u0000*\u0000table': 'ai_usage_log',
  incrementing: true,
  exists: true,
  '\u0000*\u0000attributes': {
    date: '2026-11-03',
    requests: 143,
    input_tokens: '87334',
    output_tokens: '44961',
    cost_usd: '4.217400',
    bucket: '__other__',
  },
  timestamps: false,
};

const seriesRow = (date: string, bucket: string | number, cost: number) => ({
  date,
  bucket,
  requests: 10,
  input_tokens: 1000,
  output_tokens: 500,
  cost_usd: cost,
});

/** A populated week, with the malformed "Other" rows the backend emits. */
const POPULATED = {
  period: '7d',
  since: '2026-11-02T00:00:00+00:00',
  total_requests: 506,
  total_input_tokens: 291894,
  total_output_tokens: 140958,
  total_cost_usd: 13.73,
  errors: 17,
  partials: 0,
  avg_latency_ms: 14265,
  latency_p50_ms: 10378,
  latency_p95_ms: 34152,
  latency_p99_ms: 93012,
  by_service: [
    { service_id: 268, requests: 506, input_tokens: 291894, cost_usd: 13.73 },
  ],
  by_user: [
    { user_id: null, requests: 505 },
    { user_id: 1, requests: 1 },
  ],
  by_role: [{ role_id: 234, requests: 284 }],
  by_app: [{ app_id: 225, requests: 280 }],
  by_provider: [{ provider: 'openai_compatible', requests: 500 }],
  by_model: [
    {
      model: 'qwen3',
      provider: 'openai_compatible',
      requests: 500,
      input_tokens: 263747,
      output_tokens: 140958,
      cost_usd: 13.73,
      cost_per_1k_tokens: 0.0339,
    },
  ],
  by_resource: [{ resource: 'chat', requests: 22 }],
  by_error_class: [{ class: 'timeout', count: 17 }],
  series: [
    {
      date: '2026-11-03',
      requests: 143,
      input_tokens: 87334,
      output_tokens: 44961,
      cost_usd: 4.21,
      errors: '2',
    },
    {
      date: '2026-11-04',
      requests: 116,
      input_tokens: 60025,
      output_tokens: 38762,
      cost_usd: 3.52,
      errors: '0',
    },
  ],
  series_by_model: [
    seriesRow('2026-11-03', 'qwen3', 4.21),
    seriesRow('2026-11-04', 'qwen3', 3.52),
  ],
  series_by_provider: [
    seriesRow('2026-11-03', 'openai_compatible', 4.21),
    seriesRow('2026-11-04', 'openai_compatible', 3.52),
  ],
  series_by_user: [
    seriesRow('2026-11-06', 1, 0.00074),
    MALFORMED_OTHER_ROW,
    MALFORMED_OTHER_ROW,
  ],
  series_by_app: [
    seriesRow('2026-11-03', 225, 2.47),
    seriesRow('2026-11-04', 225, 1.15),
    MALFORMED_OTHER_ROW,
  ],
  most_expensive_calls: [
    {
      id: 3051,
      service_id: 268,
      user_id: null,
      role_id: 234,
      app_id: 225,
      provider: 'openai_compatible',
      model: 'qwen3',
      resource: 'openai_compat',
      input_tokens: 1129,
      output_tokens: 1437,
      cost_usd: 0.1088,
      latency_ms: 66155,
      status: 'success',
      created_at: '2026-11-04T09:45:19.000000Z',
    },
  ],
  filters: [],
  budgets: [],
  default_rates: {},
};

/** MCP traffic in the same window, as df-ai's /mcp-usage returns it. */
const MCP_POPULATED = {
  period: '7d',
  since: '2026-11-02T00:00:00+00:00',
  total_requests: 12,
  total_bytes_in: 3400,
  total_bytes_out: 9100,
  errors: 0,
  avg_duration_ms: 42,
  by_service: [
    { service_id: 7, requests: 12, bytes_in: 3400, bytes_out: 9100 },
  ],
  by_user: [{ user_id: 1, requests: 12, bytes_in: 3400, bytes_out: 9100 }],
  by_role: [],
  by_app: [],
  by_client: [
    {
      client_id: 'claude-desktop',
      client_name: 'Claude Desktop',
      requests: 12,
      bytes_in: 3400,
      bytes_out: 9100,
    },
  ],
  by_tool: [
    { tool_name: 'get_tables', requests: 12, bytes_in: 3400, bytes_out: 9100 },
  ],
  by_method: [{ method: 'tools/call', requests: 12 }],
  series: [],
};

describe('DfAiUsageComponent data states', () => {
  let fixture: ComponentFixture<DfAiUsageComponent>;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfAiUsageComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
      ],
      providers: [provideRouter([])],
    });
    fixture = TestBed.createComponent(DfAiUsageComponent);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const el = (): HTMLElement => fixture.nativeElement;
  const count = (selector: string) => el().querySelectorAll(selector).length;

  function answer(req: TestRequest, reply: Reply): void {
    if ('status' in reply) {
      req.flush(
        { error: { message: 'boom' } },
        {
          status: reply.status,
          statusText: 'Server Error',
        }
      );
    } else {
      req.flush(reply.body as object);
    }
  }

  /** First render, then answer the usage, MCP usage and lookup requests. */
  function load(usage: Reply, mcp: Reply = usage, lookups?: Reply): void {
    fixture.detectChanges();
    for (const req of http.match(r => r.url.startsWith('/api/v2/system/'))) {
      answer(req, lookups ?? { body: { resource: [] } });
    }
    answer(
      http.expectOne(r => r.url === USAGE_URL),
      usage
    );
    answer(
      http.expectOne(r => r.url === MCP_URL),
      mcp
    );
    fixture.detectChanges();
  }

  function expectEmptyState(): void {
    expect(count('.usage__loading')).toBe(0);
    expect(count('.usage__error')).toBe(0);
    expect(count('.usage__empty')).toBe(1);
    expect(el().textContent).toContain('No AI requests in this period');
    expect(count('df-columns-chart')).toBe(0);
    expect(el().textContent).not.toMatch(/NaN|undefined/);
  }

  it('says that usage could not be loaded and retries', () => {
    expect(() =>
      load({ status: 500 }, { status: 500 }, { status: 500 })
    ).not.toThrow();
    expect(el().querySelector('.usage__error')?.textContent).toContain(
      'Usage could not be loaded'
    );
    expect(count('.usage__empty')).toBe(0);
    expect(el().textContent).not.toMatch(/NaN|undefined/);

    el().querySelector<HTMLButtonElement>('.usage__error button')?.click();
    load({ body: POPULATED });
    expect(count('.usage__error')).toBe(0);
    expect(count('df-usage-summary')).toBe(1);
  });

  it('keeps the page while a refresh is loading', () => {
    load({ body: POPULATED });
    const chart = el().querySelector('df-columns-chart');

    fixture.componentInstance.refresh();
    fixture.detectChanges();
    expect(count('.usage__loading')).toBe(0);
    expect(count('.usage__body--stale')).toBe(1);

    load({ body: POPULATED });
    expect(count('.usage__body--stale')).toBe(0);
    expect(el().querySelector('df-columns-chart')).toBe(chart);
  });

  it('drops the answer to an earlier range', () => {
    fixture.detectChanges();
    const first = http.expectOne(r => r.url === USAGE_URL);
    fixture.componentInstance.setRange('30d');
    expect(first.cancelled).toBe(true);
    http.match(r => r.url === MCP_URL);
    http.match(r => r.url.startsWith('/api/v2/system/'));
    const second = http.expectOne(r => r.url === USAGE_URL);
    expect(second.request.params.get('period')).toBe('30d');
  });

  // Regression: recomputeViews read r.by_provider[0] unguarded, so a
  // response without that list threw inside the subscriber and left the
  // page body blank (no data, no empty state, no error).
  it('shows the empty state for a response with no fields at all', () => {
    expect(() => load({ body: {} })).not.toThrow();
    expectEmptyState();
  });

  // Regression: a 200 whose body is '' or 'null' reached the template as
  // bundle.raw = null, and `bundle.raw.total_requests` threw on every change
  // detection, so the page stayed blank below the filters. Angular's XHR
  // backend parses both bodies to null; HttpTestingController hands the
  // flushed value over untouched, so null stands in for both here, and ''
  // and [] (a PHP empty array) cover the other non-object payloads.
  it.each([
    ["'' or 'null' (parsed to null)", null],
    ['an unparsed empty string', ''],
    ['an empty JSON array', []],
  ])('shows the empty state for a 200 whose body is %s', (_label, body) => {
    expect(() => load({ body })).not.toThrow();
    expectEmptyState();
  });

  // Same regression: the null usage body also made recomputeViews bail out
  // before building the MCP views, hiding real MCP traffic.
  it('offers filters only for AI requests, or to take a filter back', () => {
    load({ body: null }, { body: MCP_POPULATED });
    expect(count('.usage__filter-field')).toBe(0);

    fixture.componentInstance.toggleFilter('status', 'error');
    http.expectOne(r => r.url === USAGE_URL).flush(null);
    http.expectOne(r => r.url === MCP_URL).flush(null);
    http.match(() => true).forEach(r => r.flush({ resource: [] }));
    fixture.detectChanges();
    expect(count('.usage__filter-field')).toBe(8);
  });

  it('still shows MCP traffic when the AI usage body is null', () => {
    expect(() => load({ body: null }, { body: MCP_POPULATED })).not.toThrow();
    expectEmptyState();
    expect(count('.usage__mcp-summary')).toBe(1);
    expect(el().querySelector('.usage__mcp-summary')?.textContent).toContain(
      '12'
    );
  });

  it('keeps the look-ups of this console apart from the clients', () => {
    load(
      { body: null },
      {
        body: {
          ...MCP_POPULATED,
          total_requests: 20,
          by_client: [
            ...MCP_POPULATED.by_client,
            { client_id: null, client_name: 'admin', requests: 8 },
          ],
        },
      }
    );
    const summary = el().querySelector('.usage__mcp-summary')?.textContent;
    expect(summary).toContain('12');
    expect(summary).toContain('8 more by this console');
    expect(
      el().querySelector('.usage__mcp df-usage-bars')?.textContent
    ).toContain('This console');
  });

  // A body that is an object but misses fields is passed through as before,
  // not swapped for the zeroed fallback.
  it('renders the dashboard for a partial response', () => {
    expect(() =>
      load({ body: { total_requests: 3, by_model: [] } }, { body: {} })
    ).not.toThrow();
    expect(count('.usage__empty')).toBe(0);
    expect(count('df-usage-summary')).toBe(1);
  });

  // Regression: the chart by user threw "Cannot read properties of undefined
  // (reading 'slice')" on the undated Other rows. The throw came out of
  // change detection, so the panels below the chart never rendered.
  it('renders every panel when the series carry undated rows', () => {
    expect(() => load({ body: POPULATED })).not.toThrow();

    expect(count('.usage__empty')).toBe(0);
    const dimensions: Dimension[] = [
      'model',
      'provider',
      'user',
      'app',
      'service',
    ];
    for (const dimension of dimensions) {
      fixture.componentInstance.setDimension(dimension);
      fixture.detectChanges();
      const panel = el().querySelector('.usage__breakdown');
      // Every dimension still draws its dated rows.
      expect(panel?.querySelector('svg > path')?.getAttribute('d')).toMatch(
        /^M/
      );
      expect(panel?.querySelectorAll('tbody tr').length).toBeGreaterThan(0);
      expect(panel?.textContent).not.toMatch(/NaN|undefined/);
    }
    // Panels after the chart that used to throw.
    expect(count('df-expensive-calls .exp__table tbody tr')).toBe(1);
    el()
      .querySelectorAll<HTMLButtonElement>('.disclosure__header')
      .forEach(header => header.click());
    fixture.detectChanges();
    expect(count('df-cost-estimator tbody tr')).toBe(1);
    expect(count('df-task-estimator')).toBe(1);
  });

  it('filters by a member of the breakdown and marks it', () => {
    load({ body: POPULATED });
    const name = () =>
      el().querySelector<HTMLButtonElement>('.usage__breakdown tbody button');
    expect(name()?.getAttribute('aria-pressed')).toBe('false');
    name()?.click();
    const request = http.expectOne(r => r.url === USAGE_URL).request;
    expect(request.params.getAll('model')).toEqual(['qwen3']);
    expect(fixture.componentInstance.filters.model).toEqual(['qwen3']);
    http.match(() => true);
  });
});
