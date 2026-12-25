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
import { Router, RouterLink } from '@angular/router';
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
  eventLabel,
  reasonOf,
} from '../adf-alerts/alert-text';
import { DfAlertComponent } from '../shared/components/df-alert/df-alert.component';
import { DfConfirmDialogComponent } from '../shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { DfEmptyStateComponent } from '../shared/components/df-empty-state/df-empty-state.component';
import { DfPageHeaderComponent } from '../shared/components/df-page-header/df-page-header.component';
import { DfScopeMapComponent } from '../shared/components/df-scope-map/df-scope-map.component';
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

  @ViewChild('callDetail') callDetail!: TemplateRef<CallRow>;

  readonly ranges = RANGES;
  readonly usersRoute = '/admin-settings/users';
  readonly alertsRoute = '/alerts';

  private agents: Agent[] = [];
  private requests: AccessRequest[] = [];
  roles: Named[] = [];
  users: Named[] = [];
  usersLoaded = false;
  agentLog: AgentAlert[] = [];

  rows: AgentRow[] = [];
  pendingRequests: AccessRequest[] = [];
  loaded = false;
  loadError = '';
  expandedId: number | null = null;

  calls: CallRow[] = [];
  filteredCalls: CallRow[] = [];
  callsLoaded = false;
  callsFailed = false;
  statusFilter: StatusFilter = 'all';
  range: TimeRange = '30d';

  /** 'new', an agent's id while editing it, or null when the form is closed. */
  editing: 'new' | number | null = null;
  saving = false;
  formError = '';
  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.pattern(/^[A-Za-z0-9_-]+$/)]],
    description: [''],
    roleId: [null as number | null, Validators.required],
    ownerId: [null as number | null],
    keyTtlHours: [
      4,
      [Validators.required, Validators.min(1), Validators.max(24)],
    ],
  });

  private pollHandle: ReturnType<typeof setInterval> | null = null;

  trackById = (_: number, item: { id: number }): number => item.id;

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
        this.usersLoaded = true;
        this.buildRows();
      });
    this.refreshAll();
    this.pollHandle = setInterval(() => {
      if (!document.hidden) this.refreshAll(silent());
    }, POLL_MS);
  }

  ngOnDestroy(): void {
    if (this.pollHandle) clearInterval(this.pollHandle);
  }

  refreshAll(context: HttpContext = toastOff()): void {
    this.refresh(context);
    this.reloadUsage();
  }

  /** A failed background refresh keeps what is on screen. */
  refresh(context: HttpContext = toastOff()): void {
    this.http
      .get<{ resource: Agent[] }>(`${AGENTS}?fields=*`, { context })
      .subscribe({
        next: r => {
          this.agents = r.resource ?? [];
          this.loaded = true;
          this.loadError = '';
          this.buildRows();
        },
        error: e => {
          if (!this.loaded) this.loadError = normalizeError(e).message;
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
              const [state, light] = alertState(l.status);
              return {
                id: l.id,
                time: l.created_at,
                event: eventLabel(l.event_name),
                state,
                light,
                reason: reasonOf(l),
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
      position: { top: '0', right: '0' },
      width: '460px',
      maxWidth: '100vw',
      height: '100vh',
      panelClass: 'df-sheet',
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

  openNew(): void {
    this.form.reset();
    // The server refuses an agent without an owner; one has to be picked.
    this.form.controls.ownerId.setValidators(Validators.required);
    this.form.controls.ownerId.updateValueAndValidity();
    if (this.users.length === 1) {
      this.form.controls.ownerId.setValue(this.users[0].id);
    }
    this.openForm('new');
  }

  startEdit(a: Agent): void {
    this.form.reset({
      name: a.name,
      description: a.description ?? '',
      roleId: a.roleId,
      keyTtlHours: a.keyTtlHours,
    });
    this.form.controls.ownerId.clearValidators();
    this.form.controls.ownerId.updateValueAndValidity();
    this.openForm(a.id);
  }

  private openForm(target: 'new' | number): void {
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
    const { ownerId, ...agent } = this.form.getRawValue();
    const isNew = this.editing === 'new';
    const request = isNew
      ? this.http.post(
          AGENTS,
          { resource: [{ ...agent, ownerId }] },
          { context: toastOff() }
        )
      : this.http.patch(`${AGENTS}/${this.editing}`, agent, {
          context: toastOff(),
        });
    this.saving = true;
    this.formError = '';
    request.subscribe({
      next: () => {
        this.saving = false;
        this.editing = null;
        this.toast(isNew ? 'agents.created' : 'agents.saved', agent.name);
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
