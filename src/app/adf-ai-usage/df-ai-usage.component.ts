import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { Subscription } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { DfEmptyStateComponent } from 'src/app/shared/components/df-empty-state/df-empty-state.component';
import { ROUTES } from 'src/app/shared/types/routes';
import { DfAiBudgetsLinkComponent } from '../adf-ai-budgets/df-ai-budgets-link.component';
import { DfColumnsChartComponent } from './components/df-columns-chart/df-columns-chart.component';
import { DfCostEstimatorComponent } from './components/df-cost-estimator/df-cost-estimator.component';
import {
  DfExpensiveCallsComponent,
  ExpensiveCallRow,
} from './components/df-expensive-calls/df-expensive-calls.component';
import { DfTaskEstimatorComponent } from './components/df-task-estimator/df-task-estimator.component';
import {
  DfUsageBarsComponent,
  UsageBarRow,
} from './components/df-usage-bars/df-usage-bars.component';
import {
  DfUsageSummaryComponent,
  SummaryCell,
} from './components/df-usage-summary/df-usage-summary.component';
import {
  BudgetRowRaw,
  TimeRange,
  UsageBundle,
  UsageFilters,
  UsageService,
  createEmptyFilters,
  n,
} from './services/usage.service';
import { ProviderRates } from './types/usage';
import { DaySlots, daySlots, slotUnit } from './utils/calendar-date';
import {
  ChartSeries,
  OTHER_COLOR,
  SERIES_COLORS,
  stackSeries,
  sumBySlot,
} from './utils/chart-series';
import { formatUSD, ratesFromBundle } from './utils/cost';
import {
  DIMENSIONS,
  Dimension,
  FailureRow,
  MCP_DIMENSIONS,
  McpDimension,
  amount,
  appLabel,
  dimensionPoints,
  failureRows,
  groupRows,
  mcpCells,
  mcpRows,
  measureOf,
  memberLabel,
  serviceLabel,
  summaryCells,
  userLabel,
} from './utils/usage-view';

interface ActiveFilterChip {
  dimension: keyof UsageFilters;
  value: string | number;
  label: string;
}

interface FilterOption {
  value: string | number;
  label: string;
}

/** over = past the cap, risk = heading past it or 80% used. */
export type BudgetStatus = 'ok' | 'risk' | 'over';

export interface BudgetRow {
  serviceId: number;
  label: string;
  status: BudgetStatus;
  spent: string;
  cap: string;
  note: string;
  /** Percent of the bar: spent so far, and the projected rest. */
  spentWidth: number;
  projectedWidth: number;
}

interface Chart {
  title: string;
  unit: 'usd' | 'count';
  slots: DaySlots;
  series: ChartSeries[];
}

const FILTERS: { key: keyof UsageFilters; label: string }[] = [
  { key: 'provider', label: 'Provider' },
  { key: 'service_id', label: 'Connection' },
  { key: 'model', label: 'Model' },
  { key: 'app_id', label: 'App' },
  { key: 'user_id', label: 'User' },
  { key: 'role_id', label: 'Role' },
  { key: 'resource', label: 'Endpoint' },
  { key: 'status', label: 'Status' },
];

const CHIP_NAMES: Record<keyof UsageFilters, string> = {
  provider: 'provider',
  service_id: 'connection',
  model: 'model',
  app_id: 'app',
  user_id: 'user',
  role_id: 'role',
  resource: 'endpoint',
  status: 'status',
};

const MEASURE_NAMES = {
  cost: 'Cost',
  tokens: 'Tokens',
  requests: 'Requests',
} as const;

@Component({
  selector: 'df-ai-usage',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatChipsModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    DfAiBudgetsLinkComponent,
    DfColumnsChartComponent,
    DfCostEstimatorComponent,
    DfDisclosureComponent,
    DfEmptyStateComponent,
    DfExpensiveCallsComponent,
    DfTaskEstimatorComponent,
    DfUsageBarsComponent,
    DfUsageSummaryComponent,
  ],
  templateUrl: './df-ai-usage.component.html',
  styleUrls: ['./df-ai-usage.component.scss'],
})
export class DfAiUsageComponent implements OnInit, OnDestroy {
  private api = inject(UsageService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private request?: Subscription;

  readonly filterFields = FILTERS;
  readonly dimensions = DIMENSIONS;
  readonly mcpDimensions = MCP_DIMENSIONS;
  readonly otherColor = OTHER_COLOR;

  loading = true;
  errorMessage: string | null = null;
  bundle: UsageBundle | null = null;
  range: TimeRange = '7d';
  filters: UsageFilters = createEmptyFilters();

  // Everything the template shows is computed once per load, not per change
  // detection: the children are OnPush and redraw when a reference changes.
  totalRequests = 0;
  cells: SummaryCell[] = [];
  budgets: BudgetRow[] = [];
  budgetDay = '';
  dimension: Dimension = 'model';
  chart: Chart | null = null;
  chartTitle = '';
  rows: UsageBarRow[] = [];
  colors: Record<string, string> = {};
  selected: (string | number)[] = [];
  highlight: string | null = null;
  tokens: Chart | null = null;
  tokenKeys: { label: string; color: string; total: number }[] = [];
  failures: FailureRow[] = [];
  calls: ExpensiveCallRow[] = [];
  callsTitle = '';
  providers: UsageBarRow[] = [];
  defaultRates: Record<string, ProviderRates> = {};

  mcpRequests = 0;
  mcpCells: SummaryCell[] = [];
  mcpDimension: McpDimension = 'client';
  mcpRows: UsageBarRow[] = [];

  /** Only while there is something to filter, or a filter to take back. */
  showFilters = false;
  /** Small screens only: the filter fields start folded. */
  filtersOpen = false;
  options: Record<keyof UsageFilters, FilterOption[]> = {
    provider: [],
    service_id: [],
    model: [],
    app_id: [],
    user_id: [],
    role_id: [],
    resource: [],
    status: [
      { value: 'success', label: 'success' },
      { value: 'error', label: 'error' },
      { value: 'partial', label: 'partial' },
    ],
  };
  activeChips: ActiveFilterChip[] = [];
  emptyAction = '';

  private groups: Record<Dimension, UsageBarRow[]> | null = null;
  private mcpGroups: Record<McpDimension, UsageBarRow[]> | null = null;
  private colorMemory = new Map<Dimension, Map<string, string>>();

  ngOnInit(): void {
    // Deep link: /ai/usage?service_id=<id> opens with that service selected
    // in the Connection filter.
    const id = Number(this.route.snapshot.queryParamMap.get('service_id'));
    if (Number.isInteger(id) && id > 0) {
      this.filters = { ...this.filters, service_id: [id] };
    }
    this.refresh();
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  refresh(): void {
    this.loading = true;
    // Only the last question counts: a slow answer to an earlier range or
    // filter must not replace it.
    this.request?.unsubscribe();
    this.request = this.api
      .loadAll(this.range, this.filters)
      .pipe(finalize(() => (this.loading = false)))
      .subscribe(bundle => {
        this.bundle = bundle;
        this.errorMessage = bundle.failed ? 'Usage could not be loaded.' : null;
        this.recomputeViews(bundle);
      });
  }

  setRange(range: TimeRange): void {
    this.range = range;
    this.refresh();
  }

  setDimension(dimension: Dimension): void {
    this.dimension = dimension;
    this.highlight = null;
    this.buildBreakdown();
  }

  setMcpDimension(dimension: McpDimension): void {
    this.mcpDimension = dimension;
    this.mcpRows = this.mcpGroups?.[dimension] ?? [];
  }

  /** A click on a member of the breakdown adds or removes it as a filter. */
  drill(row: UsageBarRow): void {
    const key = this.dimensionFilter();
    this.toggleFilter(key, key.endsWith('_id') ? Number(row.key) : row.key);
  }

  toggleFilter(dimension: keyof UsageFilters, value: string | number): void {
    const list = this.filters[dimension] as (string | number)[];
    this.filters = {
      ...this.filters,
      [dimension]: list.includes(value)
        ? list.filter(v => v !== value)
        : [...list, value],
    };
    this.refresh();
  }

  onSelectChange(key: keyof UsageFilters, next: (string | number)[]): void {
    this.filters = { ...this.filters, [key]: next };
    this.refresh();
  }

  removeChip(chip: ActiveFilterChip): void {
    this.toggleFilter(chip.dimension, chip.value);
  }

  clearFilters(): void {
    this.filters = createEmptyFilters();
    this.refresh();
  }

  onEmptyAction(): void {
    if (this.activeChips.length) {
      this.clearFilters();
    } else if (this.hasConnection()) {
      this.router.navigate(['/', ROUTES.AI, ROUTES.AI_CHAT_UI]);
    } else {
      this.router.navigate([
        '/',
        ROUTES.AI,
        ROUTES.AI_CONNECTIONS,
        ROUTES.CREATE,
      ]);
    }
  }

  trackByKey(_: number, item: { key: string }): string {
    return item.key;
  }

  trackByLabel(_: number, item: { label: string }): string {
    return item.label;
  }

  trackBudget(_: number, b: BudgetRow): number {
    return b.serviceId;
  }

  trackOption(_: number, o: FilterOption): string | number {
    return o.value;
  }

  trackChip(_: number, chip: ActiveFilterChip): string {
    return `${chip.dimension}:${chip.value}`;
  }

  private recomputeViews(bundle: UsageBundle): void {
    const r = bundle.raw;
    const slots = daySlots(
      (r.series ?? []).map(b => b.date),
      r.since,
      r.period
    );
    const cost = n(r.total_cost_usd);
    this.totalRequests = n(r.total_requests);
    this.groups = groupRows(bundle);
    this.cells = summaryCells(r, slots);
    this.failures = failureRows(r);
    this.calls = this.toCalls(bundle);
    // The server ranks by cost, then newest. Without prices that is a list
    // of the latest calls.
    this.callsTitle = cost > 0 ? 'Most expensive calls' : 'Latest calls';
    this.providers = this.groups.provider;
    this.defaultRates = ratesFromBundle(r.default_rates);
    this.budgets = this.toBudgets(r.budgets ?? [], bundle);
    this.budgetDay = r.budgets?.length
      ? `Day ${r.budgets[0].days_into_month} of ${r.budgets[0].days_in_month}`
      : '';
    this.buildTokens(bundle, slots);
    this.buildBreakdown();

    this.mcpGroups = mcpRows(bundle);
    this.mcpRequests = n(bundle.mcp.total_requests);
    this.mcpCells = mcpCells(bundle.mcp);
    this.mcpRows = this.mcpGroups[this.mcpDimension];

    this.collectOptions(bundle);
    this.activeChips = this.buildChips(bundle);
    this.showFilters = this.totalRequests > 0 || this.activeChips.length > 0;
    this.emptyAction = this.activeChips.length
      ? 'Clear filters'
      : this.hasConnection()
        ? 'Open chat'
        : 'Connect a model';
  }

  /** Chart and table for the dimension in view. */
  private buildBreakdown(): void {
    const { bundle, dimension, groups } = this;
    if (!bundle || !groups) {
      return;
    }
    const r = bundle.raw;
    const measure = measureOf(r);
    const slots = daySlots(
      (r.series ?? []).map(b => b.date),
      r.since,
      r.period
    );
    const points = dimensionPoints(r, dimension, measure);
    const title = `${MEASURE_NAMES[measure]} per ${slotUnit(slots)}`;
    let memory = this.colorMemory.get(dimension);
    if (!memory) {
      this.colorMemory.set(dimension, (memory = new Map()));
    }
    // Role, connection and endpoint have no series of their own on the
    // server: one ink column with the total per day.
    const series = points
      ? stackSeries(
          slots,
          points,
          key => memberLabel(bundle, dimension, key),
          memory
        )
      : [
          {
            key: 'total',
            label: MEASURE_NAMES[measure],
            color: SERIES_COLORS[0],
            values: sumBySlot(
              slots,
              (r.series ?? []).map(b => ({
                date: b.date,
                value: amount(b, measure),
              }))
            ),
          },
        ];
    this.chartTitle = title;
    this.chart = slots.count
      ? { title, unit: measure === 'cost' ? 'usd' : 'count', slots, series }
      : null;
    this.colors = points
      ? Object.fromEntries(series.map(s => [s.key, s.color]))
      : {};
    this.rows = groups[dimension];
    this.selected = this.filters[this.dimensionFilter()];
  }

  /** The table row under the pointer, as a layer of the chart. */
  setHighlight(key: string | null): void {
    this.highlight = key !== null && this.colors[key] ? key : null;
  }

  private buildTokens(bundle: UsageBundle, slots: DaySlots): void {
    const r = bundle.raw;
    const layers = [
      { label: 'Input', total: n(r.total_input_tokens), field: 'input_tokens' },
      {
        label: 'Output',
        total: n(r.total_output_tokens),
        field: 'output_tokens',
      },
    ] as const;
    this.tokenKeys = layers.map((l, i) => ({
      label: l.label,
      color: SERIES_COLORS[i],
      total: l.total,
    }));
    this.tokens =
      slots.count && layers[0].total + layers[1].total > 0
        ? {
            title: `Tokens per ${slotUnit(slots)}`,
            unit: 'count',
            slots,
            series: layers.map((l, i) => ({
              key: l.label,
              label: l.label,
              color: SERIES_COLORS[i],
              values: sumBySlot(
                slots,
                (r.series ?? []).map(b => ({
                  date: b.date,
                  value: n(b[l.field]),
                }))
              ),
            })),
          }
        : null;
  }

  /** Budgets are kept per connection, so only that filter narrows them. */
  private toBudgets(rows: BudgetRowRaw[], bundle: UsageBundle): BudgetRow[] {
    const only = this.filters.service_id;
    return rows
      .filter(b => !only.length || only.includes(b.service_id))
      .map(b => {
        const cap = n(b.monthly_budget_usd);
        const spent = n(b.spent_month_usd);
        const projected = n(b.projected_month_end_usd);
        const status: BudgetStatus =
          spent >= cap
            ? 'over'
            : !b.on_track || projected >= cap || spent >= cap * 0.8
              ? 'risk'
              : 'ok';
        const spentWidth = cap > 0 ? Math.min(100, (spent / cap) * 100) : 100;
        const end = cap > 0 ? Math.min(100, (projected / cap) * 100) : 100;
        const note =
          status === 'over'
            ? `Over by ${formatUSD(spent - cap)}`
            : projected > cap
              ? `Heading for ${formatUSD(projected)}, ${formatUSD(projected - cap)} over`
              : `Heading for ${formatUSD(projected)}`;
        return {
          serviceId: b.service_id,
          label: serviceLabel(bundle, b.service_id),
          status,
          spent: formatUSD(spent),
          cap: formatUSD(cap),
          note,
          spentWidth,
          projectedWidth: Math.max(0, end - spentWidth),
        };
      });
  }

  private toCalls(bundle: UsageBundle): ExpensiveCallRow[] {
    return (bundle.raw.most_expensive_calls ?? []).map(c => ({
      id: c.id,
      provider: c.provider,
      model: c.model,
      resource: c.resource,
      userLabel: userLabel(bundle, c.user_id ?? 0),
      appLabel: appLabel(bundle, c.app_id ?? 0),
      serviceLabel: serviceLabel(bundle, c.service_id),
      inputTokens: n(c.input_tokens),
      outputTokens: n(c.output_tokens),
      costUsd: n(c.cost_usd),
      latencyMs: n(c.latency_ms),
      status: c.status,
      createdAt: c.created_at,
    }));
  }

  /**
   * Providers, models and endpoints are only known from the usage itself, and
   * a filtered answer names just the ones that match. Options seen before
   * stay, so a second value can be added.
   */
  private collectOptions(bundle: UsageBundle): void {
    const r = bundle.raw;
    const merge = (
      key: 'provider' | 'model' | 'resource',
      values: (string | undefined)[]
    ) => {
      const all = new Set([
        ...this.options[key].map(o => o.value as string),
        ...values.filter((v): v is string => !!v),
      ]);
      this.options[key] = [...all]
        .sort((a, b) => a.localeCompare(b))
        .map(v => ({ value: v, label: v }));
    };
    merge(
      'provider',
      (r.by_provider ?? []).map(x => x.provider)
    );
    merge(
      'model',
      (r.by_model ?? []).map(x => x.model)
    );
    merge(
      'resource',
      (r.by_resource ?? []).map(x => x.resource)
    );
    const byLabel = (entries: Iterable<[number, string]>) =>
      Array.from(entries, ([value, label]) => ({ value, label })).sort((a, b) =>
        a.label.localeCompare(b.label)
      );
    this.options.service_id = byLabel(
      Array.from(bundle.services.values(), s => [s.id, s.label || s.name])
    );
    this.options.user_id = byLabel(bundle.users);
    this.options.role_id = byLabel(bundle.roles);
    this.options.app_id = byLabel(bundle.apps);
  }

  private buildChips(bundle: UsageBundle): ActiveFilterChip[] {
    const names: Partial<Record<keyof UsageFilters, Map<number, string>>> = {
      user_id: bundle.users,
      role_id: bundle.roles,
      app_id: bundle.apps,
    };
    return FILTERS.flatMap(({ key }) =>
      (this.filters[key] as (string | number)[]).map(value => {
        const service = bundle.services.get(Number(value));
        const name = !key.endsWith('_id')
          ? value
          : ((key === 'service_id'
              ? service?.label || service?.name
              : names[key]?.get(Number(value))) ?? `#${value}`);
        return {
          dimension: key,
          value,
          label: `${CHIP_NAMES[key]}: ${name}`,
        };
      })
    );
  }

  private dimensionFilter(): keyof UsageFilters {
    return (DIMENSIONS.find(d => d.key === this.dimension) ?? DIMENSIONS[0])
      .filter;
  }

  private hasConnection(): boolean {
    return [...(this.bundle?.services.values() ?? [])].some(
      s => s.type === 'ai_connection'
    );
  }
}
