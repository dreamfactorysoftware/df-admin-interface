import type { DfKeyControlService } from 'src/app/adf-apps/key-control/df-key-control.service';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Injector,
  Input,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Observable, finalize, forkJoin, switchMap } from 'rxjs';
import { DfCallerValuesComponent } from 'src/app/shared/access/df-caller-values.component';
import { DfAiAgentsService } from 'src/app/shared/access/df-ai-agents.service';
import {
  DfRealValuesService,
  Who,
  callerOf,
} from 'src/app/shared/access/df-real-values.service';
import { describeAccess } from 'src/app/shared/access/access-words';
import { Caller } from 'src/app/shared/access/access.types';
import { NO_TESTS } from 'src/app/shared/calls/activity-params';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';
import {
  Light,
  LimitRecord,
  UseContext,
  describeLimit,
  describeUse,
  limitOn,
} from './hub.logic';

/** An MCP server that hands this API to AI agents. */
export interface AgentServer {
  id: number;
  name: string;
  label: string;
}

interface Row {
  caller: Caller;
  light: Light;
  reach: TranslatableText;
  limit: TranslatableText | null;
  limitId: number | null;
  use: TranslatableText[];
  /** The number leads to those calls. */
  opens: boolean;
  /** Left out of the list where the number counts none. */
  tests: number | null;
  /** It reads personal data here, so what it gets matters. */
  who: Who | null;
}

/** One way into an AI server that reads personal data here. */
interface Way {
  id: string;
  /** What it comes in with; its own name is beside it. */
  name: string;
  who: Who;
}

const ORDER: Light[] = ['open', 'ok', 'warn', 'idle'];
/** Rows before "Show all". */
const SHORT = 8;

/** Who can call an API: each key with its reach, limit and last call. */
@Component({
  selector: 'df-api-callers',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    RouterLink,
    TranslocoPipe,
    DfCallerValuesComponent,
  ],
  templateUrl: './df-api-callers.component.html',
  styleUrls: ['./df-api-rows.scss'],
})
export class DfApiCallersComponent {
  private transloco = inject(TranslocoService);
  private injector = inject(Injector);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  private readonly values = toSignal(inject(DfRealValuesService).live$);
  private readonly known = toSignal(inject(DfAiAgentsService).all());

  private callers$ = signal<Caller[]>([]);
  private tables$ = signal<string[]>([]);
  private limits$ = signal<LimitRecord[] | null>(null);
  readonly context$ = signal<UseContext>({});
  readonly api$ = signal({ id: 0, name: '' });

  @Input({ required: true }) set callers(value: Caller[]) {
    this.callers$.set(value);
  }
  @Input() set tables(value: string[] | null) {
    this.tables$.set(value ?? []);
  }
  /** null: this instance has no rate limits, so none are missing. */
  @Input() set limits(value: LimitRecord[] | null) {
    this.limits$.set(value);
  }
  @Input({ required: true }) set service(value: { id: number; name: string }) {
    this.api$.set(value);
  }
  private agents$ = signal<AgentServer[]>([]);
  @Input() set agents(value: AgentServer[]) {
    this.agents$.set(value);
  }
  /** What else the page knows about the calls. */
  @Input() set context(value: UseContext) {
    this.context$.set(value);
  }
  /** The page has rows to show as a key. */
  @Input() canShow = false;

  /** A key was stopped or started. */
  @Output() changed = new EventEmitter<void>();
  @Output() showAs = new EventEmitter<number>();

  readonly all = signal(false);
  readonly busy = signal<number | null>(null);
  readonly rows = computed<Row[]>(() => {
    const { id, name } = this.api$();
    const limits = this.limits$();
    const values = this.values();
    return this.callers$()
      .map(caller => {
        const { light, texts } = describeUse(caller, name, this.context$());
        const count = this.context$().counts?.get(caller.keyId);
        const limit = limits && limitOn(limits, id, caller.roleId);
        return {
          caller,
          light,
          who:
            values &&
            callerOf(values, { key: caller.keyId })?.reads.some(
              read => read.service === name
            )
              ? { key: caller.keyId }
              : null,
          use: texts,
          opens:
            caller.active &&
            caller.roleActive &&
            !!(count?.calls || count?.tested),
          tests: count?.calls ? NO_TESTS : null,
          reach: describeAccess(caller.rows, name, this.tables$()),
          limitId: limit?.id ?? null,
          limit:
            limits &&
            (limit ? describeLimit(limit) : { key: 'services.hub.limit.none' }),
        };
      })
      .sort((a, b) => ORDER.indexOf(a.light) - ORDER.indexOf(b.light));
  });
  readonly servers = computed(() => {
    const values = this.values();
    const { name } = this.api$();
    return this.agents$().map(server => ({
      ...server,
      keys: this.keysOf(server.id),
      ways: (values?.callers ?? [])
        .filter(
          c =>
            c.kind === 'agent' &&
            c.active &&
            c.id.startsWith(`mcp:${server.id}:`) &&
            c.reads.some(read => read.service === name)
        )
        .map(
          (c): Way => ({
            id: c.id,
            name: c.name.replace(`${server.label || server.name}, `, ''),
            who: { agent: c.id },
          })
        ),
    }));
  });
  /** The keys that bring an agent to this API, by name; empty where none does,
   *  undefined where that is not known. */
  private keysOf(serverId: number): string | undefined {
    const agent = this.known()?.find(
      ({ kind, recordId }) => kind === 'server' && recordId === serverId
    );
    return (
      agent &&
      this.callers$()
        .filter(
          ({ keyId, active, roleActive }) =>
            active && roleActive && agent.keyIds.includes(keyId)
        )
        .map(({ name }) => name)
        .join(', ')
    );
  }
  readonly shown = computed(() =>
    this.all() ? this.rows() : this.rows().slice(0, SHORT)
  );

  trackRow = (_: number, row: Row) => row.caller.keyId;
  trackAgent = (_: number, agent: AgentServer) => agent.id;
  trackWay = (_: number, { id }: Way) => id;
  trackText = (_: number, text: TranslatableText) => text.key;

  /** With the question of the page of the key. */
  toggle({ keyId: id, name, apiKey, active }: Caller): void {
    this.ask(id, control =>
      active ? control.stop({ id, name, apiKey }) : control.start({ id, name })
    );
  }

  /** Says before who still calls with it. */
  remove({ keyId: id, name, apiKey, active }: Caller): void {
    this.ask(id, control => control.delete({ id, name, apiKey, active }));
  }

  private ask(
    id: number,
    what: (control: DfKeyControlService) => Observable<unknown>
  ): void {
    if (this.busy()) return;
    this.busy.set(id);
    forkJoin([
      import('src/app/adf-apps/key-control/df-key-control.service'),
      // Its texts are not part of this page.
      this.transloco.load(`apps/${this.transloco.getActiveLang()}`),
    ])
      .pipe(
        switchMap(([{ DfKeyControlService }]) =>
          what(this.injector.get(DfKeyControlService))
        ),
        finalize(() => this.busy.set(null)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: choice => {
          if (choice === 'replace') {
            void this.router.navigate(['/api-connections/api-keys', id], {
              queryParams: { replace: 1 },
            });
          } else this.changed.emit();
        },
        // The interceptor has said why.
        error: () => undefined,
      });
  }
}
