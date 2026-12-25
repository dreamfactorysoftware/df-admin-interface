import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, EventEmitter, Output, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { silent } from 'src/app/shared/utilities/http-contexts';
import {
  AiChatService,
  ChatService,
} from 'src/app/adf-ai-chat/services/ai-chat.service';
import { UsageService } from '../../services/usage.service';
import { estimateCost, formatRate, formatUSD } from '../../utils/cost';
import {
  ActualComparison,
  BudgetVerdict,
  TOOL_LOOP,
  TaskCalibration,
  TaskEstimate,
  budgetVerdict,
  calibrate,
  compareActual,
  computeEstimate,
  roundTokens,
  usageCostDelta,
} from '../../utils/task-estimate';

/**
 * POST /api/v2/agents/route response, AFTER the global caseInterceptor
 * (everything under /api/v2 arrives camelCase — see adf-agents). The
 * contract never includes api_key or any credential material.
 */
interface RouteResponse {
  routedTo: { id: number; name: string } | null;
  chatServiceId: number | null;
  chatService: string | null;
  reason: string;
  scores: { id: number; name: string; score: number }[];
}

interface RunState {
  busy: boolean;
  phase: string;
  content: string | null;
  warning: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  actualCost: number | null;
  /** 'server' = metered rows (the pre/post snapshot delta); 'client' =
   *  computed here from returned token counts while server rows lag. */
  actualSource: 'server' | 'client' | null;
  comparison: ActualComparison | null;
  error: AppError | null;
}

/**
 * Task cost estimator ("what if I ran this?"). Describe a task; the agents
 * router picks the registered agent, the meter's own 90-day history prices
 * the task BEFORE anything runs, and an optional budget turns the range
 * into a soft verdict. "Run for real" then executes the task through the
 * target ai_chat service and compares actual metered spend against the
 * estimate. Estimating spends $0 — one router call plus meter reads.
 *
 * Every degradation is honest: router missing/denied or no matching agent
 * falls back to a manual ai_chat service picker; too little metered
 * history says so instead of inventing numbers; an over-budget verdict
 * warns but never hard-blocks the run.
 */
@Component({
  selector: 'df-task-estimator',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    DfErrorDetailComponent,
  ],
  templateUrl: './df-task-estimator.component.html',
  styleUrls: ['./df-task-estimator.component.scss'],
})
export class DfTaskEstimatorComponent {
  private http = inject(HttpClient);
  private usage = inject(UsageService);
  private chat = inject(AiChatService);

  /** Fires after a real run completes so the parent can refresh the
   *  dashboard — the new spend should show up in the charts above. */
  @Output() ran = new EventEmitter<void>();

  task = '';
  budgetInput: number | null = null;

  busy = false;
  phase = '';
  route: RouteResponse | null = null;
  /** Router endpoint unreachable/denied (distinct from a null routing). */
  routeError: string | null = null;
  /** The routed agent's backing app id ("agent:{id}"). Only used for the
   *  90d calibration window, where agent-keyed history genuinely lives —
   *  run snapshots filter by the session's AI Connection instead, because
   *  console-driven runs attribute to the admin app, not this one. */
  appId: number | null = null;

  manualServices: ChatService[] = [];
  manualServiceId: number | null = null;
  /** listChatServices() failed — distinct from a genuinely empty list, so
   *  the template never asserts "none configured" over a fetch error. */
  manualServicesError = false;

  calib: TaskCalibration | null = null;
  calibFailed = false;
  est: TaskEstimate | null = null;
  run: RunState | null = null;

  readonly toolLoop = TOOL_LOOP;

  /** ESTIMATE — spends $0: one router call plus meter reads. */
  async estimate(): Promise<void> {
    const task = this.task.trim();
    if (!task || this.busy) {
      return;
    }
    this.busy = true;
    this.phase = 'Routing the task to an agent…';
    this.route = null;
    this.routeError = null;
    this.appId = null;
    this.calib = null;
    this.calibFailed = false;
    this.est = null;
    this.run = null;
    try {
      try {
        this.route = await firstValueFrom(
          this.http.post<RouteResponse>(
            `${BASE_URL}/agents/route`,
            { task },
            { context: silent() }
          )
        );
      } catch {
        // 404 (df-agents not installed), 403 (not a sysadmin), or any other
        // failure: degrade to the manual picker, never a dead panel.
        this.routeError =
          'Tasks cannot be routed on this server. Pick a chat service to estimate with.';
      }

      if (!this.route?.routedTo) {
        await this.loadManualServices();
        // A fallback service picked on an earlier estimate stays selected —
        // recalibrate against it so the panel doesn't show stale nothing.
        if (this.manualServiceId != null) {
          this.phase = 'Reading the usage meter…';
          await this.calibrateTarget(null, this.manualServiceId);
        }
        return;
      }

      this.phase = 'Reading the usage meter…';
      this.appId = await this.lookupBackingApp(this.route.routedTo.id);
      await this.calibrateTarget(this.appId, this.route.chatServiceId);
      if (!this.route.chatServiceId) {
        // Routed, but the agent has no chat persona to run through.
        await this.loadManualServices();
      }
    } finally {
      this.busy = false;
    }
  }

  /** Manual fallback target picked — recalibrate against it. */
  onManualServiceChange(id: number | null): void {
    this.manualServiceId = id;
    this.run = null;
    if (id == null) {
      this.calib = null;
      this.est = null;
      this.calibFailed = false;
      return;
    }
    this.busy = true;
    this.phase = 'Reading the usage meter…';
    this.calibrateTarget(this.appId, id).finally(() => (this.busy = false));
  }

  /**
   * RUN — real spend. Open a session on the target ai_chat service (the
   * console's own credentials, same as the AI Chat page), snapshot the
   * meter by the session's AI Connection, run the task, then read the
   * meter again and compare actual cost to the estimate.
   */
  async runTask(): Promise<void> {
    const target = this.runTargetName;
    const task = this.task.trim();
    if (!target || !task || this.busy || this.run?.busy) {
      return;
    }
    const run: RunState = {
      busy: true,
      phase: 'Opening a chat session…',
      content: null,
      warning: null,
      inputTokens: null,
      outputTokens: null,
      actualCost: null,
      actualSource: null,
      comparison: null,
      error: null,
    };
    this.run = run;
    let sessionId: number | null = null;
    try {
      const session = await firstValueFrom(
        this.chat.createSession(target, {
          title: 'what-if: ' + task.slice(0, 40),
        })
      );
      sessionId = session.id;
      // The run flows through the console's own session, so usage rows land
      // under the session's AI Connection (ChatOrchestrator meters
      // ai_service_id) and the admin app — never the chat service's own id
      // or the agent's backing app. Snapshot pre AND post by that
      // connection; the session arrives snake_case (case-interceptor
      // exempt), with the chat service id as a last-resort fallback.
      const filter = {
        service_id: session.ai_service_id ?? this.runTargetId ?? undefined,
      };
      run.phase = 'Reading the meter (pre-run snapshot)…';
      const pre = await firstValueFrom(this.usage.loadWindow('1h', filter));
      run.phase = `Running the task through ${target}…`;
      const msg = await firstValueFrom(
        this.chat.sendMessage(target, session.id, task)
      );
      run.content = msg.content;
      run.inputTokens = msg.input_tokens ?? null;
      run.outputTokens = msg.output_tokens ?? null;
      if (run.inputTokens == null) {
        // The chat call didn't complete a metered turn (ChatException-style
        // response) — no token counts means no honest cost comparison. The
        // orchestrator still logs an error row, so refresh the dashboard.
        run.warning =
          'The chat service returned no token counts, so there is no actual cost to compare.';
        this.ran.emit();
        return;
      }
      run.phase = 'Reading the meter…';
      const delta = await this.meterDelta(filter, pre);
      if (delta > 0) {
        run.actualCost = delta;
        run.actualSource = 'server';
      } else if (this.calib) {
        run.actualCost = estimateCost(
          run.inputTokens,
          run.outputTokens ?? 0,
          this.calib.rates
        );
        run.actualSource = 'client';
      }
      if (run.actualCost != null && this.est) {
        run.comparison = compareActual(
          run.actualCost,
          this.est.costLow,
          this.est.costHigh
        );
      }
      this.ran.emit();
    } catch (err) {
      run.error = normalizeError(err);
    } finally {
      run.busy = false;
      // What-if sessions are throwaway — clean up (best-effort) so runs
      // don't accumulate in the target service's session list. The answer
      // and token counts already live in the run state.
      if (sessionId != null) {
        this.chat.deleteSession(target, sessionId).subscribe({
          error: () => undefined,
        });
      }
    }
  }

  // ─── Derived view state ───────────────────────────────────────────────

  get budget(): number | null {
    const b = Number(this.budgetInput);
    return Number.isFinite(b) && b > 0 ? b : null;
  }

  get verdict(): BudgetVerdict {
    return this.est ? budgetVerdict(this.est.costHigh, this.budget) : 'none';
  }

  /** Why the manual picker is showing (null = routing fully succeeded). */
  get fallbackReason(): string | null {
    if (this.routeError) {
      return this.routeError;
    }
    if (this.route && !this.route.routedTo) {
      return (
        'No agent takes this task: ' +
        (this.route.reason || 'no registered agent matches') +
        '. Pick a chat service to estimate with.'
      );
    }
    if (this.route?.routedTo && !this.route.chatServiceId) {
      return 'This agent has no chat service. Pick one to run the task with.';
    }
    return null;
  }

  get showManualPicker(): boolean {
    return this.fallbackReason !== null && this.manualServices.length > 0;
  }

  /** The ai_chat service a real run goes through: the routed agent's chat
   *  persona, or the manually picked fallback. */
  get runTargetName(): string | null {
    if (this.route?.routedTo && this.route.chatService) {
      return this.route.chatService;
    }
    const svc = this.manualServices.find(s => s.id === this.manualServiceId);
    return svc?.name ?? null;
  }

  get runTargetId(): number | null {
    if (this.route?.routedTo && this.route.chatServiceId) {
      return this.route.chatServiceId;
    }
    return this.manualServiceId;
  }

  get comparisonText(): string | null {
    const c = this.run?.comparison;
    if (!c) {
      return null;
    }
    if (c.kind === 'within') {
      return 'Within the estimate';
    }
    if (c.kind === 'above') {
      return `${c.pct}% above the high estimate`;
    }
    return `${c.pct}% below the low estimate`;
  }

  tokenRange(low: number, high: number): string {
    return (
      roundTokens(low).toLocaleString() +
      ' – ' +
      roundTokens(high).toLocaleString()
    );
  }

  formatUsd(v: number): string {
    return formatUSD(v);
  }

  readonly formatRate = formatRate;

  trackScore(_: number, s: { id: number }): number {
    return s.id;
  }

  trackService(_: number, s: ChatService): number {
    return s.id;
  }

  // ─── Internals ────────────────────────────────────────────────────────

  /**
   * Calibration fallback chain (never invent numbers):
   *   1. the routed agent's backing app 90d window (≥5 metered calls);
   *   2. the target chat service's 90d window (≥5 calls);
   *   3. nothing — "Not enough metered history to calibrate an estimate."
   */
  private async calibrateTarget(
    appId: number | null,
    serviceId: number | null
  ): Promise<void> {
    let calibration: TaskCalibration | null = null;
    if (appId != null) {
      const window = await firstValueFrom(
        this.usage.loadWindow('90d', { app_id: appId })
      );
      if (window) {
        calibration = calibrate(window, 'app');
      }
    }
    if (!calibration && serviceId != null) {
      // Chat services never meter under their own id — ChatOrchestrator
      // logs every turn against the underlying AI Connection
      // (config.ai_service_id) — so the service-level window filters by
      // the connection, where the history actually lives.
      const meterId = await this.lookupAiServiceId(serviceId);
      const window = await firstValueFrom(
        this.usage.loadWindow('90d', { service_id: meterId })
      );
      if (window) {
        calibration = calibrate(window, 'service');
      }
    }
    this.calib = calibration;
    this.calibFailed = !calibration;
    this.est = calibration ? computeEstimate(calibration) : null;
  }

  /** Resolve the routed agent's backing app ("agent:{id}" — see df-agents'
   *  Agent::backingAppName) so meter reads attribute to that agent. */
  private async lookupBackingApp(agentId: number): Promise<number | null> {
    try {
      const res = await firstValueFrom(
        this.http.get<{ resource: { id: number }[] }>(
          `${BASE_URL}/system/app`,
          {
            params: {
              fields: 'id,name',
              filter: `name = "agent:${agentId}"`,
            },
            context: silent(),
          }
        )
      );
      return res.resource?.[0]?.id ?? null;
    } catch {
      return null;
    }
  }

  /** Resolve the AI Connection (config.ai_service_id) behind an ai_chat
   *  service — the id usage rows are actually metered under. Falls back to
   *  the chat service's own id when the config is unreadable. Config keys
   *  are read in both cases: the case interceptor camelCases /system
   *  responses, but stays defensive should the endpoint go exempt. */
  private async lookupAiServiceId(chatServiceId: number): Promise<number> {
    try {
      const res = await firstValueFrom(
        this.http.get<{
          config?: { ai_service_id?: number; aiServiceId?: number };
        }>(`${BASE_URL}/system/service/${chatServiceId}`, {
          context: silent(),
        })
      );
      return (
        res.config?.ai_service_id ?? res.config?.aiServiceId ?? chatServiceId
      );
    } catch {
      return chatServiceId;
    }
  }

  /** List active ai_chat services for the manual fallback picker. Always
   *  refetched so newly added services appear without a page reload. */
  private async loadManualServices(): Promise<void> {
    this.manualServicesError = false;
    try {
      const res = await firstValueFrom(this.chat.listChatServices());
      this.manualServices = (res.resource ?? []).filter(s => s.isActive);
      if (
        this.manualServiceId != null &&
        !this.manualServices.some(s => s.id === this.manualServiceId)
      ) {
        // The previously picked fallback vanished (deleted/deactivated).
        this.manualServiceId = null;
      }
    } catch {
      // Keep whatever list we had; the flag stops the template from
      // asserting "none configured" over a mere fetch failure.
      this.manualServicesError = true;
    }
  }

  /** Meter delta with a lag guard: the usage logger writes synchronously so
   *  attempt 1 normally lands; retry twice at 1.5s if the delta is still 0. */
  private async meterDelta(
    filter: { app_id?: number; service_id?: number },
    pre: { total_cost_usd: number | string } | null
  ): Promise<number> {
    for (let attempt = 1; ; attempt++) {
      const post = await firstValueFrom(this.usage.loadWindow('1h', filter));
      const delta = usageCostDelta(pre, post);
      if (delta > 0 || attempt >= 3) {
        return delta;
      }
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
  }
}
