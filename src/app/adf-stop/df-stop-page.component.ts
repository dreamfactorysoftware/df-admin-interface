import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { catchError, map, of, switchMap } from 'rxjs';
import { DfApiHealthService } from '../adf-home/df-home-health/df-api-health.service';
import type { Caller } from '../shared/access/access.types';
import type { AiAgent } from '../shared/access/ai-agents';
import { DfAiAgentsService } from '../shared/access/df-ai-agents.service';
import { DfCallersService } from '../shared/access/df-callers.service';
import { DfStopAgentService } from '../shared/calls/df-stop-agent.service';
import { inText } from '../shared/calls/when';
import { DfMarkComponent } from '../shared/rules/df-mark.component';
import { DfRulesService } from '../shared/rules/df-rules.service';
import { stopDoor } from '../shared/shell/doors';
import { DfStopKeyComponent } from './df-stop-key.component';
import { findKey } from './find-key';
import { DfStopService } from './stop.service';

/** So many stand in view; the others are one press away. */
const SHOWN = 8;

interface Row {
  id: string;
  name: string;
  /** Null: never. Undefined: not known here. */
  lastAt: Date | null | undefined;
  path: string | null;
  agent?: AiAgent;
}

/** "What must stop?": who calls, or whose key was found somewhere. */
@Component({
  selector: 'df-stop-page',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    RouterLink,
    TranslocoPipe,
    DfMarkComponent,
    DfStopKeyComponent,
  ],
  templateUrl: './df-stop-page.component.html',
  styleUrls: ['./stop.scss', './df-stop-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfStopPageComponent {
  private router = inject(Router);
  private callers = inject(DfCallersService);
  private agents = inject(DfAiAgentsService);
  private rules = inject(DfRulesService);
  private service = inject(DfStopService);
  private stopAgent = inject(DfStopAgentService);
  private health = inject(DfApiHealthService);
  private destroyRef = inject(DestroyRef);

  readonly keyId = toSignal(
    inject(ActivatedRoute).paramMap.pipe(
      map(params => Number(params.get('keyId')) || null)
    ),
    { initialValue: null }
  );
  readonly keys = signal<Caller[] | 'failed' | null>(null);
  private known = signal<AiAgent[]>([]);
  /** Never leaves this component: a key may stand in it. */
  readonly text = signal('');
  readonly all = signal(false);
  readonly stoppedAgent = signal('');
  /** A key that none of these is, and what the server says to it. */
  readonly tried = signal<{ key: string; status: number | null } | null>(null);

  readonly found = computed(() => {
    const keys = this.keys();
    return Array.isArray(keys) && this.text().trim()
      ? findKey(this.text(), keys)
      : null;
  });
  private rows = computed<Row[]>(() => {
    const keys = this.keys();
    if (!Array.isArray(keys)) return [];
    const book = this.rules.book();
    const last = (id: string) => book?.calls([{ id }])?.lastAt ?? null;
    return [
      ...keys
        .filter(({ active, roleId }) => active && roleId)
        .map((key): Row => {
          const at = last(`key:${key.keyId}`) ?? key.lastUsedAt;
          return {
            id: `key:${key.keyId}`,
            name: key.name,
            lastAt: at ?? (key.usageKnown ? null : undefined),
            path: stopDoor(key.keyId).path,
          };
        }),
      ...this.known()
        .filter(({ kind, active }) => active && kind !== 'key')
        .map(
          (agent): Row => ({
            id: agent.id,
            name: agent.name,
            lastAt:
              (agent.kind === 'record'
                ? last(`agent:${agent.recordId}`)
                : null) ?? undefined,
            path: null,
            agent,
          })
        ),
    ].sort(
      (a, b) =>
        (b.lastAt?.getTime() ?? 0) - (a.lastAt?.getTime() ?? 0) ||
        a.name.localeCompare(b.name)
    );
  });
  private matching = computed<Row[]>(() => {
    const found = this.found();
    if (!found) return this.rows();
    const ids = new Set(found.keys.map(({ keyId }) => `key:${keyId}`));
    const text = this.text().trim().toLowerCase();
    return this.rows().filter(
      row =>
        ids.has(row.id) || (row.agent && row.name.toLowerCase().includes(text))
    );
  });
  readonly shown = computed(() =>
    this.all() || this.found()
      ? this.matching()
      : this.matching().slice(0, SHOWN)
  );
  readonly more = computed(() => this.matching().length - this.shown().length);
  readonly count = computed(() => this.rows().length);
  /** Refused already; from there one gets back, or on to a new key. */
  readonly off = computed(() => {
    const keys = this.keys();
    const found = this.found();
    return (found ? found.keys : Array.isArray(keys) ? keys : []).filter(
      ({ active, roleId }) => !active && roleId
    );
  });

  /** Agents without a key of their own; their page starts them. */
  readonly offAgents = computed(() => {
    const text = this.text().trim().toLowerCase();
    return this.known().filter(
      ({ kind, active, name }) =>
        !active &&
        kind !== 'key' &&
        (!this.found() || name.toLowerCase().includes(text))
    );
  });

  /** What the last check of the APIs brought. This page starts none: it would
   *  ask every database. */
  readonly down = computed(() => {
    const since = this.health.failingSince();
    return (this.health.check()?.failed ?? []).map(({ id, label }) => {
      const name = this.rules.apis().find(api => api.id === id)?.name;
      const at = name ? since[name] : undefined;
      return { id, label, since: at ? inText(at) : '' };
    });
  });
  readonly checkedAt = computed(() => {
    const at = this.health.check()?.at;
    return at ? inText(at) : '';
  });

  constructor() {
    this.callers.live$
      .pipe(takeUntilDestroyed())
      .subscribe(keys => keys && this.keys.set(keys));
    this.read();
    this.agents
      .all()
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed()
      )
      .subscribe(agents => this.known.set(agents ?? []));
  }

  read(): void {
    if (this.keys() === 'failed') this.keys.set(null);
    this.callers
      .all(true)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: keys => this.keys.set(keys),
        error: () => this.keys.set('failed'),
      });
  }

  look(text: string): void {
    this.text.set(text);
    this.tried.set(null);
    const found = this.found();
    // One key and no other: its page says whose it is, and stops nothing.
    if (found?.by === 'whole' && found.keys.length === 1) {
      this.open(found.keys[0]);
    }
  }

  enter(): void {
    const keys = this.found()?.keys ?? [];
    if (keys.length === 1) this.open(keys[0]);
  }

  private open(key: Caller): void {
    this.text.set('');
    this.router.navigateByUrl(stopDoor(key.keyId).path);
  }

  /** The server itself says whether it lets this key in. */
  async tryUnknown(key: string): Promise<void> {
    const status = await this.service.tryUnknown(key);
    this.tried.set({ key, status });
  }

  /** Asks once by itself. */
  stop(agent: AiAgent): void {
    this.stopAgent
      .stop(agent)
      .pipe(
        switchMap(() => {
          this.stoppedAgent.set(agent.name);
          return this.agents.all().pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(agents => agents && this.known.set(agents));
  }

  when(at: Date): string {
    return inText(at);
  }

  /** 401 and 403 are about the rights of a key that it knows. */
  isRefusal(status: number | null): boolean {
    return status === 400;
  }

  byId = (_: number, { id }: { id: string | number }) => id;
  byKey = (_: number, { keyId }: Caller) => keyId;
  readonly stopPath = stopDoor;
}
