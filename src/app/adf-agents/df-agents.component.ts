import { CommonModule, Location } from '@angular/common';
import { HttpClient, HttpContext } from '@angular/common/http';
import {
  Component,
  OnDestroy,
  OnInit,
  TemplateRef,
  ViewChild,
  inject,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import {
  MatSlideToggleChange,
  MatSlideToggleModule,
} from '@angular/material/slide-toggle';
import { Params, Router, RouterLink } from '@angular/router';
import { TranslocoModule, TranslocoService } from '@ngneat/transloco';
import {
  ExpensiveCallRowRaw,
  TimeRange,
  UsageBundle,
  UsageService,
  n,
} from '../adf-ai-usage/services/usage.service';
import { formatUSD } from '../adf-ai-usage/utils/cost';
import {
  Light,
  SentAlert,
  alertState,
  statusOf,
  eventLabel,
  reasonOf,
} from '../adf-alerts/alert-text';
import {
  Observable,
  Subscription,
  catchError,
  combineLatest,
  forkJoin,
  map,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';
import type { Call, Page } from '../shared/calls/calls.types';
import { DfCallsService } from '../shared/calls/df-calls.service';
import { inText } from '../shared/calls/when';
import { clock } from '../adf-apps/key-control/key-state';
import { DfDisclosureComponent } from '../shared/components/df-disclosure/df-disclosure.component';
import { AiAgent, aiAgents } from '../shared/access/ai-agents';
import {
  DfAiAgentsService,
  McpServer,
} from '../shared/access/df-ai-agents.service';
import { DfStopAgentService } from '../shared/calls/df-stop-agent.service';
import { DfAlertComponent } from '../shared/components/df-alert/df-alert.component';
import { DfConfirmDialogComponent } from '../shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { DfEmptyStateComponent } from '../shared/components/df-empty-state/df-empty-state.component';
import { DfPageHeaderComponent } from '../shared/components/df-page-header/df-page-header.component';
import { DfScopeMapComponent } from '../shared/components/df-scope-map/df-scope-map.component';
import { DF_DIALOG } from '../shared/constants/dialog';
import { ROUTES } from '../shared/types/routes';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { normalizeError } from '../shared/utilities/app-error';
import { dialogOpener } from '../shared/utilities/dialog-opener';
import { keepRowFocus } from '../shared/utilities/keep-row-focus';
import { silent, toastOff } from '../shared/utilities/http-contexts';

// /api responses arrive camelCase (caseInterceptor). /_internal/alerts/log is
// not under /api, so AgentLogRow stays snake_case.
export type Agent = {
  id: number;
  name: string;
  description: string | null;
  ownerId: number | null;
  roleId: number | null;
  apiKey: string;
  keyTtlHours: number;
  keyIssuedAt: string | null;
  lastActiveAt: string | null;
  isActive: boolean;
};
export type AccessRequest = {
  id: number;
  agentId: number;
  requestedServices: string[];
  requestedOperations: string[];
  note: string | null;
  status: string;
  resolvedAt: string | null;
};
type Named = { id: number; name: string };
type AgentLogRow = SentAlert & { id: number };
type AgentAlert = {
  id: number;
  time: string;
  event: string;
  state: string;
  light: Light;
  reason: string;
};
type KeyState = 'active' | 'expired' | 'revoked';

/** An agent with its lookups resolved, built once per data load. */
type AgentRow = Agent & {
  role: string;
  owner: string;
  state: KeyState;
  maskedKey: string;
  requests: number;
};

/** One metered call, 1:1 from `most_expensive_calls`: the endpoint returns the
 *  costliest calls of the window, not every call. */
type CallRow = {
  id: number;
  provider: string;
  model: string;
  resource: string;
  serviceLabel: string;
  userLabel: string;
  roleId: number | null;
  roleLabel: string | null;
  appLabel: string | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  status: string;
  createdAt: string;
  ok: boolean;
};
type StatusFilter = 'all' | 'ok' | 'error';

const RANGES: TimeRange[] = ['24h', '7d', '30d', 'all'];
const POLL_MS = 20000;
const AGENTS = '/api/v2/agents/agents';
const REQUESTS = '/api/v2/agents/requests';

const NEWEST = 100;
const WEEK_MS = 7 * 86_400_000;

const systemServers = (servers: McpServer[]): AiAgent[] =>
  aiAgents(
    servers.map(({ id, name, label, isActive }) => ({
      id,
      name,
      label,
      active: isActive !== false,
      exposed: [],
    })),
    [],
    []
  );

/** What a connected agent did lately. */
interface Did {
  /** Empty when it never called. */
  last: string;
  /** Refused in seven days; "4+" when older ones were not read. */
  refused: string;
}

function didOf({ rows, before }: Page<Pick<Call, 'at' | 'outcome'>>): Did {
  const since = Date.now() - WEEK_MS;
  const week = rows.filter(({ at }) => at.getTime() >= since);
  const refused = week.filter(({ outcome }) => outcome === 'refused').length;
  const more = before !== null && week.length === rows.length;
  return {
    last: rows.length ? inText(rows[0].at) : '',
    refused: more ? `≥ ${refused}` : refused ? `${refused}` : '',
  };
}

/**
 * Agents: requests waiting for a decision, the agents with their role and
 * key, the costliest AI calls and recent agent alerts. Refreshes quietly
 * while the page is visible.
 */
@Component({
  selector: 'df-agents',
  standalone: true,
  imports: [
    CommonModule,
    DfAlertComponent,
    DfDisclosureComponent,
    DfEmptyStateComponent,
    DfPageHeaderComponent,
    DfScopeMapComponent,
    MatButtonModule,
    MatButtonToggleModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatSelectModule,
    MatSlideToggleModule,
    ReactiveFormsModule,
    RouterLink,
    TranslocoModule,
  ],
  templateUrl: './df-agents.component.html',
  styleUrls: ['./df-agents.component.scss'],
})
export class DfAgentsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private usage = inject(UsageService);
  private dialog = inject(MatDialog);
  private location = inject(Location);
  private router = inject(Router);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);
  private fb = inject(FormBuilder);
  private agentList = inject(DfAiAgentsService);
  private stops = inject(DfStopAgentService);

  @ViewChild('callDetail') callDetail!: TemplateRef<CallRow>;

  readonly ranges = RANGES;
  readonly alertsRoute = '/alerts';

  private agents: Agent[] = [];
  private requests: AccessRequest[] = [];
  roles: Named[] = [];
  users: Named[] = [];
  agentLog: AgentAlert[] = [];

  rows: AgentRow[] = [];
  pendingRequests: AccessRequest[] = [];
  loaded = false;
  /** Those that come in through a server or a key of their own. */
  connected: AiAgent[] = [];
  /** Only then does a column of states say anything. */
  get anyStopped(): boolean {
    return this.connected.some(a => !a.active);
  }
  connectedKnown = false;
  /** What they did, by agent; missing where the server keeps no such record. */
  did = new Map<string, Did>();
  loadError = '';
  expandedId: number | null = null;

  calls: CallRow[] = [];
  filteredCalls: CallRow[] = [];
  callsLoaded = false;
  callsFailed = false;
  statusFilter: StatusFilter = 'all';
  range: TimeRange = '30d';

  /** An agent's id while editing it, or null when the form is closed. */
  editing: number | null = null;
  saving = false;
  formError = '';
  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.pattern(/^[A-Za-z0-9_-]+$/)]],
    description: [''],
    roleId: [null as number | null, Validators.required],
    keyTtlHours: [
      4,
      [Validators.required, Validators.min(1), Validators.max(24)],
    ],
  });

  private connectedRead?: Subscription;
  private callsRead?: Subscription;
  private log = inject(DfCallsService);
  private pollHandle: ReturnType<typeof setInterval> | null = null;

  trackById = (_: number, item: { id: number | string }) => item.id;

  ngOnInit(): void {
    const query = new URLSearchParams(this.location.path().split('?')[1]);
    const range = query.get('range') as TimeRange;
    if (RANGES.includes(range)) this.range = range;
    const status = query.get('status');
    if (status === 'ok' || status === 'error') this.statusFilter = status;

    this.http
      .get<{ resource: Named[] }>('/api/v2/system/role?fields=id,name')
      .subscribe(r => {
        this.roles = r.resource ?? [];
        this.buildRows();
      });
    this.http
      .get<{ resource: Named[] }>('/api/v2/system/user?fields=id,name')
      .subscribe(r => {
        this.users = r.resource ?? [];
        this.buildRows();
      });
    // The system API over MCP counts as no agent, and is in the list.
    this.connectedRead = combineLatest([
      this.agentList.live$,
      this.http
        .get<{ resource?: McpServer[] }>('/api/v2/system/service', {
          params: {
            filter: 'type=system_mcp',
            fields: 'id,name,label,is_active',
          },
          context: silent(),
        })
        .pipe(
          map(({ resource }) => systemServers(resource ?? [])),
          catchError(() => of([])),
          startWith([])
        ),
    ]).subscribe(([agents, system]) => {
      this.connected = [
        ...(agents ?? []).filter(({ kind }) => kind !== 'record'),
        ...system,
      ];
      this.connectedKnown = true;
      this.readCalls();
    });
    this.refreshAll();
    this.pollHandle = setInterval(() => {
      if (!document.hidden) this.refreshAll(silent());
    }, POLL_MS);
  }

  ngOnDestroy(): void {
    if (this.pollHandle) clearInterval(this.pollHandle);
    this.connectedRead?.unsubscribe();
    this.callsRead?.unsubscribe();
  }

  /** The newest calls of each, without tests from these pages. */
  private readCalls(): void {
    this.callsRead?.unsubscribe();
    if (!this.connected.length) return;
    const filter = { limit: NEWEST, console: false };
    const reads = this.connected.map(({ id, kind, recordId, server }) => {
      const page: Observable<Page<Pick<Call, 'at' | 'outcome'>> | null> =
        kind === 'server'
          ? this.log.tools(server ?? '', filter)
          : this.log.calls({ appId: recordId, ...filter });
      return page.pipe(
        catchError(() => of(null)),
        switchMap(
          (read): Observable<[string, Did] | null> =>
            read && !read.rows.length
              ? this.lastTest(kind, recordId, server).pipe(
                  map(last => [id, { ...didOf(read), last }])
                )
              : of(read && [id, didOf(read)])
        )
      );
    });
    this.callsRead = forkJoin(reads).subscribe(
      all =>
        (this.did = new Map(all.filter((one): one is [string, Did] => !!one)))
    );
  }

  /** "Only tested, today 05:52"; empty where nobody did. */
  private lastTest(
    kind: AiAgent['kind'],
    appId: number,
    server = ''
  ): Observable<string> {
    const newest: Observable<Page<{ at: Date }> | null> =
      kind === 'server'
        ? this.log.tools(server, { limit: 1 })
        : this.log.calls({ appId, limit: 1 });
    return newest.pipe(
      catchError(() => of(null)),
      map(page =>
        page?.rows.length
          ? this.transloco.translate('agents.onlyTested', {
              time: inText(page.rows[0].at),
            })
          : ''
      )
    );
  }

  /** The calls behind the number. */
  refusedOf({ kind, recordId }: AiAgent): Params {
    return {
      agents: 1,
      outcome: 'refused',
      tests: 0,
      ...(kind === 'key' && { key: recordId }),
    };
  }

  /** The list is read again by itself once something was changed. */
  stop(agent: AiAgent): void {
    this.stops.stop(agent).subscribe();
  }

  start(agent: AiAgent): void {
    this.stops.start(agent).subscribe();
  }

  /** Asked for by hand: says that it happened, as often nothing changed. */
  refreshNow(): void {
    this.reloadUsage();
    this.refresh(toastOff(), read =>
      read
        ? this.snackbar.openSnackBar(
            this.transloco.translate('agents.refreshed', {
              time: clock(new Date(), true),
            }),
            'success'
          )
        : this.snackbar.openSnackBar(
            this.transloco.translate('agents.refreshFailed'),
            'error'
          )
    );
  }

  refreshAll(context: HttpContext = toastOff()): void {
    this.refresh(context);
    this.reloadUsage();
  }

  /** A failed background refresh keeps what is on screen. */
  refresh(
    context: HttpContext = toastOff(),
    done: (read: boolean) => void = () => undefined
  ): void {
    this.http
      .get<{ resource: Agent[] }>(`${AGENTS}?fields=*`, { context })
      .subscribe({
        next: r => {
          this.agents = r.resource ?? [];
          this.loaded = true;
          this.loadError = '';
          this.buildRows();
          done(true);
        },
        error: e => {
          // Without that package there are still those that connect.
          if (e?.status === 404 && !this.loaded) {
            this.loaded = true;
          } else if (!this.loaded) this.loadError = normalizeError(e).message;
          else done(false);
        },
      });
    this.http
      .get<{ resource: AccessRequest[] }>(`${REQUESTS}?fields=*`, {
        context: silent(),
      })
      .subscribe({
        next: r => {
          this.requests = r.resource ?? [];
          this.pendingRequests = this.requests.filter(
            q => q.status === 'pending'
          );
          this.buildRows();
        },
        error: () => undefined,
      });
    // Optional package: without it the section stays out of the page.
    this.http
      .get<{ resource: AgentLogRow[] }>('/_internal/alerts/log', {
        context: silent(),
      })
      .subscribe({
        next: r =>
          (this.agentLog = (r.resource ?? [])
            .filter(l => (l.event_name ?? '').startsWith('system.agent'))
            .map(l => {
              const [state, light] = alertState(statusOf(l));
              return {
                id: l.id,
                time: l.created_at,
                event: eventLabel(l.event_name),
                state,
                light,
                reason: reasonOf(l, statusOf(l)),
              };
            })),
        error: () => (this.agentLog = []),
      });
  }

  private buildRows(): void {
    const requests = new Map<number, number>();
    for (const r of this.requests) {
      requests.set(r.agentId, (requests.get(r.agentId) ?? 0) + 1);
    }
    const name = (list: Named[], id: number | null) =>
      list.find(x => x.id === id)?.name ?? (id ? `#${id}` : '');
    keepRowFocus(
      '[data-testid="agents-table"] [aria-haspopup="menu"]',
      'df-empty-state button'
    );
    this.rows = this.agents.map(a => ({
      ...a,
      role: name(this.roles, a.roleId),
      owner: name(this.users, a.ownerId),
      state: this.keyState(a),
      maskedKey: a.apiKey
        ? `${a.apiKey.slice(0, 6)}…${a.apiKey.slice(-4)}`
        : '',
      requests: requests.get(a.id) ?? 0,
    }));
  }

  private keyState(a: Agent): KeyState {
    if (!a.isActive) return 'revoked';
    if (!a.keyIssuedAt) return 'active';
    const expires =
      new Date(a.keyIssuedAt).getTime() + a.keyTtlHours * 3_600_000;
    return Date.now() > expires ? 'expired' : 'active';
  }

  agentName(id: number): string {
    return this.agents.find(a => a.id === id)?.name ?? `#${id}`;
  }

  copyKey(a: Agent): void {
    navigator.clipboard?.writeText(a.apiKey).then(
      () => this.toast('agents.keyCopied'),
      () => undefined
    );
  }

  private toast(key: string, name?: string): void {
    this.snackbar.openSnackBar(
      this.transloco.translate(key, { name }),
      'success'
    );
  }

  // ---- calls -------------------------------------------------------------
  reloadUsage(): void {
    const range = this.range;
    this.usage.loadAll(range).subscribe(bundle => {
      if (range !== this.range) return; // a slower, older window
      this.callsFailed = !!bundle.failed;
      this.callsLoaded = true;
      if (bundle.failed && this.calls.length) return;
      const raw: ExpensiveCallRowRaw[] = bundle.raw.most_expensive_calls ?? [];
      this.calls = raw.map(c => this.toCallRow(c, bundle));
      this.applyCallFilter();
    });
  }

  setRange(range: TimeRange): void {
    this.range = range;
    this.callsLoaded = false;
    this.calls = this.filteredCalls = [];
    this.remember();
    this.reloadUsage();
  }

  setStatus(status: StatusFilter): void {
    this.statusFilter = status;
    this.remember();
    this.applyCallFilter();
  }

  /** Filters live in the address, so a reload keeps them. */
  private remember(): void {
    const [path, query] = this.location.path().split('?');
    const params = new URLSearchParams(query);
    params.set('range', this.range);
    params.set('status', this.statusFilter);
    this.location.replaceState(path, params.toString());
  }

  private toCallRow(c: ExpensiveCallRowRaw, bundle: UsageBundle): CallRow {
    const svc =
      c.service_id != null ? bundle.services.get(c.service_id) : undefined;
    return {
      id: c.id,
      provider: c.provider || '-',
      model: c.model || '-',
      resource: c.resource || '-',
      serviceLabel:
        svc?.label ||
        svc?.name ||
        (c.service_id != null ? `service #${c.service_id}` : '-'),
      userLabel:
        c.user_id != null
          ? (bundle.users.get(c.user_id) ?? `user #${c.user_id}`)
          : '-',
      roleId: c.role_id ?? null,
      roleLabel:
        c.role_id != null
          ? (bundle.roles.get(c.role_id) ?? `role #${c.role_id}`)
          : null,
      appLabel:
        c.app_id != null
          ? (bundle.apps.get(c.app_id) ?? `app #${c.app_id}`)
          : null,
      inputTokens: n(c.input_tokens),
      outputTokens: n(c.output_tokens),
      costUsd: n(c.cost_usd),
      latencyMs: n(c.latency_ms),
      status: c.status || 'ok',
      createdAt: c.created_at,
      ok: (c.status || 'ok').toLowerCase() === 'ok',
    };
  }

  private applyCallFilter(): void {
    this.filteredCalls =
      this.statusFilter === 'all'
        ? this.calls
        : this.calls.filter(c => (this.statusFilter === 'ok' ? c.ok : !c.ok));
  }

  openCall(call: CallRow): void {
    this.dialog.open(this.callDetail, {
      data: call,
      ...DF_DIALOG.small,
      autoFocus: 'first-heading',
    });
  }

  usd(v: number): string {
    return formatUSD(v);
  }

  // ---- create and edit ---------------------------------------------------
  /** A client that signs in by itself needs a server, not an agent. */
  toMcp(): void {
    this.router.navigate(['/', ROUTES.AI, ROUTES.AI_MCP, ROUTES.CREATE]);
  }

  startEdit(a: Agent): void {
    this.form.reset({
      name: a.name,
      description: a.description ?? '',
      roleId: a.roleId,
      keyTtlHours: a.keyTtlHours,
    });
    this.openForm(a.id);
  }

  private openForm(target: number): void {
    this.editing = target;
    this.formError = '';
    setTimeout(() => document.getElementById('agent-name')?.focus());
  }

  save(): void {
    if (this.saving || this.editing === null) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const agent = this.form.getRawValue();
    const request = this.http.patch(`${AGENTS}/${this.editing}`, agent, {
      context: toastOff(),
    });
    this.saving = true;
    this.formError = '';
    request.subscribe({
      next: () => {
        this.saving = false;
        this.editing = null;
        this.toast('agents.saved', agent.name);
        this.refresh();
      },
      error: e => {
        this.saving = false;
        const error = normalizeError(e);
        this.formError =
          error.fields.map(f => f.message).join(' ') || error.message;
      },
    });
  }

  /** Turning an agent off is confirmed: its key fails on the next request. */
  toggleActive(a: Agent, ev: MatSlideToggleChange): void {
    if (ev.checked) {
      this.patchActive(a, true);
      return;
    }
    this.dialog
      .open(DfConfirmDialogComponent, {
        data: {
          title: 'agents.kill.title',
          message: 'agents.kill.message',
          confirm: 'agents.kill.confirm',
          item: a.name,
          destructive: true,
        },
      })
      .afterClosed()
      .subscribe(confirmed => {
        if (confirmed) this.patchActive(a, false);
        else ev.source.checked = true;
      });
  }

  /** Success or not, the list shows what the server has. */
  private patchActive(a: Agent, isActive: boolean): void {
    this.http.patch(`${AGENTS}/${a.id}`, { isActive }).subscribe({
      next: () => this.refresh(),
      error: () => this.refresh(),
    });
  }

  remove(a: Agent): void {
    this.dialog
      .open(DfConfirmDialogComponent, {
        data: {
          title: 'confirmDeleteItem',
          message: 'agents.deleteMessage',
          confirm: 'delete',
          item: a.name,
          destructive: true,
        },
        restoreFocus: dialogOpener(),
      })
      .afterClosed()
      .subscribe(confirmed => {
        if (!confirmed) return;
        this.http.delete(`${AGENTS}/${a.id}`).subscribe(() => {
          if (this.editing === a.id) this.editing = null;
          this.toast('agents.deleted', a.name);
          this.refresh();
        });
      });
  }

  // ---- access requests ---------------------------------------------------
  resolve(q: AccessRequest, status: 'approved' | 'denied'): void {
    this.saving = true;
    this.http.patch(`${REQUESTS}/${q.id}`, { status }).subscribe({
      next: () => {
        this.saving = false;
        this.toast(`agents.pending.${status}`, this.agentName(q.agentId));
        this.refresh();
      },
      error: () => (this.saving = false),
    });
  }
}
